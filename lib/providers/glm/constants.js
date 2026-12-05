// @ts-check
/**
 * GLM Code Plan constants: the default credential ref, both public hosts and
 * the credential refs that unambiguously belong to one region.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

// ── GLM Code Plan (Z.ai / BigModel) ────────────────────────────────────────

export const DEFAULT_GLM_API_KEY_ENV = "ZAI_API_KEY";
export const GLM_ZAI_BASE_URL = "https://api.z.ai";
export const GLM_BIGMODEL_BASE_URL = "https://open.bigmodel.cn";
export const GLM_KNOWN_REFS = [
	"ZAI_CODING_CN_API_KEY",
	"ZAI_API_KEY",
	"ZHIPU_API_KEY",
	"GLM_API_KEY",
	"BIGMODEL_API_KEY"
];
