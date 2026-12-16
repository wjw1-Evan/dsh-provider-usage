// @ts-check
/**
 * dsh-multi-provider-usage - host half: error shaping and the stale-while-
 * revalidate usage collection (one in-flight read per provider). Split out
 * of lib/index.js; behaviour is unchanged.
 */

import {
	PROVIDER_IDS,
	ProviderError,
	isTransientProviderError,
	providerInfo,
	withTimeout
} from "../providers.js";
import { PROVIDER_READ_TIMEOUT_MS, USAGE_ERROR_TEXT_MAX } from "./common.js";
import { PROVIDER_REGISTRY, cacheKeyFor, providerEnabled } from "./registry.js";
import { makeCredentialResolver, makeConfigReader } from "./probe.js";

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
export function truncateErrorText(text) {
	return text.length > USAGE_ERROR_TEXT_MAX ? `${text.slice(0, USAGE_ERROR_TEXT_MAX)}…` : text;
}

export function errorResult(id, error) {
	const info = providerInfo(id);
	return {
		...info,
		status: "error",
		// The route echoes this text: keep one provider body or stack from
		// flooding the widget (the outer catch is not the only entry point).
		error: truncateErrorText(error instanceof Error ? error.message : String(error)),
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
export function settledValue(value) {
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
export function carryBalance(value, lastGood) {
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
export function startProviderRead(id, readConfig, config, entry, ctx, cache, key, now) {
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
 * @param {Record<string, any>} [config] snapshot already resolved for this collection
 */
export async function readProvider(id, readConfig, ctx, force, cache, config = readConfig()) {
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
 * @param {Record<string, any>} [config] snapshot already resolved by the caller
 */
export async function collectUsage(ctx, readConfig, cache, force = false, config = readConfig()) {
	const enabled = PROVIDER_IDS.filter((id) => providerEnabled(id, config));
	if (enabled.length === 0) {
		// "Nothing enabled" is a configured empty state, not a failure: the
		// widget renders its own localized empty hint for an empty provider
		// list, and a client treats a string `error` with no providers as a
		// hard failure (showing that raw text instead).
		return { ok: false, providers: [], enabled: [], providerOrder: config.providerOrder, servedStale: false };
	}
	const providers = await Promise.all(enabled.map((id) => readProvider(id, readConfig, ctx, force, cache, config)));
	const errors = providers.filter((provider) => provider.status === "error");
	return {
		ok: errors.length < providers.length,
		providers,
		enabled,
		providerOrder: config.providerOrder,
		servedStale: providers.some((provider) => provider.servedStale === true),
		error: errors.length === providers.length
			? truncateErrorText(providers.map((provider) => `${provider.name}: ${provider.error}`).join("; "))
			: undefined
	};
}
