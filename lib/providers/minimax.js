// @ts-check
/**
 * dsh-multi-provider-usage — MiniMax Coding Plan and pay-as-you-go adapter.
 *
 * Reads the coding / token plan quota from the vendor's documented endpoint
 * (`Authorization: Bearer <API key>`):
 *
 *   - `GET {host}/backend/account/token_plan/remains_percent` — used/total
 *     percentages per window, plus the end time of each window.
 *
 * The payload's `model_remains[]` lists one row per billed lane. The text lane
 * (`general`, or the plan's text models) is the one coding requests drain; its
 * `current_interval_*` fields are the five-hour window and its
 * `current_weekly_*` fields the weekly one. In both, `…_remaining_percent` is
 * the share still available and — where a window carries counts —
 * `…_usage_count` is the count still available, not what was used. A window the
 * vendor marks with status 3 on an empty quota is a lane the plan leaves out or
 * leaves unlimited: it is not shown, because no request can run out of it.
 *
 * The plan is sold on an international (`api.minimax.io`) and a China
 * (`api.minimaxi.com`) host; lib/providers/dual-host.js owns the probe order
 * and the credential handling shared with Kimi Code.
 */

import { summarizeErrorBody } from "../opencode-console.js";
import { providerInfo } from "./catalog.js";
import { ProviderError, fetchJson, finiteNumber, makeWindow, routeRegionHint, routeSignature, toIso, transportFields } from "./common.js";
import { readDualHost } from "./dual-host.js";

// ── MiniMax Coding Plan (minimax.io / minimaxi.com) ─────────────────────────

/** Default credential ref: the name DSH's `minimax` model route reads. */
export const DEFAULT_MINIMAX_API_KEY_ENV = "MINIMAX_API_KEY";
/**
 * Credential refs that hold a MiniMax plan key, in fallback order: the
 * international key, the China one, then a name other usage tools read.
 */
export const MINIMAX_KNOWN_REFS = ["MINIMAX_API_KEY", "MINIMAX_CN_API_KEY", "MINIMAX_API_TOKEN"];
/** Allowed values for the MiniMax region field. */
export const MINIMAX_REGIONS = ["auto", "intl", "cn", "custom"];
/**
 * The international (`minimax.io`) and China (`minimaxi.com`) API hosts.
 * `api.minimax.cn` is the same China service under the name the docs use; it
 * is recognised as a China base but is not probed in place of the others.
 */
export const MINIMAX_HOSTS = Object.freeze({ intl: "https://api.minimax.io", cn: "https://api.minimaxi.com" });
/** The documented quota endpoint. */
export const MINIMAX_QUOTA_PATHS = Object.freeze(["/backend/account/token_plan/remains_percent"]);

/**
 * The two windows of a `model_remains` row: their counter fields and their
 * timestamps, and the nominal length a remainder is measured against when the
 * row does not say how long its window is.
 */
const LANES = Object.freeze({
	"five-hour": Object.freeze({ prefix: "current_interval", start: "start_time", end: "end_time", remains: "remains_time", nominalMs: 5 * 3_600_000 }),
	weekly: Object.freeze({ prefix: "current_weekly", start: "weekly_start_time", end: "weekly_end_time", remains: "weekly_remains_time", nominalMs: 7 * 86_400_000 })
});

/**
 * Which MiniMax plan version a base URL belongs to (`intl` | `cn` | `custom`).
 * The host decides, like the GLM adapter's: a base that includes the chat
 * API's `/v1` still names the version that answered.
 */
export function minimaxBaseKind(baseUrl) {
	return minimaxEndpointKind(baseUrl) ?? "custom";
}

/**
 * Which MiniMax plan version an API URL (or bare host) belongs to, or null for
 * an unrelated endpoint. A path prefix still counts: model routes point at
 * `/anthropic` or `/v1` rather than the bare API host.
 * @param {unknown} value
 * @returns {"intl" | "cn" | null}
 */
export function minimaxEndpointKind(value) {
	const text = String(value ?? "").trim();
	if (text === "") return null;
	const host = text
		.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
		.replace(/^[^/]*@/, "")
		.split("/")[0]
		.replace(/:\d+$/, "")
		.toLowerCase();
	if (host === "minimax.io" || host.endsWith(".minimax.io")) return "intl";
	if (host === "minimaxi.com" || host.endsWith(".minimaxi.com") || host === "minimax.cn" || host.endsWith(".minimax.cn")) return "cn";
	return null;
}

/**
 * The MiniMax plan version a model-provider route targets. An explicit base
 * URL is authoritative; the route id is the next signal: DSH's catalog names
 * `minimax` (international) and `minimax-cn`.
 * @param {unknown} routeId
 * @param {unknown} baseUrl
 * @returns {"intl" | "cn" | null}
 */
export function minimaxRouteKind(routeId, baseUrl) {
	const fromBase = minimaxEndpointKind(baseUrl);
	if (fromBase !== null) return fromBase;
	const id = String(routeId ?? "").trim().toLowerCase();
	if (!id.includes("minimax")) return null;
	return /cn|china/.test(id) ? "cn" : "intl";
}

/**
 * The MiniMax plan version a credential reference name implies, or null for a
 * name that does not belong to MiniMax: DSH's `minimax` route reads the plain
 * `MINIMAX_API_KEY` and `minimax-cn` a `…_CN_…` one.
 * @param {unknown} ref
 * @returns {"intl" | "cn" | null}
 */
export function minimaxCredentialKind(ref) {
	const text = String(ref ?? "").trim().toUpperCase();
	if (text === "" || !text.includes("MINIMAX")) return null;
	return /(^|[_-])(CN|CHINA)($|[_-])/.test(text) ? "cn" : "intl";
}

/** Which plan version the configured model routes imply for a credential (see routeRegionHint). */
export function minimaxRegionHint(routes, ref) {
	return routeRegionHint(routes, ref, minimaxRouteKind, minimaxCredentialKind);
}

/** Stable identity for the routes a MiniMax region hint depends on (see routeSignature). */
export function minimaxRouteSignature(routes) {
	return routeSignature(routes, minimaxRouteKind);
}

/**
 * The quota URLs for a base, newest endpoint first. A base may stop at the host
 * or include the chat API's `/v1`; one that already names a quota path is used
 * as it is.
 * @returns {string[]}
 */
export function minimaxQuotaUrls(baseUrl) {
	let base = String(baseUrl ?? "").replace(/\/+$/, "");
	for (const path of MINIMAX_QUOTA_PATHS) {
		if (base.endsWith(path)) return [base];
	}
	if (/\/v1$/.test(base)) base = base.slice(0, -3);
	return MINIMAX_QUOTA_PATHS.map((path) => base + path);
}

/** `snake_case` → `camelCase`, the vendor's other spelling of the same field. */
function camelCase(snake) {
	return snake.replace(/_([a-z0-9])/g, (_match, letter) => letter.toUpperCase());
}

/** A row field under either spelling. */
function rowField(row, snake) {
	if (row === null || typeof row !== "object") return undefined;
	if (row[snake] !== undefined && row[snake] !== null) return row[snake];
	const camel = camelCase(snake);
	return row[camel] ?? undefined;
}

/** A payload field, looked up in `data` first and then at the top level. */
function envelopeField(payload, snake) {
	const inner = rowField(payload?.data, snake);
	return inner !== undefined ? inner : rowField(payload, snake);
}

/** A percentage that arrives as a number, a numeric string or `"96%"`. */
function percentValue(value) {
	if (typeof value === "string" && /^\s*[\d.]+\s*%\s*$/.test(value)) value = value.trim().slice(0, -1);
	return finiteNumber(value);
}

/** Epoch seconds or milliseconds → milliseconds; null when absent or unusable. */
function epochMs(value) {
	const raw = finiteNumber(value);
	if (raw === null || raw <= 0) return null;
	return raw < 10_000_000_000 ? raw * 1000 : raw;
}

/**
 * Whether a remainder fits its window read as seconds, as milliseconds, as
 * both or as neither. A reading may exceed its window by half: a window's end
 * and "what remains of it" are sampled a moment apart.
 */
function remainsFits(raw, windowMs) {
	const bound = (windowMs ?? 7 * 86_400e3) * 1.5;
	return { seconds: raw * 1000 <= bound, ms: raw <= bound };
}

/**
 * The unit a row's `remains_time` values are in: seconds or milliseconds (the
 * vendor has sent both). A value that fits its window only one way is
 * unambiguous and decides the row; the remaining values then read the same
 * way. A five-hour remainder of 9,000,000 can only be milliseconds, so the
 * weekly remainder of 600,000 beside it is ten minutes, not seven days — the
 * one reading a small weekly value cannot settle on its own (in the last
 * fifteen minutes of a week both readings fit). A row with no unambiguous
 * value is read in seconds, like the vendor's own clients do.
 * @param {unknown} row
 * @returns {"ms" | "s"}
 */
function remainsUnit(row) {
	let onlyMs = false;
	let onlySeconds = false;
	for (const [key, lane] of Object.entries(LANES)) {
		const raw = firstFinite(row, [lane.remains, `${lane.prefix}_remains_time`]);
		if (raw === null || raw <= 0) continue;
		const start = epochMs(rowField(row, lane.start));
		const end = epochMs(rowField(row, lane.end));
		const windowMs = start !== null && end !== null && end > start ? end - start : lane.nominalMs;
		const fits = remainsFits(raw, windowMs);
		if (fits.ms && !fits.seconds) onlyMs = true;
		else if (fits.seconds && !fits.ms) onlySeconds = true;
	}
	// A row whose values disagree has no unit to share; each value then keeps
	// the reading it fits alone (`remainsMs` tries seconds first).
	if (onlyMs && !onlySeconds) return "ms";
	return "s";
}

/** `remains_time` until a reset, as milliseconds in the row's unit; null when it fits no reading. */
function remainsMs(value, windowMs, unit) {
	const raw = finiteNumber(value);
	if (raw === null || raw <= 0) return null;
	const bound = (windowMs ?? 7 * 86400e3) * 1.5;
	const readings = unit === "ms" ? [raw, raw * 1000] : [raw * 1000, raw];
	for (const ms of readings) if (ms <= bound) return ms;
	return null;
}

/** When a window resets: its end time while that is still ahead, else now plus what remains of it. */
function resetTime(end, remains, windowMs, unit, now) {
	if (end !== null && end > now) return end;
	const left = remainsMs(remains, windowMs, unit);
	return left !== null ? now + left : end;
}

/** The text lane of a `model_remains` row: `general` for a token plan, a text model for a coding plan. */
function isTextLane(modelName) {
	const lower = String(modelName ?? "").trim().toLowerCase();
	return lower === "general" || lower.includes("minimax-m") || lower.startsWith("m2.") || lower.includes("text");
}

/** A lane coding requests never drain (video, speech, image, music). */
function isMediaLane(modelName) {
	return /video|speech|hailuo|image|music|audio|voice/.test(String(modelName ?? "").toLowerCase());
}

/** What a row still has left in a window: the spellings that name the remainder, then the legacy `…_usage_count`. */
const REMAINING_FIELDS = ["remaining_count", "remains_count", "remain_count", "remaining", "remains", "left_count", "usage_count"];

/** The first finite number among a row's spellings of one value. */
function firstFinite(row, keys) {
	for (const key of keys) {
		const value = finiteNumber(rowField(row, key));
		if (value !== null) return value;
	}
	return null;
}

/**
 * The share a window still has left, in percent: `…_remaining_percent` when
 * the vendor sends it, else what `…_used_percent` leaves of `…_total_percent`.
 * The newer token plan reports percentages rather than counts.
 */
function remainingPercent(row, prefix) {
	const remaining = percentValue(rowField(row, `${prefix}_remaining_percent`));
	if (remaining !== null) return remaining;
	const used = percentValue(rowField(row, `${prefix}_used_percent`));
	if (used === null || used < 0) return null;
	const total = percentValue(rowField(row, `${prefix}_total_percent`));
	// A boosted window (`total` above 100) is scaled back to the plain share.
	const limit = total === null || total <= 0 ? 100 : total;
	return 100 - (used / limit) * 100;
}

/**
 * One window of the text lane, or null when the vendor sent nothing usable for
 * it — or marked it with status 3 on an empty quota, which is a lane the plan
 * leaves out (or an unlimited one): nothing to show, and nothing a request can
 * run out of.
 */
function laneWindow(row, lane, unit, now) {
	const start = epochMs(rowField(row, lane.start));
	const end = epochMs(rowField(row, lane.end));
	const windowMs = start !== null && end !== null && end > start ? end - start : null;
	const remaining = remainingPercent(row, lane.prefix);
	const total = finiteNumber(rowField(row, `${lane.prefix}_total_count`));
	const left = firstFinite(row, REMAINING_FIELDS.map((field) => `${lane.prefix}_${field}`));
	const explicitUsed = firstFinite(row, [`${lane.prefix}_used_count`]);
	const counted = total !== null && total > 0 && (left !== null || explicitUsed !== null);
	if (!counted && remaining === null) return null;
	const status = finiteNumber(rowField(row, `${lane.prefix}_status`));
	if (status === 3 && (total ?? 0) === 0 && (left ?? 0) === 0 && (remaining ?? 100) >= 100) return null;
	// Counts are shown only where they are what the percentage is computed
	// from: a percentage the vendor sends beside them is authoritative.
	const fromCounts = remaining === null;
	// An explicit used count says what was used; otherwise it is what the remainder leaves.
	const spent = explicitUsed ?? (left !== null ? /** @type {number} */ (total) - left : 0);
	const used = counted ? Math.min(/** @type {number} */ (total), Math.max(0, spent)) : null;
	const percent = fromCounts ? (/** @type {number} */ (used) / /** @type {number} */ (total)) * 100 : 100 - /** @type {number} */ (remaining);
	return {
		percent,
		used: fromCounts ? used : null,
		cap: fromCounts && counted ? total : null,
		// The vendor spells the weekly remainder both ways (`weekly_remains_time`
		// and `current_weekly_remains_time`); try the lane's own field first.
		resetsAt: resetTime(end, firstFinite(row, [lane.remains, `${lane.prefix}_remains_time`]), windowMs, unit, now),
		windowMs
	};
}

/**
 * The vendor's own status envelope. HTTP 200 carries business failures too:
 * `base_resp.status_code` 0 is success; an authentication failure (1004, or a
 * message naming the key or the login) means this host does not know the key,
 * a throttle is transient, and anything else is a state the user has to see.
 * Only the envelope's message field reaches the error text, redacted and
 * bounded like every other upstream message.
 */
function checkEnvelope(payload) {
	const envelope = envelopeField(payload, "base_resp");
	const code = finiteNumber(rowField(envelope, "status_code"));
	if (code === null || code === 0) return;
	const raw = typeof rowField(envelope, "status_msg") === "string" ? /** @type {string} */ (rowField(envelope, "status_msg")) : "";
	const message = summarizeErrorBody(JSON.stringify({ message: raw })) || `status ${code}`;
	if (code === 1004 || /invalid api key|unauthori[s]ed|invalid token|\bcookie\b|log ?in\b/i.test(message)) {
		throw new ProviderError("api-error", `MiniMax Coding Plan: ${message}`, { rejected: true });
	}
	if (code === 1002 || /rate.?limit|too many requests/i.test(message)) {
		throw new ProviderError("api-error", `MiniMax Coding Plan: ${message}`, { transient: true });
	}
	// `status N` is the message of its own when the envelope sent no text.
	throw new ProviderError("api-error", `MiniMax Coding Plan: ${/^status \d+$/.test(message) ? message : `${message} (status ${code})`}`);
}

/** The first non-empty string among the payload's plan titles. */
function planTitle(payload) {
	const titles = [
		envelopeField(payload, "current_subscribe_title"),
		envelopeField(payload, "plan_name"),
		envelopeField(payload, "current_plan_title"),
		envelopeField(payload, "combo_title"),
		envelopeField(payload, "current_combo_card")?.title
	];
	for (const title of titles) {
		if (typeof title === "string" && title.trim() !== "") return title.trim();
	}
	return null;
}

/**
 * Turn a MiniMax `remains` payload into the text lane's windows (five-hour,
 * then weekly). Throws instead of turning an answer without quota into an
 * empty card; the error is marked `missing` so a caller can tell "this plan
 * reports no quota here" from a transport failure. The two-host reader treats
 * both as final: an answer without quota is never a reason to send the key on.
 * @param {unknown} payload
 * @param {number} [now]
 * @returns {{ windows: Array<ReturnType<typeof makeWindow>>, planName: string | null, planEnd: string | null }}
 */
export function normalizeMinimaxUsage(payload, now = Date.now()) {
	checkEnvelope(payload);
	const objects = (Array.isArray(envelopeField(payload, "model_remains")) ? envelopeField(payload, "model_remains") : [])
		.filter((row) => row !== null && typeof row === "object");
	// The lane coding requests drains: the token plan's `general`, a coding
	// plan's text model, or — for a plan that names its lane after a model this
	// adapter does not know — the first one that is not plainly a media lane.
	const textLane = objects.find((row) => isTextLane(rowField(row, "model_name")))
		?? objects.find((row) => !isMediaLane(rowField(row, "model_name")))
		?? null;
	if (textLane === null) {
		throw new ProviderError("invalid-response", "MiniMax Coding Plan: response has no text quota lane", { missing: true });
	}
	const windows = [];
	const unit = remainsUnit(textLane);
	for (const [key, laneFields] of Object.entries(LANES)) {
		const window = laneWindow(textLane, laneFields, unit, now);
		if (window === null) continue;
		windows.push(makeWindow(key, window.percent, {
			status: window.percent >= 100 ? "exceeded" : "ok",
			resetsAt: window.resetsAt,
			windowMs: window.windowMs ?? undefined,
			...(window.used === null ? {} : { used: window.used, cap: window.cap })
		}));
	}
	if (windows.length === 0) {
		throw new ProviderError("invalid-response", "MiniMax Coding Plan: response contained no quota windows", { missing: true });
	}
	return {
		windows,
		planName: planTitle(payload),
		planEnd: toIso(envelopeField(payload, "current_subscribe_end_time_ts"))
	};
}

// The official CLI uses a different China host for wallet reads. Never
// append this endpoint to a proxy URL or infer a wallet from a failed plan.
// https://github.com/MiniMax-AI/cli/blob/main/src/client/endpoints.ts
// https://github.com/MiniMax-AI/cli/blob/main/src/config/schema.ts
const walletHosts = Object.freeze({ cn: "https://api.minimax.cn", intl: "https://api.minimax.io" });

export function isMinimaxWalletKey(key) {
	return typeof key === "string" && /^sk-api-\S+$/.test(key.trim());
}

function walletKind(base) {
	const root = base.replace(/\/v1$/, "");
	if (root === walletHosts.cn || root === MINIMAX_HOSTS.cn) return "cn";
	if (root === walletHosts.intl) return "intl";
	return null;
}

function money(value) {
	if (typeof value === "string" && !/^[+-]?\d+(?:\.\d+)?$/.test(value.trim())) return null;
	return finiteNumber(value);
}

/**
 * Read a single region, using only the supplied API secret. AccountBalanceResponse
 * contains decimal strings, including negative balances. The reported total
 * already accounts for credit, vouchers and debt.
 * @param {string} key
 * @param {"cn"|"intl"} kind
 * @param {typeof fetch} [fetchImpl]
 */
export async function readMinimaxWallet(key, kind, fetchImpl = globalThis.fetch) {
	if (!isMinimaxWalletKey(key) || (kind !== "cn" && kind !== "intl")) {
		throw new ProviderError("invalid-credential", "Check the MiniMax API secret and region.");
	}
	const region = walletHosts[kind];
	let payload;
	try {
		payload = await fetchJson(fetchImpl, region + "/account/query_balance", {
			method: "GET",
			headers: { Authorization: "Bearer " + key.trim(), Accept: "application/json", "User-Agent": "dsh-multi-provider-usage" }
		}, "MiniMax balance");
	} catch (error) {
		// Vendor bodies can contain the submitted credential or account data.
		const fields = transportFields(error);
		throw new ProviderError(error instanceof ProviderError ? error.code : "read-failed",
			fields.httpStatus ? "MiniMax balance HTTP " + fields.httpStatus : "MiniMax balance unavailable", fields);
	}
	const status = payload?.base_resp?.status_code;
	const code = typeof status === "string" && /^\d+$/.test(status) ? Number(status) : status;
	if (!Number.isSafeInteger(code)) throw new ProviderError("invalid-response", "Missing MiniMax balance status");
	if (code !== 0) {
		throw new ProviderError("api-error", "MiniMax balance request failed", {
			rejected: code === 1004, transient: code === 1002
		});
	}
	const amount = money(payload.available_amount);
	if (amount === null) throw new ProviderError("invalid-response", "Missing MiniMax available balance");
	const details = {};
	for (const [field, name] of [["cash_balance", "toppedUp"], ["voucher_balance", "granted"], ["credit_balance", "creditAvailable"]]) {
		const value = money(payload[field]);
		if (value !== null) details[name] = value;
	}
	return {
		status: "ok", source: "environment", account: null, plan: null, windows: [],
		balance: { amount, currency: kind === "cn" ? "CNY" : "USD", ...(Object.keys(details).length ? { details } : {}) },
		meta: { balanceOnly: true, region, regionKind: kind, quotaEndpoint: "account-balance" }
	};
}

/** Whether a failed read is the host refusing the key. @param {unknown} error */
function minimaxKeyRejected(error) {
	return error instanceof ProviderError
		&& error.code === "http-error"
		&& (error.httpStatus === 401 || error.httpStatus === 403);
}

/**
 * Read MiniMax Coding Plan quota or an API secret's wallet balance.
 *
 * The credential ref chain, the region setting and the probe order are the
 * shared two-host contract (see lib/providers/dual-host.js). Only a host that
 * refused the key sends it on to the other host; a host that failed on the
 * wire, or answered without quota, ends the read.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, baseUrl?: string, region?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   regionHint?: (ref: string) => Promise<{ kind: "intl" | "cn", source?: string } | null> | { kind: "intl" | "cn", source?: string } | null,
 *   refs?: string[],
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 *   now?: () => number,
 * }} input
 */
export async function readMinimax(input) {
	const { config, fetchImpl = fetch } = input;
	const now = input.now ?? Date.now;
	const read = await readDualHost({
		name: "MiniMax Coding Plan",
		config,
		resolveCredential: input.resolveCredential,
		refs: input.refs,
		knownRefs: MINIMAX_KNOWN_REFS,
		defaultRef: DEFAULT_MINIMAX_API_KEY_ENV,
		baseUrlKey: "minimaxBaseUrl",
		// DSH's `minimax` route defaults to the international host.
		hosts: MINIMAX_HOSTS,
		defaultKind: "intl",
		kindOf: minimaxBaseKind,
		credentialKind: minimaxCredentialKind,
		regionHint: input.regionHint,
		rejected: minimaxKeyRejected,
		warn: input.warn,
		probe: async (base, credential) => {
			const region = walletKind(base);
			if (region && isMinimaxWalletKey(credential.value)) {
				return { wallet: await readMinimaxWallet(credential.value, region, fetchImpl) };
			}
			const [url] = minimaxQuotaUrls(base);
			// The label carries no host: the shared failure message adds it.
			const payload = await fetchJson(fetchImpl, url, {
				headers: {
					Authorization: `Bearer ${credential.value}`,
					"Content-Type": "application/json",
					Accept: "application/json",
					"User-Agent": "dsh-multi-provider-usage"
				}
			}, "MiniMax Coding Plan");
			return { ...normalizeMinimaxUsage(payload, now()), endpoint: "token-plan-percent" };
		}
	});
	const { base, kind, hint, credential } = read;
	const common = {
		...providerInfo("minimax"), status: "ok",
		account: { ref: credential.ref, id: null, name: "" },
		source: `credential:${credential.ref}`, requested: null, fallback: null
	};
	const hintMeta = hint === null ? {} : {
		regionHint: hint.kind, ...(hint.source === "" ? {} : { regionHintFrom: hint.source })
	};
	if (read.value.wallet) {
		return {
			...read.value.wallet, ...common, name: "MiniMax",
			meta: { ...read.value.wallet.meta, ...hintMeta }
		};
	}
	const planName = read.value.planName;
	return {
		...common,
		plan: planName === null ? null : {
			id: null,
			name: planName,
			status: null,
			periodStart: null,
			periodEnd: read.value.planEnd,
			totalCredits: null
		},
		balance: null,
		windows: read.value.windows,
		meta: {
			region: base,
			regionKind: kind,
			quotaEndpoint: read.value.endpoint,
			// Only present when auto mode was told which plan to ask first;
			// the badge still names the host that answered.
			...hintMeta
		}
	};
}
