/**
 * Model metadata resolution, bounded waits and failure normalization.
 *
 * Selection and the reasoning-effort check need one route's advertised
 * capabilities on every request, so the answer is cached (see cachedModelInfo
 * in ./constants.js) and resolved at most once per route. A hanging adapter
 * must not hang a request: every wait is bounded and the late answer still
 * fills the cache.
 *
 * This module also marks the requests the engine re-enters the waterfall with,
 * so the listener can tell its own replays from caller requests, and it
 * normalizes a thrown error or terminal failure into one failure shape.
 */

import { cachedModelInfo } from "./constants.js";
import { routeKey } from "./routes.js";

/** Marks a request this module re-entered the `llm/stream` waterfall with. */
const FAILOVER_INTERNAL = Symbol.for("dsh-multi-provider-usage.failover.internal");
const INTERNAL_OPTIONS = new WeakSet();

function markInternal(options) {
	try {
		Object.defineProperty(options, FAILOVER_INTERNAL, {
			value: true,
			enumerable: true,
			configurable: true
		});
	} catch {
		// the WeakSet still catches the exact object
	}
	INTERNAL_OPTIONS.add(options);
	return options;
}

export function isInternal(options) {
	if (options === null || typeof options !== "object") return false;
	return INTERNAL_OPTIONS.has(options) || options[FAILOVER_INTERNAL] === true;
}

/** Undici/Node error-code families that mean the transport, not the model. */
const NETWORK_CODE = /^(?:UND_ERR_|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|ENETUNREACH|EHOSTUNREACH|ERR_NETWORK)/;

/**
 * Classify network wording an adapter may have left unclassified. A connect
 * timeout is a transport failure; a plain timeout is a timeout. Returns null
 * when the text says nothing about the transport.
 */
function networkFailureCode(rawCode, message) {
	const text = `${rawCode} ${message}`;
	if (/\bUND_ERR_[A-Z_]+\b|\bECONN[A-Z]+\b|\bETIMEDOUT\b|\bENOTFOUND\b|\bEAI_AGAIN\b|\bEPIPE\b|\bENETUNREACH\b|\bEHOSTUNREACH\b/.test(text)) {
		return "TRANSPORT";
	}
	if (/\b(?:connect|connection|socket|network|fetch)\b/i.test(text)
		&& /\b(?:timeout|timed out|refused|reset|closed|unreachable|failed)\b/i.test(text)) {
		return "TRANSPORT";
	}
	if (/\b(?:timed out|timeout)\b/i.test(text)) return "TIMEOUT";
	return null;
}

/**
 * Resolve one route's metadata. Results (including a null failure) are cached
 * with a timestamp; see cachedModelInfo for the freshness rules.
 *
 * A hanging adapter must not hang the request: after `timeoutMs` the caller
 * receives undefined (metadata unknown, route treated like the primary) and
 * the pending entry is released so a later request retries. The late answer
 * still fills the cache.
 *
 * @param {any} ctx
 * @param {any} route
 * @param {Map<string, any>} cache
 * @param {Map<string, Promise<any>>} pending
 * @param {number} time
 * @param {number} [timeoutMs]
 * @param {((callback: () => void, ms: number) => () => void) | null} [schedule]
 * @param {(() => number) | null} [clock] - stamp a resolved entry with this
 *   clock instead of the call time (a slow adapter answer is not already old)
 */
export function modelInfoFor(ctx, route, cache, pending, time, timeoutMs = 0, schedule = null, register = null, clock = null) {
	const key = routeKey(route);
	const cached = cachedModelInfo(cache, key, time);
	if (cached !== undefined) return Promise.resolve(cached);
	const running = pending.get(key);
	if (running !== undefined) return boundedModelInfo(running, key, pending, timeoutMs, schedule, register);
	let llm = null;
	try {
		llm = ctx?.llm ?? (typeof ctx?.get === "function" ? ctx.get("llm") : null);
	} catch {
		llm = null;
	}
	if (!llm || typeof llm.resolveModelInfo !== "function") return Promise.resolve(undefined);
	const promise = Promise.resolve()
		.then(() => llm.resolveModelInfo(route.provider, route.model))
		.then((info) => {
			const value = info ?? null;
			// Stamp at resolution, not at call time: a slow adapter answer must
			// not be cached already expired.
			cache.set(key, { info: value, at: typeof clock === "function" ? clock() : time });
			return value;
		})
		.catch(() => null)
		.finally(() => {
			if (pending.get(key) === promise) pending.delete(key);
		});
	pending.set(key, promise);
	return boundedModelInfo(promise, key, pending, timeoutMs, schedule, register);
}

/**
 * Wait for model metadata for at most timeoutMs. A timed-out lookup resolves to
 * undefined and releases its pending entry so a later request retries it.
 *
 * @param {Promise<any>} promise
 * @param {string} key
 * @param {Map<string, Promise<any>>} pending
 * @param {number} timeoutMs
 * @param {((callback: () => void, ms: number) => () => void) | null} schedule
 * @param {((release: () => void) => () => void) | null} [register]
 */
export function boundedModelInfo(promise, key, pending, timeoutMs, schedule, register = null) {
	return new Promise((resolve) => {
		let settled = false;
		let untrack = null;
		const finish = (value) => {
			if (settled) return;
			settled = true;
			if (untrack !== null) untrack();
			if (cancel !== null) cancel();
			resolve(value);
		};
		if (register !== null) untrack = register(() => finish(undefined));
		let cancel = null;
		if (schedule !== null && timeoutMs > 0) {
			cancel = schedule(() => {
				if (pending.get(key) === promise) pending.delete(key);
				finish(undefined);
			}, timeoutMs);
		}
		promise.then((value) => finish(value), () => finish(undefined));
	});
}

export function reasoningEffortSupported(info, effort) {
	if (effort === undefined) return true;
	const efforts = Array.isArray(info?.reasoning?.efforts) ? info.reasoning.efforts : null;
	if (efforts === null) return false;
	return efforts.some((entry) => (typeof entry === "string" ? entry : entry?.id) === effort);
}

/**
 * Build one fallback request. The loop request is frozen, so this copies it,
 * changes only the route, and drops an effort the fallback cannot accept.
 */
export function dispatchOptionsFor(options, route, cache, time) {
	const next = { ...options, provider: route.provider, model: route.model };
	if (options.reasoningEffort !== undefined
		&& !reasoningEffortSupported(cachedModelInfo(cache, routeKey(route), time), options.reasoningEffort)) {
		delete next.reasoningEffort;
	}
	return markInternal(next);
}

/**
 * Build a minimal, internally marked availability probe for one route. It asks
 * for one token so it proves the route answers without paying for a generation,
 * and it carries no session id so it cannot move any session state.
 *
 * @param {any} route
 * @param {any} message
 * @param {AbortSignal} [signal]
 * @returns {any}
 */
export function probeRequestFor(route, message, signal) {
	return markInternal({
		provider: route.provider,
		model: route.model,
		messages: [message],
		maxTokens: 1,
		purpose: "failover-probe",
		...(signal === undefined ? {} : { signal })
	});
}

export function failureFrom(error) {
	if (error !== null && typeof error === "object") {
		const message = typeof error.message === "string" ? error.message : String(error);
		const raw = typeof error.code === "string" && error.code.length > 0 ? error.code : "UNKNOWN";
		const network = networkFailureCode(raw, message);
		// Only reinterpret a code that names nothing (or names a raw network
		// family): a provider-classified QUOTA/AUTH must never be overridden by
		// wording in its message.
		const code = network !== null && (raw === "UNKNOWN" || raw === "PI_AI_ERROR" || NETWORK_CODE.test(raw))
			? network
			: raw;
		const failure = {
			code,
			message
		};
		if (typeof error.status === "number") failure.status = error.status;
		if (typeof error.providerRetryAfterMs === "number") failure.providerRetryAfterMs = error.providerRetryAfterMs;
		return failure;
	}
	return { code: "UNKNOWN", message: String(error) };
}

export function failureCode(failure) {
	return String(failure?.code ?? "").toUpperCase();
}

export function isAbortFailure(failure, signal) {
	return signal?.aborted === true || failureCode(failure) === "ABORTED";
}
