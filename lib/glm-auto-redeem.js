// @ts-check
/**
 * Automatic use of GLM reset cards that are about to expire.
 *
 * A reset card that passes its expiry is gone, so the account loses it unless
 * somebody uses it in time. This module watches the card inventory and uses
 * the card that expires first once it is inside the configured lead. It is the
 * one place in the plugin that changes a vendor account, so every guard lives
 * here and is shared by both surfaces: the DSH host and the macOS panel run the
 * same schedule against their own settings and their own journal.
 *
 * Nothing here talks to the vendor on its own initiative. The host injects
 * `readSnapshot` (the ordinary forced GLM read), `peek` (the snapshot the UI's
 * own polling already produced, when there is one) and `resolveToken` (the
 * credential chain that read used). The heartbeat is arithmetic only until a
 * card is due or the hourly inventory refresh comes up, and it adopts what the
 * UI already read before it asks the vendor for anything.
 */

import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";
import { isValidBaseUrl, pickGlmExpiringResetCard, useGlmResetCard } from "./providers.js";

/** Lead options in settings, keyed by the stored value. */
export const GLM_AUTO_REDEEM_BEFORE_OPTIONS = Object.freeze({
	"5m": 5 * 60_000,
	"1h": 60 * 60_000,
	"6h": 6 * 60 * 60_000,
	"24h": 24 * 60 * 60_000,
	"72h": 72 * 60 * 60_000
});
export const GLM_AUTO_REDEEM_DEFAULT_BEFORE = "5m";
/** How often the schedule is evaluated. A quiet check makes no request. */
export const GLM_AUTO_REDEEM_HEARTBEAT_MS = 30_000;
/**
 * The first inventory read waits this long after start. Until then the
 * schedule only knows what the UI's own polling has read, which is the usual
 * case: the widget and the panel both poll right away. A restart with no open
 * widget is blind for these five minutes (see docs/failover.md).
 */
export const GLM_AUTO_REDEEM_INITIAL_DELAY_MS = 5 * 60_000;
/** How often the inventory is re-read when no card is due. */
export const GLM_AUTO_REDEEM_REFRESH_MS = 60 * 60_000;
/** First retry delay after a failed attempt; it doubles with every attempt. */
export const GLM_AUTO_REDEEM_RETRY_MIN_MS = 60_000;
/** Attempts per card before it is left alone: 1, 2, 4 and 8 minutes apart. */
export const GLM_AUTO_REDEEM_MAX_ATTEMPTS = 5;
/** How long a used card, or the last failure, stays on the panel. */
export const GLM_AUTO_REDEEM_RECENT_MS = 24 * 60 * 60_000;
export const GLM_AUTO_REDEEM_JOURNAL_FILE = "glm-auto-redeem.json";
const JOURNAL_VERSION = 1;
const JOURNAL_KEEP = 10;
const JOURNAL_KEEP_MS = 7 * 24 * 60 * 60_000;
/** The macOS side reads its settings from disk; this bounds how often. */
const CONFIG_CACHE_MS = 60_000;
/** A lead wide enough to include every card: how the earliest expiry is found. */
const EVERY_CARD_MS = Number.MAX_SAFE_INTEGER;
const KIND_LABEL = { week: "weekly", "five-hour": "five-hour" };

function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}

/** A message short enough to keep in the journal and show in the panel. */
function briefMessage(error) {
	const text = errorMessage(error).replace(/\s+/g, " ").trim();
	return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/** The stored lead value as `{ key, ms }`; anything unknown is the default. */
export function glmAutoRedeemBeforeMs(value) {
	const key = typeof value === "string" && Object.prototype.hasOwnProperty.call(GLM_AUTO_REDEEM_BEFORE_OPTIONS, value)
		? value
		: GLM_AUTO_REDEEM_DEFAULT_BEFORE;
	return { key, ms: GLM_AUTO_REDEEM_BEFORE_OPTIONS[key] };
}

function normalizeUses(value) {
	if (!Array.isArray(value)) return [];
	return value
		.filter((entry) => isRecord(entry) && Number.isFinite(entry.at) && (entry.kind === "week" || entry.kind === "five-hour"))
		.sort((left, right) => right.at - left.at);
}

/** Keep the newest ten uses and nothing older than a week after the newest. */
function pruneUses(uses) {
	const newest = uses.length > 0 ? uses[0].at : 0;
	return uses.filter((entry) => newest - entry.at <= JOURNAL_KEEP_MS).slice(0, JOURNAL_KEEP);
}

/**
 * The record of automatic card use: newest first, plus the last failure. The
 * panel reads it to say what happened while nobody was looking.
 *
 * Written like the failover health store: a fresh temporary file, flushed and
 * renamed over the real one, mode 0600. A missing or corrupt file is an empty
 * journal and a write failure is reported once; neither ever stops a card from
 * being used. Without a file the journal lives in memory only (tests).
 *
 * @param {string | null} [file]
 * @param {((message: string) => void) | null} [warn]
 */
export function createGlmAutoRedeemJournal(file, warn) {
	const target = typeof file === "string" && file.trim() !== "" ? file : null;
	const empty = () => ({ uses: [], lastError: null });
	let warned = false;
	const warnOnce = (message) => {
		if (warned) return;
		warned = true;
		try {
			warn?.(message);
		} catch {
			// logging is best-effort
		}
	};
	/** @returns {{ uses: Array<Record<string, any>>, lastError: Record<string, any> | null }} */
	const load = () => {
		if (target === null) return empty();
		let text;
		try {
			text = readFileSync(target, "utf8");
		} catch (error) {
			// A missing file is the normal first-run state, not a problem.
			if (/** @type {{ code?: string }} */ (error)?.code !== "ENOENT") warnOnce(`cannot read ${target}: ${errorMessage(error)}`);
			return empty();
		}
		try {
			const parsed = JSON.parse(text);
			const failure = isRecord(parsed) ? parsed.lastError : null;
			return {
				uses: pruneUses(normalizeUses(isRecord(parsed) ? parsed.uses : [])),
				lastError: isRecord(failure) && Number.isFinite(failure.at) && typeof failure.message === "string" ? failure : null
			};
		} catch (error) {
			warnOnce(`ignoring corrupt ${target}: ${errorMessage(error)}`);
			return empty();
		}
	};
	let state = load();
	const save = () => {
		if (target === null) return;
		// Two DSH sessions on one profile share this file; each holds its own
		// copy. Merge with what is on disk now so a use recorded elsewhere is
		// not dropped by this process's next write (the rename only prevents
		// torn writes, not lost updates).
		const disk = load();
		const own = new Set(state.uses.map((use) => `${use.recordId}@${use.at}`));
		const uses = pruneUses([
			...state.uses,
			...disk.uses.filter((use) => !own.has(`${use.recordId}@${use.at}`))
		].sort((left, right) => right.at - left.at));
		// The failure report is deliberately not merged: this process may have
		// just withdrawn it by spending the card, and a stale on-disk copy must
		// not resurrect it.
		state = { uses, lastError: state.lastError };
		let temp = null;
		let fd = null;
		try {
			mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
			temp = `${target}.${process.pid}.${Date.now()}.tmp`;
			// "wx": never follow a stale temp file left behind by an earlier crash.
			fd = openSync(temp, "wx", 0o600);
			writeSync(fd, `${JSON.stringify({ version: JOURNAL_VERSION, savedAt: Date.now(), ...state }, null, 2)}\n`, "utf8");
			fsyncSync(fd);
			closeSync(fd);
			fd = null;
			renameSync(temp, target);
			temp = null;
		} catch (error) {
			if (fd !== null) {
				try {
					closeSync(fd);
				} catch {
					// the descriptor is already unusable
				}
			}
			if (temp !== null) {
				try {
					rmSync(temp, { force: true });
				} catch {
					// nothing more can be done about a stray temp file
				}
			}
			warnOnce(`cannot write ${target}: ${errorMessage(error)}`);
		}
	};
	return {
		file: target,
		/** @returns {Array<Record<string, any>>} */
		uses: () => state.uses,
		/** @returns {Record<string, any> | null} */
		lastError: () => state.lastError,
		/**
		 * @param {{ at: number, kind: "week" | "five-hour", recordId: number, expireTime: string }} entry
		 */
		recordUse(entry) {
			const others = state.uses.filter((use) => use.recordId !== entry.recordId || use.at !== entry.at);
			const lastError = state.lastError !== null && state.lastError.recordId === entry.recordId ? null : state.lastError;
			state = { uses: pruneUses([entry, ...others]), lastError };
			save();
		},
		/**
		 * @param {{ at: number, recordId: number, kind: string, expireTime: string, message: string, attempts: number }} entry
		 */
		recordError(entry) {
			state = { ...state, lastError: entry };
			save();
		}
	};
}

/**
 * Attach the auto-use view to a provider for one response. The cached provider
 * object is never touched: a new one is returned, and only when something can
 * be said. A provider whose inventory is gone still gets a reset-card segment
 * while a recent use or failure has to be shown.
 *
 * @param {any} provider
 * @param {Record<string, any> | null} auto
 */
export function withGlmAutoRedeem(provider, auto) {
	if (!isRecord(provider) || provider.id !== "glm" || !isRecord(auto)) return provider;
	const meta = isRecord(provider.meta) ? provider.meta : {};
	const cards = isRecord(meta.resetCards) ? meta.resetCards : { fiveHour: [], week: [] };
	if (!isRecord(meta.resetCards) && auto.used === null && auto.error === null) return provider;
	return { ...provider, meta: { ...meta, resetCards: { ...cards, auto } } };
}

/**
 * The schedule for one surface.
 *
 * Every heartbeat is a no-op until a card is due or the inventory is due for a
 * refresh. A due card is confirmed by a fresh read before it is used, at most
 * one card goes per heartbeat, and what the vendor says afterwards decides the
 * record: a call that failed on the wire but emptied the slot counts as used.
 *
 * @param {{
 *   getConfig: () => { enabled?: unknown, glmEnabled?: unknown, beforeMs?: unknown, beforeKey?: unknown } | null,
 *   readSnapshot: (force: boolean) => Promise<any>,
 *   peek?: () => any,
 *   resolveToken: () => Promise<{ ref: string, value: string } | null>,
 *   journal?: ReturnType<typeof createGlmAutoRedeemJournal>,
 *   logger?: { info?: (message: string) => void, warn?: (message: string) => void } | null,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number
 * }} options
 */
export function createGlmAutoRedeem(options) {
	const now = options.now ?? Date.now;
	const journal = options.journal ?? createGlmAutoRedeemJournal(null, null);
	const logger = options.logger ?? null;
	const info = (message) => {
		try {
			logger?.info?.(message);
		} catch {
			// logging is best-effort
		}
	};
	const warn = (message) => {
		try {
			logger?.warn?.(message);
		} catch {
			// logging is best-effort
		}
	};
	/** @type {ReturnType<typeof setInterval> | null} */
	let timer = null;
	let busy = false;
	let nextRefreshAt = now() + GLM_AUTO_REDEEM_INITIAL_DELAY_MS;
	/** No request at all before this moment: a failed read or attempt backs off here. */
	let blockedUntil = 0;
	/** The cards of the last usable read or peek; what the next expiry is derived from. */
	let knownInventory = null;
	let lastPeeked;
	/** The last attempt whose outcome a failed follow-up read left undecided. */
	let pendingUnknown = null;
	const exhausted = new Set();
	const attempts = new Map();
	let cachedConfig = null;
	let cachedConfigAt = Number.NEGATIVE_INFINITY;

	const settings = () => {
		try {
			return options.getConfig();
		} catch {
			return null;
		}
	};
	const isActive = (config) => isRecord(config) && config.enabled === true && config.glmEnabled === true
		&& Number.isFinite(config.beforeMs) && /** @type {number} */ (config.beforeMs) >= 0;
	/** Settings for the quiet path; they are read again right before a card is spent. */
	const cachedSettings = () => {
		const at = now();
		if (cachedConfig === null || at - cachedConfigAt >= CONFIG_CACHE_MS || at < cachedConfigAt) {
			cachedConfig = settings();
			cachedConfigAt = at;
		}
		return cachedConfig;
	};

	const resetCardsOf = (snapshot) => {
		const meta = isRecord(snapshot) ? snapshot.meta : null;
		return isRecord(meta) && isRecord(meta.resetCards) ? meta.resetCards : null;
	};
	const rowsOf = (cards) => [
		...(Array.isArray(cards?.fiveHour) ? cards.fiveHour : []),
		...(Array.isArray(cards?.week) ? cards.week : [])
	].filter(isRecord);
	const listsCard = (snapshot, recordId) => rowsOf(resetCardsOf(snapshot)).some((row) => row.recordId === recordId);

	/** The inventory without the cards this schedule has given up on. */
	const withoutExhausted = (cards) => {
		if (cards === null || exhausted.size === 0) return cards;
		const keep = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => !isRecord(row) || !exhausted.has(row.recordId));
		return { fiveHour: keep(cards.fiveHour), week: keep(cards.week) };
	};
	/** Whether a failing card is still inside its retry delay. */
	const waitingForRetry = (recordId, at) => {
		const entry = attempts.get(recordId);
		return entry !== undefined && entry.nextAt > at;
	};
	/**
	 * The inventory without the cards whose next retry is still in the future:
	 * a failing card must not hold back another card that is about to expire.
	 */
	const withoutRetry = (cards, at) => {
		if (cards === null || attempts.size === 0) return cards;
		const keep = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => !isRecord(row) || !waitingForRetry(row.recordId, at));
		return { fiveHour: keep(cards.fiveHour), week: keep(cards.week) };
	};
	/** A card that left the inventory is no longer exhausted or retrying. */
	const forgetMissing = (cards) => {
		const present = new Set(rowsOf(cards).map((row) => row.recordId));
		for (const recordId of [...exhausted, ...attempts.keys()]) {
			if (!present.has(recordId)) {
				exhausted.delete(recordId);
				attempts.delete(recordId);
			}
		}
	};
	/**
	 * Remember an inventory. An unusable read says nothing about the cards, so
	 * it leaves the knowledge as it was.
	 */
	const adopt = (snapshot) => {
		if (!isRecord(snapshot) || snapshot.status !== "ok") return;
		forgetMissing(resetCardsOf(snapshot));
		knownInventory = resetCardsOf(snapshot);
	};
	/**
	 * When the card that runs out next crosses into its lead, or null when no
	 * card is left to use. Derived on every heartbeat rather than stored, so a
	 * card the schedule gives up on stops triggering reads at once.
	 */
	const nextTriggerAt = (leadMs, at) => {
		const earliest = pickGlmExpiringResetCard(withoutRetry(withoutExhausted(knownInventory), at), EVERY_CARD_MS, at);
		const trigger = earliest === null ? null : earliest.expireAt - leadMs;
		// A card waiting for its retry wakes the schedule when that retry is due,
		// even while no other card is inside its lead.
		let retry = null;
		for (const entry of attempts.values()) {
			if (entry.nextAt > at && (retry === null || entry.nextAt < retry)) retry = entry.nextAt;
		}
		if (trigger === null) return retry;
		if (retry === null) return trigger;
		return Math.min(trigger, retry);
	};
	/** Adopt the snapshot the UI's own polling already produced; costs no request. */
	const learnFromPeek = () => {
		if (typeof options.peek !== "function") return;
		let snapshot;
		try {
			snapshot = options.peek();
		} catch {
			return;
		}
		if (snapshot === lastPeeked) return;
		lastPeeked = snapshot;
		adopt(snapshot);
	};
	/** A forced read; null when the vendor did not answer properly. */
	const readInventory = async () => {
		try {
			const snapshot = await options.readSnapshot(true);
			return isRecord(snapshot) && snapshot.status === "ok" ? snapshot : null;
		} catch {
			return null;
		}
	};

	const recordUse = (entry) => {
		attempts.delete(entry.recordId);
		exhausted.delete(entry.recordId);
		journal.recordUse(entry);
		info(`used a GLM ${KIND_LABEL[entry.kind]} reset card automatically (record ${entry.recordId}, expired ${entry.expireTime})`);
	};
	const recordFailure = (entry, message) => {
		const count = (attempts.get(entry.recordId)?.count ?? 0) + 1;
		const delay = GLM_AUTO_REDEEM_RETRY_MIN_MS * 2 ** (count - 1);
		attempts.set(entry.recordId, { count, nextAt: now() + delay });
		if (count >= GLM_AUTO_REDEEM_MAX_ATTEMPTS) exhausted.add(entry.recordId);
		journal.recordError({ ...entry, message, attempts: count });
		warn(`GLM reset card ${entry.recordId} was not used automatically (attempt ${count} of ${GLM_AUTO_REDEEM_MAX_ATTEMPTS}): ${message}`);
	};

	/**
	 * Spend one card and record what happened. The inventory is read again
	 * before the record is written, so a call that timed out after it landed is
	 * still reported as the use it was.
	 */
	const spend = async (snapshot, card) => {
		const base = isRecord(snapshot.meta) ? snapshot.meta.region : null;
		let credential = null;
		try {
			credential = await options.resolveToken();
		} catch {
			credential = null;
		}
		// The inventory was read under one account, and the card is spent under
		// that same one or not at all: a ref that resolves to another account
		// now belongs to a different read.
		if (typeof base !== "string" || !isValidBaseUrl(base) || !isRecord(credential)
			|| typeof credential.ref !== "string" || typeof credential.value !== "string"
			|| snapshot.source !== `credential:${credential.ref}`) {
			blockedUntil = now() + GLM_AUTO_REDEEM_RETRY_MIN_MS;
			return { outcome: "skipped" };
		}
		const entry = { at: now(), kind: card.kind, recordId: card.recordId, expireTime: card.expireTime };
		let failure = null;
		try {
			await useGlmResetCard(options.fetchImpl ?? globalThis.fetch, base, credential.value, card, randomUUID());
		} catch (error) {
			failure = error;
		}
		const after = await readInventory();
		if (after !== null) adopt(after);
		if (failure === null) {
			recordUse(entry);
			return { outcome: "used", card };
		}
		const message = briefMessage(failure);
		if (after !== null && !listsCard(after, card.recordId)) {
			// The call did land; only its answer went missing.
			recordUse(entry);
			return { outcome: "used", card, verified: true };
		}
		recordFailure(entry, message);
		// Without a readable inventory the outcome is still open; the next good
		// read settles it before anything else is spent.
		if (after === null) pendingUnknown = { card, entry };
		return { outcome: "failed", message };
	};

	const run = async () => {
		const config = settings();
		if (!isActive(config)) return { outcome: "disabled" };
		const snapshot = await readInventory();
		if (snapshot === null) {
			// Keep what was known and look again in a minute.
			blockedUntil = now() + GLM_AUTO_REDEEM_RETRY_MIN_MS;
			return { outcome: "unreadable" };
		}
		nextRefreshAt = now() + GLM_AUTO_REDEEM_REFRESH_MS;
		adopt(snapshot);
		if (pendingUnknown !== null) {
			const pending = pendingUnknown;
			pendingUnknown = null;
			if (!listsCard(snapshot, pending.card.recordId)) {
				recordUse(pending.entry);
				return { outcome: "used", card: pending.card, verified: true };
			}
		}
		const at = now();
		const card = pickGlmExpiringResetCard(withoutRetry(withoutExhausted(resetCardsOf(snapshot)), at), /** @type {number} */ (config.beforeMs), at);
		// One card per heartbeat: the next one, if it is due too, waits for the next.
		return card === null ? { outcome: "idle" } : spend(snapshot, card);
	};

	/** One evaluation of the schedule. Safe to call at any time; it never overlaps itself. */
	async function heartbeat() {
		if (busy) return null;
		const config = cachedSettings();
		if (!isActive(config)) return null;
		learnFromPeek();
		const at = now();
		if (at < blockedUntil) return null;
		const triggerAt = nextTriggerAt(/** @type {number} */ (config.beforeMs), at);
		if (at < nextRefreshAt && (triggerAt === null || at < triggerAt)) return null;
		busy = true;
		try {
			return await run();
		} finally {
			busy = false;
		}
	}

	/**
	 * What the panel shows next to the inventory: whether a card is waiting to
	 * be used, the cards used in the last day and the last failure. The times
	 * are absolute so an unchanged document keeps its ETag.
	 * @param {any} meta the provider's `meta`
	 */
	function view(meta) {
		const cards = withoutExhausted(resetCardsOf({ meta }));
		const config = cachedSettings();
		const enabled = isActive(config);
		const next = enabled ? pickGlmExpiringResetCard(cards, /** @type {number} */ (config.beforeMs), now()) : null;
		const at = now();
		const uses = journal.uses().filter((use) => Number.isFinite(use.at) && at - use.at < GLM_AUTO_REDEEM_RECENT_MS);
		const failure = journal.lastError();
		const lead = typeof config?.beforeKey === "string" ? config.beforeKey : glmAutoRedeemBeforeMs(null).key;
		return {
			enabled,
			before: lead,
			next: next === null ? null : { kind: next.kind, recordId: next.recordId, expireTime: next.expireTime, expireAt: next.expireAt },
			used: uses.length === 0 ? null : { count: uses.length, last: { at: uses[0].at, kind: uses[0].kind } },
			error: failure !== null && at - failure.at < GLM_AUTO_REDEEM_RECENT_MS
				? { at: failure.at, message: failure.message, recordId: failure.recordId }
				: null
		};
	}

	/** The providers with the GLM card's view attached; the input and its objects are left as they are. */
	function decorateProviders(providers) {
		if (!Array.isArray(providers)) return providers;
		let changed = false;
		const decorated = providers.map((provider) => {
			if (!isRecord(provider) || provider.id !== "glm") return provider;
			const next = withGlmAutoRedeem(provider, view(provider.meta));
			changed = changed || next !== provider;
			return next;
		});
		return changed ? decorated : providers;
	}

	return {
		heartbeat,
		view,
		decorate: decorateProviders,
		/**
		 * A usage document with the view attached. The document and its providers
		 * are left as they are; a new document comes back only when something was
		 * added.
		 */
		decorateUsage(snapshot) {
			if (!isRecord(snapshot) || !Array.isArray(snapshot.providers)) return snapshot;
			const providers = decorateProviders(snapshot.providers);
			return providers === snapshot.providers ? snapshot : { ...snapshot, providers };
		},
		/** Settings were saved: drop the cached copy so the next heartbeat sees them. */
		invalidateConfig() {
			cachedConfig = null;
		},
		start() {
			if (timer !== null || typeof setInterval !== "function") return;
			timer = setInterval(() => {
				void heartbeat().catch(() => {
					// a failed evaluation is retried on the next heartbeat
				});
			}, GLM_AUTO_REDEEM_HEARTBEAT_MS);
			// The schedule must never keep a process alive on its own.
			timer?.unref?.();
		},
		stop() {
			if (timer === null) return;
			clearInterval(timer);
			timer = null;
		}
	};
}
