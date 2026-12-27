// Design-review regressions for the host half: stale-while-revalidate as RFC
// 5861 defines it, bounded staleness, backoff for a failing vendor, the Host
// fence without a connection service, one registry request per day, the chat
// command matching the route, and the reset-card schedule that two processes
// (DSH host and macOS panel) run against one account.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	GLM_AUTO_REDEEM_INITIAL_DELAY_MS,
	GLM_AUTO_REDEEM_JOURNAL_FILE,
	GLM_AUTO_REDEEM_LOCK_FILE,
	GLM_AUTO_REDEEM_LOCK_STALE_MS,
	GLM_AUTO_REDEEM_REFRESH_MS,
	createGlmAutoRedeem,
	createGlmAutoRedeemJournal,
	createGlmAutoRedeemLock,
	glmAutoRedeemSharedDir,
	glmAutoRedeemSharedJournalPath
} from "../lib/glm-auto-redeem.js";
import { createHostAutoRedeem } from "../lib/host/auto-redeem.js";
import { renderUsageText } from "../lib/host/render.js";
import { carryOpencodeUsage, readProvider, retryDelayMs } from "../lib/host/usage.js";
import { makeConfigReader } from "../lib/host/probe.js";
import { RETRY_BACKOFF_MAX_MS, STALE_SERVE_MAX_MS } from "../lib/host/common.js";
import { balanceThresholds } from "../lib/host/normalize.js";
import { glmMonitorStamp } from "../lib/providers.js";
import { desktopHome } from "../desktop/lib/paths.mjs";
import {
	boot,
	callRoute,
	glmCreditFixture,
	goEntry,
	installWire,
	makeCtx,
	makeSettings,
	usagePayload,
	usageService
} from "./support/harness.mjs";

const MINUTE = 60_000;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const CREDS = { OPENCODE_GO_API_KEY: "sk-go", ZAI_API_KEY: "sk-glm" };
const onlyGo = { cacheMs: 40, opencodeGoSource: "opencode-go", deepseekEnabled: false, commandCodeEnabled: false, glmEnabled: false, kimiEnabled: false, minimaxEnabled: false, opencodeConsoleEnabled: false };
const goOf = (body) => body.providers.find((provider) => provider.id === "opencode-go");

/** Boot with only OpenCode GO, read through a gated (controllably slow) service stub. */
async function bootGated(config = {}, services = {}) {
	const gates = [];
	const service = usageService(() => new Promise((resolve) => { gates.push(resolve); }));
	const { routes, disposeAll } = await boot({
		entries: [goEntry()],
		services: { opencodeGoUsage: service, ...services },
		credentialMap: CREDS,
		config: { ...onlyGo, ...config }
	});
	return { gates, routes, disposeAll };
}

// ── stale-while-revalidate ─────────────────────────────────────────────────

test("a poll that arrives during a background revalidation is answered at once with the stale value", async () => {
	const { gates, routes, disposeAll } = await bootGated();
	try {
		const first = callRoute(routes, "/provider-usage/usage");
		await sleep(10);
		gates[0](usagePayload());
		await first;
		await sleep(60);
		// Expired: stale at once, and the revalidation starts in the background.
		const second = await Promise.race([callRoute(routes, "/provider-usage/usage"), sleep(500).then(() => null)]);
		assert.notEqual(second, null);
		assert.equal(goOf(second.body).servedStale, true);
		await sleep(10);
		assert.equal(gates.length, 2);
		// RFC 5861: a request during the revalidation is answered with the
		// stale value immediately too — it used to block on the upstream read
		// (up to the 20 s timeout).
		const third = await Promise.race([callRoute(routes, "/provider-usage/usage"), sleep(500).then(() => null)]);
		assert.notEqual(third, null, "the poll during the revalidation must not wait for the upstream");
		assert.equal(third.status, 200);
		assert.equal(goOf(third.body).servedStale, true);
		assert.equal(gates.length, 2, "still one upstream read for all of them");
		// Fresh once the revalidation lands.
		gates[1](usagePayload({ monthly: { status: "ok", percent: 42, resetsAt: null } }));
		await sleep(10);
		const fourth = await callRoute(routes, "/provider-usage/usage");
		assert.equal(goOf(fourth.body).servedStale, undefined);
		assert.equal(goOf(fourth.body).windows.find((window) => window.key === "monthly").percent, 42);
	} finally {
		disposeAll();
	}
});

test("a forced refresh during a background revalidation still waits for the fresh read", async () => {
	const { gates, routes, disposeAll } = await bootGated();
	try {
		const first = callRoute(routes, "/provider-usage/usage");
		await sleep(10);
		gates[0](usagePayload());
		await first;
		await sleep(60);
		const stale = await callRoute(routes, "/provider-usage/usage");
		assert.equal(goOf(stale.body).servedStale, true);
		await sleep(10);
		let resolved = false;
		const forced = callRoute(routes, "/provider-usage/usage", { url: "/provider-usage/usage?refresh=1" });
		forced.then(() => { resolved = true; });
		await sleep(50);
		assert.equal(resolved, false, "refresh=1 joins the in-flight read instead of answering stale");
		assert.equal(gates.length, 2, "and does not fork a second read");
		gates[1](usagePayload({ monthly: { status: "ok", percent: 42, resetsAt: null } }));
		const fresh = await forced;
		assert.equal(goOf(fresh.body).servedStale, undefined);
	} finally {
		disposeAll();
	}
});

test("a cached failure is re-served as it is, never labelled as stale data", async () => {
	const { routes, wire, disposeAll } = await boot({
		credentialMap: CREDS,
		config: { ...onlyGo, opencodeGoSource: "builtin", cacheMs: 20 }
	});
	try {
		wire.state.opencodeStatus = 401;
		wire.state.opencode = { error: "bad key" };
		const first = await callRoute(routes, "/provider-usage/usage");
		assert.equal(first.status, 502);
		assert.equal(goOf(first.body).status, "error");
		await sleep(40);
		const second = await callRoute(routes, "/provider-usage/usage");
		// The error card stays an error card: the「缓存」label and the stale
		// follow-up poll were for numbers, not for a rejected key.
		assert.equal(second.status, 502);
		assert.equal(goOf(second.body).status, "error");
		assert.equal(goOf(second.body).servedStale, undefined);
		assert.equal(second.body.servedStale, false);
		assert.equal(second.body.staleSince, undefined);
	} finally {
		disposeAll();
	}
});

test("stale answers say when the data was last fresh, and a day-old read gives way to the error", async () => {
	const realNow = Date.now;
	let offset = 0;
	Date.now = () => realNow() + offset;
	const { routes, wire, disposeAll } = await boot({
		credentialMap: CREDS,
		config: { ...onlyGo, opencodeGoSource: "builtin", cacheMs: 40 }
	});
	try {
		const readFrom = realNow();
		const first = await callRoute(routes, "/provider-usage/usage");
		assert.equal(goOf(first.body).status, "ok");
		const readUntil = realNow();
		wire.state.opencodeError = new Error("fetch failed");
		// The TTL (monotonic) runs out; the wall clock is an hour ahead of the
		// last good read.
		offset = 3600_000;
		await sleep(60);
		const hour = await callRoute(routes, "/provider-usage/usage");
		const go = goOf(hour.body);
		assert.equal(hour.status, 200);
		assert.equal(go.servedStale, true);
		const goodAt = go.staleSince;
		assert.ok(goodAt >= readFrom && goodAt <= readUntil, `staleSince is the wall-clock time of the read (${goodAt})`);
		assert.equal(hour.body.staleSince, goodAt, "the document names its oldest data too");
		await sleep(20);
		// The revalidation behind that answer failed too; the document is the
		// same stale one, so the tag still matches.
		const hourAgain = await callRoute(routes, "/provider-usage/usage", { headers: { "if-none-match": hour.headers.etag } });
		assert.equal(hourAgain.status, 304, "an unchanged stale document still negotiates to 304");
		// Past the cap the numbers are older than every window they describe.
		offset = STALE_SERVE_MAX_MS + 3600_000;
		await sleep(1050);
		// This poll still answers with the stale value and starts the
		// revalidation that gives way to the error…
		await callRoute(routes, "/provider-usage/usage");
		await sleep(20);
		const day = await callRoute(routes, "/provider-usage/usage");
		const aged = goOf(day.body);
		assert.equal(aged.status, "error");
		assert.equal(aged.transient, true, "the failure is still the wire's, not the user's");
		assert.equal(aged.lastGoodAt, goodAt, "and it says how old the last good read was");
		assert.equal(aged.servedStale, undefined);
		assert.equal(day.body.servedStale, false);
		// A recovered vendor brings the numbers back.
		wire.state.opencodeError = null;
		const back = await callRoute(routes, "/provider-usage/usage", { url: "/provider-usage/usage?refresh=1" });
		assert.equal(goOf(back.body).status, "ok");
		assert.equal(goOf(back.body).lastGoodAt, undefined);
	} finally {
		Date.now = realNow;
		disposeAll();
	}
});

test("a slow console token read keeps the previous Token summary instead of dropping it", () => {
	const previous = {
		id: "opencode-go",
		status: "ok",
		windows: [{ key: "monthly", percent: 30, resetsAt: "2026-12-31T00:00:00.000Z", tokensUsed: 1160 }],
		meta: {
			opencodeUsage: { ok: true, from: "2026-12-01", to: "2026-12-18", source: "console" },
			totals: { tokensIn: 5, tokensOut: 6, tokensCached: 7, cacheHitRate: 0.5, requests: 9 },
			models: [{ model: "deepseek-v4-pro", tokensUsed: 100, requests: 1, share: 1 }]
		}
	};
	const current = {
		id: "opencode-go",
		status: "ok",
		windows: [{ key: "monthly", percent: 40, resetsAt: "2026-12-31T00:00:00.000Z" }],
		meta: { opencodeUsage: { ok: false, reason: "read-failed", transient: true, message: "timed out" } }
	};
	const carried = carryOpencodeUsage(current, previous);
	assert.equal(carried.windows[0].percent, 40, "the quota is the current read");
	assert.equal(carried.windows[0].tokensUsed, 1160, "the token total is the last one that was read");
	assert.equal(carried.meta.opencodeUsage.transient, true, "the tooltip can still say the summary is old");
	assert.equal(carried.meta.opencodeUsage.ok, true);
	assert.equal(carried.meta.totals.requests, 9);
	assert.deepEqual(carried.meta.models, previous.meta.models);
	// A different billing period is not carried: those totals describe another period.
	const nextPeriod = { ...current, windows: [{ ...current.windows[0], resetsAt: "2027-01-31T00:00:00.000Z" }] };
	assert.equal(carryOpencodeUsage(nextPeriod, previous).windows[0].tokensUsed, undefined);
	for (const windows of [[], [{ key: "monthly" }], [{ key: "monthly", resetsAt: "invalid" }]]) {
		const unknown = { ...current, windows };
		assert.equal(carryOpencodeUsage(unknown, previous), unknown);
		assert.equal(carryOpencodeUsage(current, { ...previous, windows }), current);
		assert.equal(carryOpencodeUsage(unknown, { ...previous, windows }), unknown);
	}
	// A setup failure is a different story, and a first read has nothing to carry.
	assert.equal(carryOpencodeUsage({ ...current, meta: { opencodeUsage: { ok: false, reason: "no-credential" } } }, previous).meta.totals, undefined);
	assert.equal(carryOpencodeUsage(current, undefined), current);
});

test("the low-balance thresholds are settings: normalized and shipped with the usage document", async () => {
	assert.deepEqual(balanceThresholds({}), { warn: 5, critical: 1 }, "the schema defaults");
	assert.deepEqual(balanceThresholds({ lowBalanceWarn: 10, lowBalanceCritical: 3 }), { warn: 10, critical: 3 });
	assert.deepEqual(balanceThresholds({ lowBalanceWarn: 2, lowBalanceCritical: 3 }), { warn: 2, critical: 2 }, "critical is clamped to warn");
	assert.deepEqual(balanceThresholds({ lowBalanceWarn: -1, lowBalanceCritical: "x" }), { warn: 5, critical: 1 }, "malformed values fall back");
	const { routes, disposeAll } = await boot({ credentialMap: CREDS, config: { lowBalanceWarn: 10, lowBalanceCritical: 3 } });
	try {
		const response = await callRoute(routes, "/provider-usage/usage");
		assert.equal(response.status, 200);
		assert.deepEqual(response.body.thresholds, { warn: 10, critical: 3 }, "the client paints with the host's settings");
	} finally {
		disposeAll();
	}
});

test("a vendor that keeps failing on the wire is retried on a growing delay, not on every poll", async () => {
	// The numbers: the ordinary cadence (at least a second), doubled per
	// consecutive failure, capped, and a vendor Retry-After wins when longer.
	assert.equal(retryDelayMs(30_000, 1), 30_000);
	assert.equal(retryDelayMs(30_000, 2), 60_000);
	assert.equal(retryDelayMs(30_000, 3), 120_000);
	assert.equal(retryDelayMs(30_000, 6), RETRY_BACKOFF_MAX_MS);
	assert.equal(retryDelayMs(0, 1), 1_000, "cacheMs 0 still backs off for a second");
	assert.equal(retryDelayMs(30_000, 1, 300_000), 300_000);
	assert.equal(retryDelayMs(30_000, 4, 60_000), 240_000, "the computed delay is kept when Retry-After is shorter");
	assert.equal(retryDelayMs(30_000, 1, "soon"), 30_000);
	const { routes, wire, disposeAll } = await boot({
		credentialMap: CREDS,
		config: { ...onlyGo, opencodeGoSource: "builtin", cacheMs: 40 }
	});
	try {
		await callRoute(routes, "/provider-usage/usage");
		const reads = () => wire.requests.filter((request) => new URL(request.url).pathname.endsWith("/v1/usage")).length;
		wire.state.opencodeError = new Error("fetch failed");
		await sleep(60);
		const stale = await callRoute(routes, "/provider-usage/usage");
		assert.equal(goOf(stale.body).servedStale, true);
		await sleep(20);
		const failedOnce = reads();
		assert.equal(failedOnce, 2, "the expired poll revalidated once");
		// Polls keep coming; none of them reaches the vendor during the backoff.
		for (let index = 0; index < 3; index += 1) {
			const again = await callRoute(routes, "/provider-usage/usage");
			assert.equal(goOf(again.body).servedStale, true, "the stale value keeps answering");
		}
		await sleep(20);
		assert.equal(reads(), failedOnce, "no request before the delay has passed");
		// A manual refresh is the user's call and retries at once.
		await callRoute(routes, "/provider-usage/usage", { url: "/provider-usage/usage?refresh=1" });
		assert.equal(reads(), failedOnce + 1);
	} finally {
		disposeAll();
	}
});

test("a rolled-back system clock neither freezes the cache nor ages data out", async () => {
	const realNow = Date.now;
	const { routes, wire, disposeAll } = await boot({
		credentialMap: CREDS,
		config: { ...onlyGo, opencodeGoSource: "builtin", cacheMs: 30 }
	});
	try {
		await callRoute(routes, "/provider-usage/usage");
		const reads = () => wire.requests.filter((request) => new URL(request.url).pathname.endsWith("/v1/usage")).length;
		const before = reads();
		Date.now = () => realNow() - 3600_000;
		await sleep(60);
		await callRoute(routes, "/provider-usage/usage");
		await sleep(20);
		assert.equal(reads(), before + 1, "the TTL runs on the monotonic clock: the poll after it re-reads");
	} finally {
		Date.now = realNow;
		disposeAll();
	}
});

test("a settings save while a read is in flight keeps that read: no second upstream request", async () => {
	const settings = makeSettings({ value: {}, revision: 1 });
	const { gates, routes, disposeAll } = await bootGated({ cacheMs: 60_000 }, { settings });
	try {
		const first = callRoute(routes, "/provider-usage/usage");
		await sleep(10);
		assert.equal(gates.length, 1);
		const saved = await callRoute(routes, "/provider-usage/settings", {
			method: "POST",
			body: JSON.stringify({ patch: { providerOrder: ["opencode-go"] }, expectedRevision: 1 })
		});
		assert.equal(saved.status, 200);
		let secondResolved = false;
		const second = callRoute(routes, "/provider-usage/usage");
		second.then(() => { secondResolved = true; });
		await sleep(30);
		assert.equal(secondResolved, false, "a reorder-only save leaves the identity unchanged, so the poll joins the read");
		assert.equal(gates.length, 1, "the in-flight read is kept, not dropped and re-issued");
		gates[0](usagePayload());
		const [, r2] = await Promise.all([first, second]);
		assert.equal(goOf(r2.body).servedStale, undefined);
	} finally {
		disposeAll();
	}
});

// ── update check ────────────────────────────────────────────────────────────

test("one registry request answers the boot check and every poll that follows", async () => {
	const { routes, wire, disposeAll } = await boot({
		credentialMap: CREDS,
		config: { ...onlyGo, opencodeGoSource: "builtin", cacheMs: 60_000, updateCheck: true }
	});
	try {
		await Promise.all([callRoute(routes, "/provider-usage/usage"), callRoute(routes, "/provider-usage/usage")]);
		await sleep(20);
		await callRoute(routes, "/provider-usage/usage");
		await sleep(20);
		assert.equal(wire.requests.filter((request) => request.url.includes("registry.npmjs.org")).length, 1);
	} finally {
		disposeAll();
	}
});

// ── Host fence without the connection service ──────────────────────────────

test("without the connection service the Host allow-list is loopback plus the bind address, never skipped", async () => {
	const settings = makeSettings({ value: {}, revision: 1 });
	const rebound = { host: "rebound.evil.test:1234", origin: "http://rebound.evil.test:1234" };
	const { routes, ctx, disposeAll } = await boot({ services: { settings }, credentialMap: CREDS, config: { ...onlyGo, opencodeGoSource: "builtin" } });
	try {
		// A rebound page forges Host and Origin together. DSH's own /api fence
		// refuses it whether or not the connection service is mounted; so
		// does this one now (it used to skip the allow-list entirely).
		assert.equal((await callRoute(routes, "/provider-usage/usage", rebound)).status, 403);
		assert.equal((await callRoute(routes, "/provider-usage/settings", rebound)).status, 403);
		const post = await callRoute(routes, "/provider-usage/settings", {
			method: "POST",
			body: JSON.stringify({ patch: { glmBaseUrl: "https://attacker.example" } }),
			...rebound
		});
		assert.equal(post.status, 403, "a rebound page cannot point the GLM key at another host");
		// The listener's own bind address is admitted on any port, like DSH admits it.
		ctx.webServer.host = "192.168.1.5";
		const lan = await callRoute(routes, "/provider-usage/settings", { host: "192.168.1.5:65535", origin: "http://192.168.1.5:65535" });
		assert.equal(lan.status, 200);
		const other = await callRoute(routes, "/provider-usage/settings", { host: "192.168.1.6:1234", origin: "http://192.168.1.6:1234" });
		assert.equal(other.status, 403, "a LAN neighbour that is not the bind address stays refused");
		ctx.webServer.host = "0.0.0.0";
		const wildcard = await callRoute(routes, "/provider-usage/settings", { host: "192.168.1.5:1234", origin: "http://192.168.1.5:1234" });
		assert.equal(wildcard.status, 403, "a wildcard bind declares no address: LAN serving goes through trustedHosts");
	} finally {
		disposeAll();
	}
});

// ── the chat command matches the route ─────────────────────────────────────

test("the chat command marks stale data, counts down to resets and shows the reset-card view like the route", async (t) => {
	const journalHome = mkdtempSync(join(tmpdir(), "dsh-host-design-journal-"));
	const previousHome = process.env.DSH_PROVIDER_USAGE_HOME;
	process.env.DSH_PROVIDER_USAGE_HOME = journalHome;
	t.after(() => {
		if (previousHome === undefined) delete process.env.DSH_PROVIDER_USAGE_HOME;
		else process.env.DSH_PROVIDER_USAGE_HOME = previousHome;
		rmSync(journalHome, { recursive: true, force: true });
	});
	const expiry = Date.now() + 2 * 60_000;
	const usedAt = Date.now() - 5 * MINUTE;
	writeFileSync(join(journalHome, GLM_AUTO_REDEEM_JOURNAL_FILE), JSON.stringify({
		version: 1,
		uses: [{ at: usedAt, kind: "week", recordId: 16, expireTime: "2027-01-03 23:59:59" }],
		lastError: null
	}));
	const { routes, commands, wire, disposeAll } = await boot({
		wire: { glm: { zai: glmCreditFixture(), bigmodel: null }, glmReset: { code: 200, success: true, data: { fiveHourResets: [], weekResets: [{ recordId: 16, grantType: "GLOBAL", expireTime: glmMonitorStamp(new Date(expiry)), available: true }] } } },
		credentialMap: CREDS,
		config: { ...onlyGo, opencodeGoSource: "builtin", cacheMs: 0, glmEnabled: true, glmResetAutoUse: true, glmRegion: "zai" }
	});
	try {
		const command = commands.find((candidate) => candidate.name === "provider-usage");
		const fresh = await command.handler();
		assert.equal(fresh.kind, "success");
		// Reset cards: the same view the widget's line shows (counts, the next
		// automatic use, the day's uses) — the route attaches it too.
		assert.match(fresh.text, /重置卡: 周卡 1 张（最早 [\d-]+ [\d:]+ 到期，北京时间）/);
		assert.match(fresh.text, /(\d+ 分钟|不到 1 分钟)后自动使用一张周卡/);
		assert.match(fresh.text, /最近 24 小时自动用掉 1 张/);
		const route = await callRoute(routes, "/provider-usage/usage");
		const auto = route.body.providers.find((provider) => provider.id === "glm").meta.resetCards.auto;
		assert.equal(auto.used.count, 1);
		assert.equal(auto.next.recordId, 16);
		// A relative countdown before the absolute moment; never a broken date.
		assert.match(fresh.text, /% \(正常\), 重置于 .+（(已到重置时间|[^）]+后)）/);
		assert.doesNotMatch(fresh.text, /已过期后/, "an elapsed reset reads as elapsed, not as a countdown");
		assert.doesNotMatch(fresh.text, /Invalid Date/);

		// Stale data is labelled, like the widget's「缓存」tag.
		wire.state.opencodeError = new Error("fetch failed");
		const stale = await command.handler();
		assert.equal(stale.kind, "success");
		assert.match(stale.text, /OpenCode GO（缓存，.+ 的数据）/);
	} finally {
		disposeAll();
	}
});

test("renderUsageText survives broken timestamps and says how old an abandoned read was", () => {
	const text = renderUsageText({
		ok: true,
		providers: [{
			id: "opencode-go",
			name: "OpenCode GO",
			status: "ok",
			windows: [{ key: "rolling", percent: 3, status: "ok", resetsAt: "not a date" }, { key: "weekly", percent: 3, status: "ok", resetsAt: null }]
		}, {
			id: "glm",
			name: "GLM Code Plan",
			status: "error",
			error: "fetch failed",
			lastGoodAt: Date.now() - STALE_SERVE_MAX_MS
		}],
		providerOrder: []
	}, "en");
	assert.doesNotMatch(text, /Invalid Date/);
	assert.match(text, /5-hour window: 3% \(ok\)$/m);
	assert.match(text, /GLM Code Plan: unavailable — fetch failed\n {4}\(last good read .+; older data is no longer shown\)/);
	const overdue = renderUsageText({ providers: [{ id: "kimi", name: "Kimi", status: "ok", windows: [{ key: "weekly", percent: 3, status: "ok", resetsAt: Date.now() - 1000 }] }] }, "en");
	assert.match(overdue, /resets at .+ \(overdue\)/);
});

// ── the reset-card schedule across two processes ───────────────────────────

const START = Date.parse("2027-01-03T12:00:00Z");
const card = (recordId, expireAt) => ({ recordId, grantType: "DIRECT", expireTime: glmMonitorStamp(new Date(expireAt)) });

/** One vendor shared by every schedule, non-atomic like the audit's premise. */
function vendor(expireAt = START + 2 * MINUTE) {
	const inventory = { fiveHour: [], week: [card(7, expireAt)] };
	const uses = [];
	return {
		uses,
		inventory,
		snapshot() {
			return { id: "glm", status: "ok", source: "credential:ZAI_API_KEY", meta: { region: "https://api.z.ai", resetCards: structuredClone(inventory) } };
		},
		async use(_url, init) {
			const body = JSON.parse(init.body);
			uses.push(body.recordId);
			await sleep(5);
			for (const list of ["fiveHour", "week"]) inventory[list] = inventory[list].filter((row) => row.recordId !== body.recordId);
			return new Response(JSON.stringify({ code: 200, success: true, data: null }), { status: 200, headers: { "content-type": "application/json" } });
		}
	};
}

/** A clock object both clocks of a schedule read; `advance` moves time on. */
function clockAt(value) {
	return { value, advance(ms) { this.value += ms; } };
}

function surface(v, journal, clock, extra = {}) {
	return createGlmAutoRedeem({
		getConfig: () => ({ enabled: true, glmEnabled: true, beforeMs: 5 * MINUTE, beforeKey: "5m" }),
		readSnapshot: async () => v.snapshot(),
		peek: () => v.snapshot(),
		resolveToken: async () => ({ ref: "ZAI_API_KEY", value: "Bearer sk-glm" }),
		journal,
		fetchImpl: (url, init) => v.use(url, init),
		now: () => clock.value,
		...extra
	});
}

test("two surfaces sharing one journal spend a card once: the lock serializes them", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-host-design-lock-"));
	try {
		const v = vendor();
		const clock = clockAt(START);
		const journalFile = join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE);
		const host = surface(v, createGlmAutoRedeemJournal(journalFile, null), clock);
		const panel = surface(v, createGlmAutoRedeemJournal(journalFile, null), clock);
		// Both surfaces learned from their own UI that card 7 is due, and
		// both evaluate at the same moment — the race the audit reproduced.
		clock.value = START + 10 * MINUTE;
		const results = await Promise.all([host.heartbeat(), panel.heartbeat()]);
		const outcomes = results.map((result) => result.outcome).sort();
		assert.deepEqual(outcomes, ["busy", "used"], "one surface spends, the other yields this heartbeat");
		assert.deepEqual(v.uses, [7], "the vendor sees exactly one use call");
		// The loser looks again on its next heartbeat; the UI's own polling has
		// already shown it the card gone, so there is nothing left to spend.
		const loser = results[0].outcome === "busy" ? host : panel;
		assert.equal(await loser.heartbeat(), null, "the card is gone, so nothing is left to spend");
		assert.deepEqual(v.uses, [7]);
		assert.equal(existsSync(join(dir, GLM_AUTO_REDEEM_LOCK_FILE)), false, "no lock file is left behind");
		// Both read one journal: the day's count is the same on either side.
		host.view({ resetCards: v.inventory });
		assert.equal(host.view({ resetCards: v.inventory }).used.count, 1);
		assert.equal(panel.view({ resetCards: v.inventory }).used.count, 1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a lock left by a dead or aged-out holder is taken over; a live one is respected", () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-host-design-lock-stale-"));
	const file = join(dir, GLM_AUTO_REDEEM_LOCK_FILE);
	const warnings = [];
	try {
		const lock = createGlmAutoRedeemLock(file, (message) => warnings.push(message));
		// A holder whose process is gone (a pid no OS hands out).
		writeFileSync(file, `${JSON.stringify({ pid: 2147483647, at: Date.now(), token: "dead" })}\n`);
		const releaseDead = lock.acquire();
		assert.equal(typeof releaseDead, "function", "a dead holder's lock is taken over");
		assert.equal(JSON.parse(readFileSync(file, "utf8")).pid, process.pid);
		assert.equal(statSync(file).mode & 0o077, 0, "the lock is private to the user");

		// A live holder (ourselves) inside the stale window is respected…
		assert.equal(lock.acquire(), null, "a second acquisition while the first stands is refused");
		// …and releasing the first lock removes the file it still owns.
		releaseDead();
		assert.equal(existsSync(file), false);

		// A live holder that has held the lock longer than the stale window is
		// taken over: no process stays inside one evaluation for that long.
		writeFileSync(file, `${JSON.stringify({ pid: process.pid, at: Date.now() - GLM_AUTO_REDEEM_LOCK_STALE_MS - 1000, token: "stale" })}\n`);
		const releaseAged = lock.acquire();
		assert.equal(typeof releaseAged, "function");
		assert.ok(warnings.some((message) => /stale lock/.test(message)), warnings.join("\n"));

		// A holder that was taken over cannot unlock the successor's lock.
		writeFileSync(file, `${JSON.stringify({ pid: process.pid, at: Date.now(), token: "successor" })}\n`);
		releaseAged();
		assert.equal(JSON.parse(readFileSync(file, "utf8")).token, "successor");
		// An unparsable lock counts as old: its age is unknown, so it is not waited on.
		writeFileSync(file, "garbage");
		assert.equal(typeof createGlmAutoRedeemLock(file, null).acquire(), "function");
		// Without a path the lock is disabled: nothing is ever blocked.
		const noop = createGlmAutoRedeemLock(null, null);
		assert.equal(typeof noop.acquire(), "function");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("both surfaces read the same journal, so their counts agree", () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-host-design-journal-merge-"));
	const file = join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE);
	try {
		const a = createGlmAutoRedeemJournal(file, null);
		const b = createGlmAutoRedeemJournal(file, null);
		a.recordUse({ at: START, kind: "week", recordId: 1, expireTime: "2027-01-03 23:59:59" });
		// b never wrote; its next view still sees a's use (one stat).
		b.refresh();
		assert.deepEqual(b.uses().map((use) => use.recordId), [1]);
		b.recordUse({ at: START + MINUTE, kind: "five-hour", recordId: 2, expireTime: "2027-01-03 23:59:59" });
		a.refresh();
		assert.deepEqual(a.uses().map((use) => use.recordId).sort(), [1, 2]);
		const reloaded = createGlmAutoRedeemJournal(file, null);
		assert.deepEqual(reloaded.uses().map((use) => use.recordId).sort(), [1, 2]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("intervals run on the monotonic clock: a wall-clock rollback postpones nothing", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-host-design-clock-"));
	try {
		const wall = { value: START + 10 * MINUTE };
		let mono = 1000;
		const journal = createGlmAutoRedeemJournal(join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE), null);
		let reads = 0;
		const schedule = createGlmAutoRedeem({
			getConfig: () => ({ enabled: true, glmEnabled: true, beforeMs: 5 * MINUTE, beforeKey: "5m" }),
			readSnapshot: async () => { reads += 1; throw new Error("down"); },
			peek: () => null,
			resolveToken: async () => ({ ref: "ZAI_API_KEY", value: "x" }),
			journal,
			now: () => wall.value,
			mono: () => mono
		});
		mono = 100_000;
		assert.equal((await schedule.heartbeat()).outcome, "unreadable", "backing off for a minute");
		const afterBackoff = reads;
		// The wall clock is set back half an hour; one monotonic minute passes.
		wall.value -= 30 * MINUTE;
		mono += 60_000;
		assert.equal((await schedule.heartbeat()).outcome, "unreadable");
		assert.equal(reads, afterBackoff + 1, "the retry comes when the monotonic minute has passed, not when the wall clock catches up");
		// The hourly refresh likewise: a monotonic hour later it reads again.
		const before = reads;
		mono += GLM_AUTO_REDEEM_REFRESH_MS;
		await schedule.heartbeat();
		assert.equal(reads, before + 1);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a card that expires inside the old blind window is not lost, and a fresh UI read still spares the request", async () => {
	// No UI is polling: the first heartbeat after start (30 s) reads the
	// inventory, so a card expiring three minutes after a restart is spent.
	const v = vendor(START + 3 * MINUTE);
	const clock = clockAt(START);
	const schedule = surface(v, createGlmAutoRedeemJournal(null, null), clock, { peek: undefined });
	assert.equal(GLM_AUTO_REDEEM_INITIAL_DELAY_MS, 30_000);
	clock.value = START + 3 * MINUTE;
	assert.equal((await schedule.heartbeat()).outcome, "used");
	assert.deepEqual(v.uses, [7]);

	// With the UI polling, its fresh read is the inventory refresh: the
	// schedule adopts it and makes no request of its own until an hour passes.
	const fresh = vendor(START + 3 * 24 * 60 * 60_000);
	let reads = 0;
	let peeked = null;
	const clock2 = clockAt(START);
	const polled = createGlmAutoRedeem({
		getConfig: () => ({ enabled: true, glmEnabled: true, beforeMs: 5 * MINUTE, beforeKey: "5m" }),
		readSnapshot: async () => { reads += 1; return fresh.snapshot(); },
		peek: () => peeked,
		resolveToken: async () => ({ ref: "ZAI_API_KEY", value: "x" }),
		journal: createGlmAutoRedeemJournal(null, null),
		now: () => clock2.value
	});
	peeked = fresh.snapshot();
	clock2.value = START + GLM_AUTO_REDEEM_INITIAL_DELAY_MS;
	assert.equal(await polled.heartbeat(), null);
	assert.equal(reads, 0, "the UI's own fresh read counted as the hourly refresh");
	// A stale answer from the UI does not count as a refresh: a schedule that
	// has only seen stale data still reads on its own at the first heartbeat.
	peeked = { ...fresh.snapshot(), servedStale: true };
	const clock3 = clockAt(START);
	const onlyStale = createGlmAutoRedeem({
		getConfig: () => ({ enabled: true, glmEnabled: true, beforeMs: 5 * MINUTE, beforeKey: "5m" }),
		readSnapshot: async () => { reads += 1; return fresh.snapshot(); },
		peek: () => peeked,
		resolveToken: async () => ({ ref: "ZAI_API_KEY", value: "x" }),
		journal: createGlmAutoRedeemJournal(null, null),
		now: () => clock3.value
	});
	clock3.value = START + GLM_AUTO_REDEEM_INITIAL_DELAY_MS;
	assert.equal((await onlyStale.heartbeat()).outcome, "idle");
	assert.equal(reads, 1);
});

test("a card the other surface gave up on is not retried here", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-host-design-givenup-"));
	try {
		const file = join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE);
		createGlmAutoRedeemJournal(file, null).recordError({ at: START, recordId: 7, kind: "week", expireTime: "2027-01-03 20:00:00", message: "reset record not found", attempts: 5 });
		const v = vendor();
		const clock = clockAt(START);
		const here = surface(v, createGlmAutoRedeemJournal(file, null), clock, { peek: undefined });
		clock.value = START + 10 * MINUTE;
		assert.equal((await here.heartbeat()).outcome, "idle", "five attempts are a budget per card, not per process");
		assert.deepEqual(v.uses, []);
		assert.equal(here.view({ resetCards: v.inventory }).next, null);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the shared directory follows the desktop relocation rule, and the host keeps its journal there", async (t) => {
	const home = "/Users/example";
	for (const env of [{}, { DSH_PROVIDER_USAGE_HOME: "/var/usage" }, { DSH_PROVIDER_USAGE_HOME: "~/portable" }, { DSH_PROVIDER_USAGE_HOME: "../outside" }, { DSH_PROVIDER_USAGE_HOME: "relative" }]) {
		assert.equal(glmAutoRedeemSharedDir({ home, env }), desktopHome({ home, env }), JSON.stringify(env));
	}
	assert.equal(glmAutoRedeemSharedJournalPath({ home, env: {} }), join(home, ".dsh-provider-usage", GLM_AUTO_REDEEM_JOURNAL_FILE));

	const shared = mkdtempSync(join(tmpdir(), "dsh-host-design-shared-"));
	const previousHome = process.env.DSH_PROVIDER_USAGE_HOME;
	process.env.DSH_PROVIDER_USAGE_HOME = shared;
	t.after(() => {
		if (previousHome === undefined) delete process.env.DSH_PROVIDER_USAGE_HOME;
		else process.env.DSH_PROVIDER_USAGE_HOME = previousHome;
		rmSync(shared, { recursive: true, force: true });
	});
	const wire = installWire({
		glm: { zai: glmCreditFixture(), bigmodel: null },
		glmReset: { code: 200, success: true, data: { fiveHourResets: [], weekResets: [{ recordId: 16, grantType: "GLOBAL", expireTime: glmMonitorStamp(new Date(Date.now() + 2 * MINUTE)), available: true }] } },
		glmResetUse: { code: 200, success: true, data: null }
	});
	const { ctx, disposeAll } = makeCtx({ credentialMap: CREDS });
	try {
		const config = { glmEnabled: true, glmApiKeyEnv: "ZAI_API_KEY", glmRegion: "zai", glmResetAutoUse: true, glmResetAutoUseBefore: "5m", cacheMs: 0 };
		const readConfig = makeConfigReader(ctx, config);
		const providerCache = new Map();
		// No `sharedDir`: the default is the directory the panel uses.
		const schedule = createHostAutoRedeem({ ctx, readConfig, providerCache, profileDir: "/nonexistent-profile" });
		await readProvider("glm", readConfig, ctx, false, providerCache, readConfig());
		assert.equal((await schedule.heartbeat()).outcome, "used");
		assert.equal(JSON.parse(readFileSync(join(shared, GLM_AUTO_REDEEM_JOURNAL_FILE), "utf8")).uses.length, 1, "the journal is in the shared directory");
		assert.equal(wire.requests.filter((request) => request.url.includes("/customer-package-reset/use")).length, 1);
	} finally {
		disposeAll();
	}
});
