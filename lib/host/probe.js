// @ts-check
/**
 * dsh-multi-provider-usage - host half: live loader/config readers,
 * credential resolution and the dsh-opencode-go / DeepSeek account probes.
 * Split out of lib/index.js; behaviour is unchanged.
 */

import { readFileSync } from "node:fs";
import {
	DEFAULT_COMMAND_CODE_API_KEY_ENV,
	DEFAULT_COMMAND_CODE_BASE_URL,
	DEFAULT_GLM_API_KEY_ENV,
	DEFAULT_KIMI_API_KEY_ENV,
	DEFAULT_MINIMAX_API_KEY_ENV,
	DEFAULT_OPENCODE_API_KEY_ENV,
	DEFAULT_OPENCODE_BASE_URL,
	GLM_KNOWN_REFS,
	KIMI_KNOWN_REFS,
	MINIMAX_KNOWN_REFS,
	glmRegionHint,
	glmRouteKind,
	kimiRegionHint,
	kimiRouteKind,
	minimaxRegionHint,
	minimaxRouteKind
} from "../providers.js";
import { isCredentialRefName, uniqueStrings } from "../util.js";
import {
	DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV,
	DEFAULT_OPENCODE_CONSOLE_BASE_URL
} from "../opencode-console.js";
import { normalizeAllowedProviders } from "../failover.js";
import {
	DEFAULT_CACHE_MS,
	LOCALE_ENTRY_SOURCES,
	OPENCODE_GO_DEFAULT_ACCOUNT_REF,
	OPENCODE_GO_ENTRY_SOURCES,
	OPENCODE_GO_PACKAGE,
	OPENCODE_GO_USAGE_SERVICE,
	PI_AI_ENTRY_SOURCES,
	boolOr,
	numberOr,
	pluginRequire,
	stringOr,
	unwrap
} from "./common.js";
import { normalizeGlmRegion, normalizeGlmResetAutoUseBefore, normalizeKimiRegion, normalizeMinimaxRegion, normalizeOpencodeGoSource, normalizeProviderOrder } from "./normalize.js";

/**
 * Read another profile entry's resolved config from the loader. `sources` is
 * probed as (entry id, then package name); the first active match wins.
 * Returns `undefined` when no match is live yet — callers fall back to their
 * own defaults, so load order never blocks activation.
 */
export function liveEntryConfig(ctx, sources) {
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
 * The model-provider routes of the harness's own LLM adapter, flattened for
 * the per-vendor credential and region hints. Reads the same live `llm-pi-ai`
 * entry the session header fix reads; every field is unwrapped because config
 * values can be live refs. Only plain strings are kept, and a route without
 * either a recognizable id or base URL is still returned (the hint
 * classifiers ignore it).
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @returns {{ id: string, apiKeyEnv: string, baseURL: string }[]}
 */
export function modelRoutes(ctx) {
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
 * Stable hosts of the subscriptions this plugin accounts for. The provider id
 * of a model route is a user-chosen key, so the endpoint is the durable
 * identity when a route points at a known gateway.
 */
const USAGE_ROUTE_HOSTS = Object.freeze([
	["commandcode.ai", "command-code"],
	["opencode.ai", "opencode-go"],
	["deepseek.com", "deepseek-account"],
	["z.ai", "glm"],
	["bigmodel.cn", "glm"],
	["kimi.com", "kimi"],
	["kimi.ai", "kimi"],
	["moonshot.cn", "kimi"],
	["minimax.io", "minimax"],
	["minimaxi.com", "minimax"]
]);

/** Usage provider for one endpoint host, or null when it is not a known gateway. */
function usageForHost(hostname) {
	const host = String(hostname ?? "").toLowerCase();
	for (const [suffix, usage] of USAGE_ROUTE_HOSTS) {
		if (host === suffix || host.endsWith(`.${suffix}`)) return usage;
	}
	return null;
}

/**
 * Map user-chosen model-route provider ids to this plugin's usage provider ids
 * by their fixed endpoint. A provider id is only a key; the endpoint says which
 * subscription the route bills, so `my-command-code` pointing at
 * `api.commandcode.ai` still shares Command Code's quota and health.
 *
 * @param {{ id?: string, baseURL?: string }[]} routes - from {@link modelRoutes}.
 * @returns {Record<string, string>} provider id -> usage provider id.
 */
export function usageAliasesFromRoutes(routes) {
	const aliases = {};
	const ambiguous = new Set();
	for (const route of Array.isArray(routes) ? routes : []) {
		const id = typeof route?.id === "string" ? route.id.trim() : "";
		const baseURL = typeof route?.baseURL === "string" ? route.baseURL.trim() : "";
		if (id.length === 0 || baseURL.length === 0) continue;
		let hostname;
		try {
			hostname = new URL(baseURL).hostname;
		} catch {
			continue;
		}
		const usage = usageForHost(hostname);
		if (usage === null) continue;
		const existing = aliases[id];
		if (existing !== undefined && existing !== usage) {
			// One id pointed at two different subscriptions: the endpoint no
			// longer identifies it, so keep the provider id as the fallback
			// instead of guessing one of them.
			delete aliases[id];
			ambiguous.add(id);
			continue;
		}
		if (!ambiguous.has(id)) aliases[id] = usage;
	}
	return aliases;
}

/**
 * The Code Plan version implied by the configured GLM model route, for the
 * credential ref the quota read actually uses (null when nothing says).
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} ref
 * @returns {{ kind: "zai" | "bigmodel", source: string } | null}
 */
export function glmRegionHintFor(ctx, ref) {
	return hintedRegion(ctx, ref, glmRegionHint);
}

/** Which Kimi Code version the configured Kimi model route implies for a credential ref. */
export function kimiRegionHintFor(ctx, ref) {
	return hintedRegion(ctx, ref, kimiRegionHint);
}

/** Which MiniMax version the configured MiniMax model route implies for a credential ref. */
export function minimaxRegionHintFor(ctx, ref) {
	return hintedRegion(ctx, ref, minimaxRegionHint);
}

/**
 * Ask a vendor's route classifier which plan its model routes target for the
 * credential the quota read uses. An unreadable loader only loses the hint,
 * not the read.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} ref
 * @param {(routes: { id: string, apiKeyEnv: string, baseURL: string }[], ref: string) => any} hint
 */
function hintedRegion(ctx, ref, hint) {
	try {
		return hint(modelRoutes(ctx), ref);
	} catch {
		return null;
	}
}

/** Credential refs named by the configured routes one vendor classifier knows, in config order. */
function routeRefs(ctx, routeKind) {
	return uniqueStrings(
		modelRoutes(ctx)
			.filter((route) => routeKind(route.id, route.baseURL) !== null)
			.map((route) => route.apiKeyEnv)
	);
}

/** Credential refs named by the configured GLM model routes, in config order. */
export function glmModelRouteRefs(ctx) {
	return routeRefs(ctx, glmRouteKind);
}

/** Credential refs named by the configured Kimi model routes, in config order. */
export function kimiModelRouteRefs(ctx) {
	return routeRefs(ctx, kimiRouteKind);
}

/** Credential refs named by the configured MiniMax model routes, in config order. */
export function minimaxModelRouteRefs(ctx) {
	return routeRefs(ctx, minimaxRouteKind);
}

/**
 * Whether the user deliberately pinned a credential ref.
 *
 * The resolved config always carries the schema default, so a value-only check
 * cannot tell "untouched" from "explicitly chose the default ref". The loader
 * entry's raw options are the user layer beneath the schema defaults: a
 * non-empty field there is a deliberate choice and wins over route-based
 * auto-selection. Without readable raw options (tests, unusual hosts) only a
 * value other than the schema default counts.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {string} field - the ref's own config key (`glmApiKeyEnv`, …)
 * @param {string} value - the field's resolved value
 * @param {string} fallback - the field's schema default
 */
export function apiKeyEnvChosen(ctx, field, value, fallback) {
	const text = typeof value === "string" ? value.trim() : "";
	if (text === "") return false;
	if (text !== fallback) return true;
	try {
		const raw = ctx?.fiber?.entry?.options?.config;
		if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
			const chosen = typeof raw[field] === "string" ? raw[field].trim() : "";
			return chosen !== "";
		}
	} catch {
		// no readable user layer: the schema default stays neutral
	}
	return false;
}

/** Whether the user deliberately pinned the GLM credential ref (see apiKeyEnvChosen). */
export function glmApiKeyEnvChosen(ctx, value) {
	return apiKeyEnvChosen(ctx, "glmApiKeyEnv", value, DEFAULT_GLM_API_KEY_ENV);
}

/**
 * Credential refs for one two-host vendor's quota read, in priority order.
 *
 * An explicitly pinned ref wins. Otherwise the vendor's model route configured
 * in Models comes first: on a machine that carries both the China and the
 * international key, the route's key is the plan the harness's chat traffic
 * actually uses. The documented fallback order is the last resort.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, any>} config normalized config
 * @param {string} field - the ref's config key, whose `…Chosen` twin says whether it was pinned
 * @param {(ctx: any) => string[]} routeRefsFor
 * @param {string[]} knownRefs
 */
function twoHostCredentialRefs(ctx, config, field, routeRefsFor, knownRefs) {
	const pinned = config[field + "Chosen"] === true ? [config[field]] : [];
	return uniqueStrings([...pinned, ...routeRefsFor(ctx), ...knownRefs]).filter(isCredentialRefName);
}

/** Credential refs for the GLM quota read, in priority order. */
export function glmCredentialRefs(ctx, config) {
	return twoHostCredentialRefs(ctx, config, "glmApiKeyEnv", glmModelRouteRefs, GLM_KNOWN_REFS);
}

/** Credential refs for the Kimi Code quota read, in priority order. */
export function kimiCredentialRefs(ctx, config) {
	return twoHostCredentialRefs(ctx, config, "kimiApiKeyEnv", kimiModelRouteRefs, KIMI_KNOWN_REFS);
}

/** Credential refs for the MiniMax quota read, in priority order. */
export function minimaxCredentialRefs(ctx, config) {
	return twoHostCredentialRefs(ctx, config, "minimaxApiKeyEnv", minimaxModelRouteRefs, MINIMAX_KNOWN_REFS);
}

/**
 * Read the installed dsh-opencode-go version, or null when it is not installed.
 *
 * The package version is fixed for the process lifetime (installing or updating
 * a plugin is followed by a restart), yet this used to run `readFileSync` +
 * `JSON.parse` on every settings GET and every detection probe. Memoize the
 * answer — including "not installed" — so the request path stays off the
 * filesystem.
 */
let opencodeGoVersionMemo;
export function opencodeGoVersion() {
	if (opencodeGoVersionMemo !== undefined) return opencodeGoVersionMemo;
	try {
		const path = pluginRequire.resolve(`${OPENCODE_GO_PACKAGE}/package.json`);
		const pkg = JSON.parse(readFileSync(path, "utf8"));
		opencodeGoVersionMemo = typeof pkg?.version === "string" ? pkg.version : null;
	} catch {
		opencodeGoVersionMemo = null;
	}
	return opencodeGoVersionMemo;
}

/**
 * Find one loader entry by id or package name, including a disabled entry.
 * The difference between "not installed" and "installed but disabled" is what
 * the settings page and the fallback badge report.
 */
export function findLoaderEntry(ctx, sources) {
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
export function opencodeGoEntryInfo(ctx) {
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
export function opencodeGoService(ctx) {
	try {
		if (typeof ctx.get !== "function") return null;
		const service = ctx.get(OPENCODE_GO_USAGE_SERVICE);
		return service !== null && typeof service?.read === "function" ? service : null;
	} catch {
		return null;
	}
}

/**
 * The desktop account service that owns the DeepSeek Platform wallet, or null
 * when this host does not expose it. Like opencodeGoService, this is a soft
 * lookup: the plugin keeps working without the account UI.
 */
export function deepseekAccountService(ctx) {
	try {
		if (typeof ctx.get !== "function") return null;
		const service = ctx.get("deepseekAccount");
		return service !== null && typeof service?.getBalance === "function" ? service : null;
	} catch {
		return null;
	}
}

/** Client metadata for a host-side wallet read (the service validates it). */
export function deepseekAccountClient() {
	const version = typeof process.env.DSH_CLIENT_VERSION === "string" && process.env.DSH_CLIENT_VERSION.length > 0
		? process.env.DSH_CLIENT_VERSION
		: "0.0.0";
	return {
		version,
		locale: "en-US",
		timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
	};
}

/**
 * Read the active DeepSeek account's wallet balances. Returns undefined when
 * the host exposes no account service: that is "unknown", never "empty".
 */
export function readDeepseekAccountBalance(ctx) {
	const service = deepseekAccountService(ctx);
	if (service === null) return undefined;
	return service.getBalance(deepseekAccountClient());
}

/** Public (JSON-safe) view of an OpenCode GO probe result. */
export function publicOpencodeGoProbe(probe) {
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
export function opencodeGoProbe(ctx) {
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
export function makeWarn(ctx) {
	return (message) => {
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: ${message}`);
		} catch {
			// logging is best-effort
		}
	};
}

export function makeCredentialResolver(ctx) {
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
export function makeConfigReader(ctx, config) {
	return () => {
		const own = unwrap(config) ?? {};
		const localeEntry = liveEntryConfig(ctx, LOCALE_ENTRY_SOURCES) ?? {};
		const preference = unwrap(localeEntry.preference);
		const glmApiKeyEnv = stringOr(own.glmApiKeyEnv, DEFAULT_GLM_API_KEY_ENV);
		const kimiApiKeyEnv = stringOr(own.kimiApiKeyEnv, DEFAULT_KIMI_API_KEY_ENV);
		const minimaxApiKeyEnv = stringOr(own.minimaxApiKeyEnv, DEFAULT_MINIMAX_API_KEY_ENV);
		return {
			failoverEnabled: boolOr(own.failoverEnabled, true),
			failoverAllowedProviders: normalizeAllowedProviders(unwrap(own.failoverAllowedProviders)),
			// The engine reads this from the same object; leaving it out made the
			// documented switch unreachable (the engine default is true).
			failoverSyncSelection: boolOr(own.failoverSyncSelection, true),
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
			glmResetAutoUse: boolOr(own.glmResetAutoUse, true),
			glmResetAutoUseBefore: normalizeGlmResetAutoUseBefore(unwrap(own.glmResetAutoUseBefore)),
			kimiEnabled: boolOr(own.kimiEnabled, true),
			kimiApiKeyEnv,
			kimiApiKeyEnvChosen: apiKeyEnvChosen(ctx, "kimiApiKeyEnv", kimiApiKeyEnv, DEFAULT_KIMI_API_KEY_ENV),
			kimiBaseUrl: stringOr(own.kimiBaseUrl, ""),
			kimiRegion: normalizeKimiRegion(unwrap(own.kimiRegion)),
			minimaxEnabled: boolOr(own.minimaxEnabled, true),
			minimaxApiKeyEnv,
			minimaxApiKeyEnvChosen: apiKeyEnvChosen(ctx, "minimaxApiKeyEnv", minimaxApiKeyEnv, DEFAULT_MINIMAX_API_KEY_ENV),
			minimaxBaseUrl: stringOr(own.minimaxBaseUrl, ""),
			minimaxRegion: normalizeMinimaxRegion(unwrap(own.minimaxRegion)),
			cacheMs: Math.max(0, numberOr(own.cacheMs, DEFAULT_CACHE_MS)),
			updateCheck: boolOr(own.updateCheck, true),
			injectSessionHeader: boolOr(own.injectSessionHeader, true),
			providerOrder: normalizeProviderOrder(unwrap(own.providerOrder)),
			// DSH's own locale preference (live entry config); absent falls
			// back to zh (the browser decides when the user never picked).
			locale: typeof preference === "string" ? preference : "zh"
		};
	};
}
