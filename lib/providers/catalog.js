// @ts-check
/**
 * dsh-multi-provider-usage — provider catalogue.
 *
 * The stable provider ids, their display metadata and the plan-window
 * definitions every adapter shares (`WINDOW_DEFS`, `canonicalWindowKey`).
 * Split out of lib/providers.js; behaviour is unchanged.
 */

import { isCredentialRefName } from "../util.js";
/**
 * Whether `value` is a usable credential ref / API-key environment variable
 * name (the rule the host applies to `apiKeyEnv` settings): an ASCII identifier
 * that starts with a letter or underscore.
 *
 * @param {unknown} value
 * @returns {value is string}
 */
export function isValidApiKeyEnvName(value) {
	return isCredentialRefName(value);
}

// ── provider catalogue ─────────────────────────────────────────────────────

/** Stable provider ids, in display order. */
export const PROVIDER_IDS = ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"];

/** Display metadata for the widget tabs and the settings page. */
export const PROVIDERS = [
	{ id: "deepseek", name: "DeepSeek", short: "DS", order: 0 },
	{ id: "opencode-go", name: "OpenCode GO", short: "GO", order: 1 },
	{ id: "command-code", name: "Command Code", short: "CC", order: 2 },
	{ id: "glm", name: "GLM Code Plan", short: "GLM", order: 3 },
	{ id: "kimi", name: "Kimi Code", short: "K", order: 4 },
	{ id: "minimax", name: "MiniMax Coding Plan", short: "MM", order: 5 }
];

/** One provider's display metadata by id. */
export function providerInfo(id) {
	return PROVIDERS.find((provider) => provider.id === id) ?? { id, name: id, short: id.toUpperCase(), order: 99 };
}

/**
 * The plan windows each provider can expose. `windowMs` is the window LENGTH
 * used by the client's time bar; adapters may override it (Command Code's
 * monthly window is the real billing period).
 */
export const WINDOW_DEFS = {
	rolling: { labelKey: "window.five-hour", hintKey: "window.five-hour.hint", windowMs: 5 * 3600e3 },
	"five-hour": { labelKey: "window.five-hour", hintKey: "window.five-hour.hint", windowMs: 5 * 3600e3 },
	weekly: { labelKey: "window.weekly", hintKey: null, windowMs: 7 * 86400e3 },
	monthly: { labelKey: "window.monthly", hintKey: null, windowMs: 30 * 86400e3 },
	mcp: { labelKey: "window.mcp", hintKey: "window.mcp.hint", windowMs: null },
	token: { labelKey: "window.token", hintKey: null, windowMs: null },
	other: { labelKey: "window.other", hintKey: null, windowMs: null }
};

/** Canonical window key for the alias spellings vendors use. */
export function canonicalWindowKey(key) {
	if (key === "fiveHour" || key === "five-hour") return "five-hour";
	return key;
}
