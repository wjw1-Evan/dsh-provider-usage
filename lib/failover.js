/**
 * Provider failover for DSH model requests.
 *
 * Failover runs inside the `llm/stream` waterfall. That is the only layer
 * that may change the provider/model of one attempt on DSH 0.2.2: the agent
 * fixes its model selection before `agent/request` and forbids a later route
 * change there.
 *
 * Two layers cooperate:
 *   1. a proactive check of the last usage snapshot decides which provider is
 *      already exhausted before a request reaches an adapter;
 *   2. a terminal quota/auth failure with no visible output causes the
 *      transport listener to discard that attempt and replay the same request
 *      on the next legal route.
 *
 * This module deliberately depends on no DSH package: it only uses the event
 * names and payload shapes documented by dsh-agent and dsh-llm. That keeps the
 * plugin installable with its existing peer dependency and makes the state
 * machine testable with a tiny fake context.
 */

/** Default route order. All ids are validated against the installed model list. */
export const DEFAULT_FAILOVER_CHAIN = Object.freeze([
	Object.freeze({ provider: "opencode-go", model: "deepseek-v4.1-flash" }),
	Object.freeze({ provider: "command-code", model: "deepseek/deepseek-v4.1-flash" }),
	Object.freeze({ provider: "zai-coding-cn", model: "glm-5.3-flash" }),
	Object.freeze({ provider: "zai-coding-cn", model: "glm-5.4" })
]);

/** Usage-provider aliases for the model routes shipped by the plugin. */
export const DEFAULT_USAGE_ALIASES = Object.freeze({
	"opencode-go": "opencode-go",
	"command-code": "command-code",
	"zai-coding-cn": "glm",
	"zai": "glm",
	"bigmodel": "glm",
	"glm": "glm"
});

/**
 * Failure codes that mean "this subscription cannot authenticate".
 *
 * DSH 0.2.2 maps HTTP 401/403 to AUTH, a missing key to MISSING_CREDENTIAL,
 * first-party account sign-in problems to ACCOUNT_SIGN_IN_REQUIRED /
 * ACCOUNT_TOKEN_INVALID, and only local unusable key material to
 * INVALID_CREDENTIAL. All of them are per subscription: another provider with
 * valid credentials can recover the request, so they are part of the default
 * switch set and share the long auth cooldown.
 */
export const AUTH_FAILURE_CODES = Object.freeze([
	"AUTH",
	"MISSING_CREDENTIAL",
	"INVALID_CREDENTIAL",
	"ACCOUNT_SIGN_IN_REQUIRED",
	"ACCOUNT_TOKEN_INVALID"
]);
const AUTH_FAILURE_CODE_SET = new Set(AUTH_FAILURE_CODES);

/** Whether a failure code belongs to the authentication family. */
export function isAuthFailureCode(code) {
	return AUTH_FAILURE_CODE_SET.has(String(code ?? "").toUpperCase());
}

export const FAILOVER_DEFAULTS = Object.freeze({
	enabled: true,
	// An empty chain means "discover one automatically". A non-empty chain is
	// only used by tests or a programmatic caller; the plugin exposes no UI.
	chain: Object.freeze([]),
	switchAtPercent: 100,
	cooldownMs: 30 * 60_000,
	// A credential failure is re-probed quickly: a user who fixes their key must
	// not stay locked out for a day, and the half-open probe bounds the cost.
	authCooldownMs: 30 * 60_000,
	maxAttempts: 3,
	onCodes: Object.freeze(["QUOTA", "ACCOUNT_QUOTA", ...AUTH_FAILURE_CODES]),
	usageAliases: DEFAULT_USAGE_ALIASES,
	// Canonical provider ids failover may route to. Empty means "all providers",
	// which is the historical behaviour.
	allowedProviders: Object.freeze([]),
	proactive: true,
	usageMaxAgeMs: 10 * 60_000,
	usageRefreshMinMs: 60_000,
	strikeResetMs: 24 * 60 * 60_000,
	balancePolicy: "never",
	opencodeExtraUsage: false,
	probeTtlMs: 2 * 60_000
});

const MAX_COOLDOWN_MS = 6 * 60 * 60_000;

/**
 * Upper bound for the credential cooldown, applied both to the configured
 * value and to the effective block: a rotated key must be retried soon.
 */
export const MAX_AUTH_COOLDOWN_MS = 60 * 60_000;

/**
 * Nothing may block a provider for longer than this, whatever an upstream
 * retry-after header or a subscription reset claims: a persisted block must
 * never outlive a week (the user cannot clear it without the reset command).
 */
export const MAX_PERSISTED_BLOCK_MS = 7 * 24 * 60 * 60_000;

/**
 * Catalog discovery and model metadata resolution talk to provider adapters.
 * A hanging adapter must not hang the request: after this many ms the engine
 * proceeds with the default chain / unknown metadata and lets a later request
 * retry. The cache keeps the fallback result for {@link DISCOVERY_CACHE_MS}.
 */
export const DISCOVERY_TIMEOUT_MS = 5_000;
export const DISCOVERY_CACHE_MS = 30_000;

/**
 * Upper bound on persisted health records. Only a handful of providers can be
 * unhealthy at once, so the cap only matters for a corrupt or hand-edited file:
 * it keeps startup bounded and the status payload small.
 */
export const MAX_HEALTH_RECORDS = 64;

/**
 * Resolved model metadata is cached because selection and reasoning-effort
 * checks run on every request. A positive entry is refreshed so catalog changes
 * are picked up, while a negative entry (resolution failed) is retried much
 * sooner: one transient failure must not disable a fallback route for the
 * lifetime of the process.
 */
export const MODEL_INFO_TTL_MS = 5 * 60_000;
export const MODEL_INFO_RETRY_MS = 60_000;

function cachedModelInfo(cache, key, time) {
	const entry = cache.get(key);
	if (entry === undefined) return undefined;
	const ttl = entry.info === null ? MODEL_INFO_RETRY_MS : MODEL_INFO_TTL_MS;
	if (time - entry.at >= ttl) {
		cache.delete(key);
		return undefined;
	}
	return entry.info;
}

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

function isInternal(options) {
	if (options === null || typeof options !== "object") return false;
	return INTERNAL_OPTIONS.has(options) || options[FAILOVER_INTERNAL] === true;
}

function finiteNumber(value, fallback, min, max) {
	const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
	return Math.min(max, Math.max(min, number));
}

function booleanOr(value, fallback) {
	return typeof value === "boolean" ? value : fallback;
}

function normalizeRoute(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
	const provider = typeof value.provider === "string" ? value.provider.trim() : "";
	const model = typeof value.model === "string" ? value.model.trim() : "";
	if (provider.length === 0 || model.length === 0) return null;
	const usage = typeof value.usage === "string" && value.usage.trim().length > 0 ? value.usage.trim() : undefined;
	return usage === undefined ? { provider, model } : { provider, model, usage };
}

function normalizeChain(value, fallback = []) {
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

function normalizeCodes(value) {
	if (!Array.isArray(value)) return [...FAILOVER_DEFAULTS.onCodes];
	const seen = new Set();
	for (const raw of value) {
		if (typeof raw !== "string") continue;
		const code = raw.trim().toUpperCase();
		if (code.length > 0) seen.add(code);
	}
	return [...seen];
}

function normalizeAliases(value) {
	const aliases = { ...DEFAULT_USAGE_ALIASES };
	if (value === null || typeof value !== "object" || Array.isArray(value)) return aliases;
	for (const [rawKey, rawValue] of Object.entries(value)) {
		const key = typeof rawKey === "string" ? rawKey.trim() : "";
		const mapped = typeof rawValue === "string" ? rawValue.trim() : "";
		if (key.length > 0 && mapped.length > 0) aliases[key] = mapped;
	}
	return aliases;
}

/**
 * Normalize the failover provider allowlist: provider ids, trimmed and
 * lower-cased, de-duplicated in order. Non-strings and empty ids are dropped.
 *
 * An entry may name either namespace: a usage provider id (glm, opencode-go,
 * command-code) or a model-route provider id (zai-coding-cn, zai, bigmodel).
 * When the host supplies the set of provider ids it knows, entries that are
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
	const mapped = aliases?.[provider];
	return typeof mapped === "string" && mapped.length > 0 ? mapped : provider;
}

/** Fast/cheap tier words used to match a fallback to the primary model's tier. */
const FAST_TIERS = new Set(["flash", "mini", "lite", "light", "turbo", "fast", "air", "nano"]);

/** Stable order for providers that expose no obvious preference signal. */
const PROVIDER_PRIORITY = Object.freeze([
	"opencode-go",
	"command-code",
	"glm",
	"zai-coding-cn",
	"zai",
	"bigmodel"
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
	return { base, tier, family };
}

function providerRank(provider) {
	const index = PROVIDER_PRIORITY.indexOf(provider);
	return index < 0 ? PROVIDER_PRIORITY.length : index;
}

function modelAffinity(primary, candidate) {
	if (candidate.base.length > 0 && candidate.base === primary.base) return 0;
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
 * Pick automatic fallback routes for one request.
 *
 * Quota and credentials are per subscription, so a route on the same provider
 * (or the same usage-provider alias, e.g. zai and zai-coding-cn both consume
 * the GLM plan) can never recover. Routes are de-duplicated by usage identity
 * BEFORE ranking and truncation, so one subscription can never fill the chain
 * with near-identical models; providers outside the allowlist are never
 * picked. Everything else is ranked by model affinity first and provider
 * order second; the result is capped to keep one failure from walking an
 * unbounded catalog.
 *
 * @param {any[]} routes
 * @param {any} resolved
 * @param {any} [config]
 * @returns {{ provider: string, model: string }[]}
 */
export function autoChainFor(routes, resolved, config = {}) {
	const aliases = config.usageAliases ?? DEFAULT_USAGE_ALIASES;
	const provider = typeof resolved?.provider === "string" ? resolved.provider : "";
	const primaryUsage = usageProviderFor(provider, aliases);
	const primary = describeModel(resolved?.model);
	const seenUsage = new Set([primaryUsage]);
	const ranked = [];
	for (const route of Array.isArray(routes) ? routes : []) {
		if (route === null || typeof route !== "object") continue;
		const candidateProvider = typeof route.provider === "string" ? route.provider.trim() : "";
		const candidateModel = typeof route.model === "string" ? route.model.trim() : "";
		if (candidateProvider.length === 0 || candidateModel.length === 0) continue;
		if (candidateProvider === provider) continue;
		if (!providerAllowed({ provider: candidateProvider }, config)) continue;
		const usage = usageIdFor({ ...route, provider: candidateProvider }, { ...config, usageAliases: aliases });
		if (seenUsage.has(usage)) continue;
		seenUsage.add(usage);
		const key = `${candidateProvider}::${candidateModel}`;
		const candidate = { provider: candidateProvider, model: candidateModel };
		ranked.push({
			route: candidate,
			score: modelAffinity(primary, describeModel(candidateModel)),
			provider: providerRank(candidateProvider),
			key
		});
	}
	ranked.sort((left, right) => left.score - right.score
		|| left.provider - right.provider
		|| compareIds(left.key, right.key));
	return ranked.slice(0, 4).map((entry) => entry.route);
}

/** Locale-aware, case-insensitive, total ordering for provider/model ids. */
function compareIds(left, right) {
	return left.localeCompare(right, "en", { sensitivity: "base" }) || (left < right ? -1 : left > right ? 1 : 0);
}

function textVisible(value) {
	return typeof value === "string" && value.trim().length > 0;
}

function blockVisible(block) {
	if (block === null || typeof block !== "object") return false;
	if (block.type === "text" || block.type === "reasoning") return textVisible(block.text);
	if (block.type === "tool-call") return textVisible(block.name) || textVisible(block.arguments);
	return false;
}

/** Whether one raw stream chunk contains model-visible or protocol output. */
export function streamChunkHasVisibleContent(chunk) {
	if (chunk === null || typeof chunk !== "object") return false;
	switch (chunk.type) {
		case "text-delta":
		case "reasoning-delta":
			return textVisible(chunk.text);
		case "tool-call-delta":
			return textVisible(chunk.name) || textVisible(chunk.argumentsDelta);
		case "block-end":
			return blockVisible(chunk.block);
		default:
			return false;
	}
}

/** Whether one compact assistant-stream record contains visible output. */
export function streamRecordHasVisibleContent(record) {
	if (record === null || typeof record !== "object") return false;
	if (record.type === "text-chunks" || record.type === "reasoning-chunks") {
		return Array.isArray(record.texts) && record.texts.some(textVisible);
	}
	if (record.type === "tool-call-chunks") {
		return textVisible(record.name)
			|| (Array.isArray(record.args) && record.args.some(textVisible));
	}
	if (record.type === "chunk") return streamChunkHasVisibleContent(record.chunk);
	return false;
}

/** Whether any record of a durable assistant stream is non-empty. */
export function streamHasVisibleContent(stream) {
	return Array.isArray(stream) && stream.some(streamRecordHasVisibleContent);
}

/**
 * Decide whether the attempt for one turn/step produced any visible content.
 * Returns true for an empty attempt, false when a message or visible stream
 * exists, and null when the session has no matching event (unknown).
 *
 * Legacy helper: the engine itself decides visibility from the live stream
 * (streamChunkHasVisibleContent) and no longer calls this. It stays exported
 * for tests and external callers; the former `failoverRequireEmptyAttempt`
 * switch that gated it was dead configuration and has been removed.
 */
export function attemptIsEmpty(events, turn, step) {
	if (!Array.isArray(events)) return null;
	let matched = false;
	for (const event of events) {
		const data = event?.data ?? event;
		if (data === null || typeof data !== "object" || data.turn !== turn || data.step !== step) continue;
		if (event?.type === "assistant/message") {
			matched = true;
			return false;
		}
		if (event?.type === "assistant/attempt") {
			matched = true;
			if (streamHasVisibleContent(data.stream)) return false;
		}
	}
	return matched ? true : null;
}

/**
 * Estimate the bytes a request will place in the prompt, and whether it
 * carries an image. Missing message data returns null, which disables the
 * capability filter for that request instead of guessing.
 */
function messagesNeed(messages) {
	if (!Array.isArray(messages)) return null;
	let characters = 0;
	let images = 0;
	let blocks = 0;
	const visit = (content, depth) => {
		if (depth > 3 || blocks > 20_000) return;
		if (typeof content === "string") {
			characters += content.length;
			blocks += 1;
			return;
		}
		if (!Array.isArray(content)) return;
		for (const block of content) {
			if (block === null || typeof block !== "object") continue;
			blocks += 1;
			if (block.type === "image") images += 1;
			if (typeof block.text === "string") characters += block.text.length;
			if (block.content !== undefined) visit(block.content, depth + 1);
		}
	};
	for (const message of messages) {
		if (message === null || typeof message !== "object") continue;
		visit(message.content, 0);
	}
	// ~4 characters per token, plus a fixed reserve for the model's output and
	// tool schemas. The estimate only needs to reject routes that are clearly
	// too small; it is never used to choose the largest window.
	return { images, estimatedTokens: Math.ceil(characters / 4) + images * 1_600 + 4_096 };
}

/** Reject a route whose advertised capabilities contradict the request. */
function routeFits(info, needs) {
	if (info === null || info === undefined || needs === null) return true;
	const modalities = Array.isArray(info.inputModalities) ? info.inputModalities : null;
	if (needs.images > 0 && modalities !== null && !modalities.includes("image")) return false;
	const window = typeof info.context?.contextWindow === "number"
		? info.context.contextWindow
		: typeof info.contextWindow === "number" ? info.contextWindow : null;
	if (window !== null && Number.isFinite(window) && window > 0 && needs.estimatedTokens > window) return false;
	return true;
}

function usageIdFor(route, config) {
	const explicit = typeof route?.usage === "string" && route.usage.trim().length > 0 ? route.usage.trim() : "";
	return explicit.length > 0 ? explicit : usageProviderFor(route?.provider, config.usageAliases);
}

function snapshotData(snapshot) {
	if (snapshot === null || typeof snapshot !== "object") return null;
	return snapshot.data ?? snapshot;
}

function snapshotAt(snapshot) {
	return typeof snapshot?.at === "number" && Number.isFinite(snapshot.at) ? snapshot.at : null;
}

function snapshotProvider(snapshot, usageId) {
	const data = snapshotData(snapshot);
	if (data === null || !Array.isArray(data.providers)) return null;
	return data.providers.find((provider) => provider?.id === usageId) ?? null;
}

/** A fresh usage snapshot, or null when absent/stale. */
function freshSnapshot(snapshot, config, now) {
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
function subscriptionState(provider, config, now, usageId = "") {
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
		exceeded = true;
		const at = typeof window.resetsAt === "string" ? Date.parse(window.resetsAt) : Number.NaN;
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

function healthBlock(record, now) {
	if (record === null || typeof record !== "object") return null;
	if (now < record.blockedUntil) {
		return { kind: "health", until: record.blockedUntil, code: record.code ?? null };
	}
	if (now < record.probeUntil) {
		return { kind: "probe", until: record.probeUntil, code: record.code ?? null };
	}
	return null;
}

function subscriptionBlock(route, snapshot, config, now) {
	if (!config.proactive) return null;
	const fresh = freshSnapshot(snapshot, config, now);
	if (fresh === null) return null;
	const usageId = usageIdFor(route, config);
	const provider = snapshotProvider(fresh.snapshot, usageId);
	const state = subscriptionState(provider, config, now, usageId);
	return state === null ? null : { kind: state.balance === true ? "balance" : "subscription", until: state.until };
}

function balanceUsable(route, snapshot, config, now) {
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

function routeSequence(state, resolved, config, chain = config.chain) {
	const routes = [];
	const add = (route) => {
		if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return;
		if (route.provider.length === 0 || route.model.length === 0) return;
		// F-M3: only the route the user selected may bypass the allowlist. A
		// sticky fallback, a configured chain entry and a discovered route are
		// all automatic choices and must be on it (empty list = all allowed).
		if (!sameRoute(route, resolved) && !providerAllowed(route, config)) return;
		if (!routes.some((entry) => sameRoute(entry, route))) routes.push(route);
	};
	// A resolved route equal to the active fallback means the user selected it
	// manually — unless the engine wrote that selection itself (synced
	// automatic switch): DSH fixes model selection before every step and never
	// persists a fallback route on its own, so a synced route stays automatic
	// and the primary may recover over it, while a manual pick stays sticky
	// until it is blocked instead of bouncing back to the primary.
	if (state.active && sameRoute(resolved, state.active) && !sameRoute(state.autoRoute, state.active)) {
		add(state.active);
		add(state.primary);
	} else {
		add(state.primary);
		add(state.active);
	}
	for (const route of chain) add(route);
	return routes;
}

/**
 * Whether a route can serve this request. A null cache entry means exact-model
 * resolution failed: the primary is still allowed (the core already prepared
 * it), while a fallback route is skipped instead of wasting an attempt.
 */
function routeSelectable(route, resolved, infoCache, needs, time) {
	const info = cachedModelInfo(infoCache, routeKey(route), time);
	if (info === undefined) return true;
	if (info === null) return sameRoute(route, resolved);
	return routeFits(info, needs);
}

function selectCandidate(state, resolved, config, snapshot, now, health, needs, infoCache, chain = config.chain, tried) {
	const routes = routeSequence(state, resolved, config, chain);
	for (const route of routes) {
		if (tried.has(routeKey(route))) continue;
		if (!routeSelectable(route, resolved, infoCache, needs, now)) continue;
		if (healthBlock(health.get(usageIdFor(route, config)), now) !== null) continue;
		// The active balance route is deliberately allowed past a subscription
		// block: a top-up is exactly what makes it usable after the plan ends.
		// Revalidate it on every request: the policy may have changed and the
		// balance may have been spent since the route was selected.
		const activeBalance = state.activeBalance === true
			&& config.balancePolicy === "when-all-blocked"
			&& state.active !== null
			&& sameRoute(route, state.active)
			&& balanceUsable(route, snapshot, config, now);
		if (!activeBalance && subscriptionBlock(route, snapshot, config, now) !== null) continue;
		return { route, balance: activeBalance };
	}
	if (config.balancePolicy !== "when-all-blocked") return null;
	for (const route of routes) {
		const key = `${routeKey(route)}#balance`;
		if (tried.has(key)) continue;
		if (!routeSelectable(route, resolved, infoCache, needs, now)) continue;
		const block = healthBlock(health.get(usageIdFor(route, config)), now);
		// A balance top-up can bypass a quota block, never a bad credential,
		// another failure code, or an in-flight half-open probe.
		if (block !== null && (block.kind === "probe"
			|| (block.code !== "QUOTA" && block.code !== "ACCOUNT_QUOTA"))) continue;
		if (!balanceUsable(route, snapshot, config, now)) continue;
		return { route, balance: true };
	}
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
 */
function modelInfoFor(ctx, route, cache, pending, time, timeoutMs = 0, schedule = null, register = null) {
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
			cache.set(key, { info: value, at: time });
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
function boundedModelInfo(promise, key, pending, timeoutMs, schedule, register = null) {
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

function reasoningEffortSupported(info, effort) {
	if (effort === undefined) return true;
	const efforts = Array.isArray(info?.reasoning?.efforts) ? info.reasoning.efforts : null;
	if (efforts === null) return false;
	return efforts.some((entry) => (typeof entry === "string" ? entry : entry?.id) === effort);
}

/**
 * Build one fallback request. The loop request is frozen, so this copies it,
 * changes only the route, and drops an effort the fallback cannot accept.
 */
function dispatchOptionsFor(options, route, cache, time) {
	const next = { ...options, provider: route.provider, model: route.model };
	if (options.reasoningEffort !== undefined
		&& !reasoningEffortSupported(cachedModelInfo(cache, routeKey(route), time), options.reasoningEffort)) {
		delete next.reasoningEffort;
	}
	return markInternal(next);
}

function failureFrom(error) {
	if (error !== null && typeof error === "object") {
		const failure = {
			code: typeof error.code === "string" ? error.code : "UNKNOWN",
			message: typeof error.message === "string" ? error.message : String(error)
		};
		if (typeof error.status === "number") failure.status = error.status;
		if (typeof error.providerRetryAfterMs === "number") failure.providerRetryAfterMs = error.providerRetryAfterMs;
		return failure;
	}
	return { code: "UNKNOWN", message: String(error) };
}

function failureCode(failure) {
	return String(failure?.code ?? "").toUpperCase();
}

function isAbortFailure(failure, signal) {
	return signal?.aborted === true || failureCode(failure) === "ABORTED";
}

function truncate(value, limit = 300) {
	if (typeof value !== "string") return "";
	return value.length <= limit ? value : `${value.slice(0, limit)}...`;
}

const SECRET_PATTERNS = Object.freeze([
	// "Bearer <token>" in Authorization headers echoed by adapters.
	{ pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{4,}/gi, replacement: "Bearer [redacted]" },
	// OpenAI/DeepSeek-style keys and their cousins ("sk-", "sk-ant-", ...).
	{ pattern: /\bsk-[A-Za-z0-9_-]{6,}/g, replacement: "sk-[redacted]" },
	// "key=<value>" style query parameters (key, api_key, access_key) in URLs.
	{ pattern: /([?&][A-Za-z0-9_-]*key=)[^&#\s]+/gi, replacement: "$1[redacted]" }
]);

/**
 * Strip credentials from a message before it is stored, logged or rendered.
 * Error messages routinely echo request headers and URLs; the health file is
 * plain text in the profile directory and the status route serves it to the UI.
 *
 * @param {string} text
 * @returns {string}
 */
export function redactSecrets(text) {
	if (typeof text !== "string" || text.length === 0) return typeof text === "string" ? text : "";
	let result = text;
	for (const { pattern, replacement } of SECRET_PATTERNS) {
		pattern.lastIndex = 0;
		result = result.replace(pattern, replacement);
	}
	return result;
}

/** Error code as stored: upper-cased elsewhere, bounded to 80 characters. */
function codeForStorage(code) {
	const value = typeof code === "string" ? code : "UNKNOWN";
	return value.length <= 80 ? value : `${value.slice(0, 80)}`;
}

/** Redacted, bounded message for health records, lastError and the log. */
function messageForStorage(error) {
	return truncate(redactSecrets(error instanceof Error ? error.message : String(error)));
}

/**
 * Validate one persisted health record. Records are written by this module,
 * but the file is user-visible state: a corrupt or hand-edited entry must be
 * ignored instead of breaking request routing or pinning a provider forever.
 * A record that neither blocks now nor contributes to the strike window is
 * dropped as history.
 */
function restoreHealthRecord(entry, time, config) {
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
	const code = typeof entry.code === "string" && entry.code.trim().length > 0 ? entry.code.trim().slice(0, 80) : "UNKNOWN";
	return {
		provider,
		record: {
			// Never trust a long block from the file: anything beyond the
			// persisted cap is clamped (see MAX_PERSISTED_BLOCK_MS).
			blockedUntil: Math.min(Math.max(0, blockedUntil), time + MAX_PERSISTED_BLOCK_MS),
			probeUntil: Math.min(probeUntil, time + MAX_PERSISTED_BLOCK_MS),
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
 * Install failover listeners on the root context.
 *
 * @param {any} ctx
 * @param {{
 *   readConfig?: () => any,
 *   getUsageSnapshot?: () => any,
 *   refreshUsage?: () => any,
 *   healthStore?: { load?: () => any[], save?: (records: any[]) => any } | null,
 *   logger?: any,
 *   now?: () => number,
 *   knownProviders?: Iterable<string>,
 *   discoveryTimeoutMs?: number,
 *   modelInfoTimeoutMs?: number
 * }} options
 */
export function installFailover(ctx, options = {}) {
	const readConfig = typeof options.readConfig === "function" ? options.readConfig : () => ({});
	const getUsageSnapshot = typeof options.getUsageSnapshot === "function" ? options.getUsageSnapshot : () => null;
	const refreshUsage = typeof options.refreshUsage === "function" ? options.refreshUsage : null;
	// Model-selection write-back: the host wires this to the session's
	// selection log so the composer's model picker follows automatic switches.
	// It receives (sessionId, route, reasoningEffort|null) and returns the
	// appended event sequence number, or null when nothing was written. The
	// engine works without it (tests, embedded use): selection then simply
	// stays untouched, exactly as before.
	const syncSelection = typeof options.syncSelection === "function" ? options.syncSelection : null;
	const logger = options.logger ?? ctx?.logger;
	const now = typeof options.now === "function" ? options.now : Date.now;
	const knownProviders = options.knownProviders ?? undefined;
	const discoveryTimeoutMs = finiteNumber(options.discoveryTimeoutMs, DISCOVERY_TIMEOUT_MS, 1, 60_000);
	const modelInfoTimeoutMs = finiteNumber(options.modelInfoTimeoutMs, discoveryTimeoutMs, 1, 60_000);
	// Durable health is optional: without a store (tests, embedded use) the
	// engine behaves exactly as before, with process-lifetime cooldowns only.
	// Release on dispose: a late write must not touch the profile afterwards.
	let healthStore = options.healthStore !== null && typeof options.healthStore === "object"
		&& typeof options.healthStore.load === "function"
		&& typeof options.healthStore.save === "function"
		? options.healthStore
		: null;

	/** @type {Map<string, any>} */
	const states = new Map();
	/** @type {Map<string, any>} */
	const health = new Map();
	const modelInfo = new Map();
	const modelPending = new Map();
	const disposers = [];
	// Pending timeout timers (discovery, model metadata). dispose() clears
	// them and every callback re-checks `disposed` so nothing fires late.
	const timers = new Set();
	// Bounded waits (discovery, model metadata) in flight. dispose() releases
	// each one with the best answer it has so a request never hangs on a
	// torn-down plugin; each release unregisters itself when it settles.
	const pendingWaits = new Set();
	const trackWait = (release) => {
		pendingWaits.add(release);
		return () => pendingWaits.delete(release);
	};
	const setTimer = (callback, ms) => {
		const timer = setTimeout(() => {
			timers.delete(timer);
			if (disposed) return;
			callback();
		}, ms);
		if (typeof timer?.unref === "function") timer.unref();
		timers.add(timer);
		return timer;
	};
	const clearTimer = (timer) => {
		if (timer === undefined) return;
		timers.delete(timer);
		clearTimeout(timer);
	};
	let disposed = false;
	let lastDecision = null;
	let lastError = null;
	let lastUsageRefreshAt = 0;
	// Catalog discovery is cached: a request must not enumerate every provider
	// and model on each turn. The per-request chain is frozen after discovery.
	let discoveredRoutes = { at: 0, routes: [] };
	let discoveryPending = null;
	let discoverySequence = 0;
	let lastChain = [];
	// The last foreground route dispatched. Background requests (session title,
	// compaction) must not make the widget's "current provider" jump around.
	let currentRoute = null;
	const MAX_STATES = 500;
	// Terminal failures the stream wrapper has already seen, by object
	// identity, and the last one per request abort signal. agent/request-error
	// carries the very same failure object for the same finish, so identity (not
	// a time window) tells a duplicate from a genuinely new failure.
	const seenFailures = new WeakSet();
	const attemptBySignal = new WeakMap();
	let lastConfigSignature = null;

	const failoverConfig = () => {
		try {
			return normalizeFailoverConfig(readConfig() ?? {}, knownProviders);
		} catch {
			return normalizeFailoverConfig({}, knownProviders);
		}
	};

	// The settings that decide how long a provider stays blocked. When they
	// change between requests the operator has touched failover settings (e.g.
	// after fixing a credential): persisted credential blocks are forgiven so
	// the fixed key is tried on the next request instead of after the cooldown.
	const configSignature = (config) => JSON.stringify([
		config.cooldownMs,
		config.authCooldownMs,
		config.onCodes,
		config.usageAliases,
		config.allowedProviders,
		config.chain
	]);
	const forgetAuthBlocks = () => {
		let forgotten = 0;
		for (const [usageId, record] of health) {
			if (isAuthFailureCode(record.code) && health.delete(usageId)) forgotten += 1;
		}
		if (forgotten > 0) persistHealth();
	};
	const configNow = () => {
		const config = failoverConfig();
		if (disposed) return config;
		const signature = configSignature(config);
		if (lastConfigSignature !== null && signature !== lastConfigSignature) forgetAuthBlocks();
		lastConfigSignature = signature;
		return config;
	};

	const log = (message) => {
		try {
			if (typeof logger?.warn === "function") logger.warn(`dsh-multi-provider-usage: failover: ${redactSecrets(String(message))}`);
		} catch {
			// logging is best-effort
		}
	};

	// Selection write-back bookkeeping. session.append publishes its
	// session/event synchronously, so the manual-pick listener below also sees
	// the engine's own writes. expectOwnSelection tags the append window
	// (single-threaded and synchronous here, so no interleaving), and the
	// per-session sequence set keeps older writes recognized afterwards.
	const ownSelections = new Map();
	const MAX_OWN_SELECTIONS = 8;
	let expectOwnSelection = null;
	const onSessionEvent = (session, event) => {
		try {
			if (event === null || typeof event !== "object" || event.type !== "model/selection") return;
			const sessionId = typeof session?.id === "string" ? session.id : null;
			if (sessionId === null) return;
			if (expectOwnSelection === sessionId) return;
			const own = ownSelections.get(sessionId);
			if (own !== undefined && own.delete(event.seq)) return;
			const state = states.get(sessionId);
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
	const disposeSessionListener = typeof ctx?.on === "function"
		? ctx.on("session/event", onSessionEvent)
		: null;
	if (typeof disposeSessionListener === "function") {
		disposers.push(() => {
			try {
				disposeSessionListener();
			} catch {
				// best-effort disposal
			}
		});
	}

	// Health survives a restart through the optional profile store. Every
	// mutation is written immediately (writes are rare: a failure, a probe
	// claim, a recovery or a reset), so a crash between requests loses nothing.
	const persistence = { restored: 0, restoredAt: null };
	let healthSavedAt = null;
	const persistHealth = () => {
		if (healthStore === null) return false;
		try {
			const records = [...health.entries()].map(([provider, record]) => ({ provider, ...record }));
			// Per-session synced selections ride along: without them a session
			// left on an automatic fallback would come back after a restart
			// looking like a manual pick and never recover to its primary.
			const sessions = [];
			for (const [sessionId, state] of states) {
				if (typeof sessionId !== "string" || sessionId.length === 0) continue;
				if (state.autoRoute === null || state.primary === null) continue;
				sessions.push({
					sessionId,
					primary: { provider: state.primary.provider, model: state.primary.model },
					active: state.active ? { provider: state.active.provider, model: state.active.model } : null,
					autoRoute: { provider: state.autoRoute.provider, model: state.autoRoute.model },
					reason: state.reason
				});
				if (sessions.length >= MAX_STATES) break;
			}
			const saved = healthStore.save(records, sessions);
			if (saved !== false) healthSavedAt = now();
			return saved !== false;
		} catch (error) {
			// A broken disk must never break request routing; the next failure
			// simply retries the write.
			log(`cannot persist health: ${messageForStorage(error)}`);
			return false;
		}
	};

	// Restore the synced-selection markers persisted next to the health
	// records. Only sessions whose selection the engine itself wrote are
	// restored; a session a user re-selected by hand is absent from the
	// snapshot (its autoRoute was cleared) and stays sticky after restart.
	const restoreSelections = () => {
		if (healthStore === null || typeof healthStore.loadSessions !== "function") return;
		let raw = [];
		try {
			const sessions = healthStore.loadSessions();
			raw = Array.isArray(sessions) ? sessions : [];
		} catch (error) {
			log(`cannot restore synced selections: ${messageForStorage(error)}`);
			return;
		}
		for (const entry of raw.slice(0, MAX_STATES)) {
			const sessionId = typeof entry?.sessionId === "string" ? entry.sessionId.trim() : "";
			if (sessionId.length === 0 || states.has(sessionId)) continue;
			const route = (value) => value !== null && typeof value === "object"
				&& typeof value.provider === "string" && value.provider.length > 0
				&& typeof value.model === "string" && value.model.length > 0
				? { provider: value.provider, model: value.model }
				: null;
			const primary = route(entry.primary);
			const autoRoute = route(entry.autoRoute);
			if (primary === null || autoRoute === null) continue;
			const state = newState();
			state.primary = primary;
			state.active = route(entry.active);
			state.autoRoute = autoRoute;
			state.reason = typeof entry.reason === "string" ? entry.reason : null;
			states.set(sessionId, state);
		}
	};
	const restoreHealth = () => {
		if (healthStore === null) return;
		let raw;
		try {
			raw = healthStore.load();
		} catch (error) {
			log(`cannot restore health: ${messageForStorage(error)}`);
			return;
		}
		persistence.restoredAt = now();
		if (!Array.isArray(raw) || raw.length === 0) return;
		const config = configNow();
		const time = now();
		const restored = [];
		for (const entry of raw) {
			const value = restoreHealthRecord(entry, time, config);
			if (value !== null) restored.push(value);
		}
		// Keep the newest records when a corrupt or stale file exceeds the cap.
		restored.sort((left, right) => right.record.lastFailureAt - left.record.lastFailureAt);
		for (const { provider, record } of restored.slice(0, MAX_HEALTH_RECORDS)) {
			health.set(provider, record);
		}
		persistence.restored = health.size;
	};

	const recordDecision = (from, to, reason, balance) => {
		lastDecision = {
			at: now(),
			from: from ? { provider: from.provider, model: from.model } : null,
			to: to ? { provider: to.provider, model: to.model } : null,
			reason,
			balance: balance === true
		};
	};

	const rememberCurrent = (route, request, config) => {
		if (route === null || typeof route !== "object") return;
		const purpose = typeof request?.purpose === "string" ? request.purpose.trim() : "";
		if (purpose !== "") return;
		currentRoute = {
			provider: route.provider,
			model: route.model,
			usage: usageIdFor(route, config),
			at: now()
		};
	};

	/**
	 * Write an automatic route change back to the session's model selection,
	 * so the composer's model picker follows the switch and the next step
	 * starts on the fallback directly instead of wasting a primary attempt.
	 * Foreground requests only: a background session-title or compaction
	 * request must not move the user's picker. Returns true when the
	 * selection was written.
	 */
	const syncSelectionFor = (state, sessionId, route, request, config) => {
		if (syncSelection === null || state === null) return false;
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
			&& reasoningEffortSupported(cachedModelInfo(modelInfo, routeKey(route), now()), request.reasoningEffort)
			? request.reasoningEffort
			: null;
		expectOwnSelection = sessionId;
		let seq = null;
		try {
			seq = syncSelection(sessionId, { provider: route.provider, model: route.model }, effort);
		} catch (error) {
			log(`cannot sync model selection: ${messageForStorage(error)}`);
		} finally {
			expectOwnSelection = null;
		}
		if (typeof seq !== "number" || !Number.isFinite(seq)) return false;
		let own = ownSelections.get(sessionId);
		if (own === undefined) {
			own = new Set();
			ownSelections.set(sessionId, own);
		}
		own.add(seq);
		while (own.size > MAX_OWN_SELECTIONS) own.delete(own.values().next().value);
		state.autoRoute = { provider: route.provider, model: route.model };
		// The synced selection rides along with the health snapshot, so a
		// restart must not mistake it for a manual pick.
		persistHealth();
		return true;
	};

	const newState = () => ({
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
	const rememberTerminalFailure = (failure, signal) => {
		if (failure === null || typeof failure !== "object") return;
		seenFailures.add(failure);
		if (signal !== null && signal !== undefined && (typeof signal === "object" || typeof signal === "function")) {
			attemptBySignal.set(signal, failure);
		}
	};
	const failureAlreadySeen = (failure, signal) => {
		if (failure !== null && typeof failure === "object" && seenFailures.has(failure)) return true;
		if (signal === null || signal === undefined || (typeof signal !== "object" && typeof signal !== "function")) return false;
		// The wrapper saw this request's terminal finish: the event describes
		// that same attempt even if the dispatcher copied the failure object.
		return attemptBySignal.has(signal);
	};

	const stateFor = (sessionId) => {
		if (typeof sessionId !== "string" || sessionId.length === 0) return newState();
		let state = states.get(sessionId);
		if (state === undefined) {
			if (states.size >= MAX_STATES) {
				const oldest = states.keys().next().value;
				if (oldest !== undefined) states.delete(oldest);
			}
			state = newState();
		} else {
			// Refresh insertion order so eviction is least-recently-used rather
			// than oldest-created: long-lived sessions must keep their state.
			states.delete(sessionId);
		}
		states.set(sessionId, state);
		return state;
	};

	/**
	 * Keep the session's selected route as the primary. A resolved route equal
	 * to the active fallback stays sticky: that only happens when the user
	 * manually selects a fallback route (DSH fixes the model before each step
	 * and never persists a fallback route). Treating it as a new primary would
	 * override the user's choice and prevent recovery after quota resets.
	 */
	const observeResolved = (state, resolved) => {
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

	/**
	 * Claim the half-open probe for a route whose block has expired. Returns
	 * true when this call claimed it (the caller owns the lease and must
	 * release it if the request is aborted before it learns anything).
	 */
	const claimProbe = (route, config) => {
		const record = health.get(usageIdFor(route, config));
		if (record === undefined) return false;
		const time = now();
		if (record.blockedUntil > time || record.probeUntil > time) return false;
		record.probeUntil = time + config.probeTtlMs;
		// Persist the claim so a restart during the half-open window does not
		// send a second request at the same blocked provider.
		persistHealth();
		return true;
	};

	/**
	 * Give up a probe lease claimed by the current request when the request was
	 * aborted by the caller: the provider was not tested, so another request may
	 * probe again right away instead of waiting for the lease to expire.
	 */
	const releaseProbe = (route, config) => {
		const usageId = usageIdFor(route, config);
		const record = health.get(usageId);
		const time = now();
		if (record === undefined || !(record.probeUntil > time) || record.blockedUntil > time) return;
		record.probeUntil = 0;
		persistHealth();
	};

	const noteFailure = (route, failure, config) => {
		const usageId = usageIdFor(route, config);
		if (usageId.length === 0) return;
		const time = now();
		const previous = health.get(usageId);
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
		let until = stillCooling
			? previous.blockedUntil
			: time + Math.min(MAX_COOLDOWN_MS, config.cooldownMs * (2 ** exponent));
		// Statements the upstream made explicitly (retry-after, credential
		// cooldown). A subscription reset time may shorten the backoff estimate
		// but never these.
		let floor = time;
		const retryAfter = typeof failure?.providerRetryAfterMs === "number" && Number.isFinite(failure.providerRetryAfterMs)
			? Math.max(0, failure.providerRetryAfterMs)
			: 0;
		const authFailure = isAuthFailureCode(failureCode(failure));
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
		const fresh = freshSnapshot(getUsageSnapshot(), config, time);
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
		health.set(usageId, {
			blockedUntil: until,
			probeUntil: 0,
			code: codeForStorage(failure?.code),
			source: "error",
			strikes,
			lastFailureAt: time,
			message: truncate(redactSecrets(typeof failure?.message === "string" ? failure.message : ""))
		});
		persistHealth();
	};

	const noteSuccess = (route, config) => {
		if (!route) return;
		const usageId = usageIdFor(route, config);
		// Only write when a record was actually cleared: a healthy request must
		// not touch the profile file on every turn.
		if (usageId.length > 0 && health.delete(usageId)) persistHealth();
	};

	const maybeRefreshUsage = (config) => {
		if (!config.proactive || refreshUsage === null || disposed) return;
		const time = now();
		const snapshot = getUsageSnapshot();
		const at = snapshotAt(snapshot);
		if (at !== null && time - at <= config.usageMaxAgeMs) return;
		if (time - lastUsageRefreshAt < config.usageRefreshMinMs) return;
		lastUsageRefreshAt = time;
		try {
			Promise.resolve(refreshUsage())
				.then(() => {
					// A successful refresh clears the stale error badge.
					if (!disposed) lastError = null;
				})
				.catch((error) => {
					if (!disposed) lastError = { at: now(), message: messageForStorage(error) };
				});
		} catch (error) {
			if (!disposed) lastError = { at: time, message: messageForStorage(error) };
		}
	};

	const llmService = () => {
		try {
			return ctx?.llm ?? (typeof ctx?.get === "function" ? ctx.get("llm") : null);
		} catch {
			return null;
		}
	};

	// Timer handle shared with modelInfoFor so dispose() can cancel its waits.
	const schedule = (callback, ms) => {
		const timer = setTimer(callback, ms);
		return () => clearTimer(timer);
	};

	/**
	 * Await a discovery attempt for at most discoveryTimeoutMs. On timeout the
	 * request proceeds with the routes discovered so far (or the default chain),
	 * the result is cached like a completed discovery, and the pending flag is
	 * released so a later request can start a fresh attempt instead of waiting
	 * on an adapter that may never answer.
	 */
	const boundedDiscovery = (promise) => new Promise((resolve) => {
		let settled = false;
		let cancel = null;
		const finish = (routes) => {
			if (settled) return;
			settled = true;
			pendingWaits.delete(release);
			if (cancel !== null) cancel();
			resolve(routes);
		};
		const release = () => finish(discoveredRoutes.routes);
		pendingWaits.add(release);
		cancel = schedule(() => {
			if (discoveryPending === promise) discoveryPending = null;
			discoveredRoutes = { at: now(), routes: discoveredRoutes.routes };
			finish(discoveredRoutes.routes);
		}, discoveryTimeoutMs);
		promise.then((routes) => finish(routes), () => finish(discoveredRoutes.routes));
	});

	const discoverRoutes = async () => {
		const time = now();
		if (time - discoveredRoutes.at < DISCOVERY_CACHE_MS) return discoveredRoutes.routes;
		if (discoveryPending !== null) return boundedDiscovery(discoveryPending);
		const sequence = ++discoverySequence;
		const run = (async () => {
			const llm = llmService();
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
		// Only the newest attempt may publish: a hung attempt that finally
		// resolves after a newer one must not overwrite fresher routes.
		const settle = (routes) => {
			if (disposed || sequence !== discoverySequence) return routes;
			discoveredRoutes = { at: now(), routes };
			return routes;
		};
		const promise = run.then(settle, () => settle([])).finally(() => {
			if (discoveryPending === promise) discoveryPending = null;
		});
		discoveryPending = promise;
		return boundedDiscovery(promise);
	};

	/**
	 * Freeze the candidate order for one request. An explicit chain is kept for
	 * tests and programmatic callers; otherwise the installed adapters decide.
	 * The plugin ships no configuration for this on purpose.
	 */
	const effectiveChain = async (config, resolved) => {
		if (config.chain.length > 0) return config.chain;
		const routes = await discoverRoutes();
		const pool = routes.length > 0 ? routes : DEFAULT_FAILOVER_CHAIN;
		return autoChainFor(pool, resolved, config);
	};

	/**
	 * Replay one request on another route through the public LLM stream. The
	 * marker stops this listener from re-entering itself; the copied request
	 * keeps the caller's messages, tools, session id, and abort signal.
	 */
	const dispatchFallback = (request, route) => {
		const llm = llmService();
		if (!llm || typeof llm.stream !== "function") {
			throw new Error(`LLM stream is unavailable for fallback route ${routeKey(route)}`);
		}
		return llm.stream(dispatchOptionsFor(request, route, modelInfo, now()));
	};

	/**
	 * Transport-level failover. Visible chunks stream through immediately; a
	 * terminal failure is held only while the attempt is still empty, so a
	 * response that the user may already have seen is never discarded.
	 */
	async function* failoverStream(request, next, config) {
		const sessionId = typeof request.sessionId === "string" ? request.sessionId : null;
		const state = stateFor(sessionId);
		// Attempt progress is per request: a sticky replay starts a fresh budget
		// and getStatus must not report the previous request's count.
		state.attempts = 0;
		const resolved = { provider: request.provider, model: request.model };
		observeResolved(state, resolved);
		// Retry progress is per request, not per session: the session-title
		// request and the main step can run at the same time and share one
		// session id. A shared counter made concurrent requests consume each
		// other's switch budget.
		const tried = new Set();
		let attempts = 0;
		// The terminal finish of the attempt on the resolved (primary) route.
		// When a fallback later fails with a code failover does not handle, the
		// user is shown this original error rather than the fallback's.
		let primaryFinish = null;
		maybeRefreshUsage(config);

		// Freeze one chain per request: a retry must not re-rank candidates and
		// oscillate, and a second failure should continue down the same list.
		const chain = await effectiveChain(config, resolved);
		lastChain = chain;
		const candidates = [resolved, ...chain];
		await Promise.allSettled(candidates.map((route) => modelInfoFor(
			ctx, route, modelInfo, modelPending, now(), modelInfoTimeoutMs, schedule, trackWait
		)));

		const needs = messagesNeed(request.messages);
		const snapshot = getUsageSnapshot();
		let wanted = selectCandidate(state, resolved, config, snapshot, now(), health, needs, modelInfo, chain, tried);
		if (wanted === null) {
			state.reason = "exhausted";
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
			if (finish === null) return;
			const reason = finish.reason ?? { kind: "error", failure: { code: "UNKNOWN" } };
			if (reason.kind !== "error" && reason.kind !== "aborted") {
				noteSuccess(resolved, config);
				yield finish;
				return;
			}
			const failure = reason.failure ?? { code: "UNKNOWN" };
			if (!isAbortFailure(failure, request.signal)) {
				if (config.onCodes.includes(failureCode(failure))) noteFailure(resolved, failure, config);
				rememberTerminalFailure(failure, request.signal);
			}
			yield finish;
			return;
		}

		let route = wanted.route;
		const previousActive = state.active;
		const toPrimary = sameRoute(route, state.primary);
		if (toPrimary) {
			if (previousActive !== null) {
				recordDecision(previousActive, route, "recovered", false);
				state.reason = "recovered";
			}
			state.active = null;
			state.activeBalance = wanted.balance === true;
		} else {
			if (previousActive === null || !sameRoute(previousActive, route)) {
				recordDecision(resolved, route, wanted.balance ? "balance" : "proactive", wanted.balance);
				state.reason = wanted.balance ? "balance" : "proactive";
			}
			state.active = route;
			state.activeBalance = wanted.balance === true;
		}
		rememberCurrent(route, request, config);
		if (!sameRoute(route, resolved)) syncSelectionFor(state, sessionId, route, request, config);

		let dispatchIndex = 0;
		while (true) {
			// A half-open probe lease is owned by this attempt: it is released
			// if the caller aborts before the attempt learns anything.
			const claimed = claimProbe(route, config);
			let stream = null;
			let thrown = null;
			try {
				stream = dispatchIndex === 0 && sameRoute(route, resolved)
					? next()
					: dispatchFallback(request, route);
				if (stream === null || typeof stream?.[Symbol.asyncIterator] !== "function") {
					throw new Error(`LLM stream is unavailable for route ${routeKey(route)}`);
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
						if (!visible) {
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
				thrown = new Error(`LLM stream for ${routeKey(route)} ended without a finish chunk`);
			}
			if (thrown !== null) {
				if (visible) {
					if (claimed && isAbortFailure(failureFrom(thrown), request.signal)) releaseProbe(route, config);
					throw thrown;
				}
				finish = { type: "finish", reason: { kind: "error", failure: failureFrom(thrown) } };
			}

			const reason = finish?.reason ?? { kind: "error", failure: { code: "UNKNOWN" } };
			if (reason.kind !== "error" && reason.kind !== "aborted") {
				noteSuccess(route, config);
				for (const item of buffered) yield item;
				yield finish;
				return;
			}

			const failure = reason.failure ?? { code: "UNKNOWN" };
			if (isAbortFailure(failure, request.signal)) {
				// Aborted by the caller, not failed by the provider: hand the
				// half-open probe back so the next request can probe right away.
				if (claimed) releaseProbe(route, config);
				for (const item of buffered) yield item;
				yield finish;
				return;
			}
			const code = failureCode(failure);
			if (sameRoute(route, resolved) && primaryFinish === null) primaryFinish = finish;
			if (visible) {
				if (config.onCodes.includes(code)) noteFailure(route, failure, config);
				rememberTerminalFailure(failure, request.signal);
				yield finish;
				return;
			}
			const matched = config.onCodes.includes(code);
			// Record every terminal failure, including the one that spends the
			// last attempt: the next request must skip the route that just failed.
			if (matched) noteFailure(route, failure, config);
			if (!matched || attempts >= config.maxAttempts) {
				rememberTerminalFailure(failure, request.signal);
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
			const nextWanted = selectCandidate(
				state,
				state.primary ?? resolved,
				config,
				getUsageSnapshot(),
				now(),
				health,
				needs,
				modelInfo,
				chain,
				tried
			);
			if (nextWanted === null) {
				state.reason = "exhausted";
				rememberTerminalFailure(failure, request.signal);
				for (const item of buffered) yield item;
				yield finish;
				return;
			}
			const nextRoute = nextWanted.route;
			const reasonText = isAuthFailureCode(code)
				? "auth"
				: nextWanted.balance ? "balance" : "quota";
			if (sameRoute(nextRoute, state.primary)) {
				state.active = null;
				state.activeBalance = nextWanted.balance === true;
			} else {
				state.active = nextRoute;
				state.activeBalance = nextWanted.balance === true;
			}
			state.reason = reasonText;
			recordDecision(route, nextRoute, reasonText, nextWanted.balance);
			route = nextRoute;
			rememberCurrent(route, request, config);
			syncSelectionFor(state, sessionId, route, request, config);
		}
	}

	const onLlmStream = (request, next) => {
		if (disposed) return next();
		if (isInternal(request)) return next();
		const config = configNow();
		if (!config.enabled) return next();
		if (request === null || typeof request !== "object"
			|| typeof request.provider !== "string" || typeof request.model !== "string") return next();
		return failoverStream(request, next, config);
	};

	/**
	 * Record a terminal failure that the transport listener did not already
	 * record (for example a finish error that surfaced before this plugin's
	 * stream wrapper observed it, or a request that bypassed the wrapper). This
	 * listener never retries: the agent's fixed selection cannot change, so the
	 * failure is surfaced normally and only the next request benefits.
	 */
	const recordRequestFailure = (payload, config, failure, signal) => {
		try {
			if (failure === null || typeof failure !== "object") return;
			if (isAbortFailure(failure, signal)) return;
			const code = failureCode(failure);
			if (!config.onCodes.includes(code)) return;
			const provider = typeof payload?.provider === "string" ? payload.provider : "";
			if (provider.length === 0) return;
			// The stream wrapper records terminal failures on the route that really
			// failed and remembers the failure object and the request's abort
			// signal. The event payload only names the selected provider, so
			// recording an already handled attempt would penalize the primary for
			// a fallback's failure. Identity, not a time window, tells a duplicate
			// from a new failure: concurrent requests never collide.
			if (failureAlreadySeen(failure, signal)) return;
			noteFailure({ provider, model: "" }, failure, config);
		} catch (error) {
			lastError = { at: now(), message: messageForStorage(error) };
			log(lastError.message);
		}
	};

	const onRequestError = async (payload, next) => {
		const config = configNow();
		// Capture the failure and the request's abort signal before awaiting
		// downstream listeners: they may replace the payload, and the recorder
		// must compare the very object the stream wrapper observed.
		const failure = payload?.failure ?? null;
		const signal = payload?.signal ?? null;
		let downstream;
		try {
			downstream = await next();
		} catch (error) {
			// A downstream listener rejected after the terminal failure. The
			// failure itself is real and must still be recorded before the
			// error propagates to the caller.
			if (config.enabled) recordRequestFailure(payload, config, failure, signal);
			throw error;
		}
		if (!config.enabled) return downstream;
		if (downstream !== null && typeof downstream === "object" && downstream.kind === "retry") return downstream;
		recordRequestFailure(payload, config, failure, signal);
		return downstream;
	};

	const onDisposed = (payload) => {
		const sessionId = payload?.agent?.session?.id;
		if (typeof sessionId === "string" && sessionId.length > 0) states.delete(sessionId);
	};

	const listen = (name, callback, optionsForListener) => {
		try {
			if (typeof ctx?.on !== "function") return;
			const dispose = ctx.on(name, callback, optionsForListener);
			if (typeof dispose === "function") disposers.push(dispose);
		} catch (error) {
			lastError = { at: now(), message: messageForStorage(error) };
		}
	};

	// Restore before any listener can route a request: a provider that was
	// blocked when the previous process exited must be skipped immediately.
	restoreHealth();
	restoreSelections();
	const initialConfig = configNow();
	for (const route of initialConfig.chain) {
		modelInfoFor(ctx, route, modelInfo, modelPending, now(), modelInfoTimeoutMs, schedule);
	}
	listen("llm/stream", onLlmStream, { global: true });
	listen("agent/request-error", onRequestError, { prepend: true });
	listen("agent/disposed", onDisposed, { global: true });

	const getStatus = () => {
		const config = configNow();
		const time = now();
		const chain = lastChain.length > 0 ? lastChain : config.chain;
		return {
			enabled: config.enabled,
			auto: config.chain.length === 0,
			chain: chain.map((route) => ({
				provider: route.provider,
				model: route.model,
				usage: usageIdFor(route, config)
			})),
			balancePolicy: config.balancePolicy,
			allowedProviders: [...config.allowedProviders],
			current: currentRoute === null ? null : {
				provider: currentRoute.provider,
				model: currentRoute.model,
				usage: currentRoute.usage,
				at: new Date(currentRoute.at).toISOString()
			},
			health: [...health.entries()]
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
			persistence: {
				enabled: healthStore !== null,
				restored: persistence.restored,
				restoredAt: persistence.restoredAt === null ? null : new Date(persistence.restoredAt).toISOString(),
				savedAt: healthSavedAt === null ? null : new Date(healthSavedAt).toISOString()
			},
			active: [...states.entries()]
				.filter(([, state]) => state.primary !== null || state.active !== null)
				.map(([sessionId, state]) => ({
					sessionId,
					primary: state.primary ? { provider: state.primary.provider, model: state.primary.model } : null,
					active: state.active ? { provider: state.active.provider, model: state.active.model } : null,
					synced: state.autoRoute !== null,
					reason: state.reason,
					attempts: state.attempts
				})),
			lastDecision: lastDecision === null ? null : {
				...lastDecision,
				at: new Date(lastDecision.at).toISOString()
			},
			lastError
		};
	};

	return {
		dispose() {
			if (disposed) return;
			disposed = true;
			// Waits still in flight (model info, discovery bound) are released with
			// the best answer available so no request hangs on a torn-down plugin;
			// their timers are cleared so nothing fires late, and no health is
			// persisted after dispose.
			for (const release of pendingWaits) {
				try {
					release();
				} catch {
					// best-effort release
				}
			}
			pendingWaits.clear();
			for (const timer of timers) clearTimeout(timer);
			timers.clear();
			healthStore = null;
			discoveryPending = null;
			for (const dispose of disposers.splice(0)) {
				try {
					dispose();
				} catch {
					// best-effort disposal
				}
			}
			states.clear();
			ownSelections.clear();
			health.clear();
			modelInfo.clear();
			modelPending.clear();
		},
		getStatus,
		resetHealth() {
			const hadHealth = health.size > 0;
			health.clear();
			// Do not create a profile file just to say "nothing is blocked": a
			// reset on an empty map has nothing to persist.
			if (hadHealth) persistHealth();
			lastDecision = null;
			lastError = null;
		},
		refresh() {
			if (refreshUsage === null) return Promise.resolve(null);
			return Promise.resolve()
				.then(() => refreshUsage())
				.then((value) => {
					lastError = null;
					return value;
				}, (error) => {
					lastError = { at: now(), message: messageForStorage(error) };
					throw error;
				});
		}
	};
}
