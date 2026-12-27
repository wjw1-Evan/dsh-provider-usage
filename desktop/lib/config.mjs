// @ts-check
/**
 * Desktop settings: a small, explicit schema stored in
 * ~/.dsh-provider-usage/desktop.json.
 *
 * The file holds the panel's settings, a Keychain reference and legacy keys; the HTTP API never returns a credential value.
 *
 * Where a credential may go is closed by default: a provider reads its key
 * from one of its own variable names (or a name with the vendor's prefix),
 * sends it to one of the vendor's official hosts, and reads credential files
 * only from their default locations. `customEndpoints: true` in the file —
 * hand-edited, never accepted through the API — widens all three for users
 * who run a proxy or keep their own variable names.
 */

import { chmodSync, copyFileSync, readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import { GLM_AUTO_REDEEM_BEFORE_OPTIONS, GLM_AUTO_REDEEM_DEFAULT_BEFORE } from "../../lib/glm-auto-redeem.js";
import {
	DEFAULT_COMMAND_CODE_BASE_URL,
	DEFAULT_DEEPSEEK_BASE_URL,
	DEFAULT_OPENCODE_BASE_URL,
	DEEPSEEK_KNOWN_REFS,
	GLM_BIGMODEL_BASE_URL,
	GLM_KNOWN_REFS,
	GLM_ZAI_BASE_URL,
	KIMI_HOSTS,
	KIMI_KNOWN_REFS,
	KIMI_REGIONS,
	MINIMAX_HOSTS,
	MINIMAX_KNOWN_REFS,
	MINIMAX_REGIONS
} from "../../lib/providers.js";
import { ACCOUNT_VENDORS, accountFamily, EXTRA_KEY_REFS, matchesAccountReference } from "../../lib/providers/accounts.js";
import { normalizeExtraAccounts } from "../../lib/providers/extra-usage.js";
import { writePrivateFileSync } from "./atomic-write.mjs";
import { desktopConfigPath } from "./paths.mjs";

export const DESKTOP_CONFIG_VERSION = 2;

/** Stable provider ids, kept in sync with lib/providers.js. */
export const DESKTOP_PROVIDER_IDS = ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"];

export const DESKTOP_DEFAULTS = Object.freeze({
	version: DESKTOP_CONFIG_VERSION,
	// Hand-edit only (never settable through the API): allow provider base
	// URLs outside the vendor's official hosts, credential names outside the
	// vendor's documented ones, and non-default credential/database files.
	customEndpoints: false,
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
	// Spending a reset card cannot be undone. Require a saved opt-in.
	glmResetAutoUse: false,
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
	// Low-balance tone, in the plan's currency unit (5 / 1 are the historic
	// fixed values; the DSH widget has the same settings).
	lowBalanceWarn: 5,
	lowBalanceCritical: 1,
	providerOrder: [...DESKTOP_PROVIDER_IDS],
	locale: "auto",
	panelMode: "floating",
	showBalances: true,
	accountAliases: {},
	environmentAccounts: {},
	extraAccounts: normalizeExtraAccounts(undefined),
	// Legacy keys and the Keychain reference are private to the server.
	keychainId: "",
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

const NUMBER_KEYS = new Set(["cacheMs", "refreshMs", "lowBalanceWarn", "lowBalanceCritical"]);

/** Ranges the numeric settings are clamped into (file) and checked against (API). */
const NUMBER_RANGES = {
	cacheMs: [0, 300000],
	refreshMs: [15000, 1800000],
	// A balance threshold: any non-negative amount, no practical upper bound.
	lowBalanceWarn: [0, 1000000],
	lowBalanceCritical: [0, 1000000]
};

/** Closed sets for the free-looking string settings. */
const CHOICE_KEYS = {
	opencodeGoSource: ["builtin", "opencode-go"],
	glmRegion: ["auto", "zai", "bigmodel", "global", "custom"],
	kimiRegion: KIMI_REGIONS,
	minimaxRegion: MINIMAX_REGIONS,
	locale: ["auto", "zh", "en"],
	panelMode: ["floating", "desktop"]
};

/** Fields a browser (or the CLI) may change through applyDesktopSettings. */
export const DESKTOP_WRITABLE_KEYS = new Set([
	...BOOLEAN_KEYS,
	...STRING_KEYS,
	...NUMBER_KEYS,
	"providerOrder"
]);

/**
 * The official API origins each provider's reader may send a credential to.
 * A base URL on one of these origins is accepted without any opt-in; any
 * other host needs `customEndpoints: true` in desktop.json (see below).
 */
const VENDOR_HOSTS = Object.freeze({
	deepseek: [DEFAULT_DEEPSEEK_BASE_URL],
	"opencode-go": [DEFAULT_OPENCODE_BASE_URL],
	"opencode-console": [DEFAULT_OPENCODE_BASE_URL],
	"command-code": [DEFAULT_COMMAND_CODE_BASE_URL],
	glm: [GLM_ZAI_BASE_URL, GLM_BIGMODEL_BASE_URL],
	kimi: [KIMI_HOSTS.intl, KIMI_HOSTS.cn],
	minimax: [MINIMAX_HOSTS.intl, MINIMAX_HOSTS.cn]
});

/** Environment-variable names each provider's reader is documented to read. */
const VENDOR_REFS = Object.freeze({
	deepseek: DEEPSEEK_KNOWN_REFS,
	"opencode-go": ["OPENCODE_GO_API_KEY", "OPENCODE_API_KEY"],
	"opencode-console": ["OPENCODE_CONSOLE_TOKEN"],
	"command-code": [DESKTOP_DEFAULTS.commandCodeApiKeyEnv],
	glm: GLM_KNOWN_REFS,
	kimi: KIMI_KNOWN_REFS,
	minimax: MINIMAX_KNOWN_REFS
});

/**
 * Prefixes a renamed credential variable may carry. A name that starts with
 * the vendor's own prefix (`KIMI_WORK_KEY`, `ZAI_TEAM_TOKEN`) is still
 * obviously that vendor's; anything else (`AWS_SECRET_ACCESS_KEY`) is not a
 * provider credential and must not be read as one.
 */
const VENDOR_REF_PREFIXES = Object.freeze({
	deepseek: ["DEEPSEEK_"],
	"opencode-go": ["OPENCODE_"],
	"opencode-console": ["OPENCODE_"],
	"command-code": ["COMMANDCODE_", "COMMAND_CODE_"],
	glm: ["ZAI_", "GLM_", "ZHIPU_", "BIGMODEL_"],
	kimi: ["KIMI_", "MOONSHOT_"],
	minimax: ["MINIMAX_"]
});

const VENDOR_LABELS = Object.freeze({
	deepseek: "DeepSeek",
	"opencode-go": "OpenCode GO",
	"opencode-console": "OpenCode console",
	"command-code": "Command Code",
	glm: "GLM",
	kimi: "Kimi Code",
	minimax: "MiniMax"
});

/** Settings field → the vendor whose reader consumes it. */
const BASE_URL_FIELDS = Object.freeze({
	deepseekBaseUrl: "deepseek",
	opencodeGoBaseUrl: "opencode-go",
	opencodeConsoleBaseUrl: "opencode-console",
	commandCodeBaseUrl: "command-code",
	glmBaseUrl: "glm",
	kimiBaseUrl: "kimi",
	minimaxBaseUrl: "minimax"
});
const API_KEY_ENV_FIELDS = Object.freeze({
	deepseekApiKeyEnv: "deepseek",
	opencodeGoApiKeyEnv: "opencode-go",
	opencodeConsoleApiKeyEnv: "opencode-console",
	commandCodeApiKeyEnv: "command-code",
	glmApiKeyEnv: "glm",
	kimiApiKeyEnv: "kimi",
	minimaxApiKeyEnv: "minimax"
});
const FILE_PATH_FIELDS = Object.freeze(["opencodeConsoleAuthFile", "opencodeConsoleDbFile", "commandCodeAuthFile"]);

const CUSTOM_ENDPOINTS_HINT = 'set "customEndpoints": true in desktop.json to use another host, variable or file';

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
 * True when `value` names an environment variable that this vendor's reader
 * is documented to read, or one that carries the vendor's own prefix.
 * @param {string} vendor
 * @param {unknown} value
 */
export function isAllowedApiKeyEnvName(vendor, value) {
	if (!isValidApiKeyEnvName(value)) return false;
	const known = VENDOR_REFS[vendor] ?? [];
	if (known.includes(value)) return true;
	return (VENDOR_REF_PREFIXES[vendor] ?? []).some((prefix) => value.startsWith(prefix) && value.length > prefix.length);
}

/** True when some provider's reader may read a credential from `value`. @param {unknown} value */
export function isProviderCredentialRefName(value) {
	return Object.keys(VENDOR_REFS).some((vendor) => isAllowedApiKeyEnvName(vendor, value));
}

/**
 * True when `value` is an https URL on one of the vendor's official origins.
 * The path is the reader's business (it appends its own), the host is not.
 * @param {string} vendor
 * @param {unknown} value
 */
export function isOfficialBaseUrl(vendor, value) {
	if (typeof value !== "string" || value === "") return false;
	let url;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	if (url.protocol !== "https:") return false;
	if (url.username !== "" || url.password !== "") return false;
	return (VENDOR_HOSTS[vendor] ?? []).some((official) => new URL(official).origin === url.origin);
}

/** The hosts a base URL setting accepts without the custom-endpoints opt-in. @param {string} field */
export function officialHostsFor(field) {
	const vendor = BASE_URL_FIELDS[field];
	if (vendor === undefined) return [];
	return (VENDOR_HOSTS[vendor] ?? []).map((official) => new URL(official).origin);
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

function normalizeApiKeyEnvName(value, fallback, vendor, customEndpoints) {
	const text = normalizeString(value, "");
	if (!isValidApiKeyEnvName(text) || VAULT_REF.test(text)) return fallback;
	// Only the vendor's own variable names, unless the file opted into custom
	// endpoints: a bearer-token holder must not turn another program's secret
	// into a provider credential.
	return customEndpoints || isAllowedApiKeyEnvName(vendor, text) ? text : fallback;
}

function normalizeBaseUrlSetting(value, fallback, vendor, customEndpoints) {
	const text = normalizeString(value, "").replace(/\/+$/, "");
	if (!isValidBaseUrl(text)) return fallback;
	if (customEndpoints || isOfficialBaseUrl(vendor, text)) return text;
	return fallback;
}

function normalizeFilePath(value, fallback, customEndpoints) {
	const text = normalizeString(value, "");
	// Empty means the provider's default location; any other file needs the
	// opt-in, so the settings API cannot point a reader at an arbitrary file.
	if (!isValidFilePath(text)) return fallback;
	return text === "" || customEndpoints ? text : fallback;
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

const ENVIRONMENT_FAMILIES = [...new Set([...DESKTOP_PROVIDER_IDS, "opencode-console", ...ACCOUNT_VENDORS.map(accountFamily)])];

// These references are generated by the desktop server. A generic settings
// edit must never turn another account's Keychain key into a provider key.
const VAULT_REF = /^DSH_QUOTA_([A-Z][A-Z0-9_]*)_KEY_[0-9A-F]{32}$/;
export function isVaultRef(ref) {
	return VAULT_REF.test(ref);
}

export function desktopAccounts(value) {
	const extra = normalizeExtraAccounts(value);
	const seen = new Set();
	for (const row of extra.accounts) {
		// Region changes keep the variable name chosen at setup. Do not
		// resolve a different region's key or cross a product boundary.
		const valid = matchesAccountReference(row.vendor, row.ref) || Object.entries(EXTRA_KEY_REFS)
			.some(([vendor, refs]) => accountFamily(vendor) === accountFamily(row.vendor) && refs.includes(row.ref));
		if (!valid || seen.has(row.ref)) {
			throw new Error("Invalid account reference");
		}
		seen.add(row.ref);
	}
	return extra;
}

function readDesktopAccounts(value) {
	try { return desktopAccounts(value); }
	catch { return normalizeExtraAccounts(undefined); }
}

function normalizeCredentials(value) {
	/** @type {Record<string, string>} */
	const out = {};
	if (!isRecord(value)) return out;
	for (const [key, raw] of Object.entries(value)) {
		// Keys under names no provider reads could never be resolved; dropping
		// them keeps the file free of secrets the panel has no use for.
		if (!isProviderCredentialRefName(key) && !VAULT_REF.test(key)) continue;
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
	const customEndpoints = input.customEndpoints === true;

	return {
		version: DESKTOP_CONFIG_VERSION,
		customEndpoints,
		deepseekEnabled: typeof input.deepseekEnabled === "boolean" ? input.deepseekEnabled : defaults.deepseekEnabled,
		deepseekApiKeyEnv: normalizeApiKeyEnvName(input.deepseekApiKeyEnv, defaults.deepseekApiKeyEnv, "deepseek", customEndpoints),
		deepseekBaseUrl: normalizeBaseUrlSetting(input.deepseekBaseUrl, defaults.deepseekBaseUrl, "deepseek", customEndpoints),
		opencodeGoEnabled: typeof input.opencodeGoEnabled === "boolean" ? input.opencodeGoEnabled : defaults.opencodeGoEnabled,
		opencodeGoSource: opencodeSource === "opencode-go" ? "opencode-go" : "builtin",
		opencodeGoApiKeyEnv: normalizeApiKeyEnvName(input.opencodeGoApiKeyEnv, defaults.opencodeGoApiKeyEnv, "opencode-go", customEndpoints),
		opencodeGoBaseUrl: normalizeBaseUrlSetting(input.opencodeGoBaseUrl, defaults.opencodeGoBaseUrl, "opencode-go", customEndpoints),
		opencodeConsoleEnabled: typeof input.opencodeConsoleEnabled === "boolean" ? input.opencodeConsoleEnabled : defaults.opencodeConsoleEnabled,
		opencodeConsoleApiKeyEnv: normalizeApiKeyEnvName(input.opencodeConsoleApiKeyEnv, defaults.opencodeConsoleApiKeyEnv, "opencode-console", customEndpoints),
		opencodeConsoleBaseUrl: normalizeBaseUrlSetting(input.opencodeConsoleBaseUrl, defaults.opencodeConsoleBaseUrl, "opencode-console", customEndpoints),
		opencodeConsoleOrgId: normalizeIdentifier(input.opencodeConsoleOrgId, defaults.opencodeConsoleOrgId),
		opencodeConsoleAuthFile: normalizeFilePath(input.opencodeConsoleAuthFile, defaults.opencodeConsoleAuthFile, customEndpoints),
		opencodeConsoleDbFile: normalizeFilePath(input.opencodeConsoleDbFile, defaults.opencodeConsoleDbFile, customEndpoints),
		commandCodeEnabled: typeof input.commandCodeEnabled === "boolean" ? input.commandCodeEnabled : defaults.commandCodeEnabled,
		commandCodeApiKeyEnv: normalizeApiKeyEnvName(input.commandCodeApiKeyEnv, defaults.commandCodeApiKeyEnv, "command-code", customEndpoints),
		commandCodeBaseUrl: normalizeBaseUrlSetting(input.commandCodeBaseUrl, defaults.commandCodeBaseUrl, "command-code", customEndpoints),
		commandCodeAuthFile: normalizeFilePath(input.commandCodeAuthFile, defaults.commandCodeAuthFile, customEndpoints),
		glmEnabled: typeof input.glmEnabled === "boolean" ? input.glmEnabled : defaults.glmEnabled,
		glmApiKeyEnv: normalizeApiKeyEnvName(input.glmApiKeyEnv, defaults.glmApiKeyEnv, "glm", customEndpoints),
		glmBaseUrl: normalizeBaseUrlSetting(input.glmBaseUrl, defaults.glmBaseUrl, "glm", customEndpoints),
		glmRegion: ["auto", "zai", "bigmodel", "global", "custom"].includes(glmRegion) ? glmRegion : defaults.glmRegion,
		glmResetAutoUse: typeof input.glmResetAutoUse === "boolean" ? input.glmResetAutoUse : defaults.glmResetAutoUse,
		glmResetAutoUseBefore: Object.prototype.hasOwnProperty.call(GLM_AUTO_REDEEM_BEFORE_OPTIONS, glmResetAutoUseBefore)
			? glmResetAutoUseBefore
			: defaults.glmResetAutoUseBefore,
		kimiEnabled: typeof input.kimiEnabled === "boolean" ? input.kimiEnabled : defaults.kimiEnabled,
		kimiApiKeyEnv: normalizeApiKeyEnvName(input.kimiApiKeyEnv, defaults.kimiApiKeyEnv, "kimi", customEndpoints),
		kimiBaseUrl: normalizeBaseUrlSetting(input.kimiBaseUrl, defaults.kimiBaseUrl, "kimi", customEndpoints),
		kimiRegion: KIMI_REGIONS.includes(kimiRegion) ? kimiRegion : defaults.kimiRegion,
		minimaxEnabled: typeof input.minimaxEnabled === "boolean" ? input.minimaxEnabled : defaults.minimaxEnabled,
		minimaxApiKeyEnv: normalizeApiKeyEnvName(input.minimaxApiKeyEnv, defaults.minimaxApiKeyEnv, "minimax", customEndpoints),
		minimaxBaseUrl: normalizeBaseUrlSetting(input.minimaxBaseUrl, defaults.minimaxBaseUrl, "minimax", customEndpoints),
		minimaxRegion: MINIMAX_REGIONS.includes(minimaxRegion) ? minimaxRegion : defaults.minimaxRegion,
		cacheMs: normalizeInteger(input.cacheMs, defaults.cacheMs, ...NUMBER_RANGES.cacheMs),
		refreshMs: normalizeInteger(input.refreshMs, defaults.refreshMs, ...NUMBER_RANGES.refreshMs),
		lowBalanceWarn: normalizeInteger(input.lowBalanceWarn, defaults.lowBalanceWarn, ...NUMBER_RANGES.lowBalanceWarn),
		// Never above the amber threshold: red must be at least as strict.
		lowBalanceCritical: Math.min(
			normalizeInteger(input.lowBalanceCritical, defaults.lowBalanceCritical, ...NUMBER_RANGES.lowBalanceCritical),
			normalizeInteger(input.lowBalanceWarn, defaults.lowBalanceWarn, ...NUMBER_RANGES.lowBalanceWarn)
		),
		providerOrder: normalizeProviderOrder(input.providerOrder),
		locale: ["auto", "zh", "en"].includes(locale) ? locale : defaults.locale,
		panelMode: panelMode === "desktop" ? "desktop" : "floating",
		showBalances: typeof input.showBalances === "boolean" ? input.showBalances : defaults.showBalances,
		keychainId: typeof input.keychainId === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.keychainId)
			? input.keychainId : "",
		// Explicit removal (false) or a primary environment account retained
		// alongside a manually added second account (true).
		environmentAccounts: Object.fromEntries(ENVIRONMENT_FAMILIES
			.filter(id => typeof input.environmentAccounts?.[id] === "boolean")
			.map(id => [id, input.environmentAccounts[id]])),
		accountAliases: Object.fromEntries([...DESKTOP_PROVIDER_IDS, "opencode-console"]
			.filter(id => typeof input.accountAliases?.[id] === "string" && /^[A-Z0-9][A-Z0-9_]{0,31}$/.test(input.accountAliases[id]))
			.map(id => [id, input.accountAliases[id]])),
		extraAccounts: readDesktopAccounts(input.extraAccounts),
		credentials: normalizeCredentials(input.credentials)
	};
}

/** A settings patch value the API refuses, naming the field and the rule. */
export class DesktopSettingsError extends Error {
	/**
	 * @param {string} field
	 * @param {string} message
	 */
	constructor(field, message) {
		super(message);
		this.name = "DesktopSettingsError";
		this.code = "invalid-setting";
		this.field = field;
	}
}

/**
 * Check one settings-patch value against its rule. The file loader is
 * forgiving (a bad value falls back per field); the API is not: a patch that
 * would be silently changed is refused, so the UI can show which field is
 * wrong instead of reporting "saved" for a value that never landed.
 * @param {string} key
 * @param {unknown} value
 * @param {boolean} customEndpoints
 */
function assertSettingValue(key, value, customEndpoints) {
	if (BOOLEAN_KEYS.has(key)) {
		if (typeof value !== "boolean") throw new DesktopSettingsError(key, `${key} must be a boolean`);
		return;
	}
	if (NUMBER_KEYS.has(key)) {
		const [min, max] = NUMBER_RANGES[key];
		if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
			throw new DesktopSettingsError(key, `${key} must be a number of milliseconds between ${min} and ${max}`);
		}
		return;
	}
	if (key === "providerOrder") {
		if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) {
			throw new DesktopSettingsError(key, "providerOrder must be an array of provider ids");
		}
		return;
	}
	if (typeof value !== "string") throw new DesktopSettingsError(key, `${key} must be a string`);
	if (Object.prototype.hasOwnProperty.call(CHOICE_KEYS, key)) {
		const choices = CHOICE_KEYS[key];
		if (!choices.includes(value)) {
			throw new DesktopSettingsError(key, `${key} must be one of: ${choices.join(", ")}`);
		}
		return;
	}
	if (key === "glmResetAutoUseBefore") {
		const choices = Object.keys(GLM_AUTO_REDEEM_BEFORE_OPTIONS);
		if (!Object.prototype.hasOwnProperty.call(GLM_AUTO_REDEEM_BEFORE_OPTIONS, value)) {
			throw new DesktopSettingsError(key, `${key} must be one of: ${choices.join(", ")}`);
		}
		return;
	}
	if (Object.prototype.hasOwnProperty.call(API_KEY_ENV_FIELDS, key)) {
		const vendor = API_KEY_ENV_FIELDS[key];
		if (customEndpoints ? !isValidApiKeyEnvName(value) : !isAllowedApiKeyEnvName(vendor, value)) {
			const prefixes = VENDOR_REF_PREFIXES[vendor].map((prefix) => prefix + "*").join(" or ");
			throw new DesktopSettingsError(key, `${key} must be one of the ${VENDOR_LABELS[vendor]} variable names (${VENDOR_REFS[vendor].join(", ")}) or start with ${prefixes}; ${CUSTOM_ENDPOINTS_HINT}`);
		}
		return;
	}
	if (Object.prototype.hasOwnProperty.call(BASE_URL_FIELDS, key)) {
		const vendor = BASE_URL_FIELDS[key];
		if (!isValidBaseUrl(value) || (!customEndpoints && !isOfficialBaseUrl(vendor, value))) {
			throw new DesktopSettingsError(key, `${key} must be empty or an https URL on ${officialHostsFor(key).join(" or ")}; ${CUSTOM_ENDPOINTS_HINT}`);
		}
		return;
	}
	if (FILE_PATH_FIELDS.includes(key)) {
		if (!isValidFilePath(value) || (!customEndpoints && value !== "")) {
			throw new DesktopSettingsError(key, `${key} must be empty (the ${VENDOR_LABELS[key.startsWith("commandCode") ? "command-code" : "opencode-console"]} default location); ${CUSTOM_ENDPOINTS_HINT}`);
		}
		return;
	}
	if (key === "opencodeConsoleOrgId") {
		const text = value.trim();
		if (text.length > 200 || /[\u0000-\u001f\u007f]/.test(text)) {
			throw new DesktopSettingsError(key, "opencodeConsoleOrgId must be a single line of at most 200 characters");
		}
	}
}

/**
 * Apply a settings patch. Only whitelisted fields are accepted and every
 * value is checked against its rule first (DesktopSettingsError names the
 * field), so the whole patch is either applied or refused; `credentials` and
 * `customEndpoints` can only be edited in the JSON file (the API never reads
 * or writes secret material, and cannot widen where a credential may go).
 * @param {ReturnType<typeof normalizeDesktopConfig>} current
 * @param {unknown} patch
 */
export function applyDesktopSettings(current, patch) {
	const input = isRecord(patch) ? patch : {};
	const customEndpoints = current.customEndpoints === true;
	for (const key of Object.keys(input)) {
		if (!DESKTOP_WRITABLE_KEYS.has(key)) continue;
		assertSettingValue(key, input[key], customEndpoints);
	}
	/** @type {Record<string, unknown>} */
	const merged = { ...current };
	for (const key of DESKTOP_WRITABLE_KEYS) {
		if (Object.prototype.hasOwnProperty.call(input, key)) merged[key] = input[key];
	}
	return normalizeDesktopConfig(merged);
}

/** The settings object that is safe to return to the browser. */
export function publicDesktopConfig(config) {
	const { credentials, keychainId, ...rest } = config;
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
 * reported but still yields usable defaults. Values the schema refuses for
 * safety reasons (a credential name or host outside the vendor's own without
 * `customEndpoints`) are reported as warnings, so the settings page can say
 * why a hand-edited value is not in effect.
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function loadDesktopConfig(options = {}) {
	const file = desktopConfigPath(options);
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		if (error?.code === "ENOENT") {
			return { config: normalizeDesktopConfig({}), file, exists: false, error: null, warnings: [] };
		}
		return { config: normalizeDesktopConfig({}), file, exists: false, error: `cannot read ${file}: ${error?.message ?? error}`, warnings: [] };
	}
	tightenConfigPermissions(file);
	try {
		const raw = JSON.parse(text);
		const config = normalizeDesktopConfig(raw);
		return { config, file, exists: true, error: null, warnings: ignoredSettingWarnings(raw, config) };
	} catch (error) {
		// V8's message quotes the text around the syntax error, which can be a
		// credential value from desktop.json: keep only the location.
		const message = error instanceof Error ? error.message : String(error);
		const at = /\(line \d+ column \d+\)/.exec(message);
		const where = at === null ? "" : ` (${at[0].slice(1, -1)})`;
		return { config: normalizeDesktopConfig({}), file, exists: true, error: `invalid JSON in ${file}${where}`, warnings: [] };
	}
}

/**
 * Settings that were well-formed but outside what the schema accepts without
 * `customEndpoints: true`, and therefore fell back to their default.
 * @param {unknown} raw the parsed desktop.json
 * @param {ReturnType<typeof normalizeDesktopConfig>} config
 * @returns {string[]}
 */
function ignoredSettingWarnings(raw, config) {
	if (!isRecord(raw)) return [];
	/** @type {string[]} */
	const warnings = [];
	try { desktopAccounts(raw.extraAccounts); }
	catch { warnings.push("extraAccounts was ignored: invalid account list or credential reference."); }
	for (const [field, vendor] of Object.entries(API_KEY_ENV_FIELDS)) {
		const value = raw[field];
		if (typeof value !== "string") continue;
		const text = value.trim();
		if (text !== "" && isValidApiKeyEnvName(text) && !isAllowedApiKeyEnvName(vendor, text) && config[field] !== text) {
			warnings.push(`${field} was ignored: "${text}" is not a ${VENDOR_LABELS[vendor]} variable name; ${CUSTOM_ENDPOINTS_HINT}`);
		}
	}
	for (const field of Object.keys(BASE_URL_FIELDS)) {
		const value = raw[field];
		if (typeof value !== "string") continue;
		const text = value.trim().replace(/\/+$/, "");
		if (text !== "" && isValidBaseUrl(text) && config[field] !== text) {
			warnings.push(`${field} was ignored: "${text}" is not an official host; ${CUSTOM_ENDPOINTS_HINT}`);
		}
	}
	for (const field of FILE_PATH_FIELDS) {
		const value = raw[field];
		if (typeof value !== "string") continue;
		if (value.trim() !== "" && isValidFilePath(value.trim()) && config[field] === "") {
			warnings.push(`${field} was ignored: "${value.trim()}" is not the default location; ${CUSTOM_ENDPOINTS_HINT}`);
		}
	}
	return warnings;
}

/**
 * Write desktop.json atomically with mode 0600. Returns the normalized value
 * that was written, which is what the running server should adopt. A file
 * that is being replaced but cannot be parsed is kept as desktop.json.bak:
 * it may hold keys the panel could not load, and a save from the settings
 * page must not be the thing that destroys them.
 * @param {unknown} config
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function saveDesktopConfig(config, options = {}) {
	const normalized = normalizeDesktopConfig(config);
	const file = desktopConfigPath(options);
	try {
		const previous = readFileSync(file, "utf8");
		try {
			JSON.parse(previous);
		} catch {
			// It can hold keys entered in Settings: keep it private.
			copyFileSync(file, `${file}.bak`);
			chmodSync(`${file}.bak`, 0o600);
		}
	} catch {
		// No file yet (or unreadable): nothing to preserve.
	}
	writePrivateFileSync(file, `${JSON.stringify(normalized, null, 2)}\n`);
	return normalized;
}
