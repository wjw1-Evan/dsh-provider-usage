// Persistence of failover health across a process restart: the profile-backed
// store, restore validation, and the failover engine integration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAILOVER_DEFAULTS, MAX_HEALTH_RECORDS, MAX_PERSISTED_BLOCK_MS, installFailover, redactSecrets } from "../lib/failover.js";
import { FAILOVER_HEALTH_FILE, createFailoverHealthStore } from "../lib/failover-health-store.js";
import { callRoute, loadHost, makeCtx } from "./support/harness.mjs";

const T0 = 2_000_000;
const HOUR = 60 * 60_000;
const P2 = { provider: "p2", model: "m2" };
const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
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

test("health store: the temp file is renamed on success and removed on failure", (t) => {
	const dir = tempProfile(t);
	const warnings = [];
	const store = createFailoverHealthStore(dir, { warn: (message) => warnings.push(message) });
	assert.equal(store.save([healthRecord()]), true);
	assert.match(readFileSync(store.file, "utf8"), /"version":1/, "the durable payload is in place");
	assert.deepEqual(readdirSync(dir), [FAILOVER_HEALTH_FILE], "the temp file was renamed, not left behind");
	// A directory at the target path makes the final rename fail after the
	// temp file was written and flushed: nothing may be left behind.
	rmSync(store.file);
	mkdirSync(store.file);
	assert.equal(store.save([healthRecord()]), false);
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /cannot write/);
	assert.deepEqual(readdirSync(dir), [FAILOVER_HEALTH_FILE], "only the blocking directory remains");
	// Once the obstacle is gone the same store saves again.
	rmSync(store.file, { recursive: true });
	assert.equal(store.save([healthRecord()]), true);
	assert.deepEqual(readdirSync(dir), [FAILOVER_HEALTH_FILE]);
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

test("failover: duplicate persisted records keep the newest", () => {
	const store = memoryStore([
		healthRecord({ code: "QUOTA", blockedUntil: T0 + 60_000, lastFailureAt: T0 }),
		healthRecord({ code: "AUTH", blockedUntil: T0 + 30 * 60_000, lastFailureAt: T0 - 1_000 })
	]);
	const h = harness({ healthStore: store, config: BASE });
	const entries = h.failover.getStatus().health;
	assert.equal(entries.length, 1);
	assert.equal(entries[0].code, "QUOTA", "the older duplicate does not overwrite the newer record");
});

test("failover: a restored probe lease is clamped to the probe TTL", () => {
	const store = memoryStore([
		healthRecord({ blockedUntil: T0 - 1, probeUntil: T0 + 7 * 24 * HOUR, lastFailureAt: T0 - 1 })
	]);
	const h = harness({ healthStore: store, config: BASE });
	const entry = h.failover.getStatus().health[0];
	assert.equal(Date.parse(entry.probeUntil), T0 + FAILOVER_DEFAULTS.probeTtlMs);
});

test("failover: restored codes are normalized to upper case", () => {
	const h = harness({ healthStore: memoryStore([healthRecord({ code: "quota" })]), config: BASE });
	assert.equal(h.failover.getStatus().health[0].code, "QUOTA");
});

const quotaError = (message = "quota") => Object.assign(new Error(message), { code: "QUOTA" });

test("failover: a persisted block never outlives seven days", async () => {
	assert.equal(MAX_PERSISTED_BLOCK_MS, 7 * 24 * HOUR);
	const store = memoryStore();
	const h = harness({ healthStore: store, config: { ...BASE, failoverCooldownMs: HOUR } });
	const month = 30 * 24 * HOUR;
	await h.run(requestOf(), { throw: Object.assign(new Error("retry later"), { code: "QUOTA", providerRetryAfterMs: month }) });
	const record = store.records.find((entry) => entry.provider === "p1");
	assert.equal(record.blockedUntil, T0 + MAX_PERSISTED_BLOCK_MS, "a retry-after hint is capped at seven days");
	// A record restored with a timestamp beyond the cap is clamped, not trusted.
	const restored = harness({ healthStore: memoryStore([healthRecord({ blockedUntil: T0 + 10 * 24 * HOUR })]), config: BASE });
	assert.equal(Date.parse(restored.failover.getStatus().health[0].blockedUntil), T0 + MAX_PERSISTED_BLOCK_MS);
});

test("failover: a subscription reset time shortens the estimated backoff", async () => {
	const store = memoryStore();
	let snapshot = null;
	const h = harness({ healthStore: store, config: { ...BASE, failoverCooldownMs: HOUR }, getUsageSnapshot: () => snapshot });
	await h.run(requestOf(), { throw: quotaError() });
	assert.equal(store.records.find((entry) => entry.provider === "p1").blockedUntil, T0 + HOUR);
	// The cooldown has expired, so the next request tries p1 again: a second
	// strike would normally double the backoff, but the subscription says the
	// plan resets fifteen minutes from now.
	h.state.clock = T0 + HOUR;
	snapshot = {
		at: T0 + HOUR,
		data: {
			ok: true,
			providers: [{
				id: "p1",
				status: "exceeded",
				windows: [{ key: "5h", status: "exceeded", percent: 100, resetsAt: new Date(T0 + HOUR + 15 * 60_000).toISOString() }]
			}]
		}
	};
	await h.run(requestOf(), { throw: quotaError("quota again") });
	const record = store.records.find((entry) => entry.provider === "p1");
	assert.equal(record.strikes, 2);
	assert.equal(record.blockedUntil, T0 + HOUR + 15 * 60_000, "the reset time wins over the estimated backoff");
	// A reset that lies further out than the backoff extends the block, but
	// only up to the seven-day cap.
	h.state.clock = T0 + HOUR + 15 * 60_000;
	snapshot = {
		at: h.state.clock,
		data: { ok: true, providers: [{ id: "p1", status: "exceeded", windows: [{ key: "5h", status: "exceeded", percent: 100, resetsAt: new Date(T0 + 10 * 24 * HOUR).toISOString() }] }] }
	};
	await h.run(requestOf(), { throw: quotaError("quota thrice") });
	assert.equal(
		store.records.find((entry) => entry.provider === "p1").blockedUntil,
		h.state.clock + MAX_PERSISTED_BLOCK_MS,
		"a distant reset is honoured only up to the cap"
	);
});

test("failover: stored errors are redacted and bounded", async () => {
	const secret = "Authorization: Bearer sk-live-abcdef0123456789 request https://api.example.com/v1/models?api_key=TOPSECRET123&key=abcDEF456 failed";
	assert.equal(
		redactSecrets(secret),
		"Authorization: Bearer [redacted] request https://api.example.com/v1/models?api_key=[redacted]&key=[redacted] failed"
	);
	assert.equal(
		redactSecrets("token st_abcdefgh123 and oc_sk_zyxwvuts987"),
		"token [redacted-key] and [redacted-key]"
	);
	const longCode = "X".repeat(120);
	const store = memoryStore();
	const h = harness({
		healthStore: store,
		config: { ...BASE, failoverOnCodes: [longCode] },
		refreshUsage: () => Promise.reject(new Error("refresh failed: Bearer abcdef123456"))
	});
	await h.run(requestOf(), { throw: Object.assign(new Error(secret), { code: longCode }) });
	const record = store.records.find((entry) => entry.provider === "p1");
	assert.equal(record.code.length, 80, "codes are truncated to 80 characters");
	assert.doesNotMatch(record.message, /abcdef0123456789|TOPSECRET123|abcDEF456/);
	assert.match(record.message, /Bearer \[redacted\]/);
	assert.match(record.message, /api_key=\[redacted\]/);
	assert.match(record.message, /&key=\[redacted\]/);
	// Errors from the usage refresh are redacted before they reach the status snapshot.
	await assert.rejects(h.failover.refresh(), /refresh failed/);
	assert.doesNotMatch(h.failover.getStatus().lastError.message, /abcdef123456/);
	assert.match(h.failover.getStatus().lastError.message, /Bearer \[redacted\]/);
});

test("failover: dispose stops persisting health", async () => {
	const store = memoryStore();
	const h = harness({ healthStore: store, config: BASE });
	await h.run(requestOf(), { throw: quotaError() });
	assert.ok(store.saves.length >= 1);
	const saves = store.saves.length;
	const stream = h.listeners.get("llm/stream")[0];
	h.failover.dispose();
	assert.equal(h.listeners.get("llm/stream").length, 0, "the listener is unregistered");
	assert.equal(h.failover.getStatus().persistence.enabled, false);
	// A caller still holding the listener is handed to the primary untouched:
	// the failure is neither recorded nor persisted.
	const chunks = [];
	await assert.rejects(async () => {
		for await (const chunk of stream(requestOf("p1", "late"), () => streamFrom({ throw: quotaError("late") }))) {
			chunks.push(chunk);
		}
	}, /late/);
	assert.deepEqual(chunks, []);
	assert.deepEqual(h.failover.getStatus().health, []);
	assert.equal(store.saves.length, saves, "no write after dispose");
	h.failover.resetHealth();
	assert.equal(store.saves.length, saves);
	h.failover.dispose();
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

test("a model's route limit is persisted and restored across a restart", async () => {
	const store = memoryStore();
	const config = {
		failoverEnabled: true,
		failoverProactive: false,
		failoverChain: [
			{ provider: "p2", model: "m-free:free" },
			{ provider: "p2", model: "m-paid" }
		]
	};
	const first = harness({
		config,
		healthStore: store,
		planFor: (request) => request.model === "m-free:free" ? { finish: quotaFinish("free limit") } : undefined
	});
	await first.run(requestOf(), { throw: Object.assign(new Error("quota"), { code: "QUOTA" }) });
	assert.deepEqual(
		first.failover.getStatus().routeHealth.map((entry) => entry.provider + "/" + entry.model),
		["p2/m-free:free"]
	);

	const restarted = harness({ config, healthStore: store, clock: T0 + 1_000 });
	assert.deepEqual(
		restarted.failover.getStatus().routeHealth.map((entry) => entry.provider + "/" + entry.model),
		["p2/m-free:free"],
		"the route limit survives a restart"
	);
	assert.equal(restarted.failover.getStatus().persistence.restored, 2, "the primary's quota and the route limit");
});
