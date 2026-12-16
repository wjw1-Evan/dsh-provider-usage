// @ts-check
/**
 * dsh-multi-provider-usage — shared provider plumbing.
 *
 * The pieces every adapter needs but none of them owns: the small numeric and
 * timestamp helpers, `ProviderError`, the bounded/no-redirect JSON fetch, the
 * transient-vs-actionable classification and the base-URL/warn conveniences.
 * Split out of lib/providers.js; behaviour is unchanged.
 */

import {
	ResponseTooLargeError,
	baseUrlLabel,
	isValidBaseUrl,
	readJsonWithLimit,
	readTextWithLimit,
	summarizeErrorBody
} from "../opencode-console.js";
import { WINDOW_DEFS, canonicalWindowKey } from "./catalog.js";
// ── small parsing helpers ──────────────────────────────────────────────────

/**
 * Finite number or null. Numeric strings are accepted too: vendor APIs
 * serialize counters as strings often enough that rejecting them turns a
 * whole provider into an error (or silently drops one window).
 */
export function finiteNumber(value) {
	if (typeof value === "number") return Number.isFinite(value) ? value : null;
	if (typeof value === "string" && value.trim() !== "") {
		const parsed = Number(value);
		return Number.isFinite(parsed) ? parsed : null;
	}
	return null;
}

/** Clamp a percentage into [0, 100]; null stays null. */
export function clampPercent(value) {
	const number = finiteNumber(value);
	if (number === null) return null;
	return Math.max(0, Math.min(100, number));
}

/** The largest epoch-ms value `Date` can represent (±8,640,000,000,000,000 ms). */
const MAX_EPOCH_MS = 8.64e15;

/**
 * ISO string for an epoch timestamp, or null when it is outside the range
 * `Date` can represent (`toISOString` throws a RangeError there).
 */
function isoFromMs(ms) {
	return Number.isFinite(ms) && Math.abs(ms) <= MAX_EPOCH_MS ? new Date(ms).toISOString() : null;
}

/**
 * ISO string for a Date, epoch-ms number, or date string; null when invalid,
 * out of range or zero. Never throws — an unparseable vendor timestamp simply
 * has no reset time.
 */
export function toIso(value) {
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : isoFromMs(value.getTime());
	if (value === null || value === undefined) return null;
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed === "") return null;
		// A numeric string is an epoch timestamp like the numeric branch below
		// (Date.parse would reject it and silently drop the reset time).
		if (/^\d+$/.test(trimmed)) return toIso(Number(trimmed));
		return isoFromMs(Date.parse(trimmed));
	}
	if (typeof value === "number" && Number.isFinite(value) && value > 0) {
		// Vendor timestamps are milliseconds; accept seconds defensively.
		const ms = value < 10_000_000_000 ? value * 1000 : value;
		return isoFromMs(ms);
	}
	return null;
}

/** Build one canonical window, omitting fields the vendor did not send. */
export function makeWindow(key, percent, options = {}) {
	const canonical = canonicalWindowKey(key);
	// Duplicate vendor limits are suffixed (`five-hour-2`); they still belong
	// to the base window, so they keep its label, hint and time-bar length.
	const def = WINDOW_DEFS[canonical] ?? WINDOW_DEFS[canonical.replace(/-\d+$/, "")] ?? WINDOW_DEFS.other;
	const value = clampPercent(percent);
	return {
		key: canonical,
		labelKey: options.labelKey ?? def.labelKey,
		hintKey: options.hintKey ?? def.hintKey ?? null,
		percent: value,
		status: typeof options.status === "string" && options.status.length > 0
			? options.status
			: value !== null && value >= 100 ? "exceeded" : "ok",
		resetsAt: toIso(options.resetsAt),
		windowMs: typeof options.windowMs === "number" && Number.isFinite(options.windowMs) && options.windowMs > 0
			? options.windowMs
			: options.windowMs === null ? null : def.windowMs ?? null,
		...(typeof options.note === "string" && options.note.length > 0 ? { note: options.note } : {}),
		// Token usage is only attached when the vendor reports an absolute
		// count for this window (Command Code's billing-period summary); the
		// client renders it after the window label when the field exists.
		...(Number.isFinite(options.tokensUsed) ? { tokensUsed: options.tokensUsed } : {}),
		// Vendors that count things other than tokens (GLM's monthly MCP tool
		// limit) report an absolute used/cap pair; forwarded when both exist.
		...(Number.isFinite(options.used) && options.used >= 0 ? { used: options.used } : {}),
		...(Number.isFinite(options.cap) && options.cap > 0 ? { cap: options.cap } : {}),
		// The unit names what `used`/`cap` count (`credits` for Command Code's
		// rolling windows and GLM credit plans); the client labels the pair's
		// tooltip from it.
		...(typeof options.unit === "string" && options.unit.length > 0 ? { unit: options.unit } : {}),
		// Absolute remainder for plans that report it (GLM credit windows).
		...(Number.isFinite(options.remaining) && options.remaining >= 0 ? { remaining: options.remaining } : {}),
		// Per-item breakdown for counted limits (GLM MCP tools).
		...(Array.isArray(options.details) && options.details.length > 0 ? { details: options.details } : {})
	};
}

/**
 * The plan version implied by the harness's configured model-provider
 * routes. Only a route that authenticates with the same credential the quota
 * read uses counts, so a second plan, a proxy or a custom route cannot mislabel
 * the card; the credential name is the fallback signal when no route matches.
 *
 * Shared by the vendors that sell one plan on two hosts (GLM, Kimi Code,
 * MiniMax): each passes the two classifiers that know its own route ids,
 * hosts and credential names.
 * @template T
 * @param {Array<{ id?: string, apiKeyEnv?: string, baseURL?: string }>} routes
 * @param {string} ref credential ref used for the quota read
 * @param {(routeId: unknown, baseUrl: unknown) => T | null} routeKind
 * @param {(ref: unknown) => T | null} credentialKind
 * @returns {{ kind: T, source: string } | null}
 */
export function routeRegionHint(routes, ref, routeKind, credentialKind) {
	/** @type {{ id: string, ref: string, kind: any }[]} */
	const classified = [];
	if (Array.isArray(routes)) {
		for (const route of routes) {
			if (route === null || typeof route !== "object") continue;
			const kind = routeKind(route.id, route.baseURL);
			if (kind === null) continue;
			classified.push({
				id: typeof route.id === "string" ? route.id : "",
				ref: typeof route.apiKeyEnv === "string" ? route.apiKeyEnv : "",
				kind
			});
		}
	}
	const used = typeof ref === "string" ? ref : "";
	const matching = used === "" ? [] : classified.filter((route) => route.ref === used);
	if (matching.length > 0) {
		const kinds = [...new Set(matching.map((route) => route.kind))];
		if (kinds.length === 1) return { kind: kinds[0], source: `route:${matching[0].id || "?"}` };
		return null;
	}
	const kind = credentialKind(used);
	return kind === null ? null : { kind, source: "credential" };
}

/** Stable identity for the routes a region hint depends on (cache-key part). */
export function routeSignature(routes, routeKind) {
	if (!Array.isArray(routes)) return "";
	return routes
		.map((route) => {
			if (route === null || typeof route !== "object") return "";
			const id = String(route.id ?? "");
			const ref = String(route.apiKeyEnv ?? "");
			const base = String(route.baseURL ?? "");
			return [id, ref, base, routeKind(id, base) ?? ""].join(":");
		})
		.filter((part) => part !== "")
		.join("|");
}

/** Provider failure with a machine-readable code and optional public details. */
export class ProviderError extends Error {
	/**
	 * @param {string} code - stable diagnostic code (`no-credential`, `http-error`, …).
	 * @param {string} message - human-readable, already safe to show.
	 * @param {Record<string, unknown>} [details] - public fields merged onto the error result.
	 */
	constructor(code, message, details = {}) {
		super(message);
		this.name = "ProviderError";
		this.code = code;
		Object.assign(this, details);
	}
}

/**
 * JSON fetch with a timeout, a byte-capped body and no redirect following:
 * a 3xx is an error (following it could forward the Authorization header to
 * another origin), an error body contributes only a short redacted excerpt to
 * the message, and a body over the cap is rejected before it is parsed.
 */
export async function fetchJson(fetchImpl, url, init = {}, label = "request") {
	let res;
	try {
		res = await fetchImpl(url, {
			...init,
			redirect: "manual",
			signal: init.signal ?? AbortSignal.timeout(15_000)
		});
	} catch (error) {
		throw new ProviderError("network-error", `${label}: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!res.ok) {
		if (res.status >= 300 && res.status < 400) {
			await res.body?.cancel?.().catch(() => {});
			throw new ProviderError("http-error", `${label} ${res.status}: unexpected redirect — the base URL must point at the API itself`, { httpStatus: res.status });
		}
		const body = summarizeErrorBody(await readTextWithLimit(res).catch(() => "")) || res.statusText || "request failed";
		throw new ProviderError("http-error", `${label} ${res.status}: ${body}`, {
			httpStatus: res.status,
			// Kept for callers that classify the vendor's typed error envelope
			// (OpenCode GO's `EntitlementError`) instead of pattern-matching the
			// composed message.
			body
		});
	}
	try {
		return await readJsonWithLimit(res);
	} catch (error) {
		// The body read fails at three different layers: the byte cap
		// (ResponseTooLargeError), the JSON parse (SyntaxError) and the transfer
		// itself (an AbortError from the timeout, a TypeError when the connection
		// is terminated mid-body). Only the first two are a malformed answer;
		// a broken transfer is transient, and reporting it as invalid-response
		// would throw away the last good numbers for a network blip.
		if (error instanceof ResponseTooLargeError) throw new ProviderError("invalid-response", `${label}: ${error.message}`);
		if (error instanceof SyntaxError) throw new ProviderError("invalid-response", `${label}: response is not JSON`);
		throw new ProviderError("network-error", `${label}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/**
 * HTTP statuses that mean "ask again later" rather than "the setup is wrong".
 * A `429` is a throttle and every `5xx` is the vendor's own failure.
 */
const TRANSIENT_HTTP_STATUSES = new Set([408, 425, 429]);

/**
 * Whether a read failure is transient — the vendor did not answer this time
 * (DNS/connect failure, timeout, throttle, gateway error) — instead of a state
 * the user can act on (missing key, rejected key, vendor `success: false`).
 *
 * The host uses this to keep showing the last good numbers instead of an error
 * card when a refresh stumbles, so a momentary network blip no longer wipes
 * the widget. `error.transient === true` is the explicit override for callers
 * that already classified a failure themselves (a `withTimeout` abandonment,
 * an aggregated provider read where every call failed on the wire).
 *
 * @param {unknown} error
 */
export function isTransientProviderError(error) {
	if (error === null || typeof error !== "object") return false;
	// An explicit classification wins over the code-based guess: an aggregated
	// two-host read knows that one refused key makes the whole read final even
	// when the last probed host failed on the wire.
	if (/** @type {{ transient?: unknown }} */ (error).transient === true) return true;
	if (/** @type {{ transient?: unknown }} */ (error).transient === false) return false;
	const code = /** @type {{ code?: unknown }} */ (error).code;
	if (code === "network-error") return true;
	if (code === "http-error") {
		// `fetchJson` records `httpStatus`; the OpenCode console client records
		// `status`. Either one is the vendor's answer.
		const status = Number(/** @type {{ httpStatus?: unknown, status?: unknown }} */ (error).httpStatus
			?? /** @type {{ status?: unknown }} */ (error).status);
		// A status-less HTTP failure is treated as actionable: hiding a 4xx
		// behind stale numbers is worse than showing one error card.
		if (!Number.isFinite(status)) return false;
		return status >= 500 || TRANSIENT_HTTP_STATUSES.has(status);
	}
	return false;
}

/**
 * The transport classification of a wrapped error, for a re-thrown
 * `ProviderError` that replaces it: without this, `opencodeGoFailure` and the
 * GLM aggregator would drop `httpStatus` and every such failure would look
 * transient (a revoked key hiding forever behind stale numbers).
 * @param {unknown} error
 */
export function transportFields(error) {
	/** @type {Record<string, unknown>} */
	const fields = {};
	if (error === null || error === undefined || typeof error !== "object") return fields;
	const status = Number(/** @type {{ httpStatus?: unknown, status?: unknown }} */ (error).httpStatus
		?? /** @type {{ status?: unknown }} */ (error).status);
	if (Number.isFinite(status)) fields.httpStatus = status;
	if (/** @type {{ transient?: unknown }} */ (error).transient === true) fields.transient = true;
	return fields;
}

/**
 * Await `value`, but reject with a ProviderError after `ms`. A provider that
 * never settles used to hang the whole aggregated read (and the cached
 * promise behind it) forever, so it must time out like the HTTP paths do.
 * @template T
 * @param {T | Promise<T>} value
 * @param {number} ms
 * @param {string} message
 * @returns {Promise<T>}
 */
export function withTimeout(value, ms, message) {
	let timer = null;
	const timeout = new Promise((_resolve, reject) => {
		// Deliberately not unref'd: this timeout is the only thing bounding a
		// read that never settles, so it has to fire even when nothing else
		// keeps the process alive (an unref'd timer would let a one-shot
		// process exit on an unsettled await instead of reporting the timeout).
		timer = setTimeout(() => reject(new ProviderError("read-failed", message, { transient: true })), ms);
	});
	return Promise.race([Promise.resolve(value), timeout]).finally(() => {
		if (timer !== null) clearTimeout(timer);
	});
}

/**
 * Reports a configuration problem (an unusable base URL, …). Adapters accept a
 * `warn` hook so the host can route these to its logger; without one the
 * message still reaches the process log instead of vanishing.
 * @param {unknown} warn
 * @returns {(message: string) => void}
 */
export function warnSink(warn) {
	return typeof warn === "function" ? warn : (message) => console.warn(`dsh-multi-provider-usage: ${message}`);
}

/**
 * The first usable base URL among `candidates` (`[label, value]` pairs, trimmed,
 * trailing slashes dropped), else `fallback`. A value that fails
 * `isValidBaseUrl` is reported through `warn` and skipped, so credentials are
 * never sent to a plain-http, user-info, query or fragment URL.
 *
 * @param {Array<[string, unknown]>} candidates
 * @param {string} fallback
 * @param {(message: string) => void} warn
 */
export function pickBaseUrl(candidates, fallback, warn) {
	for (const [label, value] of candidates) {
		const text = typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
		if (text === "") continue;
		if (isValidBaseUrl(text)) return text;
		warn(`${label} ${baseUrlLabel(text)} is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — using ${fallback}`);
	}
	return fallback;
}
