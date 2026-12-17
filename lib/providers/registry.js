// @ts-check
/**
 * dsh-multi-provider-usage — adapter registry.
 *
 * Data-driven map of provider id → adapter entry point, so callers can
 * dispatch generically instead of branching on the provider id.
 * Split out of lib/providers.js; behaviour is unchanged.
 */

import { readCommandCode } from "./command-code.js";
import { readDeepSeek } from "./deepseek.js";
import { readGlm } from "./glm.js";
import { readKimi } from "./kimi.js";
import { readMinimax } from "./minimax.js";
import { readOpencodeGo } from "./opencode-go.js";
// ── adapter registry ───────────────────────────────────────────────────────

/**
 * Data-driven map of provider id → adapter entry point. Mirrors the host's
 * `PROVIDER_REGISTRY` so callers can dispatch generically instead of
 * branching on the provider id. Each adapter keeps its own option shape; this
 * table only removes the id-based dispatch boilerplate.
 */
export const PROVIDER_READERS = Object.freeze({
	deepseek: readDeepSeek,
	"opencode-go": readOpencodeGo,
	"command-code": readCommandCode,
	glm: readGlm,
	kimi: readKimi,
	minimax: readMinimax
});
