// Persistence of failover health across a process restart: the profile-backed
// store, restore validation, and the failover engine integration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_HEALTH_RECORDS, installFailover } from "../lib/failover.js";
import { FAILOVER_HEALTH_FILE, createFailoverHealthStore } from "../lib/failover-health-store.js";
import { callRoute, loadHost, makeCtx } from "./support/harness.mjs";

const T0 = 2_000_000;
const HOUR = 60 * 60_000;
const P2 = { provider: "p2", model: "m2" };
const BASE = {
	failoverEnabled: true,
	failoverChain: [P2],
	failoverProactive: false,
	failoverCooldownMs: 60_000
};

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const quotaFinish = (message = "quota") => ({ type: "finish", reason: { kind: "error", failure: { code: "QUOTA", message } } });

async function* streamFrom(plan = {}) {
	if (typeof plan.onStart === "function") plan.onStart();
	if (plan.throw !== undefined) throw plan.throw;
	for (const chunk of plan.chunks ?? []) yield chunk;
	if (plan.throwAfter !== undefined) throw plan.throwAfter;
	if (plan.noFinish === true) return;
	yield plan.finish ?? okFinish();
}

function harness(options = {}) {
	const listeners = new Map();
	const state = { clock: options.clock ?? T0 };
	const calls = [];
	const plans = options.plans ?? new Map();
	const config = { value: options.config ?? {} };
	const defaultInfo = { inputModalities: ["text", "image"], context: { contextWindow: 200_000 } };
	const llm = {
		async listProviders() {
			return options.providers ?? [];
		},
		async listModels(provider) {
			return options.models?.[provider] ?? [];
		},
		async resolveModelInfo() {
			return options.info === null ? null : options.info ?? defaultInfo;
		},
		stream(request) {
			calls.push({ provider: request.provider, model: request.model, request });
			const plan = typeof options.planFor === "function" ? options.planFor(request) : plans.get(request.provider + "::" + request.model);
			return streamFrom(plan ?? { chunks: [{ type: "text-delta", text: "fallback:" + request.provider + "/" + request.model }] });
		}
	};
	const ctx = {
		logger: { warn() {} },
		llm,
		on(name, callback) {
			const list = listeners.get(name) ?? [];
			list.push(callback);
			listeners.set(name, list);
			return () => {
				const current = listeners.get(name) ?? [];
				const index = current.indexOf(callback);
				if (index !== -1) current.splice(index, 1);
			};
		},
		effect(fn) {
			return fn();
		},
		get(name) {
			return name === "llm" ? llm : null;
		}
	};
	const failover = installFailover(ctx, {
		readConfig: () => (typeof options.readConfig === "function" ? options.readConfig() : config.value),
		getUsageSnapshot: () => (typeof options.getUsageSnapshot === "function" ? options.getUsageSnapshot() : options.snapshot ?? null),
		refreshUsage: options.refreshUsage ?? null,
		healthStore: options.healthStore ?? null,
		logger: ctx.logger,
		now: () => state.clock
	});
	const open = (request, primaryPlan = {}) => {
		const list = listeners.get("llm/stream") ?? [];
		assert.equal(list.length, 1, "one llm/stream listener");
		const primary = primaryPlan.stream ?? streamFrom(primaryPlan);
		return list[0](request, () => primary);
	};
	const run = async (request, primaryPlan) => {
		const chunks = [];
		for await (const chunk of open(request, primaryPlan)) chunks.push(chunk);
		return chunks;
	};
	return { ctx, failover, listeners, state, calls, config, open, run };
}

function requestOf(provider = "p1", model = "m1") {
	return { provider, model, sessionId: "persistence", messages: [] };
}

function routes(h) {
	return h.calls.map((call) => call.provider + "/" + call.model);
}

function memoryStore(initial = []) {
	const store = {
		records: initial.map((record) => ({ ...record })),
		saves: [],
		load() {
			return store.records.map((record) => ({ ...record }));
		},
		save(records) {
			const copy = records.map((record) => ({ ...record }));
			store.saves.push(copy);
			store.records = copy;
			return true;
		}
	};
	return store;
}

function healthRecord(overrides = {}) {
	return {
		provider: "p1",
		code: "QUOTA",
		source: "error",
		strikes: 1,
		blockedUntil: T0 + 60_000,
		probeUntil: 0,
		lastFailureAt: T0,
		message: "quota",
		...overrides
	};
}

function tempProfile(t) {
	const dir = mkdtempSync(join(tmpdir(), "dsh-failover-health-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return dir;
}

// ── store ──────────────────────────────────────────────────────────────────

test("health store: no profile directory means no store", () => {
	assert.equal(createFailoverHealthStore("", null), null);
	assert.equal(createFailoverHealthStore("   ", null), null);
	assert.equal(createFailoverHealthStore(undefined, null), null);
});

test("health store: round-trips records and leaves no temp file", (t) => {
	const dir = tempProfile(t);
	const nested = join(dir, "profile", "nested");
	const store = createFailoverHealthStore(nested, null);
	const record = healthRecord();
	assert.equal(store.file, join(nested, FAILOVER_HEALTH_FILE));
	assert.equal(store.save([record]), true);
	const raw = JSON.parse(readFileSync(store.file, "utf8"));
	assert.equal(raw.version, 1);
	assert.equal(typeof raw.savedAt, "number");
	assert.deepEqual(raw.health, [record]);
	assert.deepEqual(store.load(), [record]);
	assert.deepEqual(readdirSync(nested), [FAILOVER_HEALTH_FILE], "atomic rename leaves no temp file");
	assert.equal(store.save([]), true);
	assert.deepEqual(store.load(), []);
});

test("health store: missing and corrupt files load as empty and warn once", (t) => {
	const dir = tempProfile(t);
	const warnings = [];
	const logger = { warn: (message) => warnings.push(message) };
	const store = createFailoverHealthStore(dir, logger);
	assert.deepEqual(store.load(), [], "missing file is the first-run state");
	assert.equal(warnings.length, 0, "a missing file does not warn");
	writeFileSync(store.file, "{not json", "utf8");
	assert.deepEqual(store.load(), []);
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /corrupt/);
	writeFileSync(store.file, JSON.stringify({ health: {} }), "utf8");
	assert.deepEqual(store.load(), []);
	assert.equal(warnings.length, 1, "the warning is emitted once per store");
});

test("health store: write failures are swallowed", (t) => {
	const dir = tempProfile(t);
	const blocker = join(dir, "not-a-directory");
	writeFileSync(blocker, "x", "utf8");
	const warnings = [];
	const store = createFailoverHealthStore(blocker, { warn: (message) => warnings.push(message) });
	assert.equal(store.save([healthRecord()]), false);
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /cannot write/);
});

// ── engine integration ─────────────────────────────────────────────────────

test("failover: a recorded failure is persisted", async () => {
	const store = memoryStore();
	const h = harness({ healthStore: store, config: BASE });
	const chunks = await h.run(requestOf(), { finish: quotaFinish("quota exhausted") });
	assert.equal(chunks.at(-1).reason.kind, "completed", "the fallback completed the request");
	assert.deepEqual(routes(h), ["p2/m2"]);
	const saved = store.saves.at(-1);
	assert.equal(saved.length, 1);
	assert.deepEqual(saved[0], {
		provider: "p1",
		code: "QUOTA",
		source: "error",
		strikes: 1,
		blockedUntil: T0 + 60_000,
		probeUntil: 0,
		lastFailureAt: T0,
		message: "quota exhausted"
	});
	const status = h.failover.getStatus();
	assert.equal(status.persistence.enabled, true);
	assert.equal(status.persistence.restored, 0);
	assert.equal(typeof status.persistence.savedAt, "string");
	assert.equal(status.health.length, 1);
	assert.equal(status.health[0].blocked, true);
});

test("failover: restored health skips the blocked route before dispatching", async () => {
	const store = memoryStore([healthRecord()]);
	const h = harness({ clock: T0 + 1_000, healthStore: store, config: BASE });
	await h.run(requestOf());
	assert.deepEqual(routes(h), ["p2/m2"], "the primary was skipped without a failed attempt");
	const status = h.failover.getStatus();
	assert.equal(status.persistence.restored, 1);
	assert.equal(status.persistence.restoredAt, new Date(T0 + 1_000).toISOString());
	assert.equal(status.health[0].provider, "p1");
	assert.equal(status.health[0].blocked, true);
});

test("failover: expired, malformed and far-future records are dropped on restore", async () => {
	const store = memoryStore([
		healthRecord({ provider: "p1", blockedUntil: T0 - 1_000, lastFailureAt: T0 - 25 * HOUR, message: "expired" }),
		healthRecord({ provider: "", message: "no provider" }),
		healthRecord({ provider: "p2", blockedUntil: "soon", message: "bad timestamp" }),
		healthRecord({ provider: "p4", blockedUntil: T0 + 31 * 24 * HOUR, message: "far future" }),
		healthRecord({ provider: "p3", code: "AUTH", strikes: 2, lastFailureAt: T0 - 1_000, message: "auth" })
	]);
	const h = harness({ healthStore: store, config: BASE });
	const status = h.failover.getStatus();
	assert.equal(status.persistence.restored, 1);
	assert.deepEqual(status.health.map((entry) => entry.provider), ["p3"]);
	assert.equal(status.health[0].strikes, 2);
});

test("failover: a strike-window record is kept and the next failure escalates", async () => {
	const store = memoryStore([healthRecord({ strikes: 2, blockedUntil: T0 - 1_000, lastFailureAt: T0 - 1_000 })]);
	const h = harness({ healthStore: store, config: BASE });
	assert.equal(h.failover.getStatus().health.length, 1, "the record is history, not a block");
	await h.run(requestOf(), { finish: quotaFinish("again") });
	const saved = store.saves.at(-1);
	assert.equal(saved[0].strikes, 3);
	assert.equal(saved[0].blockedUntil, T0 + 240_000, "third strike backs off 4x");
	const status = h.failover.getStatus();
	assert.equal(status.health[0].strikes, 3);
	assert.equal(status.health[0].blocked, true);
});

test("failover: a successful probe clears the persisted record", async () => {
	const store = memoryStore([healthRecord()]);
	const h = harness({ clock: T0 + 60_000, healthStore: store, config: BASE });
	const chunks = await h.run(requestOf());
	assert.equal(chunks.at(-1).reason.kind, "completed");
	assert.deepEqual(routes(h), [], "the primary stream was used directly, not a fallback");
	assert.deepEqual(store.records, []);
	assert.deepEqual(store.saves.at(-1), []);
	assert.deepEqual(h.failover.getStatus().health, []);
});

test("failover: reset with no recorded health writes nothing", () => {
	const store = memoryStore();
	const h = harness({ healthStore: store, config: BASE });
	h.failover.resetHealth();
	assert.equal(store.saves.length, 0, "an empty reset must not create a profile file");
});

test("failover: reset clears the persisted health", async () => {
	const store = memoryStore([healthRecord()]);
	const h = harness({ healthStore: store, config: BASE });
	assert.equal(h.failover.getStatus().health.length, 1);
	h.failover.resetHealth();
	assert.deepEqual(h.failover.getStatus().health, []);
	assert.deepEqual(store.records, []);
	assert.deepEqual(store.saves.at(-1), []);
});

test("failover: a throwing store never breaks routing", async () => {
	const store = {
		load() {
			throw new Error("load boom");
		},
		save() {
			throw new Error("save boom");
		}
	};
	const h = harness({ healthStore: store, config: BASE });
	const chunks = await h.run(requestOf(), { finish: quotaFinish("quota") });
	assert.equal(chunks.at(-1).reason.kind, "completed");
	assert.deepEqual(routes(h), ["p2/m2"]);
	const status = h.failover.getStatus();
	assert.equal(status.persistence.enabled, true);
	assert.equal(status.persistence.restored, 0);
});

test("failover: status reports disabled persistence without a store", () => {
	const h = harness({ config: BASE });
	assert.deepEqual(h.failover.getStatus().persistence, {
		enabled: false,
		restored: 0,
		restoredAt: null,
		savedAt: null
	});
});

test("failover: restore caps the health map at MAX_HEALTH_RECORDS", () => {
	const records = [];
	for (let index = 0; index < MAX_HEALTH_RECORDS + 6; index += 1) {
		records.push(healthRecord({ provider: "p" + index, lastFailureAt: T0 - (MAX_HEALTH_RECORDS + 6 - index) }));
	}
	const h = harness({ healthStore: memoryStore(records), config: BASE });
	const status = h.failover.getStatus();
	assert.equal(status.persistence.restored, MAX_HEALTH_RECORDS);
	assert.equal(status.health.length, MAX_HEALTH_RECORDS);
	const providers = new Set(status.health.map((entry) => entry.provider));
	assert.equal(providers.has("p" + (MAX_HEALTH_RECORDS + 5)), true, "the newest record is kept");
	assert.equal(providers.has("p" + MAX_HEALTH_RECORDS), true);
	assert.equal(providers.has("p5"), false, "the oldest records are dropped");
});

test("failover: a restored half-open probe blocks the route", async () => {
	const store = memoryStore([healthRecord({ blockedUntil: T0 - 1, probeUntil: T0 + 120_000, lastFailureAt: T0 - 1 })]);
	const h = harness({ healthStore: store, config: BASE });
	const entry = h.failover.getStatus().health[0];
	assert.equal(entry.blocked, false);
	assert.equal(entry.halfOpen, true);
	await h.run(requestOf());
	assert.deepEqual(routes(h), ["p2/m2"]);
});

// ── profile wiring ─────────────────────────────────────────────────────────

async function applyWithProfile(t, dir) {
	// The host prefers DSH_PROFILE_DIR over the context profile when both are
	// present, so the test must point the environment at its own profile.
	const previous = process.env.DSH_PROFILE_DIR;
	process.env.DSH_PROFILE_DIR = dir;
	const host = await loadHost();
	const h = makeCtx({ port: 43123 });
	host.apply(h.ctx, { cacheMs: 0, updateCheck: false, commandCodeAuthFile: "/nonexistent/commandcode-auth.json" });
	t.after(() => {
		h.disposeAll();
		if (previous === undefined) delete process.env.DSH_PROFILE_DIR;
		else process.env.DSH_PROFILE_DIR = previous;
		rmSync(dir, { recursive: true, force: true });
	});
	return h;
}

test("index: the failover route persists health in the profile", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-failover-profile-"));
	const now = Date.now();
	writeFileSync(join(dir, FAILOVER_HEALTH_FILE), JSON.stringify({
		version: 1,
		savedAt: now,
		health: [{
			provider: "opencode-go",
			code: "QUOTA",
			source: "error",
			strikes: 2,
			blockedUntil: now + 60_000,
			probeUntil: 0,
			lastFailureAt: now - 1_000,
			message: "quota"
		}]
	}), "utf8");
	const h = await applyWithProfile(t, dir);
	const before = await callRoute(h.routes, "/provider-usage/failover");
	assert.equal(before.body.status.persistence.restored, 1);
	const reset = await callRoute(h.routes, "/provider-usage/failover", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action: "reset" })
	});
	assert.equal(reset.status, 200);
	assert.equal(reset.body.status.persistence.enabled, true);
	assert.deepEqual(reset.body.status.health, []);
	const raw = JSON.parse(readFileSync(join(dir, FAILOVER_HEALTH_FILE), "utf8"));
	assert.equal(raw.version, 1);
	assert.deepEqual(raw.health, []);
});

test("index: a profile health file is restored before the first request", async (t) => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-failover-profile-"));
	const now = Date.now();
	writeFileSync(join(dir, FAILOVER_HEALTH_FILE), JSON.stringify({
		version: 1,
		savedAt: now,
		health: [{
			provider: "opencode-go",
			code: "QUOTA",
			source: "error",
			strikes: 2,
			blockedUntil: now + 60_000,
			probeUntil: 0,
			lastFailureAt: now - 1_000,
			message: "quota"
		}]
	}), "utf8");
	const h = await applyWithProfile(t, dir);
	const status = await callRoute(h.routes, "/provider-usage/failover");
	assert.equal(status.status, 200);
	assert.equal(status.body.status.persistence.enabled, true);
	assert.equal(status.body.status.persistence.restored, 1);
	assert.equal(status.body.status.health.length, 1);
	assert.equal(status.body.status.health[0].provider, "opencode-go");
	assert.equal(status.body.status.health[0].blocked, true);
});
