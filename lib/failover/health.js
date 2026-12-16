/**
 * Health records, cooldowns and subscription/quota blocks.
 *
 * Health is a small map of usage-provider id -> cooldown record (blockedUntil,
 * probeUntil, strikes, last failure). This module owns the record shape and
 * the decision "may this route be attempted right now", including the
 * proactive quota/balance checks against the last usage snapshot.
 *
 * The engine in ./install.js owns the map itself, its persistence and its
 * clock; everything here takes the clock and the snapshot as arguments.
 */

import { MAX_PERSISTED_BLOCK_MS } from "./constants.js";
import { routeKey, usageIdFor } from "./routes.js";
import { redactSecrets, truncate } from "./stream.js";

export function snapshotData(snapshot) {
	if (snapshot === null || typeof snapshot !== "object") return null;
	return snapshot.data ?? snapshot;
}

export function snapshotAt(snapshot) {
	return typeof snapshot?.at === "number" && Number.isFinite(snapshot.at) ? snapshot.at : null;
}

export function snapshotProvider(snapshot, usageId) {
	const data = snapshotData(snapshot);
	if (data === null || !Array.isArray(data.providers)) return null;
	return data.providers.find((provider) => provider?.id === usageId) ?? null;
}

/** A fresh usage snapshot, or null when absent/stale. */
export function freshSnapshot(snapshot, config, now) {
	const data = snapshotData(snapshot);
	if (data === null) return null;
	const at = snapshotAt(snapshot);
	if (at === null) return { snapshot, data };
	if (now - at > config.usageMaxAgeMs) return null;
	return { snapshot, data };
}

/**
 * Whether the snapshot reports the route's spendable balance as spent: a
 * finite amount of zero or less. Only balances the engine may actually spend
 * count — GLM is plan-based and reports no cash balance, and OpenCode GO's
 * console balance gates requests only when the user opted into extra usage.
 */
function balanceExhausted(provider, config, usageId) {
	if (usageId === "glm") return false;
	if (usageId === "opencode-go" && !config.opencodeExtraUsage) return false;
	const amount = provider?.balance?.amount;
	return typeof amount === "number" && Number.isFinite(amount) && amount <= 0;
}

/**
 * The latest future reset among exhausted subscription windows. MCP tool
 * windows are excluded: they do not gate model requests.
 *
 * One exhausted shape carries no window at all: a pay-as-you-go provider
 * whose spendable balance is spent. The window loop cannot see it, so it is
 * checked separately — with no window to serve the request, a spent balance
 * means every attempt would fail with an insufficient-balance error.
 */
export function subscriptionState(provider, config, now, usageId = "") {
	if (provider === null || typeof provider !== "object") return null;
	if (provider.status !== "ok" && provider.status !== "exceeded") return null;
	const windows = Array.isArray(provider.windows) ? provider.windows : [];
	let exceeded = false;
	let reset = null;
	let windowed = false;
	for (const window of windows) {
		if (window === null || typeof window !== "object") continue;
		if (typeof window.key === "string" && window.key.startsWith("mcp")) continue;
		windowed = true;
		const over = window.status === "exceeded"
			|| (typeof window.percent === "number" && window.percent >= config.switchAtPercent);
		if (!over) continue;
		const at = typeof window.resetsAt === "string" ? Date.parse(window.resetsAt) : Number.NaN;
		// A reset in the past means this reading is already history: the
		// window should have refilled, and blocking on it would strand a
		// recovered subscription until the snapshot refreshes.
		if (Number.isFinite(at) && at <= now) continue;
		exceeded = true;
		if (Number.isFinite(at) && at > now && (reset === null || at > reset)) reset = at;
	}
	if (!exceeded) {
		// A provider-level "exceeded" without window detail still blocks:
		// treating it as healthy would send a request straight into a 429.
		if (provider.status === "exceeded") return { until: now + config.cooldownMs, reset: null };
		// A spent balance with no subscription window blocks for one cooldown;
		// a refreshed snapshot (or a later probe) discovers a top-up.
		if (!windowed && balanceExhausted(provider, config, usageId)) {
			return { until: now + config.cooldownMs, reset: null, balance: true };
		}
		return null;
	}
	return { until: reset ?? now + config.cooldownMs, reset };
}

export function healthBlock(record, now) {
	if (record === null || typeof record !== "object") return null;
	if (now < record.blockedUntil) {
		return { kind: "health", until: record.blockedUntil, code: record.code ?? null };
	}
	if (now < record.probeUntil) {
		return { kind: "probe", until: record.probeUntil, code: record.code ?? null };
	}
	return null;
}

/**
 * The latest future reset among exhausted windows in a stale snapshot, or
 * null. Stale data is normally ignored, but an exhausted window with a known
 * future reset is safe to exclude: the reset time is a vendor fact, and
 * keeping the subscription would only dispatch into the exhausted window.
 * Without such a reset the old reading may already be history, so it is not
 * trusted.
 */
function staleExhaustedUntil(provider, config, now) {
	const windows = Array.isArray(provider.windows) ? provider.windows : [];
	let until = null;
	for (const window of windows) {
		if (window === null || typeof window !== "object") continue;
		if (typeof window.key === "string" && window.key.startsWith("mcp")) continue;
		const over = window.status === "exceeded"
			|| (typeof window.percent === "number" && window.percent >= config.switchAtPercent);
		if (!over) continue;
		const at = typeof window.resetsAt === "string" ? Date.parse(window.resetsAt) : Number.NaN;
		if (!Number.isFinite(at) || at <= now) continue;
		if (until === null || at > until) until = at;
	}
	return until;
}

export function subscriptionBlock(route, snapshot, config, now) {
	if (!config.proactive) return null;
	const usageId = usageIdFor(route, config);
	const fresh = freshSnapshot(snapshot, config, now);
	if (fresh === null) {
		const provider = snapshotProvider(snapshot, usageId);
		if (provider === null || (provider.status !== "ok" && provider.status !== "exceeded")) return null;
		const until = staleExhaustedUntil(provider, config, now);
		return until === null ? null : { kind: "subscription", until };
	}
	const provider = snapshotProvider(fresh.snapshot, usageId);
	const state = subscriptionState(provider, config, now, usageId);
	return state === null ? null : { kind: state.balance === true ? "balance" : "subscription", until: state.until };
}

export function balanceUsable(route, snapshot, config, now) {
	if (config.balancePolicy !== "when-all-blocked") return false;
	const fresh = freshSnapshot(snapshot, config, now);
	if (fresh === null) return false;
	const usageId = usageIdFor(route, config);
	if (usageId === "glm") return false;
	if (usageId === "opencode-go" && !config.opencodeExtraUsage) return false;
	const provider = snapshotProvider(fresh.snapshot, usageId);
	if (provider === null || provider.status !== "ok") return false;
	const amount = provider.balance?.amount;
	return typeof amount === "number" && Number.isFinite(amount) && amount > 0;
}

/**
 * Whether a fresh usage snapshot already rules this route out, mirroring the
 * subscription check in selectCandidate. Used to keep a spent subscription
 * out of the frozen candidate chain (and out of the published one) instead of
 * letting it consume one of the four slots. The active balance exception does
 * not apply here: a top-up route is admitted by the balance policy below.
 */
export function quotaBlocked(route, snapshot, config, now) {
	if (subscriptionBlock(route, snapshot, config, now) === null) return false;
	// A pay-as-you-go top-up keeps an exhausted plan usable; see balanceUsable.
	return !(config.balancePolicy === "when-all-blocked" && balanceUsable(route, snapshot, config, now));
}

/**
 * Whether a pay-as-you-go wallet gate rules this route out. The gate is only
 * consulted while proactive checking is on, and a broken gate is treated as
 * unknown instead of excluding a provider on an implementation error.
 */
export function accountBlocked(route, config, gate) {
	if (gate === null || !config.proactive) return false;
	try {
		// The endpoint-derived usage id is the identity: a user-chosen route id
		// may be anything, and the raw id must not decide which account it is.
		const usageId = usageIdFor(route, config);
		return gate.blocked(usageId) === true;
	} catch {
		return false;
	}
}

/**
 * Error code as stored: upper-cased and bounded to 80 characters. Matching
 * uses upper-cased codes everywhere, and consumers compare stored records
 * directly (auth escalation, balance bypass), so the file must not carry the
 * adapter's original casing.
 */
export function codeForStorage(code) {
	const value = typeof code === "string" && code.trim().length > 0 ? code.trim().toUpperCase() : "UNKNOWN";
	return value.length <= 80 ? value : `${value.slice(0, 80)}`;
}

/** Redacted, bounded message for health records, lastError and the log. */
export function messageForStorage(error) {
	return truncate(redactSecrets(error instanceof Error ? error.message : String(error)));
}

/**
 * Validate one persisted health record. Records are written by this module,
 * but the file is user-visible state: a corrupt or hand-edited entry must be
 * ignored instead of breaking request routing or pinning a provider forever.
 * A record that neither blocks now nor contributes to the strike window is
 * dropped as history.
 */
export function restoreHealthRecord(entry, time, config) {
	if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null;
	const provider = typeof entry.provider === "string" ? entry.provider.trim() : "";
	if (provider.length === 0) return null;
	const blockedUntil = typeof entry.blockedUntil === "number" && Number.isFinite(entry.blockedUntil) ? entry.blockedUntil : 0;
	const probeUntil = typeof entry.probeUntil === "number" && Number.isFinite(entry.probeUntil) ? Math.max(0, entry.probeUntil) : 0;
	const lastFailureAt = typeof entry.lastFailureAt === "number" && Number.isFinite(entry.lastFailureAt) ? entry.lastFailureAt : 0;
	if (lastFailureAt <= 0) return null;
	if (blockedUntil <= 0 && probeUntil <= 0) return null;
	// A timestamp months in the future can only come from a broken clock or a
	// hand-edited file; accepting it would pin the provider indefinitely.
	const horizon = time + 30 * 24 * 60 * 60_000;
	if (lastFailureAt > horizon || blockedUntil > horizon || probeUntil > horizon) return null;
	const active = blockedUntil > time || probeUntil > time;
	const withinStrikeWindow = time - lastFailureAt < config.strikeResetMs;
	if (!active && !withinStrikeWindow) return null;
	const strikes = Number.isInteger(entry.strikes) && entry.strikes >= 1 && entry.strikes <= 10 ? entry.strikes : 1;
	const code = typeof entry.code === "string" && entry.code.trim().length > 0
		? entry.code.trim().slice(0, 80).toUpperCase()
		: "UNKNOWN";
	return {
		provider,
		record: {
			// Never trust a long block from the file: anything beyond the
			// persisted cap is clamped (see MAX_PERSISTED_BLOCK_MS).
			blockedUntil: Math.min(Math.max(0, blockedUntil), time + MAX_PERSISTED_BLOCK_MS),
			// A probe lease is short-lived by definition: a corrupt or
			// clock-skewed entry must not pin the provider as half-open for
			// days. The provider block above keeps its own long cap.
			probeUntil: Math.min(probeUntil, time + config.probeTtlMs),
			code,
			source: "error",
			strikes,
			// Clamp a slightly future timestamp (clock skew) to now so the
			// strike window cannot start in the future.
			lastFailureAt: Math.min(lastFailureAt, time),
			message: truncate(redactSecrets(typeof entry.message === "string" ? entry.message : ""))
		}
	};
}

/**
 * Validate one persisted route-level record (a model's own usage limit). The
 * route key is rebuilt from provider/model; records are only kept while they
 * block or still contribute to the strike window, exactly like provider health.
 */
export function restoreRouteHealthRecord(entry, time, config) {
	if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null;
	if (entry.scope !== "route") return null;
	const provider = typeof entry.provider === "string" ? entry.provider.trim() : "";
	const model = typeof entry.model === "string" ? entry.model.trim() : "";
	if (provider.length === 0 || model.length === 0) return null;
	const blockedUntil = typeof entry.blockedUntil === "number" && Number.isFinite(entry.blockedUntil) ? entry.blockedUntil : 0;
	const lastFailureAt = typeof entry.lastFailureAt === "number" && Number.isFinite(entry.lastFailureAt) ? entry.lastFailureAt : 0;
	if (blockedUntil <= 0 || lastFailureAt <= 0) return null;
	const horizon = time + 30 * 24 * 60 * 60_000;
	if (lastFailureAt > horizon || blockedUntil > horizon) return null;
	const active = blockedUntil > time;
	const withinStrikeWindow = time - lastFailureAt < config.strikeResetMs;
	if (!active && !withinStrikeWindow) return null;
	const strikes = Number.isInteger(entry.strikes) && entry.strikes >= 1 && entry.strikes <= 10 ? entry.strikes : 1;
	const code = typeof entry.code === "string" && entry.code.trim().length > 0
		? entry.code.trim().slice(0, 80).toUpperCase()
		: "UNKNOWN";
	return {
		route: routeKey({ provider, model }),
		record: {
			provider,
			model,
			blockedUntil: Math.min(Math.max(0, blockedUntil), time + MAX_PERSISTED_BLOCK_MS),
			code,
			strikes,
			// Clamp a slightly future timestamp (clock skew) to now.
			lastFailureAt: Math.min(lastFailureAt, time),
			message: truncate(redactSecrets(typeof entry.message === "string" ? entry.message : ""))
		}
	};
}
