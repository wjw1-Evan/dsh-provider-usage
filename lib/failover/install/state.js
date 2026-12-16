/**
 * dsh-multi-provider-usage - failover install half: shared runtime: options, maps, timers and config helpers.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import {
	DISCOVERY_TIMEOUT_MS,
	isAuthFailureCode,
} from "../constants.js";
import { finiteNumber } from "../util.js";
import { normalizeFailoverConfig, routeKey } from "../routes.js";
import { redactSecrets } from "../stream.js";

/**
 * Wire the shared runtime: options, maps, timers and config helpers.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createRuntime(ctx, options = {}) {
	const rt = {};
	rt.readConfig = typeof options.readConfig === "function" ? options.readConfig : () => ({});
	rt.getUsageSnapshot = typeof options.getUsageSnapshot === "function" ? options.getUsageSnapshot : () => null;
	rt.refreshUsage = typeof options.refreshUsage === "function" ? options.refreshUsage : null;
	// Model-selection write-back: the host wires this to the session's
	// selection log so the composer's model picker follows automatic switches.
	// It receives (sessionId, route, reasoningEffort|null) and returns the
	// appended event sequence number, or null when nothing was written. The
	// engine works without it (tests, embedded use): selection then simply
	// stays untouched, exactly as before.
	rt.syncSelection = typeof options.syncSelection === "function" ? options.syncSelection : null;
	rt.logger = options.logger ?? ctx?.logger;
	rt.now = typeof options.now === "function" ? options.now : Date.now;
	rt.knownProviders = options.knownProviders ?? undefined;
	// Host-derived aliases (a user-chosen model-route provider id mapped to the
	// subscription its endpoint bills). Merged under the plugin's own aliases so
	// an explicit configuration still wins.
	rt.hostUsageAliases = options.usageAliases !== null && typeof options.usageAliases === "object" && !Array.isArray(options.usageAliases)
		? options.usageAliases
		: null;
	// Optional pay-as-you-go wallet gate (DeepSeek account): failover only needs
	// a synchronous predicate plus a background refresh, so the host owns the
	// account service and this engine stays usable without it.
	rt.accountGate = options.accountGate !== null && typeof options.accountGate === "object"
		&& typeof options.accountGate.blocked === "function"
		? options.accountGate
		: null;
	// A real availability probe costs one tiny request per candidate, so it is
	// opt-in: the plugin enables it, embedded/test callers keep the pure
	// zero-cost selection unless they ask for the probe.
	rt.probeCandidates = options.probeCandidates === true;
	rt.probeTimeoutMs = finiteNumber(options.probeTimeoutMs, 3_000, 1, 60_000);
	rt.discoveryTimeoutMs = finiteNumber(options.discoveryTimeoutMs, DISCOVERY_TIMEOUT_MS, 1, 60_000);
	rt.modelInfoTimeoutMs = finiteNumber(options.modelInfoTimeoutMs, rt.discoveryTimeoutMs, 1, 60_000);
	// Durable health is optional: without a store (tests, embedded use) the
	// engine behaves exactly as before, with process-lifetime cooldowns only.
	// Release on dispose: a late write must not touch the profile afterwards.
	rt.healthStore = options.healthStore !== null && typeof options.healthStore === "object"
		&& typeof options.healthStore.load === "function"
		&& typeof options.healthStore.save === "function"
		? options.healthStore
		: null;

	/** @type {Map<string, any>} */
	rt.states = new Map();
	/** @type {Map<string, any>} */
	rt.health = new Map();
	// Route-scoped blocks for a model's own usage limit: the subscription (and
	// its other models) stays usable. Keyed by routeKey and persisted next to
	// provider health with a scope marker.
	/** @type {Map<string, any>} */
	rt.routeHealth = new Map();
	// Measured latency (EWMA, ms) of successful attempts per route. Chain
	// ranking uses it only as a tiebreaker, so sparse data never reorders
	// candidates on its own.
	rt.routeLatency = new Map();
	rt.noteLatency = (route, ms) => {
		if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return;
		const key = routeKey(route);
		const previous = rt.routeLatency.get(key);
		rt.routeLatency.set(key, previous === undefined ? ms : previous * 0.7 + ms * 0.3);
	};
	rt.modelInfo = new Map();
	rt.modelPending = new Map();
	rt.disposers = [];
	// Pending timeout timers (discovery, model metadata). dispose() clears
	// them and every callback re-checks `disposed` so nothing fires late.
	rt.timers = new Set();
	// Bounded waits (discovery, model metadata) in flight. dispose() releases
	// each one with the best answer it has so a request never hangs on a
	// torn-down plugin; each release unregisters itself when it settles.
	rt.pendingWaits = new Set();
	rt.trackWait = (release) => {
		rt.pendingWaits.add(release);
		return () => rt.pendingWaits.delete(release);
	};
	/**
	 * Wait for `ms` without surviving teardown: the wait resolves early when
	 * the caller aborts or the plugin is disposed, and its timer is cleaned up
	 * either way. Used between same-route retries.
	 *
	 * @param {number} ms
	 * @param {AbortSignal} [signal]
	 * @returns {Promise<void>}
	 */
	rt.sleep = (ms, signal) => new Promise((resolve) => {
		if (!(ms > 0) || rt.disposed || signal?.aborted === true) {
			resolve();
			return;
		}
		let timer = null;
		let release = null;
		const done = () => {
			if (timer !== null) rt.clearTimer(timer);
			if (release !== null) release();
			try {
				signal?.removeEventListener?.("abort", done);
			} catch {
				// the signal may be foreign or already torn down
			}
			resolve();
		};
		timer = rt.setTimer(done, ms);
		release = rt.trackWait(done);
		try {
			signal?.addEventListener?.("abort", done, { once: true });
		} catch {
			// ditto: waiting still resolves through the timer
		}
	});
	rt.setTimer = (callback, ms) => {
		const timer = setTimeout(() => {
			rt.timers.delete(timer);
			if (rt.disposed) return;
			callback();
		}, ms);
		if (typeof timer?.unref === "function") timer.unref();
		rt.timers.add(timer);
		return timer;
	};
	rt.clearTimer = (timer) => {
		if (timer === undefined) return;
		rt.timers.delete(timer);
		clearTimeout(timer);
	};
	rt.disposed = false;
	rt.lastDecision = null;
	rt.lastError = null;
	rt.lastUsageRefreshAt = 0;
	// Catalog discovery is cached: a request must not enumerate every provider
	// and model on each turn. The per-request chain is frozen after discovery.
	rt.discoveredRoutes = { at: 0, routes: [] };
	rt.discoveryPending = null;
	rt.discoverySequence = 0;
	rt.lastChain = [];
	// The last foreground route dispatched. Background requests (session title,
	// compaction) must not make the widget's "current provider" jump around.
	rt.currentRoute = null;
	rt.MAX_STATES = 500;
	// Terminal failures the stream wrapper has already seen, by object
	// identity, and the last one per request abort signal. agent/request-error
	// carries the very same failure object for the same finish, so identity (not
	// a time window) tells a duplicate from a genuinely new failure.
	rt.seenFailures = new WeakSet();
	rt.attemptBySignal = new WeakMap();
	rt.lastConfigSignature = null;

	rt.failoverConfig = () => {
		try {
			const own = rt.readConfig() ?? {};
			const source = rt.hostUsageAliases === null ? own : {
				...own,
				failoverUsageAliases: {
					...(own.failoverUsageAliases !== null && typeof own.failoverUsageAliases === "object" && !Array.isArray(own.failoverUsageAliases)
						? own.failoverUsageAliases
						: {}),
					...rt.hostUsageAliases
				}
			};
			return normalizeFailoverConfig(source, rt.knownProviders);
		} catch {
			return normalizeFailoverConfig({}, rt.knownProviders);
		}
	};

	// The settings that decide how long a provider stays blocked. When they
	// change between requests the operator has touched failover settings (e.g.
	// after fixing a credential): persisted credential blocks are forgiven so
	// the fixed key is tried on the next request instead of after the cooldown.
	rt.configSignature = (config) => JSON.stringify([
		config.cooldownMs,
		config.authCooldownMs,
		config.onCodes,
		config.usageAliases,
		config.allowedProviders,
		config.chain
	]);
	rt.forgetAuthBlocks = () => {
		let forgotten = 0;
		for (const [usageId, record] of rt.health) {
			if (isAuthFailureCode(record.code) && rt.health.delete(usageId)) forgotten += 1;
		}
		if (forgotten > 0) {
			// A fixed credential must be retried now: a negative probe answer
			// from the broken key must not keep the route skipped for its TTL.
			if (rt.probeCache !== undefined) rt.probeCache.clear();
			rt.persistHealth();
		}
	};
	rt.configNow = () => {
		const config = rt.failoverConfig();
		if (rt.disposed) return config;
		const signature = rt.configSignature(config);
		if (rt.lastConfigSignature !== null && signature !== rt.lastConfigSignature) rt.forgetAuthBlocks();
		rt.lastConfigSignature = signature;
		return config;
	};

	rt.log = (message) => {
		try {
			if (typeof rt.logger?.warn === "function") rt.logger.warn(`dsh-multi-provider-usage: failover: ${redactSecrets(String(message))}`);
		} catch {
			// logging is best-effort
		}
	};
	return rt;
}
