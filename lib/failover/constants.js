/**
 * Failover constants: defaults, caps, TTLs and the authentication failure family.
 *
 * These values are the engine's published contract (the status payload, the
 * docs and the UI all cite them), so they live in one module instead of being
 * scattered through the state machine. `cachedModelInfo` sits here too: it is
 * the only reader of the two model-metadata TTLs.
 *
 * Like every module under lib/failover/, this one uses no DSH package and
 * imports nothing outside this directory: the engine must stay testable with
 * a tiny fake context.
 */

/** Default route order. All ids are validated against the installed model list. */
export const DEFAULT_FAILOVER_CHAIN = Object.freeze([
	Object.freeze({ provider: "opencode-go", model: "deepseek-v4.1-flash" }),
	Object.freeze({ provider: "command-code", model: "deepseek/deepseek-v4.1-flash" }),
	Object.freeze({ provider: "zai-coding-cn", model: "glm-5.3-flash" }),
	Object.freeze({ provider: "zai-coding-cn", model: "glm-5.4" })
]);

/**
 * Usage-provider aliases for the model routes shipped by the plugin. Each
 * vendor's gateways share one subscription: zai / zai-coding-cn / bigmodel all
 * drain the GLM plan, minimax / minimax-cn the MiniMax one.
 */
export const DEFAULT_USAGE_ALIASES = Object.freeze({
	"opencode-go": "opencode-go",
	"command-code": "command-code",
	// The pi-ai provider key used by this installation omits the hyphen; it
	// bills the same Command Code subscription.
	"commandcode": "command-code",
	// Canonical adapter route for the first-party DeepSeek account; the
	// endpoint map covers it too, this is the offline fallback.
	"deepseek-official": "deepseek-account",
	"zai-coding-cn": "glm",
	"zai": "glm",
	"bigmodel": "glm",
	"glm": "glm",
	"kimi-coding": "kimi",
	"kimi": "kimi",
	"minimax-cn": "minimax",
	"minimax": "minimax"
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

/**
 * Failure codes another subscription can usually recover from: the provider
 * was rate limited, answered 5xx, timed out, or the transport broke. They are
 * not subscription-exhausted facts, so they get a short cooldown instead of the
 * full one.
 */
export const TRANSIENT_FAILURE_CODES = Object.freeze([
	"RATE_LIMIT",
	"SERVER",
	"TIMEOUT",
	"TRANSPORT",
	// The model backend answered "temporarily unavailable": another route can
	// serve the same request, so it is retried like a 5xx instead of surfacing.
	"MODEL_BACKEND_ERROR"
]);
const TRANSIENT_FAILURE_CODE_SET = new Set(TRANSIENT_FAILURE_CODES);

/** Whether a failure is a transient provider/transport problem. */
export function isTransientFailureCode(code) {
	return TRANSIENT_FAILURE_CODE_SET.has(String(code ?? "").toUpperCase());
}

/**
 * Failure codes that are retried on the same route before failover switches.
 *
 * A switch changes provider/model, which throws away the upstream prompt
 * cache and makes the next request pay for the whole prompt again. A
 * transient failure (429, 5xx, timeout, broken transport, a temporarily
 * unavailable model backend) is usually gone after a short wait, so the same
 * route is tried once more first. An empty answer is included: it says
 * nothing about the subscription, and one retry often returns a real answer.
 */
export const SAME_ROUTE_RETRY_CODES = Object.freeze([
	...TRANSIENT_FAILURE_CODES,
	"EMPTY_RESPONSE"
]);
const SAME_ROUTE_RETRY_CODE_SET = new Set(SAME_ROUTE_RETRY_CODES);

/** Whether a failure should be retried on the same route before switching. */
export function isSameRouteRetryCode(code) {
	return SAME_ROUTE_RETRY_CODE_SET.has(String(code ?? "").toUpperCase());
}

/** Hard cap for the configurable same-route retry count. */
export const MAX_SAME_ROUTE_RETRIES = 3;

/**
 * Failure codes worth one route change, but not a provider cooldown: a
 * degenerate empty answer, a request that overflowed this model's context, or
 * a route the adapter cannot serve say nothing about the subscription's
 * health. Blocking the provider would punish it for the next request.
 */
export const NON_BLOCKING_FAILURE_CODES = Object.freeze([
	"EMPTY_RESPONSE",
	"CONTEXT_WINDOW_EXCEEDED",
	"NO_ADAPTER",
	"UNKNOWN_MODEL"
]);
const NON_BLOCKING_FAILURE_CODE_SET = new Set(NON_BLOCKING_FAILURE_CODES);

/** Whether a switchable failure must not write a health record. */
export function isNonBlockingFailureCode(code) {
	return NON_BLOCKING_FAILURE_CODE_SET.has(String(code ?? "").toUpperCase());
}

/**
 * Failure codes that may describe one model's own usage limit (a free tier is
 * the common case) rather than the subscription's. When another model of the
 * same subscription can take over, these block the route for a while instead
 * of the whole provider; with no alternative the provider is blocked as usual.
 */
export const MODEL_LIMIT_CODES = Object.freeze(["RATE_LIMIT", "QUOTA"]);
const MODEL_LIMIT_CODE_SET = new Set(MODEL_LIMIT_CODES);

/** Whether a model's own usage limit may explain this failure. */
export function isModelLimitCode(code) {
	return MODEL_LIMIT_CODE_SET.has(String(code ?? "").toUpperCase());
}

/** Short cooldown for a transient failure (429 / 5xx / timeout / transport). */
export const TRANSIENT_COOLDOWN_MS = 60_000;

/**
 * How long a session that is not streaming still counts as "in use" for the
 * current-route markers. Long enough to cover tool execution between steps,
 * short enough that an abandoned conversation stops claiming a provider.
 */
export const LIVE_SESSION_MS = 5 * 60_000;

/** Cap on the per-session current routes carried by the status payload. */
export const MAX_CURRENT_SESSIONS = 8;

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
	// Same-route retries before switching: one retry is enough for a blip and
	// keeps the prompt cache; a repeated failure switches as before.
	retrySameRoute: 1,
	retryDelayMs: 400,
	retryMaxDelayMs: 5_000,
	onCodes: Object.freeze([
		"QUOTA",
		"ACCOUNT_QUOTA",
		...AUTH_FAILURE_CODES,
		...TRANSIENT_FAILURE_CODES,
		...NON_BLOCKING_FAILURE_CODES
	]),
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

export const MAX_COOLDOWN_MS = 6 * 60 * 60_000;

/**
 * Upper bound for a free model's route-level limit. The free tier is a bonus,
 * not the subscription: blocking it for hours would lose a quota that may
 * already have reset. An explicit upstream retry-after may still extend it.
 */
export const MAX_ROUTE_COOLDOWN_MS = 60 * 60_000;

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

/**
 * Delay before retrying one route after a retryable empty failure, or null
 * when the failure should switch instead.
 *
 * The base delay doubles per retry; an explicit upstream retry-after wins when
 * it is longer. A retry-after beyond the cap is not waited out: blocking the
 * request for a long time is worse than one switch, and the health record
 * written on the switch already respects the header.
 *
 * @param {string} code
 * @param {any} failure
 * @param {number} retries - retries already spent on this request
 * @param {any} [config]
 * @returns {number | null}
 */
export function sameRouteRetryDelay(code, failure, retries, config = {}) {
	if (!isSameRouteRetryCode(code)) return null;
	const limit = Math.max(0, Math.floor(
		typeof config?.retrySameRoute === "number" ? config.retrySameRoute : FAILOVER_DEFAULTS.retrySameRoute
	));
	if (!(retries < limit)) return null;
	const base = Math.max(0, typeof config?.retryDelayMs === "number" ? config.retryDelayMs : FAILOVER_DEFAULTS.retryDelayMs);
	const cap = Math.max(base, typeof config?.retryMaxDelayMs === "number" ? config.retryMaxDelayMs : FAILOVER_DEFAULTS.retryMaxDelayMs);
	const retryAfter = typeof failure?.providerRetryAfterMs === "number" && Number.isFinite(failure.providerRetryAfterMs)
		? Math.max(0, failure.providerRetryAfterMs)
		: 0;
	const delay = Math.max(base * (2 ** Math.min(retries, 4)), retryAfter);
	return delay > cap ? null : delay;
}

export function cachedModelInfo(cache, key, time) {
	const entry = cache.get(key);
	if (entry === undefined) return undefined;
	const ttl = entry.info === null ? MODEL_INFO_RETRY_MS : MODEL_INFO_TTL_MS;
	if (time - entry.at >= ttl) {
		cache.delete(key);
		return undefined;
	}
	return entry.info;
}
