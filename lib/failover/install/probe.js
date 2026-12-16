/**
 * dsh-multi-provider-usage - failover install half: bounded candidate availability probes.
 *
 * A probe is a deliberately tiny real request (one user message, maxTokens 1)
 * sent through the public LLM stream. It passes only after a terminal finish
 * chunk, not after the first chunk. It is marked internal so the failover
 * listener bypasses it, carries no session id so it cannot move session state,
 * and is bounded by probeTimeoutMs. Results are cached: a route that just
 * answered is not probed again, and a route that just failed is retried after
 * a short negative TTL.
 */

import { failureCode, failureFrom, probeRequestFor } from "../model-info.js";
import { routeKey } from "../routes.js";

/** How long a successful probe is trusted. */
const PROBE_CACHE_MS = 5 * 60_000;
/** How long a failed probe is trusted (health cooldowns usually outlive it). */
const PROBE_FAILURE_CACHE_MS = 60_000;

const PROBE_MESSAGE = Object.freeze({
	id: "failover-probe",
	role: "user",
	content: Object.freeze([Object.freeze({ type: "text", text: "ping" })]),
	source: Object.freeze({ kind: "plugin", plugin: "dsh-multi-provider-usage" })
});

/**
 * Wire the bounded availability probe and its cache.
 *
 * @param {any} rt - the shared failover runtime.
 */
export function createProbe(rt) {
	/** @type {Map<string, { at: number, ok: boolean }>} */
	rt.probeCache = new Map();
	/** @type {Map<string, Promise<boolean | null>>} */
	rt.probePending = new Map();
	// Bumped by a manual health reset: an in-flight probe from before the
	// reset must not repopulate the cache or the health map afterwards.
	rt.probeGeneration = 0;

	/**
	 * One probe attempt. Resolves `{ ok: true }` when the route answered,
	 * `{ ok: false, failure }` when it failed, or null when the outcome is
	 * unknown (timeout, caller abort, no LLM service).
	 *
	 * @param {any} route
	 * @param {any} request - the caller request, for its abort signal.
	 * @returns {Promise<{ ok: boolean, failure?: any } | null>}
	 */
	rt.runProbe = async (route, request) => {
		const llm = rt.llmService();
		if (!llm || typeof llm.stream !== "function") return null;
		const caller = request?.signal;
		if (caller?.aborted === true) return null;
		const controller = new AbortController();
		const onAbort = () => controller.abort();
		caller?.addEventListener?.("abort", onAbort, { once: true });
		let timedOut = false;
		let cancelTimer = null;
		const timedOutPromise = new Promise((resolve) => {
			cancelTimer = rt.schedule(() => {
				timedOut = true;
				controller.abort();
				resolve(null);
			}, rt.probeTimeoutMs);
		});
		let iterator = null;
		try {
			const stream = llm.stream(probeRequestFor(route, PROBE_MESSAGE, controller.signal));
			iterator = stream !== null && typeof stream === "object"
				&& typeof stream[Symbol.asyncIterator] === "function"
				? stream[Symbol.asyncIterator]()
				: undefined;
			if (iterator === undefined) return null;
			// A probe passes only when the route reaches a terminal answer: a
			// first chunk (even a text delta) proves nothing about the rest of
			// the stream, so read to the finish chunk within the timeout.
			while (true) {
				const pending = iterator.next();
				// The probe may time out before the adapter answers; the
				// abandoned read must not become an unhandled rejection.
				pending.catch(() => {});
				const outcome = await Promise.race([pending, timedOutPromise]);
				if (outcome === null || timedOut) return null;
				// A stream that ends without a finish is inconclusive, not a
				// failure: the route answered but did not follow the protocol.
				if (outcome.done === true) return null;
				const chunk = outcome.value;
				if (chunk === null || typeof chunk !== "object" || chunk.type !== "finish") continue;
				const reason = chunk.reason;
				if (reason?.kind === "error") {
					return { ok: false, failure: reason.failure ?? { code: "UNKNOWN" } };
				}
				if (reason?.kind === "aborted") return null;
				return { ok: true };
			}
		} catch (error) {
			if (timedOut || caller?.aborted === true) return null;
			return { ok: false, failure: failureFrom(error) };
		} finally {
			if (iterator !== null && iterator !== undefined) {
				try {
					Promise.resolve(iterator.return?.()).catch(() => {});
				} catch {
					// best-effort cancellation
				}
			}
			cancelTimer?.();
			caller?.removeEventListener?.("abort", onAbort);
			controller.abort();
		}
	};

	/**
	 * Cached availability of one route.
	 *
	 * @param {any} route
	 * @param {any} request
	 * @param {any} config - normalized failover config (for onCodes).
	 * @param {boolean} [alternatives] - another model of the subscription can
	 *   take over, so a limit failure is attributed to the route.
	 * @returns {Promise<boolean | null>} false means "do not switch to it".
	 */
	rt.probeAvailability = async (route, request, config, alternatives = false) => {
		if (!rt.probeCandidates) return null;
		const key = routeKey(route);
		const generation = rt.probeGeneration;
		const time = rt.now();
		const cached = rt.probeCache.get(key);
		if (cached !== undefined) {
			const ttl = cached.ok ? PROBE_CACHE_MS : PROBE_FAILURE_CACHE_MS;
			if (time - cached.at < ttl) return cached.ok;
			rt.probeCache.delete(key);
		}
		const pending = rt.probePending.get(key);
		if (pending !== undefined) return pending;
		const promise = rt.runProbe(route, request).then((result) => {
			if (generation !== rt.probeGeneration) return null;
			if (result === null) return null;
			if (result.ok) {
				rt.probeCache.set(key, { at: rt.now(), ok: true });
				return true;
			}
			const code = failureCode(result.failure);
			// Every probe failure means "do not use this route for this
			// request". Only a failure the engine would act on is also
			// evidence about the route: a one-token probe can come back empty
			// or invalid for its own reasons, so those skip the attempt but
			// are neither cached nor written to health. The next request gets
			// a fresh chance instead of inheriting a false negative.
			if (code === "EMPTY_RESPONSE" || !config.onCodes.includes(code)) return false;
			rt.probeCache.set(key, { at: rt.now(), ok: false });
			// A probe is a real request: its failure is real health evidence.
			rt.noteFailure(route, result.failure, config, alternatives);
			return false;
		}).catch(() => null).finally(() => {
			if (rt.probePending.get(key) === promise) rt.probePending.delete(key);
		});
		rt.probePending.set(key, promise);
		return promise;
	};
	return rt;
}
