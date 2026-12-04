// @ts-check
/**
 * dsh-multi-provider-usage — host half.
 *
 * One DSH plugin that watches the quotas of three coding-plan providers:
 *
 *   - OpenCode GO      — official `/v1/usage` endpoint, or the live
 *                        `dsh-opencode-go` service when it is available;
 *   - Command Code     — `/alpha/billing/*` and `/alpha/usage/summary`;
 *   - GLM Code Plan    — Z.ai / BigModel `/api/monitor/usage/quota/limit`.
 *
 * The host exposes same-origin routes so the browser widget never sees an API
 * key and no CORS is involved:
 *
 *   - `GET  /provider-usage/usage`     — all enabled providers, canonical shape.
 *   - `GET  /provider-usage/settings`  — redacted settings + non-network detection.
 *   - `POST /provider-usage/settings`  — whitelisted settings updates.
 *
 * It also registers the `/provider-usage` chat command, the sidebar widget
 * (through the official `sidebar.footer.action` slot) and a bundle settings
 * page (`plugins.bundle.config`), mirroring dsh-opencode-go-usage.
 *
 * Installation / configuration (official DSH flows):
 *   - Install: `dsh plugin --profile web add dsh-multi-provider-usage` — the
 *     `dsh.bundle.patch` declaration makes the CLI reconcile this package into
 *     the profile's bundle layer stack automatically (no manual patch edits).
 *   - Configure: the loader picks the exported `Config` schema up by itself.
 *     Every field is `.volatile()`, so Settings → Plugins → Plugin
 *     configuration exposes it and edits hot-apply. The API keys themselves
 *     live in the credentials domain (credential refs), never in settings.
 *
 * Credential discovery is deliberately forgiving:
 *   - OpenCode GO: configured ref, then the dsh-opencode-go active account ref,
 *     then OPENCODE_GO_API_KEY / OPENCODE_API_KEY.
 *   - Command Code: configured ref, then COMMANDCODE_API_KEY, then
 *     `~/.commandcode/auth.json` written by the Command Code CLI.
 *   - GLM: an explicitly configured ref, then the credential of the configured
 *     GLM model route (so a China and an international key can coexist), then
 *     ZAI_CODING_CN_API_KEY / ZAI_API_KEY / ZHIPU_API_KEY / GLM_API_KEY /
 *     BIGMODEL_API_KEY.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import z from "@deepseek-ai/schemastery";
import {
	GLM_BIGMODEL_BASE_URL,
	GLM_ZAI_BASE_URL,
	GLM_KNOWN_REFS,
	PROVIDER_IDS,
	PROVIDERS,
	DEFAULT_COMMAND_CODE_BASE_URL,
	DEFAULT_COMMAND_CODE_API_KEY_ENV,
	DEFAULT_GLM_API_KEY_ENV,
	DEFAULT_OPENCODE_API_KEY_ENV,
	DEFAULT_OPENCODE_BASE_URL,
	ProviderError,
	isTransientProviderError,
	glmRegionHint,
	glmRouteSignature,
	glmRouteKind,
	isValidApiKeyEnvName,
	isValidBaseUrl,
	providerInfo,
	readCommandCode,
	readCommandCodeAuthFile,
	readGlm,
	readJsonWithLimit,
	readOpencodeGo,
	withTimeout
} from "./providers.js";
import { isCredentialRefName, uniqueStrings } from "./util.js";
import { patchFetch, recordStream, sessionDiag, sessionHeaderCount, withSession } from "./opencode-session.js";
import { startAutoUpdate, isNewerVersion } from "./auto-update.js";
import { installFailover, normalizeAllowedProviders } from "./failover.js";
import { createFailoverHealthStore } from "./failover-health-store.js";
import {
	DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV,
	DEFAULT_OPENCODE_CONSOLE_BASE_URL,
	opencodeConsoleStatus
} from "./opencode-console.js";

export const name = "dsh-multi-provider-usage";

/** Required services: web routes, chat commands, credentials, LLM dispatch, agents. */
export const inject = ["webServer", "commands", "credentials", "llm", "agents"];

/** Settings namespace owned by this plugin. */
export const namespace = "dsh-multi-provider-usage";

const DEFAULT_CACHE_MS = 30_000;
/** npm package name this plugin is published under (update checks). */
const NPM_PACKAGE = "dsh-multi-provider-usage";
/** How often the update check may hit the npm registry (ms). */
const UPDATE_CHECK_INTERVAL_MS = 24 * 3600_000;
/** A failed update check (offline, registry down) is retried after this long. */
const UPDATE_RETRY_MS = 3600_000;
/** Ceiling on one provider read; a hung adapter must not pin the usage promise. */
const PROVIDER_READ_TIMEOUT_MS = 20_000;
/** Longest error message echoed by the usage route. */
const USAGE_ERROR_TEXT_MAX = 500;
/** Same-origin route the sidebar widget polls. */
const USAGE_ROUTE_PATH = "/provider-usage/usage";
/** Same-origin route the Plugins-panel settings page uses. */
const SETTINGS_ROUTE_PATH = "/provider-usage/settings";
/** Same-origin route for failover status, health and manual resets. */
const FAILOVER_ROUTE_PATH = "/provider-usage/failover";
/** Chat command name this plugin owns. */
const COMMAND_NAME = "provider-usage";
/** Profile entry ids / package names probed for the dsh-opencode-go config. */
const OPENCODE_GO_ENTRY_SOURCES = ["opencode-go", "dsh-opencode-go"];
/** npm package whose live usage service is read in `opencode-go` mode. */
const OPENCODE_GO_PACKAGE = "dsh-opencode-go";
/** Cordis service dsh-opencode-go registers for host-side usage reads. */
const OPENCODE_GO_USAGE_SERVICE = "opencodeGoUsage";
/** Fallback account reference when dsh-opencode-go omits `apiKeyEnv`. */
const OPENCODE_GO_DEFAULT_ACCOUNT_REF = "OPENCODE_API_KEY";
/** Entry ids / package names probed when reading another plugin's live config. */
const LOCALE_ENTRY_SOURCES = ["locale", "@deepseek-ai/dsh-client-locale"];
const PI_AI_ENTRY_SOURCES = ["llm-pi-ai", "@deepseek-ai/dsh-llm-pi-ai"];

/** Allowed values for the GLM region field. */
export const GLM_REGIONS = ["auto", "zai", "bigmodel", "custom"];
/** Allowed OpenCode GO quota sources. */
export const OPENCODE_GO_SOURCES = ["opencode-go", "builtin"];

/** Resolves packages relative to this file (the profile's node_modules). */
const pluginRequire = createRequire(import.meta.url);

/** The version this running copy was installed as (read once at load). */
const CURRENT_VERSION = readPackageVersion();

/** Read `version` from the installed package.json next to this file. */
function readPackageVersion() {
	try {
		const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
		if (typeof pkg?.version === "string") return pkg.version;
	} catch {
		// fall through
	}
	return "0.0.0";
}

/**
 * Mark one field live-editable when the resolved schemastery supports it.
 * `.volatile()` only exists in schemastery >= 3.18.4; an older hoisted copy
 * must not make activation throw, it only loses the settings page/hot-edit.
 * @template T
 * @param {T} field
 * @returns {T}
 */
function live(field) {
	return typeof field?.volatile === "function" ? field.volatile() : field;
}

/**
 * Settings schema for this plugin's namespace.
 *
 * The loader consumes `Config` directly (DSH 2.x removed
 * `ctx.settings.register`). All fields are volatile so the auto-generated
 * Settings page can edit them live. The API keys themselves are credential
 * refs (`role("credential-ref")`), never values.
 */
export const Config = z.object({
	// The only failover knob users see. Everything else (candidate chain,
	// thresholds, cooldowns, aliases) stays internal so a fresh install needs
	// no configuration. Turning this off stops both proactive and reactive
	// failover but keeps usage, statistics and health visible.
	failoverEnabled: live(z.boolean().default(true)).description(
		"Automatically retry a quota or credential failure on another provider/model. On by default; turn it off to keep every request on the model selected in Models."
	),
	failoverAllowedProviders: live(z.array(z.string()).default([])).description(
		"Restrict automatic failover to these providers (ids such as glm, opencode-go, command-code). Empty allows every configured provider. Never include a provider whose credentials must not leave the model route selected in Models."
	),
	failoverSyncSelection: live(z.boolean().default(true)).description(
		"Keep the model picker in the composer in sync with an automatic failover: after a switch the session's model selection is updated to the fallback, and it switches back when the primary recovers. A model you select by hand always wins. Turn off to leave the picker untouched."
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

	cacheMs: live(z.number().default(DEFAULT_CACHE_MS)),
	updateCheck: live(z.boolean().default(true)),
	autoUpdate: live(z.boolean().default(true)).description(
		"Check npm and the mirror registry for a newer release (two sources must agree on the version and the tarball must pass the registry integrity check) and fast-forward a clean local checkout; a DSH restart applies the update. Market-installed copies report an update instead of modifying themselves."
	),
	autoUpdateCheckHours: live(z.number().default(6)).description(
		"Hours between automatic update checks (1-168)."
	),
	injectSessionHeader: live(z.boolean().default(true)),
	providerOrder: live(z.array(z.string()).default(["opencode-go", "command-code", "glm"]).description(
		"Provider display order in the sidebar widget; drag the cards in the plugin settings to change it."
	))
});

/** Unwrap a cosmokit volatile reference. */
function unwrap(value) {
	return value !== null && typeof value === "object" && typeof value.get === "function" ? value.get() : value;
}

/** A live string field, or its fallback when absent/empty. */
function stringOr(value, fallback) {
	const text = unwrap(value);
	return typeof text === "string" && text.trim().length > 0 ? text.trim() : fallback;
}

/** A live boolean field (false only when explicitly false). */
function boolOr(value, fallback) {
	const flag = unwrap(value);
	return typeof flag === "boolean" ? flag : fallback;
}

/** A live finite number field. */
function numberOr(value, fallback) {
	const number = unwrap(value);
	return typeof number === "number" && Number.isFinite(number) ? number : fallback;
}

/**
 * Read another profile entry's resolved config from the loader. `sources` is
 * probed as (entry id, then package name); the first active match wins.
 * Returns `undefined` when no match is live yet — callers fall back to their
 * own defaults, so load order never blocks activation.
 */
function liveEntryConfig(ctx, sources) {
	const loader = ctx.loader ?? ctx.root?.loader;
	if (!loader || typeof loader.entries !== "function") return undefined;
	for (const probe of sources) {
		for (const entry of loader.entries()) {
			if (!entry?.fiber || entry.fiber.uid == null || entry.disabled) continue;
			if (entry.options?.id === probe || entry.options?.name === probe) return entry.fiber.config;
			let qualified;
			try {
				qualified = entry.id;
			} catch {
				qualified = undefined;
			}
			if (qualified === probe) return entry.fiber.config;
		}
	}
	return undefined;
}

/**
 * The GLM-relevant routes of the harness's own LLM adapter, flattened for the
 * Code Plan version hint. Reads the same live `llm-pi-ai` entry the session
 * header fix reads; every field is unwrapped because config values can be live
 * refs. Only plain strings are kept, and a route without either a recognizable
 * id or base URL is still returned (the hint classifier ignores it).
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {{ id: string, apiKeyEnv: string, baseURL: string }[]}
 */
function glmModelRoutes(ctx) {
	try {
		const providers = unwrap(liveEntryConfig(ctx, PI_AI_ENTRY_SOURCES)?.providers);
		if (providers === null || typeof providers !== "object" || Array.isArray(providers)) return [];
		const routes = [];
		for (const [id, raw] of Object.entries(providers)) {
			const profile = unwrap(raw);
			if (profile === null || typeof profile !== "object") continue;
			let apiKeyEnv = "";
			let baseURL = "";
			try {
				const ref = unwrap(profile.apiKeyEnv);
				const base = unwrap(profile.baseURL);
				if (typeof ref === "string") apiKeyEnv = ref.trim();
				if (typeof base === "string") baseURL = base.trim();
			} catch {
				// an unreadable live ref only loses this route's hint
				continue;
			}
			routes.push({ id, apiKeyEnv, baseURL });
		}
		return routes;
	} catch {
		return [];
	}
}

/**
 * The Code Plan version implied by the configured GLM model route, for the
 * credential ref the quota read actually uses (null when nothing says).
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} ref
 * @returns {{ kind: "zai" | "bigmodel", source: string } | null}
 */
function glmRegionHintFor(ctx, ref) {
	try {
		return glmRegionHint(glmModelRoutes(ctx), ref);
	} catch {
		return null;
	}
}

/** Credential refs named by the configured GLM model routes, in config order. */
function glmModelRouteRefs(ctx) {
	return uniqueStrings(
		glmModelRoutes(ctx)
			.filter((route) => glmRouteKind(route.id, route.baseURL) !== null)
			.map((route) => route.apiKeyEnv)
	);
}

/**
 * Whether the user deliberately pinned a GLM credential ref.
 *
 * The resolved config always carries the schema default (`ZAI_API_KEY`), so a
 * value-only check cannot tell "untouched" from "explicitly chose the default
 * ref". The loader entry's raw options are the user layer beneath the schema
 * defaults: a non-empty `glmApiKeyEnv` there is a deliberate choice and wins
 * over route-based auto-selection. Without readable raw options (tests, unusual
 * hosts) only a value other than the schema default counts.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} value resolved `glmApiKeyEnv`
 */
function glmApiKeyEnvChosen(ctx, value) {
	const text = typeof value === "string" ? value.trim() : "";
	if (text === "") return false;
	if (text !== DEFAULT_GLM_API_KEY_ENV) return true;
	try {
		const raw = ctx?.fiber?.entry?.options?.config;
		if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
			const chosen = typeof raw.glmApiKeyEnv === "string" ? raw.glmApiKeyEnv.trim() : "";
			return chosen !== "";
		}
	} catch {
		// no readable user layer: the schema default stays neutral
	}
	return false;
}

/**
 * Credential refs for the GLM quota read, in priority order.
 *
 * An explicitly pinned ref wins. Otherwise the GLM model route configured in
 * Models comes first: on a machine that carries both the China and the
 * international key, the international key must not shadow the plan the
 * harness's chat traffic actually uses. The documented China-first fallback
 * order is the last resort.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, any>} config normalized config
 */
function glmCredentialRefs(ctx, config) {
	const pinned = config.glmApiKeyEnvChosen === true ? [config.glmApiKeyEnv] : [];
	return uniqueStrings([...pinned, ...glmModelRouteRefs(ctx), ...GLM_KNOWN_REFS]).filter(isCredentialRefName);
}

/** Normalize a user-supplied OpenCode GO source. */
export function normalizeOpencodeGoSource(value) {
	return value === "builtin" ? "builtin" : "opencode-go";
}

/** Normalize the GLM region choice. */
export function normalizeGlmRegion(value) {
	return GLM_REGIONS.includes(value) ? value : "auto";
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

/** Read the installed dsh-opencode-go version, or null when it is not installed. */
function opencodeGoVersion() {
	try {
		const path = pluginRequire.resolve(`${OPENCODE_GO_PACKAGE}/package.json`);
		const pkg = JSON.parse(readFileSync(path, "utf8"));
		return typeof pkg?.version === "string" ? pkg.version : null;
	} catch {
		return null;
	}
}

/**
 * Find one loader entry by id or package name, including a disabled entry.
 * The difference between "not installed" and "installed but disabled" is what
 * the settings page and the fallback badge report.
 */
function findLoaderEntry(ctx, sources) {
	try {
		const loader = ctx.loader ?? ctx.root?.loader;
		if (!loader || typeof loader.entries !== "function") return null;
		for (const entry of loader.entries()) {
			if (entry === null || typeof entry !== "object") continue;
			if (sources.includes(entry.options?.id) || sources.includes(entry.options?.name)) return entry;
			let qualified;
			try {
				qualified = entry.id;
			} catch {
				qualified = undefined;
			}
			if (sources.includes(qualified)) return entry;
		}
	} catch {
		// an unavailable loader reads as "not installed"
	}
	return null;
}

/**
 * Read the active-account metadata of the dsh-opencode-go profile entry.
 * dsh-opencode-go selects the active account by `apiKeyEnv` and keeps the
 * accounts list re-ordered so that entry is first; reading the same fields
 * reproduces its choice without touching its internals.
 */
function opencodeGoEntryInfo(ctx) {
	const entry = findLoaderEntry(ctx, OPENCODE_GO_ENTRY_SOURCES);
	if (entry === null) {
		return { found: false, enabled: null, baseURL: null, ref: null, account: null, accounts: [] };
	}
	const inactive = entry.disabled === true || entry.fiber === null || entry.fiber === undefined || entry.fiber.uid == null;
	/** @type {Record<string, unknown>} */
	const cfg = inactive ? {} : (entry.fiber.config ?? {});
	let enabled = inactive ? false : true;
	if (!inactive) {
		try {
			enabled = unwrap(cfg.enabled) !== false;
		} catch {
			// an unreadable live ref keeps the documented default (enabled)
		}
	}
	let ref = OPENCODE_GO_DEFAULT_ACCOUNT_REF;
	try {
		const value = unwrap(cfg.apiKeyEnv);
		if (typeof value === "string" && value.length > 0) ref = value;
	} catch {
		// keep the default ref
	}
	/** @type {Array<Record<string, unknown>>} */
	let accounts = [];
	try {
		const value = unwrap(cfg.accounts);
		if (Array.isArray(value)) accounts = value.filter((account) => account !== null && typeof account === "object");
	} catch {
		// no account list → a legacy single-key profile
	}
	const hit = accounts.find((account) => account.apiKeyEnv === ref) ?? null;
	let baseURL = null;
	try {
		const value = unwrap(cfg.baseURL);
		if (typeof value === "string" && value.length > 0) baseURL = value;
	} catch {
		// callers fall back to the plugin's own baseUrl
	}
	return {
		found: true,
		enabled,
		baseURL,
		ref,
		account: {
			ref,
			id: typeof hit?.id === "string" ? hit.id : null,
			name: typeof hit?.name === "string" ? hit.name : ""
		},
		accounts: accounts.map((account) => ({
			ref: typeof account.apiKeyEnv === "string" ? account.apiKeyEnv : "",
			name: typeof account.name === "string" ? account.name : ""
		}))
	};
}

/**
 * The dsh-opencode-go host usage service, or null when that plugin is absent
 * or too old to register it. `ctx.get` is intentionally used instead of an
 * `inject` dependency: a missing service must not block this plugin.
 */
function opencodeGoService(ctx) {
	try {
		if (typeof ctx.get !== "function") return null;
		const service = ctx.get(OPENCODE_GO_USAGE_SERVICE);
		return service !== null && typeof service?.read === "function" ? service : null;
	} catch {
		return null;
	}
}

/** Public (JSON-safe) view of an OpenCode GO probe result. */
function publicOpencodeGoProbe(probe) {
	return {
		detected: probe.detected === true,
		version: probe.version ?? null,
		entryFound: probe.entryFound === true,
		enabled: probe.enabled ?? null,
		service: probe.service === true,
		compatible: probe.compatible === true,
		reason: probe.reason ?? null,
		message: probe.message ?? null
	};
}

/** Base detection metadata shared by every OpenCode GO probe. */
function opencodeGoProbe(ctx) {
	const info = opencodeGoEntryInfo(ctx);
	const version = opencodeGoVersion();
	const service = opencodeGoService(ctx);
	return {
		info,
		service,
		probe: {
			detected: info.found || version !== null,
			version,
			entryFound: info.found,
			enabled: info.enabled,
			service: service !== null,
			compatible: false,
			reason: null,
			message: null
		}
	};
}

/**
 * Resolve the first credential ref that has a value, without ever returning
 * the value to the caller's caller. `resolveCredential` is also used by the
 * adapters.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
/**
 * Adapter warnings (an unusable base URL, a dropped setting) go to the
 * plugin logger instead of the bare console; logging is best-effort.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
function makeWarn(ctx) {
	return (message) => {
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: ${message}`);
		} catch {
			// logging is best-effort
		}
	};
}

function makeCredentialResolver(ctx) {
	return async (refs) => {
		for (const ref of refs) {
			if (!isCredentialRefName(ref)) continue;
			try {
				const hit = await ctx.credentials.resolve(ref);
				if (hit?.value !== null && hit?.value !== undefined && String(hit.value).length > 0) {
					return { ref, value: String(hit.value) };
				}
			} catch {
				// an unresolvable ref is just absent; try the next one
			}
		}
		return null;
	};
}

/** Build the normalized, defaulted config read on every request. */
function makeConfigReader(ctx, config) {
	return () => {
		const own = unwrap(config) ?? {};
		const localeEntry = liveEntryConfig(ctx, LOCALE_ENTRY_SOURCES) ?? {};
		const preference = unwrap(localeEntry.preference);
		const glmApiKeyEnv = stringOr(own.glmApiKeyEnv, DEFAULT_GLM_API_KEY_ENV);
		return {
			failoverEnabled: boolOr(own.failoverEnabled, true),
			failoverAllowedProviders: normalizeAllowedProviders(unwrap(own.failoverAllowedProviders)),
			opencodeGoEnabled: boolOr(own.opencodeGoEnabled, true),
			opencodeGoSource: normalizeOpencodeGoSource(unwrap(own.opencodeGoSource)),
			opencodeGoApiKeyEnv: stringOr(own.opencodeGoApiKeyEnv, DEFAULT_OPENCODE_API_KEY_ENV),
			opencodeGoBaseUrl: stringOr(own.opencodeGoBaseUrl, DEFAULT_OPENCODE_BASE_URL),
			opencodeConsoleEnabled: boolOr(own.opencodeConsoleEnabled, true),
			opencodeConsoleApiKeyEnv: stringOr(own.opencodeConsoleApiKeyEnv, DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV),
			opencodeConsoleOrgId: stringOr(own.opencodeConsoleOrgId, ""),
			opencodeConsoleAuthFile: stringOr(own.opencodeConsoleAuthFile, ""),
			opencodeConsoleDbFile: stringOr(own.opencodeConsoleDbFile, ""),
			opencodeConsoleBaseUrl: stringOr(own.opencodeConsoleBaseUrl, DEFAULT_OPENCODE_CONSOLE_BASE_URL),
			commandCodeEnabled: boolOr(own.commandCodeEnabled, true),
			commandCodeApiKeyEnv: stringOr(own.commandCodeApiKeyEnv, DEFAULT_COMMAND_CODE_API_KEY_ENV),
			commandCodeBaseUrl: stringOr(own.commandCodeBaseUrl, DEFAULT_COMMAND_CODE_BASE_URL),
			commandCodeAuthFile: stringOr(own.commandCodeAuthFile, ""),
			glmEnabled: boolOr(own.glmEnabled, true),
			glmApiKeyEnv,
			// Only a deliberately pinned ref outranks the model-route credential;
			// the schema default alone is just a fallback (see glmCredentialRefs).
			glmApiKeyEnvChosen: glmApiKeyEnvChosen(ctx, glmApiKeyEnv),
			glmBaseUrl: stringOr(own.glmBaseUrl, ""),
			glmRegion: normalizeGlmRegion(unwrap(own.glmRegion)),
			cacheMs: Math.max(0, numberOr(own.cacheMs, DEFAULT_CACHE_MS)),
			updateCheck: boolOr(own.updateCheck, true),
			autoUpdate: boolOr(own.autoUpdate, true),
			autoUpdateCheckHours: Math.min(168, Math.max(1, numberOr(own.autoUpdateCheckHours, 6))),
			injectSessionHeader: boolOr(own.injectSessionHeader, true),
			providerOrder: normalizeProviderOrder(unwrap(own.providerOrder)),
			// DSH's own locale preference (live entry config); absent falls
			// back to zh (the browser decides when the user never picked).
			locale: typeof preference === "string" ? preference : "zh"
		};
	};
}

/** Whether a provider is enabled in a normalized config. */
/**
 * Provider registry — data-driven descriptors so that adding (or reordering) a
 * provider is a matter of registering an entry here instead of editing the
 * if/else chains in `providerEnabled`, `credentialRefsFor`, `cacheKeyFor` and
 * `startProviderRead`. Mirrors the client side's `PROVIDER_FORMS` table.
 *
 * Each entry exposes:
 *   - `enabled(config)`        — whether the provider is turned on;
 *   - `credentialRefs(config, entry)` — credential refs probed, in priority;
 *   - `cacheKey(config, entry, ctx)` — cache identity (source + account + creds);
 *   - `entryInfo(ctx)`         — loader-entry metadata (OpenCode GO only);
 *   - `read(ctx, config, entry, resolver)` — adapter call producing a canonical result.
 */
export const PROVIDER_REGISTRY = {
	"opencode-go": {
		enabled: (config) => config.opencodeGoEnabled === true,
		credentialRefs: (config, entry) => [
			config.opencodeGoApiKeyEnv,
			entry?.enabled === true ? entry.ref : null,
			DEFAULT_OPENCODE_API_KEY_ENV,
			"OPENCODE_API_KEY"
		].filter(isCredentialRefName),
		cacheKey: (config, entry) => [
			"opencode-go",
			config.opencodeGoSource,
			config.opencodeGoApiKeyEnv,
			config.opencodeGoBaseUrl,
			entry?.ref ?? "",
			entry?.enabled ?? "",
			config.opencodeConsoleEnabled ? "console" : "no-console",
			config.opencodeConsoleApiKeyEnv,
			config.opencodeConsoleOrgId,
			config.opencodeConsoleAuthFile,
			config.opencodeConsoleDbFile,
			config.opencodeConsoleBaseUrl
		].join("|"),
		entryInfo: (ctx) => opencodeGoEntryInfo(ctx),
		read: async (ctx, config, entry, resolver) => readOpencodeGo({
			warn: makeWarn(ctx),
			config: {
				source: config.opencodeGoSource,
				apiKeyEnv: config.opencodeGoApiKeyEnv,
				baseUrl: config.opencodeGoBaseUrl,
				console: {
					enabled: config.opencodeConsoleEnabled,
					apiKeyEnv: config.opencodeConsoleApiKeyEnv,
					orgId: config.opencodeConsoleOrgId,
					authFile: config.opencodeConsoleAuthFile,
					dbFile: config.opencodeConsoleDbFile,
					baseUrl: config.opencodeConsoleBaseUrl
				}
			},
		 resolveCredential: resolver,
			service: opencodeGoService(ctx),
			entry
		})
	},
	"command-code": {
		enabled: (config) => config.commandCodeEnabled === true,
		credentialRefs: (config) => [config.commandCodeApiKeyEnv, DEFAULT_COMMAND_CODE_API_KEY_ENV].filter(isCredentialRefName),
		cacheKey: (config) => ["command-code", config.commandCodeApiKeyEnv, config.commandCodeBaseUrl, config.commandCodeAuthFile].join("|"),
		entryInfo: () => null,
		read: async (ctx, config, entry, resolver) => readCommandCode({
			warn: makeWarn(ctx),
			config: {
				apiKeyEnv: config.commandCodeApiKeyEnv,
				baseUrl: config.commandCodeBaseUrl,
				authFile: config.commandCodeAuthFile
			},
		 resolveCredential: resolver
		})
	},
	"glm": {
		enabled: (config) => config.glmEnabled === true,
		credentialRefs: (config, _entry, ctx) => glmCredentialRefs(ctx, config),
		// The configured GLM model route and the pinned/auto selection are part
		// of the cache identity: changing either can change the plan version or
		// the account, and stale numbers must not be served under the new badge.
		cacheKey: (config, _entry, ctx) => [
			"glm",
			config.glmApiKeyEnv,
			config.glmApiKeyEnvChosen ? "pinned" : "auto",
			config.glmBaseUrl,
			config.glmRegion,
			glmRouteSignature(glmModelRoutes(ctx))
		].join("|"),
		entryInfo: () => null,
		read: async (ctx, config, entry, resolver) => readGlm({
			warn: makeWarn(ctx),
			config: {
				apiKeyEnv: config.glmApiKeyEnv,
				baseUrl: config.glmBaseUrl,
				region: config.glmRegion,
				locale: config.locale
			},
			refs: glmCredentialRefs(ctx, config),
			regionHint: (ref) => glmRegionHintFor(ctx, ref),
		 resolveCredential: resolver
		})
	}
};

/** Whether a provider is enabled in a normalized config. */
function providerEnabled(id, config) {
	const descriptor = PROVIDER_REGISTRY[id];
	return typeof descriptor?.enabled === "function" ? descriptor.enabled(config) === true : false;
}

/** Credential refs probed for a provider, in priority order. */
function credentialRefsFor(id, config, entry, ctx) {
	const descriptor = PROVIDER_REGISTRY[id];
	if (typeof descriptor?.credentialRefs !== "function") return [];
	return descriptor.credentialRefs(config, entry, ctx);
}

/** Cache identity for one provider. */
function cacheKeyFor(id, config, entry, ctx) {
	const descriptor = PROVIDER_REGISTRY[id];
	if (typeof descriptor?.cacheKey !== "function") return String(id);
	return descriptor.cacheKey(config, entry, ctx);
}

/**
 * Error view of one provider. The widget renders this instead of throwing, so
 * one broken provider never hides the other two.
 *
 * `transient` marks a failure the host can paper over with the provider's last
 * good numbers: a transport-level miss (timeout, DNS, 5xx, 429) rather than a
 * state the user has to fix. `readProvider` uses it to decide between a stale
 * answer and an error card.
 */
/**
 * Bound the error text echoed to the widget: a provider body or a long
 * stack can otherwise be reflected verbatim into the JSON response.
 * @param {string} text
 * @returns {string}
 */
function truncateErrorText(text) {
	return text.length > USAGE_ERROR_TEXT_MAX ? `${text.slice(0, USAGE_ERROR_TEXT_MAX)}…` : text;
}

function errorResult(id, error) {
	const info = providerInfo(id);
	return {
		...info,
		status: "error",
		error: error instanceof Error ? error.message : String(error),
		code: error instanceof ProviderError ? error.code : "read-failed",
		...(isTransientProviderError(error) ? { transient: true } : {}),
		account: error?.account ?? null,
		plan: error?.plan ?? null,
		source: null,
		requested: null,
		fallback: error?.fallback ?? null,
		balance: error?.balance ?? null,
		windows: [],
		meta: error?.meta ?? null
	};
}

/** Drop the `servedStale` marker: what is kept as the last good read is the data itself. */
function settledValue(value) {
	if (value === null || typeof value !== "object") return value;
	const { servedStale: _servedStale, ...rest } = value;
	return rest;
}

/**
 * A successful read whose only gap is a balance request that failed on the
 * wire (`meta.balanceTransient`) keeps the previously known balance: the
 * OpenCode console call is auxiliary, and its blip must not blank the balance
 * slot or print "fetch failed" next to the quota that did arrive.
 */
function carryBalance(value, lastGood) {
	if (value === null || typeof value !== "object" || value.status === "error") return value;
	if (lastGood === null || lastGood === undefined || typeof lastGood !== "object") return value;
	if (value.balance !== null && value.balance !== undefined) return value;
	if (lastGood.balance === null || lastGood.balance === undefined) return value;
	if (value.meta?.balanceTransient !== true) return value;
	return { ...value, balance: lastGood.balance };
}

/**
 * Start the upstream read for one provider and own the cache entry for it. The
 * promise never rejects — a failed read resolves to an `errorResult` — so the
 * cache can never hold a rejected promise. The entry is `pending` while the
 * read is in flight and carries the settled `value` afterwards; `at` is
 * re-stamped when the data lands, so the next fresh window counts from the
 * answer, not from the question.
 *
 * The entry also remembers `lastGood`, the previous successful read for the
 * same identity (settings/account unchanged). When a refresh only fails on the
 * wire, the stale value is answered instead of an error card — the widget
 * keeps showing numbers through a network blip — and `at` is re-stamped so a
 * constantly failing upstream is retried once per `cacheMs` rather than on
 * every poll. A hard failure (bad key, vendor error) still replaces it.
 * @param {string} id
 * @param {ReturnType<typeof makeConfigReader>} readConfig
 * @param {Record<string, unknown>} config
 * @param {any} entry
 * @param {any} ctx
 * @param {Map<string, { at: number, key: string, promise: Promise<any>, pending: boolean, value: any, lastGood?: any }>} cache
 * @param {string} key
 * @param {number} now
 */
function startProviderRead(id, readConfig, config, entry, ctx, cache, key, now) {
	const resolver = makeCredentialResolver(ctx);
	const promise = (async () => {
		try {
			const descriptor = PROVIDER_REGISTRY[id];
			if (!descriptor || typeof descriptor.read !== "function") {
				throw new Error(`unknown provider: ${id}`);
			}
			// The adapters bound their own HTTP calls, but a reader that never settles
			// (or awaits something unbounded) must not pin the aggregated read and
			// the cached promise behind it forever.
			return await withTimeout(
				descriptor.read(ctx, config, entry, resolver),
				PROVIDER_READ_TIMEOUT_MS,
				`${providerInfo(id).name} did not answer within ${PROVIDER_READ_TIMEOUT_MS / 1000} s`
			);
		} catch (error) {
			return errorResult(id, error);
		}
	})();
	// Carry the last good read across the refresh, but only for the same
	// identity: a settings or account switch must never resurrect the previous
	// account's numbers.
	const previous = cache.get(id);
	const lastGood = previous !== undefined && previous.key === key ? previous.lastGood : undefined;
	// The cached promise is the one carrying the stamp: a joiner or a cache hit
	// must receive the effective value (a transient fallback included), never
	// the raw error result.
	/** @type {Promise<any> | undefined} */
	let effective;
	// Re-stamp on settle so the next fresh window counts from when the data
	// landed, and remember the settled value so a later stale read can answer
	// without awaiting anything. Only our own entry: a concurrent read may have
	// replaced it.
	const stamp = (settled) => {
		const failed = settled !== null && typeof settled === "object" && settled.status === "error";
		const fallback = failed && settled.transient === true && lastGood !== undefined;
		const value = failed
			? fallback ? { ...lastGood, servedStale: true } : settled
			: carryBalance(settled, lastGood);
		const current = cache.get(id);
		if (current !== undefined && current.promise === effective) {
			cache.set(id, {
				at: Date.now(),
				key,
				promise: effective,
				pending: false,
				value,
				// A transport miss keeps the last good read for the next retry; a
				// real failure (bad key, vendor error) invalidates it so a later
				// blip cannot resurrect numbers the vendor already rejected.
				lastGood: failed ? (fallback ? lastGood : undefined) : settledValue(value)
			});
		}
		return value;
	};
	effective = promise.then(stamp, stamp);
	cache.set(id, { at: now, key, promise: effective, pending: true, value: undefined, lastGood });
	return effective;
}

/**
 * Read one provider through its adapter, backed by a TTL cache.
 *
 * Stale-while-revalidate: once the entry has aged past `cacheMs`, the request
 * is answered with the last-known value at once (marked `servedStale`) while a
 * background read refreshes the cache — a slow provider can no longer stall the
 * widget or the command. Hard rules:
 *
 *   - one upstream read at a time per provider: a request that arrives while a
 *     read for the same identity is in flight joins that read instead of
 *     forking a duplicate (a forced refresh joins too — "refresh now" must not
 *     multiply upstream calls);
 *   - stale data is only served once the previous read has actually settled and
 *     only while `cacheKeyFor` matches (source and active account unchanged),
 *     so an account switch always blocks on a fresh read of the new account, and
 *     a hung upstream blocks one shared read instead of one per poll;
 *   - `force` never serves stale; it blocks on a fresh read, which is what the
 *     manual refresh button and a just-saved settings change rely on;
 *   - a refresh that fails only on the wire answers with the last good read
 *     (marked `servedStale`) instead of an error card — including a forced
 *     refresh and the first read after the cache expired, so a momentary
 *     network blip never wipes the widget. Setup failures (`no-credential`,
 *     rejected key, vendor `success: false`) still surface.
 *
 * @param {string} id
 * @param {ReturnType<typeof makeConfigReader>} readConfig
 * @param {any} ctx
 * @param {boolean} force
 * @param {Map<string, { at: number, key: string, promise: Promise<any>, pending: boolean, value: any, lastGood?: any }>} cache
 */
async function readProvider(id, readConfig, ctx, force, cache) {
	const config = readConfig();
	const descriptor = PROVIDER_REGISTRY[id];
	const entry = typeof descriptor?.entryInfo === "function" ? descriptor.entryInfo(ctx) : null;
	const key = cacheKeyFor(id, config, entry, ctx);
	const existing = cache.get(id);
	const now = Date.now();
	if (existing !== undefined && existing.key === key) {
		// A read for this identity is still in flight (forced or not): join it.
		if (existing.pending) return existing.promise;
		if (!force) {
			if (now - existing.at < config.cacheMs) {
				return existing.promise;
			}
			// Expired and settled: answer with the last-known value instantly and
			// refresh in the background. Disabled when `cacheMs` is 0 — that
			// setting means "never cache", not "serve stale".
			if (config.cacheMs > 0 && existing.value !== undefined) {
				startProviderRead(id, readConfig, config, entry, ctx, cache, key, now);
				return { ...existing.value, servedStale: true };
			}
		}
	}
	return startProviderRead(id, readConfig, config, entry, ctx, cache, key, now);
}

/**
 * Collect every enabled provider, in display order. Failures are isolated.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof makeConfigReader>} readConfig
 * @param {Map<string, { at: number, key: string, promise: Promise<any>, pending: boolean, value: any, lastGood?: any }>} cache
 * @param {boolean} force
 */
async function collectUsage(ctx, readConfig, cache, force = false) {
	const config = readConfig();
	const enabled = PROVIDER_IDS.filter((id) => providerEnabled(id, config));
	if (enabled.length === 0) {
		// "Nothing enabled" is a configured empty state, not a failure: the
		// widget renders its own localized empty hint for an empty provider
		// list, and a client treats a string `error` with no providers as a
		// hard failure (showing that raw text instead).
		return { ok: false, providers: [], enabled: [], providerOrder: config.providerOrder, servedStale: false };
	}
	const providers = await Promise.all(enabled.map((id) => readProvider(id, readConfig, ctx, force, cache)));
	const errors = providers.filter((provider) => provider.status === "error");
	return {
		ok: errors.length < providers.length,
		providers,
		enabled,
		providerOrder: config.providerOrder,
		servedStale: providers.some((provider) => provider.servedStale === true),
		error: errors.length === providers.length
			? providers.map((provider) => `${provider.name}: ${provider.error}`).join("; ")
			: undefined
	};
}

/**
 * Whether a locale preference names English. The preference is a BCP 47-style
 * tag (`en`, `en-US`, `en-GB`, or a language-pack id), so an exact `=== "en"`
 * test would mix languages on every regional English tag.
 */
function isEnglishLocale(locale) {
	return /^en\b/i.test(String(locale ?? "").trim());
}

/** Human-friendly chat output, localized (zh | en). */
function renderUsageText(data, lang) {
	const zh = !isEnglishLocale(lang);
	const lines = [zh ? "服务商用量:" : "Provider usage:"];
	const labels = zh
		? { rolling: "5 小时窗口", "five-hour": "5 小时窗口", weekly: "周窗口", monthly: "月窗口", mcp: "MCP 工具 (月)", token: "Token 窗口", other: "其他窗口" }
		: { rolling: "5-hour window", "five-hour": "5-hour window", weekly: "Weekly", monthly: "Monthly", mcp: "MCP tools (monthly)", token: "Token window", other: "Other window" };
	const statusLabel = (status) => {
		if (status === "ok" || status === undefined || status === null) return zh ? "正常" : "ok";
		if (status === "exceeded") return zh ? "已超限" : "exceeded";
		return String(status);
	};
	// Follow the configured display order — the same rule the widget applies in
	// `orderedProviders`: known ids sort by the saved order, unknown ones keep
	// the host order, so a partial order cannot hide or reshuffle a card.
	const order = Array.isArray(data?.providerOrder) ? data.providerOrder : [];
	const rank = new Map();
	order.forEach((id, index) => {
		if (typeof id === "string" && !rank.has(id)) rank.set(id, index);
	});
	const providers = (data.providers ?? [])
		.map((provider, index) => ({ provider, index }))
		.sort((a, b) => ((rank.get(a.provider?.id) ?? Infinity) - (rank.get(b.provider?.id) ?? Infinity)) || (a.index - b.index))
		.map((entry) => entry.provider);
	for (const provider of providers) {
		if (provider.status === "error") {
			if (provider.code === "no-subscription") {
				// A valid key on an account without the subscription: name the
				// fix instead of echoing the gateway's raw JSON envelope.
				lines.push(zh
					? `  ${provider.name}: 当前账号没有 OpenCode GO 订阅 — 开通后会自动恢复，或在插件设置中关闭该服务商`
					: `  ${provider.name}: this account has no OpenCode GO subscription — it returns once the subscription is active, or disable this provider`);
			} else {
				lines.push(zh
					? `  ${provider.name}: 不可用 — ${provider.error}`
					: `  ${provider.name}: unavailable — ${provider.error}`);
			}
			continue;
		}
		const account = typeof provider.account?.name === "string" && provider.account.name.length > 0
			? provider.account.name
			: "";
		const plan = typeof provider.plan?.name === "string" && provider.plan.name.length > 0 ? provider.plan.name : "";
		const suffix = [account, plan].filter(Boolean).join(" / ");
		lines.push(`  ${provider.name}${suffix === "" ? "" : ` (${suffix})`}`);
		for (const window of provider.windows ?? []) {
			// Duplicate vendor limits are suffixed (`five-hour-2`); they still
			// read as the base window's label.
			const label = labels[String(window.key ?? "").replace(/-\d+$/, "")] ?? labels[window.key] ?? window.key;
			// Same rule as the widget's formatPercent: a tiny but non-zero share
			// rounds to "0" and reads as "no usage at all", so it prints as
			// "<0.1" instead.
			let percent = "—";
			if (typeof window.percent === "number" && Number.isFinite(window.percent)) {
				const rounded = Math.round(window.percent * 10) / 10;
				percent = rounded === 0 && window.percent > 0 ? "<0.1" : String(rounded);
			}
			const resets = window.resetsAt
				? (zh
					? `, 重置于 ${new Date(window.resetsAt).toLocaleString("zh-CN")}`
					: `, resets at ${new Date(window.resetsAt).toLocaleString("en-US")}`)
				: "";
			lines.push(`    ${label}: ${percent}% (${statusLabel(window.status)})${resets}`);
		}
		if (provider.balance && typeof provider.balance.amount === "number") {
			const money = (value) => provider.balance.currency === "USD" || !provider.balance.currency
				? `$${value.toFixed(2)}`
				: `${value.toFixed(2)} ${provider.balance.currency}`;
			let amount = money(provider.balance.amount);
			const parts = provider.balance.details;
			if (parts && typeof parts === "object" && typeof parts.purchased === "number") {
				const free = money(typeof parts.free === "number" ? parts.free : 0);
				amount += zh
					? ` (购买 ${money(parts.purchased)} + 免费 ${free})`
					: ` (purchased ${money(parts.purchased)} + free ${free})`;
			}
			lines.push(zh ? `    订阅外充值余额: ${amount}` : `    Top-up balance: ${amount}`);
		} else if (provider.meta?.balanceMissing === true) {
			lines.push(zh ? "    订阅外充值余额: 无充值额度" : "    Top-up balance: no top-up credits");
		} else if (typeof provider.meta?.balanceError === "string" && provider.meta.balanceError !== "") {
			// Each fixable setup state names its fix explicitly; the regex
			// fallback keeps older host payloads (which carry only the message)
			// working.
			const setup = typeof provider.meta.balanceSetup === "string" ? provider.meta.balanceSetup : "";
			if (setup === "api-key") {
				lines.push(zh
					? "    订阅外充值余额: 本机是 API Key 登录，不含余额 — 运行 opencode auth login 并选择 OpenCode Console 账号"
					: "    Top-up balance: the local login is an API key and carries no balance — run opencode auth login and choose the OpenCode Console account");
			} else if (setup === "expired") {
				lines.push(zh
					? "    订阅外充值余额: 控制台登录已过期 — 重新运行 opencode auth login 后再刷新"
					: "    Top-up balance: the console sign-in expired — run opencode auth login again and refresh");
			} else if (/no console credential/i.test(provider.meta.balanceError)) {
				lines.push(zh
					? "    订阅外充值余额: 未配置 — 运行 opencode auth login 或设置 OPENCODE_CONSOLE_TOKEN"
					: "    Top-up balance: not configured — run opencode auth login or set OPENCODE_CONSOLE_TOKEN");
			} else {
				lines.push(zh
					? `    订阅外充值余额: 不可用 — ${provider.meta.balanceError}`
					: `    Top-up balance: unavailable — ${provider.meta.balanceError}`);
			}
		}
		const partialErrors = Array.isArray(provider.meta?.errors)
			? provider.meta.errors.filter((message) => typeof message === "string" && message !== "")
			: [];
		if (partialErrors.length > 0) {
			lines.push(zh
				? `    部分接口失败: ${partialErrors.join("; ")}`
				: `    Some endpoints failed: ${partialErrors.join("; ")}`);
		}
		if (provider.fallback) {
			const reason = provider.fallback.message || provider.fallback.reason || "";
			lines.push(zh
				? `    已回退到内置提供商: ${reason}`
				: `    Fell back to the built-in provider: ${reason}`);
		}
	}
	if (providers.length === 0) lines.push(zh ? "  未启用任何服务商。" : "  No providers are enabled.");
	const auto = data.autoUpdate;
	if (auto?.status === "updated" && auto.restartRequired) {
		lines.push(zh
			? `  插件已自动更新到 v${auto.version ?? auto.latestVersion ?? "?"}，重启 DSH 后生效。`
			: `  Plugin auto-updated to v${auto.version ?? auto.latestVersion ?? "?"}; restart DSH to apply.`);
	} else if (auto?.status === "available") {
		const detail = typeof auto.message === "string" && auto.message.length > 0 ? auto.message : "";
		lines.push(zh
			? `  插件有新版本 v${auto.latestVersion ?? "?"}，但自动更新未成功${detail ? `：${detail}` : ""}。请手动更新。`
			: `  Plugin update v${auto.latestVersion ?? "?"} is available, but the automatic update failed${detail ? `: ${detail}` : ""}. Update it manually.`);
	} else if (auto?.status === "unconfirmed" && auto.message) {
		lines.push(zh ? `  插件更新暂缓，等待第二个来源确认: ${auto.message}` : `  Plugin update withheld until a second source confirms it: ${auto.message}`);
	} else if (auto?.status === "error" && auto.message) {
		lines.push(zh ? `  自动更新检查失败: ${auto.message}` : `  Auto-update check failed: ${auto.message}`);
	}
	const failoverSummary = renderFailoverSummary(data.failover, lang);
	if (failoverSummary !== "") lines.push(failoverSummary);
	return lines.join("\n");
}

/** One-line failover summary for the widget and the /provider-usage output. */
function renderFailoverSummary(failover, lang) {
	if (!failover || failover.enabled !== true) return "";
	const zh = !isEnglishLocale(lang);
	const chain = Array.isArray(failover.chain) ? failover.chain : [];
	const health = Array.isArray(failover.health) ? failover.health : [];
	const blocked = health.filter((record) => record.blocked === true).length;
	const halfOpen = health.filter((record) => record.halfOpen === true).length;
	const decision = failover.lastDecision;
	const last = decision && decision.to
		? `${routeLabel(decision.from)} → ${routeLabel(decision.to)}`
		: (zh ? "尚无切换" : "no switch yet");
	return zh
		? `  自动切换: 已启用 · 候选 ${chain.length} 个 · 阻断 ${blocked} / 半开 ${halfOpen} · 最近: ${last}`
		: `  Failover: on · ${chain.length} candidate(s) · blocked ${blocked} / half-open ${halfOpen} · last: ${last}`;
}

/** Multi-line failover status used by `/provider-usage failover`. */
function renderFailoverDetails(failover, lang) {
	const zh = !isEnglishLocale(lang);
	if (!failover) return zh ? "自动切换: 尚未初始化" : "Failover: not initialized";
	const lines = [];
	lines.push(zh
		? `自动切换: ${failover.enabled ? "已启用" : "未启用"}`
		: `Failover: ${failover.enabled ? "on" : "off"}`);
	lines.push(zh
		? `余额回退策略: ${failover.balancePolicy ?? "never"}`
		: `Balance policy: ${failover.balancePolicy ?? "never"}`);
	if (failover.current) {
		lines.push(zh
			? `当前使用: ${routeLabel(failover.current)}`
			: `Current: ${routeLabel(failover.current)}`);
	}
	const chain = Array.isArray(failover.chain) ? failover.chain : [];
	lines.push(zh ? "候选链:" : "Candidates:");
	if (chain.length === 0) lines.push(zh ? "  （首次请求时自动发现）" : "  (discovered on the first request)");
	for (const [index, route] of chain.entries()) {
		lines.push(`  ${index + 1}. ${route.provider}/${route.model}${route.usage ? ` [${route.usage}]` : ""}`);
	}
	const health = Array.isArray(failover.health) ? failover.health : [];
	lines.push(zh ? "健康状态:" : "Health:");
	if (health.length === 0) lines.push(zh ? "  （全部正常）" : "  (all healthy)");
	for (const record of health) {
		const state = record.blocked
			? (zh ? `阻断至 ${formatWhen(record.blockedUntil, lang)}` : `blocked until ${formatWhen(record.blockedUntil, lang)}`)
			: (record.halfOpen ? (zh ? "半开探测中" : "half-open probe") : (zh ? "已恢复" : "recovered"));
		const strikes = Number.isInteger(record.strikes) && record.strikes > 0
			? (zh ? ` · 连击 ${record.strikes}` : ` · strikes ${record.strikes}`)
			: "";
		const message = typeof record.message === "string" && record.message !== "" ? ` · ${record.message}` : "";
		lines.push(`  ${record.provider}: ${record.code ?? "?"} · ${state}${strikes}${message}`);
	}
	const decision = failover.lastDecision;
	if (decision) {
		const when = formatWhen(decision.at, lang);
		lines.push(zh
			? `最近决策: ${routeLabel(decision.from)} → ${routeLabel(decision.to)} · ${decision.reason ?? "?"}${when ? ` · ${when}` : ""}${decision.balance ? " · 余额回退" : ""}`
			: `Last decision: ${routeLabel(decision.from)} → ${routeLabel(decision.to)} · ${decision.reason ?? "?"}${when ? ` · ${when}` : ""}${decision.balance ? " · balance fallback" : ""}`);
	}
	if (failover.lastError?.message) {
		lines.push(zh ? `最近错误: ${failover.lastError.message}` : `Last error: ${failover.lastError.message}`);
	}
	return lines.join("\n");
}

/** Render a route pair without assuming either side exists. */
function routeLabel(route) {
	if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return "—";
	return `${route.provider}/${route.model}`;
}

/** Locale-stable timestamp for command output. */
function formatWhen(value, lang) {
	if (typeof value !== "string" || value === "") return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	return date.toLocaleString(isEnglishLocale(lang) ? "en-US" : "zh-CN", { hour12: false });
}

/**
 * Migration shim: delete a route row this plugin owns but an older build
 * leaked past its fiber. `webServer.register()` returns a disposer rather than
 * owning the row, so a registration made outside `ctx.effect` can outlive a
 * reload and make the next apply fail with a duplicate-route error.
 */
function dropStaleRoute(ctx, path) {
	try {
		for (const table of [ctx.webServer?.exact, ctx.webServer?.prefixes]) {
			if (table instanceof Map) table.delete(path);
		}
	} catch {
		// fall through: the duplicate-route error is still actionable
	}
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} config - the resolved plugin config.
 */
export function apply(ctx, config = {}) {
	const readConfig = makeConfigReader(ctx, config);
	const packageDir = fileURLToPath(new URL("..", import.meta.url));
	const profileDir = typeof process.env.DSH_PROFILE_DIR === "string" && process.env.DSH_PROFILE_DIR.length > 0
		? process.env.DSH_PROFILE_DIR
		: typeof ctx.profileContext?.dir === "string" ? ctx.profileContext.dir : "";
	const autoUpdate = startAutoUpdate({
		packageDir,
		profileDir,
		packageName: NPM_PACKAGE,
		currentVersion: CURRENT_VERSION,
		getConfig: () => {
			const current = readConfig();
			return { autoUpdate: current.autoUpdate, autoUpdateCheckHours: current.autoUpdateCheckHours };
		},
		logger: ctx.logger
	});
	ctx.effect(() => () => autoUpdate.dispose(), "dsh-multi-provider-usage: auto update");

	// Host-side cache: one in-flight promise + a TTL per provider, so several
	// open tabs or the command never hammer the vendor APIs. The key includes
	// the resolved source and the active dsh-opencode-go account, so a settings
	// switch or an account auto-switch never serves the previous account.
	/** @type {Map<string, { at: number, key: string, promise: Promise<any>, pending: boolean, value: any, lastGood?: any }>} */
	const providerCache = new Map();

	/**
	 * Drop the cached reads so the next poll re-reads upstream with the saved
	 * settings, while keeping each provider's last good read: an upstream blip
	 * right after a save must still have numbers to show. The identity check in
	 * `readProvider` keeps a changed account/source from being served the old
	 * account's data.
	 */
	const invalidateProviderCache = () => {
		for (const [id, entry] of providerCache) {
			providerCache.set(id, { at: 0, key: entry.key, promise: undefined, pending: false, value: undefined, lastGood: entry.lastGood });
		}
	};

	// ── automatic failover ─────────────────────────────────────────────────
	// The model-request hook may not await the quota endpoints: it reads the
	// latest snapshot synchronously and only asks for a background refresh when
	// that snapshot is stale. The widget route and the command feed the same
	// snapshot, so a visible widget also keeps failover current.
	/** @type {{ at: number, data: any } | null} */
	let latestUsage = null;
	/** @type {Promise<any> | null} */
	let usageRefresh = null;
	const collectUsageForRuntime = async (force) => {
		const data = await collectUsage(ctx, readConfig, providerCache, force);
		latestUsage = { at: Date.now(), data };
		return data;
	};
	const usageSnapshot = () => latestUsage;
	const refreshUsageForRuntime = () => {
		if (usageRefresh !== null) return usageRefresh;
		usageRefresh = collectUsageForRuntime(false).finally(() => {
			usageRefresh = null;
		});
		return usageRefresh;
	};
	// Model-selection write-back: an automatic switch appends a
	// `model/selection` event to the session, so the composer's model picker
	// follows the fallback (and switches back when the primary recovers). Only
	// this session's selection moves — the profile's default model is untouched,
	// and a selection the user picks by hand is never overwritten (the engine
	// listens for those events and stops auto-syncing that session).
	const syncSessionSelection = (sessionId, route, reasoningEffort) => {
		try {
			const agent = ctx.agents?.get?.(sessionId);
			if (agent === null || typeof agent !== "object") return null;
			const session = agent.session;
			if (session === null || typeof session !== "object" || typeof session.append !== "function") return null;
			const selection = { provider: route.provider, model: route.model };
			if (typeof reasoningEffort === "string" && reasoningEffort.length > 0) selection.reasoningEffort = reasoningEffort;
			const event = session.append("model/selection", selection);
			return typeof event?.seq === "number" ? event.seq : null;
		} catch (error) {
			try {
				ctx.logger?.warn?.(`dsh-multi-provider-usage: failover: cannot sync model selection: ${error instanceof Error ? error.message : String(error)}`);
			} catch {
				// logging is best-effort
			}
			return null;
		}
	};
	let failover = null;
	try {
		failover = installFailover(ctx, {
			readConfig,
			// Provider ids this host registers; the allowlist drops unknown ids.
			knownProviders: Object.keys(PROVIDER_REGISTRY),
			getUsageSnapshot: usageSnapshot,
			refreshUsage: refreshUsageForRuntime,
			syncSelection: syncSessionSelection,
			// Persist cooldowns next to the profile so a restart does not send
			// the first request into a subscription that is still exhausted.
			healthStore: createFailoverHealthStore(profileDir, ctx.logger),
			logger: ctx.logger
		});
		ctx.effect(() => () => failover.dispose(), "dsh-multi-provider-usage: failover");
	} catch (error) {
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: failover unavailable: ${error instanceof Error ? error.message : String(error)}`);
		} catch {
			// logging is best-effort
		}
	}
	const failoverStatus = () => {
		try {
			return failover?.getStatus?.() ?? { enabled: false };
		} catch {
			return { enabled: false };
		}
	};

	// ── runtime x-opencode-session injection ───────────────────────────────
	// The GO gateway rejects chat-completion requests without
	// `x-opencode-session`. Wrap globalThis.fetch once and stand on the
	// official `llm/stream` waterfall to learn the per-call harness session id.
	// The listener is always registered and re-reads the config on every call,
	// so toggling `injectSessionHeader` hot-applies instead of needing a restart.
	patchFetch();
	try {
		ctx.effect(() => ctx.on("llm/stream", (options, next) => {
			const config = readConfig();
			if (!config.injectSessionHeader) return next();
			const info = {
				provider: options.provider ?? null,
				hasSessionId: options.sessionId !== void 0,
				base: null,
				baseFrom: /** @type {"settings" | "config" | null} */ (null)
			};
			if (options.sessionId === void 0) {
				recordStream(info);
				return next();
			}
			const providers = unwrap(liveEntryConfig(ctx, PI_AI_ENTRY_SOURCES)?.providers);
			const configured = providers?.[options.provider]?.baseURL;
			const fallback = config.opencodeGoBaseUrl;
			const base = typeof configured === "string" && configured.length > 0 ? configured : fallback;
			info.base = typeof base === "string" ? base : null;
			info.baseFrom = typeof configured === "string" && configured.length > 0 ? "settings" : "config";
			recordStream(info);
			if (typeof base !== "string" || base.length === 0) return next();
			return withSession(next(), { sessionId: String(options.sessionId), base });
		}), "dsh-multi-provider-usage: session header");
	} catch {
		// A composition without the llm/stream waterfall still gets the widget
		// and the quota routes; only this optional chat-header fix is lost.
	}

	// ── update check (npm) ─────────────────────────────────────────────────
	// Checks the registry at most once per UPDATE_CHECK_INTERVAL_MS; failures
	// are silent. The plugin only reports — upgrading stays a user action.
	/** @type {{ at: number, latest: string | null, ok: boolean } | null} */
	let updateState = null;
	const checkForUpdate = async (config) => {
		if (!config.updateCheck) return null;
		const now = Date.now();
		// A successful answer is fresh for a day; a failed one (offline, registry
		// down) is retried after an hour instead of hiding behind the daily window.
		if (updateState !== null && now - updateState.at < (updateState.ok ? UPDATE_CHECK_INTERVAL_MS : UPDATE_RETRY_MS)) return updateState;
		const snapshot = { at: now, latest: null, ok: false };
		try {
			const res = await fetch(`https://registry.npmjs.org/${NPM_PACKAGE}/latest`, {
				signal: AbortSignal.timeout(10_000)
			});
			if (res.ok) {
				const json = await readJsonWithLimit(res);
				snapshot.ok = true;
				if (typeof json?.version === "string" && isNewerVersion(json.version, CURRENT_VERSION)) {
					snapshot.latest = json.version;
				}
			}
		} catch {
			// offline / registry hiccup — keep the previous result, refresh later
			snapshot.latest = updateState?.latest ?? null;
		}
		updateState = snapshot;
		return snapshot;
	};
	const updateInfoOf = (config) => {
		const st = updateState;
		if (!config.updateCheck || st === null || st.latest === null) {
			return { current: CURRENT_VERSION, available: false, latest: null };
		}
		return { current: CURRENT_VERSION, available: true, latest: st.latest };
	};

	// Kick off the first check shortly after boot (non-blocking).
	void checkForUpdate(readConfig()).catch(() => {});

	/** JSON response helper shared by the usage and settings routes. */
	const sendJson = (res, statusCode, body) => {
		res.statusCode = statusCode;
		res.setHeader("content-type", "application/json; charset=utf-8");
		res.setHeader("cache-control", "no-store");
		res.end(JSON.stringify(body));
	};

	/** RFC 7232 If-None-Match comparison: any listed tag equal to ours counts. */
	const etagMatches = (header, etag) => {
		if (typeof header !== "string" || header.length === 0) return false;
		return header.split(",").some((part) => {
			const tag = part.trim();
			return tag === etag || tag === `W/${etag}` || tag === "*";
		});
	};

	// ── same-origin / Host fence ───────────────────────────────────────────
	// Both routes are registered on the root web server, outside DSH's `/api`
	// transport, so they do not inherit its Host/Origin fence. This mirrors that
	// fence (`isTrustedApiRequest` in @deepseek-ai/dsh-client-connection): the
	// Host must be ours — loopback, or an authority the deployment declares —
	// `sec-fetch-site: cross-site` is refused, and an attached Origin must name
	// the same authority as the Host. The Host allow-list is what closes DNS
	// rebinding (a rebound page forges Host and Origin together); the Origin
	// agreement is what closes a plain cross-site request.
	//
	// `trustedHosts` is the connection service's list (the Web composition puts
	// the LAN IP literals there). A composition without that service keeps the
	// agreement check but drops the authority allow-list, so a headless
	// composition is never locked out of its own routes by a missing service.
	const connectionTrustedHosts = () => {
		try {
			const connection = typeof ctx.get === "function" ? ctx.get("connection") : null;
			const hosts = connection?.trustedHosts;
			return Array.isArray(hosts) ? hosts.filter((host) => typeof host === "string" && host.length > 0) : null;
		} catch {
			return null;
		}
	};
	const isLoopbackHostname = (hostname) => {
		if (hostname === "localhost" || hostname === "[::1]") return true;
		const parts = hostname.split(".");
		return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
	};
	const matchesTrustedHost = (hostUrl, trustedHosts) => trustedHosts.some((entry) => {
		let entryUrl;
		try {
			entryUrl = new URL(`http://${entry}`);
		} catch {
			return false;
		}
		// An entry with an explicit port matches that exact authority; a
		// port-less entry matches the hostname on any port (the shape the CLI
		// derives for LAN serving, where the port may be OS-assigned).
		return entryUrl.port === "" ? entryUrl.hostname === hostUrl.hostname : entryUrl.host === hostUrl.host;
	});
	const sameOrigin = (req) => {
		const host = req.headers?.host;
		if (typeof host !== "string" || host.length === 0) return false;
		let hostUrl;
		try {
			hostUrl = new URL(`http://${host}`);
		} catch {
			return false;
		}
		const trustedHosts = connectionTrustedHosts();
		if (trustedHosts !== null && !isLoopbackHostname(hostUrl.hostname) && !matchesTrustedHost(hostUrl, trustedHosts)) return false;
		if (req.headers?.["sec-fetch-site"] === "cross-site") return false;
		const origin = req.headers?.origin;
		if (typeof origin !== "string" || origin.length === 0) return true;
		try {
			return new URL(origin).host === hostUrl.host;
		} catch {
			return false;
		}
	};
	const refuseCrossOrigin = (res) => sendJson(res, 403, { ok: false, error: "cross-origin request refused" });

	const handleUsage = async (req, res) => {
		try {
			if (req.method !== "GET" && req.method !== "HEAD") {
				sendJson(res, 405, { ok: false, error: "method not allowed" });
				return;
			}
			if (!sameOrigin(req)) {
				refuseCrossOrigin(res);
				return;
			}
			const config = readConfig();
			const url = new URL(req.url ?? USAGE_ROUTE_PATH, "http://127.0.0.1");
			const force = url.searchParams.get("refresh") === "1" || url.searchParams.get("force") === "1";
			void checkForUpdate(config).catch(() => {});
			const data = await collectUsageForRuntime(force);
			// An empty provider list is the configured "nothing enabled" state,
			// not a failure: it answers 200 so the widget renders its own
			// localized empty hint instead of an error line.
			const status = data.providers.length === 0 || data.ok || data.providers.some((provider) => provider.status === "ok") ? 200 : 502;
			const payload = {
				...data,
				providerOrder: config.providerOrder,
				autoUpdate: autoUpdate.getState(),
				update: updateInfoOf(config),
				failover: failoverStatus(),
				// `active` also reflects whether the fetch wrapper is still installed:
				// a later plugin that replaces globalThis.fetch silently disables it.
				sessionHeader: {
					active: config.injectSessionHeader,
					// Whether the fetch wrapper is still the installed globalThis.fetch: a
					// later plugin that replaces fetch silently disables the injection.
					installed: sessionDiag().active === true,
					installReason: sessionDiag().reason ?? null,
					count: sessionHeaderCount(),
					diag: sessionDiag()
					}
			};
			if (status !== 200) {
				sendJson(res, status, payload);
				return;
			}
			// Negotiated caching: an unchanged document answers 304 with no body,
			// so idle and multi-tab clients stop re-downloading the same JSON.
			// The tag covers the quota document only: the live session-header
			// counters (count / diag / lastStream) move on their own schedule, and
			// folding them in would invalidate the document on every chat turn —
			// defeating both the 304 and the idle poll backoff built on it. The
			// response body still carries them.
			const body = JSON.stringify(payload);
			// Derived estimates move on their own clock (elapsedDays and
			// runsOutInDays are floats recomputed from Date.now()), so they are
			// left out of the tag too: otherwise every Command Code poll is a
			// fresh document and the 304 can never hit.
			const tagSource = JSON.stringify({
				...payload,
				providers: payload.providers.map((provider) => {
					if (provider === null || typeof provider !== "object") return provider;
					if (provider.meta === null || typeof provider.meta !== "object") return provider;
					const { projection: _projection, ...stableMeta } = provider.meta;
					return { ...provider, meta: stableMeta };
				}),
				sessionHeader: { active: payload.sessionHeader.active }
			});
			const etag = `"${createHash("sha1").update(tagSource).digest("hex")}"`;
			if (etagMatches(req.headers?.["if-none-match"], etag)) {
				res.statusCode = 304;
				res.setHeader("etag", etag);
				res.end();
				return;
			}
			res.statusCode = 200;
			res.setHeader("content-type", "application/json; charset=utf-8");
			res.setHeader("cache-control", "no-store");
			res.setHeader("etag", etag);
			res.end(body);
		} catch (error) {
			const config = readConfig();
			sendJson(res, 502, {
				ok: false,
				error: truncateErrorText(error instanceof Error ? error.message : String(error)),
				providers: [],
				enabled: [],
				providerOrder: config.providerOrder,
				fallback: error?.fallback ?? null
			});
		}
	};

	// ── settings page support ──────────────────────────────────────────────
	// DSH 2.x keys a plugin's settings page by its profile entry id and only
	// exposes volatile fields through `settings.describe()`. The custom page
	// persists through this route, so it works even when the auto-generated
	// "Plugin configuration" form is the only other view.
	const settingsServiceNow = () => {
		try {
			return typeof ctx.get === "function" ? ctx.get("settings") : null;
		} catch {
			return null;
		}
	};
	const settingsNamespaceNow = () => {
		try {
			const id = ctx?.fiber?.entry?.options?.id;
			if (typeof id === "string" && id.length > 0) return id;
		} catch {
			// a fiber with no owning entry falls back to the exported namespace
		}
		return namespace;
	};
	const settingsDescriptorNow = (settings, ns) => {
		try {
			return (settings.describe({ redactSecrets: true }) ?? []).find((entry) => entry.ns === ns) ?? null;
		} catch {
			return null;
		}
	};

	/**
	 * Non-network detection snapshot for the settings page and diagnostics.
	 * It resolves credentials only to answer "is this provider configured?";
	 * values never leave this function.
	 */
	const detectProvider = async (id, config) => {
		const resolver = makeCredentialResolver(ctx);
		if (id === "opencode-go") {
			const { info, service, probe } = opencodeGoProbe(ctx);
			const refs = credentialRefsFor(id, config, info, ctx);
			const credential = await resolver(refs);
			const integration = config.opencodeGoSource === "opencode-go"
				? (info.found && info.enabled !== false && service !== null)
				: false;
			const fallback = config.opencodeGoSource === "opencode-go" && !integration
				? {
					from: "opencode-go",
					reason: !info.found ? "not-installed" : info.enabled === false ? "entry-disabled" : "service-unavailable",
					message: !info.found
						? "dsh-opencode-go is not installed, or its profile entry is inactive"
						: info.enabled === false
							? "dsh-opencode-go is installed but disabled in this profile"
							: "dsh-opencode-go does not expose the opencodeGoUsage service (unsupported version)"
				}
				: null;
			let consoleInfo = { enabled: config.opencodeConsoleEnabled, configured: false, source: null, orgId: null, error: null };
			try {
				consoleInfo = await opencodeConsoleStatus({
					warn: makeWarn(ctx),
					config: {
						enabled: config.opencodeConsoleEnabled,
						apiKeyEnv: config.opencodeConsoleApiKeyEnv,
						orgId: config.opencodeConsoleOrgId,
						authFile: config.opencodeConsoleAuthFile,
						dbFile: config.opencodeConsoleDbFile
					},
					resolveCredential: resolver
				});
			} catch (error) {
				consoleInfo = {
					enabled: config.opencodeConsoleEnabled,
					configured: false,
					source: null,
					orgId: null,
					error: error instanceof Error ? error.message : String(error)
				};
			}
			return {
				id,
				name: providerInfo(id).name,
				enabled: config.opencodeGoEnabled,
				configured: integration || credential !== null,
				credentialRef: credential?.ref ?? refs[0] ?? null,
				source: integration ? "opencode-go" : "builtin",
				requested: config.opencodeGoSource,
				account: info.account,
				accounts: info.accounts,
				version: opencodeGoVersion(),
				entryFound: info.found,
				entryEnabled: info.enabled,
				service: service !== null,
				compatible: integration,
				fallback,
				console: consoleInfo,
				opencodeGo: {
					...publicOpencodeGoProbe(probe),
					service: service !== null,
					compatible: integration,
					account: info.account,
					accounts: info.accounts
				}
			};
		}
		if (id === "command-code") {
			const credential = await resolver(credentialRefsFor(id, config, null, ctx));
			const authFile = readCommandCodeAuthFile(config.commandCodeAuthFile);
			return {
				id,
				name: providerInfo(id).name,
				enabled: config.commandCodeEnabled,
				configured: credential !== null || authFile !== null,
				credentialRef: credential?.ref ?? config.commandCodeApiKeyEnv,
				source: credential !== null ? "credential" : authFile !== null ? "auth-file" : null,
				authFile: authFile?.path ?? null,
				account: authFile?.userName ? { ref: authFile.path, id: null, name: authFile.userName } : null
			};
		}
		const refs = glmCredentialRefs(ctx, config);
		const credential = await resolver(refs);
		// In auto mode the harness's own GLM model route decides which Code Plan
		// version is asked first and which credential answers; report both so the
		// settings page can show more than a bare "auto-detect" and the user can
		// see which key was used when the machine carries two of them.
		const routed = glmModelRouteRefs(ctx);
		const credentialSource = credential === null
			? null
			: config.glmApiKeyEnvChosen === true && credential.ref === config.glmApiKeyEnv
				? "configured"
				: routed.includes(credential.ref) ? "route" : "fallback";
		const hint = credential === null ? null : glmRegionHintFor(ctx, credential.ref);
		return {
			id,
			name: providerInfo(id).name,
			enabled: config.glmEnabled,
			configured: credential !== null,
			credentialRef: credential?.ref ?? refs[0] ?? "",
			source: credential === null ? null : `credential:${credential.ref}`,
			region: config.glmRegion,
			baseUrl: config.glmBaseUrl || (config.glmRegion === "zai" ? GLM_ZAI_BASE_URL : config.glmRegion === "bigmodel" ? GLM_BIGMODEL_BASE_URL : null),
			...(credentialSource === null ? {} : { credentialSource }),
			...(hint === null ? {} : { regionHint: hint.kind, regionHintFrom: hint.source })
		};
	};

	const detectionPayload = async () => {
		const config = readConfig();
		const entries = await Promise.all(PROVIDER_IDS.map(async (id) => {
			try {
				return [id, await detectProvider(id, config)];
			} catch (error) {
				return [id, {
					id,
					name: providerInfo(id).name,
					enabled: providerEnabled(id, config),
					configured: false,
					error: error instanceof Error ? error.message : String(error)
				}];
			}
		}));
		return {
			providerOrder: config.providerOrder,
			providers: Object.fromEntries(entries),
			enabled: PROVIDER_IDS.filter((id) => providerEnabled(id, config)),
			autoUpdate: autoUpdate.getState(),
			locale: config.locale
		};
	};

	const readRequestBody = async (req) => {
		let body = "";
		for await (const chunk of req) {
			body += chunk;
			if (body.length > 64_000) throw new Error("request body too large");
		}
		return body;
	};

	/** Validate and whitelist a settings patch; returns null when nothing valid is present. */
	const cleanSettingsPatch = (input) => {
		if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
		const patch = {};
		const bools = ["failoverEnabled", "failoverSyncSelection", "opencodeGoEnabled", "opencodeConsoleEnabled", "commandCodeEnabled", "glmEnabled", "updateCheck", "autoUpdate", "injectSessionHeader"];
		for (const key of bools) {
			if (typeof input[key] === "boolean") patch[key] = input[key];
		}
		if (input.opencodeGoSource === "opencode-go" || input.opencodeGoSource === "builtin") {
			patch.opencodeGoSource = input.opencodeGoSource;
		}
		if (Array.isArray(input.providerOrder)) patch.providerOrder = normalizeProviderOrder(input.providerOrder);
		if (GLM_REGIONS.includes(input.glmRegion)) patch.glmRegion = input.glmRegion;
		const strings = [
			"opencodeGoApiKeyEnv",
			"opencodeGoBaseUrl",
			"opencodeConsoleApiKeyEnv",
			"opencodeConsoleOrgId",
			"opencodeConsoleAuthFile",
			"opencodeConsoleDbFile",
			"opencodeConsoleBaseUrl",
			"commandCodeApiKeyEnv",
			"commandCodeBaseUrl",
			"commandCodeAuthFile",
			"glmApiKeyEnv",
			"glmBaseUrl"
		];
		// Where credentials end up is a security setting, not a free-text one: a
		// base URL must be https (or a loopback http) without user info, query or
		// fragment, and an env name must be a plain identifier. Anything else is
		// dropped from the patch rather than normalized into something else.
		// The empty string is a real value, not an invalid one: it unsets the
		// override so the automatic choice applies again (the schema default for
		// a credential ref, the region/route default for a base URL). The settings
		// page clears a credential field exactly that way, so rejecting "" here
		// would make "back to auto" unsaveable.
		const baseUrlKeys = new Set(["opencodeGoBaseUrl", "opencodeConsoleBaseUrl", "commandCodeBaseUrl", "glmBaseUrl"]);
		const apiKeyEnvKeys = new Set(["opencodeGoApiKeyEnv", "opencodeConsoleApiKeyEnv", "commandCodeApiKeyEnv", "glmApiKeyEnv"]);
		for (const key of strings) {
			const value = input[key];
			if (typeof value !== "string" || value.length > 500 || /[\r\n]/.test(value)) continue;
			const trimmed = value.trim();
			const unset = trimmed === "";
			if (baseUrlKeys.has(key) && !unset && !isValidBaseUrl(trimmed)) continue;
			if (apiKeyEnvKeys.has(key) && !unset && !isValidApiKeyEnvName(trimmed)) continue;
			patch[key] = trimmed;
		}
		if (typeof input.cacheMs === "number" && Number.isFinite(input.cacheMs) && input.cacheMs >= 0 && input.cacheMs <= 3_600_000) {
			patch.cacheMs = Math.round(input.cacheMs);
		}
		if (typeof input.autoUpdateCheckHours === "number" && Number.isFinite(input.autoUpdateCheckHours) && input.autoUpdateCheckHours >= 1 && input.autoUpdateCheckHours <= 168) {
			patch.autoUpdateCheckHours = Math.round(input.autoUpdateCheckHours);
		}
		return Object.keys(patch).length === 0 ? null : patch;
	};

	const handleSettings = async (req, res) => {
		const method = req.method ?? "GET";
		if (method !== "GET" && method !== "POST") {
			res.statusCode = 405;
			res.end();
			return;
		}
		// The read side exposes the settings document and the detect snapshot
		// (credential refs, account names, auth-file paths), so it is fenced
		// exactly like the write side.
		if (!sameOrigin(req)) {
			refuseCrossOrigin(res);
			return;
		}
		const settings = settingsServiceNow();
		if (settings === null) {
			sendJson(res, 503, { ok: false, error: "the settings service is not available in this composition" });
			return;
		}
		const ns = settingsNamespaceNow();
		const descriptor = settingsDescriptorNow(settings, ns);
		if (descriptor === null) {
			sendJson(res, 503, {
				ok: false,
				namespace: ns,
				error: `settings namespace "${ns}" is not registered`,
				hint: "DSH derives this page from the plugin's exported Config; it must be active and declare at least one volatile field. Restart DSH after upgrading, and check that the profile entry id matches."
			});
			return;
		}
		if (method === "GET") {
			let detection = null;
			try {
				detection = await detectionPayload();
			} catch {
				detection = null;
			}
			sendJson(res, 200, {
				ok: true,
				namespace: descriptor.ns,
				revision: descriptor.revision ?? 0,
				value: descriptor.value ?? {},
				base: descriptor.base ?? {},
				user: descriptor.user ?? {},
				detection
			});
			return;
		}

		let body;
		try {
			body = JSON.parse((await readRequestBody(req)) || "{}");
		} catch {
			sendJson(res, 400, { ok: false, error: "invalid JSON body" });
			return;
		}
		const patch = cleanSettingsPatch(body?.patch);
		if (patch === null) {
			sendJson(res, 400, { ok: false, error: "missing or invalid patch object" });
			return;
		}
		try {
			await settings.update(ns, patch, Number.isInteger(body?.expectedRevision) ? body.expectedRevision : undefined);
			invalidateProviderCache();
			// A settings save is the natural point to act on a just-enabled
			// auto-update toggle instead of waiting for the next hourly tick.
			void autoUpdate.checkNow(true).catch(() => {});
			const next = settingsDescriptorNow(settings, ns);
			let detection = null;
			try {
				detection = await detectionPayload();
			} catch {
				detection = null;
			}
			sendJson(res, 200, { ok: true, revision: next?.revision ?? 0, detection });
		} catch (error) {
			if (error?.code === "SETTINGS_CONFLICT" || error?.name === "SettingsConflictError") {
				sendJson(res, 409, {
					ok: false,
					conflict: true,
					currentRevision: error.actual,
					error: "设置已被其他会话修改，请重新加载后再保存。"
				});
				return;
			}
			sendJson(res, 400, { ok: false, error: String(error?.message ?? error).slice(0, 500) });
		}
	};

	const handleFailover = async (req, res) => {
		if (!sameOrigin(req)) {
			refuseCrossOrigin(res);
			return;
		}
		const method = req.method ?? "GET";
		try {
			if (method === "GET") {
				sendJson(res, 200, {
					ok: true,
					available: failover !== null,
					status: failoverStatus()
				});
				return;
			}
			if (method !== "POST") {
				res.statusCode = 405;
				res.end();
				return;
			}
			let body;
			try {
				body = JSON.parse((await readRequestBody(req)) || "{}");
			} catch {
				sendJson(res, 400, { ok: false, error: "invalid JSON body" });
				return;
			}
			if (body?.action === "reset") {
				failover?.resetHealth?.();
				sendJson(res, 200, { ok: true, available: failover !== null, status: failoverStatus() });
				return;
			}
			if (body?.action === "refresh") {
				await failover?.refresh?.();
				sendJson(res, 200, { ok: true, available: failover !== null, status: failoverStatus() });
				return;
			}
			sendJson(res, 400, { ok: false, error: "unknown failover action" });
		} catch (error) {
			sendJson(res, 500, { ok: false, error: String(error?.message ?? error).slice(0, 500) });
		}
	};

	// Same-origin routes the browser widget and settings page use. Registered
	// through `ctx.effect` so a live plugin reload disposes the previous
	// registrations before the next apply.
	ctx.effect(() => {
		dropStaleRoute(ctx, USAGE_ROUTE_PATH);
		dropStaleRoute(ctx, SETTINGS_ROUTE_PATH);
		dropStaleRoute(ctx, FAILOVER_ROUTE_PATH);
		const owned = [
			{ kind: "exact", path: USAGE_ROUTE_PATH, handler: handleUsage },
			{ kind: "exact", path: SETTINGS_ROUTE_PATH, handler: handleSettings },
			{ kind: "exact", path: FAILOVER_ROUTE_PATH, handler: handleFailover }
		].map((route) => ({
			route,
			dispose: ctx.webServer.register(route)
		}));
		return () => {
			for (const { route, dispose } of owned) {
				// A newer fiber may already own this path. Releasing it only when
				// ours is still current keeps an overlapping reload from deleting
				// the replacement's route.
				try {
					const table = route.kind === "exact" ? ctx.webServer?.exact : ctx.webServer?.prefixes;
					if (table instanceof Map && table.get(route.path) !== route) continue;
				} catch {
					// no introspectable table: fall through to the normal disposer
				}
				if (typeof dispose === "function") dispose();
			}
		};
	}, "dsh-multi-provider-usage: routes");

	// Chat command so the numbers are reachable from a conversation too. Owned
	// by this fiber; a duplicate left by an older build only warns.
	try {
		ctx.effect(
			() => ctx.commands.register({
				name: COMMAND_NAME,
				description: "show OpenCode GO / Command Code / GLM Code Plan quota windows",
				handler: async (invocation) => {
					try {
						const config = readConfig();
						const words = String(invocation?.rawInput ?? "").trim().split(/\s+/).filter(Boolean);
						if (words[0] === "failover") {
							if (words[1] === "reset") {
								failover?.resetHealth?.();
								return {
									kind: "success",
									text: isEnglishLocale(config.locale) ? "Failover health reset." : "自动切换健康状态已重置。"
								};
							}
							return { kind: "success", text: renderFailoverDetails(failoverStatus(), config.locale) };
						}
						const data = await collectUsageForRuntime(false);
						data.autoUpdate = autoUpdate.getState();
						data.failover = failoverStatus();
						let text = renderUsageText(data, config.locale);
						const update = updateInfoOf(config);
						if (update.available && update.latest !== null) {
							text += isEnglishLocale(config.locale)
								? `\n\nUpdate available: v${update.latest} — run \`dsh plugin --profile <profile> add ${NPM_PACKAGE}@latest\` to upgrade.`
								: `\n\n发现新版本 v${update.latest} — 执行 \`dsh plugin --profile <profile> add ${NPM_PACKAGE}@latest\` 升级。`;
						}
						return { kind: data.ok ? "success" : "error", text };
					} catch (error) {
						return { kind: "error", text: error instanceof Error ? error.message : String(error) };
					}
				}
			}),
			"dsh-multi-provider-usage: command"
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (!/already registered/i.test(message)) throw error;
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: /${COMMAND_NAME} is still owned by a previous instance; the widget keeps working and a restart restores the command`);
		} catch {
			// logging is best-effort
		}
	}
}

/** Exposed for tests and diagnostics. */
export const PROVIDER_USAGE_INFO = {
	providers: PROVIDERS,
	providerIds: PROVIDER_IDS,
	usageRoute: USAGE_ROUTE_PATH,
	settingsRoute: SETTINGS_ROUTE_PATH,
	failoverRoute: FAILOVER_ROUTE_PATH,
	commandName: COMMAND_NAME,
	currentVersion: CURRENT_VERSION
};
