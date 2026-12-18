// @ts-check
/**
 * dsh-multi-provider-usage — provider adapters.
 *
 * Every adapter turns one subscription's vendor API into the same canonical
 * shape, so the host routes and the browser widget never need provider-specific
 * branches:
 *
 *   {
 *     id, name, short,
 *     status: "ok" | "error",
 *     account: { name, ref, id } | null,
 *     plan: { id, name, status, periodStart, periodEnd, totalCredits } | null,
 *     source: string,             // credential ref / auth file / vendor path
 *     requested: string | null,   // for the OpenCode GO integration fallback
 *     fallback: { from, reason, message } | null,
 *     windows: [{
 *       key, labelKey, hintKey, percent, status, resetsAt, windowMs, note
 *     }],
 *     meta: object
 *   }
 *
 * The adapters are dependency-injected (`fetchImpl`, `resolveCredential`,
 * `service`) so the hermetic tests can run them without network or real keys.
 *
 * The implementation lives in ./providers/: the catalogue, the shared parsing
 * and transport plumbing, the registry and one module per vendor adapter. This
 * file keeps the public surface unchanged — every importer still takes all of
 * it from here.
 */

// The generic upstream-HTTP helpers live in opencode-console.js (the module
// both adapters share without an import cycle); they are re-exported here so
// the host and the tests can take every provider helper from one place.
export {
	MAX_RESPONSE_BYTES,
	baseUrlLabel,
	isValidBaseUrl,
	readJsonWithLimit,
	readTextWithLimit,
	summarizeErrorBody
} from "./opencode-console.js";

export {
	PROVIDER_IDS,
	PROVIDERS,
	WINDOW_DEFS,
	canonicalWindowKey,
	isValidApiKeyEnvName,
	providerInfo
} from "./providers/catalog.js";

export {
	ProviderError,
	clampPercent,
	finiteNumber,
	isTransientProviderError,
	makeWindow,
	retryAfterMs,
	redactSecrets,
	toIso,
	withTimeout
} from "./providers/common.js";

export { PROVIDER_READERS } from "./providers/registry.js";

export {
	DEEPSEEK_BALANCE_PATH,
	DEEPSEEK_KNOWN_REFS,
	DEFAULT_DEEPSEEK_API_KEY_ENV,
	DEFAULT_DEEPSEEK_BASE_URL,
	deepseekBalanceUrl,
	normalizeDeepseekAccountBalance,
	normalizeDeepseekBalance,
	readDeepSeek
} from "./providers/deepseek.js";

export {
	DEFAULT_OPENCODE_API_KEY_ENV,
	DEFAULT_OPENCODE_BASE_URL,
	normalizeOpencodeUsage,
	probeOpencodeGo,
	readOpencodeGo
} from "./providers/opencode-go.js";

export {
	DEFAULT_COMMAND_CODE_API_KEY_ENV,
	DEFAULT_COMMAND_CODE_BASE_URL,
	commandCodePlan,
	readCommandCode,
	readCommandCodeAuthFile
} from "./providers/command-code.js";

export {
	DEFAULT_GLM_API_KEY_ENV,
	GLM_BIGMODEL_BASE_URL,
	GLM_KNOWN_REFS,
	GLM_ZAI_BASE_URL,
	glmBaseKind,
	glmBases,
	glmCredentialKind,
	glmEndpointKind,
	glmFailureMessage,
	glmLimits,
	glmMonitorStamp,
	glmQuotaUrl,
	glmRegionHint,
	glmRouteKind,
	glmRouteSignature,
	glmUsageRange,
	glmWallClockMs,
	normalizeGlmUsage,
	pickGlmExpiringResetCard,
	readGlm,
	useGlmResetCard
} from "./providers/glm.js";

export {
	DEFAULT_KIMI_API_KEY_ENV,
	KIMI_HOSTS,
	KIMI_KNOWN_REFS,
	KIMI_REGIONS,
	kimiBaseKind,
	kimiCredentialKind,
	kimiEndpointKind,
	kimiPlanName,
	kimiRegionHint,
	kimiRouteKind,
	kimiRouteSignature,
	kimiUsageUrl,
	normalizeKimiUsage,
	readKimi
} from "./providers/kimi.js";

export {
	DEFAULT_MINIMAX_API_KEY_ENV,
	MINIMAX_HOSTS,
	MINIMAX_KNOWN_REFS,
	MINIMAX_QUOTA_PATHS,
	MINIMAX_REGIONS,
	minimaxBaseKind,
	minimaxCredentialKind,
	minimaxEndpointKind,
	minimaxQuotaUrls,
	minimaxRegionHint,
	minimaxRouteKind,
	minimaxRouteSignature,
	normalizeMinimaxUsage,
	readMinimax
} from "./providers/minimax.js";
