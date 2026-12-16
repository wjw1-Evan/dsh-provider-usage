// Health-state tests for the automatic provider failover engine.
//
// test/failover.test.mjs covers routing, subscription detection, balance and
// capability filtering. This file pins the health state machine instead:
// exponential backoff, credential cooldowns, half-open probing, the
// agent/request-error listener, session bookkeeping, disposal and the public
// shape of getStatus().
import { test } from "node:test";
import assert from "node:assert/strict";
import { FAILOVER_DEFAULTS, MAX_AUTH_COOLDOWN_MS, installFailover, routeKey } from "../lib/failover.js";

const T0 = 1_000_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const quotaError = (message = "subscription window exhausted") =>
	Object.assign(new Error(message), { code: "QUOTA" });
const quotaFinish = (message = "quota") => ({
	type: "finish",
	reason: { kind: "error", failure: { code: "QUOTA", message } }
});

async function* streamFrom(plan = {}) {
	if (plan.throw !== undefined) throw plan.throw;
	for (const chunk of plan.chunks ?? []) yield chunk;
	if (plan.noFinish === true) return;
	yield plan.finish ?? okFinish();
}

async function drain(stream) {
	const chunks = [];
	for await (const chunk of stream) chunks.push(chunk);
	return chunks;
}

function windowOf(percent, resetsAt = T0 + MINUTE) {
	return {
		key: "5h",
		status: percent >= 100 ? "exceeded" : "ok",
		percent,
		resetsAt: new Date(resetsAt).toISOString()
	};
}

function snapshotOf(providers, at = T0) {
	return { at, data: { ok: true, providers } };
}

// A primary stream that yields one visible chunk, then stays in flight until
// the test releases the gate. The visible chunk proves the request was
// dispatched (and therefore that a probe was claimed) before we observe it.
function gatedProbe() {
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const stream = (async function* () {
		yield { type: "text-delta", text: "probe" };
		await gate;
		yield okFinish();
	})();
	return { stream, release: () => release() };
}

// A primary stream that stays silent, then fails. No visible output means the
// engine is allowed to record the failure and replay on a fallback.
function gatedProbeFailure(message = "probe failed") {
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const stream = (async function* () {
		await gate;
		throw quotaError(message);
	})();
	return { stream, release: () => release() };
}

const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }],
	failoverProactive: false,
	failoverCooldownMs: MINUTE
};

const ENGINE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [{ provider: "p2", model: "m2" }],
	failoverProactive: false,
	failoverCooldownMs: MINUTE,
	failoverAuthCooldownMs: MINUTE,
	failoverMaxAttempts: 1,
	failoverProbeTtlMs: 2 * MINUTE
};

function harness(options = {}) {
	const listeners = new Map();
	const state = { clock: options.clock ?? T0 };
	const calls = [];
	const plans = options.plans ?? new Map();
	const config = { ...(options.config ?? {}) };
	const defaultInfo = { inputModalities: ["text", "image"], context: { contextWindow: 200_000 } };
	const llm = {
		async listProviders() {
			return options.providers ?? [];
		},
		async listModels(provider) {
			return options.models?.[provider] ?? [];
		},
		async resolveModelInfo(provider, model) {
			if (typeof options.resolveModelInfo === "function") return options.resolveModelInfo(provider, model);
			return options.info === null ? null : options.info ?? defaultInfo;
		},
		stream(request) {
			calls.push({ provider: request.provider, model: request.model });
			return streamFrom(plans.get(routeKey(request)) ?? {
				chunks: [{ type: "text-delta", text: "fallback:" + request.provider + "/" + request.model }]
			});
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
		readConfig: () => config,
		getUsageSnapshot: () => options.snapshot ?? null,
		refreshUsage: options.refreshUsage ?? null,
		logger: ctx.logger,
		now: () => state.clock
	});
	const listenersFor = (name) => listeners.get(name) ?? [];
	const open = (request, primaryPlan = {}) => {
		const list = listenersFor("llm/stream");
		assert.equal(list.length, 1, "one llm/stream listener");
		const primary = primaryPlan.stream ?? streamFrom(primaryPlan);
		return list[0](request, () => primary);
	};
	const run = (request, primaryPlan) => drain(open(request, primaryPlan));
	const requestError = (payload, downstream = { kind: "handled" }) => {
		const list = listenersFor("agent/request-error");
		assert.equal(list.length, 1, "one agent/request-error listener");
		return list[0](payload, () => downstream);
	};
	const disposeAgent = (payload) => {
		const list = listenersFor("agent/disposed");
		assert.equal(list.length, 1, "one agent/disposed listener");
		return list[0](payload);
	};
	const healthFor = (provider) => failover.getStatus().health.find((entry) => entry.provider === provider) ?? null;
	const flush = () => new Promise((resolve) => setImmediate(resolve));
	return { ctx, config, failover, listeners, listenersFor, state, calls, open, run, requestError, disposeAgent, healthFor, flush, llm };
}

const primaryFailure = (h, sessionId = "health") => h.run(
	{ provider: "p1", model: "m1", sessionId, messages: [] },
	{ throw: quotaError() }
);

test("consecutive failures back off exponentially up to the six hour cap", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: HOUR } });
	await primaryFailure(h, "backoff");
	let entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1);
	assert.equal(Date.parse(entry.blockedUntil), T0 + HOUR);

	// 2x, 4x, then the exponent caps at 3 (8x) and MAX_COOLDOWN_MS caps the
	// wall-clock delay at six hours.
	const expectedHours = [2, 4, 8, 16];
	for (let index = 0; index < expectedHours.length; index += 1) {
		h.state.clock = Date.parse(h.healthFor("p1").blockedUntil);
		await primaryFailure(h, "backoff");
		entry = h.healthFor("p1");
		assert.equal(entry.strikes, index + 2, "the strike counter increments inside the reset window");
		const delay = Math.min(6 * HOUR, expectedHours[index] * HOUR);
		assert.equal(
			Date.parse(entry.blockedUntil),
			h.state.clock + delay,
			"backoff after strike " + (index + 2)
		);
	}
	assert.equal(h.healthFor("p1").strikes, 5);
	assert.equal(Date.parse(h.healthFor("p1").blockedUntil) - Date.parse(h.healthFor("p1").lastFailureAt), 6 * HOUR);
});

test("the strike window expiry restarts the backoff counter at one", async () => {
	const h = harness({
		config: { ...ENGINE, failoverCooldownMs: 1_000, failoverStrikeResetMs: 5_000 }
	});
	await primaryFailure(h, "strike-reset");
	assert.equal(h.healthFor("p1").strikes, 1);

	h.state.clock = T0 + 1_000;
	await primaryFailure(h, "strike-reset");
	assert.equal(h.healthFor("p1").strikes, 2);
	assert.equal(Date.parse(h.healthFor("p1").blockedUntil), T0 + 1_000 + 2_000);

	// The last failure was at T0+1000; once strikeResetMs has fully elapsed the
	// next failure starts over instead of extending the exponent.
	h.state.clock = T0 + 1_000 + 5_000 + 1;
	await primaryFailure(h, "strike-reset");
	const entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1);
	assert.equal(Date.parse(entry.blockedUntil), h.state.clock + 1_000);
	assert.equal(Date.parse(entry.lastFailureAt), h.state.clock);
});

test("INVALID_CREDENTIAL blocks for the longest of auth cooldown, cooldown and retry-after", async () => {
	const authError = (extra = {}) => Object.assign(new Error("invalid api key"), { code: "INVALID_CREDENTIAL", ...extra });
	const request = { provider: "p1", model: "m1", sessionId: "auth", messages: [] };

	const strict = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverAuthCooldownMs: HOUR } });
	await strict.run(request, { throw: authError() });
	const strictEntry = strict.healthFor("p1");
	assert.equal(strictEntry.code, "INVALID_CREDENTIAL");
	assert.equal(strictEntry.source, "error");
	assert.equal(Date.parse(strictEntry.blockedUntil), T0 + HOUR);
	assert.deepEqual(strict.calls, [{ provider: "p2", model: "m2" }], "the bad credential is replayed on another subscription");

	const retry = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverAuthCooldownMs: MINUTE } });
	await retry.run(request, { throw: authError({ providerRetryAfterMs: 2 * HOUR }) });
	assert.equal(Date.parse(retry.healthFor("p1").blockedUntil), T0 + 2 * HOUR);

	const normal = harness({ config: { ...ENGINE, failoverCooldownMs: HOUR, failoverAuthCooldownMs: 1_000 } });
	await normal.run(request, { throw: authError() });
	assert.equal(Date.parse(normal.healthFor("p1").blockedUntil), T0 + HOUR);
});

test("provider retry-after and future window resets extend the block", async () => {
	const retry = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000 } });
	await retry.run(
		{ provider: "p1", model: "m1", sessionId: "retry-after", messages: [] },
		{ throw: Object.assign(new Error("429"), { code: "QUOTA", providerRetryAfterMs: 2 * MINUTE }) }
	);
	assert.equal(Date.parse(retry.healthFor("p1").blockedUntil), T0 + 2 * MINUTE);

	const snapshot = harness({
		config: { ...ENGINE, failoverCooldownMs: 1_000 },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100, T0 + 15 * MINUTE)] }])
	});
	await snapshot.run(
		{ provider: "p1", model: "m1", sessionId: "snapshot-reset", messages: [] },
		{ throw: quotaError() }
	);
	assert.equal(Date.parse(snapshot.healthFor("p1").blockedUntil), T0 + 15 * MINUTE);
});

test("a half-open probe is claimed once, blocks peers, and a failed probe re-blocks the provider", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverProbeTtlMs: 500 } });
	const request = { provider: "p1", model: "m1", sessionId: "probe", messages: [] };
	await primaryFailure(h, "probe");
	assert.equal(Date.parse(h.healthFor("p1").blockedUntil), T0 + 1_000);

	h.state.clock = T0 + 1_000;
	const failure = gatedProbeFailure("probe failed");
	const probe = h.open(request, { stream: failure.stream });
	const pendingProbe = probe.next();
	await h.flush();

	let entry = h.healthFor("p1");
	assert.equal(entry.blocked, false);
	assert.equal(entry.halfOpen, true);
	assert.equal(Date.parse(entry.probeUntil), T0 + 1_000 + 500);

	const peer = await h.run(request);
	assert.deepEqual(h.calls.at(-1), { provider: "p2", model: "m2" }, "a second request stays on the fallback during the probe");
	assert.match(JSON.stringify(peer), /fallback:p2\/m2/);

	failure.release();
	const firstChunk = await pendingProbe;
	const rest = await drain(probe);
	assert.match(
		JSON.stringify([firstChunk.value, ...rest]),
		/fallback:p2\/m2/,
		"the request continues on the fallback after a failed probe"
	);

	entry = h.healthFor("p1");
	assert.equal(entry.strikes, 2, "a failed probe counts as another strike");
	assert.equal(entry.blocked, true, "the provider re-enters the blocking cooldown");
	assert.equal(entry.halfOpen, false);
	assert.equal(entry.probeUntil, null);
	assert.equal(Date.parse(entry.blockedUntil), T0 + 1_000 + 2_000, "the cooldown is doubled for the second strike");
	assert.match(entry.message, /probe failed/);
});

test("a successful half-open probe clears the health record", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000 } });
	await primaryFailure(h, "recover");
	assert.equal(h.healthFor("p1").blocked, true);
	const dispatchedBefore = h.calls.length;

	h.state.clock = T0 + 2_000;
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "recover", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary-back" }] }
	);
	assert.match(JSON.stringify(chunks), /primary-back/);
	assert.equal(h.calls.length, dispatchedBefore, "the probe used the caller's stream");
	assert.equal(h.healthFor("p1"), null, "a successful probe forgets the failure record");
});

test("an expired probe TTL lets the provider be claimed again", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverProbeTtlMs: 500 } });
	const request = { provider: "p1", model: "m1", sessionId: "probe-ttl", messages: [] };
	await primaryFailure(h, "probe-ttl");
	h.state.clock = T0 + 1_000;
	// The initial failure already dispatched one replay on p2; probes must not
	// add to it.
	const dispatchedBefore = h.calls.length;

	const first = gatedProbe();
	const probeA = h.open(request, { stream: first.stream });
	const pendingA = probeA.next();
	await h.flush();
	assert.equal(Date.parse(h.healthFor("p1").probeUntil), T0 + 1_500);

	// The first probe never completes. Once probeTtlMs has elapsed a later
	// request is allowed to claim the provider again, extending the probe.
	h.state.clock = T0 + 1_500;
	const second = gatedProbe();
	const probeB = h.open(request, { stream: second.stream });
	const pendingB = probeB.next();
	await h.flush();
	assert.equal(Date.parse(h.healthFor("p1").probeUntil), T0 + 2_000);
	assert.equal(h.healthFor("p1").halfOpen, true);

	second.release();
	first.release();
	const firstChunkB = await pendingB;
	assert.match(JSON.stringify([firstChunkB.value, ...(await drain(probeB))]), /probe/);
	const firstChunkA = await pendingA;
	assert.match(JSON.stringify([firstChunkA.value, ...(await drain(probeA))]), /probe/);
	assert.equal(h.calls.length, dispatchedBefore, "both probes were served by the caller's stream");
	assert.equal(h.healthFor("p1"), null, "the successful probes cleared the record");
});

test("agent/request-error ignores retries, aborts, unrelated codes and incomplete payloads", async () => {
	const h = harness({ config: { ...ENGINE } });
	const retry = { kind: "retry" };
	const retryResult = await h.requestError({ provider: "r1", failure: { code: "QUOTA", message: "retry" } }, retry);
	assert.equal(retryResult, retry, "the downstream result is passed through untouched");
	await h.requestError({ provider: "n1", failure: { code: "UNSUPPORTED_CONTENT", message: "unrelated" } });
	await h.requestError({ provider: "a1", failure: { code: "QUOTA", message: "aborted" }, signal: { aborted: true } });
	await h.requestError({ provider: "a2", failure: { code: "ABORTED", message: "aborted" } });
	await h.requestError({ provider: "f1" });
	await h.requestError({ provider: "f2", failure: null });
	await h.requestError({ failure: { code: "QUOTA", message: "no provider" } });
	assert.deepEqual(h.failover.getStatus().health, [], "none of those payloads recorded a failure");

	const disabled = harness({ config: { failoverEnabled: false } });
	const handled = { kind: "handled" };
	const disabledResult = await disabled.requestError(
		{ provider: "p1", failure: { code: "QUOTA", message: "disabled" } },
		handled
	);
	assert.equal(disabledResult, handled);
	assert.deepEqual(disabled.failover.getStatus().health, [], "a disabled engine records nothing");
});

test("a recorded request error makes the next request skip that provider", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 5_000 } });
	const handled = { kind: "handled" };
	const result = await h.requestError(
		{ provider: "p1", failure: { code: "INVALID_CREDENTIAL", message: "invalid api key" } },
		handled
	);
	assert.equal(result, handled);

	let entry = h.healthFor("p1");
	assert.equal(entry.code, "INVALID_CREDENTIAL");
	assert.equal(entry.source, "error");
	assert.equal(entry.strikes, 1);
	assert.equal(entry.blocked, true);
	assert.match(entry.message, /invalid api key/);

	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "after-error", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary-should-not-run" }] }
	);
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }], "the next request starts on the fallback");
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
});

test("request errors that repeat a transport failure are not double counted (identity, not a time window)", async () => {
	const plans = new Map();
	plans.set("p2::m2", { throw: quotaError("fallback exhausted") });
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000 }, plans });
	const controller = new AbortController();
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "dedupe", messages: [], signal: controller.signal },
		{ throw: quotaError() }
	);
	let entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1);
	assert.match(entry.message, /subscription window exhausted/);
	const failure = chunks.at(-1).reason.failure;
	assert.equal(failure.code, "QUOTA");
	assert.equal(failure.message, "fallback exhausted");

	// The agent/request-error event names the primary route but carries the
	// very failure object of the finish chunk and the request's abort signal:
	// the same attempt, already recorded under the fallback that failed.
	await h.requestError({ provider: "p1", failure, signal: controller.signal });
	entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1, "the transport failure is not counted twice");
	assert.equal(h.healthFor("p2").strikes, 1);
	assert.match(entry.message, /subscription window exhausted/);

	// A copy of the failure on the same request (same signal) is still the
	// same attempt, however late it arrives.
	h.state.clock += 2_000;
	await h.requestError({ provider: "p1", failure: { code: "QUOTA", message: "copied duplicate" }, signal: controller.signal });
	entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1, "a copied failure on the same request signal is a duplicate");
	assert.match(entry.message, /subscription window exhausted/);

	// A failure the wrapper never observed is a genuinely new report however
	// close in time: no time window can hide it, and none can invent one.
	h.state.clock = T0 + 2_000;
	await h.requestError({ provider: "p1", failure: { code: "QUOTA", message: "late duplicate" } });
	entry = h.healthFor("p1");
	assert.equal(entry.strikes, 2, "an unknown failure object is counted");
	assert.match(entry.message, /late duplicate/);
	assert.equal(Date.parse(entry.blockedUntil), T0 + 4_000);
});

test("resetHealth clears health and decisions but keeps active sessions", async () => {
	let refreshCalls = 0;
	const h = harness({
		config: { ...ENGINE, failoverProactive: true },
		refreshUsage: () => {
			refreshCalls += 1;
			throw new Error("usage refresh exploded");
		}
	});
	await primaryFailure(h, "reset");
	let status = h.failover.getStatus();
	assert.equal(refreshCalls, 1);
	assert.equal(status.health.length, 1);
	assert.notEqual(status.lastDecision, null);
	assert.notEqual(status.lastError, null);
	assert.equal(status.lastError.message, "usage refresh exploded");
	assert.equal(status.active.length, 1);

	h.failover.resetHealth();
	status = h.failover.getStatus();
	assert.deepEqual(status.health, []);
	assert.equal(status.lastDecision, null);
	assert.equal(status.lastError, null);
	assert.equal(status.active.length, 1, "active session state survives resetHealth");
	assert.deepEqual(status.active[0].primary, { provider: "p1", model: "m1" });
	assert.deepEqual(status.active[0].active, { provider: "p2", model: "m2" });
});

test("refresh() forwards to the usage refresh hook and resolves null without one", async () => {
	let calls = 0;
	const h = harness({
		config: { ...ENGINE },
		refreshUsage: async () => {
			calls += 1;
			return { refreshed: true };
		}
	});
	assert.deepEqual(await h.failover.refresh(), { refreshed: true });
	assert.equal(calls, 1);
	const plain = harness({ config: { ...ENGINE } });
	assert.equal(await plain.failover.refresh(), null);
});

test("dispose detaches listeners, clears state, and tolerates a second call", async () => {
	const h = harness({ config: { ...ENGINE } });
	await primaryFailure(h, "dispose");
	assert.equal(h.failover.getStatus().health.length, 1);
	assert.equal(h.failover.getStatus().active.length, 1);
	const capturedStream = h.listenersFor("llm/stream")[0];

	h.failover.dispose();
	assert.deepEqual(h.listenersFor("llm/stream"), [], "the stream listener was detached");
	assert.deepEqual(h.listenersFor("agent/request-error"), [], "the request-error listener was detached");
	assert.deepEqual(h.listenersFor("agent/disposed"), [], "the disposed listener was detached");

	const passed = capturedStream({ provider: "p1", model: "m1", sessionId: "after-dispose", messages: [] }, () => "NEXT");
	assert.equal(passed, "NEXT", "a captured listener now passes requests straight through");

	const status = h.failover.getStatus();
	assert.deepEqual(status.health, [], "dispose clears the health map");
	assert.deepEqual(status.active, [], "dispose clears session states");
	assert.doesNotThrow(() => h.failover.dispose(), "a repeated dispose is a no-op");
});

test("agent/disposed removes only the matching session state", async () => {
	const h = harness({ config: { ...ENGINE } });
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "keep", messages: [] },
		{ chunks: [{ type: "text-delta", text: "ok" }] }
	);
	await primaryFailure(h, "gone");

	let status = h.failover.getStatus();
	assert.deepEqual(status.active.map((entry) => entry.sessionId).sort(), ["gone", "keep"]);
	const byId = new Map(status.active.map((entry) => [entry.sessionId, entry]));
	assert.deepEqual(byId.get("keep").primary, { provider: "p1", model: "m1" });
	assert.equal(byId.get("keep").active, null);
	assert.equal(byId.get("keep").attempts, 0);
	assert.deepEqual(byId.get("gone").active, { provider: "p2", model: "m2" });
	assert.equal(byId.get("gone").attempts, 1);

	h.disposeAgent({ agent: { session: { id: "gone" } } });
	status = h.failover.getStatus();
	assert.deepEqual(status.active.map((entry) => entry.sessionId), ["keep"]);
	// Malformed payloads are ignored instead of throwing.
	h.disposeAgent({});
	h.disposeAgent(undefined);
	assert.deepEqual(h.failover.getStatus().active.map((entry) => entry.sessionId), ["keep"]);
});

test("session state is capped at 500 entries and evicts the least recently used", async () => {
	const h = harness({ config: { ...ENGINE } });
	for (let index = 0; index <= 500; index += 1) {
		await h.run(
			{ provider: "p1", model: "m1", sessionId: "s" + String(index), messages: [] },
			{ chunks: [{ type: "text-delta", text: "ok" }] }
		);
	}
	let active = h.failover.getStatus().active;
	assert.equal(active.length, 500);
	let ids = new Set(active.map((entry) => entry.sessionId));
	assert.equal(ids.has("s0"), false, "the oldest untouched session state was evicted");
	assert.equal(ids.has("s1"), true);
	assert.equal(ids.has("s500"), true);

	// Re-using a session refreshes its position: the next eviction takes the
	// least recently used entry (s2), not the oldest-created one (s1).
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "s1", messages: [] },
		{ chunks: [{ type: "text-delta", text: "touch" }] }
	);
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "s501", messages: [] },
		{ chunks: [{ type: "text-delta", text: "new" }] }
	);
	active = h.failover.getStatus().active;
	ids = new Set(active.map((entry) => entry.sessionId));
	assert.equal(active.length, 500);
	assert.equal(ids.has("s1"), true, "a recently used session keeps its state");
	assert.equal(ids.has("s2"), false, "the least recently used session was evicted");
	assert.equal(ids.has("s501"), true);
});
