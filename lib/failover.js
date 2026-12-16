/**
 * Provider failover engine: public surface.
 *
 * The implementation lives in ./failover/ and is split by concern: constants,
 * pure route/config helpers, health accounting, stream inspection, candidate
 * selection, model metadata and the engine itself (./failover/install.js).
 *
 * This barrel keeps the module's published surface stable: the plugin, the
 * status payload and the tests import these names from "lib/failover.js" and
 * nothing else changes when a submodule moves.
 *
 * Every module under ./failover/ is deliberately DSH-free (no package imports,
 * only relative siblings), so the whole engine stays testable with a fake ctx.
 */

export {
	AUTH_FAILURE_CODES,
	DEFAULT_FAILOVER_CHAIN,
	DEFAULT_USAGE_ALIASES,
	DISCOVERY_CACHE_MS,
	DISCOVERY_TIMEOUT_MS,
	FAILOVER_DEFAULTS,
	LIVE_SESSION_MS,
	MAX_AUTH_COOLDOWN_MS,
	MAX_CURRENT_SESSIONS,
	MAX_HEALTH_RECORDS,
	MAX_PERSISTED_BLOCK_MS,
	MAX_SAME_ROUTE_RETRIES,
	MODEL_INFO_RETRY_MS,
	MODEL_INFO_TTL_MS,
	SAME_ROUTE_RETRY_CODES,
	isAuthFailureCode,
	isSameRouteRetryCode,
	sameRouteRetryDelay,
} from "./failover/constants.js";

export {
	autoChainFor,
	describeModel,
	isFreeModel,
	normalizeAllowedProviders,
	normalizeFailoverConfig,
	providerAllowed,
	routeKey,
	sameRoute,
	usageProviderFor,
} from "./failover/routes.js";

export {
	attemptIsEmpty,
	redactSecrets,
	streamChunkHasVisibleContent,
	streamHasVisibleContent,
	streamRecordHasVisibleContent,
} from "./failover/stream.js";

export { installFailover } from "./failover/install.js";
