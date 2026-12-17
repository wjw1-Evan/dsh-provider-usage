// @ts-check
/**
 * dsh-multi-provider-usage - host half: the provider registry (data-driven
 * provider descriptors) and the accessors built on it. Split out of
 * lib/index.js; behaviour is unchanged.
 */

import {
	DEFAULT_COMMAND_CODE_API_KEY_ENV,
	DEFAULT_DEEPSEEK_API_KEY_ENV,
	DEFAULT_OPENCODE_API_KEY_ENV,
	glmRouteSignature,
	kimiRouteSignature,
	minimaxRouteSignature,
	readCommandCode,
	readDeepSeek,
	readGlm,
	readKimi,
	readMinimax,
	readOpencodeGo
} from "../providers.js";
import { isCredentialRefName } from "../util.js";
import {
	deepseekAccountService,
	glmCredentialRefs,
	glmRegionHintFor,
	kimiCredentialRefs,
	kimiRegionHintFor,
	makeWarn,
	minimaxCredentialRefs,
	minimaxRegionHintFor,
	modelRoutes,
	opencodeGoEntryInfo,
	opencodeGoService
} from "./probe.js";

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
	deepseek: {
		enabled: (config) => config.deepseekEnabled === true,
		credentialRefs: (config) => [config.deepseekApiKeyEnv, DEFAULT_DEEPSEEK_API_KEY_ENV].filter(isCredentialRefName),
		// The DSH account service can answer instead of the API key, so its
		// presence is part of the identity.
		cacheKey: (config, _entry, ctx) => ["deepseek", config.deepseekApiKeyEnv, config.deepseekBaseUrl, deepseekAccountService(ctx) === null ? "key" : "account"].join("|"),
		entryInfo: () => null,
		read: async (ctx, config, entry, resolver) => readDeepSeek({
			warn: makeWarn(ctx),
			config: {
				apiKeyEnv: config.deepseekApiKeyEnv,
				baseUrl: config.deepseekBaseUrl
			},
			service: deepseekAccountService(ctx),
			locale: config.locale,
			resolveCredential: resolver
		})
	},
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
			glmRouteSignature(modelRoutes(ctx))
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
	},
	// Kimi Code and MiniMax share the two-host contract: the model route and
	// the region setting are part of the cache identity, because changing
	// either can change the plan (and with it the account) that answers.
	kimi: {
		enabled: (config) => config.kimiEnabled === true,
		credentialRefs: (config, _entry, ctx) => kimiCredentialRefs(ctx, config),
		cacheKey: (config, _entry, ctx) => [
			"kimi",
			config.kimiApiKeyEnv,
			config.kimiApiKeyEnvChosen ? "pinned" : "auto",
			config.kimiBaseUrl,
			config.kimiRegion,
			kimiRouteSignature(modelRoutes(ctx))
		].join("|"),
		entryInfo: () => null,
		read: async (ctx, config, entry, resolver) => readKimi({
			warn: makeWarn(ctx),
			config: {
				apiKeyEnv: config.kimiApiKeyEnv,
				baseUrl: config.kimiBaseUrl,
				region: config.kimiRegion
			},
			refs: kimiCredentialRefs(ctx, config),
			regionHint: (ref) => kimiRegionHintFor(ctx, ref),
			resolveCredential: resolver
		})
	},
	minimax: {
		enabled: (config) => config.minimaxEnabled === true,
		credentialRefs: (config, _entry, ctx) => minimaxCredentialRefs(ctx, config),
		cacheKey: (config, _entry, ctx) => [
			"minimax",
			config.minimaxApiKeyEnv,
			config.minimaxApiKeyEnvChosen ? "pinned" : "auto",
			config.minimaxBaseUrl,
			config.minimaxRegion,
			minimaxRouteSignature(modelRoutes(ctx))
		].join("|"),
		entryInfo: () => null,
		read: async (ctx, config, entry, resolver) => readMinimax({
			warn: makeWarn(ctx),
			config: {
				apiKeyEnv: config.minimaxApiKeyEnv,
				baseUrl: config.minimaxBaseUrl,
				region: config.minimaxRegion
			},
			refs: minimaxCredentialRefs(ctx, config),
			regionHint: (ref) => minimaxRegionHintFor(ctx, ref),
			resolveCredential: resolver
		})
	}
};

/** Whether a provider is enabled in a normalized config. */
export function providerEnabled(id, config) {
	const descriptor = PROVIDER_REGISTRY[id];
	return typeof descriptor?.enabled === "function" ? descriptor.enabled(config) === true : false;
}

/** Credential refs probed for a provider, in priority order. */
export function credentialRefsFor(id, config, entry, ctx) {
	const descriptor = PROVIDER_REGISTRY[id];
	if (typeof descriptor?.credentialRefs !== "function") return [];
	return descriptor.credentialRefs(config, entry, ctx);
}

/** Cache identity for one provider. */
export function cacheKeyFor(id, config, entry, ctx) {
	const descriptor = PROVIDER_REGISTRY[id];
	if (typeof descriptor?.cacheKey !== "function") return String(id);
	return descriptor.cacheKey(config, entry, ctx);
}
