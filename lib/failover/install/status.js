/**
 * dsh-multi-provider-usage - failover install half: status reporting, dispose and refresh.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import {
	compareIds,
	routeKey,
	usageIdFor,
} from "../routes.js";
import {
	LIVE_SESSION_MS,
	MAX_CURRENT_SESSIONS,
} from "../constants.js";
import {
	accountBlocked,
	healthBlock,
	messageForStorage,
	quotaBlocked,
} from "../health.js";

/**
 * Wire the status reporting, dispose and refresh.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createStatus(rt) {
	rt.getStatus = () => {
		const config = rt.configNow();
		const time = rt.now();
		const frozen = rt.lastChain.length > 0 ? rt.lastChain : config.chain;
		// The frozen order belongs to one request, but the widget keeps polling
		// between requests: a subscription that ran out after the freeze must
		// disappear from the published chain too. It is not re-ranked here —
		// the next request rebuilds the chain with the routes below the cap.
		const snapshot = rt.getUsageSnapshot();
		rt.refreshAccountBalance(config);
		const chain = frozen.filter((route) => healthBlock(rt.health.get(usageIdFor(route, config)), time) === null
			&& healthBlock(rt.routeHealth.get(routeKey(route)), time) === null
			&& !quotaBlocked(route, snapshot, config, time)
			&& !accountBlocked(route, config, rt.accountGate));
		// Several conversations may use different models at the same time. The
		// single `current` marker can only name the last foreground request, so
		// the UI also gets every route that is actually in use: streaming now,
		// or used within LIVE_SESSION_MS (covers tool execution between steps).
		// Background requests never update lastForegroundAt, so a title request
		// cannot make its session look like an active conversation.
		const currentSessions = [];
		for (const [sessionId, state] of rt.states) {
			const route = state.active ?? state.primary;
			if (route === null) continue;
			const running = state.inFlight > 0;
			const at = state.lastForegroundAt > 0 ? state.lastForegroundAt : 0;
			if (!running && (at === 0 || time - at > LIVE_SESSION_MS)) continue;
			currentSessions.push({
				sessionId,
				provider: route.provider,
				model: route.model,
				usage: usageIdFor(route, config),
				running,
				at: new Date(at > 0 ? at : time).toISOString()
			});
		}
		currentSessions.sort((left, right) => Date.parse(right.at) - Date.parse(left.at));
		// The single route the automatic switch would try next: the first usable
		// entry in the frozen order that no live conversation is already on,
		// falling back to the first entry when every route is in use. The UI
		// shows only this target, never the ranked alternatives behind it.
		const inUse = new Set(currentSessions.map((entry) => `${entry.provider}::${entry.model}`));
		const nextRoute = chain.find((route) => !inUse.has(`${route.provider}::${route.model}`)) ?? chain[0] ?? null;
		return {
			enabled: config.enabled,
			auto: config.chain.length === 0,
			chain: chain.map((route) => ({
				provider: route.provider,
				model: route.model,
				usage: usageIdFor(route, config)
			})),
			// The next switch target, already resolved to one provider/model.
			next: nextRoute === null ? null : {
				provider: nextRoute.provider,
				model: nextRoute.model,
				usage: usageIdFor(nextRoute, config)
			},
			balancePolicy: config.balancePolicy,
			allowedProviders: [...config.allowedProviders],
			current: rt.currentRoute === null ? null : {
				provider: rt.currentRoute.provider,
				model: rt.currentRoute.model,
				usage: rt.currentRoute.usage,
				at: new Date(rt.currentRoute.at).toISOString()
			},
			currentSessions: currentSessions.slice(0, MAX_CURRENT_SESSIONS),
			health: [...rt.health.entries()]
				.sort(([left], [right]) => compareIds(left, right))
				.map(([provider, record]) => ({
					provider,
					code: record.code,
					source: record.source,
					strikes: record.strikes,
					blockedUntil: new Date(record.blockedUntil).toISOString(),
					probeUntil: record.probeUntil > 0 ? new Date(record.probeUntil).toISOString() : null,
					blocked: record.blockedUntil > time,
					halfOpen: record.blockedUntil <= time && record.probeUntil > time,
					lastFailureAt: new Date(record.lastFailureAt).toISOString(),
					message: record.message
				})),
			// Free-model limits block one model, not the subscription: they are
			// reported apart from the provider health above.
			routeHealth: [...rt.routeHealth.values()]
				.sort((left, right) => compareIds(routeKey(left), routeKey(right)))
				.map((record) => ({
					provider: record.provider,
					model: record.model,
					usage: usageIdFor(record, config),
					code: record.code,
					strikes: record.strikes,
					blockedUntil: new Date(record.blockedUntil).toISOString(),
					blocked: record.blockedUntil > time,
					lastFailureAt: new Date(record.lastFailureAt).toISOString(),
					message: record.message
				})),
			persistence: {
				enabled: rt.healthStore !== null,
				restored: rt.persistence.restored,
				restoredAt: rt.persistence.restoredAt === null ? null : new Date(rt.persistence.restoredAt).toISOString(),
				savedAt: rt.healthSavedAt === null ? null : new Date(rt.healthSavedAt).toISOString()
			},
			active: [...rt.states.entries()]
				.filter(([, state]) => state.primary !== null || state.active !== null)
				.map(([sessionId, state]) => ({
					sessionId,
					primary: state.primary ? { provider: state.primary.provider, model: state.primary.model } : null,
					active: state.active ? { provider: state.active.provider, model: state.active.model } : null,
					synced: state.autoRoute !== null,
					reason: state.reason,
					attempts: state.attempts
				})),
			lastDecision: rt.lastDecision === null ? null : {
				...rt.lastDecision,
				at: new Date(rt.lastDecision.at).toISOString()
			},
			lastError: rt.lastError
		};
	};

	rt.status = {
		dispose() {
			if (rt.disposed) return;
			rt.disposed = true;
			// Waits still in flight (model info, discovery bound) are released with
			// the best answer available so no request hangs on a torn-down plugin;
			// their timers are cleared so nothing fires late, and no health is
			// persisted after dispose.
			for (const release of rt.pendingWaits) {
				try {
					release();
				} catch {
					// best-effort release
				}
			}
			rt.pendingWaits.clear();
			for (const timer of rt.timers) clearTimeout(timer);
			rt.timers.clear();
			rt.healthStore = null;
			rt.discoveryPending = null;
			for (const dispose of rt.disposers.splice(0)) {
				try {
					dispose();
				} catch {
					// best-effort disposal
				}
			}
			rt.states.clear();
			rt.ownSelections.clear();
			rt.health.clear();
			rt.modelInfo.clear();
			rt.modelPending.clear();
			if (rt.probeCache !== undefined) rt.probeCache.clear();
			if (rt.probePending !== undefined) rt.probePending.clear();
			rt.routeHealth.clear();
		},
		getStatus: rt.getStatus,
		resetHealth() {
			const hadHealth = rt.health.size > 0 || rt.routeHealth.size > 0;
			rt.health.clear();
			rt.routeHealth.clear();
			// A manual reset must also forget cached probe verdicts: a route
			// whose probe failed before must be tested again instead of staying
			// skipped for the rest of the short negative TTL.
			if (rt.probeCache !== undefined) rt.probeCache.clear();
			// An in-flight probe started before the reset must not write its
			// verdict (cache or health) after the user asked to discard it.
			rt.probeGeneration += 1;
			if (rt.probePending !== undefined) rt.probePending.clear();
			// Do not create a profile file just to say "nothing is blocked": a
			// reset on an empty map has nothing to persist.
			if (hadHealth) rt.persistHealth();
			rt.lastDecision = null;
			rt.lastError = null;
		},
		refresh() {
			if (rt.accountGate !== null && typeof rt.accountGate.refresh === "function") {
				try {
					Promise.resolve(rt.accountGate.refresh({ force: true })).catch(() => {});
				} catch {
					// best-effort: usage refresh below still reports its own errors
				}
			}
			if (rt.refreshUsage === null) return Promise.resolve(null);
			return Promise.resolve()
				.then(() => rt.refreshUsage())
				.then((value) => {
					rt.lastError = null;
					return value;
				}, (error) => {
					rt.lastError = { at: rt.now(), message: messageForStorage(error) };
					throw error;
				});
		}
	};
	return rt.status;
}
