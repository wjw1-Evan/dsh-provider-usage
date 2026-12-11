// @ts-check
/**
 * dsh-multi-provider-usage — GLM Code Plan adapter (Z.ai / BigModel).
 *
 * Reads the GLM Coding Plan quota, subscription-period usage detail,
 * subscription and reset cards, trying the international and the China host in
 * turn.
 * Split out of lib/providers.js; behaviour is unchanged.
 */

// The implementation lives in ./glm/ and is split by concern: constants, the
// base-URL/route helpers, region hints, the failure message, quota payload
// parsing, the monitor usage detail, the account extras and the reader.

export {
	DEFAULT_GLM_API_KEY_ENV,
	GLM_BIGMODEL_BASE_URL,
	GLM_KNOWN_REFS,
	GLM_ZAI_BASE_URL,
} from "./glm/constants.js";

export {
	glmBaseKind,
	glmBases,
	glmEndpointKind,
	glmQuotaUrl,
	glmRouteKind,
} from "./glm/bases.js";

export {
	glmCredentialKind,
	glmRegionHint,
	glmRouteSignature,
} from "./glm/regions.js";

export { glmFailureMessage } from "./glm/messages.js";

export { glmLimits, normalizeGlmUsage } from "./glm/limits.js";

export { glmMonitorStamp, glmUsageRange, glmWallClockMs } from "./glm/monitor.js";

export { pickGlmExpiringResetCard, readGlmSubscription, useGlmResetCard } from "./glm/account.js";

export { readGlm } from "./glm/read.js";
