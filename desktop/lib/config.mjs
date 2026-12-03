// @ts-check
/**
 * Desktop settings: a small, explicit schema stored in
 * ~/.dsh-provider-usage/desktop.json.
 *
 * The file is user-editable (that is where `credentials` overrides live), but
 * the HTTP API only accepts the whitelisted, non-secret fields in
 * `applyDesktopSettings`.
 */

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isCredentialRefName } from "../../lib/util.js";
import { desktopConfigPath } from "./paths.mjs";

export const DESKTOP_CONFIG_VERSION = 1;

/** Stable provider ids, kept in sync with lib/providers.js. */
export const DESKTOP_PROVIDER_IDS = ["opencode-go", "command-code", "glm"];

export const DESKTOP_DEFAULTS = Object.freeze({
	version: DESKTOP_CONFIG_VERSION,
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
	// Widget behaviour
	cacheMs: 30000,
	refreshMs: 60000,
	providerOrder: [...DESKTOP_PROVIDER_IDS],
	locale: "auto",
	panelMode: "floating",
	showBalances: true,
	// Non-secret settings only; never returned by /api/settings.
	credentials: {}
});

const BOOLEAN_KEYS = new Set([
	"opencodeGoEnabled",
	"opencodeConsoleEnabled",
	"commandCodeEnabled",
	"glmEnabled",
	"showBalances"
]);

const STRING_KEYS = new Set([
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

function normalizeBaseUrl(value, fallback) {
	const text = normalizeString(value, fallback).replace(/\/+$/, "");
	return text === "" ? fallback : text;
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
	const locale = normalizeString(input.locale, defaults.locale);
	const panelMode = normalizeString(input.panelMode, defaults.panelMode);

	return {
		version: DESKTOP_CONFIG_VERSION,
		opencodeGoEnabled: typeof input.opencodeGoEnabled === "boolean" ? input.opencodeGoEnabled : defaults.opencodeGoEnabled,
		opencodeGoSource: opencodeSource === "opencode-go" ? "opencode-go" : "builtin",
		opencodeGoApiKeyEnv: normalizeString(input.opencodeGoApiKeyEnv, defaults.opencodeGoApiKeyEnv) || defaults.opencodeGoApiKeyEnv,
		opencodeGoBaseUrl: normalizeBaseUrl(input.opencodeGoBaseUrl, defaults.opencodeGoBaseUrl),
		opencodeConsoleEnabled: typeof input.opencodeConsoleEnabled === "boolean" ? input.opencodeConsoleEnabled : defaults.opencodeConsoleEnabled,
		opencodeConsoleApiKeyEnv: normalizeString(input.opencodeConsoleApiKeyEnv, defaults.opencodeConsoleApiKeyEnv) || defaults.opencodeConsoleApiKeyEnv,
		opencodeConsoleBaseUrl: normalizeBaseUrl(input.opencodeConsoleBaseUrl, defaults.opencodeConsoleBaseUrl),
		opencodeConsoleOrgId: normalizeString(input.opencodeConsoleOrgId, defaults.opencodeConsoleOrgId),
		opencodeConsoleAuthFile: normalizeString(input.opencodeConsoleAuthFile, defaults.opencodeConsoleAuthFile),
		opencodeConsoleDbFile: normalizeString(input.opencodeConsoleDbFile, defaults.opencodeConsoleDbFile),
		commandCodeEnabled: typeof input.commandCodeEnabled === "boolean" ? input.commandCodeEnabled : defaults.commandCodeEnabled,
		commandCodeApiKeyEnv: normalizeString(input.commandCodeApiKeyEnv, defaults.commandCodeApiKeyEnv) || defaults.commandCodeApiKeyEnv,
		commandCodeBaseUrl: normalizeBaseUrl(input.commandCodeBaseUrl, defaults.commandCodeBaseUrl),
		commandCodeAuthFile: normalizeString(input.commandCodeAuthFile, defaults.commandCodeAuthFile),
		glmEnabled: typeof input.glmEnabled === "boolean" ? input.glmEnabled : defaults.glmEnabled,
		glmApiKeyEnv: normalizeString(input.glmApiKeyEnv, defaults.glmApiKeyEnv) || defaults.glmApiKeyEnv,
		glmBaseUrl: normalizeString(input.glmBaseUrl, defaults.glmBaseUrl).replace(/\/+$/, ""),
		glmRegion: ["auto", "zai", "bigmodel", "global", "custom"].includes(glmRegion) ? glmRegion : defaults.glmRegion,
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
	try {
		return { config: normalizeDesktopConfig(JSON.parse(text)), file, exists: true, error: null };
	} catch (error) {
		return { config: normalizeDesktopConfig({}), file, exists: true, error: `invalid JSON in ${file}: ${error?.message ?? error}` };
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
