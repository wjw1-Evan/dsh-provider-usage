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

export const FAILOVER_DEFAULTS = Object.freeze({
	enabled: true,
	// An empty chain means "discover one automatically". A non-empty chain is
	// only used by tests or a programmatic caller; the plugin exposes no UI.
	chain: Object.freeze([]),
	switchAtPercent: 100,
	cooldownMs: 30 * 60_000,
	authCooldownMs: 24 * 60 * 60_000,
	maxAttempts: 3,
	requireEmptyAttempt: true,
	onCodes: Object.freeze(["QUOTA", "ACCOUNT_QUOTA", "INVALID_CREDENTIAL"]),
	usageAliases: DEFAULT_USAGE_ALIASES,
	proactive: true,
	usageMaxAgeMs: 10 * 60_000,
	usageRefreshMinMs: 60_000,
	strikeResetMs: 24 * 60 * 60_000,
	balancePolicy: "never",
	opencodeExtraUsage: false,
	probeTtlMs: 2 * 60_000
});

const MAX_COOLDOWN_MS = 6 * 60 * 60_000;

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
 * Turn the plugin's flat config into the small, typed shape used here.
 * Missing or malformed fields always fall back to the documented defaults.
 */
export function normalizeFailoverConfig(own = {}) {
	const source = own !== null && typeof own === "object" ? own : {};
	const balancePolicy = source.failoverBalancePolicy === "when-all-blocked"
		? "when-all-blocked"
		: "never";
	return {
		enabled: booleanOr(source.failoverEnabled, FAILOVER_DEFAULTS.enabled),
		chain: normalizeChain(source.failoverChain, []),
		switchAtPercent: finiteNumber(source.failoverSwitchAtPercent, FAILOVER_DEFAULTS.switchAtPercent, 1, 100),
		cooldownMs: finiteNumber(source.failoverCooldownMs, FAILOVER_DEFAULTS.cooldownMs, 0, 24 * 60 * 60_000),
		authCooldownMs: finiteNumber(source.failoverAuthCooldownMs, FAILOVER_DEFAULTS.authCooldownMs, 0, 7 * 24 * 60 * 60_000),
		maxAttempts: Math.floor(finiteNumber(source.failoverMaxAttempts, FAILOVER_DEFAULTS.maxAttempts, 0, 5)),
		requireEmptyAttempt: booleanOr(source.failoverRequireEmptyAttempt, FAILOVER_DEFAULTS.requireEmptyAttempt),
		onCodes: normalizeCodes(source.failoverOnCodes),
		usageAliases: normalizeAliases(source.failoverUsageAliases),
		proactive: booleanOr(source.failoverProactive, FAILOVER_DEFAULTS.proactive),
		usageMaxAgeMs: finiteNumber(source.failoverUsageMaxAgeMs, FAILOVER_DEFAULTS.usageMaxAgeMs, 0, 24 * 60 * 60_000),
		usageRefreshMinMs: finiteNumber(source.failoverRefreshMinIntervalMs, FAILOVER_DEFAULTS.usageRefreshMinMs, 0, 60 * 60_000),
		strikeResetMs: finiteNumber(source.failoverStrikeResetMs, FAILOVER_DEFAULTS.strikeResetMs, 0, 7 * 24 * 60 * 60_000),
		balancePolicy,
		opencodeExtraUsage: booleanOr(source.failoverOpencodeExtraUsage, FAILOVER_DEFAULTS.opencodeExtraUsage),
		probeTtlMs: finiteNumber(source.failoverProbeTtlMs, FAILOVER_DEFAULTS.probeTtlMs, 0, 30 * 60_000)
	};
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
 * the GLM plan) can never recover. Everything else is ranked by model affinity
 * first and provider order second; the result is capped to keep one failure
 * from walking an unbounded catalog.
 */
export function autoChainFor(routes, resolved, config = {}) {
	const aliases = config.usageAliases ?? DEFAULT_USAGE_ALIASES;
	const provider = typeof resolved?.provider === "string" ? resolved.provider : "";
	const primaryUsage = usageProviderFor(provider, aliases);
	const primary = describeModel(resolved?.model);
	const seen = new Set();
	const ranked = [];
	for (const route of Array.isArray(routes) ? routes : []) {
		if (route === null || typeof route !== "object") continue;
		const candidateProvider = typeof route.provider === "string" ? route.provider.trim() : "";
		const candidateModel = typeof route.model === "string" ? route.model.trim() : "";
		if (candidateProvider.length === 0 || candidateModel.length === 0) continue;
		if (candidateProvider === provider) continue;
		if (usageProviderFor(candidateProvider, aliases) === primaryUsage) continue;
		const key = `${candidateProvider}::${candidateModel}`;
		if (seen.has(key)) continue;
		seen.add(key);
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
		|| left.key.localeCompare(right.key));
	return ranked.slice(0, 4).map((entry) => entry.route);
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
 * The latest future reset among exhausted subscription windows. MCP tool
 * windows are excluded: they do not gate model requests.
 */
function subscriptionState(provider, config, now) {
	if (provider === null || typeof provider !== "object") return null;
	if (provider.status !== "ok" && provider.status !== "exceeded") return null;
	const windows = Array.isArray(provider.windows) ? provider.windows : [];
	let exceeded = false;
	let reset = null;
	for (const window of windows) {
		if (window === null || typeof window !== "object") continue;
		if (typeof window.key === "string" && window.key.startsWith("mcp")) continue;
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
	const provider = snapshotProvider(fresh.snapshot, usageIdFor(route, config));
	const state = subscriptionState(provider, config, now);
	return state === null ? null : { kind: "subscription", until: state.until };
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
		if (!routes.some((entry) => sameRoute(entry, route))) routes.push(route);
	};
	// A resolved route equal to the active fallback means the user selected it
	// (or the persisted request header replayed it). Keep it sticky until it is
	// blocked, instead of bouncing straight back to the primary.
	if (state.active && sameRoute(resolved, state.active)) {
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
function routeSelectable(route, resolved, infoCache, needs) {
	const key = routeKey(route);
	if (!infoCache.has(key)) return true;
	const info = infoCache.get(key);
	if (info === null) return sameRoute(route, resolved);
	return routeFits(info, needs);
}

function selectCandidate(state, resolved, config, snapshot, now, health, needs, infoCache, chain = config.chain, tried = state.tried) {
	const routes = routeSequence(state, resolved, config, chain);
	for (const route of routes) {
		if (tried.has(routeKey(route))) continue;
		if (!routeSelectable(route, resolved, infoCache, needs)) continue;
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
		if (!routeSelectable(route, resolved, infoCache, needs)) continue;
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

/** Resolve one route's metadata; failures are cached as null for this call. */
function modelInfoFor(ctx, route, cache, pending) {
	const key = routeKey(route);
	if (cache.has(key)) return Promise.resolve(cache.get(key));
	const running = pending.get(key);
	if (running !== undefined) return running;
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
			cache.set(key, value);
			return value;
		})
		.catch(() => null)
		.finally(() => pending.delete(key));
	pending.set(key, promise);
	return promise;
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
function dispatchOptionsFor(options, route, cache) {
	const next = { ...options, provider: route.provider, model: route.model };
	if (options.reasoningEffort !== undefined
		&& !reasoningEffortSupported(cache.get(routeKey(route)), options.reasoningEffort)) {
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

/**
 * Install failover listeners on the root context.
 *
 * @param {any} ctx
 * @param {{
 *   readConfig?: () => any,
 *   getUsageSnapshot?: () => any,
 *   refreshUsage?: () => any,
 *   logger?: any,
 *   now?: () => number
 * }} options
 */
export function installFailover(ctx, options = {}) {
	const readConfig = typeof options.readConfig === "function" ? options.readConfig : () => ({});
	const getUsageSnapshot = typeof options.getUsageSnapshot === "function" ? options.getUsageSnapshot : () => null;
	const refreshUsage = typeof options.refreshUsage === "function" ? options.refreshUsage : null;
	const logger = options.logger ?? ctx?.logger;
	const now = typeof options.now === "function" ? options.now : Date.now;

	/** @type {Map<string, any>} */
	const states = new Map();
	/** @type {Map<string, any>} */
	const health = new Map();
	const modelInfo = new Map();
	const modelPending = new Map();
	const disposers = [];
	let disposed = false;
	let lastDecision = null;
	let lastError = null;
	let lastUsageRefreshAt = 0;
	// Catalog discovery is cached: a request must not enumerate every provider
	// and model on each turn. The per-request chain is frozen after discovery.
	let discoveredRoutes = { at: 0, routes: [] };
	let discoveryPending = null;
	let lastChain = [];
	// The last foreground route dispatched. Background requests (session title,
	// compaction) must not make the widget's "current provider" jump around.
	let currentRoute = null;
	const MAX_STATES = 500;

	const configNow = () => {
		try {
			return normalizeFailoverConfig(readConfig() ?? {});
		} catch {
			return normalizeFailoverConfig({});
		}
	};

	const log = (message) => {
		try {
			if (typeof logger?.warn === "function") logger.warn(`dsh-multi-provider-usage: failover: ${message}`);
		} catch {
			// logging is best-effort
		}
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

	const newState = () => ({
		primary: null,
		active: null,
		activeBalance: false,
		reason: null,
		tried: new Set(),
		attempts: 0
	});

	const stateFor = (sessionId) => {
		if (typeof sessionId !== "string" || sessionId.length === 0) return newState();
		let state = states.get(sessionId);
		if (state === undefined) {
			if (states.size >= MAX_STATES) {
				const oldest = states.keys().next().value;
				if (oldest !== undefined) states.delete(oldest);
			}
			state = newState();
			states.set(sessionId, state);
		}
		return state;
	};

	/**
	 * Keep the session's selected route as the primary. A resolved route equal
	 * to the active fallback stays sticky: it is either a deliberate user choice
	 * or the request header replaying the route this plugin already selected.
	 * Treating that replay as a new primary would prevent recovery to the
	 * original route after its quota resets.
	 */
	const observeResolved = (state, resolved) => {
		if (state.primary === null) {
			state.primary = resolved;
			return;
		}
		if (state.active !== null && sameRoute(resolved, state.active)) return;
		if (!sameRoute(resolved, state.primary)) {
			state.primary = resolved;
			state.active = null;
			state.activeBalance = false;
			state.reason = "user";
		}
	};

	const claimProbe = (route, config) => {
		const record = health.get(usageIdFor(route, config));
		if (record === undefined) return;
		const time = now();
		if (record.blockedUntil > time || record.probeUntil > time) return;
		record.probeUntil = time + config.probeTtlMs;
	};

	const noteFailure = (route, failure, config) => {
		const usageId = usageIdFor(route, config);
		if (usageId.length === 0) return;
		const time = now();
		const previous = health.get(usageId);
		const withinStrikeWindow = previous !== undefined
			&& typeof previous.lastFailureAt === "number"
			&& time - previous.lastFailureAt < config.strikeResetMs;
		const strikes = withinStrikeWindow ? Math.min(10, (previous.strikes ?? 0) + 1) : 1;
		const exponent = Math.min(3, Math.max(0, strikes - 1));
		let until = time + Math.min(MAX_COOLDOWN_MS, config.cooldownMs * (2 ** exponent));
		const retryAfter = typeof failure?.providerRetryAfterMs === "number" && Number.isFinite(failure.providerRetryAfterMs)
			? failure.providerRetryAfterMs
			: 0;
		if (retryAfter > 0) until = Math.max(until, time + retryAfter);
		if (failureCode(failure) === "INVALID_CREDENTIAL") {
			until = Math.max(until, time + config.authCooldownMs);
		}
		const fresh = freshSnapshot(getUsageSnapshot(), config, time);
		if (fresh !== null) {
			const snapshot = subscriptionState(snapshotProvider(fresh.snapshot, usageId), config, time);
			if (snapshot !== null) until = Math.max(until, snapshot.until);
		}
		health.set(usageId, {
			blockedUntil: until,
			probeUntil: 0,
			code: typeof failure?.code === "string" ? failure.code : "UNKNOWN",
			source: "error",
			strikes,
			lastFailureAt: time,
			message: truncate(failure?.message)
		});
	};

	const noteSuccess = (route, config) => {
		if (!route) return;
		const usageId = usageIdFor(route, config);
		if (usageId.length > 0) health.delete(usageId);
	};

	const maybeRefreshUsage = (config) => {
		if (!config.proactive || refreshUsage === null) return;
		const time = now();
		const snapshot = getUsageSnapshot();
		const at = snapshotAt(snapshot);
		if (at !== null && time - at <= config.usageMaxAgeMs) return;
		if (time - lastUsageRefreshAt < config.usageRefreshMinMs) return;
		lastUsageRefreshAt = time;
		try {
			Promise.resolve(refreshUsage()).catch((error) => {
				lastError = { at: now(), message: truncate(error instanceof Error ? error.message : String(error)) };
			});
		} catch (error) {
			lastError = { at: time, message: truncate(error instanceof Error ? error.message : String(error)) };
		}
	};

	const llmService = () => {
		try {
			return ctx?.llm ?? (typeof ctx?.get === "function" ? ctx.get("llm") : null);
		} catch {
			return null;
		}
	};

	const discoverRoutes = async () => {
		const time = now();
		if (time - discoveredRoutes.at < 30_000) return discoveredRoutes.routes;
		if (discoveryPending !== null) return discoveryPending;
		discoveryPending = (async () => {
			const llm = llmService();
			if (!llm || typeof llm.listProviders !== "function" || typeof llm.listModels !== "function") {
				discoveredRoutes = { at: now(), routes: [] };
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
			const routes = lists.flatMap((entry) => entry.status === "fulfilled" ? entry.value : []);
			discoveredRoutes = { at: now(), routes };
			return routes;
		})().catch(() => {
			discoveredRoutes = { at: now(), routes: [] };
			return [];
		}).finally(() => {
			discoveryPending = null;
		});
		return discoveryPending;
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
		return llm.stream(dispatchOptionsFor(request, route, modelInfo));
	};

	/**
	 * Transport-level failover. Visible chunks stream through immediately; a
	 * terminal failure is held only while the attempt is still empty, so a
	 * response that the user may already have seen is never discarded.
	 */
	async function* failoverStream(request, next, config) {
		const sessionId = typeof request.sessionId === "string" ? request.sessionId : null;
		const state = stateFor(sessionId);
		const resolved = { provider: request.provider, model: request.model };
		observeResolved(state, resolved);
		// Retry progress is per request, not per session: the session-title
		// request and the main step can run at the same time and share one
		// session id. A shared counter made concurrent requests consume each
		// other's switch budget.
		const tried = new Set();
		let attempts = 0;
		maybeRefreshUsage(config);

		// Freeze one chain per request: a retry must not re-rank candidates and
		// oscillate, and a second failure should continue down the same list.
		const chain = await effectiveChain(config, resolved);
		lastChain = chain;
		const candidates = [resolved, ...chain];
		for (const route of candidates) modelInfoFor(ctx, route, modelInfo, modelPending);
		await Promise.allSettled(candidates.map((route) => modelInfoFor(ctx, route, modelInfo, modelPending)));

		const needs = messagesNeed(request.messages);
		const snapshot = getUsageSnapshot();
		let wanted = selectCandidate(state, resolved, config, snapshot, now(), health, needs, modelInfo, chain, tried);
		if (wanted === null) {
			state.reason = "exhausted";
			yield* next();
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
			}
			state.active = route;
			state.activeBalance = wanted.balance === true;
			state.reason = wanted.balance ? "balance" : "proactive";
		}
		rememberCurrent(route, request, config);
		claimProbe(route, config);

		let dispatchIndex = 0;
		while (true) {
			claimProbe(route, config);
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
				if (visible) throw thrown;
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
				for (const item of buffered) yield item;
				yield finish;
				return;
			}
			const code = failureCode(failure);
			if (visible) {
				if (config.onCodes.includes(code)) noteFailure(route, failure, config);
				yield finish;
				return;
			}
			if (!config.onCodes.includes(code) || attempts >= config.maxAttempts) {
				for (const item of buffered) yield item;
				yield finish;
				return;
			}

			noteFailure(route, failure, config);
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
				for (const item of buffered) yield item;
				yield finish;
				return;
			}
			const nextRoute = nextWanted.route;
			const reasonText = code === "INVALID_CREDENTIAL"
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
	 * Record failures that happen before the stream exists (for example a
	 * credential rejection during prepareCall). This listener never retries:
	 * the agent's fixed selection cannot change, so the failure is surfaced
	 * normally and only the next request benefits from the health record.
	 */
	const onRequestError = async (payload, next) => {
		const config = configNow();
		const downstream = await next();
		if (!config.enabled) return downstream;
		if (downstream !== null && typeof downstream === "object" && downstream.kind === "retry") return downstream;
		try {
			const failure = payload?.failure;
			if (failure === null || typeof failure !== "object") return downstream;
			if (isAbortFailure(failure, payload?.signal)) return downstream;
			const code = failureCode(failure);
			if (!config.onCodes.includes(code)) return downstream;
			const provider = typeof payload?.provider === "string" ? payload.provider : "";
			if (provider.length === 0) return downstream;
			const usageId = usageProviderFor(provider, config.usageAliases);
			const record = health.get(usageId);
			// The transport listener already recorded its own terminal failure;
			// don't double-count the same attempt.
			if (record !== undefined && now() - record.lastFailureAt < 2_000) return downstream;
			noteFailure({ provider, model: "" }, failure, config);
		} catch (error) {
			lastError = { at: now(), message: truncate(error instanceof Error ? error.message : String(error)) };
			log(lastError.message);
		}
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
			lastError = { at: now(), message: truncate(error instanceof Error ? error.message : String(error)) };
		}
	};

	const initialConfig = configNow();
	for (const route of initialConfig.chain) modelInfoFor(ctx, route, modelInfo, modelPending);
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
			current: currentRoute === null ? null : {
				provider: currentRoute.provider,
				model: currentRoute.model,
				usage: currentRoute.usage,
				at: new Date(currentRoute.at).toISOString()
			},
			health: [...health.entries()]
				.sort(([left], [right]) => left.localeCompare(right))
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
			active: [...states.entries()]
				.filter(([, state]) => state.primary !== null || state.active !== null)
				.map(([sessionId, state]) => ({
					sessionId,
					primary: state.primary ? { provider: state.primary.provider, model: state.primary.model } : null,
					active: state.active ? { provider: state.active.provider, model: state.active.model } : null,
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
			for (const dispose of disposers.splice(0)) {
				try {
					dispose();
				} catch {
					// best-effort disposal
				}
			}
			states.clear();
			health.clear();
			modelInfo.clear();
			modelPending.clear();
		},
		getStatus,
		resetHealth() {
			health.clear();
			lastDecision = null;
			lastError = null;
		},
		refresh() {
			if (refreshUsage === null) return Promise.resolve(null);
			return Promise.resolve().then(() => refreshUsage());
		}
	};
}
