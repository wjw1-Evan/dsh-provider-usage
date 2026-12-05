/**
 * dsh-multi-provider-usage - failover install half: per-session state, selection write-back and sticky routes.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import { cachedModelInfo } from "../constants.js";
import {
	routeKey,
	sameRoute,
} from "../routes.js";
import { messageForStorage } from "../health.js";
import { reasoningEffortSupported } from "../model-info.js";

/**
 * Wire the per-session state, selection write-back and sticky routes.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createSession(ctx, rt) {
	// Selection write-back bookkeeping. session.append publishes its
	// session/event synchronously, so the manual-pick listener below also sees
	// the engine's own writes. expectOwnSelection tags the append window
	// (single-threaded and synchronous here, so no interleaving), and the
	// per-session sequence set keeps older writes recognized afterwards.
	rt.ownSelections = new Map();
	rt.MAX_OWN_SELECTIONS = 8;
	rt.expectOwnSelection = null;
	rt.onSessionEvent = (session, event) => {
		try {
			if (event === null || typeof event !== "object" || event.type !== "model/selection") return;
			const sessionId = typeof session?.id === "string" ? session.id : null;
			if (sessionId === null) return;
			if (rt.expectOwnSelection === sessionId) return;
			const own = rt.ownSelections.get(sessionId);
			if (own !== undefined && own.delete(event.seq)) return;
			const state = rt.states.get(sessionId);
			if (state === undefined || state.autoRoute === null) return;
			// A selection the engine did not write is a manual pick (composer,
			// /model command, preset): stop treating the session's route as an
			// automatic one, so it stays sticky like any user choice.
			state.autoRoute = null;
			if (state.active !== null) state.reason = "user";
		} catch {
			// event handling is best-effort
		}
	};
	rt.disposeSessionListener = typeof ctx?.on === "function"
		? ctx.on("session/event", rt.onSessionEvent)
		: null;
	if (typeof rt.disposeSessionListener === "function") {
		rt.disposers.push(() => {
			try {
				rt.disposeSessionListener();
			} catch {
				// best-effort disposal
			}
		});
	}

	// Restore the synced-selection markers persisted next to the health
	// records. Only sessions whose selection the engine itself wrote are
	// restored; a session a user re-selected by hand is absent from the
	// snapshot (its autoRoute was cleared) and stays sticky after restart.
	rt.restoreSelections = () => {
		if (rt.healthStore === null || typeof rt.healthStore.loadSessions !== "function") return;
		let raw = [];
		try {
			const sessions = rt.healthStore.loadSessions();
			raw = Array.isArray(sessions) ? sessions : [];
		} catch (error) {
			rt.log(`cannot restore synced selections: ${messageForStorage(error)}`);
			return;
		}
		for (const entry of raw.slice(0, rt.MAX_STATES)) {
			const sessionId = typeof entry?.sessionId === "string" ? entry.sessionId.trim() : "";
			if (sessionId.length === 0 || rt.states.has(sessionId)) continue;
			const route = (value) => value !== null && typeof value === "object"
				&& typeof value.provider === "string" && value.provider.length > 0
				&& typeof value.model === "string" && value.model.length > 0
				? { provider: value.provider, model: value.model }
				: null;
			const primary = route(entry.primary);
			const autoRoute = route(entry.autoRoute);
			if (primary === null || autoRoute === null) continue;
			const state = rt.newState();
			state.primary = primary;
			state.active = route(entry.active);
			state.autoRoute = autoRoute;
			state.reason = typeof entry.reason === "string" ? entry.reason : null;
			rt.states.set(sessionId, state);
		}
	};

	/**
	 * Write an automatic route change back to the session's model selection,
	 * so the composer's model picker follows the switch and the next step
	 * starts on the fallback directly instead of wasting a primary attempt.
	 * Foreground requests only: a background session-title or compaction
	 * request must not move the user's picker. Returns true when the
	 * selection was written.
	 */
	rt.syncSelectionFor = (state, sessionId, route, request, config) => {
		if (rt.syncSelection === null || state === null) return false;
		if (sessionId === null || config.syncSelection !== true) return false;
		if (route === null || typeof route.provider !== "string" || typeof route.model !== "string") return false;
		if (route.provider.length === 0 || route.model.length === 0) return false;
		const purpose = typeof request?.purpose === "string" ? request.purpose.trim() : "";
		if (purpose !== "") return false;
		// Only a change that actually reaches the user: when the chosen route
		// equals the route the request already resolves to (no switch, or a
		// sticky route the user picked by hand), writing it back would only
		// relabel a manual pick as an automatic one.
		const resolvedRoute = {
			provider: typeof request?.provider === "string" ? request.provider : "",
			model: typeof request?.model === "string" ? request.model : ""
		};
		if (resolvedRoute.provider.length > 0 && sameRoute(resolvedRoute, route)) return false;
		if (state.autoRoute !== null && sameRoute(state.autoRoute, route)) return false;
		// Match the replayed request's effort: drop one the fallback cannot
		// accept, exactly like dispatchOptionsFor does.
		const effort = typeof request?.reasoningEffort === "string" && request.reasoningEffort.length > 0
			&& reasoningEffortSupported(cachedModelInfo(rt.modelInfo, routeKey(route), rt.now()), request.reasoningEffort)
			? request.reasoningEffort
			: null;
		rt.expectOwnSelection = sessionId;
		let seq = null;
		try {
			seq = rt.syncSelection(sessionId, { provider: route.provider, model: route.model }, effort);
		} catch (error) {
			rt.log(`cannot sync model selection: ${messageForStorage(error)}`);
		} finally {
			rt.expectOwnSelection = null;
		}
		if (typeof seq !== "number" || !Number.isFinite(seq)) return false;
		let own = rt.ownSelections.get(sessionId);
		if (own === undefined) {
			own = new Set();
			rt.ownSelections.set(sessionId, own);
		}
		own.add(seq);
		while (own.size > rt.MAX_OWN_SELECTIONS) own.delete(own.values().next().value);
		state.autoRoute = { provider: route.provider, model: route.model };
		// The synced selection rides along with the health snapshot, so a
		// restart must not mistake it for a manual pick.
		rt.persistHealth();
		return true;
	};

	rt.newState = () => ({
		primary: null,
		active: null,
		activeBalance: false,
		reason: null,
		attempts: 0,
		// The route this engine last wrote back to the session's model
		// selection. Non-null marks the session's current selection as an
		// automatic choice: it must not be treated as a user-picked sticky
		// fallback, and the primary may recover over it. A model/selection
		// event the engine did not write clears this (manual pick wins).
		autoRoute: null
	});

	/**
	 * Remember a terminal failure the stream wrapper observed, by object
	 * identity and per request abort signal. The later agent/request-error
	 * event for the same finish carries the same failure object (DSH passes
	 * `finish.failure` through), so the fallback listener can tell that
	 * duplicate from a genuinely new failure without a time window.
	 */
	rt.rememberTerminalFailure = (failure, signal) => {
		if (failure === null || typeof failure !== "object") return;
		rt.seenFailures.add(failure);
		if (signal !== null && signal !== undefined && (typeof signal === "object" || typeof signal === "function")) {
			rt.attemptBySignal.set(signal, failure);
		}
	};
	rt.failureAlreadySeen = (failure, signal) => {
		if (failure !== null && typeof failure === "object" && rt.seenFailures.has(failure)) return true;
		if (signal === null || signal === undefined || (typeof signal !== "object" && typeof signal !== "function")) return false;
		// The wrapper saw this request's terminal finish: the event describes
		// that same attempt even if the dispatcher copied the failure object.
		return rt.attemptBySignal.has(signal);
	};

	rt.stateFor = (sessionId) => {
		if (typeof sessionId !== "string" || sessionId.length === 0) return rt.newState();
		let state = rt.states.get(sessionId);
		if (state === undefined) {
			if (rt.states.size >= rt.MAX_STATES) {
				const oldest = rt.states.keys().next().value;
				if (oldest !== undefined) rt.states.delete(oldest);
			}
			state = rt.newState();
		} else {
			// Refresh insertion order so eviction is least-recently-used rather
			// than oldest-created: long-lived sessions must keep their state.
			rt.states.delete(sessionId);
		}
		rt.states.set(sessionId, state);
		return state;
	};

	/**
	 * Keep the session's selected route as the primary. A resolved route equal
	 * to the active fallback stays sticky: that only happens when the user
	 * manually selects a fallback route (DSH fixes the model before each step
	 * and never persists a fallback route). Treating it as a new primary would
	 * override the user's choice and prevent recovery after quota resets.
	 */
	rt.observeResolved = (state, resolved) => {
		// The engine's own write-back comes back as the resolved route on the
		// next request (DSH fixes the selection before each step). That is an
		// automatic choice, not a user switch: keep primary and active as they
		// are so the primary can recover over the synced fallback later.
		if (state.autoRoute !== null && sameRoute(resolved, state.autoRoute)) return;
		if (state.primary === null) {
			state.primary = resolved;
			return;
		}
		// A resolved route equal to the active fallback without a synced
		// selection means the user selected it manually: keep it sticky.
		if (state.active !== null && sameRoute(resolved, state.active)) return;
		if (!sameRoute(resolved, state.primary)) {
			state.primary = resolved;
			state.active = null;
			state.activeBalance = false;
			state.reason = "user";
		}
	};
	return rt;
}
