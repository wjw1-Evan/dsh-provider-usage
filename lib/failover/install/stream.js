/**
 * dsh-multi-provider-usage - failover install half: the request pipeline and per-attempt fallback replay.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import { isAuthFailureCode } from "../constants.js";
import {
	routeKey,
	sameRoute,
	usageIdFor,
} from "../routes.js";
import { streamChunkHasVisibleContent } from "../stream.js";
import { healthBlock } from "../health.js";
import {
	messagesNeed,
	selectCandidate,
} from "../selection.js";
import {
	dispatchOptionsFor,
	failureCode,
	failureFrom,
	isAbortFailure,
	isInternal,
	modelInfoFor,
} from "../model-info.js";

/**
 * Wire the the request pipeline and per-attempt fallback replay.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createStream(ctx, rt) {
	/**
	 * Replay one request on another route through the public LLM stream. The
	 * marker stops this listener from re-entering itself; the copied request
	 * keeps the caller's messages, tools, session id, and abort signal.
	 */
	rt.dispatchFallback = (request, route) => {
		const llm = rt.llmService();
		if (!llm || typeof llm.stream !== "function") {
			throw Object.assign(
				new Error(`LLM stream is unavailable for fallback route ${routeKey(route)}`),
				{ code: "NO_ADAPTER" }
			);
		}
		return llm.stream(dispatchOptionsFor(request, route, rt.modelInfo, rt.now()));
	};

	/**
	 * Transport-level failover. Visible chunks stream through immediately; a
	 * terminal failure is held only while the attempt is still empty, so a
	 * response that the user may already have seen is never discarded.
	 */
	rt.failoverStream = async function* failoverStream(request, next, config) {
		const sessionId = typeof request.sessionId === "string" ? request.sessionId : null;
		const state = rt.stateFor(sessionId);
		// A background request (session title, compaction) has no user-visible
		// output: buffering it makes a failed attempt fully replayable, because
		// the caller never saw a partial answer.
		const purpose = typeof request.purpose === "string" ? request.purpose.trim() : "";
		const background = purpose !== "";
		// Attempt progress is per request: a sticky replay starts a fresh budget
		// and getStatus must not report the previous request's count.
		state.attempts = 0;
		const resolved = { provider: request.provider, model: request.model };
		rt.observeResolved(state, resolved);
		// Snapshot the manual-selection epoch for this request: a model the user
		// picks while this attempt (or turn) is running bumps it, and the
		// switch's write-back below must then leave that newer choice alone.
		const selectionEpoch = state.selectionEpoch;
		// Retry progress is per request, not per session: the session-title
		// request and the main step can run at the same time and share one
		// session id. A shared counter made concurrent requests consume each
		// other's switch budget.
		const tried = new Set();
		let attempts = 0;
		// Every candidate must pass a real availability probe before it can
		// serve the request. One probe per request was not enough: after the
		// first candidate failed its probe the next one took over untested.
		// `probed` keeps one route from being probed twice in the same request;
		// the probe cache and the shared pending map keep the cost bounded
		// across requests.
		const probed = new Set();
		// Whether another model of the same subscription can take over in this
		// request. Only then may a limit failure be attributed to the route
		// instead of the whole subscription.
		const hasAlternative = (route) => {
			const usage = usageIdFor(route, config);
			const time = rt.now();
			// An already-blocked subscription keeps the provider-level record:
			// this failure belongs to the same outage (or its half-open probe).
			if (healthBlock(rt.health.get(usage), time) !== null) return false;
			// A chain candidate may be replaced by a catalog sibling on the next
			// request, so the whole catalog counts. The primary can only be
			// replaced by something already in this request's chain.
			const primary = state.primary ?? resolved;
			const pool = sameRoute(route, primary) ? chain : [...chain, ...(rt.discoveredRoutes?.routes ?? [])];
			return pool.some((other) => !sameRoute(other, route)
				&& !tried.has(routeKey(other))
				&& usageIdFor(other, config) === usage
				// A candidate that is itself blocked cannot take over.
				&& healthBlock(rt.routeHealth.get(routeKey(other)), time) === null);
		};
		const usableCandidate = async (current) => {
			while (current !== null && rt.probeCandidates && !sameRoute(current.route, resolved)) {
				const key = routeKey(current.route);
				if (probed.has(key)) return current;
				probed.add(key);
				const verdict = await rt.probeAvailability(current.route, request, config, hasAlternative(current.route));
				if (verdict !== false) return current;
				// The probe answered with a real failure: do not spend the
				// request on this route, and let health (written by the probe)
				// keep it out of the next selection. A failed probe is evidence
				// about the route, not about one pricing mode, so the balance
				// variant is blocked too: otherwise selection's second pass
				// could hand the same untested route back.
				tried.add(key);
				tried.add(`${key}#balance`);
				current = selectCandidate(
					state,
					state.primary ?? resolved,
					config,
					rt.getUsageSnapshot(),
					rt.now(),
					rt.health,
					needs,
					rt.modelInfo,
					chain,
					tried,
					rt.accountGate,
					request.maxTokens,
					rt.routeHealth
				);
			}
			return current;
		};
		// The terminal finish of the attempt on the resolved (primary) route.
		// When a fallback later fails with a code failover does not handle, the
		// user is shown this original error rather than the fallback's.
		let primaryFinish = null;
		rt.maybeRefreshUsage(config);
		rt.refreshAccountBalance(config);

		const needs = messagesNeed(request.messages);
		// Freeze one chain per request: a retry must not re-rank candidates and
		// oscillate, and a second failure should continue down the same list.
		const chain = await rt.effectiveChain(config, resolved, needs, request.maxTokens);
		rt.lastChain = chain;
		const candidates = [resolved, ...chain];
		await Promise.allSettled(candidates.map((route) => modelInfoFor(
			ctx, route, rt.modelInfo, rt.modelPending, rt.now(), rt.modelInfoTimeoutMs, rt.schedule, rt.trackWait
		)));

		const snapshot = rt.getUsageSnapshot();
		let wanted = selectCandidate(state, resolved, config, snapshot, rt.now(), rt.health, needs, rt.modelInfo, chain, tried, rt.accountGate, request.maxTokens, rt.routeHealth);
		wanted = await usableCandidate(wanted);
		if (wanted === null) {
			if (!background) state.reason = "exhausted";
			// No candidate can take this request, so the core's own stream is
			// used unchanged. Observe its terminal chunk anyway: a success must
			// clear stale health, and a failure must be attributed to the route
			// that actually served the request (agent/request-error only carries
			// the selected provider, which is the primary here).
			let finish = null;
			for await (const chunk of next()) {
				if (chunk !== null && typeof chunk === "object" && chunk.type === "finish") {
					finish = chunk;
					break;
				}
				yield chunk;
			}
			if (finish === null) {
				// A stream that dies without a finish must surface as an error:
				// the core would otherwise treat the partial answer as a normal
				// stop and the turn would end silently.
				finish = {
					type: "finish",
					reason: {
						kind: "error",
						failure: {
							code: "TRANSPORT",
							message: `LLM stream for ${routeKey(resolved)} ended without a finish chunk`
						}
					}
				};
			}
			const reason = finish.reason ?? { kind: "error", failure: { code: "UNKNOWN" } };
			if (reason.kind !== "error" && reason.kind !== "aborted") {
				rt.noteSuccess(resolved, config);
				yield finish;
				return;
			}
			const failure = reason.failure ?? { code: "UNKNOWN" };
			if (!isAbortFailure(failure, request.signal)) {
				if (config.onCodes.includes(failureCode(failure))) rt.noteFailure(resolved, failure, config, hasAlternative(resolved));
				rt.rememberTerminalFailure(failure, request.signal);
			}
			yield finish;
			return;
		}

		let route = wanted.route;
		const previousActive = state.active;
		const toPrimary = sameRoute(route, state.primary);
		// A background request (session title, compaction) must not move what the
		// widget reports as this conversation's route.
		if (!background) {
			if (toPrimary) {
				if (previousActive !== null) {
					rt.recordDecision(previousActive, route, "recovered", false);
					state.reason = "recovered";
				}
				state.active = null;
				state.activeBalance = wanted.balance === true;
			} else {
				if (previousActive === null || !sameRoute(previousActive, route)) {
					rt.recordDecision(resolved, route, wanted.balance ? "balance" : "proactive", wanted.balance);
					state.reason = wanted.balance ? "balance" : "proactive";
				}
				state.active = route;
				state.activeBalance = wanted.balance === true;
			}
		}
		rt.rememberCurrent(route, request, config);
		if (!sameRoute(route, resolved)) rt.syncSelectionFor(state, sessionId, route, request, config, selectionEpoch);

		let dispatchIndex = 0;
		while (true) {
			// A half-open probe lease is owned by this attempt: it is released
			// if the caller aborts before the attempt learns anything.
			const claimed = rt.claimProbe(route, config);
			const startedAt = rt.now();
			let stream = null;
			let thrown = null;
			try {
				stream = dispatchIndex === 0 && sameRoute(route, resolved)
					? next()
					: rt.dispatchFallback(request, route);
				if (stream === null || typeof stream?.[Symbol.asyncIterator] !== "function") {
					throw Object.assign(
						new Error(`LLM stream is unavailable for route ${routeKey(route)}`),
						{ code: "NO_ADAPTER" }
					);
				}
			} catch (error) {
				thrown = error;
			}
			dispatchIndex += 1;

			const buffered = [];
			let visible = false;
			let finish = null;
			if (thrown === null) {
				try {
					for await (const chunk of stream) {
						if (chunk !== null && typeof chunk === "object" && chunk.type === "finish") {
							finish = chunk;
							break;
						}
						if (background) {
							buffered.push(chunk);
						} else if (!visible) {
							if (streamChunkHasVisibleContent(chunk)) {
								visible = true;
								for (const item of buffered) yield item;
								buffered.length = 0;
								yield chunk;
							} else {
								buffered.push(chunk);
							}
						} else {
							yield chunk;
						}
					}
				} catch (error) {
					thrown = error;
				}
			}
			if (thrown === null && finish === null) {
				thrown = Object.assign(
					new Error(`LLM stream for ${routeKey(route)} ended without a finish chunk`),
					{ code: "TRANSPORT" }
				);
			}
			if (thrown !== null) {
				if (visible) {
					// No health record is written on this path, so the half-open
					// lease must not outlive the attempt.
					if (claimed) rt.releaseProbe(route, config);
					throw thrown;
				}
				finish = { type: "finish", reason: { kind: "error", failure: failureFrom(thrown) } };
			}

			const reason = finish?.reason ?? { kind: "error", failure: { code: "UNKNOWN" } };
			if (reason.kind !== "error" && reason.kind !== "aborted") {
				rt.noteSuccess(route, config);
				rt.noteLatency(route, rt.now() - startedAt);
				for (const item of buffered) yield item;
				yield finish;
				return;
			}

			const failure = reason.failure ?? { code: "UNKNOWN" };
			if (isAbortFailure(failure, request.signal)) {
				// Aborted by the caller, not failed by the provider: hand the
				// half-open probe back so the next request can probe right away.
				if (claimed) rt.releaseProbe(route, config);
				for (const item of buffered) yield item;
				yield finish;
				return;
			}
			const code = failureCode(failure);
			if (sameRoute(route, resolved) && primaryFinish === null) primaryFinish = finish;
			if (visible) {
				if (config.onCodes.includes(code)) rt.noteFailure(route, failure, config, hasAlternative(route));
				// A non-blocking or unknown code writes no health record; the probe
				// lease would otherwise keep the provider out for its whole TTL.
				if (claimed) rt.releaseProbe(route, config);
				rt.rememberTerminalFailure(failure, request.signal);
				yield finish;
				return;
			}
			const matched = config.onCodes.includes(code);
			// Record every terminal failure, including the one that spends the
			// last attempt: the next request must skip the route that just failed.
			if (matched) rt.noteFailure(route, failure, config, hasAlternative(route));
			if (!matched || attempts >= config.maxAttempts) {
				if (claimed) rt.releaseProbe(route, config);
				rt.rememberTerminalFailure(failure, request.signal);
				for (const item of buffered) yield item;
				// An error failover does not know how to interpret came from a
				// fallback the user did not pick: surface the primary's original
				// error instead, so the message matches the provider they chose.
				yield !matched && primaryFinish !== null && !sameRoute(route, resolved) ? primaryFinish : finish;
				return;
			}

			tried.add(routeKey(route));
			if (state.activeBalance && state.active !== null && sameRoute(route, state.active)) {
				tried.add(`${routeKey(route)}#balance`);
			}
			state.activeBalance = false;
			attempts += 1;
			state.attempts = attempts;
			let nextWanted = selectCandidate(
				state,
				state.primary ?? resolved,
				config,
				rt.getUsageSnapshot(),
				rt.now(),
				rt.health,
				needs,
				rt.modelInfo,
				chain,
				tried,
				rt.accountGate,
				request.maxTokens,
				rt.routeHealth
			);
			nextWanted = await usableCandidate(nextWanted);
			if (nextWanted === null) {
				if (!background) state.reason = "exhausted";
				if (claimed) rt.releaseProbe(route, config);
				rt.rememberTerminalFailure(failure, request.signal);
				for (const item of buffered) yield item;
				yield finish;
				return;
			}
			const nextRoute = nextWanted.route;
			const reasonText = isAuthFailureCode(code)
				? "auth"
				: nextWanted.balance ? "balance"
				: code === "QUOTA" || code === "ACCOUNT_QUOTA" ? "quota"
				: code.toLowerCase().replace(/_/g, "-");
			if (!background) {
				if (sameRoute(nextRoute, state.primary)) {
					state.active = null;
					state.activeBalance = nextWanted.balance === true;
				} else {
					state.active = nextRoute;
					state.activeBalance = nextWanted.balance === true;
				}
				state.reason = reasonText;
				rt.recordDecision(route, nextRoute, reasonText, nextWanted.balance);
			}
			route = nextRoute;
			rt.rememberCurrent(route, request, config);
			rt.syncSelectionFor(state, sessionId, route, request, config, selectionEpoch);
		}
	}

	rt.onLlmStream = (request, next) => {
		if (rt.disposed) return next();
		if (isInternal(request)) return next();
		const config = rt.configNow();
		if (!config.enabled) return next();
		if (request === null || typeof request !== "object"
			|| typeof request.provider !== "string" || typeof request.model !== "string") return next();
		const stream = rt.failoverStream(request, next, config);
		// Only a foreground step makes a conversation "in use": a session-title
		// or compaction request must not make another conversation's card look
		// active. Requests without a session id cannot be attributed, so their
		// route is only visible through the global `current` marker.
		const purpose = typeof request.purpose === "string" ? request.purpose.trim() : "";
		const sessionId = typeof request.sessionId === "string" ? request.sessionId : "";
		if (purpose !== "" || sessionId.length === 0) return stream;
		return rt.trackForeground(rt.stateFor(sessionId), stream);
	};
	return rt;
}
