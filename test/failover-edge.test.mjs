// Edge cases for the transport-level failover engine: proactive subscription
// checks, reactive code matching, attempt budgets, chunk buffering, discovery
// caching, balance routing and per-request state. The main happy-path suite
// lives in failover.test.mjs; this file covers the cases around it.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	AUTH_FAILURE_CODES,
	DEFAULT_FAILOVER_CHAIN,
	DISCOVERY_CACHE_MS,
	FAILOVER_DEFAULTS,
	MAX_AUTH_COOLDOWN_MS,
	MODEL_INFO_RETRY_MS,
	MODEL_INFO_TTL_MS,
	autoChainFor,
	installFailover,
	isAuthFailureCode,
	normalizeFailoverConfig,
	providerAllowed,
	routeKey
} from "../lib/failover.js";

const T0 = 1_000_000;
const INTERNAL = Symbol.for("dsh-multi-provider-usage.failover.internal");
const P2 = { provider: "p2", model: "m2" };
const P3 = { provider: "p3", model: "m3" };
const BASE = {
	failoverEnabled: true,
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

test("edge: normalization clamps every numeric range and dedupes codes", () => {
	const config = normalizeFailoverConfig({
		failoverMaxAttempts: 2.9,
		failoverSwitchAtPercent: 0,
		failoverCooldownMs: -100,
		failoverAuthCooldownMs: 30 * 24 * 60 * 60_000,
		failoverProbeTtlMs: 60 * 60_000,
		failoverStrikeResetMs: -1,
		failoverUsageMaxAgeMs: 99 * 24 * 60 * 60_000,
		failoverOnCodes: [" quota ", "quota", "Account_Quota", 42, ""],
		failoverChain: [{ provider: " a ", model: " m ", usage: " acct " }, { provider: "a", model: "m" }],
		failoverBalancePolicy: "when-all-blocked"
	});
	assert.equal(config.maxAttempts, 2);
	assert.equal(config.switchAtPercent, 1);
	assert.equal(config.cooldownMs, 0);
	// A credential block is capped at one hour: a user who fixes a key must not
	// wait a day (the default is 30 minutes, see FAILOVER_DEFAULTS).
	assert.equal(config.authCooldownMs, MAX_AUTH_COOLDOWN_MS);
	assert.equal(MAX_AUTH_COOLDOWN_MS, 60 * 60_000);
	assert.equal(config.probeTtlMs, 30 * 60_000);
	assert.equal(config.strikeResetMs, 0);
	assert.equal(config.usageMaxAgeMs, 24 * 60 * 60_000);
	assert.deepEqual(config.onCodes, ["QUOTA", "ACCOUNT_QUOTA"]);
	assert.deepEqual(config.chain, [{ provider: "a", model: "m", usage: "acct" }]);
	assert.equal(config.balancePolicy, "when-all-blocked");

	const malformed = normalizeFailoverConfig({ failoverChain: "not-a-chain", failoverMaxAttempts: "3", failoverOnCodes: "QUOTA" });
	assert.deepEqual(malformed.chain, []);
	assert.equal(malformed.maxAttempts, 3);
	assert.deepEqual(malformed.onCodes, [...FAILOVER_DEFAULTS.onCodes]);
	assert.equal(malformed.balancePolicy, "never");
});

test("edge: proactive switching respects the percent threshold and ignores MCP windows", async () => {
	const under = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(99)] }])
	});
	await under.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(under), [], "99 percent is below the default 100 percent threshold");

	const mcp = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100, T0 + 60_000, "mcp-tools")] }])
	});
	await mcp.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(mcp), [], "MCP tool windows do not gate model requests");

	const custom = harness({
		config: { ...BASE, failoverProactive: true, failoverSwitchAtPercent: 90 },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(95)] }])
	});
	await custom.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(custom), ["p2/m2"], "a custom threshold switches before 100 percent");
});

test("edge: provider-level exceeded status and snapshot age gate proactive switching", async () => {
	const exceeded = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "exceeded", windows: [] }])
	});
	await exceeded.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(exceeded), ["p2/m2"], "a provider marked exceeded without window detail still switches");

	const stale = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }], T0)
	});
	stale.state.clock = T0 + 11 * 60_000;
	await stale.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(stale), [], "a snapshot older than failoverUsageMaxAgeMs is ignored");

	const noAt = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: { data: { ok: true, providers: [{ id: "p1", status: "ok", windows: [windowOf(100)] }] } }
	});
	await noAt.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(noAt), ["p2/m2"], "a snapshot without an at stamp cannot be aged and is treated as fresh");

	const statusError = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "error", windows: [] }])
	});
	await statusError.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(statusError), [], "an unknown provider status is not treated as exhausted");
});

test("edge: proactive can be disabled while reactive switching still works", async () => {
	const h = harness({
		config: { ...BASE, failoverProactive: false },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }])
	});
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(h), [], "the exhausted window does not switch when proactive is off");

	const chunks = await h.run(requestOf("p1", "m1", { sessionId: "reactive" }), { throw: quotaError("after quota") });
	assert.deepEqual(routes(h), ["p2/m2"], "an empty quota failure still switches reactively");
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
});

test("edge: ACCOUNT_QUOTA, INVALID_CREDENTIAL and custom codes switch, unknown codes surface", async () => {
	const account = harness({ config: BASE });
	await account.run(requestOf(), { throw: codedError("ACCOUNT_QUOTA", "account exhausted") });
	assert.deepEqual(routes(account), ["p2/m2"]);
	assert.equal(account.failover.getStatus().lastDecision.reason, "quota");

	const custom = harness({ config: { ...BASE, failoverOnCodes: ["rate_limit"] } });
	await custom.run(requestOf(), { finish: failureFinish("RATE_LIMIT", "429") });
	assert.deepEqual(routes(custom), ["p2/m2"], "a configured code switches even when it is not a default");

	const auth = harness({ config: { ...BASE, failoverCooldownMs: 1_000, failoverAuthCooldownMs: 5_000 } });
	await auth.run(requestOf(), { throw: codedError("INVALID_CREDENTIAL", "bad key") });
	assert.deepEqual(routes(auth), ["p2/m2"]);
	assert.equal(auth.failover.getStatus().lastDecision.reason, "auth");
	assert.equal(auth.failover.getStatus().health[0].blockedUntil, new Date(T0 + 5_000).toISOString());

	const unknown = harness({ config: BASE });
	const chunks = await unknown.run(requestOf(), { throw: codedError("SERVER_ERROR", "boom") });
	assert.deepEqual(routes(unknown), [], "a code outside onCodes never switches");
	assert.match(JSON.stringify(chunks), /SERVER_ERROR/);
	assert.deepEqual(unknown.failover.getStatus().health, []);
});

test("edge: synchronous throws from the caller and the fallback dispatcher are retried", async () => {
	const syncNext = harness({ config: BASE });
	const listener = syncNext.listeners.get("llm/stream")[0];
	const syncNextChunks = await syncNext.collect(listener(requestOf(), () => {
		throw codedError("QUOTA", "sync primary");
	}));
	assert.deepEqual(routes(syncNext), ["p2/m2"]);
	assert.match(JSON.stringify(syncNextChunks), /fallback:p2\/m2/);

	const syncDispatch = harness({
		config: BASE,
		streamThrows: new Map([["p2::m2", codedError("QUOTA", "sync fallback")]])
	});
	const syncDispatchChunks = await syncDispatch.run(requestOf(), { throw: codedError("QUOTA", "first") });
	assert.deepEqual(routes(syncDispatch), ["p2/m2", "p3/m3"]);
	assert.match(JSON.stringify(syncDispatchChunks), /fallback:p3\/m3/);
});

test("edge: the attempt budget records the last failure and never dispatches past it", async () => {
	const h = harness({
		config: { ...BASE, failoverMaxAttempts: 2 },
		plans: new Map([
			["p2::m2", { throw: codedError("QUOTA", "p2 failure") }],
			["p3::m3", { throw: codedError("QUOTA", "p3 failure") }]
		])
	});
	const chunks = await h.run(requestOf(), { throw: codedError("QUOTA", "primary failure") });
	assert.deepEqual(routes(h), ["p2/m2", "p3/m3"]);
	const last = chunks.at(-1);
	assert.equal(last.type, "finish");
	assert.equal(last.reason.failure.message, "p3 failure", "the last failure is surfaced when the budget is spent");
	assert.deepEqual(h.failover.getStatus().health.map((entry) => entry.provider), ["p1", "p2", "p3"]);
	assert.equal(h.failover.getStatus().active[0].attempts, 2);
});

test("edge: zero attempts disables switching but still records the failure", async () => {
	const h = harness({ config: { ...BASE, failoverMaxAttempts: 0 } });
	const chunks = await h.run(requestOf(), { throw: codedError("QUOTA", "primary failure") });
	assert.deepEqual(routes(h), []);
	assert.equal(chunks.at(-1).reason.failure.message, "primary failure");
	assert.deepEqual(h.failover.getStatus().health.map((entry) => entry.provider), ["p1"]);
});

test("edge: the attempt counter resets for every request and a sticky replay keeps its reason", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 60_000 } });
	await h.run(requestOf(), { throw: quotaError("first") });
	assert.equal(h.failover.getStatus().active[0].attempts, 1);
	const decision = h.failover.getStatus().lastDecision;

	// The next request replays the route this plugin selected: it is sticky and
	// must not invent a new decision or reset the session to "proactive".
	const sticky = await h.run(requestOf("p2", "m2"), { chunks: [{ type: "text-delta", text: "sticky" }] });
	assert.match(JSON.stringify(sticky), /sticky/);
	assert.equal(h.calls.length, 1, "the sticky replay uses the caller stream");
	assert.equal(h.failover.getStatus().active[0].attempts, 0, "a fresh request starts a fresh attempt count");
	assert.equal(h.failover.getStatus().active[0].reason, "quota", "a sticky replay keeps the earlier reason");
	assert.deepEqual(h.failover.getStatus().lastDecision, decision);

	// After the cooldown the primary is probed again and recovery is recorded.
	h.state.clock += 60_001;
	const recovered = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary-back" }] });
	assert.match(JSON.stringify(recovered), /primary-back/);
	const status = h.failover.getStatus();
	assert.equal(status.active[0].active, null);
	assert.equal(status.active[0].reason, "recovered");
	assert.equal(status.active[0].attempts, 0);
	assert.equal(status.lastDecision.reason, "recovered");
});

test("edge: a sticky replay of the primary while it is still blocked does not record a new decision", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 60_000 } });
	await h.run(requestOf(), { throw: quotaError() });
	const decision = h.failover.getStatus().lastDecision;
	assert.equal(decision.reason, "quota");

	const chunks = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "still-fallback" }] });
	assert.deepEqual(routes(h), ["p2/m2", "p2/m2"], "the blocked primary is skipped and the fallback is dispatched again");
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
	assert.deepEqual(h.failover.getStatus().lastDecision, decision, "the header replay is not a new decision");
});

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

test("edge: aborted and unfinished streams are surfaced without switching", async () => {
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
	assert.deepEqual(routes(unfinished), []);
	const finish = unfinishedChunks.at(-1);
	assert.equal(finish.type, "finish");
	assert.equal(finish.reason.failure.code, "UNKNOWN");
	assert.match(finish.reason.failure.message, /ended without a finish chunk/);
	assert.deepEqual(unfinished.failover.getStatus().health, []);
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

test("edge: the fallback chain is frozen for one request and refreshed for the next", async () => {
	const cfg = { value: { ...BASE, failoverChain: [P2] } };
	const h = harness({ readConfig: () => cfg.value });
	async function* mutateThenFail() {
		yield { type: "block-start" };
		cfg.value = { ...BASE, failoverChain: [P3] };
		throw quotaError("after mutation");
	}
	await h.run(requestOf("p1", "m1", { sessionId: "frozen-1" }), { stream: mutateThenFail() });
	assert.deepEqual(routes(h), ["p2/m2"], "the chain frozen before dispatch is not re-ranked");

	await h.run(requestOf("p1", "m1", { sessionId: "frozen-2" }), { throw: quotaError() });
	assert.deepEqual(routes(h), ["p2/m2", "p3/m3"], "the next request sees the new chain");
});

test("edge: auto discovery is cached, skips failed model lists and accepts object ids", async () => {
	const h = harness({
		config: { failoverEnabled: true, failoverProactive: false },
		providers: ["a", "b", "c"],
		listModels(provider) {
			if (provider === "b") throw new Error("models unavailable");
			return provider === "a" ? ["ma"] : ["mc"];
		}
	});
	await h.run(requestOf("p1", "m1", { sessionId: "discover-1" }), { throw: quotaError() });
	assert.equal(h.calls[0].provider, "a");
	assert.equal(h.calls[0].model, "ma");
	assert.equal(h.counters.listProviders, 1);
	assert.equal(h.counters.listModels, 3);
	assert.equal(h.failover.getStatus().auto, true);
	assert.deepEqual(h.failover.getStatus().chain.map((route) => route.provider + "/" + route.model), ["a/ma", "c/mc"]);

	await h.run(requestOf("p1", "m1", { sessionId: "discover-2" }), { throw: quotaError() });
	assert.equal(h.counters.listProviders, 1, "discovery is cached for 30 seconds");

	h.state.clock += 31_000;
	await h.run(requestOf("p1", "m1", { sessionId: "discover-3" }), { throw: quotaError() });
	assert.equal(h.counters.listProviders, 2, "the discovery cache expires after 30 seconds");

	const objects = harness({
		config: { failoverEnabled: true, failoverProactive: false },
		providers: [{ id: "a" }],
		models: { a: [{ id: "ma" }] }
	});
	await objects.run(requestOf("p1", "m1", { sessionId: "object-ids" }), { throw: quotaError() });
	assert.equal(objects.calls[0].provider, "a");
	assert.equal(objects.calls[0].model, "ma");
});

test("edge: the default chain is used when discovery is unavailable", async () => {
	const h = harness({
		config: { failoverEnabled: true, failoverProactive: false },
		listProviders: "throw"
	});
	await h.run(requestOf(), { throw: quotaError() });
	assert.equal(h.calls[0].provider, "opencode-go");
	assert.equal(h.calls[0].model, "deepseek-v4.1-flash");
	// The default chain lists two zai-coding-cn models on one subscription:
	// only the first (best ranked) of them survives the usage-identity dedupe.
	assert.deepEqual(h.failover.getStatus().chain.map((route) => route.provider + "/" + route.model), [
		"opencode-go/deepseek-v4.1-flash",
		"command-code/deepseek/deepseek-v4.1-flash",
		"zai-coding-cn/glm-5.3-flash"
	]);
	assert.deepEqual(h.failover.getStatus().chain.map((route) => route.usage), ["opencode-go", "command-code", "glm"]);
	assert.equal(DEFAULT_FAILOVER_CHAIN.length, 4, "the built-in chain still lists both zai models");
});

test("edge: explicit routes can carry a usage alias and custom aliases gate proactive switching", async () => {
	const h = harness({ config: { ...BASE, failoverChain: [{ provider: "p2", model: "m2", usage: "acct" }] } });
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	const status = h.failover.getStatus();
	assert.equal(status.auto, false);
	assert.equal(status.balancePolicy, "never");
	assert.deepEqual(status.chain, [{ provider: "p2", model: "m2", usage: "acct" }]);

	const aliased = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2], failoverUsageAliases: { p1: "acct1" } },
		snapshot: snapshotOf([{ id: "acct1", status: "ok", windows: [windowOf(100)] }])
	});
	await aliased.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(routes(aliased), ["p2/m2"], "a custom alias maps the model provider to its usage account");
	assert.equal(aliased.failover.getStatus().lastDecision.reason, "proactive");
});

test("edge: the balance policy selects a blocked route with credit", async () => {
	const h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2], failoverBalancePolicy: "when-all-blocked" },
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(100)] },
			{ id: "p2", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }
		])
	});
	const chunks = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "should-not-run" }] });
	assert.deepEqual(routes(h), ["p2/m2"]);
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
	const decision = h.failover.getStatus().lastDecision;
	assert.equal(decision.reason, "balance");
	assert.equal(decision.balance, true);
	assert.deepEqual(decision.from, { provider: "p1", model: "m1" });
	assert.deepEqual(decision.to, { provider: "p2", model: "m2" });
	assert.equal(h.failover.getStatus().active[0].reason, "balance");
});

test("edge: an active balance route is revalidated on every request", async () => {
	const h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2], failoverBalancePolicy: "when-all-blocked" },
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(100)] },
			{ id: "p2", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }
		])
	});
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "first" }] });
	assert.deepEqual(routes(h), ["p2/m2"]);

	const sticky = await h.run(requestOf("p2", "m2"), { chunks: [{ type: "text-delta", text: "balance-again" }] });
	assert.match(JSON.stringify(sticky), /balance-again/);
	assert.equal(h.calls.length, 1, "a still-funded balance route stays sticky");
	assert.equal(h.failover.getStatus().active[0].reason, "balance");

	h.setSnapshot(snapshotOf([
		{ id: "p1", status: "ok", windows: [windowOf(100)] },
		{ id: "p2", status: "ok", windows: [windowOf(100)], balance: { amount: 0 } }
	]));
	const spent = await h.run(requestOf("p2", "m2"), { chunks: [{ type: "text-delta", text: "core-passthrough" }] });
	assert.match(JSON.stringify(spent), /core-passthrough/);
	assert.equal(h.calls.length, 1, "a spent balance route is not dispatched again");
	assert.equal(h.failover.getStatus().active[0].reason, "exhausted");
});

test("edge: balance routes exclude GLM and opencode-go unless extra usage is enabled", async () => {
	const opencode = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [{ provider: "opencode-go", model: "m2" }], failoverBalancePolicy: "when-all-blocked" },
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(100)] },
			{ id: "opencode-go", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }
		])
	});
	await opencode.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(opencode), []);
	assert.equal(opencode.failover.getStatus().lastDecision, null);

	const extra = harness({
		config: {
			...BASE,
			failoverProactive: true,
			failoverChain: [{ provider: "opencode-go", model: "m2" }],
			failoverBalancePolicy: "when-all-blocked",
			failoverOpencodeExtraUsage: true
		},
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(100)] },
			{ id: "opencode-go", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }
		])
	});
	await extra.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(extra), ["opencode-go/m2"]);
	assert.equal(extra.failover.getStatus().lastDecision.balance, true);

	const glm = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [{ provider: "zai-coding-cn", model: "glm-5.4" }], failoverBalancePolicy: "when-all-blocked" },
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(100)] },
			{ id: "glm", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }
		])
	});
	await glm.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(glm), [], "GLM balance is never a fallback");

	for (const amount of [0, -5, "10", Number.NaN, undefined]) {
		const h = harness({
			config: { ...BASE, failoverProactive: true, failoverChain: [P2], failoverBalancePolicy: "when-all-blocked" },
			snapshot: snapshotOf([
				{ id: "p1", status: "ok", windows: [windowOf(100)] },
				{ id: "p2", status: "ok", windows: [windowOf(100)], balance: { amount } }
			])
		});
		await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
		assert.deepEqual(routes(h), [], "balance amount " + String(amount) + " is not usable");
	}
});

test("edge: balance routes bypass a quota block but never an invalid credential", async () => {
	function balanceHarness(code) {
		let p2Calls = 0;
		return harness({
			config: {
				...BASE,
				failoverProactive: true,
				failoverCooldownMs: 60_000,
				failoverAuthCooldownMs: 60_000,
				failoverChain: [P2],
				failoverBalancePolicy: "when-all-blocked"
			},
			snapshot: snapshotOf([
				{ id: "p1", status: "ok", windows: [windowOf(100)] },
				{ id: "p2", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }
			]),
			planFor(request) {
				if (request.provider === "p2" && request.model === "m2") {
					p2Calls += 1;
					if (p2Calls === 1) return { throw: codedError(code, "p2 " + code) };
					return { chunks: [{ type: "text-delta", text: "p2-recovered" }] };
				}
				return { chunks: [{ type: "text-delta", text: "core" }] };
			}
		});
	}

	const quota = balanceHarness("QUOTA");
	await quota.run(requestOf(), { chunks: [{ type: "text-delta", text: "should-not-run" }] });
	assert.deepEqual(routes(quota), ["p2/m2"]);
	assert.equal(quota.failover.getStatus().health[0].code, "QUOTA");
	const quotaRetry = await quota.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(quota), ["p2/m2", "p2/m2"], "a QUOTA health block is bypassed by a funded balance route");
	assert.match(JSON.stringify(quotaRetry), /p2-recovered/);

	const auth = balanceHarness("INVALID_CREDENTIAL");
	await auth.run(requestOf(), { chunks: [{ type: "text-delta", text: "should-not-run" }] });
	assert.deepEqual(routes(auth), ["p2/m2"]);
	assert.equal(auth.failover.getStatus().health[0].code, "INVALID_CREDENTIAL");
	const authRetry = await auth.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(auth), ["p2/m2"], "an invalid credential is never bypassed by balance");
	assert.match(JSON.stringify(authRetry), /core/);
});

test("edge: a stale usage snapshot triggers a throttled background refresh", async () => {
	let refreshes = 0;
	const h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2], failoverRefreshMinIntervalMs: 60_000 },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(50)] }]),
		refreshUsage() {
			refreshes += 1;
			return Promise.resolve();
		}
	});
	h.state.clock = T0 + 11 * 60_000;
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(refreshes, 1, "a stale snapshot triggers one background refresh");
	h.state.clock += 1_000;
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(refreshes, 1, "the refresh interval throttles a second call");
	h.state.clock += 60_001;
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(refreshes, 2, "the refresh interval expires");

	const disabled = harness({
		config: { ...BASE, failoverProactive: false },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(50)] }]),
		refreshUsage() {
			refreshes += 1;
			return Promise.resolve();
		}
	});
	disabled.state.clock = T0 + 11 * 60_000;
	await disabled.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(refreshes, 2, "proactive refresh is off with proactive switching");

	const failing = harness({
		config: { ...BASE, failoverProactive: true },
		refreshUsage() {
			throw new Error("refresh boom");
		}
	});
	failing.state.clock = T0 + 11 * 60_000;
	await failing.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(failing.failover.getStatus().lastError.message, "refresh boom");

	const rejecting = harness({
		config: { ...BASE, failoverProactive: true },
		refreshUsage() {
			return Promise.reject(new Error("async boom"));
		}
	});
	rejecting.state.clock = T0 + 11 * 60_000;
	await rejecting.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	await new Promise((resolve) => setTimeout(resolve, 20));
	assert.equal(rejecting.failover.getStatus().lastError.message, "async boom");
});

test("edge: a broken config reader falls back to defaults and install survives a missing bus", async () => {
	const h = harness({
		readConfig() {
			throw new Error("bad config");
		}
	});
	assert.equal(h.failover.getStatus().enabled, true);
	const chunks = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.match(JSON.stringify(chunks), /primary/);
	h.failover.dispose();
	h.failover.dispose();
	assert.equal(h.failover.getStatus().enabled, true);

	const bare = installFailover({ logger: { warn() {} } }, { readConfig: () => ({}), now: () => T0 });
	assert.equal(bare.getStatus().enabled, true);
	assert.deepEqual(bare.getStatus().chain, []);
	assert.equal(await bare.refresh(), null);
	bare.dispose();
	bare.dispose();
});

test("edge: the current provider marker reports the usage alias for a foreground route", async () => {
	const h = harness({ config: BASE });
	await h.run(
		{ provider: "zai-coding-cn", model: "glm-5.4", sessionId: "marker", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary" }] }
	);
	assert.deepEqual(h.failover.getStatus().current, {
		provider: "zai-coding-cn",
		model: "glm-5.4",
		usage: "glm",
		at: new Date(T0).toISOString()
	});

	await h.run(
		{ provider: "p1", model: "m1", sessionId: "marker", purpose: "session-title", messages: [] },
		{ throw: quotaError() }
	);
	assert.equal(h.failover.getStatus().current.provider, "zai-coding-cn", "a background switch does not move the marker");
});

test("edge: a transient model-info failure is retried after the retry TTL", async () => {
	let available = false;
	let resolutions = 0;
	const h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2, P3] },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }]),
		resolveModelInfo(provider) {
			resolutions += 1;
			if (provider === "p2" && available) return { inputModalities: ["text"] };
			return null;
		}
	});
	const first = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.match(JSON.stringify(first), /core/, "with no selectable candidate the core stream is used");
	assert.equal(h.calls.length, 0);
	assert.equal(h.failover.getStatus().lastDecision, null);
	const resolvedOnce = resolutions;

	available = true;
	h.state.clock += MODEL_INFO_RETRY_MS + 1;
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(h), ["p2/m2"], "the retried resolution makes the fallback selectable");
	assert.ok(resolutions > resolvedOnce, "the stale negative entry was resolved again");
});

test("edge: a positive model-info entry expires and is resolved again", async () => {
	let available = true;
	let resolutions = 0;
	const h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2, P3] },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }]),
		resolveModelInfo(provider) {
			resolutions += 1;
			if (provider === "p2" && available) return { inputModalities: ["text"] };
			return null;
		}
	});
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(h), ["p2/m2"]);
	const resolvedOnce = resolutions;
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.deepEqual(routes(h), ["p2/m2", "p2/m2"]);
	assert.equal(resolutions, resolvedOnce, "a fresh positive entry is reused without resolving");

	available = false;
	h.state.clock += MODEL_INFO_TTL_MS + 1;
	const third = await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "core" }] });
	assert.match(JSON.stringify(third), /core/, "an expired positive entry is not trusted");
	assert.deepEqual(routes(h), ["p2/m2", "p2/m2"]);
	assert.ok(resolutions > resolvedOnce, "the expired positive entry was resolved again");
});

test("edge: a forced core request clears stale health after a success", async () => {
	const h = harness({
		config: { ...BASE, failoverChain: [P2] },
		plans: new Map([[routeKey(P2), { throw: quotaError("p2 down") }]])
	});
	await h.run(requestOf("p1", "m1", { sessionId: "forced-success" }), { throw: quotaError("p1 down") });
	assert.deepEqual(
		h.failover.getStatus().health.map((entry) => entry.provider).sort(),
		["p1", "p2"],
		"both routes are blocked"
	);
	const chunks = await h.run(
		requestOf("p1", "m1", { sessionId: "forced-success" }),
		{ chunks: [{ type: "text-delta", text: "recovered" }] }
	);
	assert.match(JSON.stringify(chunks), /recovered/, "the core stream is used when nothing is selectable");
	assert.deepEqual(
		h.failover.getStatus().health.map((entry) => entry.provider),
		["p2"],
		"a successful forced request clears the stale primary block"
	);
	assert.equal(h.calls.length, 1, "the forced request is not dispatched again");
});

test("edge: a forced core request failure is attributed to the resolved provider", async () => {
	const h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2] },
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(100)] },
			{ id: "p2", status: "ok", windows: [windowOf(100)] }
		])
	});
	const chunks = await h.run(requestOf(), { finish: quotaFinish("forced") });
	assert.equal(chunks.at(-1)?.type, "finish");
	const health = h.failover.getStatus().health;
	assert.equal(health.length, 1, "the forced failure is recorded without an agent listener");
	assert.equal(health[0].provider, "p1");
	assert.equal(health[0].code, "QUOTA");
	assert.equal(health[0].strikes, 1);
	assert.equal(h.calls.length, 0);
});

test("edge: an explicit chain is used in order and a duplicate primary is not retried", async () => {
	const duplicate = harness({
		config: { ...BASE, failoverChain: [{ provider: "p1", model: "m1" }, P2] }
	});
	await duplicate.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(duplicate), ["p2/m2"], "the primary is never retried through the chain");

	const ordered = harness({
		config: { ...BASE, failoverChain: [P3, P2] },
		plans: new Map([
			["p3::m3", { throw: codedError("QUOTA", "p3 down") }],
			["p2::m2", { chunks: [{ type: "text-delta", text: "p2-ok" }] }]
		])
	});
	const chunks = await ordered.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(ordered), ["p3/m3", "p2/m2"]);
	assert.match(JSON.stringify(chunks), /p2-ok/);
});

test("edge: hot config changes apply to the next request", async () => {
	const h = harness({ config: { ...BASE, failoverProactive: false } });
	await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(h), ["p2/m2"]);

	h.config.value = { failoverEnabled: false, failoverChain: [P2, P3] };
	await assert.rejects(h.run(requestOf(), { throw: quotaError("disabled") }), /disabled/);
	assert.deepEqual(routes(h), ["p2/m2"], "the disabled engine passes the error through");
	assert.equal(h.failover.getStatus().enabled, false);

	h.config.value = { ...BASE };
	await h.run(requestOf("p1", "m1", { sessionId: "hot" }), { throw: quotaError() });
	assert.deepEqual(routes(h), ["p2/m2", "p2/m2"]);
	assert.equal(h.failover.getStatus().enabled, true);
});

test("edge: real DSH authentication failure codes are in the default switch set", () => {
	for (const code of ["AUTH", "MISSING_CREDENTIAL", "INVALID_CREDENTIAL", "ACCOUNT_SIGN_IN_REQUIRED", "ACCOUNT_TOKEN_INVALID"]) {
		assert.equal(FAILOVER_DEFAULTS.onCodes.includes(code), true, code + " is a default switch code");
		assert.equal(AUTH_FAILURE_CODES.includes(code), true, code + " belongs to the auth family");
		assert.equal(isAuthFailureCode(code), true);
		assert.equal(isAuthFailureCode(code.toLowerCase()), true, "codes are normalized to upper case");
	}
	assert.equal(isAuthFailureCode("QUOTA"), false);
	assert.equal(isAuthFailureCode("ACCOUNT_QUOTA"), false);
	assert.equal(isAuthFailureCode(undefined), false);
});

const AUTH_BLOCK = new Date(T0 + FAILOVER_DEFAULTS.authCooldownMs).toISOString();

test("edge: an AUTH failure switches by default, gets the auth reason and a 30 minute cooldown", async () => {
	assert.equal(FAILOVER_DEFAULTS.authCooldownMs, 30 * 60_000);
	const h = harness({ config: BASE });
	await h.run(requestOf(), { throw: codedError("AUTH", "401 from the provider") });
	assert.deepEqual(routes(h), ["p2/m2"], "AUTH is a default switch code");
	assert.equal(h.failover.getStatus().lastDecision.reason, "auth");
	const entry = h.failover.getStatus().health[0];
	assert.equal(entry.provider, "p1");
	assert.equal(entry.code, "AUTH");
	assert.equal(entry.blockedUntil, AUTH_BLOCK);
});

test("edge: missing and first-party account credential codes switch by default", async () => {
	for (const code of ["MISSING_CREDENTIAL", "ACCOUNT_SIGN_IN_REQUIRED", "ACCOUNT_TOKEN_INVALID"]) {
		const h = harness({ config: BASE });
		await h.run(requestOf(), { throw: codedError(code, "credential problem") });
		assert.deepEqual(routes(h), ["p2/m2"], code + " switches to the fallback");
		assert.equal(h.failover.getStatus().lastDecision.reason, "auth");
		const entry = h.failover.getStatus().health[0];
		assert.equal(entry.code, code);
		assert.equal(entry.blockedUntil, AUTH_BLOCK, code + " uses the auth cooldown");
	}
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

// ── F-M1: the automatic chain holds at most one route per subscription ──────

test("edge: the automatic chain dedupes by subscription before it truncates", () => {
	const routes = [
		{ provider: "zai", model: "glm-5.3-flash" },
		{ provider: "zai", model: "glm-5.4" },
		{ provider: "zai-coding-cn", model: "glm-5.4" },
		{ provider: "bigmodel", model: "glm-4.7" },
		{ provider: "p4", model: "other-x" },
		{ provider: "p5", model: "other-y" },
		{ provider: "p6", model: "other-z" },
		{ provider: "p7", model: "other-w", usage: "shared-plan" },
		{ provider: "p8", model: "other-v", usage: "shared-plan" }
	];
	const chain = autoChainFor(routes, { provider: "p1", model: "m1" });
	assert.equal(chain.length, 4, "the chain is still capped at four routes");
	assert.deepEqual(
		chain.map((route) => route.provider),
		["zai", "p4", "p5", "p6"],
		"one slot per subscription, filled in rank order"
	);
	const shared = autoChainFor(routes.slice(7), { provider: "p1", model: "m1" });
	assert.deepEqual(shared, [{ provider: "p7", model: "other-w" }], "an explicit usage id collapses aliases too");
	const pinned = normalizeFailoverConfig({
		failoverChain: [{ provider: "zai", model: "glm-5.3-flash" }, { provider: "zai", model: "glm-5.4" }]
	});
	assert.equal(pinned.chain.length, 2, "a chain the user pinned is never re-deduplicated");
});

test("edge: discovery never fills the chain with one subscription twice", async () => {
	const h = harness({
		config: { failoverEnabled: true },
		providers: ["zai", "zai-coding-cn", "bigmodel", "p4", "p5", "p6"],
		models: {
			zai: ["glm-5.3-flash", "glm-5.4"],
			"zai-coding-cn": ["glm-5.4"],
			bigmodel: ["glm-4.7"],
			p4: ["other-x"],
			p5: ["other-y"],
			p6: ["other-z"]
		}
	});
	await h.run(requestOf(), { throw: quotaError() });
	const status = h.failover.getStatus();
	assert.equal(status.auto, true);
	assert.deepEqual(status.chain.map((route) => route.usage), ["glm", "p4", "p5", "p6"]);
	assert.deepEqual(routes(h), ["zai/glm-5.3-flash"]);
});

// ── F-M2: discovery and metadata lookups are bounded ─────────────────────────

test("edge: a hanging catalog discovery does not hang the request", async () => {
	const h = harness({
		config: { failoverEnabled: true },
		listProviders: () => new Promise(() => {}),
		install: { discoveryTimeoutMs: 10 }
	});
	const started = Date.now();
	await h.run(requestOf(), { throw: quotaError() });
	assert.ok(Date.now() - started < 2_000, "the request does not wait on the adapter");
	assert.deepEqual(routes(h), ["opencode-go/deepseek-v4.1-flash"], "the default chain is used");
	assert.deepEqual(
		h.failover.getStatus().chain.map((route) => route.provider + "/" + route.model),
		["opencode-go/deepseek-v4.1-flash", "command-code/deepseek/deepseek-v4.1-flash", "zai-coding-cn/glm-5.3-flash"],
		"the default chain is deduped by subscription"
	);
	assert.equal(h.counters.listProviders, 1);
	// The pending flag was released by the timeout: once the cached fallback
	// ages out, a later request starts a fresh discovery instead of waiting
	// on the hung one forever.
	h.state.clock += DISCOVERY_CACHE_MS + 1;
	await h.run(requestOf("p1", "m1", { sessionId: "retry" }), { throw: quotaError() });
	assert.equal(h.counters.listProviders, 2, "discovery is retried after the cache expires");
	h.failover.dispose();
});

test("edge: a late discovery answer is published without a second catalog walk", async () => {
	let release = null;
	const h = harness({
		config: { failoverEnabled: true },
		listProviders: () => new Promise((resolve) => {
			release = resolve;
		}),
		models: { p2: ["m2"] },
		install: { discoveryTimeoutMs: 5 }
	});
	await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(h), ["opencode-go/deepseek-v4.1-flash"], "the request ran on the default chain");
	release(["p2"]);
	await new Promise((resolve) => setImmediate(resolve));
	await h.run(requestOf("p1", "m1", { sessionId: "late" }), { throw: quotaError() });
	assert.equal(routes(h).at(-1), "p2/m2", "the next request uses the late answer");
	assert.deepEqual(h.failover.getStatus().chain.map((route) => route.provider), ["p2"]);
	assert.equal(h.counters.listProviders, 1, "the cached discovery is reused");
	h.failover.dispose();
});

test("edge: a hanging model metadata lookup does not hang the request", async () => {
	let lookups = 0;
	const h = harness({
		config: BASE,
		resolveModelInfo: () => {
			lookups += 1;
			return new Promise(() => {});
		},
		install: { modelInfoTimeoutMs: 5 }
	});
	const chunks = await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(h), ["p2/m2"]);
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
	assert.equal(lookups, 3, "one lookup per candidate");
	// The pending entry was released by the timeout, so the next request
	// retries the lookup instead of waiting on the hung one.
	await h.run(requestOf("p1", "m1", { sessionId: "meta" }), { throw: quotaError() });
	assert.equal(lookups, 6);
	h.failover.dispose();
});

test("edge: dispose releases in-flight waits so no request hangs", async () => {
	const discovery = harness({
		config: { failoverEnabled: true },
		listProviders: () => new Promise(() => {}),
		install: { discoveryTimeoutMs: 60_000 }
	});
	const pending = discovery.run(requestOf(), { throw: quotaError() });
	await new Promise((resolve) => setImmediate(resolve));
	discovery.failover.dispose();
	await pending;
	assert.deepEqual(routes(discovery), ["opencode-go/deepseek-v4.1-flash"], "the default chain completes the request");
	assert.equal(discovery.counters.listProviders, 1);
	assert.equal(discovery.failover.getStatus().persistence.enabled, false, "nothing is persisted after dispose");
	discovery.failover.dispose();

	let lookups = 0;
	const metadata = harness({
		config: BASE,
		resolveModelInfo: () => {
			lookups += 1;
			return new Promise(() => {});
		},
		install: { modelInfoTimeoutMs: 60_000 }
	});
	const waiting = metadata.run(requestOf(), { throw: quotaError() });
	await new Promise((resolve) => setImmediate(resolve));
	metadata.failover.dispose();
	await waiting;
	assert.deepEqual(routes(metadata), ["p2/m2"]);
	assert.equal(lookups, 3, "no further lookups are issued after dispose");
});

// ── F-M3: failoverAllowedProviders ────────────────────────────────────────────

test("edge: failoverAllowedProviders normalizes ids and drops unknown providers", () => {
	const known = ["opencode-go", "command-code", "zai-coding-cn", "glm"];
	const config = normalizeFailoverConfig({
		failoverAllowedProviders: [" Command-Code ", "GLM", "glm", 42, "", "nope", null]
	}, known);
	assert.deepEqual(config.allowedProviders, ["command-code", "glm"]);
	assert.deepEqual(
		normalizeFailoverConfig({ failoverAllowedProviders: "glm" }, known).allowedProviders,
		[],
		"a non-array keeps every provider allowed"
	);
	assert.deepEqual(
		normalizeFailoverConfig({ failoverAllowedProviders: ["ZZ-Provider"] }).allowedProviders,
		["zz-provider"],
		"without a host list the id is kept as written"
	);
	assert.deepEqual(normalizeFailoverConfig({}).allowedProviders, [], "the default allows every provider");
	assert.equal(providerAllowed({ provider: "p9" }, config), false);
	assert.equal(providerAllowed({ provider: "command-code" }, config), true);
	assert.equal(providerAllowed({ provider: "p9" }, normalizeFailoverConfig({})), true);
});

test("edge: a provider outside failoverAllowedProviders is never selected", async () => {
	// Configured chain: only the allowed entry is used; the route the user
	// selected is dispatched regardless of the list.
	const pinned = harness({ config: { ...BASE, failoverAllowedProviders: ["p3"] } });
	await pinned.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(pinned), ["p3/m3"]);
	assert.deepEqual(pinned.failover.getStatus().allowedProviders, ["p3"]);
	// Default chain, discovery unavailable.
	const defaults = harness({
		config: { failoverEnabled: true, failoverAllowedProviders: ["command-code"] },
		listProviders: "throw"
	});
	await defaults.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(defaults), ["command-code/deepseek/deepseek-v4.1-flash"]);
	assert.deepEqual(defaults.failover.getStatus().chain.map((route) => route.provider), ["command-code"]);
	// Discovered routes.
	const discovered = harness({
		config: { failoverEnabled: true, failoverAllowedProviders: ["p2"] },
		providers: ["p2", "p3"],
		models: { p2: ["m2"], p3: ["m3"] }
	});
	await discovered.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(discovered), ["p2/m2"]);
	assert.deepEqual(discovered.failover.getStatus().chain.map((route) => route.provider), ["p2"]);
	// A sticky fallback stops being used once it is no longer allowed.
	const sticky = harness({ config: { ...BASE, failoverAllowedProviders: ["p2"] } });
	await sticky.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(sticky), ["p2/m2"]);
	sticky.config.value = { ...BASE, failoverAllowedProviders: ["p3"] };
	await sticky.run(requestOf(), { throw: quotaError() });
	assert.equal(routes(sticky).at(-1), "p3/m3", "the disallowed sticky route is skipped");
});

// ── F-L6: an unhandled fallback error surfaces the primary's failure ─────────

test("edge: an unhandled fallback error surfaces the primary's original failure", async () => {
	const plans = new Map();
	plans.set("p2::m2", { throw: codedError("ECONNRESET", "fallback socket hang up") });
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

