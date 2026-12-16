/**
 * Route identity, config normalization and automatic chain selection.
 *
 * A "route" is one provider/model pair. A "usage provider" is the
 * subscription that route bills to: several model-route providers (zai,
 * zai-coding-cn, bigmodel) share one GLM subscription, which is why quota and
 * credentials are tracked per usage id instead of per route.
 *
 * Everything here is pure: it normalizes the plugin's flat config and ranks
 * candidate fallbacks. The engine in ./install.js owns all mutable state.
 */

import {
	DEFAULT_USAGE_ALIASES,
	FAILOVER_DEFAULTS,
	MAX_AUTH_COOLDOWN_MS,
	MAX_SAME_ROUTE_RETRIES,
} from "./constants.js";
import { booleanOr, finiteNumber } from "./util.js";

export function normalizeRoute(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
	const provider = typeof value.provider === "string" ? value.provider.trim() : "";
	const model = typeof value.model === "string" ? value.model.trim() : "";
	if (provider.length === 0 || model.length === 0) return null;
	const usage = typeof value.usage === "string" && value.usage.trim().length > 0 ? value.usage.trim() : undefined;
	return usage === undefined ? { provider, model } : { provider, model, usage };
}

export function normalizeChain(value, fallback = []) {
	if (!Array.isArray(value)) return fallback.map((route) => ({ ...route }));
	const seen = new Set();
	const chain = [];
	for (const raw of value) {
		const route = normalizeRoute(raw);
		if (route === null) continue;
		const key = routeKey(route);
		if (seen.has(key)) continue;
		seen.add(key);
		chain.push(route);
	}
	return chain;
}

export function normalizeCodes(value) {
	if (!Array.isArray(value)) return [...FAILOVER_DEFAULTS.onCodes];
	const seen = new Set();
	for (const raw of value) {
		if (typeof raw !== "string") continue;
		const code = raw.trim().toUpperCase();
		if (code.length > 0) seen.add(code);
	}
	return [...seen];
}

export function normalizeAliases(value) {
	const aliases = { ...DEFAULT_USAGE_ALIASES };
	if (value === null || typeof value !== "object" || Array.isArray(value)) return aliases;
	for (const [rawKey, rawValue] of Object.entries(value)) {
		// Usage identities are compared lower-case (provider ids, snapshot ids,
		// allowlist entries): keep the alias table in the same namespace.
		const key = typeof rawKey === "string" ? rawKey.trim().toLowerCase() : "";
		const mapped = typeof rawValue === "string" ? rawValue.trim().toLowerCase() : "";
		if (key.length > 0 && mapped.length > 0) aliases[key] = mapped;
	}
	return aliases;
}

/**
 * Normalize the failover provider allowlist: provider ids, trimmed and
 * lower-cased, de-duplicated in order. Non-strings and empty ids are dropped.
 *
 * An entry may name either namespace: a usage provider id (glm, opencode-go,
 * command-code, kimi, minimax) or a model-route provider id (zai-coding-cn,
 * zai, bigmodel, kimi-coding, minimax, minimax-cn). When the host supplies
 * the set of provider ids it knows, entries that are
 * unknown in both are dropped as well (a typo must not silently disable every
 * provider), and an entry counts as known when the usage aliases map it onto a
 * known id.
 *
 * @param {any} value
 * @param {Iterable<string>} [knownProviders]
 * @param {Record<string, string>} [aliases]
 * @returns {string[]}
 */
export function normalizeAllowedProviders(value, knownProviders, aliases) {
	if (!Array.isArray(value)) return [];
	const aliasTable = aliases ?? DEFAULT_USAGE_ALIASES;
	const known = knownProviders === undefined || knownProviders === null ? null : new Set(
		[...knownProviders].filter((id) => typeof id === "string").map((id) => id.trim().toLowerCase())
	);
	const result = [];
	for (const entry of value) {
		if (typeof entry !== "string") continue;
		const id = entry.trim().toLowerCase();
		if (id.length === 0 || result.includes(id)) continue;
		// "zai-coding-cn" is not a usage provider id, but it bills to the glm
		// subscription: keeping it is what makes the allowlist restrict rather
		// than silently empty out (an empty list allows every provider).
		if (known !== null && !known.has(id) && !known.has(usageProviderFor(id, aliasTable).toLowerCase())) continue;
		result.push(id);
	}
	return result;
}

/**
 * Turn the plugin's flat config into the small, typed shape used here.
 * Missing or malformed fields always fall back to the documented defaults.
 *
 * @param {any} own
 * @param {Iterable<string>} [knownProviders] - usage provider ids the host
 *   registers; allowlist entries unknown to both that set and the usage alias
 *   table are dropped.
 */
export function normalizeFailoverConfig(own = {}, knownProviders) {
	const source = own !== null && typeof own === "object" ? own : {};
	const balancePolicy = source.failoverBalancePolicy === "when-all-blocked"
		? "when-all-blocked"
		: "never";
	const usageAliases = normalizeAliases(source.failoverUsageAliases);
	return {
		enabled: booleanOr(source.failoverEnabled, FAILOVER_DEFAULTS.enabled),
		chain: normalizeChain(source.failoverChain, []),
		switchAtPercent: finiteNumber(source.failoverSwitchAtPercent, FAILOVER_DEFAULTS.switchAtPercent, 1, 100),
		cooldownMs: finiteNumber(source.failoverCooldownMs, FAILOVER_DEFAULTS.cooldownMs, 0, 24 * 60 * 60_000),
		authCooldownMs: finiteNumber(source.failoverAuthCooldownMs, FAILOVER_DEFAULTS.authCooldownMs, 0, MAX_AUTH_COOLDOWN_MS),
		maxAttempts: Math.floor(finiteNumber(source.failoverMaxAttempts, FAILOVER_DEFAULTS.maxAttempts, 0, 5)),
		// Same-route retries are capped: each one is a full request replay, so
		// a misconfiguration must not turn one failure into a retry storm.
		retrySameRoute: Math.floor(finiteNumber(source.failoverRetrySameRoute, FAILOVER_DEFAULTS.retrySameRoute, 0, MAX_SAME_ROUTE_RETRIES)),
		retryDelayMs: finiteNumber(source.failoverRetryDelayMs, FAILOVER_DEFAULTS.retryDelayMs, 0, 60_000),
		retryMaxDelayMs: finiteNumber(source.failoverRetryMaxDelayMs, FAILOVER_DEFAULTS.retryMaxDelayMs, 0, 5 * 60_000),
		onCodes: normalizeCodes(source.failoverOnCodes),
		usageAliases,
		proactive: booleanOr(source.failoverProactive, FAILOVER_DEFAULTS.proactive),
		usageMaxAgeMs: finiteNumber(source.failoverUsageMaxAgeMs, FAILOVER_DEFAULTS.usageMaxAgeMs, 0, 24 * 60 * 60_000),
		usageRefreshMinMs: finiteNumber(source.failoverRefreshMinIntervalMs, FAILOVER_DEFAULTS.usageRefreshMinMs, 0, 60 * 60_000),
		strikeResetMs: finiteNumber(source.failoverStrikeResetMs, FAILOVER_DEFAULTS.strikeResetMs, 0, 7 * 24 * 60 * 60_000),
		balancePolicy,
		opencodeExtraUsage: booleanOr(source.failoverOpencodeExtraUsage, FAILOVER_DEFAULTS.opencodeExtraUsage),
		probeTtlMs: finiteNumber(source.failoverProbeTtlMs, FAILOVER_DEFAULTS.probeTtlMs, 0, 30 * 60_000),
		allowedProviders: normalizeAllowedProviders(source.failoverAllowedProviders, knownProviders, usageAliases),
		// Automatic route changes are written back to the session's model
		// selection (the composer's model picker follows the switch). Users who
		// prefer the old "failover stays invisible" behavior can turn it off.
		syncSelection: booleanOr(source.failoverSyncSelection, true)
	};
}

/**
 * Whether a route's provider may be selected by failover. An empty allowlist
 * allows every provider (backward compatible); otherwise the id must be
 * listed, whatever discovered it (catalog, default chain or explicit chain).
 *
 * Both namespaces are accepted, because the allowlist is documented in usage
 * terms while routes carry model-route providers: "glm" also admits
 * zai / zai-coding-cn / bigmodel (they bill the same subscription), and the
 * model-route id itself can be named when only one gateway should take over.
 */
export function providerAllowed(route, config = {}) {
	const allowed = Array.isArray(config.allowedProviders) ? config.allowedProviders : [];
	if (allowed.length === 0) return true;
	const provider = typeof route?.provider === "string" ? route.provider.trim().toLowerCase() : "";
	if (provider.length === 0) return false;
	if (allowed.includes(provider)) return true;
	// Compare subscription identities as well: quota and credentials are per
	// subscription, so naming any gateway of a subscription (or the subscription
	// itself) admits the other gateways of that same subscription.
	const aliases = config.usageAliases ?? DEFAULT_USAGE_ALIASES;
	const usageId = usageIdFor(route, { usageAliases: aliases }).toLowerCase();
	if (usageId.length === 0) return false;
	return allowed.some((entry) => usageProviderFor(entry, aliases).toLowerCase() === usageId);
}

/** Stable key for one provider/model route. */
export function routeKey(route) {
	return `${route?.provider ?? ""}::${route?.model ?? ""}`;
}

/** Whether two route objects name the same provider and model. */
export function sameRoute(left, right) {
	return Boolean(left && right) && left.provider === right.provider && left.model === right.model;
}

/** Map a model-route provider to the provider id used by the usage snapshot. */
export function usageProviderFor(provider, aliases = DEFAULT_USAGE_ALIASES) {
	if (typeof provider !== "string" || provider.length === 0) return "";
	const raw = provider.trim();
	if (raw.length === 0) return "";
	const mapped = aliases?.[raw] ?? aliases?.[raw.toLowerCase()];
	return typeof mapped === "string" && mapped.length > 0 ? mapped : raw;
}

/** Fast/cheap tier words used to match a fallback to the primary model's tier. */
const FAST_TIERS = new Set(["flash", "mini", "lite", "light", "turbo", "fast", "air", "nano"]);

/** Stable order for providers that expose no obvious preference signal. */
const PROVIDER_PRIORITY = Object.freeze([
	"opencode-go",
	"command-code",
	"commandcode",
	"glm",
	"zai-coding-cn",
	"zai",
	"bigmodel",
	"kimi-coding",
	"minimax",
	"minimax-cn"
]);

/**
 * Split a model id into a comparable shape. Provider prefixes such as
 * `deepseek/deepseek-v4.1-flash` are removed so the same model on another
 * gateway scores as an exact match.
 */
export function describeModel(model) {
	const full = typeof model === "string" ? model.trim().toLowerCase() : "";
	const base = full.includes("/") ? full.slice(full.lastIndexOf("/") + 1) : full;
	const parts = base.split(/[-_.]+/).filter((part) => part.length > 0);
	const tier = parts.find((part) => FAST_TIERS.has(part)) ?? null;
	const family = parts.find((part) => !FAST_TIERS.has(part) && !/^v?\d/.test(part)) ?? base;
	// `:free` is a billing tag on the same model, not a different model: the
	// identity comparison ignores it so a free variant still counts as exact.
	const identity = base.endsWith(":free") ? base.slice(0, -":free".length) : base;
	return { base, identity, tier, family };
}

function providerRank(provider, aliases) {
	// A well-known route id keeps its explicit position; a user-chosen id that
	// the endpoint map resolves to a subscription inherits that position.
	const direct = PROVIDER_PRIORITY.indexOf(provider);
	if (direct >= 0) return direct;
	const mapped = PROVIDER_PRIORITY.indexOf(usageProviderFor(provider, aliases));
	return mapped < 0 ? PROVIDER_PRIORITY.length : mapped;
}

function modelAffinity(primary, candidate) {
	if (candidate.identity.length > 0 && candidate.identity === primary.identity) return 0;
	const sameTier = candidate.tier !== null && candidate.tier === primary.tier;
	const sameFamily = candidate.family.length > 0 && candidate.family === primary.family;
	if (sameTier && sameFamily) return 10;
	if (sameTier) return 20;
	// A non-fast model is a reasonable fallback for a fast primary (more
	// capability, usually more expensive), but it must rank behind an exact
	// tier match.
	if (candidate.tier === null && primary.tier !== null) return 25;
	if (sameFamily) return 30;
	return 40;
}

/**
 * Whether a model id marks a free route. Catalogs tag free models with a
 * `:free` suffix (`stealth/crux-alpha:free`) or a `free` word
 * (`free-model`); a name that merely contains the letters (`freedom`) is not
 * free.
 */
export function isFreeModel(model) {
	const text = typeof model === "string" ? model.trim().toLowerCase() : "";
	return text.length > 0 && /(^|[-_./:])free($|[-_./:])/.test(text);
}

/**
 * Pick automatic fallback routes for one request.
 *
 * Quota and credentials are per subscription, so a route on the same provider
 * (or the same usage-provider alias, e.g. zai and zai-coding-cn both consume
 * the GLM plan) can never recover. A subscription contributes at most one free
 * and one paid route: the free model is preferred, and its paid sibling stays
 * available as the fallback when the free tier's own usage limit is reached.
 * Each slot keeps the best-ranked model, not whichever model the adapter
 * happens to list first, so a long catalog cannot hide the exact model match
 * behind an unrelated first entry. Providers outside the allowlist are never
 * picked. An optional blocked predicate drops routes the usage snapshot
 * already reports as spent; it runs before the cap so the next subscription
 * takes the slot instead of a route that cannot serve a request. Everything
 * else is ranked by an exact model-name match first (it preserves the
 * conversation's behaviour), then cost (a free model costs nothing), then the
 * remaining affinity score, then provider order; the result is capped to keep one failure from
 * walking an unbounded catalog. When the primary itself is a free model, the
 * paid models of its own subscription are allowed through the same-provider
 * filters below: the free tier's limit says nothing about them. An optional
 * latency reader breaks exact ties (same cost, affinity and provider order)
 * with measured milliseconds; without data every route ties and the id order
 * decides.
 *
 * @param {any[]} routes
 * @param {any} resolved
 * @param {any} [config]
 * @param {{ blocked?: (route: any) => boolean }} [options]
 * @returns {{ provider: string, model: string }[]}
 */
export function autoChainFor(routes, resolved, config = {}, options = {}) {
	const blocked = typeof options?.blocked === "function" ? options.blocked : null;
	const latencyOf = typeof options?.latency === "function" ? options.latency : null;
	const aliases = config.usageAliases ?? DEFAULT_USAGE_ALIASES;
	const provider = typeof resolved?.provider === "string" ? resolved.provider : "";
	const primaryUsage = usageProviderFor(provider, aliases);
	const primary = describeModel(resolved?.model);
	// A free primary model can hit its own usage limit while the subscription's
	// paid models still answer: they are allowed through the same-provider and
	// same-subscription filters below.
	const primaryFree = isFreeModel(resolved?.model);
	const bestByUsage = new Map();
	for (const route of Array.isArray(routes) ? routes : []) {
		if (route === null || typeof route !== "object") continue;
		const candidateProvider = typeof route.provider === "string" ? route.provider.trim() : "";
		const candidateModel = typeof route.model === "string" ? route.model.trim() : "";
		if (candidateProvider.length === 0 || candidateModel.length === 0) continue;
		const candidateFree = isFreeModel(candidateModel);
		const paidSiblingOfFreePrimary = primaryFree && !candidateFree;
		if (candidateProvider === provider && !paidSiblingOfFreePrimary) continue;
		if (!providerAllowed({ provider: candidateProvider }, config)) continue;
		const candidate = { ...route, provider: candidateProvider, model: candidateModel };
		const usage = usageIdFor(candidate, { ...config, usageAliases: aliases });
		if (usage === primaryUsage && !paidSiblingOfFreePrimary) continue;
		if (blocked !== null && blocked(candidate)) continue;
		const key = `${candidateProvider}::${candidateModel}`;
		const described = describeModel(candidateModel);
		const entry = {
			route: { provider: candidateProvider, model: candidateModel },
			exact: described.identity.length > 0 && described.identity === primary.identity ? 0 : 1,
			score: modelAffinity(primary, described),
			free: candidateFree ? 0 : 1,
			provider: providerRank(candidateProvider, aliases),
			latencyMs: latencyValue(latencyOf, candidate),
			key
		};
		// One free and one paid slot per subscription: the paid route remains
		// when the free tier is capped, and both rank with the rest.
		const slot = `${usage}::${candidateFree ? "free" : "paid"}`;
		const current = bestByUsage.get(slot);
		if (current === undefined || compareRanked(entry, current) < 0) bestByUsage.set(slot, entry);
	}
	const ranked = [...bestByUsage.values()];
	ranked.sort(compareRanked);
	return ranked.slice(0, 4).map((entry) => entry.route);
}

/** Total order: exact model name, free, remaining affinity, provider, id. */
function compareRanked(left, right) {
	return left.exact - right.exact
		|| left.free - right.free
		|| left.score - right.score
		|| left.provider - right.provider
		|| compareLatency(left, right)
		|| compareIds(left.key, right.key);
}

function compareLatency(left, right) {
	if (left.latencyMs === right.latencyMs) return 0;
	return left.latencyMs < right.latencyMs ? -1 : 1;
}

/** Measured latency for one route, or Infinity when there is no usable data. */
function latencyValue(latencyOf, route) {
	if (latencyOf === null) return Infinity;
	const value = latencyOf(route);
	return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : Infinity;
}

/** Locale-aware, case-insensitive, total ordering for provider/model ids. */
export function compareIds(left, right) {
	return left.localeCompare(right, "en", { sensitivity: "base" }) || (left < right ? -1 : left > right ? 1 : 0);
}

export function usageIdFor(route, config) {
	const explicit = typeof route?.usage === "string" && route.usage.trim().length > 0 ? route.usage.trim() : "";
	// An explicit usage id is written in the same namespace as a provider id
	// (a chain entry may say "zai" for the GLM plan), so it is resolved through
	// the alias table too.
	return usageProviderFor(explicit.length > 0 ? explicit : route?.provider, config.usageAliases);
}
