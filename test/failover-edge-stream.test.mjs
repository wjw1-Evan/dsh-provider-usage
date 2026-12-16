// Stream-level edge cases for the transport failover engine: invisible chunk
// buffering, aborts and unfinished streams, internal and malformed requests,
// fallback dispatch options, sticky replays, and failures that surface after
// visible output (which must never be replayed).
//
// Sibling suites: failover-edge-health.test.mjs covers cooldowns, attempt
// budgets and the auth failure family; failover-edge-chain.test.mjs covers
// discovery, balance routing, allowlists and bounded waits.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	FAILOVER_DEFAULTS,
	installFailover,
	routeKey
} from "../lib/failover.js";

const T0 = 1_000_000;
const INTERNAL = Symbol.for("dsh-multi-provider-usage.failover.internal");
const P2 = { provider: "p2", model: "m2" };
const P3 = { provider: "p3", model: "m3" };
const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [P2, P3],
	failoverProactive: false,
	failoverCooldownMs: 60_000
};

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const failureFinish = (code, message) => ({ type: "finish", reason: { kind: "error", failure: { code, message } } });
const quotaFinish = (message = "quota") => failureFinish("QUOTA", message);
const quotaError = (message = "quota") => Object.assign(new Error(message), { code: "QUOTA" });
const codedError = (code, message = code) => Object.assign(new Error(message), { code });

async function* streamFrom(plan = {}) {
	if (typeof plan.onStart === "function") plan.onStart();
	if (plan.throw !== undefined) throw plan.throw;
	for (const chunk of plan.chunks ?? []) yield chunk;
	if (plan.throwAfter !== undefined) throw plan.throwAfter;
	if (plan.noFinish === true) return;
	yield plan.finish ?? okFinish();
}

function windowOf(percent, resetsAt = T0 + 60_000, key = "5h") {
	return { key, status: percent >= 100 ? "exceeded" : "ok", percent, resetsAt: new Date(resetsAt).toISOString() };
}

function snapshotOf(providers, at = T0) {
	return { at, data: { ok: true, providers } };
}

function harness(options = {}) {
	const listeners = new Map();
	const state = { clock: options.clock ?? T0 };
	const calls = [];
	const counters = { listProviders: 0, listModels: 0, stream: 0 };
	const plans = options.plans ?? new Map();
	const streamThrows = options.streamThrows ?? new Map();
	const config = { value: options.config ?? {} };
	let snapshot = options.snapshot ?? null;
	const defaultInfo = { inputModalities: ["text", "image"], context: { contextWindow: 200_000 } };
	const llm = {
		async listProviders() {
			counters.listProviders += 1;
			if (options.listProviders === "throw") throw new Error("catalog down");
			if (typeof options.listProviders === "function") return options.listProviders();
			return options.providers ?? [];
		},
		async listModels(provider) {
			counters.listModels += 1;
			if (options.listModels === "throw") throw new Error("models down");
			if (typeof options.listModels === "function") return options.listModels(provider);
			return options.models?.[provider] ?? [];
		},
		async resolveModelInfo(provider, model) {
			if (typeof options.resolveModelInfo === "function") return options.resolveModelInfo(provider, model);
			return options.info === null ? null : options.info ?? defaultInfo;
		},
		stream(request) {
			counters.stream += 1;
			calls.push({ provider: request.provider, model: request.model, request });
			const thrown = streamThrows.get(routeKey(request));
			if (thrown !== undefined) throw thrown;
			const plan = typeof options.planFor === "function" ? options.planFor(request) : plans.get(routeKey(request));
			return streamFrom(plan ?? { chunks: [{ type: "text-delta", text: "fallback:" + request.provider + "/" + request.model }] });
		}
	};
	const ctx = {
		logger: { warn() {} },
		llm: options.noLlm === true ? undefined : llm,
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
			return name === "llm" && options.noLlm !== true ? llm : null;
		}
	};
	const failover = installFailover(ctx, {
		readConfig: () => (typeof options.readConfig === "function" ? options.readConfig() : config.value),
		getUsageSnapshot: () => (typeof options.getUsageSnapshot === "function" ? options.getUsageSnapshot() : snapshot),
		refreshUsage: options.refreshUsage ?? null,
		logger: ctx.logger,
		now: () => state.clock,
		// Tests of the bounded waits pass discoveryTimeoutMs / modelInfoTimeoutMs;
		// the allowlist tests pass the host's known provider ids.
		...(options.install ?? {})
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
	const collect = async (iterator) => {
		const chunks = [];
		for await (const chunk of iterator) chunks.push(chunk);
		return chunks;
	};
	return {
		ctx,
		failover,
		listeners,
		state,
		calls,
		counters,
		config,
		llm,
		open,
		run,
		collect,
		setSnapshot(value) {
			snapshot = value;
		}
	};
}

function routes(h) {
	return h.calls.map((call) => call.provider + "/" + call.model);
}

function requestOf(provider = "p1", model = "m1", extra = {}) {
	return { provider, model, sessionId: "edge", messages: [], ...extra };
}

const AUTH_BLOCK = new Date(T0 + FAILOVER_DEFAULTS.authCooldownMs).toISOString();

test("edge: invisible chunks are buffered and flushed in order before a successful finish", async () => {
	const h = harness({ config: BASE });
	const chunks = await h.run(requestOf(), {
		chunks: [
			{ type: "block-start", index: 0 },
			{ type: "block-end", block: { type: "text", text: "   " } },
			{ type: "text-delta", text: "hello" }
		],
		finish: okFinish()
	});
	assert.deepEqual(chunks.map((chunk) => chunk.type), ["block-start", "block-end", "text-delta", "finish"]);
	assert.equal(chunks[2].text, "hello");
});

test("edge: invisible chunks from a discarded attempt are not replayed", async () => {
	const h = harness({
		config: BASE,
		plans: new Map([["p2::m2", {
			chunks: [{ type: "block-start", id: "fallback-block" }, { type: "text-delta", text: "fallback-ok" }],
			finish: okFinish()
		}]])
	});
	const chunks = await h.run(requestOf(), {
		chunks: [{ type: "block-start", id: "primary-block" }],
		throwAfter: quotaError("after an invisible chunk")
	});
	const serialized = JSON.stringify(chunks);
	assert.equal(serialized.includes("primary-block"), false, "the failed attempt's buffer is discarded");
	assert.match(serialized, /fallback-block/);
	assert.match(serialized, /fallback-ok/);
	assert.deepEqual(routes(h), ["p2/m2"]);
});

test("edge: a visible failure keeps output, truncates the health message and blocks the route next time", async () => {
	const h = harness({ config: BASE });
	const chunks = await h.run(requestOf(), {
		chunks: [{ type: "text-delta", text: "partial" }],
		finish: quotaFinish("x".repeat(400))
	});
	assert.deepEqual(routes(h), [], "visible output is never discarded");
	assert.match(JSON.stringify(chunks), /partial/);
	const health = h.failover.getStatus().health;
	assert.equal(health.length, 1);
	assert.equal(health[0].code, "QUOTA");
	assert.equal(health[0].message.length, 303);
	assert.equal(health[0].message.endsWith("..."), true);

	const next = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "should-not-run" }] });
	assert.deepEqual(routes(h), ["p2/m2"], "the next request skips the failed route");
	assert.match(JSON.stringify(next), /fallback:p2\/m2/);
	assert.equal(h.failover.getStatus().lastDecision.reason, "proactive");
});

test("edge: aborted streams are surfaced while an unfinished stream fails over", async () => {
	const aborted = harness({ config: BASE });
	const abortedChunks = await aborted.run(requestOf(), {
		chunks: [{ type: "block-start" }],
		finish: { type: "finish", reason: { kind: "aborted" } }
	});
	assert.deepEqual(routes(aborted), []);
	assert.deepEqual(abortedChunks.map((chunk) => chunk.type), ["block-start", "finish"]);
	assert.equal(abortedChunks.at(-1).reason.kind, "aborted");
	assert.deepEqual(aborted.failover.getStatus().health, []);

	const unfinished = harness({ config: BASE });
	const unfinishedChunks = await unfinished.run(requestOf(), { chunks: [{ type: "block-start" }], noFinish: true });
	assert.deepEqual(routes(unfinished), ["p2/m2"], "a stream that ends without a finish is a transport failure and switches");
	assert.match(JSON.stringify(unfinishedChunks), /fallback:p2\/m2/);
	const health = unfinished.failover.getStatus().health;
	assert.equal(health.length, 1);
	assert.equal(health[0].code, "TRANSPORT");
	assert.match(health[0].message, /ended without a finish chunk/);
});

test("edge: an unfinished stream still reports a transport error when no candidate is left", async () => {
	const exhausted = snapshotOf(
		["p1", "p2", "p3"].map((id) => ({ id, status: "exceeded", windows: [windowOf(100)] }))
	);
	const h = harness({ config: { ...BASE, failoverProactive: true }, snapshot: exhausted });
	const chunks = await h.run(requestOf(), {
		chunks: [{ type: "text-delta", text: "partial answer" }],
		noFinish: true
	});
	assert.deepEqual(chunks.map((chunk) => chunk.type), ["text-delta", "finish"], "the partial answer gets an error finish");
	assert.equal(chunks.at(-1).reason.kind, "error");
	assert.equal(chunks.at(-1).reason.failure.code, "TRANSPORT");
	assert.equal(h.failover.getStatus().health[0].code, "TRANSPORT");
});

test("edge: a transient empty failure retries the same route before switching", async () => {
	const h = harness({ config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0 } });
	const chunks = await h.run(requestOf(), { throw: codedError("RATE_LIMIT", "429") });
	assert.deepEqual(routes(h), ["p1/m1"], "the retry stays on the same provider/model");
	assert.match(JSON.stringify(chunks), /fallback:p1\/m1/, "the recovered answer is returned");
	assert.deepEqual(h.failover.getStatus().health, [], "a recovered blip leaves no block behind");
	assert.equal(h.failover.getStatus().lastDecision, null, "a retry is not a switch");
	assert.equal(h.failover.getStatus().active[0].attempts, 0, "a retry spends no switch budget");
});

test("edge: same-route retries are bounded, then the route switches and is blocked", async () => {
	const h = harness({
		config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0 },
		planFor: (request) => request.provider === "p1"
			? { throw: codedError("SERVER", "500") }
			: undefined
	});
	await h.run(requestOf(), { throw: codedError("SERVER", "500") });
	assert.deepEqual(routes(h), ["p1/m1", "p2/m2"], "one retry, then the next candidate");
	const health = h.failover.getStatus().health;
	assert.equal(health.length, 1);
	assert.equal(health[0].provider, "p1");
	assert.equal(health[0].code, "SERVER");
});

test("edge: quota and credential failures switch without a same-route retry", async () => {
	for (const code of ["QUOTA", "AUTH"]) {
		const h = harness({ config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0 } });
		await h.run(requestOf(), { throw: codedError(code, code) });
		assert.deepEqual(routes(h), ["p2/m2"], `${code}: no retry on the failing route`);
	}
});

test("edge: a retry-after longer than the retry cap switches instead of stalling", async () => {
	const h = harness({
		config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0, failoverRetryMaxDelayMs: 1_000 }
	});
	const error = Object.assign(new Error("429 with a long retry-after"), {
		code: "RATE_LIMIT",
		providerRetryAfterMs: 5_000
	});
	await h.run(requestOf(), { throw: error });
	assert.deepEqual(routes(h), ["p2/m2"], "waiting five seconds is worse than one switch");
});

test("edge: an empty answer is retried on the same route too", async () => {
	const h = harness({ config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0 } });
	await h.run(requestOf(), { finish: failureFinish("EMPTY_RESPONSE", "no content") });
	assert.deepEqual(routes(h), ["p1/m1"], "the retry can turn an empty answer into a real one");
	assert.deepEqual(h.failover.getStatus().health, [], "an empty answer still writes no health record");
});

test("edge: a same-route retry keeps the half-open probe lease and releases it", async () => {
	let p1Calls = 0;
	const h = harness({
		config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0, failoverCooldownMs: 60_000 },
		planFor: (request) => {
			if (request.provider !== "p1") return undefined;
			p1Calls += 1;
			return p1Calls === 1
				? { throw: codedError("SERVER", "still down") }
				: { throw: codedError("INVALID_REQUEST", "bad request shape") };
		}
	});
	await h.run(requestOf(), { throw: codedError("SERVER", "down") });
	assert.equal(h.failover.getStatus().health[0].provider, "p1");

	h.state.clock += 60_001;
	// The primary is half-open: the first attempt claims the lease, the retry
	// keeps it, and a failure that is not switchable hands it back.
	await h.run(requestOf(), { throw: codedError("SERVER", "down again") });
	const record = h.failover.getStatus().health.find((entry) => entry.provider === "p1");
	assert.equal(record.halfOpen, false, "the retry released the lease instead of leaking it");
	assert.equal(record.probeUntil, null);
});

test("edge: a non-blocking failure hands back the half-open probe before switching", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 60_000 } });
	await h.run(requestOf(), { throw: codedError("SERVER", "down") });
	assert.equal(h.failover.getStatus().health[0].provider, "p1");

	h.state.clock += 60_001;
	await h.run(requestOf(), { finish: failureFinish("EMPTY_RESPONSE", "empty") });
	const record = h.failover.getStatus().health.find((entry) => entry.provider === "p1");
	assert.equal(record.halfOpen, false, "the probe lease does not outlive the switch");
	assert.equal(record.probeUntil, null);
});

test("edge: a visible thrown failure is attributed to the route that broke", async () => {
	const h = harness({
		config: BASE,
		plans: new Map([["p2::m2", {
			chunks: [{ type: "text-delta", text: "partial" }],
			throwAfter: codedError("SERVER", "p2 broke")
		}]])
	});
	await assert.rejects(() => h.run(requestOf(), { throw: quotaError("p1 down") }), /p2 broke/);
	const health = h.failover.getStatus().health;
	assert.equal(health.find((entry) => entry.provider === "p1").code, "QUOTA");
	assert.equal(health.find((entry) => entry.provider === "p2").code, "SERVER");
});

test("edge: a zero switch budget disables same-route retries too", async () => {
	const h = harness({
		config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0, failoverMaxAttempts: 0 }
	});
	await h.run(requestOf(), { throw: codedError("RATE_LIMIT", "429") });
	assert.deepEqual(routes(h), [], "no extra upstream request is made");
	assert.equal(h.failover.getStatus().health[0].code, "RATE_LIMIT");
});

test("edge: the surfaced primary error is the terminal one after a retry", async () => {
	const h = harness({
		config: { ...BASE, failoverRetrySameRoute: 1, failoverRetryDelayMs: 0, failoverChain: [P2] },
		planFor: (request) => request.provider === "p1"
			? { throw: codedError("QUOTA", "latest primary failure") }
			: { throw: codedError("INVALID_REQUEST", "fallback shape") }
	});
	const chunks = await h.run(requestOf(), { throw: codedError("SERVER", "first primary failure") });
	const last = chunks.at(-1);
	assert.equal(last.type, "finish");
	assert.equal(last.reason.failure.code, "QUOTA");
	assert.equal(last.reason.failure.message, "latest primary failure");
});

test("edge: a background request does not reset the foreground attempt count", async () => {
	const h = harness({ config: BASE });
	await h.run(requestOf(), { throw: quotaError() });
	assert.equal(h.failover.getStatus().active[0].attempts, 1);

	await h.run(
		requestOf("p1", "m1", { purpose: "session-title" }),
		{ chunks: [{ type: "text-delta", text: "title" }] }
	);
	assert.equal(h.failover.getStatus().active[0].attempts, 1, "a title request must not publish its own attempt count");
});

test("edge: a successful core stream clears a stale fallback when selection is empty", async () => {
	const h = harness({ config: { ...BASE, failoverProactive: true, failoverChain: [P2] } });
	await h.run(requestOf(), { throw: quotaError("primary quota") });
	assert.equal(h.failover.getStatus().active[0].active.provider, "p2");

	// p1 is still cooling and p2's subscription is now spent: selection is empty.
	h.setSnapshot(snapshotOf([{ id: "p2", status: "exceeded", windows: [windowOf(100)] }]));
	const chunks = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary works" }] });
	assert.match(JSON.stringify(chunks), /primary works/);
	const status = h.failover.getStatus();
	assert.equal(status.active[0].active, null);
	assert.equal(status.active[0].reason, "recovered");
});

test("edge: a request's own half-open lease does not force a model limit onto the subscription", async () => {
	// The paid sibling of the same subscription is what may take over a free model's limit.
	const h = harness({
		config: { ...BASE, failoverCooldownMs: 60_000, failoverChain: [{ provider: "p1", model: "m2" }] },
		// The sibling fails with a code failover does not handle, so it never
		// succeeds and clears the subscription record we are inspecting.
		planFor: (request) => request.model === "m2"
			? { throw: codedError("INVALID_REQUEST", "sibling shape") }
			: undefined
	});
	await h.run(requestOf(), { throw: codedError("SERVER", "down") });
	assert.equal(h.failover.getStatus().health[0].strikes, 1);

	h.state.clock += 60_001;
	await h.run(requestOf(), { throw: codedError("RATE_LIMIT", "free tier limit") });
	const status = h.failover.getStatus();
	assert.equal(status.routeHealth.length, 1, "the limit belongs to the route");
	assert.equal(status.routeHealth[0].provider, "p1");
	assert.equal(status.routeHealth[0].model, "m1");
	assert.equal(status.health.find((entry) => entry.provider === "p1").strikes, 1, "the subscription is not re-blocked");
});

test("edge: requests without a session id keep no sticky route", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 60_000 } });
	await h.run({ provider: "p1", model: "m1", messages: [] }, { throw: quotaError() });
	assert.deepEqual(h.failover.getStatus().active, []);
	await h.run({ provider: "p1", model: "m1", messages: [] }, { throw: quotaError() });
	assert.deepEqual(routes(h), ["p2/m2", "p2/m2"]);
	assert.deepEqual(h.failover.getStatus().active, [], "a request without a session keeps no state");
});

test("edge: internal and malformed requests bypass the engine", async () => {
	const h = harness({ config: BASE });
	const internalRequest = requestOf();
	internalRequest[INTERNAL] = true;
	const internalChunks = await h.run(internalRequest, { chunks: [{ type: "text-delta", text: "internal" }] });
	assert.match(JSON.stringify(internalChunks), /internal/);
	assert.deepEqual(routes(h), []);
	assert.equal(h.failover.getStatus().current, null);

	const malformed = await h.run({ provider: 42, model: "m1" }, { chunks: [{ type: "text-delta", text: "malformed" }] });
	assert.match(JSON.stringify(malformed), /malformed/);
	assert.deepEqual(routes(h), []);

	const nullChunks = await h.collect(h.open(null, { chunks: [{ type: "text-delta", text: "null" }] }));
	assert.match(JSON.stringify(nullChunks), /null/);
});

test("edge: a fallback dispatch copies the request and drops an unsupported reasoning effort", async () => {
	const request = {
		provider: "p1",
		model: "m1",
		sessionId: "copy",
		messages: [{ role: "user", content: "hi" }],
		tools: [{ name: "read" }],
		signal: new AbortController().signal,
		reasoningEffort: "max",
		extra: { keep: true }
	};
	const h = harness({
		config: { ...BASE, failoverChain: [P2] },
		resolveModelInfo: (provider) => provider === "p2"
			? { inputModalities: ["text"], reasoning: { efforts: ["low"] } }
			: { inputModalities: ["text", "image"] }
	});
	await h.run(request, { throw: quotaError() });
	assert.equal(h.calls.length, 1);
	const dispatched = h.calls[0].request;
	assert.equal(dispatched.provider, "p2");
	assert.equal(dispatched.model, "m2");
	assert.equal(dispatched.reasoningEffort, undefined, "an unsupported effort is removed");
	assert.equal(dispatched.messages, request.messages);
	assert.equal(dispatched.tools, request.tools);
	assert.equal(dispatched.signal, request.signal);
	assert.equal(dispatched.sessionId, "copy");
	assert.deepEqual(dispatched.extra, { keep: true });
	assert.equal(dispatched[INTERNAL], true);
	assert.equal(request.reasoningEffort, "max", "the caller request is not mutated");
	assert.equal(request.provider, "p1");

	const supported = harness({
		config: { ...BASE, failoverChain: [P2] },
		resolveModelInfo: () => ({ inputModalities: ["text"], reasoning: { efforts: [{ id: "max" }] } })
	});
	await supported.run(requestOf("p1", "m1", { reasoningEffort: "max" }), { throw: quotaError() });
	assert.equal(supported.calls[0].request.reasoningEffort, "max", "a supported effort is kept");
});

test("edge: an auth failure after visible output is recorded but never replayed", async () => {
	const h = harness({ config: BASE });
	const chunks = await h.run(requestOf(), {
		chunks: [{ type: "text-delta", text: "partial answer" }],
		finish: failureFinish("AUTH", "expired mid-stream")
	});
	assert.deepEqual(routes(h), [], "visible output is never discarded");
	assert.match(JSON.stringify(chunks), /partial answer/);
	assert.equal(chunks.at(-1).reason.failure.code, "AUTH");
	const entry = h.failover.getStatus().health[0];
	assert.equal(entry.code, "AUTH", "the next request still skips the failed provider");
	assert.equal(entry.blockedUntil, AUTH_BLOCK);
});

test("edge: a fallback terminal failure is not re-recorded under the selected provider", async () => {
	const requestError = (h, payload) => {
		const list = h.listeners.get("agent/request-error") ?? [];
		assert.equal(list.length, 1, "one agent/request-error listener");
		return list[0](payload, async () => ({ kind: "handled" }));
	};
	const primaryStrikes = (h) => h.failover.getStatus().health.find((entry) => entry.provider === "p1")?.strikes;
	const terminalFailure = (chunks) => chunks.at(-1).reason.failure;
	// The clock advances between the primary and the fallback failure, so a
	// time-window dedupe could not tell the two apart either way: identity can.
	const build = () => {
		const plans = new Map();
		const h = harness({
			config: { ...BASE, failoverMaxAttempts: 1, failoverCooldownMs: 1_000 },
			plans
		});
		plans.set("p2::m2", {
			onStart: () => {
				h.state.clock += 3_000;
			},
			throw: codedError("QUOTA", "p2 down")
		});
		return h;
	};

	// DSH dispatches agent/request-error with the very failure object of the
	// finish chunk (finish.failure) and the request's abort signal, naming the
	// selected (primary) provider even though the fallback failed last.
	const h = build();
	const controller = new AbortController();
	const chunks = await h.run(requestOf("p1", "m1", { signal: controller.signal }), { throw: codedError("QUOTA", "p1 down") });
	assert.deepEqual(routes(h), ["p2/m2"]);
	assert.equal(primaryStrikes(h), 1);
	await requestError(h, {
		agent: { session: { id: "edge" } },
		provider: "p1",
		failure: terminalFailure(chunks),
		signal: controller.signal
	});
	assert.equal(primaryStrikes(h), 1, "the primary is not blamed for the fallback failure");
	const p2 = h.failover.getStatus().health.find((entry) => entry.provider === "p2");
	assert.equal(p2.strikes, 1, "the fallback failure is recorded exactly once");

	// A copied failure object for the same request (same abort signal) is
	// still the same attempt.
	await requestError(h, {
		provider: "p1",
		failure: { code: "QUOTA", message: "p2 down" },
		signal: controller.signal
	});
	assert.equal(primaryStrikes(h), 1, "a copied failure on the same request signal is a duplicate too");

	// A failure the wrapper never saw (different object, no shared signal) is a
	// genuinely new report and is recorded under the provider it names.
	await requestError(h, {
		provider: "p1",
		failure: { code: "QUOTA", message: "late duplicate" }
	});
	assert.equal(primaryStrikes(h), 2, "an unknown failure object is still recorded");
	assert.match(h.failover.getStatus().health.find((entry) => entry.provider === "p1").message, /late duplicate/);
});

test("edge: a throwing downstream request-error listener does not lose the health record", async () => {
	const h = harness({ config: BASE });
	const list = h.listeners.get("agent/request-error") ?? [];
	assert.equal(list.length, 1);
	await assert.rejects(
		list[0]({ provider: "p1", failure: { code: "QUOTA", message: "downstream boom" } }, async () => {
			throw new Error("downstream boom");
		}),
		/downstream boom/
	);
	const entry = h.failover.getStatus().health[0];
	assert.equal(entry.code, "QUOTA");
	assert.match(entry.message, /downstream boom/);
});

test("edge: an unhandled fallback error surfaces the primary's original failure", async () => {
	const plans = new Map();
	plans.set("p2::m2", { throw: codedError("UNSUPPORTED_CONTENT", "fallback unsupported") });
	const h = harness({ config: { ...BASE, failoverChain: [P2], failoverMaxAttempts: 1 }, plans });
	const chunks = await h.run(requestOf(), { throw: codedError("QUOTA", "primary quota") });
	assert.deepEqual(routes(h), ["p1/m1", "p2/m2"].slice(1));
	const finish = chunks.at(-1);
	assert.equal(finish.type, "finish");
	assert.equal(finish.reason.kind, "error");
	assert.equal(finish.reason.failure.code, "QUOTA", "the user sees the primary's error, not the fallback's");
	assert.equal(finish.reason.failure.message, "primary quota");
	// The request-error event re-delivers that very object under the primary:
	// it is the attempt the wrapper already recorded, so it is not counted again.
	const list = h.listeners.get("agent/request-error") ?? [];
	await list[0]({ provider: "p1", failure: finish.reason.failure }, async () => ({ kind: "handled" }));
	const primary = h.failover.getStatus().health.find((entry) => entry.provider === "p1");
	assert.equal(primary.strikes, 1);
	assert.equal(primary.message, "primary quota");
	assert.equal(h.failover.getStatus().health.some((entry) => entry.provider === "p2"), false, "an unhandled code is not a failover signal");
});
