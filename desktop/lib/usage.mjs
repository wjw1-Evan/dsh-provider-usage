// @ts-check
/**
 * Usage collection for the desktop companion.
 *
 * The browser widget runs inside the DSH host, so it gets caching, credential
 * resolution and transient-failure handling for free. The desktop panel is a
 * separate process, so this module rebuilds that behaviour on top of the same
 * provider adapters:
 *
 *   - one upstream read at a time per provider (a poll joins the in-flight read);
 *   - fresh results are reused for config.cacheMs, then served stale while a
 *     background read refreshes them;
 *   - a forced refresh never serves stale data;
 *   - a transport-level failure answers with the last good numbers (marked
 *     servedStale) instead of replacing them with an error card;
 *   - the cache is keyed by the whole relevant configuration, so switching an
 *     account, key reference or region never resurrects the previous account;
 *     a settings save drops only the providers whose identity changed, so
 *     changing the language or the refresh cadence costs no upstream request.
 *
 * Everything is injectable (clock, fetch, readers, credential resolver) so the
 * test suite runs offline.
 */

import { PROVIDER_READ_TIMEOUT_MS, carryBalance, carryOpencodeUsage, errorResult, settledValue } from "../../lib/usage-result.js";
import { readExtraUsage } from "../../lib/providers/extra-usage.js";
import { createHash } from "node:crypto";
import { createCredentialResolver } from "./credentials.mjs";
import { isVaultRef, normalizeDesktopConfig } from "./config.mjs";
import {
	DEEPSEEK_KNOWN_REFS,
	DEFAULT_OPENCODE_API_KEY_ENV,
	GLM_KNOWN_REFS,
	KIMI_KNOWN_REFS,
	MINIMAX_KNOWN_REFS,
	PROVIDER_IDS,
	PROVIDERS,
	providerInfo,
	readCommandCode,
	readDeepSeek,
	readGlm,
	readKimi,
	readMinimax,
	readOpencodeGo,
	withTimeout
} from "../../lib/providers.js";
import { isCredentialRefName, uniqueStrings } from "../../lib/util.js";

/** Provider metadata, in the order the panel shows tabs by default. */
export const DESKTOP_PROVIDERS = PROVIDERS;

/** @typedef {{ ref: string, value: string, source?: string } | null} CredentialHit */
/** @typedef {(refs: string[]) => Promise<CredentialHit>} CredentialResolver */

/** @param {unknown} value */
function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * The credential names one provider's reader asks the resolver for, in its
 * order: the configured name first, then the vendor's other documented names
 * (the OpenCode GO card also carries the console token).
 * @param {string} id
 * @param {ReturnType<typeof normalizeDesktopConfig>} config
 */
function providerCredentialRefs(id, config) {
	if (id === "opencode-go") {
		return uniqueStrings([config.opencodeGoApiKeyEnv, DEFAULT_OPENCODE_API_KEY_ENV, "OPENCODE_API_KEY", config.opencodeConsoleApiKeyEnv]);
	}
	const known = { deepseek: DEEPSEEK_KNOWN_REFS, glm: GLM_KNOWN_REFS, kimi: KIMI_KNOWN_REFS, minimax: MINIMAX_KNOWN_REFS }[id] ?? [];
	return uniqueStrings([config[id + "ApiKeyEnv"], ...known]);
}

/**
 * A cache key for the credential overrides one provider can see. Only the
 * names its reader asks for count, so saving the GLM key leaves the Kimi
 * cache valid. The values are hashed so a changed key invalidates the cache
 * without keeping a second plaintext copy in memory. The hash is only an
 * identity, never parsed back.
 * @param {Record<string, string> | undefined} credentials
 * @param {string[]} refs
 */
function credentialsSignature(credentials, refs) {
	if (!isRecord(credentials)) return "";
	const entries = refs
		.filter((ref) => Object.prototype.hasOwnProperty.call(credentials, ref))
		.sort()
		.map((ref) => `${ref}=${String(credentials[ref])}`);
	if (entries.length === 0) return "";
	return createHash("sha256").update(entries.join("\u0000")).digest("hex").slice(0, 16);
}

/**
 * Identity of one provider's data. Mirrors the host's `cacheKeyFor` for the
 * fields the desktop settings own; the OpenCode loader-entry part is absent
 * because the desktop process has no loader.
 * @param {string} id
 * @param {ReturnType<typeof normalizeDesktopConfig>} config
 */
function providerCacheKey(id, config) {
	const credentials = credentialsSignature(config.credentials, providerCredentialRefs(id, config));
	if (id === "opencode-go") {
		return [
			"opencode-go",
			config.opencodeGoSource,
			config.opencodeGoApiKeyEnv,
			config.opencodeGoBaseUrl,
			config.opencodeConsoleEnabled ? "console" : "no-console",
			config.opencodeConsoleApiKeyEnv,
			config.opencodeConsoleOrgId,
			config.opencodeConsoleAuthFile,
			config.opencodeConsoleDbFile,
			config.opencodeConsoleBaseUrl,
			credentials
		].join("|");
	}
	if (id === "command-code") {
		return [
			"command-code",
			config.commandCodeApiKeyEnv,
			config.commandCodeBaseUrl,
			config.commandCodeAuthFile,
			credentials
		].join("|");
	}
	if (id === "deepseek") {
		return ["deepseek", config.deepseekApiKeyEnv, config.deepseekBaseUrl, credentials].join("|");
	}
	if (id === "kimi" || id === "minimax") {
		// No DSH model routes in this process: the ref, the base URL and the
		// region setting are the whole identity.
		return [id, config[id + "ApiKeyEnv"], config[id + "BaseUrl"], config[id + "Region"], credentials].join("|");
	}
	if (id !== "glm") return [id, credentials].join("|");
	return [
		"glm",
		config.glmApiKeyEnv,
		config.glmBaseUrl,
		config.glmRegion,
		credentials
	].join("|");
}

/**
 * @param {{ config: any, resolveCredential: CredentialResolver, fetchImpl?: typeof fetch }} input
 */
function readOpencodeGoForDesktop({ config, resolveCredential, fetchImpl }) {
	return readOpencodeGo({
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
		resolveCredential,
		fetchImpl,
		// No DSH loader in this process: the adapter falls back to the public API.
		service: null,
		entry: null
	});
}

/**
 * @param {{ config: any, resolveCredential: CredentialResolver, fetchImpl?: typeof fetch }} input
 */
function readCommandCodeForDesktop({ config, resolveCredential, fetchImpl }) {
	return readCommandCode({
		config: {
			apiKeyEnv: config.commandCodeApiKeyEnv,
			baseUrl: config.commandCodeBaseUrl,
			authFile: config.commandCodeAuthFile
		},
		resolveCredential,
		fetchImpl
	});
}

/**
 * @param {{ config: any, resolveCredential: CredentialResolver, fetchImpl?: typeof fetch }} input
 */
function readDeepSeekForDesktop({ config, resolveCredential, fetchImpl }) {
	const refs = uniqueStrings([config.deepseekApiKeyEnv, ...DEEPSEEK_KNOWN_REFS]).filter(isCredentialRefName);
	return readDeepSeek({
		config: {
			apiKeyEnv: config.deepseekApiKeyEnv,
			baseUrl: config.deepseekBaseUrl
		},
		refs,
		resolveCredential,
		fetchImpl
	});
}

/**
 * @param {{ config: any, resolveCredential: CredentialResolver, fetchImpl?: typeof fetch }} input
 */
function readGlmForDesktop({ config, resolveCredential, fetchImpl }) {
	// No explicit refs: readGlm applies the documented order itself. The
	// configured ref leads only when it is a real choice, not the schema's
	// `ZAI_API_KEY` placeholder, which used to shadow the China-named key.
	return readGlm({
		config: {
			apiKeyEnv: config.glmApiKeyEnv,
			baseUrl: config.glmBaseUrl,
			region: config.glmRegion,
			locale: config.locale
		},
		resolveCredential,
		fetchImpl
	});
}

/**
 * Kimi Code and MiniMax share one desktop reader shape: without DSH model
 * routes the configured ref comes first and the vendor's other documented
 * names answer after it.
 * @param {"kimi" | "minimax"} vendor
 * @param {(input: object) => Promise<any>} read
 * @param {string[]} knownRefs
 * @returns {(input: { config: any, resolveCredential: CredentialResolver, fetchImpl?: typeof fetch }) => Promise<any>}
 */
function twoHostReaderForDesktop(vendor, read, knownRefs) {
	return ({ config, resolveCredential, fetchImpl }) => {
		const refs = uniqueStrings([config[vendor + "ApiKeyEnv"], ...knownRefs]).filter(isCredentialRefName);
		return read({
			config: {
				apiKeyEnv: config[vendor + "ApiKeyEnv"],
				baseUrl: config[vendor + "BaseUrl"],
				region: config[vendor + "Region"]
			},
			refs,
			resolveCredential,
			fetchImpl
		});
	};
}

/** Adapters keyed by provider id; injectable for offline tests. */
export const DEFAULT_DESKTOP_READERS = {
	deepseek: readDeepSeekForDesktop,
	"opencode-go": readOpencodeGoForDesktop,
	"command-code": readCommandCodeForDesktop,
	glm: readGlmForDesktop,
	kimi: twoHostReaderForDesktop("kimi", readKimi, KIMI_KNOWN_REFS),
	minimax: twoHostReaderForDesktop("minimax", readMinimax, MINIMAX_KNOWN_REFS)
};

/**
 * @param {string} id
 * @param {ReturnType<typeof normalizeDesktopConfig>} config
 */
function isEnabled(id, config) {
	if (id === "deepseek") return config.deepseekEnabled === true;
	if (id === "opencode-go") return config.opencodeGoEnabled === true;
	if (id === "command-code") return config.commandCodeEnabled === true;
	if (id === "glm") return config.glmEnabled === true;
	if (id === "kimi") return config.kimiEnabled === true;
	return id === "minimax" && config.minimaxEnabled === true;
}

/**
 * @typedef {{
 *   getConfig?: () => any,
 *   createResolver?: (config: any) => CredentialResolver,
 *   resolveCredential?: CredentialResolver,
 *   environmentKey?: (ref: string) => string,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   readers?: Record<string, (input: { config: any, resolveCredential: CredentialResolver, fetchImpl?: typeof fetch }) => Promise<any>>,
 *   env?: NodeJS.ProcessEnv
 * }} CollectorOptions
 */

/**
 * Build a collector. `getConfig` is called for every read, so editing
 * desktop.json takes effect on the next refresh without a restart.
 * @param {CollectorOptions} [options]
 */
export function createUsageCollector(options = {}) {
	const getConfig = options.getConfig ?? (() => ({}));
	const now = options.now ?? Date.now;
	const fetchImpl = options.fetchImpl;
	const readers = { ...DEFAULT_DESKTOP_READERS, ...(options.readers ?? {}) };
	const createResolver = options.createResolver ?? ((config) => createCredentialResolver({
		env: options.env,
		overrides: config.credentials
	}));

	/** @type {Map<string, { key: string, at: number, pending: boolean, promise: Promise<any> | undefined, value: any, lastGood: any, goodAt?: number }>} */
	const cache = new Map();

	// The named-account batch has its own identity and in-flight request.
	// Never fall back to another source if a Keychain entry disappears.
	let extraCache;
	let snapshots;
	function readSnapshots(config) {
		const { codex, claude } = config.extraAccounts;
		if (!codex && !claude) {
			snapshots = undefined;
			return Promise.resolve([]);
		}
		// Local changes never invalidate the online account batch. Only
		// concurrent callers share a read, so a reset cannot stay cached.
		if (snapshots?.codex === codex && snapshots?.claude === claude) return snapshots.promise;
		const entry = { codex, claude, promise: undefined };
		entry.promise = readExtraUsage({ codex, claude, accounts: [] }, async () => null, { env: options.env })
			.finally(() => { if (snapshots === entry) snapshots = undefined; });
		snapshots = entry;
		return entry.promise;
	}

	function readExtras(config, force) {
		const extra = { accounts: config.extraAccounts.accounts, codex: false, claude: false };
		const refs = extra.accounts.filter(row => row.enabled).map(row => row.ref);
		if (!refs.length) {
			extraCache = undefined;
			return Promise.resolve([]);
		}
		const keys = Object.fromEntries(refs.map(ref => [
			ref, isVaultRef(ref) ? config.credentials[ref] : options.environmentKey?.(ref)
		]));
		const key = JSON.stringify(extra) + credentialsSignature(keys, refs);
		const ttl = config.cacheMs;
		if (extraCache?.key === key && (extraCache.pending || (!force && now() - extraCache.at < ttl))) {
			return extraCache.promise;
		}
		const entry = { key, pending: true, at: 0, promise: undefined };
		entry.promise = readExtraUsage(extra, async ref => keys[ref] ?? null, {
			env: options.env, fetchImpl
		}).then(rows => {
			entry.at = now();
			for (const row of rows) Object.defineProperty(row, "dataAt", { value: entry.at, enumerable: false });
			return rows;
		}).finally(() => { entry.pending = false; });
		extraCache = entry;
		return entry.promise;
	}

	function configNow() {
		return normalizeDesktopConfig(getConfig());
	}

	function resolverFor(config) {
		if (typeof options.resolveCredential === "function") return options.resolveCredential;
		return createResolver(config);
	}

	/**
	 * @param {string} id
	 * @param {ReturnType<typeof normalizeDesktopConfig>} config
	 * @param {string} key
	 * @param {CredentialResolver} resolver
	 */
	function startRead(id, config, key, resolver) {
		const previous = cache.get(id);
		// Only reuse last-good data under the same identity.
		const lastGood = previous !== undefined && previous.key === key ? previous.lastGood : undefined;
		const goodAt = lastGood === undefined ? undefined : previous?.goodAt;
		const reader = readers[id];
		const promise = (async () => {
			try {
				if (typeof reader !== "function") throw new Error(`unknown provider: ${id}`);
				// A reader that never settles must not pin this provider (and its
				// cached promise) for the lifetime of the panel process.
				return await withTimeout(
					reader({ config, resolveCredential: resolver, fetchImpl }),
					PROVIDER_READ_TIMEOUT_MS,
					`${providerInfo(id).name} did not answer within ${PROVIDER_READ_TIMEOUT_MS / 1000} s`
				);
			} catch (error) {
				return errorResult(id, error);
			}
		})();

		/** @type {Promise<any> | undefined} */
		let effective;
		const stamp = (settled) => {
			const failed = isRecord(settled) && settled.status === "error";
			const fallback = failed && settled.transient === true && lastGood !== undefined;
			const value = failed
				? fallback ? { ...lastGood, servedStale: true } : settled
				: carryOpencodeUsage(carryBalance(settled, lastGood), lastGood);
			const settledAt = now();
			// A failed refresh advances the retry clock, never the age of the data.
			const dataAt = fallback ? goodAt ?? settledAt : settledAt;
			// When this value is later served from the cache, collect() reports its
			// age as the data's own settle time, not the poll that handed it out.
			// Non-enumerable: the API payload keeps its published shape.
			if (isRecord(value)) Object.defineProperty(value, "dataAt", { value: dataAt, enumerable: false, configurable: true, writable: true });
			const current = cache.get(id);
			if (current !== undefined && current.promise === effective) {
				cache.set(id, {
					key,
					at: settledAt,
					pending: false,
					promise: effective,
					value,
					goodAt: failed && !fallback ? undefined : dataAt,
					lastGood: failed ? (fallback ? lastGood : undefined) : settledValue(value)
				});
			}
			return value;
		};
		effective = promise.then(stamp, stamp);
		cache.set(id, { key, at: now(), pending: true, promise: effective, value: undefined, lastGood, goodAt });
		return effective;
	}

	/**
	 * @param {string} id
	 * @param {ReturnType<typeof normalizeDesktopConfig>} config
	 * @param {boolean} force
	 * @param {CredentialResolver} resolver
	 */
	function readProvider(id, config, force, resolver) {
		const key = providerCacheKey(id, config);
		const existing = cache.get(id);
		const at = now();
		if (existing !== undefined && existing.key === key) {
			// A read for this identity is in flight: join it, forced or not.
			if (existing.pending && existing.promise !== undefined) return existing.promise;
			if (!force) {
				// invalidate() clears value/promise but keeps the key for the
				// last-good fallback; never hand an undefined promise to collect().
				if (at - existing.at < config.cacheMs && existing.value !== undefined && existing.promise !== undefined) {
					return existing.promise;
				}
				// Expired and settled: answer immediately and refresh behind the
				// scenes. cacheMs 0 means "never cache", never "serve stale".
				if (config.cacheMs > 0 && existing.value !== undefined) {
					startRead(id, config, key, resolver);
					if (existing.value.status === "error") return Promise.resolve(existing.value);
					const served = { ...existing.value, servedStale: true };
					const dataAt = isRecord(existing.value) && Number.isFinite(existing.value.dataAt)
						? existing.value.dataAt
						: existing.at;
					Object.defineProperty(served, "dataAt", { value: dataAt, enumerable: false, configurable: true, writable: true });
					return Promise.resolve(served);
				}
			}
		}
		return startRead(id, config, key, resolver);
	}

	/**
	 * Collect every enabled provider.
	 * @param {boolean} [force]
	 */
	async function collect(force = false) {
		const config = configNow();
		const enabled = PROVIDER_IDS.filter((id) => isEnabled(id, config));
		const fetchedAt = new Date(now()).toISOString();
		if (enabled.length === 0 && !config.extraAccounts.codex && !config.extraAccounts.claude && !config.extraAccounts.accounts.some(row => row.enabled)) {
			return {
				ok: false,
				providers: [],
				enabled: [],
				providerOrder: config.providerOrder,
				servedStale: false,
				errors: [],
				fetchedAt,
				dataFetchedAt: fetchedAt
			};
		}
		const resolver = resolverFor(config);
		const [providers, extraRows, localRows] = await Promise.all([
			Promise.all(enabled.map((id) => readProvider(id, config, force, resolver))),
			readExtras(config, force), readSnapshots(config)
		]);
		providers.push(...extraRows, ...localRows);
		enabled.push(...extraRows.map(row => row.id), ...localRows.map(row => row.id));
		const failures = providers.filter((provider) => provider.status === "error");
		// The age of what is on screen is the oldest value being displayed: a
		// cached answer must not advance the "Updated" stamp just because a poll
		// handed it out now.
		let dataAt = Number.POSITIVE_INFINITY;
		for (const provider of providers) {
			if (isRecord(provider) && Number.isFinite(provider.dataAt) && provider.dataAt < dataAt) dataAt = provider.dataAt;
		}
		return {
			ok: failures.length < providers.length,
			providers,
			enabled,
			providerOrder: config.providerOrder,
			servedStale: providers.some((provider) => provider.servedStale === true),
			errors: failures.map((provider) => ({
				id: provider.id,
				code: provider.code ?? "read-failed",
				error: provider.error,
				transient: provider.transient === true
			})),
			fetchedAt,
			dataFetchedAt: Number.isFinite(dataAt) ? new Date(dataAt).toISOString() : fetchedAt
		};
	}

	/**
	 * One provider through the same cache `collect()` uses, for a job that
	 * needs GLM on its own: a forced read never serves stale numbers, and a
	 * read that is already in flight is joined. Null when the provider is off.
	 * @param {string} id
	 * @param {boolean} [force]
	*/
	function read(id, force = false) {
		const config = configNow();
		if (!isEnabled(id, config)) return Promise.resolve(null);
		return readProvider(id, config, force === true, resolverFor(config));
	}

	/**
	 * What a provider is currently served from, if anything, without reading
	 * or refreshing: the reset-card schedule adopts what the panel's own
	 * polling already produced.
	 * @param {string} id
	*/
	function peek(id) {
		return cache.get(id)?.value ?? null;
	}

	/**
	 * Drop one provider's cached value (and let the next read start fresh) while
	 * keeping the last good data for a transient failure. Mirrors the host's
	 * invalidateProviderCache.
	 * @param {string} [id]
	*/
	function invalidate(id) {
		if (id === undefined) extraCache = undefined;
		const ids = typeof id === "string" ? [id] : [...cache.keys()];
		for (const providerId of ids) {
			const entry = cache.get(providerId);
			if (entry === undefined) continue;
			cache.set(providerId, { ...entry, at: 0, pending: false, promise: undefined, value: undefined });
		}
	}

	/** Exposed for tests and the settings route. */
	function stats() {
		return [...cache.entries()].map(([id, entry]) => ({
			id,
			key: entry.key,
			at: entry.at,
			pending: entry.pending,
			hasValue: entry.value !== undefined,
			hasLastGood: entry.lastGood !== undefined
		}));
	}

	/**
	 * Drop every provider whose identity differs between `previous` and the
	 * current settings (account, key, host, region, or the console token behind
	 * the OpenCode GO card) and nothing else. A read that is in flight for an
	 * unchanged provider keeps running and still lands in the cache.
	 * @param {ReturnType<typeof normalizeDesktopConfig>} previous
	 */
	function invalidateChanged(previous) {
		const before = normalizeDesktopConfig(previous);
		const current = configNow();
		const changed = PROVIDER_IDS.filter((id) => providerCacheKey(id, before) !== providerCacheKey(id, current));
		for (const id of changed) invalidate(id);
		return changed;
	}

	return { collect, read, peek, invalidate, invalidateChanged, stats, getConfig: configNow };
}
