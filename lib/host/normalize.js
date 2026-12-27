// @ts-check
/**
 * dsh-multi-provider-usage - host half: the settings schema (Config) and the
 * value normalizers. Split out of lib/index.js; behaviour is unchanged.
 */

import z from "@deepseek-ai/schemastery";
import { GLM_AUTO_REDEEM_BEFORE_OPTIONS, GLM_AUTO_REDEEM_DEFAULT_BEFORE, glmAutoRedeemBeforeMs } from "../glm-auto-redeem.js";
import {
	DEFAULT_COMMAND_CODE_API_KEY_ENV,
	DEFAULT_COMMAND_CODE_BASE_URL,
	DEFAULT_DEEPSEEK_API_KEY_ENV,
	DEFAULT_GLM_API_KEY_ENV,
	DEFAULT_KIMI_API_KEY_ENV,
	DEFAULT_MINIMAX_API_KEY_ENV,
	DEFAULT_OPENCODE_API_KEY_ENV,
	DEFAULT_OPENCODE_BASE_URL,
	KIMI_REGIONS,
	MINIMAX_REGIONS,
	PROVIDER_IDS
} from "../providers.js";
import {
	DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV,
	DEFAULT_OPENCODE_CONSOLE_BASE_URL
} from "../opencode-console.js";
import { DEFAULT_CACHE_MS, live } from "./common.js";

/** Allowed values for the GLM region field. */
export const GLM_REGIONS = ["auto", "zai", "bigmodel", "custom"];
/** Allowed leads for the automatic use of a GLM reset card. */
export const GLM_RESET_AUTO_USE_LEADS = Object.keys(GLM_AUTO_REDEEM_BEFORE_OPTIONS);
/** Allowed OpenCode GO quota sources. */
export const OPENCODE_GO_SOURCES = ["opencode-go", "builtin"];
// The two-host vendors' region values belong to their adapters (the desktop
// panel validates against the same lists) and are re-exported for parity.
export { KIMI_REGIONS, MINIMAX_REGIONS };

/**
 * Settings schema for this plugin's namespace.
 *
 * The loader consumes `Config` directly (DSH 2.x removed
 * `ctx.settings.register`). All fields are volatile so the auto-generated
 * Settings page can edit them live. The API keys themselves are credential
 * refs (`role("credential-ref")`), never values.
 */
export const Config = z.object({
	deepseekEnabled: live(z.boolean().default(true)),
	deepseekApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_DEEPSEEK_API_KEY_ENV)),
	deepseekBaseUrl: live(z.string().default("")).description(
		"Optional DeepSeek API base override (for example https://api.deepseek.com); empty uses the official host."
	),

	opencodeGoEnabled: live(z.boolean().default(true)),
	opencodeGoSource: live(z.union([
		z.const("opencode-go"),
		z.const("builtin")
	]).default("opencode-go").description(
		"OpenCode GO quota source: \"opencode-go\" follows the dsh-opencode-go active account and falls back to the built-in endpoint; \"builtin\" always uses apiKeyEnv/baseUrl."
	)),
	opencodeGoApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_OPENCODE_API_KEY_ENV)),
	opencodeGoBaseUrl: live(z.string().default(DEFAULT_OPENCODE_BASE_URL)),
	opencodeConsoleEnabled: live(z.boolean().default(true)),
	opencodeConsoleApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV)),
	opencodeConsoleOrgId: live(z.string().default("")),
	opencodeConsoleAuthFile: live(z.string().default("")).description(
		"Optional OpenCode CLI auth.json path; empty auto-discovers auth.json and opencode.db."
	),
	opencodeConsoleDbFile: live(z.string().default("")).description(
		"Optional OpenCode opencode.db path; empty derives it from auth.json or the default data dir."
	),
	opencodeConsoleBaseUrl: live(z.string().default(DEFAULT_OPENCODE_CONSOLE_BASE_URL)),

	commandCodeEnabled: live(z.boolean().default(true)),
	commandCodeApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_COMMAND_CODE_API_KEY_ENV)),
	commandCodeBaseUrl: live(z.string().default(DEFAULT_COMMAND_CODE_BASE_URL)),
	commandCodeAuthFile: live(z.string().default("")).description(
		"Optional Command Code CLI auth file; empty means ~/.commandcode/auth.json."
	),

	glmEnabled: live(z.boolean().default(true)),
	glmApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_GLM_API_KEY_ENV).description(
		"GLM credential ref. Only a non-default value pins the account; otherwise the credential of the configured GLM model route answers first, then ZAI_CODING_CN_API_KEY / ZAI_API_KEY / ZHIPU_API_KEY / GLM_API_KEY / BIGMODEL_API_KEY."
	)),
	glmBaseUrl: live(z.string().default("")).description(
		"Optional GLM API base override (for example https://api.z.ai); empty uses the region setting."
	),
	glmRegion: live(z.union([
		z.const("auto"),
		z.const("zai"),
		z.const("bigmodel"),
		z.const("custom")
	]).default("auto").description(
		"GLM region: auto probes the host of the GLM model route configured in Models first (zai-coding-cn → open.bigmodel.cn, zai → api.z.ai), then the other; zai/bigmodel pin one host; custom uses glmBaseUrl."
	)),
	// Spending a reset card is irreversible. Require an explicit opt-in.
	glmResetAutoUse: live(z.boolean().default(false)).description(
		"Spend a GLM reset card automatically before it expires: the card that expires first, at most one per check. Off by default. Spending a card cannot be undone."
	),
	glmResetAutoUseBefore: live(z.union([
		z.const("5m"),
		z.const("1h"),
		z.const("6h"),
		z.const("24h"),
		z.const("72h")
	]).default(GLM_AUTO_REDEEM_DEFAULT_BEFORE).description(
		"How long before a GLM reset card expires it is spent automatically (5m, 1h, 6h, 24h or 72h). A short lead keeps the card's value for later but needs the machine awake at the end; a long one is safer to sleep through."
	)),

	kimiEnabled: live(z.boolean().default(true)),
	kimiApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_KIMI_API_KEY_ENV).description(
		"Kimi Code credential ref. Only a non-default value pins the account; otherwise the credential of the configured Kimi model route answers first, then KIMI_API_KEY."
	)),
	kimiBaseUrl: live(z.string().default("")).description(
		"Optional Kimi Code API base override (for example https://api.kimi.ai); empty uses the region setting."
	),
	kimiRegion: live(z.union([
		z.const("auto"),
		z.const("intl"),
		z.const("cn"),
		z.const("custom")
	]).default("auto").description(
		"Kimi Code region: auto asks the China host (api.kimi.com) first, or the one the configured Kimi model route targets, then the other; intl/cn pin one host; custom uses kimiBaseUrl."
	)),

	minimaxEnabled: live(z.boolean().default(true)),
	minimaxApiKeyEnv: live(z.string().role("credential-ref").default(DEFAULT_MINIMAX_API_KEY_ENV).description(
		"MiniMax credential ref. Only a non-default value pins the account; otherwise the credential of the configured MiniMax model route answers first, then MINIMAX_API_KEY / MINIMAX_CN_API_KEY."
	)),
	minimaxBaseUrl: live(z.string().default("")).description(
		"Optional MiniMax API base override (for example https://api.minimaxi.com); empty uses the region setting."
	),
	minimaxRegion: live(z.union([
		z.const("auto"),
		z.const("intl"),
		z.const("cn"),
		z.const("custom")
	]).default("auto").description(
		"MiniMax region: auto asks the international host (api.minimax.io) first, or the one the configured MiniMax model route targets, then the other; intl/cn pin one host; custom uses minimaxBaseUrl."
	)),

	// Low-balance tone, in the plan's own currency unit (the same number for a
	// USD and a CNY plan). The defaults are the historic 5 / 1.
	lowBalanceWarn: live(z.number().default(5)).description(
		"A balance at or below this (in the plan's currency unit) turns amber in the widget and the settings page."
	),
	lowBalanceCritical: live(z.number().default(1)).description(
		"A balance at or below this turns red; a value above lowBalanceWarn is clamped to it."
	),

	cacheMs: live(z.number().default(DEFAULT_CACHE_MS)),
	updateCheck: live(z.boolean().default(true)).description(
		"Show a badge and a command hint when npm reports a newer release. The plugin only reports; upgrades go through DSH's plugin manager or the plugin market, which own the profile's package.json and pnpm-lock.yaml. A local link:/file: checkout is never offered a plugin-manager update: the badge points at the checkout and a DSH restart instead."
	),
	injectSessionHeader: live(z.boolean().default(true)),
	// UI metadata for the built-in login readers. Keep their stable usage IDs
	// and authentication sources when an existing account is renamed.
	primaryAccounts: live(z.array(z.object({
		id: z.string(), alias: z.string(), removed: z.boolean()
	})).default([])).description("Account labels and detached local logins. No credentials."),
	ignoredProviders: live(z.array(z.string()).default([])).description("Providers detached from automatic discovery."),
	// Null/absent preserves legacy environment discovery until the first edit.
	extraAccounts: live(z.union([z.const(null), z.object({
		codex: z.boolean(), claude: z.boolean(),
		accounts: z.array(z.object({
			vendor: z.string(), alias: z.string(), ref: z.string().role("credential-ref"), enabled: z.boolean()
		}))
	})]).default(null)).description("Additional accounts and local quota snapshots. Store credential names only."),
	providerOrder: live(z.array(z.string()).default([...PROVIDER_IDS]).description(
		"Provider display order in the sidebar widget; drag the cards in the plugin settings to change it."
	))
});

/**
 * The low-balance thresholds the client paints with: finite, non-negative,
 * critical never above warn. A malformed value falls back to the schema
 * default so an old or hand-written payload still renders.
 * @param {{ lowBalanceWarn?: unknown, lowBalanceCritical?: unknown } | null | undefined} config
 * @returns {{ warn: number, critical: number }}
 */
export function balanceThresholds(config) {
	const read = (value, fallback) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);
	const warn = read(config?.lowBalanceWarn, 5);
	return { warn, critical: Math.min(read(config?.lowBalanceCritical, 1), warn) };
}

/** Normalize a user-supplied OpenCode GO source. */
export function normalizeOpencodeGoSource(value) {
	return value === "builtin" ? "builtin" : "opencode-go";
}

/** Normalize the GLM region choice. */
export function normalizeGlmRegion(value) {
	return GLM_REGIONS.includes(value) ? value : "auto";
}

/** Normalize the Kimi Code region choice. */
export function normalizeKimiRegion(value) {
	return KIMI_REGIONS.includes(value) ? value : "auto";
}

/** Normalize the MiniMax region choice. */
export function normalizeMinimaxRegion(value) {
	return MINIMAX_REGIONS.includes(value) ? value : "auto";
}

/** Normalize the reset-card lead; anything unknown is the default. */
export function normalizeGlmResetAutoUseBefore(value) {
	return glmAutoRedeemBeforeMs(value).key;
}

/**
 * Normalize the provider display order: keep the first occurrence of every
 * known id, drop unknown or repeated ones, then append anything still missing
 * in canonical order — the result is a full permutation of PROVIDER_IDS.
 */
export function normalizeProviderOrder(value) {
	const order = [];
	const seen = new Set();
	if (Array.isArray(value)) {
		for (const item of value) {
			if (PROVIDER_IDS.includes(item) && !seen.has(item)) {
				seen.add(item);
				order.push(item);
			}
		}
	}
	for (const id of PROVIDER_IDS) {
		if (!seen.has(id)) {
			seen.add(id);
			order.push(id);
		}
	}
	return order;
}

export function normalizePrimaryAccounts(rows) {
	if (!Array.isArray(rows) || rows.length > PROVIDER_IDS.length) throw new Error("Invalid account list");
	const seen = new Set();
	return rows.map(row => {
		if (!row || !PROVIDER_IDS.includes(row.id) || seen.has(row.id) || Object.keys(row).length !== 3
			|| typeof row.alias !== "string" || !/^(?:[A-Z0-9][A-Z0-9_]{0,31})?$/.test(row.alias)
			|| typeof row.removed !== "boolean") throw new Error("Invalid account label or provider");
		seen.add(row.id);
		return { id: row.id, alias: row.removed ? "" : row.alias, removed: row.removed };
	});
}
