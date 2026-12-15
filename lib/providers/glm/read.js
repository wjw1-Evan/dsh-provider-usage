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
	isTransientProviderError,
	transportFields,
	warnSink
} from "../common.js";
import { DEFAULT_GLM_API_KEY_ENV, GLM_KNOWN_REFS } from "./constants.js";
import { glmBases, glmBaseKind, glmQuotaUrl } from "./bases.js";
import { glmFailureMessage } from "./messages.js";
import { normalizeGlmUsage } from "./limits.js";
import { readGlmUsageStats } from "./monitor.js";
import { readGlmResetCards, readGlmSubscription } from "./account.js";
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
 * (HTTP 401/403/404 or the vendor's `success: false` envelope). A network
 * failure, timeout, 5xx, 429, redirect or unparsable body ends the read at
 * once: the host was not answered properly, and the raw token is never
 * forwarded to another origin on such a failure. `config.baseUrl` is validated
 * before any credential is sent (https, or http on a loopback host; no user
 * info, query or fragment); an invalid one is ignored and `input.warn` told.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, baseUrl?: string, region?: string, locale?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   regionHint?: (ref: string) => Promise<{ kind: "zai" | "bigmodel", source?: string } | null> | { kind: "zai" | "bigmodel", source?: string } | null,
 *   refs?: string[],
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 * }} input
 */
export async function readGlm(input) {
	const { config, resolveCredential, fetchImpl = fetch, regionHint, refs: preferredRefs } = input;
	const warn = warnSink(input.warn);
	// The host derives the refs from the configured GLM model route, so a
	// machine carrying both the China and the international key reads the plan
	// its chat traffic uses. Direct callers keep the configured ref first.
	const refs = Array.isArray(preferredRefs)
		? uniqueStrings(preferredRefs).filter(isCredentialRefName)
		: uniqueStrings([config.apiKeyEnv, ...GLM_KNOWN_REFS]).filter(isCredentialRefName);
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
	for (const base of bases) {
		const kind = glmBaseKind(base);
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
			failures.push({
				kind,
				base,
				error: error instanceof Error ? error.message : String(error),
				transient: isTransientProviderError(error)
			});
			// Only a rejected key justifies sending the token to the next host.
			// A host that failed on the wire was never asked properly, so the
			// credential stops here and the read reports that failure.
			if (!glmKeyRejected(error)) break;
			continue;
		}
		if (payload?.success === false) {
			// Only the envelope's message field, redacted and bounded like every
			// other upstream error text.
			const raw = typeof payload.msg === "string" && payload.msg.length > 0
				? payload.msg
				: typeof payload.message === "string" && payload.message.length > 0 ? payload.message : "request unsuccessful";
			const message = summarizeErrorBody(JSON.stringify({ message: raw })) || "request unsuccessful";
			lastError = new ProviderError("api-error", `GLM Code Plan (${base}): ${message}`);
			failures.push({ kind, base, error: message, transient: false });
			continue;
		}
		let windows;
		try {
			windows = normalizeGlmUsage(payload);
		} catch (error) {
			// The key was accepted but the answer is not a quota payload: the host
			// is reachable, so there is nothing the next host could answer better.
			lastError = error;
			failures.push({
				kind,
				base,
				error: error instanceof Error ? error.message : String(error),
				transient: false
			});
			break;
		}
		const data = payload?.data !== null && typeof payload?.data === "object" ? payload.data : {};
		const planName = [data.planName, data.plan, data.packageName, data.level]
			.find((value) => typeof value === "string" && value.length > 0) ?? null;
		const accountName = [data.userName, data.user?.name, data.name]
			.find((value) => typeof value === "string" && value.length > 0) ?? "";
		// The quota answered on this base, so its monitor/subscription/reset-card
		// data plane uses the same host and credential. The subscription is read
		// first: the usage statistics window follows its billing period. The
		// reset-card inventory runs alongside it; all three are best-effort, so a
		// missing endpoint never fails the quota read.
		const creditPlan = windows.some((window) => window.unit === "credits");
		const [subscription, resetCards] = await Promise.all([
			readGlmSubscription(fetchImpl, base, credential.value),
			readGlmResetCards(fetchImpl, base, credential.value)
		]);
		const usage = await readGlmUsageStats(fetchImpl, base, credential.value, { creditPlan, subscription });
		return {
			...providerInfo("glm"),
			status: "ok",
			account: { ref: credential.ref, id: null, name: accountName },
			plan: planName === null ? { id: null, name: "GLM Code Plan", status: null, periodStart: null, periodEnd: null, totalCredits: null } : {
				id: null,
				name: planName,
				status: null,
				periodStart: null,
				periodEnd: null,
				totalCredits: null
			},
			source: `credential:${credential.ref}`,
			requested: null,
			fallback: null,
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
