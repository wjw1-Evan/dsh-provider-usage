// @ts-check
/**
 * dsh-multi-provider-usage — Command Code adapter.
 *
 * Reads the Command Code billing summary and turns its monthly, 5-hour and
 * weekly limits into the canonical windows, plus the local auth-file fallback.
 * Split out of lib/providers.js; behaviour is unchanged.
 */

import { homedir } from "node:os";
import { join } from "node:path";
import { readRegularFileSync, summarizeErrorBody } from "../opencode-console.js";
import { isCredentialRefName, uniqueStrings } from "../util.js";
import { providerInfo } from "./catalog.js";
import {
	ProviderError,
	fetchJson,
	finiteNumber,
	isTransientProviderError,
	makeWindow,
	pickBaseUrl,
	warnSink
} from "./common.js";
// ── Command Code ───────────────────────────────────────────────────────────

export const DEFAULT_COMMAND_CODE_BASE_URL = "https://api.commandcode.ai";
export const DEFAULT_COMMAND_CODE_API_KEY_ENV = "COMMANDCODE_API_KEY";

/** Plan totals documented by the Command Code CLI (credits). */
const COMMAND_CODE_PLAN_TOTALS = {
	"individual-go": 10,
	"individual-go-v1": 10,
	"individual-goat": 70,
	"individual-pro": 30,
	"individual-pro-v1": 80,
	"individual-provider": 15,
	"individual-max": 150,
	"individual-ultra": 300,
	"teams-pro": 40
};
const COMMAND_CODE_PLAN_NAMES = {
	"individual-go": "Go",
	"individual-go-v1": "Go",
	"individual-goat": "GOAT",
	"individual-pro": "Pro",
	"individual-pro-v1": "Pro",
	"individual-provider": "Provider",
	"individual-max": "Max",
	"individual-ultra": "Ultra",
	"teams-pro": "Teams Pro"
};
const COMMAND_CODE_PLAN_IDS = Object.keys(COMMAND_CODE_PLAN_TOTALS).sort((a, b) => b.length - a.length);

/** Resolve a subscription plan id to its display name and monthly credit total. */
export function commandCodePlan(planId) {
	if (typeof planId !== "string" || planId.length === 0) return null;
	const normalized = planId.toLowerCase().replace(/_/g, "-");
	const id = COMMAND_CODE_PLAN_IDS.find((candidate) => normalized.startsWith(candidate));
	if (id === undefined) return { id: normalized, name: planId, totalCredits: null };
	return { id, name: COMMAND_CODE_PLAN_NAMES[id] ?? id, totalCredits: COMMAND_CODE_PLAN_TOTALS[id] ?? null };
}

/** Expand `~` in a user-supplied path (environment variables are not expanded). */
function expandHome(pathValue) {
	const raw = String(pathValue ?? "").trim();
	if (raw === "") return join(homedir(), ".commandcode", "auth.json");
	if (raw === "~") return homedir();
	if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
	return raw;
}

/**
 * Whether a `success: false` envelope describes a condition that goes away
 * by itself: the vendor's HTTP 200 spelling of a throttle or an outage
 * (429/5xx). HTTP itself would make those transient — stale numbers instead
 * of an error card — so the envelope must too, or the same rate limit is a
 * blip on one path and a red card on the other. Only an explicit marker in
 * the envelope's code/type fields or the usual wording counts; a refusal
 * (permission, no subscription, bad key) stays a hard failure.
 * @param {unknown} body
 */
function transientEnvelope(body) {
	if (body === null || typeof body !== "object") return false;
	const error = body.error !== null && typeof body.error === "object" ? body.error : {};
	const codes = [body.code, body.type, body.errorCode, body.status, error.code, error.type, error.errorCode, error.status]
		.filter((value) => typeof value === "string" || typeof value === "number")
		.join(" ");
	if (/\b(?:429|500|502|503|504)\b|rate[\s_-]?limit|unavailable|timeout|timed[\s_-]?out|internal|server[\s_-]?error/i.test(codes)) return true;
	const message = [body.message, body.msg, error.message, error.msg]
		.filter((value) => typeof value === "string")
		.join(" ");
	return /rate[\s_-]?limit|too many requests|temporarily unavailable|service unavailable|internal (?:server )?error|timed?[\s_-]?out/i.test(message);
}

/** Read a Command Code CLI auth file and return its API key, if any. */
export function readCommandCodeAuthFile(pathValue) {
	const path = expandHome(pathValue);
	const text = readRegularFileSync(path);
	if (text === null) return null;
	try {
		const parsed = JSON.parse(text);
		for (const key of ["apiKey", "api_key", "token", "accessToken"]) {
			if (typeof parsed?.[key] === "string" && parsed[key].length > 0) {
				return { key: parsed[key], path, userName: typeof parsed.userName === "string" ? parsed.userName : "" };
			}
		}
	} catch {
		// absent / unreadable auth file is the same as "not configured"
	}
	return null;
}

/**
 * Read Command Code quota from its billing/usage APIs.
 *
 * The CLI's `/v1/billing/credits` response supplies the 5-hour and weekly
 * windows, `/v1/billing/subscriptions` supplies the billing period, and
 * `/v1/usage/summary` supplies period spend. Monthly utilization is
 * `totalCost / (totalCost + remaining credits)`, which is the same relation the
 * official CLI exposes (and what its usage screen displays).
 *
 * `config.baseUrl` is validated before any credential is sent: it must be an
 * https URL (http only for a loopback host) without user info, query or
 * fragment, otherwise the public default is used and `input.warn` is told.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, baseUrl?: string, authFile?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 * }} input
 */
export async function readCommandCode(input) {
	const { config, resolveCredential, fetchImpl = fetch } = input;
	const warn = warnSink(input.warn);
	const refs = uniqueStrings([config.apiKeyEnv, DEFAULT_COMMAND_CODE_API_KEY_ENV]).filter(isCredentialRefName);
	const credential = await resolveCredential(refs);
	let auth = null;
	let source = null;
	let accountRef = "";
	if (credential !== null) {
		auth = credential.value;
		source = `credential:${credential.ref}`;
		accountRef = credential.ref;
	} else {
		const file = readCommandCodeAuthFile(config.authFile);
		if (file !== null) {
			auth = file.key;
			source = "auth-file";
			accountRef = file.path;
		}
	}
	if (auth === null) {
		throw new ProviderError(
			"no-credential",
			`Command Code: no API key (set ${refs[0] ?? DEFAULT_COMMAND_CODE_API_KEY_ENV}, or sign in with the Command Code CLI)`,
			{ account: { ref: refs[0] ?? DEFAULT_COMMAND_CODE_API_KEY_ENV, id: null, name: "" } }
		);
	}

	const baseUrl = pickBaseUrl([["commandCodeBaseUrl", config.baseUrl]], DEFAULT_COMMAND_CODE_BASE_URL, warn);
	const headers = {
		Authorization: `Bearer ${auth}`,
		"Content-Type": "application/json",
		"User-Agent": "dsh-multi-provider-usage"
	};
	/**
	 * One billing read. The vendor answers HTTP 200 with a `success: false`
	 * envelope for interface-level failures (rate limit, permission, …), which
	 * used to be parsed as data and then surface as a generic "no usable quota
	 * windows" error. Treat the envelope as the error it is — a transient one
	 * when it spells out a throttle or an outage, the same as its HTTP status.
	 *
	 * `transient` says whether the failure was transport-level (the request
	 * never got an answer) or a vendor-declared throttle/outage. Only those
	 * are allowed to disappear into a stale fallback; any other vendor
	 * failure is always reported.
	 * @param {string} path
	 */
	const get = async (path) => {
		const label = `Command Code ${path.split("?")[0]}`;
		try {
			const body = await fetchJson(fetchImpl, baseUrl + path, { headers }, label);
			if (body !== null && typeof body === "object" && body.success === false) {
				// Only the envelope's message field, redacted and bounded: the rest of
				// the body never reaches an error message.
				const detail = summarizeErrorBody(JSON.stringify(body)) || "request unsuccessful";
				return { data: null, error: `${label}: ${detail}`, transient: transientEnvelope(body) };
			}
			return { data: body, error: null, transient: false };
		} catch (error) {
			return {
				data: null,
				error: error instanceof Error ? error.message : String(error),
				httpStatus: error instanceof ProviderError ? error.httpStatus : undefined,
				transient: isTransientProviderError(error)
			};
		}
	};

	// Select one API version for the whole read. A missing subscription or a
	// rejected key does not indicate that the server lacks v1.
	let version = "v1";
	let whoamiResult = await get("/v1/whoami?limits=1");
	if (whoamiResult.httpStatus === 404 || whoamiResult.httpStatus === 410) {
		version = "alpha";
		whoamiResult = await get("/alpha/whoami?limits=1");
	}
	const orgId = whoamiResult.data?.org?.id;
	const billingRead = (path, since = null) => {
		const params = new URLSearchParams();
		if (version === "v1" && typeof orgId === "string" && orgId.trim()) params.set("orgId", orgId);
		if (since !== null) params.set("since", since);
		return get(`/${version}/${path}${params.size ? "?" + params : ""}`);
	};
	const [subscriptionResult, creditsResult] = await Promise.all([
		billingRead("billing/subscriptions"),
		billingRead("billing/credits")
	]);
	const subscription = subscriptionResult.data?.data ?? null;
	// The subscription owns the billing period. When it fails the summary's own
	// period start still scopes the numbers: the vendor answers the current
	// billing period, and `periodBasis` says so explicitly.
	const subscriptionStart = typeof subscription?.currentPeriodStart === "string" ? subscription.currentPeriodStart : null;
	const summaryResult = await billingRead("usage/summary", subscriptionStart);
	const summary = summaryResult.data ?? null;
	const summaryStart = typeof summary?.periodStart === "string" ? summary.periodStart : null;
	const periodStart = subscriptionStart ?? summaryStart;
	const periodEnd = typeof subscription?.currentPeriodEnd === "string" ? subscription.currentPeriodEnd : null;
	// Trust summary-derived spend only when it is scoped to the billing period:
	// an unscoped summary would otherwise move the plan bar to an arbitrary
	// range without any reset time to explain it.
	const periodScoped = subscriptionStart !== null
		|| (summaryStart !== null && (summary?.periodBasis === undefined || summary?.periodBasis === null || summary?.periodBasis === "billing-period"));
	const credits = creditsResult.data?.credits ?? null;
	const windowLimits = creditsResult.data?.windowLimits ?? null;

	// Every failed call, split by whether it was a transport hiccup or a real
	// answer. A read where every failure was transport-level (`fetch failed`,
	// timeout, 5xx, 429) or a vendor throttle/outage envelope is `transient`:
	// the host answers with the provider's last good numbers instead of an
	// error card. A missing/rejected key or any other vendor `success: false`
	// is never transient, so it still reaches the user.
	const failures = [whoamiResult, subscriptionResult, creditsResult, summaryResult].filter((result) => result.error !== null);
	const errors = failures.map((result) => result.error);
	const hardErrors = failures.filter((result) => result.transient !== true).map((result) => result.error);
	const allTransient = failures.length > 0 && failures.every((result) => result.transient === true);
	if (whoamiResult.data === null && creditsResult.data === null && subscriptionResult.data === null && summaryResult.data === null) {
		throw new ProviderError("read-failed", `Command Code: ${errors.join("; ") || "all billing endpoints failed"}`, { transient: allTransient });
	}

	const whoami = whoamiResult.data ?? null;
	const planId = typeof subscription?.planId === "string" ? subscription.planId : null;
	const planInfo = commandCodePlan(planId);
	const accountName = typeof whoami?.user?.name === "string" && whoami.user.name.length > 0
		? whoami.user.name
		: typeof whoami?.user?.userName === "string" ? whoami.user.userName : "";
	const account = {
		ref: accountRef,
		id: typeof whoami?.user?.id === "string" ? whoami.user.id : null,
		name: accountName
	};
	const plan = planInfo === null ? null : {
		id: planInfo.id,
		name: planInfo.name,
		status: typeof subscription?.status === "string" ? subscription.status : null,
		periodStart,
		periodEnd,
		totalCredits: planInfo.totalCredits
	};

	const windows = [];

	// Monthly credits: the plan bar tracks the plan's own credit pool only.
	// `summary.totalCost` also counts purchased and free ("Extra Credits")
	// spend, so using it as the numerator/denominator moved the plan bar
	// whenever top-up credits were consumed (their sum still = totalCost).
	// Purchased and free credits stay in `meta.monthly` and the top-up balance.
	const used = finiteNumber(summary?.totalCost);
	const planUsed = periodScoped ? finiteNumber(summary?.totalMonthlyCredits) : null;
	const monthlyRemaining = finiteNumber(credits?.monthlyCredits);
	const purchasedRemaining = finiteNumber(credits?.purchasedCredits);
	const freeRemaining = finiteNumber(credits?.freeCredits);
	const planTotal = planInfo === null ? null : planInfo.totalCredits;
	// The credits endpoint is the only source for the top-up balance. When it
	// fails, or answers without either credit pool, the widget still needs to
	// say why instead of leaving the balance slot blank.
	const balanceError = creditsResult.error === null ? null : `Command Code balance: ${creditsResult.error}`;
	const balanceMissing = creditsResult.error === null && purchasedRemaining === null && freeRemaining === null;
	// Plan-scoped spend: the vendor's own counter wins; otherwise derive it
	// from the plan total minus what is left (same relation as the CLI).
	const planSpent = planUsed ?? (planTotal !== null && monthlyRemaining !== null
		? planTotal - Math.max(0, monthlyRemaining)
		: null);
	let monthlyCap = null;
	let monthlyPercent = null;
	if (planSpent !== null && planTotal !== null && monthlyRemaining !== null) {
		// `monthlyRemaining` only arrives with a working credits read; without
		// it there is no balance and no rolling windows either, so the provider
		// reports the failure instead of a lone monthly bar.
		monthlyCap = planTotal;
		monthlyPercent = planTotal > 0 ? (planSpent / planTotal) * 100 : 0;
	} else if (planSpent !== null && monthlyRemaining !== null) {
		monthlyCap = planSpent + monthlyRemaining;
		monthlyPercent = monthlyCap > 0 ? (planSpent / monthlyCap) * 100 : 0;
	} else if (periodScoped && used !== null && monthlyRemaining !== null) {
		// Unknown plan and no plan-scoped counter: best effort over total spend.
		monthlyCap = used + monthlyRemaining;
		monthlyPercent = monthlyCap > 0 ? (used / monthlyCap) * 100 : 0;
	}
	let monthlyWindow = null;
	if (monthlyPercent !== null) {
		const start = periodStart === null ? null : Date.parse(periodStart);
		const end = periodEnd === null ? null : Date.parse(periodEnd);
		// The usage summary spans exactly the billing period, so its token
		// count is the monthly window's token usage. `totalTokens` wins; fall
		// back to in + out when the vendor omits the combined field.
		const summaryTokens = finiteNumber(summary?.totalTokens);
		const tokensIn = finiteNumber(summary?.totalTokensIn);
		const tokensOut = finiteNumber(summary?.totalTokensOut);
		// The summary's token count is the monthly window's only when it covers
		// the billing period; an unscoped (last-7-days) summary must not label
		// its tokens as this month's.
		const monthlyTokens = periodScoped
			? summaryTokens ?? (tokensIn !== null && tokensOut !== null ? tokensIn + tokensOut : null)
			: null;
		monthlyWindow = makeWindow("monthly", monthlyPercent, {
			status: monthlyPercent >= 100 ? "exceeded" : "ok",
			resetsAt: periodEnd,
			windowMs: Number.isFinite(start) && Number.isFinite(end) && end > start ? end - start : null,
			tokensUsed: monthlyTokens
		});
	}

	// 5-hour and weekly rolling windows. `resetAt` is epoch milliseconds and 0
	// when the window has not started / is unlimited.
	for (const [key, label] of [["five-hour", "fiveHour"], ["weekly", "weekly"]]) {
		// One corrupt limit (unparseable reset time, throwing getter, …) must
		// cost only its own window: the rest of the read, including account,
		// plan and balance, is still returned.
		try {
			const limit = windowLimits?.[label];
			if (limit === null || typeof limit !== "object") continue;
			const cap = finiteNumber(limit.cap);
			const windowUsed = finiteNumber(limit.used);
			if (cap === null || windowUsed === null || cap <= 0) continue;
			const percent = (windowUsed / cap) * 100;
			windows.push(makeWindow(key, percent, {
				status: limit.exceeded === true || percent >= 100 ? "exceeded" : "ok",
				resetsAt: limit.resetAt,
				used: windowUsed,
				cap,
				unit: "credits"
			}));
		} catch {
			continue;
		}
	}
	// The monthly billing window always renders last for Command Code.
	if (monthlyWindow !== null) windows.push(monthlyWindow);

	const extraCredits = purchasedRemaining !== null || freeRemaining !== null
		? (purchasedRemaining ?? 0) + (freeRemaining ?? 0)
		: null;
	const balance = extraCredits === null ? null : {
		amount: extraCredits,
		currency: "USD",
		labelKey: "balance.extra",
		source: "command-code-credits",
		details: { purchased: purchasedRemaining, free: freeRemaining }
	};

	if (windows.length === 0) {
		// The credits request carries the windows, so a failure there leaves
		// nothing to render; name the underlying error instead of a generic
		// "no usable windows" (the 5xx used to be swallowed into meta.errors).
		const cause = errors.length === 0 ? "" : ` (${errors.join("; ")})`;
		throw new ProviderError("invalid-response", `Command Code: billing responses contained no usable quota windows${cause}`, {
			account,
			plan,
			balance,
			// Only transport-level failures may fall back to the last good read;
			// one hard failure (rejected key, vendor error) keeps the card.
			transient: failures.length > 0 && hardErrors.length === 0,
			meta: { errors, ...(balanceError === null ? {} : { balanceError }) }
		});
	}

	// Useful diagnostics for the settings page and the chat command.
	const totalDays = periodStart !== null && periodEnd !== null
		? (Date.parse(periodEnd) - Date.parse(periodStart)) / 86400e3
		: null;
	const elapsedDays = periodStart !== null
		? (Date.now() - Date.parse(periodStart)) / 86400e3
		: null;
	// The projection answers "when do the plan credits run out", so it follows
	// plan spend only — top-up credits have their own balance.
	const projectedSpend = planSpent ?? (periodScoped ? used : null);
	const dailyRate = projectedSpend !== null && elapsedDays !== null && elapsedDays > 0 ? projectedSpend / elapsedDays : null;
	const runsOutInDays = dailyRate !== null && dailyRate > 0 && monthlyRemaining !== null ? monthlyRemaining / dailyRate : null;

	return {
		...providerInfo("command-code"),
		status: "ok",
		account,
		plan,
		source,
		requested: null,
		fallback: null,
		balance,
		windows,
		meta: {
			planId,
			// Only failures worth showing: a transient call (timeout, 5xx, …)
			// that left the rest of the read intact must not put "fetch failed"
			// in the tooltip.
			errors: hardErrors,
			...(balanceError === null ? {} : { balanceError }),
			...(balanceMissing ? { balanceMissing: true } : {}),
			...(periodStart !== null && periodEnd !== null
				? { period: { start: periodStart, end: periodEnd } }
				: {}),
			monthly: {
				// `used` stays the whole billing-period spend (it also feeds the
				// top-up story); `planUsed`/`cap`/`percent` are the plan bar.
				used,
				planUsed: planSpent,
				remaining: monthlyRemaining,
				purchased: purchasedRemaining,
				free: freeRemaining,
				extra: extraCredits,
				cap: monthlyCap,
				percent: monthlyPercent,
				periodBasis: summary?.periodBasis ?? null
			},
			totals: summary === null ? null : {
				requests: summary.totalCount ?? null,
				successRate: summary.successRate ?? null,
				completed: summary.completedCount ?? null,
				failed: summary.failedCount ?? null,
				tokensIn: summary.totalTokensIn ?? null,
				tokensOut: summary.totalTokensOut ?? null
			},
			projection: {
				elapsedDays: Number.isFinite(elapsedDays) ? elapsedDays : null,
				totalDays: Number.isFinite(totalDays) ? totalDays : null,
				dailyRate,
				runsOutInDays
			}
		}
	};
}
