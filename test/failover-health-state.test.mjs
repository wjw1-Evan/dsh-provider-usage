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

test("a half-open probe that fails with a code failover ignores releases the lease", async () => {
	const h = harness({ config: { ...ENGINE, failoverProbeTtlMs: MINUTE } });
	const request = { provider: "p1", model: "m1", sessionId: "unmatched", messages: [] };
	await primaryFailure(h, "unmatched");
	h.state.clock = T0 + MINUTE;
	await h.run(request, {
		finish: { type: "finish", reason: { kind: "error", failure: { code: "INVALID_REQUEST", message: "bad request" } } }
	});
	assert.equal(h.healthFor("p1").halfOpen, false, "the unmatched failure releases the probe lease");
	const next = await h.run(
		{ ...request, sessionId: "unmatched-next" },
		{ chunks: [{ type: "text-delta", text: "primary-ok" }] }
	);
	assert.match(JSON.stringify(next), /primary-ok/, "the provider is tried again instead of being skipped for the lease");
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
