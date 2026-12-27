// @ts-check
/**
 * The GLM Code Plan reader: probes both the international and the China
 * host in `auto` mode, classifies key rejection and assembles the provider
 * result (quota windows, usage detail, subscription and reset cards).
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { baseUrlLabel, isValidBaseUrl, summarizeErrorBody } from "../../opencode-console.js";
import { isCredentialRefName, uniqueStrings } from "../../util.js";
import { providerInfo } from "../catalog.js";
import {
	ProviderError,
	fetchJson,
	finiteNumber,
	isTransientProviderError,
	redactSecrets,
	toIso,
	transportFields,
	warnSink
} from "../common.js";
import { DEFAULT_GLM_API_KEY_ENV, GLM_KNOWN_REFS } from "./constants.js";
import { glmBases, glmBaseKind, glmQuotaUrl } from "./bases.js";
import { glmFailureMessage } from "./messages.js";
import { glmLimits, normalizeGlmUsage } from "./limits.js";
import { glmWallClockMs, readGlmUsageStats } from "./monitor.js";
import { readGlmBalance, readGlmResetCards, readGlmSubscription } from "./account.js";
import { glmCredentialKind } from "./regions.js";

/**
 * HTTP statuses that mean "this key is not known here" and nothing more: the
 * only failures after which the same token may be tried on the next GLM host.
 */
export const GLM_KEY_REJECTED_STATUSES = new Set([401, 403, 404]);

/**
 * Whether a failed GLM probe rejected the key (HTTP 401/403/404), as opposed to
 * not reaching the vendor at all (network, timeout, 5xx, 429, redirect) or
 * receiving an unusable answer.
 *
 * @param {unknown} error
 */
export function glmKeyRejected(error) {
	return error instanceof ProviderError
		&& error.code === "http-error"
		&& GLM_KEY_REJECTED_STATUSES.has(Number(error.httpStatus));
}

// ── the `success: false` envelope ───────────────────────────────────────────
// The quota endpoint answers HTTP 200 with `{ success: false, code?, msg }` for
// account-level failures. The business codes are the vendor's published table
// (docs.bigmodel.cn/cn/faq/api-code); the message stands in when no code came.

/** The site does not know this key (身份验证失败 / Token 过期 / 缺少 Authorization / 二次认证). */
const GLM_AUTH_CODES = new Set([1000, 1001, 1003, 1005]);
/** The site is throttling this caller (速率限制 / 访问量过大 / 使用上限 / 公平使用). */
const GLM_THROTTLE_CODES = new Set([1302, 1305, 1308, 1310, 1313, 1316, 1317, 1318, 1319, 1320, 1321]);
/** The vendor's own failure (内部错误 / API 调用失败 / 调用流程出错 / 网络错误). */
const GLM_SERVER_CODES = new Set([500, 1200, 1230, 1234]);
/** The account holds no usable plan on this site (套餐已到期 / 企业套餐已失效). */
const GLM_NO_PLAN_CODES = new Set([1309, 1314]);

const GLM_THROTTLE_TEXT = /限流|频率|频繁|上限|速率|访问量过大|公平使用|rate.?limit|too many|throttl|slow down/i;
const GLM_SERVER_TEXT = /系统异常|内部错误|服务器(?:错误|异常)|网络错误|服务(?:不可用|异常)|系统繁忙|繁忙|internal error|server error|service unavailable|bad gateway|gateway time-?out/i;
const GLM_REJECTED_TEXT = /不存在|未找到|未开通|未订阅|未购买|未查询|鉴权|认证|身份验证|签名|令牌|登录|已到期|已失效|过期|(?:not|no|without|doesn't|does not|无|未|没有).{0,24}(?:plan|subscription|套餐)|not (?:exist|found)|unauthori[s]ed|invalid (?:api )?key|invalid token|forbidden|log ?in|login/i;

/**
 * Classify the quota endpoint's failure envelope: `rejected` when this site
 * does not know the key or holds no plan for it (the only answer that sends
 * the token on to the other GLM host), `transient` when the site is throttling
 * or failing (the last good numbers cover it), and neither when it is a state
 * the user has to see (an unpaid account, …).
 *
 * @param {unknown} payload
 * @returns {{ rejected: boolean, transient: boolean, message: string } | null} null when the payload is not a failure envelope
 */
export function glmEnvelopeFailure(payload) {
	if (payload === null || typeof payload !== "object") return null;
	const record = /** @type {Record<string, any>} */ (payload);
	const nested = record.error !== null && typeof record.error === "object" && !Array.isArray(record.error) ? record.error : null;
	const code = finiteNumber(record.code ?? nested?.code);
	const success = record.success;
	const failure = success === false
		|| (success !== true && (code !== null && code !== 0 && code !== 200 || nested !== null) && glmLimits(payload) === null);
	if (!failure) return null;
	const raw = typeof record.msg === "string" && record.msg.trim() !== "" ? record.msg
		: typeof record.message === "string" && record.message.trim() !== "" ? record.message
			: typeof nested?.message === "string" ? nested.message : "";
	const message = redactSecrets(summarizeErrorBody(JSON.stringify({ message: raw })))
		|| (code === null ? "request unsuccessful" : `request unsuccessful (code ${code})`);
	let kind = null;
	if (code !== null) {
		if (GLM_AUTH_CODES.has(code) || GLM_NO_PLAN_CODES.has(code)) kind = "rejected";
		else if (GLM_THROTTLE_CODES.has(code)) kind = "throttle";
		else if (GLM_SERVER_CODES.has(code)) kind = "server";
	}
	if (kind === null) {
		if (GLM_THROTTLE_TEXT.test(message)) kind = "throttle";
		else if (GLM_SERVER_TEXT.test(message)) kind = "server";
		else if (GLM_REJECTED_TEXT.test(message)) kind = "rejected";
	}
	return {
		rejected: kind === "rejected",
		transient: kind === "throttle" || kind === "server",
		message
	};
}

/**
 * Time the auxiliary GLM planes (subscription, reset cards, usage statistics)
 * may take altogether. The quota call itself may use its full 15 s, and the
 * host abandons a provider read after 20 s: without a shared budget three
 * hanging auxiliary endpoints (5 s each, two of them in sequence) would make
 * the whole read time out and throw away a quota that had already arrived.
 */
const GLM_AUX_BUDGET_MS = 4_500;

// A plan rejection is distinct from a login failure. Never retry a bad
// credential or a throttled request against the billing endpoint.
export function glmMayHaveWallet(payload) {
	const code = finiteNumber(payload?.code);
	if (GLM_AUTH_CODES.has(code) || GLM_THROTTLE_CODES.has(code) || GLM_SERVER_CODES.has(code)) return false;
	return GLM_NO_PLAN_CODES.has(code)
		|| (payload?.success === false && /未开通|未订阅|未购买|no (?:active )?(?:plan|subscription)/i.test(payload.msg || ""));
}

/**
 * Read GLM Code Plan quota.
 *
 * The API uses a raw `Authorization: <token>` header (no Bearer prefix) and
 * answers HTTP 200 with `{ success: false, msg }` for account-level failures.
 * In `auto` region mode both the international (`api.z.ai`) and China
 * (`open.bigmodel.cn`) versions are probed; when both reject the token the
 * error names each version's answer instead of only the last probe. A
 * `regionHint` resolver (the harness's own GLM model route) puts the plan's
 * own host first, because one key can be answered by both hosts and only the
 * configured route says which plan the account actually bought.
 *
 * A probe only moves on to the next host when this one rejected the key
 * (HTTP 401/403/404, or a `success: false` envelope that says the site does
 * not know the key or holds no plan for it — "当前用户不存在coding plan"). A
 * network failure, timeout, 5xx, 429, redirect, unparsable body, a throttle or
 * a server error inside the envelope, or any other envelope failure ends the
 * read at once: the host was not answered properly or is busy, and the raw
 * token is never forwarded to another origin on such a failure. `config.baseUrl` is validated
 * before any credential is sent (https, or http on a loopback host; no user
 * info, query or fragment); an invalid one is ignored and `input.warn` told.
 *
 * `input.now` fixes "today" for the usage-statistics window (tests); the
 * auxiliary budget always runs on the real clock, and `input.auxBudgetMs`
 * shortens it (tests).
 *
 * @param {{
 *   config: { apiKeyEnv?: string, baseUrl?: string, region?: string, locale?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   regionHint?: (ref: string) => Promise<{ kind: "zai" | "bigmodel", source?: string } | null> | { kind: "zai" | "bigmodel", source?: string } | null,
 *   refs?: string[],
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 *   now?: () => number,
 *   auxBudgetMs?: number,
 * }} input
 */
export async function readGlm(input) {
	const { config, resolveCredential, fetchImpl = fetch, regionHint, refs: preferredRefs, now } = input;
	const auxBudgetMs = typeof input.auxBudgetMs === "number" && Number.isFinite(input.auxBudgetMs) && input.auxBudgetMs > 0
		? input.auxBudgetMs
		: GLM_AUX_BUDGET_MS;
	const warn = warnSink(input.warn);
	// The host derives the refs from the configured GLM model route, so a
	// machine carrying both the China and the international key reads the plan
	// its chat traffic uses. A direct caller that names a ref keeps it first;
	// the schema default is only a placeholder (README「凭据」), so without a
	// chosen ref the documented order applies and the China-named key is read
	// before the international one.
	const refs = Array.isArray(preferredRefs)
		? uniqueStrings(preferredRefs).filter(isCredentialRefName)
		: uniqueStrings(
			typeof config.apiKeyEnv === "string" && config.apiKeyEnv.trim() !== "" && config.apiKeyEnv.trim() !== DEFAULT_GLM_API_KEY_ENV
				? [config.apiKeyEnv, ...GLM_KNOWN_REFS]
				: GLM_KNOWN_REFS
		).filter(isCredentialRefName);
	const credential = await resolveCredential(refs);
	if (credential === null) {
		const primary = refs[0] ?? DEFAULT_GLM_API_KEY_ENV;
		const alternatives = refs.filter((ref) => ref !== primary).slice(0, 2);
		throw new ProviderError(
			"no-credential",
			`GLM Code Plan: no API key (set ${primary}${alternatives.length === 0 ? "" : ", or " + alternatives.join(" / ")})`,
			{ account: { ref: primary, id: null, name: "" } }
		);
	}

	/**
	 * Auto mode only: ask the harness which Code Plan version its own GLM model
	 * route targets. A pinned region or an explicit base URL already says it,
	 * and a broken loader must fall back to the default probe order.
	 * @type {{ kind: "zai" | "bigmodel", source: string } | null}
	 */
	let hint = null;
	// An invalid custom base never receives the token: it is dropped here, so
	// the probe order falls back to the configured region (or reports a custom
	// region without an endpoint) instead of sending credentials to it.
	const explicitBase = typeof config.baseUrl === "string" && config.baseUrl.trim().length > 0;
	const baseValid = !explicitBase || isValidBaseUrl(config.baseUrl);
	if (explicitBase && !baseValid) {
		warn(`glmBaseUrl ${baseUrlLabel(config.baseUrl)} is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — ignoring it`);
	}
	const autoRegion = config.region !== "zai" && config.region !== "bigmodel" && config.region !== "custom";
	if (autoRegion && !(explicitBase && baseValid)) {
		if (typeof regionHint === "function") {
			try {
				const answer = await regionHint(credential.ref);
				if (answer !== null && typeof answer === "object" && (answer.kind === "zai" || answer.kind === "bigmodel")) {
					hint = { kind: answer.kind, source: typeof answer.source === "string" ? answer.source : "" };
				}
			} catch {
				// an unavailable loader only loses the hint, not the read
			}
		}
		// A direct caller (the desktop panel has no DSH loader) can still infer
		// the plan from the credential that actually resolved: a China-named ref
		// is asked first even though api.z.ai would also accept the key. The
		// answering host still decides the badge below.
		if (hint === null) {
			const credentialKind = glmCredentialKind(credential.ref);
			if (credentialKind !== null) hint = { kind: credentialKind, source: "credential" };
		}
	}

	const bases = glmBases({ ...config, baseUrl: explicitBase && baseValid ? config.baseUrl : "", regionHint: hint === null ? null : hint.kind });
	if (bases.length === 0) {
		throw new ProviderError("no-endpoint", "GLM Code Plan: custom region needs glmBaseUrl", {
			account: { ref: credential.ref, id: null, name: "" }
		});
	}
	/** One failed probe; `kind` names the version for the aggregated message. */
	const failures = [];
	let lastError = null;
	/** One probe's answer for the aggregated message and the diagnostics; the vendor may echo the token, so it is redacted here once. */
	const recordFailure = (kind, base, text, transient) => {
		failures.push({ kind, base, error: redactSecrets(text, [credential.value]), transient });
	};
	for (const base of bases) {
		const kind = glmBaseKind(base);
		const wallet = async () => {
			const balance = await readGlmBalance(fetchImpl, base, credential.value, auxBudgetMs);
			return balance && {
				...providerInfo("glm"), name: "GLM", status: "ok", source: "credential:" + credential.ref,
				account: { ref: credential.ref, id: null, name: "" }, plan: null, balance, windows: [],
				meta: { balanceOnly: true, region: base, regionKind: kind }
			};
		};
		let payload;
		try {
			payload = await fetchJson(
				fetchImpl,
				glmQuotaUrl(base),
				{
					headers: {
						// The GLM quota endpoint expects the raw token, not a Bearer scheme.
						Authorization: String(credential.value).replace(/^Bearer\s+/i, ""),
						"Content-Type": "application/json",
						"Accept-Language": "en-US,en"
					}
				},
				`GLM Code Plan (${base})`
			);
		} catch (error) {
			lastError = error;
			recordFailure(kind, base, error instanceof Error ? error.message : String(error), isTransientProviderError(error));
			// Only a rejected key justifies sending the token to the next host.
			// A host that failed on the wire was never asked properly, so the
			// credential stops here and the read reports that failure.
			if (!glmKeyRejected(error)) break;
			continue;
		}
		const envelope = glmEnvelopeFailure(payload);
		if (envelope !== null) {
			if (glmMayHaveWallet(payload)) {
				const result = await wallet();
				if (result) return result;
			}
			lastError = new ProviderError(
				"api-error",
				`GLM Code Plan (${base}): ${envelope.message}`,
				envelope.rejected ? { rejected: true } : envelope.transient ? { transient: true } : {}
			);
			recordFailure(kind, base, envelope.message, envelope.transient);
			// Only "this site does not know the key / holds no plan for it" is
			// the next site's business. A throttle, an outage or any other
			// account state of this site is reported as it is: sending the
			// token on would ask a second host while the first is busy, and
			// could hide the first site's answer.
			if (!envelope.rejected) break;
			continue;
		}
		let windows;
		try {
			windows = normalizeGlmUsage(payload);
		} catch (error) {
			if (payload?.success === true && !payload.error) {
				const result = await wallet();
				if (result) return result;
			}
			// The key was accepted but the answer is not a quota payload: the host
			// is reachable, so there is nothing the next host could answer better.
			lastError = error;
			recordFailure(kind, base, error instanceof Error ? error.message : String(error), false);
			break;
		}
		const data = payload?.data !== null && typeof payload?.data === "object" ? payload.data : {};
		// The envelope variants put the plan beside the limits at the top level
		// or under `data` (see `glmLimits`); both are read.
		const planName = [data.planName, data.plan, data.packageName, data.level, payload.planName, payload.plan, payload.packageName, payload.level]
			.find((value) => typeof value === "string" && value.length > 0) ?? null;
		const accountName = [data.userName, data.user?.name, data.name, payload.userName, payload.user?.name, payload.name]
			.find((value) => typeof value === "string" && value.length > 0) ?? "";
		const creditPlan = windows.some((window) => window.unit === "credits");
		// The quota answered on this base, so its monitor/subscription/reset-card
		// data plane uses the same host and credential. The subscription is read
		// first: the usage statistics window follows its billing period. The
		// reset-card inventory runs alongside it. All three are best-effort and
		// share one time budget (GLM_AUX_BUDGET_MS), so a missing or hanging
		// endpoint neither fails the quota read nor outlives the host's timeout.
		const deadline = Date.now() + auxBudgetMs;
		const left = () => deadline - Date.now();
		const balanceTask = readGlmBalance(fetchImpl, base, credential.value, left());
		const [subscription, resetCards] = await Promise.all([
			readGlmSubscription(fetchImpl, base, credential.value, { timeoutMs: left() }),
			readGlmResetCards(fetchImpl, base, credential.value, { timeoutMs: left() })
		]);
		const usage = left() > 0
			? await readGlmUsageStats(fetchImpl, base, credential.value, {
				creditPlan,
				subscription,
				timeoutMs: left(),
				...(typeof now === "function" ? { now: now() } : {})
			})
			: null;
		// The canonical plan names the billing period the subscription read
		// reported (BigModel's UTC+8 stamps), the way the MiniMax adapter does.
		const balance = await balanceTask;
		const periodStart = toIso(glmWallClockMs(subscription?.currentRenewTime));
		const periodEnd = toIso(glmWallClockMs(subscription?.nextRenewTime));
		return {
			...providerInfo("glm"),
			status: "ok",
			account: { ref: credential.ref, id: null, name: accountName },
			plan: {
				id: null,
				name: planName ?? "GLM Code Plan",
				status: null,
				periodStart,
				periodEnd,
				totalCredits: null
			},
			source: `credential:${credential.ref}`,
			requested: null,
			fallback: null,
			...(balance ? { balance } : {}),
			windows,
			meta: {
				region: base,
				regionKind: kind,
				// Only present when auto mode was told which plan to ask first;
				// the badge still names the host that answered.
				...(hint === null ? {} : {
					regionHint: hint.kind,
					...(hint.source === "" ? {} : { regionHintFrom: hint.source })
				}),
				...(usage === null ? {} : { usage }),
				...(subscription === null ? {} : { subscription }),
				...(resetCards === null ? {} : { resetCards })
			}
		};
	}

	// Only a read where every probed version failed on the wire is transient:
	// one rejected answer (401/403, a vendor `success: false`) means the setup
	// is wrong and the user has to see it, whatever the last probe happened to
	// return. Transport fields survive the re-throw so the host classifies the
	// same way `isTransientProviderError` would.
	const transient = failures.length > 0 && failures.every((failure) => failure.transient === true);
	throw new ProviderError(
		lastError instanceof ProviderError ? lastError.code : "read-failed",
		glmFailureMessage(failures, config.locale),
		{
			account: { ref: credential.ref, id: null, name: "" },
			...transportFields(lastError),
			// Always explicit: a mixed read (one refusal, one wire failure) must
			// not inherit the last probe's transient code and hide the refusal.
			transient,
			// Every probed version's answer stays on the payload for diagnostics
			// (settings tooltips / future row rendering).
			meta: { attempts: failures }
		}
	);
}
