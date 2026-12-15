/**
 * dsh-multi-provider-usage - failover install half: LLM service lookup, bounded catalog discovery and chain ranking.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import {
	DEFAULT_FAILOVER_CHAIN,
	DISCOVERY_CACHE_MS,
} from "../constants.js";
import { autoChainFor, routeKey, usageIdFor } from "../routes.js";
import {
	accountBlocked,
	healthBlock,
	quotaBlocked,
} from "../health.js";
import { routeSelectable } from "../selection.js";

/**
 * Wire the LLM service lookup, bounded catalog discovery and chain ranking.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createDiscovery(ctx, rt) {
	rt.llmService = () => {
		try {
			return ctx?.llm ?? (typeof ctx?.get === "function" ? ctx.get("llm") : null);
		} catch {
			return null;
		}
	};

	// Timer handle shared with modelInfoFor so dispose() can cancel its waits.
	rt.schedule = (callback, ms) => {
		const timer = rt.setTimer(callback, ms);
		return () => rt.clearTimer(timer);
	};

	/**
	 * Await a discovery attempt for at most discoveryTimeoutMs. On timeout the
	 * request proceeds with the routes discovered so far (or the default chain),
	 * the result is cached like a completed discovery, and the pending flag is
	 * released so a later request can start a fresh attempt instead of waiting
	 * on an adapter that may never answer.
	 */
	rt.boundedDiscovery = (promise) => new Promise((resolve) => {
		let settled = false;
		let cancel = null;
		const finish = (routes) => {
			if (settled) return;
			settled = true;
			rt.pendingWaits.delete(release);
			if (cancel !== null) cancel();
			resolve(routes);
		};
		const release = () => finish(rt.discoveredRoutes.routes);
		rt.pendingWaits.add(release);
		cancel = rt.schedule(() => {
			if (rt.discoveryPending === promise) rt.discoveryPending = null;
			rt.discoveredRoutes = { at: rt.now(), routes: rt.discoveredRoutes.routes };
			finish(rt.discoveredRoutes.routes);
		}, rt.discoveryTimeoutMs);
		promise.then((routes) => finish(routes), () => finish(rt.discoveredRoutes.routes));
	});

	rt.discoverRoutes = async () => {
		const time = rt.now();
		if (time - rt.discoveredRoutes.at < DISCOVERY_CACHE_MS) return rt.discoveredRoutes.routes;
		if (rt.discoveryPending !== null) return rt.boundedDiscovery(rt.discoveryPending);
		const sequence = ++rt.discoverySequence;
		const run = (async () => {
			const llm = rt.llmService();
			if (!llm || typeof llm.listProviders !== "function" || typeof llm.listModels !== "function") {
				return [];
			}
			const providers = await Promise.resolve(llm.listProviders());
			const lists = await Promise.allSettled((Array.isArray(providers) ? providers : [])
				.map(async (provider) => {
					const providerId = typeof provider === "string"
						? provider
						: typeof provider?.id === "string" ? provider.id : "";
					if (providerId.length === 0) return [];
					const models = await Promise.resolve(llm.listModels(providerId));
					return (Array.isArray(models) ? models : [])
						.map((model) => {
							const modelId = typeof model === "string"
								? model
								: typeof model?.id === "string" ? model.id : "";
							return modelId.length === 0 ? null : { provider: providerId, model: modelId };
						})
						.filter((route) => route !== null);
				}));
			return lists.flatMap((entry) => entry.status === "fulfilled" ? entry.value : []);
		})();
		// Catalog changes must not leave route-level state behind, but
		// discovery is not authoritative for the route a session is actually
		// using (a custom adapter may not list it): those keys are kept. An
		// empty catalog is never trusted, so a transient adapter failure wipes
		// nothing.
		const pruneRouteCaches = (routes) => {
			if (routes.length === 0) return;
			const known = new Set(routes.map((route) => routeKey(route)));
			const keep = new Set();
			for (const state of rt.states.values()) {
				if (state.primary) keep.add(routeKey(state.primary));
				if (state.active) keep.add(routeKey(state.active));
			}
			for (const map of [rt.routeHealth, rt.probeCache, rt.routeLatency]) {
				if (!(map instanceof Map)) continue;
				for (const key of map.keys()) {
					if (!known.has(key) && !keep.has(key)) map.delete(key);
				}
			}
		};
		// Only the newest attempt may publish: a hung attempt that finally
		// resolves after a newer one must not overwrite fresher routes.
		const settle = (routes) => {
			if (rt.disposed || sequence !== rt.discoverySequence) return routes;
			rt.discoveredRoutes = { at: rt.now(), routes };
			pruneRouteCaches(routes);
			return routes;
		};
		const promise = run.then(settle, () => settle([])).finally(() => {
			if (rt.discoveryPending === promise) rt.discoveryPending = null;
		});
		rt.discoveryPending = promise;
		return rt.boundedDiscovery(promise);
	};

	/**
	 * Freeze the candidate order for one request. An explicit chain is kept for
	 * tests and programmatic callers; otherwise the installed adapters decide.
	 * The plugin ships no configuration for this on purpose.
	 */
	rt.effectiveChain = async (config, resolved, needs = null, reservedTokens = 0) => {
		if (config.chain.length > 0) return config.chain;
		const routes = await rt.discoverRoutes();
		const pool = routes.length > 0 ? routes : DEFAULT_FAILOVER_CHAIN;
		// One snapshot for the whole chain: a subscription that is already out
		// of quota must not take a slot that a usable subscription could use.
		const snapshot = rt.getUsageSnapshot();
		const time = rt.now();
		return autoChainFor(pool, resolved, config, {
			blocked: (route) => healthBlock(rt.health.get(usageIdFor(route, config)), time) !== null
				|| healthBlock(rt.routeHealth.get(routeKey(route)), time) !== null
				|| quotaBlocked(route, snapshot, config, time)
				|| accountBlocked(route, config, rt.accountGate)
				// A route that cannot carry this request must not take one of the
				// four slots; unknown metadata still passes.
				|| !routeSelectable(route, resolved, rt.modelInfo, needs, time, reservedTokens),
			latency: (route) => rt.routeLatency.get(routeKey(route)) ?? Infinity
		});
	};
	return rt;
}
