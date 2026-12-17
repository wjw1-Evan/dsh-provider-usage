// @ts-check
/**
 * Desktop settings: a small, explicit schema stored in
 * ~/.dsh-provider-usage/desktop.json.
 *
 * The file holds the panel's settings plus any provider keys entered in
 * Settings; the HTTP API never returns a credential value.
 */

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";
import { GLM_AUTO_REDEEM_BEFORE_OPTIONS, GLM_AUTO_REDEEM_DEFAULT_BEFORE } from "../../lib/glm-auto-redeem.js";
import { KIMI_REGIONS, MINIMAX_REGIONS } from "../../lib/providers.js";
import { isCredentialRefName } from "../../lib/util.js";
import { desktopConfigPath } from "./paths.mjs";

export const DESKTOP_CONFIG_VERSION = 1;

/** Stable provider ids, kept in sync with lib/providers.js. */
export const DESKTOP_PROVIDER_IDS = ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"];

export const DESKTOP_DEFAULTS = Object.freeze({
	version: DESKTOP_CONFIG_VERSION,
	// DeepSeek
	deepseekEnabled: true,
	deepseekApiKeyEnv: "DEEPSEEK_API_KEY",
	deepseekBaseUrl: "",
	// OpenCode GO
	opencodeGoEnabled: true,
	opencodeGoSource: "builtin",
	opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
	opencodeGoBaseUrl: "https://opencode.ai/zen/go",
	opencodeConsoleEnabled: true,
	opencodeConsoleApiKeyEnv: "OPENCODE_CONSOLE_TOKEN",
	opencodeConsoleBaseUrl: "https://opencode.ai",
	opencodeConsoleOrgId: "",
	opencodeConsoleAuthFile: "",
	opencodeConsoleDbFile: "",
	// Command Code
	commandCodeEnabled: true,
	commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
	commandCodeBaseUrl: "https://api.commandcode.ai",
	commandCodeAuthFile: "",
	// GLM
	glmEnabled: true,
	glmApiKeyEnv: "ZAI_API_KEY",
	glmBaseUrl: "",
	glmRegion: "auto",
	// Spend a reset card before it expires. On by default: a card that expires
	// is simply lost, and using one cannot be undone.
	glmResetAutoUse: true,
	glmResetAutoUseBefore: GLM_AUTO_REDEEM_DEFAULT_BEFORE,
	// Kimi Code
	kimiEnabled: true,
	kimiApiKeyEnv: "KIMI_API_KEY",
	kimiBaseUrl: "",
	kimiRegion: "auto",
	// MiniMax
	minimaxEnabled: true,
	minimaxApiKeyEnv: "MINIMAX_API_KEY",
	minimaxBaseUrl: "",
	minimaxRegion: "auto",
	// Widget behaviour
	cacheMs: 30000,
	refreshMs: 60000,
	providerOrder: [...DESKTOP_PROVIDER_IDS],
	locale: "auto",
	panelMode: "floating",
	showBalances: true,
	// Keys entered in Settings; never returned by /api/settings.
	credentials: {}
});

const BOOLEAN_KEYS = new Set([
	"deepseekEnabled",
	"opencodeGoEnabled",
	"opencodeConsoleEnabled",
	"commandCodeEnabled",
	"glmEnabled",
	"glmResetAutoUse",
	"kimiEnabled",
	"minimaxEnabled",
	"showBalances"
]);

const STRING_KEYS = new Set([
	"deepseekApiKeyEnv",
	"deepseekBaseUrl",
	"opencodeGoSource",
	"opencodeGoApiKeyEnv",
	"opencodeGoBaseUrl",
	"opencodeConsoleApiKeyEnv",
	"opencodeConsoleBaseUrl",
	"opencodeConsoleOrgId",
	"opencodeConsoleAuthFile",
	"opencodeConsoleDbFile",
	"commandCodeApiKeyEnv",
	"commandCodeBaseUrl",
	"commandCodeAuthFile",
	"glmApiKeyEnv",
	"glmBaseUrl",
	"glmRegion",
	"glmResetAutoUseBefore",
	"kimiApiKeyEnv",
	"kimiBaseUrl",
	"kimiRegion",
	"minimaxApiKeyEnv",
	"minimaxBaseUrl",
	"minimaxRegion",
	"locale",
	"panelMode"
]);

const NUMBER_KEYS = new Set(["cacheMs", "refreshMs"]);

/** Fields a browser (or the CLI) may change through applyDesktopSettings. */
export const DESKTOP_WRITABLE_KEYS = new Set([
	...BOOLEAN_KEYS,
	...STRING_KEYS,
	...NUMBER_KEYS,
	"providerOrder"
]);

function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeString(value, fallback) {
	return typeof value === "string" ? value.trim() : fallback;
}

/**
 * Environment-variable name that holds a credential. A value that is not a
 * plain identifier is treated as a pasted secret or a typo and dropped.
 * @param {unknown} value
 */
export function isValidApiKeyEnvName(value) {
	return typeof value === "string" && value.length <= 128 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
}

/**
 * Provider base URL: https only (plain http just for loopback development
 * endpoints), and never with embedded credentials, a query, or a fragment.
 * @param {unknown} value
 */
export function isValidBaseUrl(value) {
	if (typeof value !== "string" || value === "" || value.length > 2048) return false;
	let url;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.username !== "" || url.password !== "") return false;
	if (url.search !== "" || url.hash !== "") return false;
	if (url.protocol === "https:") return true;
	return url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]", "::1"].includes(url.hostname);
}

/**
 * Credential / database file: empty (disabled) or an absolute (or ~/) path
 * without control characters. Relative paths would resolve against the
 * server's working directory, which the settings UI cannot show.
 * @param {unknown} value
 */
export function isValidFilePath(value) {
	if (typeof value !== "string") return false;
	if (value === "") return true;
	if (value.length > 4096 || /[\u0000-\u001f\u007f]/.test(value)) return false;
	return value.startsWith("~/") || isAbsolute(value);
}

function normalizeBaseUrl(value, fallback) {
	const text = normalizeString(value, "").replace(/\/+$/, "");
	return isValidBaseUrl(text) ? text : fallback;
}

function normalizeApiKeyEnvName(value, fallback) {
	const text = normalizeString(value, "");
	return isValidApiKeyEnvName(text) ? text : fallback;
}

function normalizeFilePath(value, fallback) {
	const text = normalizeString(value, "");
	return isValidFilePath(text) ? text : fallback;
}

/** Free-form identifier shown in the UI: printable, bounded, single line. */
function normalizeIdentifier(value, fallback) {
	const text = normalizeString(value, "");
	return text.length <= 200 && !/[\u0000-\u001f\u007f]/.test(text) ? text : fallback;
}

function normalizeInteger(value, fallback, min, max) {
	const number = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(number)) return fallback;
	return Math.min(max, Math.max(min, Math.round(number)));
}

function normalizeCredentials(value) {
	/** @type {Record<string, string>} */
	const out = {};
	if (!isRecord(value)) return out;
	for (const [key, raw] of Object.entries(value)) {
		if (!isCredentialRefName(key)) continue;
		if (typeof raw !== "string") continue;
		const text = raw.trim();
		if (text !== "") out[key] = text;
	}
	return out;
}

function normalizeProviderOrder(value) {
	const requested = Array.isArray(value) ? value : [];
	/** @type {string[]} */
	const order = [];
	for (const id of requested) {
		if (typeof id === "string" && DESKTOP_PROVIDER_IDS.includes(id) && !order.includes(id)) order.push(id);
	}
	for (const id of DESKTOP_PROVIDER_IDS) {
		if (!order.includes(id)) order.push(id);
	}
	return order;
}

/**
 * Turn arbitrary JSON into the complete desktop schema. Missing or malformed
 * fields fall back per-field, so one bad value never invalidates the file.
 * @param {unknown} raw
 */
export function normalizeDesktopConfig(raw) {
	const input = isRecord(raw) ? raw : {};
	const defaults = DESKTOP_DEFAULTS;

	const opencodeSource = normalizeString(input.opencodeGoSource, defaults.opencodeGoSource);
	const glmRegion = normalizeString(input.glmRegion, defaults.glmRegion);
	const glmResetAutoUseBefore = normalizeString(input.glmResetAutoUseBefore, defaults.glmResetAutoUseBefore);
	const kimiRegion = normalizeString(input.kimiRegion, defaults.kimiRegion);
	const minimaxRegion = normalizeString(input.minimaxRegion, defaults.minimaxRegion);
	const locale = normalizeString(input.locale, defaults.locale);
	const panelMode = normalizeString(input.panelMode, defaults.panelMode);

	return {
		version: DESKTOP_CONFIG_VERSION,
		deepseekEnabled: typeof input.deepseekEnabled === "boolean" ? input.deepseekEnabled : defaults.deepseekEnabled,
		deepseekApiKeyEnv: normalizeApiKeyEnvName(input.deepseekApiKeyEnv, defaults.deepseekApiKeyEnv),
		deepseekBaseUrl: normalizeBaseUrl(input.deepseekBaseUrl, defaults.deepseekBaseUrl),
		opencodeGoEnabled: typeof input.opencodeGoEnabled === "boolean" ? input.opencodeGoEnabled : defaults.opencodeGoEnabled,
		opencodeGoSource: opencodeSource === "opencode-go" ? "opencode-go" : "builtin",
		opencodeGoApiKeyEnv: normalizeApiKeyEnvName(input.opencodeGoApiKeyEnv, defaults.opencodeGoApiKeyEnv),
		opencodeGoBaseUrl: normalizeBaseUrl(input.opencodeGoBaseUrl, defaults.opencodeGoBaseUrl),
		opencodeConsoleEnabled: typeof input.opencodeConsoleEnabled === "boolean" ? input.opencodeConsoleEnabled : defaults.opencodeConsoleEnabled,
		opencodeConsoleApiKeyEnv: normalizeApiKeyEnvName(input.opencodeConsoleApiKeyEnv, defaults.opencodeConsoleApiKeyEnv),
		opencodeConsoleBaseUrl: normalizeBaseUrl(input.opencodeConsoleBaseUrl, defaults.opencodeConsoleBaseUrl),
		opencodeConsoleOrgId: normalizeIdentifier(input.opencodeConsoleOrgId, defaults.opencodeConsoleOrgId),
		opencodeConsoleAuthFile: normalizeFilePath(input.opencodeConsoleAuthFile, defaults.opencodeConsoleAuthFile),
		opencodeConsoleDbFile: normalizeFilePath(input.opencodeConsoleDbFile, defaults.opencodeConsoleDbFile),
		commandCodeEnabled: typeof input.commandCodeEnabled === "boolean" ? input.commandCodeEnabled : defaults.commandCodeEnabled,
		commandCodeApiKeyEnv: normalizeApiKeyEnvName(input.commandCodeApiKeyEnv, defaults.commandCodeApiKeyEnv),
		commandCodeBaseUrl: normalizeBaseUrl(input.commandCodeBaseUrl, defaults.commandCodeBaseUrl),
		commandCodeAuthFile: normalizeFilePath(input.commandCodeAuthFile, defaults.commandCodeAuthFile),
		glmEnabled: typeof input.glmEnabled === "boolean" ? input.glmEnabled : defaults.glmEnabled,
		glmApiKeyEnv: normalizeApiKeyEnvName(input.glmApiKeyEnv, defaults.glmApiKeyEnv),
		glmBaseUrl: normalizeBaseUrl(input.glmBaseUrl, defaults.glmBaseUrl),
		glmRegion: ["auto", "zai", "bigmodel", "global", "custom"].includes(glmRegion) ? glmRegion : defaults.glmRegion,
		glmResetAutoUse: typeof input.glmResetAutoUse === "boolean" ? input.glmResetAutoUse : defaults.glmResetAutoUse,
		glmResetAutoUseBefore: Object.prototype.hasOwnProperty.call(GLM_AUTO_REDEEM_BEFORE_OPTIONS, glmResetAutoUseBefore)
			? glmResetAutoUseBefore
			: defaults.glmResetAutoUseBefore,
		kimiEnabled: typeof input.kimiEnabled === "boolean" ? input.kimiEnabled : defaults.kimiEnabled,
		kimiApiKeyEnv: normalizeApiKeyEnvName(input.kimiApiKeyEnv, defaults.kimiApiKeyEnv),
		kimiBaseUrl: normalizeBaseUrl(input.kimiBaseUrl, defaults.kimiBaseUrl),
		kimiRegion: KIMI_REGIONS.includes(kimiRegion) ? kimiRegion : defaults.kimiRegion,
		minimaxEnabled: typeof input.minimaxEnabled === "boolean" ? input.minimaxEnabled : defaults.minimaxEnabled,
		minimaxApiKeyEnv: normalizeApiKeyEnvName(input.minimaxApiKeyEnv, defaults.minimaxApiKeyEnv),
		minimaxBaseUrl: normalizeBaseUrl(input.minimaxBaseUrl, defaults.minimaxBaseUrl),
		minimaxRegion: MINIMAX_REGIONS.includes(minimaxRegion) ? minimaxRegion : defaults.minimaxRegion,
		cacheMs: normalizeInteger(input.cacheMs, defaults.cacheMs, 0, 300000),
		refreshMs: normalizeInteger(input.refreshMs, defaults.refreshMs, 15000, 1800000),
		providerOrder: normalizeProviderOrder(input.providerOrder),
		locale: ["auto", "zh", "en"].includes(locale) ? locale : defaults.locale,
		panelMode: panelMode === "desktop" ? "desktop" : "floating",
		showBalances: typeof input.showBalances === "boolean" ? input.showBalances : defaults.showBalances,
		credentials: normalizeCredentials(input.credentials)
	};
}

/**
 * Apply a settings patch. Only whitelisted fields with the correct type are
 * accepted; `credentials` can only be edited in the JSON file (the API never
 * reads or writes secret material).
 * @param {ReturnType<typeof normalizeDesktopConfig>} current
 * @param {unknown} patch
 */
export function applyDesktopSettings(current, patch) {
	const input = isRecord(patch) ? patch : {};
	/** @type {Record<string, unknown>} */
	const merged = { ...current };
	for (const key of DESKTOP_WRITABLE_KEYS) {
		if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
		const value = input[key];
		if (BOOLEAN_KEYS.has(key)) {
			if (typeof value === "boolean") merged[key] = value;
			continue;
		}
		if (NUMBER_KEYS.has(key)) {
			if (typeof value === "number" && Number.isFinite(value)) merged[key] = value;
			continue;
		}
		if (key === "providerOrder") {
			if (Array.isArray(value)) merged[key] = value.filter((id) => typeof id === "string");
			continue;
		}
		if (STRING_KEYS.has(key) && typeof value === "string") merged[key] = value;
	}
	return normalizeDesktopConfig(merged);
}

/** The settings object that is safe to return to the browser. */
export function publicDesktopConfig(config) {
	const { credentials, ...rest } = config;
	return {
		...rest,
		credentialOverrideCount: Object.keys(credentials).length
	};
}

/**
 * desktop.json can hold credentials when the user edits it by hand, so a file
 * created with a wider umask is tightened to 0600 on read (saving already
 * writes that mode). Failures are advisory: permissions never block a read.
 * @param {string} file
 */
function tightenConfigPermissions(file) {
	try {
		if ((statSync(file).mode & 0o077) !== 0) chmodSync(file, 0o600);
	} catch {
		// Ignore: an unreadable mode must not turn into a failed read.
	}
}

/**
 * Read desktop.json. A missing file is a normal first run; a corrupt file is
 * reported but still yields usable defaults.
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function loadDesktopConfig(options = {}) {
	const file = desktopConfigPath(options);
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		if (error?.code === "ENOENT") {
			return { config: normalizeDesktopConfig({}), file, exists: false, error: null };
		}
		return { config: normalizeDesktopConfig({}), file, exists: false, error: `cannot read ${file}: ${error?.message ?? error}` };
	}
	tightenConfigPermissions(file);
	try {
		return { config: normalizeDesktopConfig(JSON.parse(text)), file, exists: true, error: null };
	} catch (error) {
		// V8's message quotes the text around the syntax error, which can be a
		// credential value from desktop.json: keep only the location.
		const message = error instanceof Error ? error.message : String(error);
		const at = /\(line \d+ column \d+\)/.exec(message);
		const where = at === null ? "" : ` (${at[0].slice(1, -1)})`;
		return { config: normalizeDesktopConfig({}), file, exists: true, error: `invalid JSON in ${file}${where}` };
	}
}

/**
 * Write desktop.json atomically with mode 0600. Returns the normalized value
 * that was written, which is what the running server should adopt.
 * @param {unknown} config
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function saveDesktopConfig(config, options = {}) {
	const normalized = normalizeDesktopConfig(config);
	const file = desktopConfigPath(options);
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
	try {
		writeFileSync(temporary, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 });
		chmodSync(temporary, 0o600);
		renameSync(temporary, file);
	} catch (error) {
		rmSync(temporary, { force: true });
		throw error;
	}
	return normalized;
}
