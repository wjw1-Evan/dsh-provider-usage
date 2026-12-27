// @ts-check
/**
 * dsh-multi-provider-usage - host half: error shaping and the stale-while-
 * revalidate usage collection (one in-flight read per provider). Split out
 * of lib/index.js; behaviour is unchanged.
 */

import {
	PROVIDER_IDS,
	providerInfo,
	withTimeout
} from "../providers.js";
import {
	PROVIDER_READ_TIMEOUT_MS,
	RETRY_BACKOFF_MAX_MS,
	STALE_SERVE_MAX_MS,
	monotonicNow
} from "./common.js";
import { carryBalance, carryOpencodeUsage, errorResult, settledValue, truncateErrorText } from "../usage-result.js";
import { accountPartition } from "./account-scope.js";
import { extraDescriptors } from "../providers/extra-usage.js";
import { effectiveExtras } from "./extra-settings.js";
import { PROVIDER_REGISTRY, cacheKeyFor, providerEnabled } from "./registry.js";
import { makeCredentialResolver, makeConfigReader } from "./probe.js";

export { carryBalance, carryOpencodeUsage, errorResult, settledValue, truncateErrorText };

/**
 * One provider's cache entry.
 *
 *   - `at`        — monotonic stamp of the moment the current value settled;
 *                   the fresh window (`cacheMs`) counts from it.
 *   - `key`       — the identity the value was read under (`cacheKeyFor`).
 *   - `promise`   — never rejects; resolves to the effective value.
 *   - `pending`   — a read for this identity is in flight.
 *   - `value`     — the settled value (a transient fallback carries
 *                   `servedStale`/`staleSince`; a failure is an error result).
 *   - `lastGood`  — the last successful read for the same identity, kept only
 *                   while it is young enough to be served through an outage.
 *   - `goodAt`    — wall-clock time of that read (what `staleSince` reports).
 *   - `failures`  — consecutive refreshes that failed on the wire.
 *   - `retryAt`   — monotonic moment after which the upstream is asked again
 *                   while it keeps failing (0 = no backoff).
 *
 * @typedef {object} CacheEntry
 */

/** The entry fields a refresh carries over from the previous one. */
const carry = (entry) => (entry === undefined
	? { lastGood: undefined, goodAt: undefined, failures: 0 }
	: { lastGood: entry.lastGood, goodAt: entry.goodAt, failures: entry.failures ?? 0 });

/**
 * How long to wait before asking a provider that just failed on the wire
 * again: the ordinary cadence (`cacheMs`, at least a second) doubled with
 * every consecutive failure and capped — unless the adapter reported a longer
 * vendor `Retry-After` (`retryAfterMs` on the error), which always wins.
 * @param {number} cacheMs
 * @param {number} failures consecutive wire failures, at least 1
 * @param {unknown} retryAfterMs
 */
export function retryDelayMs(cacheMs, failures, retryAfterMs) {
	const base = Math.min(Math.max(cacheMs, 1_000), RETRY_BACKOFF_MAX_MS);
	const delay = Math.min(base * 2 ** Math.max(0, failures - 1), RETRY_BACKOFF_MAX_MS);
	const requested = typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs) && retryAfterMs > 0
		? Math.min(retryAfterMs, STALE_SERVE_MAX_MS)
		: 0;
	return Math.max(delay, requested);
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
 * @param {Map<string, CacheEntry>} cache
 * @param {string} key
 * @param {number} now monotonic
 * @param {CacheEntry} [previous] the entry being replaced, whose last good
 *   read and failure count the new read inherits (same identity only)
 * @param {any} [account] explicit extra account descriptor
 */
export function startProviderRead(id, readConfig, config, entry, ctx, cache, key, now, previous, account) {
	const partition = accountPartition(ctx, id, makeCredentialResolver(ctx), account);
	const promise = (async () => {
		try {
			const descriptor = account ?? PROVIDER_REGISTRY[id];
			if (!descriptor || typeof descriptor.read !== "function") {
				throw new Error(`unknown provider: ${id}`);
			}
			// The adapters bound their own HTTP calls, but a reader that never settles
			// (or awaits something unbounded) must not pin the aggregated read and
			// the cached promise behind it forever.
			const result = await withTimeout(
				descriptor.read(ctx, config, entry, partition.resolve),
				PROVIDER_READ_TIMEOUT_MS,
				`${providerInfo(id).name} did not answer within ${PROVIDER_READ_TIMEOUT_MS / 1000} s`
			);
			const row = account ? { ...account.info, ...result } : result;
			const accountScope = partition.scope();
			return accountScope ? { ...row, accountScope } : row;
		} catch (error) {
			const failure = errorResult(id, error);
			return account ? { ...failure, ...account.info, retryAfterMs: error?.retryAfterMs } : failure;
		}
	})();
	// Carry the last good read across the refresh, but only for the same
	// identity: a settings or account switch must never resurrect the previous
	// account's numbers.
	const inherited = previous !== undefined && previous.key === key ? carry(previous) : carry(undefined);
	const { lastGood, goodAt: previousGoodAt, failures: previousFailures } = inherited;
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
		const settledMono = monotonicNow();
		const settledWall = Date.now();
		const failed = settled !== null && typeof settled === "object" && settled.status === "error";
		const transient = !account?.localSnapshot && failed && settled.transient === true;
		// The last good read is only served while it is younger than the cap:
		// older numbers describe windows that have reset since.
		const agedOut = lastGood !== undefined
			&& !(typeof previousGoodAt === "number" && settledWall - previousGoodAt <= STALE_SERVE_MAX_MS);
		const scope = settled.accountScope ?? partition.scope();
		const sameAccount = !lastGood || scope === lastGood.accountScope;
		const fallback = transient && lastGood !== undefined && !agedOut && sameAccount;
		const value = failed
			? fallback
				? { ...lastGood, servedStale: true, staleSince: previousGoodAt }
				: agedOut ? { ...settled, lastGoodAt: previousGoodAt } : settled
			: sameAccount ? carryOpencodeUsage(carryBalance(settled, lastGood), lastGood) : settled;
		const failures = transient ? previousFailures + 1 : 0;
		const current = cache.get(id);
		if (current !== undefined && current.promise === effective) {
			cache.set(id, {
				at: settledMono,
				key,
				promise: effective,
				pending: false,
				value,
				// A transport miss keeps the last good read for the next retry; a
				// real failure (bad key, vendor error) invalidates it so a later
				// blip cannot resurrect numbers the vendor already rejected.
				lastGood: failed ? (fallback ? lastGood : undefined) : settledValue(value),
				goodAt: failed ? (fallback ? previousGoodAt : undefined) : settledWall,
				failures,
				retryAt: transient ? settledMono + retryDelayMs(config.cacheMs, failures, settled?.retryAfterMs) : 0
			});
		}
		return value;
	};
	effective = promise.then(stamp, stamp);
	// A background revalidation keeps the previous value visible: a poll that
// arrives while it is in flight is answered with that (stale) value at once.
	const keepsValue = previous !== undefined && previous.key === key && previous.value !== undefined;
	cache.set(id, {
		at: now,
		key,
		promise: effective,
		pending: true,
		value: keepsValue ? previous.value : undefined,
		retryAt: 0,
		...inherited
	});
	return effective;
}

/**
 * The answer for an expired entry: the last known value marked as stale, with
 * the wall-clock time it was last fresh. A cached failure is answered as it
 * is — an error is not "stale data", and the widget must not label an error
 * card as cached numbers.
 * @param {CacheEntry} entry
 */
const staleAnswer = (entry) => (entry.value !== null && typeof entry.value === "object" && entry.value.status === "error"
	? entry.value
	: { ...entry.value, servedStale: true, staleSince: entry.goodAt });

/**
 * Read one provider through its adapter, backed by a TTL cache.
 *
 * Stale-while-revalidate: once the entry has aged past `cacheMs`, the request
 * is answered with the last-known value at once (marked `servedStale`) while a
 * background read refreshes the cache — a slow provider can no longer stall the
 * widget or the command. Hard rules:
 *
 *   - one upstream read at a time per provider: a request that arrives while a
 *     read for the same identity is in flight never forks a duplicate. A
 *     forced refresh joins it ("refresh now" must not multiply upstream
 *     calls); an ordinary poll that already holds a value for the identity is
 *     answered with that value at once, as RFC 5861 prescribes, instead of
 *     waiting for the background revalidation (up to the 20 s read timeout);
 *   - stale data is only served once the previous read has actually settled and
 *     only while `cacheKeyFor` matches (source and active account unchanged),
 *     so an account switch always blocks on a fresh read of the new account, and
 *     a hung upstream blocks the one read instead of one per poll;
 *   - `force` never serves stale; it blocks on a fresh read, which is what the
 *     manual refresh button and a just-saved settings change rely on;
 *   - a refresh that fails only on the wire answers with the last good read
 *     (marked `servedStale`) instead of an error card — including a forced
 *     refresh and the first read after the cache expired, so a momentary
 *     network blip never wipes the widget. Setup failures (`no-credential`,
 *     rejected key, vendor `success: false`) still surface. Every stale
 *     answer carries `staleSince`, the time of that last good read, and once
 *     it is older than `STALE_SERVE_MAX_MS` the transient error card replaces
 *     it (with `lastGoodAt` naming that age);
 *   - while refreshes keep failing on the wire the upstream is retried on a
 *     growing delay (`retryDelayMs`), not on every poll; the stale value or
 *     the cached failure answers meanwhile, and a forced read always retries.
 *
 * @param {string} id
 * @param {ReturnType<typeof makeConfigReader>} readConfig
 * @param {any} ctx
 * @param {boolean} force
 * @param {Map<string, CacheEntry>} cache
 * @param {Record<string, any>} [config] snapshot already resolved for this collection
 * @param {any} [account] explicit extra account descriptor
 */
export async function readProvider(id, readConfig, ctx, force, cache, config = readConfig(), account) {
	const descriptor = account ?? PROVIDER_REGISTRY[id];
	const entry = typeof descriptor?.entryInfo === "function" ? descriptor.entryInfo(ctx) : null;
	const key = account?.key ?? cacheKeyFor(id, config, entry, ctx);
	const existing = cache.get(id);
	const now = monotonicNow();
	if (existing !== undefined && existing.key === key) {
		// A read for this identity is still in flight: a forced request joins
		// it; an ordinary poll is answered with the value it already has.
		if (existing.pending) {
			return !force && !account?.localSnapshot && existing.value !== undefined ? staleAnswer(existing) : existing.promise;
		}
		if (!force) {
			if (account?.localSnapshot) {
				// A local snapshot has no current-account guarantee. Re-read on
				// expiry without returning an older or reset window via SWR.
				const at = Date.now();
				const snapshot = existing.value;
				if (now - existing.at < Math.min(config.cacheMs, 30_000)
					&& (snapshot?.status === "error" || (
						Date.parse(snapshot?.meta?.snapshotAt) + 86_400_000 > at
						&& snapshot.windows.every(w => Date.parse(w.resetsAt) > at)
					))) return existing.promise;
				return startProviderRead(id, readConfig, config, entry, ctx, cache, key, now, undefined, account);
			}
			if (now - existing.at < config.cacheMs) {
				return existing.promise;
			}
			// The upstream keeps failing: wait out the backoff with what is
			// known instead of asking again on every poll.
			if (now < existing.retryAt) return existing.promise;
			// Expired and settled: answer with the last-known value instantly and
			// refresh in the background. Disabled when `cacheMs` is 0 — that
			// setting means "never cache", not "serve stale".
			if (config.cacheMs > 0 && existing.value !== undefined) {
				startProviderRead(id, readConfig, config, entry, ctx, cache, key, now, existing, account);
				return staleAnswer(existing);
			}
		}
	}
	return startProviderRead(id, readConfig, config, entry, ctx, cache, key, now, existing, account);
}

/**
 * Collect every enabled provider, in display order. Failures are isolated.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {ReturnType<typeof makeConfigReader>} readConfig
 * @param {Map<string, CacheEntry>} cache
 * @param {boolean} force
 * @param {Record<string, any>} [config] snapshot already resolved by the caller
 */
export async function collectUsage(ctx, readConfig, cache, force = false, config = readConfig()) {
	const enabled = PROVIDER_IDS.filter((id) => providerEnabled(id, config));
	const extra = effectiveExtras(config.extraAccounts);
	const resolveKey = makeCredentialResolver(ctx);
	// Don't hold up built-in reads while the credential service looks up
	// named accounts. Keep the same stable order in the combined result.
	const accountReads = async () => {
		const accounts = extra.accounts.some(row => row.enabled) || extra.codex || extra.claude
			? await extraDescriptors(extra, async ref => (await resolveKey([ref]))?.value ?? process.env[ref])
			: new Map();
		for (const id of cache.keys()) {
			if (!PROVIDER_IDS.includes(id) && !accounts.has(id)) cache.delete(id);
		}
		const rows = await Promise.all(Array.from(accounts, ([id, account]) =>
			readProvider(id, readConfig, ctx, force, cache, config, account)));
		return { accounts, rows };
	};
	const [primary, { accounts, rows }] = await Promise.all([
		Promise.all(enabled.map(async id => {
			const row = await readProvider(id, readConfig, ctx, force, cache, config);
			const label = config.primaryAccounts?.find(item => item.id === id && !item.removed)?.alias;
			return label ? { ...row, name: row.name + " · " + label } : row;
		})),
		accountReads()
	]);
	enabled.push(...accounts.keys());
	if (enabled.length === 0) {
		// "Nothing enabled" is a configured empty state, not a failure: the
		// widget renders its own localized empty hint for an empty provider
		// list, and a client treats a string `error` with no providers as a
		// hard failure (showing that raw text instead).
		return { ok: false, providers: [], enabled: [], providerOrder: config.providerOrder, servedStale: false };
	}
	const providers = [...primary, ...rows];
	const errors = providers.filter((provider) => provider.status === "error");
	const staleSince = providers
		.map((provider) => provider.staleSince)
		.filter((at) => typeof at === "number" && Number.isFinite(at));
	return {
		ok: errors.length < providers.length,
		providers,
		enabled,
		providerOrder: config.providerOrder,
		servedStale: providers.some((provider) => provider.servedStale === true),
		// The oldest data in the document, when any of it is stale.
		...(staleSince.length === 0 ? {} : { staleSince: Math.min(...staleSince) }),
		error: errors.length === providers.length
			? truncateErrorText(providers.map((provider) => `${provider.name}: ${provider.error}`).join("; "))
			: undefined
	};
}
