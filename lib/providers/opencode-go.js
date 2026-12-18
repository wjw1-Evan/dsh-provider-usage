// @ts-check
/**
 * dsh-multi-provider-usage — OpenCode GO adapter.
 *
 * Reads the OpenCode GO gateway quota (rolling / weekly / monthly windows),
 * the optional dsh-opencode-go service and the OpenCode console top-up balance.
 * Split out of lib/providers.js; behaviour is unchanged.
 */

import { readOpencodeBalance, readOpencodeUsage } from "../opencode-console.js";
import { isCredentialRefName, uniqueStrings } from "../util.js";
import { providerInfo } from "./catalog.js";
import {
	ProviderError,
	fetchJson,
	finiteNumber,
	isTransientProviderError,
	makeWindow,
	pickBaseUrl,
	transportFields,
	warnSink,
	withTimeout
} from "./common.js";
// ── OpenCode GO ────────────────────────────────────────────────────────────

export const DEFAULT_OPENCODE_BASE_URL = "https://opencode.ai/inference/go";
export const DEFAULT_OPENCODE_API_KEY_ENV = "OPENCODE_GO_API_KEY";

/**
 * Validate and canonicalize the gateway's `{ usage: { rolling, weekly, monthly } }`
 * payload (also accepts the flat shape `dsh-opencode-go`'s service returns).
 * Throws instead of turning absent data into zeroes.
 * @param {unknown} payload
 */
export function normalizeOpencodeUsage(payload) {
	const usage = payload !== null && typeof payload === "object" && payload.usage !== null && typeof payload.usage === "object"
		? payload.usage
		: payload;
	const out = [];
	for (const [key, windowKey] of [["rolling", "rolling"], ["weekly", "weekly"], ["monthly", "monthly"]]) {
		const row = usage?.[key];
		if (row === null || typeof row !== "object" || finiteNumber(row.percent) === null) {
			throw new ProviderError("invalid-response", `invalid usage payload: missing ${key}.percent`);
		}
		out.push(makeWindow(windowKey, row.percent, {
			status: typeof row.status === "string" ? row.status : "ok",
			resetsAt: row.resetsAt
		}));
	}
	return out;
}

/**
 * Probe the optional `dsh-opencode-go` integration without a network call.
 * @param {unknown} service - the `opencodeGoUsage` service, or null.
 * @param {{ found?: boolean, enabled?: boolean|null, account?: object, ref?: string, baseURL?: string|null } | null} entry
 */
export function probeOpencodeGo(service, entry) {
	if (!entry || entry.found !== true) {
		return {
			ok: false,
			reason: "not-installed",
			message: "dsh-opencode-go is not installed, or its profile entry is inactive",
			entryFound: false,
			enabled: null,
			service: service !== null && service !== undefined
		};
	}
	if (entry.enabled === false) {
		return {
			ok: false,
			reason: "entry-disabled",
			message: "dsh-opencode-go is installed but disabled in this profile",
			entryFound: true,
			enabled: false,
			service: service !== null && service !== undefined
		};
	}
	if (service === null || service === undefined || typeof service.read !== "function") {
		return {
			ok: false,
			reason: "service-unavailable",
			message: "dsh-opencode-go does not expose the opencodeGoUsage service (unsupported version)",
			entryFound: true,
			enabled: true,
			service: false
		};
	}
	return { ok: true, reason: null, message: null, entryFound: true, enabled: true, service: true };
}

/**
 * Whether a failed OpenCode GO read is the gateway's entitlement refusal.
 *
 * A 401/403 carrying `{"type":"error","error":{"type":"EntitlementError",
 * "message":"OpenCode Go subscription required."}}` means the API key itself
 * was accepted but its account has no OpenCode GO subscription. That is a
 * setup state of its own: retrying, or installing the optional
 * `dsh-opencode-go` integration, cannot create a subscription, so the failure
 * must read as "subscribe" rather than as a broken provider.
 * @param {unknown} error
 */
function opencodeEntitlementFailure(error) {
	if (error === null || typeof error !== "object") return false;
	const status = Number(/** @type {{ httpStatus?: unknown, status?: unknown }} */ (error).httpStatus
		?? /** @type {{ status?: unknown }} */ (error).status);
	if (status !== 401 && status !== 403) return false;
	const body = /** @type {{ body?: unknown, message?: unknown }} */ (error).body
		?? /** @type {{ message?: unknown }} */ (error).message;
	return /EntitlementError|OpenCode Go subscription required|subscription[_-]required/i.test(String(body ?? ""));
}

/**
 * How long a third-party quota service may take before the read is abandoned.
 * The service read and the built-in fallback run one after the other, inside
 * the host's 20 s provider budget (`PROVIDER_READ_TIMEOUT_MS`): 5 s here
 * leaves the 15 s HTTP timeout of the fallback intact. The service is in
 * process, so an answer that takes longer than this is not worth waiting for.
 */
const SERVICE_READ_TIMEOUT_MS = 5_000;

/** The abandonment's exact message; a `ProviderError` carrying it is the timeout. */
const SERVICE_TIMEOUT_MESSAGE = "OpenCode GO: the dsh-opencode-go usage service did not answer in time";

/**
 * How long a service that timed out is skipped before it is consulted again.
 *
 * A hanging `dsh-opencode-go` service used to cost its whole 15 s budget on
 * every poll, and squeezed the built-in fallback into what was left of the
 * host's 20 s read timeout — so the quota went stale every time. After one
 * timeout the service is skipped for a while and the fallback answers at
 * once; the first read after the pause probes it again. The pause is kept per
 * service instance (a plugin reload hands out a new one), so a test's stub
 * never affects another test.
 */
const SERVICE_BACKOFF_MS = 5 * 60_000;

/** @type {WeakMap<object, number>} service → epoch ms until which it is skipped */
const serviceBackoffUntil = new WeakMap();

/** Budget for the auxiliary console reads (balance and token usage): a slow console never delays the quota. */
const USAGE_READ_BUDGET_MS = 3_000;

/**
 * Start the optional OpenCode console balance read (never rejects).
 *
 * The balance is auxiliary like the token total, so it gets the same fixed
 * budget: a console that has not answered within `USAGE_READ_BUDGET_MS` is
 * abandoned (the host keeps the previous balance for a `balanceTransient`
 * result) instead of holding the quota result. The abandoned request still
 * ends on its own through its per-request timeout.
 */
function startOpencodeBalance(consoleConfig, resolveCredential, fetchImpl, warn = null) {
	if (consoleConfig === null || consoleConfig === undefined || consoleConfig.enabled !== true) {
		return Promise.resolve(null);
	}
	const read = readOpencodeBalance({ config: consoleConfig, resolveCredential, fetchImpl, warn })
		.then((balance) => ({ ok: true, balance }))
		.catch((error) => ({ ok: false, error }));
	const timedOut = () => ({
		ok: false,
		error: new ProviderError("read-failed", `OpenCode balance: the console did not answer within ${USAGE_READ_BUDGET_MS / 1000} s`, { transient: true })
	});
	return settleWithin(read, USAGE_READ_BUDGET_MS, () => {}, timedOut());
}

/**
 * Await a never-rejecting settled read for at most `ms`. Past the budget
 * `onTimeout` runs (cancelling the underlying requests) and the read resolves
 * to `fallback`, so a hanging upstream cannot hold the quota result hostage.
 * The abandoned read still settles on its own and is simply ignored.
 * @template T
 * @param {Promise<T>} read
 * @param {number} ms
 * @param {() => void} onTimeout
 * @param {T} fallback
 * @returns {Promise<T>}
 */
async function settleWithin(read, ms, onTimeout, fallback) {
	let timer = null;
	const timeout = new Promise((resolve) => {
		timer = setTimeout(() => {
			onTimeout();
			resolve(fallback);
		}, ms);
		// Not unref'd: while a read hangs, this timer is the only handle left,
		// and an unref'd one lets a one-shot process drain the event loop
		// instead of waiting the budget out. It is cleared as soon as the race
		// settles, so the process lifetime grows by at most `ms`.
	});
	return Promise.race([read, timeout]).finally(() => {
		if (timer !== null) clearTimeout(timer);
	});
}

/**
 * Start the optional OpenCode console token read for the monthly window.
 *
 * The console's v2 export groups by date and only takes a relative range, so
 * the plan period is expressed as UTC dates (the monthly window's reset minus
 * its length through today, exclusive tomorrow) and the reader filters the
 * widest export to it. The gateway reports only the reset instant, so the
 * length is the window default (30 days): the sum covers the whole UTC days
 * overlapping [reset − length, reset), which means a plan anchored on a
 * 31-day month loses its first day and a 28-day February counts two days of
 * the previous period — the known limit of a day-granularity export. A read
 * that cannot be scoped (no monthly window, no console config) simply yields
 * no token label.
 *
 * The read is auxiliary, so it gets a fixed budget: a console that has not
 * answered within `USAGE_READ_BUDGET_MS` is cancelled and recorded as a
 * transient diagnostic (`opencodeUsage: { ok: false, reason: "read-failed" }`)
 * instead of delaying the quota result.
 */
function startOpencodeUsage(consoleConfig, resolveCredential, fetchImpl, windows, warn = null) {
	if (consoleConfig === null || consoleConfig === undefined || consoleConfig.enabled !== true) {
		return Promise.resolve(null);
	}
	const monthly = Array.isArray(windows) ? windows.find((window) => window.key === "monthly") : null;
	const resetsAt = monthly === null || monthly === undefined ? NaN : Date.parse(monthly.resetsAt ?? "");
	if (!Number.isFinite(resetsAt) || resetsAt <= 0) return Promise.resolve(null);
	const windowMs = typeof monthly.windowMs === "number" && Number.isFinite(monthly.windowMs) && monthly.windowMs > 0
		? monthly.windowMs
		: 30 * 86400e3;
	const start = resetsAt - windowMs;
	if (!Number.isFinite(start) || start <= 0) return Promise.resolve(null);
	const from = new Date(start).toISOString().slice(0, 10);
	const to = new Date(Math.min(Date.now(), resetsAt) + 86400e3).toISOString().slice(0, 10);
	if (from >= to) return Promise.resolve(null);
	const controller = new AbortController();
	const read = readOpencodeUsage({ config: consoleConfig, resolveCredential, fetchImpl, from, to, signal: controller.signal, warn })
		.then((usage) => ({ ok: true, usage }))
		.catch((error) => ({ ok: false, error }));
	const timedOut = () => ({
		ok: false,
		error: new ProviderError("read-failed", `OpenCode usage: the console did not answer within ${USAGE_READ_BUDGET_MS / 1000} s`, { transient: true })
	});
	return settleWithin(read, USAGE_READ_BUDGET_MS, () => controller.abort(), timedOut());
}

/**
 * Linear burn-rate projections for the GO plan's weekly and monthly windows.
 *
 * Each window's percent is measured against its own cap, so the daily rate is
 * percentage points per day. A projection is only reported when the run-out
 * lands BEFORE the window resets; a date after the reset would be misleading
 * because the window renews first. The 5-hour window is skipped (too short and
 * bursty for a daily-rate projection).
 */
function opencodeProjections(windows, now = Date.now()) {
	const out = {};
	for (const key of ["weekly", "monthly"]) {
		const win = Array.isArray(windows) ? windows.find((window) => window.key === key) : null;
		if (win === null || win === undefined) continue;
		const percent = finiteNumber(win.percent);
		const resetsAt = Date.parse(win.resetsAt ?? "");
		const windowMs = finiteNumber(win.windowMs);
		if (percent === null || percent <= 0 || percent >= 100) continue;
		if (!Number.isFinite(resetsAt) || resetsAt <= 0 || windowMs === null || windowMs <= 0) continue;
		const elapsedDays = (now - (resetsAt - windowMs)) / 864e5;
		const remainingDays = (resetsAt - now) / 864e5;
		if (!Number.isFinite(elapsedDays) || elapsedDays <= 0 || !Number.isFinite(remainingDays) || remainingDays <= 0) continue;
		const dailyRate = percent / elapsedDays;
		const runsOutInDays = (100 - percent) / dailyRate;
		if (!Number.isFinite(runsOutInDays) || runsOutInDays <= 0 || runsOutInDays >= remainingDays) continue;
		out[key] = {
			elapsedDays,
			totalDays: windowMs / 864e5,
			dailyRate,
			runsOutInDays,
			remainingDays
		};
	}
	return out;
}

/**
 * Attach context that does not depend on the console read: the billing period
 * (monthly window start/end) and the burn-rate projections. Kept separate so a
 * missing console login still leaves the projection available.
 */
function attachOpencodeContext(result) {
	const windows = Array.isArray(result.windows) ? result.windows : [];
	const monthly = windows.find((window) => window.key === "monthly");
	const resetsAt = monthly === undefined ? NaN : Date.parse(monthly.resetsAt ?? "");
	const windowMs = monthly === undefined ? null : finiteNumber(monthly.windowMs);
	const period = Number.isFinite(resetsAt) && resetsAt > 0 && windowMs !== null && windowMs > 0
		? { start: new Date(resetsAt - windowMs).toISOString(), end: new Date(resetsAt).toISOString() }
		: null;
	const projections = opencodeProjections(windows);
	return {
		...result,
		meta: {
			...(result.meta ?? {}),
			...(period === null ? {} : { period }),
			...(Object.keys(projections).length === 0 ? {} : { projections })
		}
	};
}

/**
 * Project a settled console token read onto the provider result: the monthly
 * window carries the absolute count the widget renders after the label, and
 * the in/out/cache split plus request count ride in `meta.totals` for its
 * tooltip. A failed read is auxiliary — the quota is the point — so it is
 * recorded for diagnostics instead of failing the provider.
 *
 * A failure that only happened on the wire (the 3 s budget, a network blip,
 * a throttle) is marked `transient`: the label it lost may still be on the
 * host's last good read, which can carry it over the way it carries a balance.
 */
function attachOpencodeUsage(result, settled) {
	if (settled === null) return result;
	if (!settled.ok) {
		const error = settled.error;
		return {
			...result,
			meta: {
				...(result.meta ?? {}),
				opencodeUsage: {
					ok: false,
					reason: typeof error?.code === "string" ? error.code : "read-failed",
					...(isTransientProviderError(error) ? { transient: true } : {}),
					message: error instanceof Error ? error.message : String(error)
				}
			}
		};
	}
	const usage = settled.usage;
	return {
		...result,
		windows: result.windows.map((window) => window.key === "monthly"
			? { ...window, tokensUsed: usage.tokensUsed }
			: window),
		meta: {
			...(result.meta ?? {}),
			opencodeUsage: {
				ok: true,
				from: usage.from,
				to: usage.to,
				source: usage.source,
				...(typeof usage.orgName === "string" && usage.orgName.length > 0 ? { orgName: usage.orgName } : {})
			},
			totals: {
				tokensIn: usage.tokensIn,
				tokensOut: usage.tokensOut,
				tokensCached: usage.tokensCached,
				cacheHitRate: usage.cacheHitRate,
				requests: usage.requests
			},
			...(Array.isArray(usage.models) && usage.models.length > 0 ? { models: usage.models } : {})
		}
	};
}

/**
 * Project a settled balance read into public result fields.
 *
 * A failed read carries `balanceSetup` when the user can act on it (no console
 * login, an API-key-only login, or an expired/revoked session); the widget
 * turns that into a setup chip instead of a mute dash. A read that only failed
 * on the wire is `balanceTransient`: it is not an error to show — the quota
 * numbers are the point — and the host keeps the previous balance for it.
 */
function balanceFields(settled) {
	if (settled === null) return { balance: null, balanceError: null, balanceSetup: null, balanceTransient: false };
	if (settled.ok) return { balance: settled.balance, balanceError: null, balanceSetup: null, balanceTransient: false };
	const error = settled.error;
	const code = error?.code;
	if (isTransientProviderError(error)) {
		return { balance: null, balanceError: null, balanceSetup: null, balanceTransient: true };
	}
	return {
		balance: null,
		balanceError: error instanceof Error ? error.message : String(error),
		balanceSetup: code === "no-console-credential"
			? "no-credential"
			: code === "console-api-key"
				? "api-key"
				: code === "console-unauthorized" ? "expired" : null,
		balanceTransient: false
	};
}

/** Merge a settled balance read into one provider result. */
function attachBalance(result, settled) {
	const fields = balanceFields(settled);
	return {
		...result,
		balance: fields.balance,
		meta: {
			...(result.meta ?? {}),
			...(fields.balanceError === null ? {} : { balanceError: fields.balanceError }),
			...(fields.balanceSetup === null ? {} : { balanceSetup: fields.balanceSetup }),
			...(fields.balanceTransient ? { balanceTransient: true } : {})
		}
	};
}

/**
 * Build the OpenCode GO error result shared by every failure path: the
 * account, the integration probe, the fallback and the settled balance read
 * always travel together so the widget never hides the quota that did arrive.
 * `cause` (when there is one) carries the transport classification of the
 * error being replaced, so a 401 stays actionable and a network failure stays
 * transient.
 */
async function opencodeGoFailure(code, message, accountRef, probe, fallback, balancePromise, cause = null) {
	const balance = balanceFields(await balancePromise);
	return new ProviderError(code, message, {
		account: { ref: accountRef, id: null, name: "" },
		fallback,
		balance: balance.balance,
		...transportFields(cause),
		meta: {
			opencodeGo: probe,
			...(balance.balanceError === null ? {} : { balanceError: balance.balanceError }),
			...(balance.balanceSetup === null ? {} : { balanceSetup: balance.balanceSetup }),
			...(balance.balanceTransient ? { balanceTransient: true } : {})
		}
	});
}

/**
 * Read OpenCode GO quota.
 *
 * `source: "opencode-go"` prefers the live `dsh-opencode-go` service (so the
 * numbers follow its active account), then falls back to the official
 * `${baseUrl}/v1/usage` endpoint with a resolved credential. `source:
 * "builtin"` pins the HTTP path.
 *
 * `config.baseUrl` (and a probed plugin's `entry.baseURL`) are validated with
 * `isValidBaseUrl` before any credential is sent; an invalid value is reported
 * through `warn` and the default endpoint is used.
 *
 * A service that timed out is skipped for `serviceBackoffMs` (see
 * `SERVICE_BACKOFF_MS`); `serviceTimeoutMs` and `serviceBackoffMs` exist so
 * the hermetic tests can exercise both paths without real waits.
 *
 * @param {{
 *   config: { source?: string, apiKeyEnv?: string, baseUrl?: string, console?: object },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   service?: { read?: () => Promise<unknown> } | null,
 *   entry?: object | null,
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 *   serviceTimeoutMs?: number,
 *   serviceBackoffMs?: number,
 * }} input
 */
export async function readOpencodeGo(input) {
	const { config, resolveCredential, service = null, entry = null, fetchImpl = fetch } = input;
	const warn = warnSink(input.warn);
	const source = config.source === "builtin" ? "builtin" : "opencode-go";
	const probe = probeOpencodeGo(service, entry);
	const balancePromise = startOpencodeBalance(config.console, resolveCredential, fetchImpl, warn);
	const serviceTimeoutMs = Number.isFinite(input.serviceTimeoutMs) && input.serviceTimeoutMs > 0 ? input.serviceTimeoutMs : SERVICE_READ_TIMEOUT_MS;
	const serviceBackoffMs = Number.isFinite(input.serviceBackoffMs) && input.serviceBackoffMs >= 0 ? input.serviceBackoffMs : SERVICE_BACKOFF_MS;
	let fallback = null;

	if (source === "opencode-go") {
		if (probe.ok) {
			const skippedFor = (serviceBackoffUntil.get(service) ?? 0) - Date.now();
			if (skippedFor > 0) {
				fallback = {
					from: "opencode-go",
					reason: "read-failed",
					message: `${SERVICE_TIMEOUT_MESSAGE}; it is skipped for ${Math.ceil(skippedFor / 1000)} more s and the built-in endpoint answers meanwhile`
				};
			} else {
				let raw;
				try {
					raw = await withTimeout(service.read(), serviceTimeoutMs, SERVICE_TIMEOUT_MESSAGE);
				} catch (error) {
					fallback = {
						from: "opencode-go",
						reason: "read-failed",
						message: error instanceof Error ? error.message : String(error)
					};
					// Only the timeout pauses the service; a read that answered
					// with an error is retried on the next poll as before.
					if (error instanceof ProviderError && error.message === SERVICE_TIMEOUT_MESSAGE && serviceBackoffMs > 0) {
						serviceBackoffUntil.set(service, Date.now() + serviceBackoffMs);
					}
				}
				if (fallback === null) {
					try {
						const windows = normalizeOpencodeUsage(raw);
						const usagePromise = startOpencodeUsage(config.console, resolveCredential, fetchImpl, windows, warn);
						return attachOpencodeUsage(attachOpencodeContext(attachBalance({
							...providerInfo("opencode-go"),
							status: "ok",
							account: entry?.account ?? null,
							plan: null,
							source: "opencode-go",
							requested: "opencode-go",
							fallback: null,
							windows,
							meta: { opencodeGo: { ...probe, compatible: true }, lastSwitch: raw?.lastSwitch ?? null }
						}, await balancePromise)), await usagePromise);
					} catch (error) {
						fallback = {
							from: "opencode-go",
							reason: "invalid-response",
							message: error instanceof Error ? error.message : String(error)
						};
					}
				}
			}
		} else {
			fallback = { from: "opencode-go", reason: probe.reason, message: probe.message };
		}
	}

	const refs = uniqueStrings([
		config.apiKeyEnv,
		entry?.enabled === true ? entry.ref : null,
		DEFAULT_OPENCODE_API_KEY_ENV,
		"OPENCODE_API_KEY"
	]).filter(isCredentialRefName);
	const credential = await resolveCredential(refs);
	if (credential === null) {
		const reason = fallback === null ? null : `; ${fallback.reason}: ${fallback.message}`;
		throw await opencodeGoFailure(
			"no-credential",
			`OpenCode GO: no API key (set one of ${refs.join(", ")})${reason ?? ""}`,
			config.apiKeyEnv ?? DEFAULT_OPENCODE_API_KEY_ENV,
			probe,
			fallback,
			balancePromise
		);
	}

	const baseUrl = pickBaseUrl([
		["opencodeGoBaseUrl", config.baseUrl],
		["dsh-opencode-go baseURL", entry?.baseURL]
	], DEFAULT_OPENCODE_BASE_URL, warn);
	let payload;
	try {
		payload = await fetchJson(
			fetchImpl,
			`${baseUrl}/v1/usage`,
			{ headers: { Authorization: `Bearer ${credential.value}` } },
			"OpenCode GO usage"
		);
	} catch (error) {
		const entitlement = opencodeEntitlementFailure(error);
		// The "why built-in" suffix explains a fallback, not the vendor's
		// answer. On an entitlement refusal it is pure noise — the account
		// lacks a subscription, so neither a retry nor the optional integration
		// would change anything — and it made a plain 403 look like a second,
		// unrelated breakage. The fallback still travels in `fallback`/`meta`.
		const reason = fallback === null || entitlement
			? ""
			: ` — dsh-opencode-go: ${fallback.reason}: ${fallback.message}`;
		throw await opencodeGoFailure(
			entitlement ? "no-subscription" : error instanceof ProviderError ? error.code : "read-failed",
			entitlement
				? "OpenCode GO: this account has no active OpenCode GO subscription"
				: `${error instanceof Error ? error.message : String(error)}${reason}`,
			credential.ref,
			probe,
			fallback,
			balancePromise,
			error
		);
	}

	let windows;
	try {
		windows = normalizeOpencodeUsage(payload);
	} catch (error) {
		throw await opencodeGoFailure(
			"invalid-response",
			error instanceof Error ? error.message : String(error),
			credential.ref,
			probe,
			fallback,
			balancePromise
		);
	}

	const usagePromise = startOpencodeUsage(config.console, resolveCredential, fetchImpl, windows, warn);
	return attachOpencodeUsage(attachOpencodeContext(attachBalance({
		...providerInfo("opencode-go"),
		status: "ok",
		// The numbers came from the built-in credential, so this account
		// describes that ref; the dsh-opencode-go probe lives in meta.
		account: { ref: credential.ref, id: null, name: "" },
		plan: null,
		source: "builtin",
		requested: source,
		fallback,
		windows,
		meta: {
			opencodeGo: {
				...probe,
				reason: fallback?.reason ?? probe.reason,
				message: fallback?.message ?? probe.message,
				compatible: fallback === null && probe.ok
			}
		}
	}, await balancePromise)), await usagePromise);
}
