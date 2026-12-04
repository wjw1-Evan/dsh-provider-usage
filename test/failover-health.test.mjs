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
	failoverChain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }],
	failoverProactive: false,
	failoverCooldownMs: MINUTE
};

const ENGINE = {
	failoverEnabled: true,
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
	await h.requestError({ provider: "n1", failure: { code: "RATE_LIMIT", message: "429" } });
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

test("concurrent failures during the cooldown do not add strikes", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: HOUR } });
	function gatedVisibleFailure(message) {
		let release;
		const gate = new Promise((resolve) => {
			release = resolve;
		});
		const stream = (async function* () {
			yield { type: "text-delta", text: "partial" };
			await gate;
			yield quotaFinish(message);
		})();
		return { stream, release: () => release() };
	}
	const first = gatedVisibleFailure("first");
	const second = gatedVisibleFailure("second");
	const streamA = h.open({ provider: "p1", model: "m1", sessionId: "a", messages: [] }, { stream: first.stream });
	const streamB = h.open({ provider: "p1", model: "m1", sessionId: "b", messages: [] }, { stream: second.stream });
	assert.equal((await streamA.next()).value.type, "text-delta");
	assert.equal((await streamB.next()).value.type, "text-delta");
	first.release();
	await drain(streamA);
	second.release();
	await drain(streamB);

	const entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1, "the second in-flight failure does not double the backoff");
	assert.equal(Date.parse(entry.blockedUntil), T0 + HOUR);
	assert.equal(entry.message, "second", "the newer failure still refreshes the record");

	h.state.clock = T0 + HOUR;
	await primaryFailure(h, "after");
	assert.equal(h.healthFor("p1").strikes, 2, "a failure after the cooldown is a real probe");
});

test("concurrent auth failures keep the original auth cooldown", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverAuthCooldownMs: HOUR } });
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "auth-a", messages: [] },
		{ throw: Object.assign(new Error("bad key"), { code: "AUTH" }) }
	);
	assert.equal(Date.parse(h.healthFor("p1").blockedUntil), T0 + HOUR);

	// A second in-flight request reports the same bad credential before the
	// cooldown expires: the block must stay anchored to the first failure
	// instead of drifting forward.
	h.state.clock = T0 + 3_000;
	await h.requestError({ provider: "p1", failure: { code: "AUTH", message: "bad key again" } });
	const entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1);
	assert.equal(Date.parse(entry.blockedUntil), T0 + HOUR, "the auth cooldown does not drift forward");
});

test("an auth failure during a quota cooldown escalates to the auth cooldown", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: MINUTE, failoverAuthCooldownMs: HOUR } });
	await primaryFailure(h, "auth-escalate");
	assert.equal(Date.parse(h.healthFor("p1").blockedUntil), T0 + MINUTE);

	h.state.clock = T0 + 3_000;
	await h.requestError({ provider: "p1", failure: { code: "AUTH", message: "key rotated" } });
	const entry = h.healthFor("p1");
	assert.equal(entry.code, "AUTH");
	assert.equal(entry.strikes, 1);
	assert.equal(Date.parse(entry.blockedUntil), T0 + 3_000 + HOUR, "a new failure cause still escalates");
});

test("request-error failures during the cooldown keep one strike", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: HOUR } });
	await h.requestError({ provider: "p1", failure: { code: "QUOTA", message: "first" } });
	assert.equal(h.healthFor("p1").strikes, 1);
	h.state.clock += 3000;
	await h.requestError({ provider: "p1", failure: { code: "QUOTA", message: "second" } });
	let entry = h.healthFor("p1");
	assert.equal(entry.strikes, 1);
	assert.equal(Date.parse(entry.blockedUntil), T0 + HOUR);
	assert.equal(entry.message, "second");

	h.state.clock = T0 + HOUR;
	await h.requestError({ provider: "p1", failure: { code: "QUOTA", message: "third" } });
	entry = h.healthFor("p1");
	assert.equal(entry.strikes, 2);
});

test("getStatus exposes configuration, chain and current route in a stable shape", async () => {
	const h = harness({ config: { ...BASE } });
	let status = h.failover.getStatus();
	assert.equal(status.enabled, true);
	assert.equal(status.auto, false);
	assert.deepEqual(status.chain, [
		{ provider: "p2", model: "m2", usage: "p2" },
		{ provider: "p3", model: "m3", usage: "p3" }
	]);
	assert.equal(status.balancePolicy, "never");
	assert.equal(status.current, null);
	assert.deepEqual(status.active, []);
	assert.equal(status.lastDecision, null);
	assert.equal(status.lastError, null);

	const auto = harness({ config: { failoverEnabled: true } });
	assert.equal(auto.failover.getStatus().auto, true, "an empty configured chain means auto discovery");
	assert.deepEqual(auto.failover.getStatus().chain, []);
	const alias = harness({
		config: { failoverEnabled: true, failoverChain: [{ provider: "zai-coding-cn", model: "glm-5.4" }] }
	});
	assert.deepEqual(alias.failover.getStatus().chain, [{ provider: "zai-coding-cn", model: "glm-5.4", usage: "glm" }]);

	await primaryFailure(h, "shape");
	status = h.failover.getStatus();
	assert.deepEqual(status.current, {
		provider: "p2",
		model: "m2",
		usage: "p2",
		at: new Date(T0).toISOString()
	});
	assert.equal(status.lastDecision.at, new Date(T0).toISOString());
	assert.deepEqual(status.lastDecision.from, { provider: "p1", model: "m1" });
	assert.deepEqual(status.lastDecision.to, { provider: "p2", model: "m2" });
	assert.equal(status.lastDecision.reason, "quota");
	assert.equal(status.lastDecision.balance, false);
	assert.deepEqual(status.active, [{
		sessionId: "shape",
		primary: { provider: "p1", model: "m1" },
		active: { provider: "p2", model: "m2" },
		reason: "quota",
		attempts: 1,
		synced: false
	}]);

	// Background purposes may fail over on their own, but they never move the
	// foreground "current provider" marker.
	const bg = harness({ config: { ...BASE } });
	await bg.run(
		{ provider: "p1", model: "m1", sessionId: "bg", messages: [] },
		{ chunks: [{ type: "text-delta", text: "foreground" }] }
	);
	assert.equal(bg.failover.getStatus().current.provider, "p1");
	await bg.run(
		{ provider: "p9", model: "m9", sessionId: "bg", purpose: "session-title", messages: [] },
		{ chunks: [{ type: "text-delta", text: "title" }] }
	);
	assert.equal(bg.failover.getStatus().current.provider, "p1", "a background purpose is ignored");
	assert.equal(bg.failover.getStatus().current.at, new Date(T0).toISOString());
});

test("getStatus health entries expose ISO times and blocked/halfOpen booleans", async () => {
	const h = harness({
		config: { ...ENGINE, failoverCooldownMs: 5_000, failoverAuthCooldownMs: MINUTE, failoverProbeTtlMs: 500 }
	});
	await h.requestError({ provider: "pB", failure: { code: "QUOTA", message: "b-down" } });
	h.state.clock += 1_000;
	await h.requestError({ provider: "pA", failure: { code: "INVALID_CREDENTIAL", message: "a-down" } });

	let status = h.failover.getStatus();
	assert.deepEqual(status.health.map((entry) => entry.provider), ["pA", "pB"], "health is sorted by provider id");
	for (const entry of status.health) {
		assert.equal(entry.source, "error");
		assert.equal(entry.strikes, 1);
		assert.equal(Number.isNaN(Date.parse(entry.blockedUntil)), false);
		assert.equal(entry.probeUntil, null);
		assert.equal(entry.blocked, true);
		assert.equal(entry.halfOpen, false);
		assert.equal(Number.isNaN(Date.parse(entry.lastFailureAt)), false);
		assert.equal(typeof entry.message, "string");
	}
	const byId = new Map(status.health.map((entry) => [entry.provider, entry]));
	assert.equal(byId.get("pA").code, "INVALID_CREDENTIAL");
	assert.equal(byId.get("pB").code, "QUOTA");
	assert.equal(Date.parse(byId.get("pA").blockedUntil), h.state.clock + MINUTE);
	assert.equal(Date.parse(byId.get("pB").blockedUntil), T0 + 5_000);

	h.state.clock = T0 + 1_000 + MINUTE + 1;
	status = h.failover.getStatus();
	assert.equal(status.health.find((entry) => entry.provider === "pA").blocked, false);
	assert.equal(status.health.find((entry) => entry.provider === "pB").blocked, false);

	const probe = gatedProbe();
	const stream = h.open(
		{ provider: "pA", model: "m1", sessionId: "health-shape", messages: [] },
		{ stream: probe.stream }
	);
	const firstChunk = await stream.next();
	assert.match(JSON.stringify(firstChunk.value), /probe/);
	status = h.failover.getStatus();
	const probed = status.health.find((entry) => entry.provider === "pA");
	const other = status.health.find((entry) => entry.provider === "pB");
	assert.equal(probed.blocked, false);
	assert.equal(probed.halfOpen, true, "an expired block with a live probe is half open");
	assert.equal(Date.parse(probed.probeUntil), h.state.clock + 500);
	assert.equal(other.halfOpen, false);
	assert.equal(other.probeUntil, null);
	probe.release();
	await drain(stream);
	assert.equal(h.failover.getStatus().health.some((entry) => entry.provider === "pA"), false);
});

test("half-open probes on different providers are independent", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverProbeTtlMs: 1_000 } });
	await h.requestError({ provider: "pA", failure: { code: "QUOTA", message: "a-down" } });
	await h.requestError({ provider: "pB", failure: { code: "QUOTA", message: "b-down" } });
	assert.deepEqual(h.failover.getStatus().health.map((entry) => entry.provider), ["pA", "pB"]);
	h.state.clock = T0 + 2_000;

	const a = gatedProbe();
	const b = gatedProbe();
	const streamA = h.open({ provider: "pA", model: "m1", sessionId: "concurrent-a", messages: [] }, { stream: a.stream });
	const streamB = h.open({ provider: "pB", model: "m1", sessionId: "concurrent-b", messages: [] }, { stream: b.stream });
	const [firstA, firstB] = await Promise.all([streamA.next(), streamB.next()]);
	assert.match(JSON.stringify(firstA.value), /probe/);
	assert.match(JSON.stringify(firstB.value), /probe/);

	const status = h.failover.getStatus();
	assert.equal(status.health.find((entry) => entry.provider === "pA").halfOpen, true);
	assert.equal(status.health.find((entry) => entry.provider === "pB").halfOpen, true);
	assert.deepEqual(h.calls, [], "both providers were probed through the caller's stream");

	a.release();
	b.release();
	await Promise.all([drain(streamA), drain(streamB)]);
	assert.deepEqual(h.failover.getStatus().health, []);
});

test("only one concurrent request may claim a provider's half-open probe", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverProbeTtlMs: 1_000 } });
	const request = { provider: "p1", model: "m1", sessionId: "probe-once", messages: [] };
	await primaryFailure(h, "probe-once");
	h.state.clock = T0 + 1_000;
	const dispatchedBefore = h.calls.length;

	const gate = gatedProbe();
	const probe = h.open(request, { stream: gate.stream });
	const firstChunk = await probe.next();
	assert.match(JSON.stringify(firstChunk.value), /probe/);
	assert.equal(h.failover.getStatus().health.find((entry) => entry.provider === "p1").halfOpen, true);

	const other = await h.run(request, { chunks: [{ type: "text-delta", text: "other" }] });
	assert.equal(h.calls.length, dispatchedBefore + 1, "the peer request is not allowed to claim the probe");
	assert.deepEqual(h.calls.at(-1), { provider: "p2", model: "m2" }, "the peer request replays on the fallback");
	assert.match(JSON.stringify(other), /fallback:p2\/m2/);

	gate.release();
	await drain(probe);
	assert.equal(h.failover.getStatus().health.some((entry) => entry.provider === "p1"), false);
});

// ── F-L7: an aborted probe hands the lease back ──────────────────────────────

test("an aborted probe releases the half-open lease", async () => {
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverProbeTtlMs: 60_000 } });
	const request = { provider: "p1", model: "m1", sessionId: "abort", messages: [] };
	await primaryFailure(h, "abort");
	h.state.clock = T0 + 1_000;
	const controller = new AbortController();
	let resume = null;
	const gate = new Promise((resolve) => {
		resume = resolve;
	});
	const stream = (async function* () {
		yield { type: "text-delta", text: "probe" };
		await gate;
		yield { type: "finish", reason: { kind: "aborted", failure: { code: "ABORTED", message: "cancelled" } } };
	})();
	const probe = h.open({ ...request, signal: controller.signal }, { stream });
	const first = await probe.next();
	assert.match(JSON.stringify(first.value), /probe/);
	let entry = h.healthFor("p1");
	assert.equal(entry.halfOpen, true, "the probe was claimed");
	assert.equal(Date.parse(entry.probeUntil), T0 + 1_000 + 60_000);

	controller.abort();
	resume();
	const rest = await drain(probe);
	assert.equal(rest.at(-1).reason.kind, "aborted", "the abort is passed through, not converted into a failure");
	entry = h.healthFor("p1");
	assert.equal(entry.halfOpen, false, "the lease is released");
	assert.equal(entry.probeUntil, null);
	assert.equal(entry.blocked, false, "an abort is not a provider failure");
	assert.equal(entry.strikes, 1);

	// Another request may probe again right away.
	const peer = gatedProbe();
	const again = h.open({ ...request, sessionId: "peer" }, { stream: peer.stream });
	await again.next();
	assert.equal(h.healthFor("p1").halfOpen, true, "the probe can be claimed again");
	peer.release();
	await drain(again);
	assert.deepEqual(h.failover.getStatus().health, [], "the successful probe clears the provider");

	// The same holds when the adapter throws after the caller aborted.
	const thrown = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000, failoverProbeTtlMs: 60_000 } });
	await primaryFailure(thrown, "abort-throw");
	thrown.state.clock = T0 + 1_000;
	const controller2 = new AbortController();
	let resume2 = null;
	const gate2 = new Promise((resolve) => {
		resume2 = resolve;
	});
	const stream2 = (async function* () {
		yield { type: "text-delta", text: "probe" };
		await gate2;
		throw Object.assign(new Error("The operation was aborted"), { code: "ABORTED" });
	})();
	const probe2 = thrown.open(
		{ provider: "p1", model: "m1", sessionId: "abort-throw", messages: [], signal: controller2.signal },
		{ stream: stream2 }
	);
	await probe2.next();
	assert.equal(thrown.healthFor("p1").halfOpen, true);
	controller2.abort();
	resume2();
	await assert.rejects(drain(probe2), /aborted/);
	assert.equal(thrown.healthFor("p1").halfOpen, false);
	assert.equal(thrown.healthFor("p1").probeUntil, null);
	assert.equal(thrown.healthFor("p1").strikes, 1);
});

// ── F-M4: request errors are attributed by identity, not by a time window ────

test("concurrent requests on one provider are attributed by identity, not by a time window", async () => {
	const plans = new Map();
	plans.set("p2::m2", { throw: quotaError("p2 down") });
	const h = harness({ config: { ...ENGINE, failoverCooldownMs: 1_000 }, plans });
	const controllerA = new AbortController();
	const a = await h.run(
		{ provider: "p1", model: "m1", sessionId: "a", messages: [], signal: controllerA.signal },
		{ throw: quotaError("a primary") }
	);
	const fallbackFailure = a.at(-1).reason.failure;
	assert.equal(fallbackFailure.message, "p2 down");

	// The request-error event for session A names the primary route but
	// carries the fallback's failure object: it must not be blamed on p1.
	await h.requestError({
		agent: { session: { id: "a" } },
		provider: "p1",
		failure: fallbackFailure,
		signal: controllerA.signal
	});
	assert.equal(h.healthFor("p1").strikes, 1);
	assert.equal(h.healthFor("p2").strikes, 1);

	// Session B fails on the same provider one second later, inside the former
	// two-second dedupe window: it is a different request and must be recorded.
	h.state.clock = T0 + 1_000;
	const controllerB = new AbortController();
	const failureB = { code: "QUOTA", message: "b primary" };
	await h.requestError({ agent: { session: { id: "b" } }, provider: "p1", failure: failureB, signal: controllerB.signal });
	let entry = h.healthFor("p1");
	assert.equal(entry.strikes, 2, "a concurrent request's failure is not swallowed as a duplicate");
	assert.match(entry.message, /b primary/);
	assert.equal(Date.parse(entry.blockedUntil), T0 + 1_000 + 2_000);

	// Re-delivery of B's own event (a copied object on the same request) is a duplicate.
	await h.requestError({
		agent: { session: { id: "b" } },
		provider: "p1",
		failure: { ...failureB },
		signal: controllerB.signal
	});
	assert.equal(h.healthFor("p1").strikes, 2);
	assert.equal(h.healthFor("p2").strikes, 1, "the fallback failure was recorded exactly once");
});

// ── F-M5: the credential cooldown default and cap ────────────────────────────

test("the auth cooldown defaults to 30 minutes and is capped at one hour", async () => {
	assert.equal(FAILOVER_DEFAULTS.authCooldownMs, 30 * MINUTE);
	const authError = Object.assign(new Error("bad key"), { code: "AUTH" });
	const defaults = harness({ config: { ...ENGINE, failoverAuthCooldownMs: undefined } });
	await defaults.run({ provider: "p1", model: "m1", sessionId: "auth-default", messages: [] }, { throw: authError });
	assert.equal(Date.parse(defaults.healthFor("p1").blockedUntil), T0 + 30 * MINUTE);
	const capped = harness({ config: { ...ENGINE, failoverAuthCooldownMs: 30 * 24 * HOUR } });
	await capped.run({ provider: "p1", model: "m1", sessionId: "auth-cap", messages: [] }, { throw: authError });
	assert.equal(MAX_AUTH_COOLDOWN_MS, HOUR);
	assert.equal(Date.parse(capped.healthFor("p1").blockedUntil), T0 + HOUR, "a configured cooldown never exceeds the cap");
});

test("changing the failover config forgives credential blocks but not quota blocks", async () => {
	const h = harness({ config: { ...ENGINE, failoverAuthCooldownMs: MINUTE } });
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "auth", messages: [] },
		{ throw: Object.assign(new Error("bad key"), { code: "INVALID_CREDENTIAL" }) }
	);
	assert.equal(h.healthFor("p1").code, "INVALID_CREDENTIAL");
	await h.requestError({ provider: "p3", failure: { code: "QUOTA", message: "p3 quota" } });
	assert.deepEqual(h.failover.getStatus().health.map((entry) => entry.provider), ["p1", "p3"]);
	// Reading the same config again changes nothing.
	assert.equal(h.healthFor("p1").blocked, true);
	// The operator edits a failover setting (e.g. after rotating the key): the
	// credential block is dropped, the quota block is kept.
	h.config.failoverCooldownMs = MINUTE + 1;
	let status = h.failover.getStatus();
	assert.deepEqual(status.health.map((entry) => entry.provider), ["p3"], "only credential blocks are forgiven");
	// A block recorded after the change survives further reads of the same config.
	await h.requestError({ provider: "p1", failure: { code: "AUTH", message: "still bad" } });
	assert.equal(h.healthFor("p1").blocked, true);
	status = h.failover.getStatus();
	assert.equal(status.health.length, 2);
});
