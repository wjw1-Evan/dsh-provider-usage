// The reset-card schedule: when a card counts as due, which card goes first,
// what it costs while nothing is due, and how a failed attempt is retried and
// recorded — then the same schedule bound to the DSH host. The clock, the
// inventory, the credential and the vendor's answer are all injected or served
// by the hermetic wire, so nothing here touches a real card.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	GLM_AUTO_REDEEM_HEARTBEAT_MS,
	GLM_AUTO_REDEEM_INITIAL_DELAY_MS,
	GLM_AUTO_REDEEM_JOURNAL_FILE,
	GLM_AUTO_REDEEM_REFRESH_MS,
	GLM_AUTO_REDEEM_RECENT_MS,
	createGlmAutoRedeem,
	createGlmAutoRedeemJournal,
	glmAutoRedeemBeforeMs,
	withGlmAutoRedeem
} from "../lib/glm-auto-redeem.js";
import { createHostAutoRedeem } from "../lib/host/auto-redeem.js";
import { makeConfigReader } from "../lib/host/probe.js";
import { readProvider } from "../lib/host/usage.js";
import { glmMonitorStamp, pickGlmExpiringResetCard } from "../lib/providers.js";
import { normalizeDesktopConfig } from "../desktop/lib/config.mjs";
import { createCredentialResolver } from "../desktop/lib/credentials.mjs";
import { createUsageCollector } from "../desktop/lib/usage.mjs";
import { boot, callRoute, glmCreditFixture, installWire, makeCtx, makeSettings } from "./support/harness.mjs";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const START = Date.parse("2027-01-03T12:00:00Z");

/** An inventory card that expires at an epoch ms, on the vendor's UTC+8 clock. */
function card(recordId, expireAt, grantType = "DIRECT") {
	return { recordId, grantType, expireTime: glmMonitorStamp(new Date(expireAt)) };
}

function harness(options = {}) {
	let clock = START;
	let inventory = options.inventory ?? null;
	let peeked = null;
	const settings = { enabled: true, glmEnabled: true, beforeMs: 5 * MINUTE, beforeKey: "5m", ...options.settings };
	const calls = { reads: 0, uses: 0, resolves: 0 };
	const forces = [];
	const bodies = [];
	const logs = [];
	// Every read is its own snapshot, like a real one: the vendor's later state
	// must not show through an object the schedule is still holding.
	const snapshot = () => ({
		id: "glm",
		status: "ok",
		source: "credential:ZAI_API_KEY",
		meta: { region: options.base ?? "https://api.z.ai", ...(inventory === null ? {} : { resetCards: structuredClone(inventory) }) }
	});
	/** The vendor's side of a use call: by default the card is gone afterwards. */
	const applyUse = (recordId) => {
		if (typeof options.onUse === "function") {
			options.onUse(recordId, inventory);
			return;
		}
		for (const list of ["fiveHour", "week"]) {
			if (Array.isArray(inventory?.[list])) inventory[list] = inventory[list].filter((row) => row.recordId !== recordId);
		}
	};
	/**
	 * The vendor's side of a use call. A success envelope (the default) or an
	 * `onUse` hook spends the card; a failure envelope leaves it in place; an
	 * Error drops the request on the wire — with `landed` it went through and
	 * only the answer was lost.
	 */
	const fetchImpl = async (_url, init) => {
		calls.uses += 1;
		const body = JSON.parse(init.body);
		bodies.push(body);
		if (options.use instanceof Error) {
			if (options.landed === true) applyUse(body.recordId);
			throw options.use;
		}
		if (typeof options.use === "function") return options.use(body);
		const answer = options.answer ?? { code: 200, success: true, data: null };
		if (answer?.success === true) applyUse(body.recordId);
		return new Response(JSON.stringify(answer), {
			status: 200,
			headers: { "content-type": "application/json" }
		});
	};
	const journal = options.journal ?? createGlmAutoRedeemJournal(null, null);
	const schedule = createGlmAutoRedeem({
		getConfig: () => settings,
		readSnapshot: async (force) => {
			calls.reads += 1;
			forces.push(force);
			if (options.read instanceof Error) throw options.read;
			return typeof options.read === "function" ? options.read(calls.reads, snapshot()) : snapshot();
		},
		peek: () => peeked,
		resolveToken: async () => {
			calls.resolves += 1;
			if (typeof options.credential === "function") return options.credential();
			return options.credential === null ? null : { ref: "ZAI_API_KEY", value: "Bearer sk-glm" };
		},
		journal,
		logger: {
			info: (message) => logs.push(["info", message]),
			warn: (message) => logs.push(["warn", message])
		},
		fetchImpl,
		now: () => clock
	});
	return {
		schedule,
		settings,
		calls,
		forces,
		bodies,
		logs,
		journal,
		now: () => clock,
		advance(ms) { clock += ms; },
		setInventory(value) { inventory = value; },
		/** What the UI's own polling leaves in the cache. */
		poke() { peeked = snapshot(); },
		peekedSnapshot: snapshot
	};
}

// ── which card is due ──────────────────────────────────────────────────────

test("the card that expires first is due inside the lead, and a weekly card wins a tie", () => {
	const now = START;
	const due = card(16, now + 4 * MINUTE);
	const later = card(3, now + 40 * MINUTE);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [later], week: [due] }, 5 * MINUTE, now).recordId, 16);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [later], week: [due] }, 4 * MINUTE, now).recordId, 16, "the lead boundary is inclusive");
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [later], week: [due] }, 3 * MINUTE, now), null, "nothing is due before the lead opens");

	// One expiry, two kinds: the weekly card restores both windows, so it goes first.
	const tie = { fiveHour: [card(7, now + MINUTE)], week: [card(16, now + MINUTE)] };
	assert.equal(pickGlmExpiringResetCard(tie, 5 * MINUTE, now).kind, "week");

	// A card the vendor still lists after its expiry time stays due: the list
	// says whether it can be used, not the local clock.
	const past = pickGlmExpiringResetCard({ fiveHour: [card(9, now - MINUTE)], week: [] }, 5 * MINUTE, now);
	assert.equal(past.recordId, 9);
	assert.equal(past.resetType, "FIVE_HOUR");
	assert.equal(past.grantType, "DIRECT");
	assert.equal(past.expireAt, now - MINUTE);
});

test("a card is only ever addressed by a positive integer record id", () => {
	const now = START;
	const soon = now + MINUTE;
	for (const recordId of [null, undefined, 0, -1, 2.5, Number.NaN, {}, true, "twelve"]) {
		assert.equal(pickGlmExpiringResetCard({ fiveHour: [{ recordId, grantType: "DIRECT", expireTime: glmMonitorStamp(new Date(soon)) }], week: [] }, 5 * MINUTE, now), null, `${String(recordId)} is never a candidate`);
	}
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [card(12, soon)] }, 5 * MINUTE, now).recordId, 12);
	// The inventory reader hands ids over as numbers; a numeric string names the
	// same positive integer, and nothing else is coerced.
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [{ recordId: "12", grantType: "DIRECT", expireTime: glmMonitorStamp(new Date(soon)) }], week: [] }, 5 * MINUTE, now).recordId, 12);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [{ recordId: "12.0x", grantType: "DIRECT", expireTime: glmMonitorStamp(new Date(soon)) }], week: [] }, 5 * MINUTE, now), null);
});

test("an unusable card, inventory or lead yields nothing", () => {
	const now = START;
	const soon = now + MINUTE;
	assert.equal(pickGlmExpiringResetCard(null, 5 * MINUTE, now), null);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [], week: [] }, 5 * MINUTE, now), null);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [card(12, soon)], week: [] }, Number.NaN, now), null);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [card(12, soon)], week: [] }, -1, now), null);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [card(12, soon)], week: [] }, "300000", now), null);
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [null, "x", { recordId: 12, grantType: "DIRECT", expireTime: "tomorrow" }], week: [] }, 5 * MINUTE, now), null, "an expiry that does not parse is not a card");
	assert.equal(pickGlmExpiringResetCard({ fiveHour: [{ recordId: 12 }], week: [] }, 5 * MINUTE, now), null);
});

test("the lead is a closed set with the five-minute default", () => {
	assert.deepEqual(glmAutoRedeemBeforeMs("5m"), { key: "5m", ms: 5 * MINUTE });
	assert.deepEqual(glmAutoRedeemBeforeMs("72h"), { key: "72h", ms: 3 * DAY });
	assert.deepEqual(glmAutoRedeemBeforeMs("30m"), { key: "5m", ms: 5 * MINUTE });
	assert.deepEqual(glmAutoRedeemBeforeMs(undefined), { key: "5m", ms: 5 * MINUTE });
});

// ── while nothing is due ────────────────────────────────────────────────────

test("the schedule makes no request until a card is due or the hourly refresh comes up", async () => {
	const h = harness();
	assert.equal(await h.schedule.heartbeat(), null);
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS - 1000);
	assert.equal(await h.schedule.heartbeat(), null);
	assert.equal(h.calls.reads, 0, "nothing is read before the first heartbeat after start");

	// A card three days out is not due: the refresh reads and does nothing else.
	h.setInventory({ fiveHour: [], week: [card(16, h.now() + 3 * DAY)] });
	h.advance(1000);
	assert.equal((await h.schedule.heartbeat()).outcome, "idle");
	assert.equal(h.calls.reads, 1);
	assert.equal(h.forces[0], true, "the decision is made on a fresh read");
	assert.equal(h.calls.uses, 0);

	h.advance(GLM_AUTO_REDEEM_REFRESH_MS - 1);
	assert.equal(await h.schedule.heartbeat(), null, "no second read inside the hour");
	h.advance(1);
	assert.equal((await h.schedule.heartbeat()).outcome, "idle");
	assert.equal(h.calls.reads, 2);
	assert.equal(h.calls.uses, 0);
});

test("a disabled switch or a disabled GLM provider keeps the schedule idle", async () => {
	const due = { fiveHour: [card(7, START + MINUTE)], week: [] };
	const off = harness({ inventory: due, settings: { enabled: false } });
	off.poke();
	off.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal(await off.schedule.heartbeat(), null);
	assert.equal(off.calls.reads, 0);
	assert.equal(off.schedule.view({ resetCards: due }).enabled, false);
	assert.equal(off.schedule.view({ resetCards: due }).next, null, "a disabled switch promises no use");

	const noGlm = harness({ inventory: due, settings: { glmEnabled: false } });
	noGlm.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal(await noGlm.schedule.heartbeat(), null);
	assert.equal(noGlm.calls.reads, 0);
	assert.equal(noGlm.schedule.view({ resetCards: due }).enabled, false);
});

// ── a due card ─────────────────────────────────────────────────────────────

test("the UI's own read arms the trigger, and a due card is confirmed by a fresh read before it is used", async () => {
	const expiry = START + 10 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry)], week: [] } });
	h.poke();
	assert.equal(await h.schedule.heartbeat(), null);
	assert.equal(h.calls.reads, 0, "learning from a peeked snapshot costs no request");

	h.advance(10 * MINUTE - 5 * MINUTE - 1);
	assert.equal(await h.schedule.heartbeat(), null, "the card is not due yet");
	assert.equal(h.calls.reads, 0);

	h.advance(1);
	const result = await h.schedule.heartbeat();
	assert.equal(result.outcome, "used");
	assert.equal(result.card.recordId, 7);
	assert.equal(h.forces.length, 2, "one read to confirm the card, one to see what happened");
	assert.ok(h.forces.every((force) => force === true));
	assert.equal(h.calls.uses, 1);
	assert.equal(h.calls.resolves, 1);

	assert.deepEqual(h.bodies[0], {
		targetType: "PERSONAL",
		resetType: "FIVE_HOUR",
		recordId: 7,
		grantType: "DIRECT",
		requestId: h.bodies[0].requestId
	});
	assert.match(h.bodies[0].requestId, /^[0-9a-f-]{36}$/);
	assert.deepEqual(h.journal.uses(), [{ at: h.now(), kind: "five-hour", recordId: 7, expireTime: glmMonitorStamp(new Date(expiry)) }]);
	assert.equal(h.journal.lastError(), null);
	assert.deepEqual(h.logs.map(([level]) => level), ["info"]);

	// Nothing is left to use: the next heartbeats are quiet again.
	h.advance(GLM_AUTO_REDEEM_HEARTBEAT_MS);
	assert.equal(await h.schedule.heartbeat(), null);
	assert.equal(h.calls.reads, 2);
});

test("a card with no grant type is used without one, and one on the China host is used there", async () => {
	const expiry = START + 2 * MINUTE;
	const h = harness({ inventory: { fiveHour: [{ recordId: 5, grantType: "", expireTime: glmMonitorStamp(new Date(expiry)) }], week: [] }, base: "https://open.bigmodel.cn" });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "used");
	assert.equal(h.calls.uses, 1);
	assert.equal("grantType" in h.bodies[0], false, "an empty grant type is left out, not sent as a blank");
});

test("one card goes per heartbeat, the earliest first and a weekly card before a five-hour one", async () => {
	const expiry = START + 2 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry), card(8, expiry - 1000)], week: [card(16, expiry)] } });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "used");
	assert.equal(h.calls.uses, 1);
	assert.equal(h.bodies[0].recordId, 8, "the card that expires first goes first");

	h.advance(GLM_AUTO_REDEEM_HEARTBEAT_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "used");
	assert.equal(h.bodies[1].recordId, 16, "the weekly card goes before the five-hour card beside it");

	h.advance(GLM_AUTO_REDEEM_HEARTBEAT_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "used");
	assert.deepEqual(h.bodies.map((body) => body.recordId), [8, 16, 7]);
	assert.deepEqual(h.journal.uses().map((use) => use.recordId), [7, 16, 8], "the journal lists the newest use first");
});

test("a card is spent under the account whose inventory named it, or not at all", async () => {
	const due = { fiveHour: [card(7, START + 4 * MINUTE)], week: [] };
	for (const credential of [() => ({ ref: "ZHIPU_API_KEY", value: "sk-other" }), null, () => { throw new Error("credentials unavailable"); }]) {
		const h = harness({ inventory: structuredClone(due), credential });
		h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
		assert.equal((await h.schedule.heartbeat()).outcome, "skipped");
		assert.equal(h.calls.uses, 0, "no card is spent on a guess");
		assert.equal(h.journal.uses().length, 0);
	}

	// An answering host that is not a valid base never receives the token.
	const h = harness({ inventory: structuredClone(due), base: "http://glm.example/api" });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "skipped");
	assert.equal(h.calls.uses, 0);
});

test("a saved lead re-arms the trigger from the inventory already known", async () => {
	const expiry = START + 30 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry)], week: [] } });
	h.poke();
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS - 1000);
	assert.equal(await h.schedule.heartbeat(), null, "half an hour out is not due under a five-minute lead");
	assert.equal(h.calls.reads, 0);

	h.settings.beforeMs = 60 * MINUTE;
	h.settings.beforeKey = "1h";
	h.schedule.invalidateConfig();
	assert.equal((await h.schedule.heartbeat()).outcome, "used");
	assert.equal(h.calls.uses, 1);
});

test("an unreadable inventory backs off for a minute and keeps what it knew", async () => {
	const expiry = START + 40 * MINUTE;
	let down = true;
	const h = harness({
		inventory: { fiveHour: [card(7, expiry)], week: [] },
		read(count, snapshot) {
			return down && count === 1 ? { id: "glm", status: "error", error: "GLM Code Plan: fetch failed", windows: [], meta: null } : snapshot;
		}
	});
	h.poke();
	h.advance(expiry - 5 * MINUTE - START);
	assert.equal((await h.schedule.heartbeat()).outcome, "unreadable");
	assert.equal(h.calls.uses, 0);
	assert.equal(await h.schedule.heartbeat(), null, "the retry waits a minute");
	assert.equal(h.calls.reads, 1);
	h.advance(MINUTE);
	down = false;
	assert.equal((await h.schedule.heartbeat()).outcome, "used", "the trigger the peeked inventory armed still stands");
	assert.equal(h.calls.uses, 1);
});

// ── failures ────────────────────────────────────────────────────────────────

test("a failing card does not hold back another card that expires sooner", async () => {
	const h = harness({
		inventory: {
			fiveHour: [card(1, START + 2 * MINUTE), card(2, START + 4 * MINUTE)],
			week: []
		},
		answer: { code: 500, success: false, msg: "vendor error" }
	});
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "failed");
	assert.deepEqual(h.bodies.map((body) => body.recordId), [1]);
	// Card 1 is waiting a minute for its retry; card 2 is due too and must be
	// attempted on the next heartbeat instead of starving behind card 1.
	h.advance(GLM_AUTO_REDEEM_HEARTBEAT_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "failed");
	assert.deepEqual(h.bodies.map((body) => body.recordId), [1, 2]);
});

test("a refused use is recorded and retried with a growing delay, then left alone", async () => {
	// Due at the first read, and still listed after its expiry time passes.
	const expiry = START + 4 * MINUTE;
	const h = harness({
		inventory: { fiveHour: [card(7, expiry)], week: [] },
		answer: { code: 500, success: false, msg: "reset record not found" }
	});
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "failed");
	assert.equal(h.journal.uses().length, 0, "a refused use is not a use");
	assert.equal(h.journal.lastError().message, "GLM reset card use: reset record not found");
	assert.equal(h.journal.lastError().attempts, 1);
	assert.equal(h.journal.lastError().recordId, 7);
	assert.equal(h.logs[0][0], "warn");

	// 1, 2, 4 and 8 minutes between attempts; nothing at all in between.
	const delays = [];
	let previous = h.now();
	for (const attempt of [2, 3, 4, 5]) {
		const gap = 2 ** (attempt - 2) * MINUTE;
		h.advance(gap - 1000);
		assert.equal(await h.schedule.heartbeat(), null, `attempt ${attempt} waits for its backoff`);
		assert.equal(h.calls.uses, attempt - 1, "and no request is made while it waits");
		h.advance(1000);
		delays.push(h.now() - previous);
		previous = h.now();
		assert.equal((await h.schedule.heartbeat()).outcome, "failed");
		assert.equal(h.journal.lastError().attempts, attempt);
	}
	assert.deepEqual(delays, [1, 2, 4, 8].map((minutes) => minutes * MINUTE));
	assert.equal(h.calls.uses, 5);

	// Five refusals: the card is left alone and the hourly rhythm returns.
	const reads = h.calls.reads;
	h.advance(16 * MINUTE);
	assert.equal(await h.schedule.heartbeat(), null, "an exhausted card triggers nothing");
	assert.equal(h.calls.reads, reads, "and it is not read about again either");
	assert.equal(h.calls.uses, 5);
	h.advance(GLM_AUTO_REDEEM_REFRESH_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "idle");
	assert.equal(h.calls.reads, reads + 1);
	assert.equal(h.calls.uses, 5, "a later read does not revive the exhausted card");
});

test("a call that failed on the wire but spent the card is recorded as the use it was", async () => {
	const expiry = START + 2 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry)], week: [] }, use: new Error("fetch failed"), landed: true });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	const result = await h.schedule.heartbeat();
	assert.equal(result.outcome, "used");
	assert.equal(result.verified, true);
	assert.equal(h.journal.uses().length, 1);
	assert.equal(h.journal.lastError(), null, "a spent card is not also reported as a failure");
});

test("a call that never reached the vendor is an ordinary failure", async () => {
	const expiry = START + 2 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry)], week: [] }, use: new Error("fetch failed") });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "failed");
	assert.equal(h.journal.uses().length, 0);
	assert.match(h.journal.lastError().message, /fetch failed$/);
});

test("an undecided outcome is settled by the next readable inventory", async () => {
	const expiry = START + 2 * MINUTE;
	const h = harness({
		inventory: { fiveHour: [card(7, expiry)], week: [] },
		use: new Error("fetch failed"),
		landed: true,
		// The confirming read after the call goes missing; the one after that works.
		read(count, snapshot) {
			return count === 2 ? { id: "glm", status: "error", error: "GLM Code Plan: fetch failed", windows: [], meta: null } : snapshot;
		}
	});
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	assert.equal((await h.schedule.heartbeat()).outcome, "failed", "without a readable inventory the call counts as failed");
	assert.equal(h.journal.lastError().recordId, 7);

	h.advance(MINUTE);
	const settled = await h.schedule.heartbeat();
	assert.equal(settled.outcome, "used", "the card is gone, so the call did land");
	assert.equal(settled.verified, true);
	assert.equal(h.calls.uses, 1, "the card is not spent twice while its outcome was open");
	assert.equal(h.journal.lastError(), null, "the failure report is withdrawn");
	assert.equal(h.journal.uses().length, 1);
});

// ── what the panel reads ────────────────────────────────────────────────────

test("the view names the waiting card, the day's uses and the last failure", async () => {
	const expiry = START + 20 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry)], week: [] } });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	await h.schedule.heartbeat();

	const waiting = h.schedule.view({ resetCards: { fiveHour: [card(7, expiry)], week: [] } });
	assert.equal(waiting.enabled, true);
	assert.equal(waiting.before, "5m");
	assert.equal(waiting.next, null, "a card outside the lead is not waiting yet");

	h.advance(20 * MINUTE - 5 * MINUTE);
	const due = h.schedule.view({ resetCards: { fiveHour: [card(7, expiry)], week: [] } });
	assert.deepEqual(due.next, { kind: "five-hour", recordId: 7, expireTime: glmMonitorStamp(new Date(expiry)), expireAt: expiry });
	assert.equal(due.used, null);
	assert.equal(due.error, null);

	assert.equal((await h.schedule.heartbeat()).outcome, "used");
	const after = h.schedule.view({});
	assert.equal(after.next, null);
	assert.deepEqual(after.used, { count: 1, last: { at: h.now(), kind: "five-hour" } });

	h.advance(GLM_AUTO_REDEEM_RECENT_MS);
	assert.equal(h.schedule.view({}).used, null, "a use is reported for a day");
});

test("the view hides a card the schedule gave up on and shows why", async () => {
	const expiry = START + 4 * MINUTE;
	const h = harness({ inventory: { fiveHour: [card(7, expiry)], week: [] }, answer: { code: 500, success: false, msg: "reset record not found" } });
	const inventory = () => ({ resetCards: { fiveHour: [card(7, expiry)], week: [] } });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	await h.schedule.heartbeat();
	const view = h.schedule.view(inventory());
	assert.equal(view.next.recordId, 7, "while retries remain the card is still waiting");
	assert.equal(view.error.message, "GLM reset card use: reset record not found");

	// Attempts 2 to 5 land 1, 2, 4 and 8 minutes after the one before.
	for (const gap of [1, 2, 4, 8]) {
		h.advance(gap * MINUTE);
		assert.equal((await h.schedule.heartbeat()).outcome, "failed");
	}
	assert.equal(h.calls.uses, 5);
	const givenUp = h.schedule.view(inventory());
	assert.equal(givenUp.next, null, "an exhausted card no longer promises a use");
	assert.equal(givenUp.error.message, "GLM reset card use: reset record not found", "but the reason stays visible");
});

test("decoration copies the GLM provider and leaves every other object alone", async () => {
	const h = harness({ inventory: { fiveHour: [], week: [card(16, START + DAY)] } });
	h.advance(GLM_AUTO_REDEEM_INITIAL_DELAY_MS);
	await h.schedule.heartbeat();
	const glm = { id: "glm", status: "ok", meta: { region: "https://api.z.ai", resetCards: { fiveHour: [], week: [] } } };
	const other = { id: "opencode-go", status: "ok", meta: {} };
	const broken = { id: "glm", status: "error", error: "boom", windows: [], meta: null };
	const providers = [other, glm, broken];
	const decorated = h.schedule.decorate(providers);
	assert.notEqual(decorated, providers);
	assert.equal(decorated[0], other, "another provider is the same object");
	assert.equal(decorated[2], broken, "a failed GLM read with nothing to report is the same object");
	assert.notEqual(decorated[1], glm, "the GLM provider is copied");
	assert.equal(glm.meta.resetCards.auto, undefined, "the cached object is never touched");
	assert.equal(decorated[1].meta.resetCards.auto.enabled, true);
	assert.equal(decorated[1].meta.resetCards.auto.before, "5m");
	assert.equal(decorated[1].meta.resetCards.week, glm.meta.resetCards.week, "the inventory itself is shared, not cloned");

	// An older journal entry keeps the segment alive after the last card is gone.
	const stale = { id: "glm", status: "ok", meta: {} };
	assert.equal(withGlmAutoRedeem(stale, { used: null, error: null }), stale, "no inventory and nothing to say adds nothing");
	const kept = withGlmAutoRedeem(stale, { used: { count: 1, last: { at: START, kind: "week" } }, error: null });
	assert.deepEqual(kept.meta.resetCards, { fiveHour: [], week: [], auto: kept.meta.resetCards.auto });
	assert.equal(stale.meta.resetCards, undefined);

	assert.equal(h.schedule.decorate("nope"), "nope");
});

test("start and stop own one heartbeat timer that never keeps a process alive", async () => {
	const realSetInterval = globalThis.setInterval;
	const realClearInterval = globalThis.clearInterval;
	const timers = [];
	globalThis.setInterval = (callback, ms) => {
		const timer = {
			callback,
			ms,
			unrefs: 0,
			cleared: 0,
			unref() { timer.unrefs += 1; }
		};
		timers.push(timer);
		return timer;
	};
	globalThis.clearInterval = (timer) => { if (timer) timer.cleared += 1; };
	try {
		const h = harness();
		h.schedule.start();
		h.schedule.start();
		assert.equal(timers.length, 1, "a second start does not fork a timer");
		assert.equal(timers[0].ms, GLM_AUTO_REDEEM_HEARTBEAT_MS);
		assert.equal(timers[0].unrefs, 1);
		// The timer callback is the public heartbeat: it does nothing when idle.
		await timers[0].callback();
		assert.equal(h.calls.reads, 0);
		h.schedule.stop();
		h.schedule.stop();
		assert.equal(timers[0].cleared, 1);
	} finally {
		globalThis.setInterval = realSetInterval;
		globalThis.clearInterval = realClearInterval;
	}
});

// ── the journal ─────────────────────────────────────────────────────────────

test("the journal keeps the newest ten uses for a week and the last failure", () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-auto-redeem-"));
	const file = join(dir, "state", "glm-auto-redeem.json");
	const warnings = [];
	try {
		const journal = createGlmAutoRedeemJournal(file, (message) => warnings.push(message));
		assert.deepEqual(journal.uses(), []);
		assert.equal(journal.lastError(), null);

		for (let index = 0; index < 12; index += 1) {
			journal.recordUse({ at: START + index * MINUTE, kind: index % 2 === 0 ? "week" : "five-hour", recordId: index + 1, expireTime: "2027-01-03 23:59:59" });
		}
		assert.equal(journal.uses().length, 10);
		assert.equal(journal.uses()[0].recordId, 12, "newest first");
		const stored = JSON.parse(readFileSync(file, "utf8"));
		assert.equal(stored.version, 1);
		assert.equal(stored.uses.length, 10);
		assert.equal(statSync(file).mode & 0o077, 0, "the journal is private to the user");

		// A use a week older than the newest one falls off.
		journal.recordUse({ at: START + 9 * DAY, kind: "week", recordId: 99, expireTime: "2027-01-10 23:59:59" });
		assert.deepEqual(journal.uses().map((use) => use.recordId), [99]);

		journal.recordError({ at: START + 9 * DAY, recordId: 99, kind: "week", expireTime: "2027-01-10 23:59:59", message: "boom", attempts: 1 });
		const reloaded = createGlmAutoRedeemJournal(file, null);
		assert.equal(reloaded.uses().length, 1);
		assert.equal(reloaded.lastError().message, "boom");
		assert.equal(reloaded.lastError().attempts, 1);

		// The same card going through later withdraws its own failure report.
		reloaded.recordUse({ at: START + 9 * DAY + MINUTE, kind: "week", recordId: 99, expireTime: "2027-01-10 23:59:59" });
		assert.equal(reloaded.lastError(), null);
		assert.equal(reloaded.uses().length, 2);

		// A corrupt file is an empty journal, reported once; so is an unwritable path.
		writeFileSync(file, "{not json");
		const corrupt = createGlmAutoRedeemJournal(file, (message) => warnings.push(message));
		assert.deepEqual(corrupt.uses(), []);
		assert.ok(warnings.some((message) => /ignoring corrupt/.test(message)), warnings.join("\n"));
		// A regular file where the journal's directory should be: nothing can be
		// read or written there, and that is reported once, not on every save.
		writeFileSync(join(dir, "file.json"), "not a directory");
		const blockedWarnings = [];
		const blocked = createGlmAutoRedeemJournal(join(dir, "file.json", "glm-auto-redeem.json"), (message) => blockedWarnings.push(message));
		blocked.recordUse({ at: START, kind: "week", recordId: 1, expireTime: "x" });
		blocked.recordUse({ at: START, kind: "week", recordId: 2, expireTime: "x" });
		assert.equal(blockedWarnings.length, 1, blockedWarnings.join("\n"));
		assert.match(blockedWarnings[0], /cannot (read|write) /);
		assert.equal(blocked.uses().length, 2, "the journal keeps working in memory");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a journal write merges what another process recorded meanwhile", () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-auto-redeem-merge-"));
	const file = join(dir, "glm-auto-redeem.json");
	try {
		const first = createGlmAutoRedeemJournal(file, null);
		const second = createGlmAutoRedeemJournal(file, null);
		first.recordUse({ at: START, kind: "week", recordId: 1, expireTime: "2027-01-03 23:59:59" });
		second.recordUse({ at: START + MINUTE, kind: "five-hour", recordId: 2, expireTime: "2027-01-03 23:59:59" });
		const reloaded = createGlmAutoRedeemJournal(file, null);
		assert.deepEqual(reloaded.uses().map((use) => use.recordId).sort(), [1, 2]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

// ── the DSH host ────────────────────────────────────────────────────────────

const GLM_WIRE = { zai: glmCreditFixture(), bigmodel: null };
const GLM_CREDENTIALS = { ZAI_API_KEY: "sk-glm" };

/** A reset-card inventory with one available weekly card that expires at an epoch ms. */
const weeklyInventory = (expireAt) => ({
	code: 200,
	success: true,
	data: {
		fiveHourResets: [],
		weekResets: [{ recordId: 16, grantType: "GLOBAL", expireTime: glmMonitorStamp(new Date(expireAt)), available: true }]
	}
});

test("the host answers /usage with the reset-card view, and an unchanged document still answers 304", async (t) => {
	// The host keeps its journal in the directory it shares with the macOS
	// panel; point that directory at a throwaway one for this test.
	const sharedHome = mkdtempSync(join(tmpdir(), "dsh-auto-redeem-shared-"));
	const previousHome = process.env.DSH_PROVIDER_USAGE_HOME;
	process.env.DSH_PROVIDER_USAGE_HOME = sharedHome;
	t.after(() => {
		if (previousHome === undefined) delete process.env.DSH_PROVIDER_USAGE_HOME;
		else process.env.DSH_PROVIDER_USAGE_HOME = previousHome;
		rmSync(sharedHome, { recursive: true, force: true });
	});
	const journalFile = join(sharedHome, GLM_AUTO_REDEEM_JOURNAL_FILE);
	const usedAt = Date.now() - 5 * MINUTE;
	writeFileSync(journalFile, JSON.stringify({
		version: 1,
		uses: [{ at: usedAt, kind: "week", recordId: 16, expireTime: "2027-01-03 23:59:59" }],
		lastError: null
	}));
	const { routes, disposeAll } = await boot({
		wire: { glm: GLM_WIRE, glmReset: weeklyInventory(Date.now() + 3 * DAY) },
		credentialMap: GLM_CREDENTIALS
	});
	try {
		const res = await callRoute(routes, "/provider-usage/usage");
		const glm = res.body.providers.find((provider) => provider.id === "glm");
		assert.equal(glm.meta.resetCards.week.length, 1);
		assert.deepEqual(glm.meta.resetCards.auto, {
			enabled: false,
			before: "5m",
			next: null,
			used: { count: 1, last: { at: usedAt, kind: "week" } },
			error: null
		});

		// The view carries absolute times only, so it does not defeat the ETag.
		const again = await callRoute(routes, "/provider-usage/usage", { headers: { "if-none-match": res.headers.etag } });
		assert.equal(again.status, 304);
	} finally {
		disposeAll();
	}
});

test("a saved switch or lead reaches the schedule with the next response, not a minute later", async () => {
	// The schedule reads its settings at most once a minute. A save applies them
	// to the live config at once, so the view must not keep answering from the
	// copy it cached before the save.
	let live = null;
	const settings = makeSettings({
		value: { glmEnabled: true, glmApiKeyEnv: "ZAI_API_KEY", glmRegion: "zai", glmResetAutoUse: true, glmResetAutoUseBefore: "5m" },
		revision: 5,
		onUpdate: (patch) => { Object.assign(live, patch); }
	});
	const { routes, config, disposeAll } = await boot({
		wire: { glm: GLM_WIRE, glmReset: weeklyInventory(Date.now() + 3 * DAY) },
		credentialMap: GLM_CREDENTIALS,
		config: { glmResetAutoUse: true }, services: { settings }
	});
	live = config;
	const autoOf = async () => {
		const res = await callRoute(routes, "/provider-usage/usage");
		return res.body.providers.find((provider) => provider.id === "glm").meta.resetCards.auto;
	};
	try {
		assert.equal((await autoOf()).enabled, true, "the switch is on until it is saved off");
		const saved = await callRoute(routes, "/provider-usage/settings", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ patch: { glmResetAutoUse: false, glmResetAutoUseBefore: "6h" }, expectedRevision: 5 })
		});
		assert.equal(saved.status, 200);
		const after = await autoOf();
		assert.equal(after.enabled, false, "the next response already shows the saved switch");
		assert.equal(after.before, "6h", "and the saved lead");
	} finally {
		disposeAll();
	}
});

test("the host schedule reads through the provider cache and spends a due card with the quota credential", async () => {
	const expiry = Date.now() + 2 * MINUTE;
	const wire = installWire({ glm: GLM_WIRE, glmReset: weeklyInventory(expiry), glmResetUse: { code: 200, success: true, data: null } });
	const { ctx, disposeAll } = makeCtx({ credentialMap: GLM_CREDENTIALS });
	const profileDir = mkdtempSync(join(tmpdir(), "dsh-auto-redeem-profile-"));
	try {
		const config = { glmEnabled: true, glmApiKeyEnv: "ZAI_API_KEY", glmRegion: "zai", glmResetAutoUse: true, glmResetAutoUseBefore: "5m", cacheMs: 0 };
		const readConfig = makeConfigReader(ctx, config);
		const providerCache = new Map();
		const schedule = createHostAutoRedeem({ ctx, readConfig, providerCache, profileDir, sharedDir: profileDir });

		// Quiet until the widget's own polling has read something (or five
		// minutes pass): the schedule adopts that read instead of making its own.
		assert.equal(await schedule.heartbeat(), null);
		assert.equal(wire.requests.length, 0);
		await readProvider("glm", readConfig, ctx, false, providerCache, readConfig());
		assert.equal(wire.requests.filter((request) => request.url.includes("/customer-package-reset/use")).length, 0, "reading the quota spends nothing");

		assert.equal((await schedule.heartbeat()).outcome, "used");
		const use = wire.requests.filter((request) => request.url.includes("/customer-package-reset/use"));
		assert.equal(use.length, 1, "exactly one card is spent");
		assert.equal(use[0].url, "https://api.z.ai/api/biz/customer-package-reset/use", "on the host that answered the quota read");
		assert.equal(use[0].headers.get("authorization"), "sk-glm", "with the credential the quota read used");
		assert.equal(JSON.parse(use[0].body).recordId, 16);
		assert.equal(wire.requests.filter((request) => request.method !== "GET").length, 1, "the use call is the only write to the vendor");

		const stored = JSON.parse(readFileSync(join(profileDir, GLM_AUTO_REDEEM_JOURNAL_FILE), "utf8"));
		assert.equal(stored.uses.length, 1);
		assert.equal(stored.uses[0].recordId, 16);
		assert.equal(stored.uses[0].expireTime, glmMonitorStamp(new Date(expiry)));
		assert.equal(statSync(join(profileDir, GLM_AUTO_REDEEM_JOURNAL_FILE)).mode & 0o077, 0);
		// The confirming read went through the same cache the widget is served from.
		assert.ok(providerCache.get("glm").value.meta.resetCards, "the provider cache holds the refreshed inventory");
	} finally {
		disposeAll();
		rmSync(profileDir, { recursive: true, force: true });
	}
});

test("the host schedule leaves GLM alone when the provider or the switch is off", async () => {
	for (const overrides of [{ glmEnabled: false }, { glmResetAutoUse: false }]) {
		const wire = installWire({ glm: GLM_WIRE, glmReset: weeklyInventory(Date.now() + MINUTE) });
		const { ctx, disposeAll } = makeCtx({ credentialMap: GLM_CREDENTIALS });
		try {
			const readConfig = makeConfigReader(ctx, { glmApiKeyEnv: "ZAI_API_KEY", glmRegion: "zai", glmResetAutoUse: true, glmResetAutoUseBefore: "5m", cacheMs: 0, ...overrides });
			const schedule = createHostAutoRedeem({ ctx, readConfig, providerCache: new Map(), profileDir: "" });
			assert.equal(await schedule.heartbeat(), null, JSON.stringify(overrides));
			assert.equal(wire.requests.length, 0, "not even the inventory is read");
			assert.equal(schedule.view({ resetCards: { fiveHour: [], week: [] } }).enabled, false);
		} finally {
			disposeAll();
		}
	}
});

// ── the macOS panel ─────────────────────────────────────────────────────────

test("the macOS schedule reads GLM through the collector and spends a due card with the panel's key", async () => {
	const expiry = Date.now() + 2 * MINUTE;
	const wire = installWire({ glm: GLM_WIRE, glmReset: weeklyInventory(expiry), glmResetUse: { code: 200, success: true, data: null } });
	let clock = START;
	const config = normalizeDesktopConfig({ glmResetAutoUse: true, credentials: { ZAI_API_KEY: "sk-glm" } });
	const collector = createUsageCollector({ getConfig: () => config, fetchImpl: globalThis.fetch, now: () => clock });
	const dir = mkdtempSync(join(tmpdir(), "dsh-auto-redeem-home-"));
	try {
		const schedule = createGlmAutoRedeem({
			getConfig: () => ({ enabled: config.glmResetAutoUse, glmEnabled: config.glmEnabled, beforeMs: 5 * MINUTE, beforeKey: config.glmResetAutoUseBefore }),
			readSnapshot: (force) => collector.read("glm", force),
			// What the panel's own polling leaves in the cache.
			peek: () => collector.peek("glm"),
			resolveToken: () => createCredentialResolver({ env: {}, overrides: config.credentials })(["ZAI_API_KEY"]),
			journal: createGlmAutoRedeemJournal(join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE), null),
			now: () => clock
		});

		// The panel is closed and its cache has expired: the schedule reads on its own.
		clock += 10 * MINUTE;
		assert.equal((await schedule.heartbeat()).outcome, "used");
		const use = wire.requests.filter((request) => request.url.includes("/customer-package-reset/use"));
		assert.equal(use.length, 1);
		assert.equal(use[0].url, "https://api.z.ai/api/biz/customer-package-reset/use");
		assert.equal(use[0].headers.get("authorization"), "sk-glm", "the key saved in Settings, as the quota read uses it");
		assert.equal(JSON.parse(use[0].body).recordId, 16);
		assert.equal(wire.requests.filter((request) => request.method !== "GET").length, 1, "the use call is the only write to the vendor");
		assert.equal(JSON.parse(readFileSync(join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE), "utf8")).uses.length, 1);

		// What the panel is served next reports the card.
		const served = schedule.decorateUsage(await collector.collect(false));
		assert.equal(served.providers.find((entry) => entry.id === "glm").meta.resetCards.auto.used.count, 1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
