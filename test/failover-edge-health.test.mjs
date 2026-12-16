// Health and failure edge cases for the transport failover engine: config
// normalization, proactive subscription checks, code matching, attempt
// budgets, sticky decisions, model-metadata TTLs, forced core requests and
// the authentication failure family with its longer cooldown.
//
// Sibling suites: failover-edge-stream.test.mjs covers stream visibility and
// replay; failover-edge-chain.test.mjs covers discovery, balance, allowlists.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	AUTH_FAILURE_CODES,
	FAILOVER_DEFAULTS,
	MAX_AUTH_COOLDOWN_MS,
	MAX_SAME_ROUTE_RETRIES,
	MODEL_INFO_RETRY_MS,
	MODEL_INFO_TTL_MS,
	installFailover,
	isAuthFailureCode,
	normalizeFailoverConfig,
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

test("edge: normalization clamps every numeric range and dedupes codes", () => {
	const config = normalizeFailoverConfig({
		failoverMaxAttempts: 2.9,
		failoverSwitchAtPercent: 0,
		failoverCooldownMs: -100,
		failoverAuthCooldownMs: 30 * 24 * 60 * 60_000,
		failoverProbeTtlMs: 60 * 60_000,
		failoverStrikeResetMs: -1,
		failoverUsageMaxAgeMs: 99 * 24 * 60 * 60_000,
		failoverRetrySameRoute: 9,
		failoverRetryDelayMs: -1,
		failoverRetryMaxDelayMs: 99 * 60_000,
		failoverUsageAliases: { "My-GW": "GLM" },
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
	assert.equal(config.retrySameRoute, MAX_SAME_ROUTE_RETRIES);
	assert.equal(MAX_SAME_ROUTE_RETRIES, 3);
	assert.equal(config.retryDelayMs, 0);
	assert.equal(config.retryMaxDelayMs, 5 * 60_000);
	assert.equal(config.usageAliases["my-gw"], "glm", "alias keys and values share the lower-case identity namespace");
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
	assert.deepEqual(
		syncDispatch.failover.getStatus().chain.map((route) => route.provider),
		["p3"],
		"a route that just entered cooldown leaves the published candidate chain"
	);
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
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100, T0 + 3_600_000)] }]),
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
