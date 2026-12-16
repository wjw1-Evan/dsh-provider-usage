/**
 * dsh-multi-provider-usage - failover install half: durable health, cooldown bookkeeping and probe leases.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import {
	MAX_AUTH_COOLDOWN_MS,
	MAX_COOLDOWN_MS,
	MAX_HEALTH_RECORDS,
	MAX_PERSISTED_BLOCK_MS,
	MAX_ROUTE_COOLDOWN_MS,
	TRANSIENT_COOLDOWN_MS,
	isAuthFailureCode,
	isModelLimitCode,
	isNonBlockingFailureCode,
	isTransientFailureCode,
} from "../constants.js";
import { routeKey, usageIdFor } from "../routes.js";
import {
	codeForStorage,
	freshSnapshot,
	messageForStorage,
	restoreHealthRecord,
	restoreRouteHealthRecord,
	snapshotAt,
	snapshotProvider,
	subscriptionState,
} from "../health.js";
import {
	redactSecrets,
	truncate,
} from "../stream.js";
import { failureCode } from "../model-info.js";

/**
 * Wire the durable health, cooldown bookkeeping and probe leases.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createHealthWrites(rt) {
	// Health survives a restart through the optional profile store. Every
	// mutation is written immediately (writes are rare: a failure, a probe
	// claim, a recovery or a reset), so a crash between requests loses nothing.
	rt.persistence = { restored: 0, restoredAt: null };
	rt.healthSavedAt = null;
	rt.persistHealth = () => {
		if (rt.healthStore === null) return false;
		try {
			const records = [...rt.health.entries()].map(([provider, record]) => ({ provider, ...record }));
			// Route-level limits share the file but carry a scope marker, so an
			// old reader treats them as unknown provider ids (harmless) and the
			// current one restores them into routeHealth.
			for (const record of rt.routeHealth.values()) records.push({ ...record, scope: "route" });
			// Per-session synced selections ride along: without them a session
			// left on an automatic fallback would come back after a restart
			// looking like a manual pick and never recover to its primary.
			const sessions = [];
			for (const [sessionId, state] of rt.states) {
				if (typeof sessionId !== "string" || sessionId.length === 0) continue;
				if (state.autoRoute === null || state.primary === null) continue;
				sessions.push({
					sessionId,
					primary: { provider: state.primary.provider, model: state.primary.model },
					active: state.active ? { provider: state.active.provider, model: state.active.model } : null,
					autoRoute: { provider: state.autoRoute.provider, model: state.autoRoute.model },
					reason: state.reason
				});
				if (sessions.length >= rt.MAX_STATES) break;
			}
			const saved = rt.healthStore.save(records, sessions);
			if (saved !== false) rt.healthSavedAt = rt.now();
			return saved !== false;
		} catch (error) {
			// A broken disk must never break request routing; the next failure
			// simply retries the write.
			rt.log(`cannot persist health: ${messageForStorage(error)}`);
			return false;
		}
	};

	rt.restoreHealth = () => {
		if (rt.healthStore === null) return;
		let raw;
		try {
			raw = rt.healthStore.load();
		} catch (error) {
			rt.log(`cannot restore health: ${messageForStorage(error)}`);
			return;
		}
		rt.persistence.restoredAt = rt.now();
		if (!Array.isArray(raw) || raw.length === 0) return;
		const config = rt.configNow();
		const time = rt.now();
		const restored = [];
		const restoredRoutes = [];
		for (const entry of raw) {
			if (entry?.scope === "route") {
				const value = restoreRouteHealthRecord(entry, time, config);
				if (value !== null) restoredRoutes.push(value);
				continue;
			}
			const value = restoreHealthRecord(entry, time, config);
			if (value !== null) restored.push(value);
		}
		// Keep the newest records when a corrupt or stale file exceeds the cap.
		restored.sort((left, right) => right.record.lastFailureAt - left.record.lastFailureAt);
		// Newest first: a duplicate provider entry must not let an older record
		// overwrite the newer one the sort put first.
		for (const { provider, record } of restored.slice(0, MAX_HEALTH_RECORDS)) {
			if (!rt.health.has(provider)) rt.health.set(provider, record);
		}
		restoredRoutes.sort((left, right) => right.record.lastFailureAt - left.record.lastFailureAt);
		for (const { route, record } of restoredRoutes.slice(0, MAX_HEALTH_RECORDS)) {
			if (!rt.routeHealth.has(route)) rt.routeHealth.set(route, record);
		}
		rt.persistence.restored = rt.health.size + rt.routeHealth.size;
	};

	rt.recordDecision = (from, to, reason, balance) => {
		rt.lastDecision = {
			at: rt.now(),
			from: from ? { provider: from.provider, model: from.model } : null,
			to: to ? { provider: to.provider, model: to.model } : null,
			reason,
			balance: balance === true
		};
	};

	rt.rememberCurrent = (route, request, config) => {
		if (route === null || typeof route !== "object") return;
		const purpose = typeof request?.purpose === "string" ? request.purpose.trim() : "";
		if (purpose !== "") return;
		rt.currentRoute = {
			provider: route.provider,
			model: route.model,
			usage: usageIdFor(route, config),
			at: rt.now()
		};
	};

	/**
	 * Claim the half-open probe for a route whose block has expired. Returns
	 * true when this call claimed it (the caller owns the lease and must
	 * release it if the request is aborted before it learns anything).
	 */
	rt.claimProbe = (route, config) => {
		const record = rt.health.get(usageIdFor(route, config));
		if (record === undefined) return false;
		const time = rt.now();
		if (record.blockedUntil > time || record.probeUntil > time) return false;
		record.probeUntil = time + config.probeTtlMs;
		// Persist the claim so a restart during the half-open window does not
		// send a second request at the same blocked provider.
		rt.persistHealth();
		return true;
	};

	/**
	 * Give up a probe lease claimed by the current request when the request was
	 * aborted by the caller: the provider was not tested, so another request may
	 * probe again right away instead of waiting for the lease to expire.
	 */
	rt.releaseProbe = (route, config, token) => {
		const usageId = usageIdFor(route, config);
		const record = rt.health.get(usageId);
		const time = rt.now();
		if (record === undefined || !(record.probeUntil > time) || record.blockedUntil > time) return;
		// The lease may have expired and been re-claimed by another request:
		// only the owner may hand it back.
		if (typeof token === "number" && token > 0 && record.probeUntil !== token) return;
		record.probeUntil = 0;
		rt.persistHealth();
	};

	rt.noteFailure = (route, failure, config, alternatives = false) => {
		const usageId = usageIdFor(route, config);
		if (usageId.length === 0) return;
		const code = failureCode(failure);
		const time = rt.now();
		// A real request is the strongest availability evidence: keep the probe
		// cache in step so a route that just failed is not probed again.
		if (rt.probeCache !== undefined) rt.probeCache.set(routeKey(route), { at: time, ok: false });
		// A switchable failure that says nothing about provider health (an
		// empty answer, a request that overflowed this model, an unusable
		// route) still moved this request to another route, but must not
		// block the provider for later requests.
		if (isNonBlockingFailureCode(code)) return;
		// A model's own usage limit (a free tier is the common case) does not
		// mean the subscription is exhausted while another model of it can
		// still take over. Block the route instead of the provider; it
		// recovers by itself when the limit resets.
		if (alternatives && isModelLimitCode(code)) {
			const key = routeKey(route);
			const previous = rt.routeHealth.get(key);
			const stillCooling = previous !== undefined
				&& typeof previous.blockedUntil === "number"
				&& time < previous.blockedUntil;
			const withinStrikeWindow = previous !== undefined
				&& typeof previous.lastFailureAt === "number"
				&& time - previous.lastFailureAt < config.strikeResetMs;
			const strikes = stillCooling
				? Math.max(1, previous.strikes ?? 1)
				: withinStrikeWindow ? Math.min(10, (previous.strikes ?? 0) + 1) : 1;
			const exponent = Math.min(3, Math.max(0, strikes - 1));
			const baseCooldown = isTransientFailureCode(code)
				? Math.min(config.cooldownMs, TRANSIENT_COOLDOWN_MS)
				: config.cooldownMs;
			let until = stillCooling
				? previous.blockedUntil
				: time + Math.min(MAX_ROUTE_COOLDOWN_MS, baseCooldown * (2 ** exponent));
			const retryAfter = typeof failure?.providerRetryAfterMs === "number" && Number.isFinite(failure.providerRetryAfterMs)
				? Math.max(0, failure.providerRetryAfterMs)
				: 0;
			if (!stillCooling && retryAfter > 0) until = Math.max(until, time + retryAfter);
			until = Math.min(until, time + MAX_COOLDOWN_MS);
			rt.routeHealth.set(key, {
				provider: route.provider,
				model: route.model,
				blockedUntil: until,
				code: codeForStorage(failure?.code),
				strikes,
				lastFailureAt: time,
				message: truncate(redactSecrets(typeof failure?.message === "string" ? failure.message : ""))
			});
			rt.persistHealth();
			return;
		}
		const previous = rt.health.get(usageId);
		// Failures that arrive while the route is still cooling down come from
		// requests that were already in flight (or from a forced replay): they
		// describe the same outage and must not double the backoff. A failure
		// after the cooldown expired is a real probe and does add a strike.
		const stillCooling = previous !== undefined
			&& typeof previous.blockedUntil === "number"
			&& time < previous.blockedUntil;
		const withinStrikeWindow = previous !== undefined
			&& typeof previous.lastFailureAt === "number"
			&& time - previous.lastFailureAt < config.strikeResetMs;
		const strikes = stillCooling
			? Math.max(1, previous.strikes ?? 1)
			: withinStrikeWindow ? Math.min(10, (previous.strikes ?? 0) + 1) : 1;
		const exponent = Math.min(3, Math.max(0, strikes - 1));
		// Rate limits, 5xx, timeouts and transport errors say "try again soon",
		// not "this subscription is exhausted": a short cooldown avoids
		// hammering the provider without hiding it for half an hour.
		const baseCooldown = isTransientFailureCode(code)
			? Math.min(config.cooldownMs, TRANSIENT_COOLDOWN_MS)
			: config.cooldownMs;
		let until = stillCooling
			? previous.blockedUntil
			: time + Math.min(MAX_COOLDOWN_MS, baseCooldown * (2 ** exponent));
		// Statements the upstream made explicitly (retry-after, credential
		// cooldown). A subscription reset time may shorten the backoff estimate
		// but never these.
		let floor = time;
		const retryAfter = typeof failure?.providerRetryAfterMs === "number" && Number.isFinite(failure.providerRetryAfterMs)
			? Math.max(0, failure.providerRetryAfterMs)
			: 0;
		const authFailure = isAuthFailureCode(code);
		const authUntil = time + Math.min(config.authCooldownMs, MAX_AUTH_COOLDOWN_MS);
		if (!stillCooling) {
			if (retryAfter > 0) {
				until = Math.max(until, time + retryAfter);
				floor = Math.max(floor, time + retryAfter);
			}
			if (authFailure) {
				until = Math.max(until, authUntil);
				floor = Math.max(floor, authUntil);
			}
		} else if (authFailure && !isAuthFailureCode(previous.code)) {
			// A credential failure discovered during a quota cooldown is a new
			// cause, not the same in-flight outage: escalate to the auth cooldown.
			until = Math.max(until, authUntil);
			floor = Math.max(floor, authUntil);
		}
		const fresh = freshSnapshot(rt.getUsageSnapshot(), config, time);
		if (fresh !== null) {
			const snapshot = subscriptionState(snapshotProvider(fresh.snapshot, usageId), config, time, usageId);
			if (snapshot !== null) {
				// The usage provider's reset time is authoritative for when the
				// subscription becomes usable again: it replaces the backoff
				// estimate in either direction (a known reset in ten minutes
				// must not keep a six-hour block), bounded below by the explicit
				// upstream statements above. Without a reset time it only extends.
				until = snapshot.reset === null
					? Math.max(until, snapshot.until)
					: Math.max(Math.min(snapshot.reset, time + MAX_PERSISTED_BLOCK_MS), floor);
			}
		}
		// A block must never outlive the persisted cap, whatever combined to
		// produce it (retry-after headers and far-future resets included).
		until = Math.min(Math.max(until, floor), time + MAX_PERSISTED_BLOCK_MS);
		rt.health.set(usageId, {
			blockedUntil: until,
			probeUntil: 0,
			code: codeForStorage(failure?.code),
			source: "error",
			strikes,
			lastFailureAt: time,
			message: truncate(redactSecrets(typeof failure?.message === "string" ? failure.message : ""))
		});
		rt.persistHealth();
	};

	rt.noteSuccess = (route, config) => {
		if (!route) return;
		if (rt.probeCache !== undefined) rt.probeCache.set(routeKey(route), { at: rt.now(), ok: true });
		// A working route clears its own free-tier block; other routes of the
		// subscription keep theirs (a paid success says nothing about the free
		// model's remaining quota).
		const routeCleared = rt.routeHealth !== undefined && rt.routeHealth.delete(routeKey(route));
		const usageId = usageIdFor(route, config);
		// Only write when a record was actually cleared: a healthy request must
		// not touch the profile file on every turn.
		const providerCleared = usageId.length > 0 && rt.health.delete(usageId);
		if (routeCleared || providerCleared) rt.persistHealth();
	};

	rt.refreshAccountBalance = (config) => {
		if (!config.enabled || !config.proactive || rt.accountGate === null || typeof rt.accountGate.refresh !== "function" || rt.disposed) return;
		try {
			Promise.resolve(rt.accountGate.refresh()).catch(() => {
				// The gate keeps its previous result and retries later: a wallet
				// read must never fail a request or the status endpoint.
			});
		} catch {
			// ditto: a synchronous gate failure is not a routing failure
		}
	};

	rt.maybeRefreshUsage = (config) => {
		if (!config.proactive || rt.refreshUsage === null || rt.disposed) return;
		const time = rt.now();
		const snapshot = rt.getUsageSnapshot();
		const at = snapshotAt(snapshot);
		if (at !== null && time - at <= config.usageMaxAgeMs) return;
		if (time - rt.lastUsageRefreshAt < config.usageRefreshMinMs) return;
		rt.lastUsageRefreshAt = time;
		try {
			Promise.resolve(rt.refreshUsage())
				.then(() => {
					// A successful refresh clears the stale error badge.
					if (!rt.disposed) rt.lastError = null;
				})
				.catch((error) => {
					if (!rt.disposed) rt.lastError = { at: rt.now(), message: messageForStorage(error) };
				});
		} catch (error) {
			if (!rt.disposed) rt.lastError = { at: time, message: messageForStorage(error) };
		}
	};
	return rt;
}
