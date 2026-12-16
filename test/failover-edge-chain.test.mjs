// Chain and routing edge cases for the transport failover engine: automatic
// model discovery and its cache, per-request chain freezing, usage aliases,
// balance routing, deduplication by subscription, the provider allowlist and
// the bounded waits that keep a hanging adapter from hanging a request.
//
// Sibling suites: failover-edge-health.test.mjs covers cooldowns and the auth
// failure family; failover-edge-stream.test.mjs covers stream visibility.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	DEFAULT_FAILOVER_CHAIN,
	DISCOVERY_CACHE_MS,
	MODEL_INFO_TTL_MS,
	autoChainFor,
	installFailover,
	normalizeFailoverConfig,
	providerAllowed,
	routeKey,
	usageProviderFor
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
	if (plan.hang === true) {
		await new Promise(() => {});
		return;
	}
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
	assert.deepEqual(
		[h.failover.getStatus().next.provider, h.failover.getStatus().next.model],
		["c", "mc"],
		"the next target skips the route the live conversation is already on"
	);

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

test("edge: an explicit usage id resolves through the alias table", async () => {
	const h = harness({ config: { ...BASE, failoverChain: [{ provider: "p2", model: "m2", usage: "zai" }] } });
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(
		h.failover.getStatus().chain,
		[{ provider: "p2", model: "m2", usage: "glm" }],
		"an explicit usage id uses the same namespace as provider ids"
	);
});

test("edge: the context estimate counts CJK text near one token per character", async () => {
	const h = harness({
		config: { ...BASE, failoverChain: [P2] },
		resolveModelInfo: (provider) => provider === "p2"
			? { inputModalities: ["text"], context: { contextWindow: 6_000 } }
			: { inputModalities: ["text"], context: { contextWindow: 200_000 } }
	});
	const request = requestOf("p1", "m1", {
		messages: [{ role: "user", content: [{ type: "text", text: "中".repeat(4_000) }] }]
	});
	const chunks = await h.run(request, { throw: quotaError("primary down") });
	assert.deepEqual(routes(h), [], "the 6000-token candidate cannot hold the CJK prompt plus output reserve");
	assert.equal(chunks.at(-1).reason.failure.code, "QUOTA");
});

test("edge: slow model-info resolution is cached from its completion time", async () => {
	let p2Resolutions = 0;
	let h = null;
	h = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [P2] },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100, T0 + 3_600_000)] }]),
		resolveModelInfo(provider) {
			if (provider !== "p2") return { inputModalities: ["text"], context: { contextWindow: 200_000 } };
			p2Resolutions += 1;
			// An adapter answer slower than the metadata TTL.
			h.state.clock += MODEL_INFO_TTL_MS + 1;
			return { inputModalities: ["text"], context: { contextWindow: 200_000 } };
		}
	});
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(p2Resolutions, 1);
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(p2Resolutions, 1, "the positive entry is fresh from the time it resolved");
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
		["zai-coding-cn", "p4", "p5", "p6"],
		"one slot per subscription, filled in rank order"
	);
	assert.equal(chain[0].model, "glm-5.4", "the subscription contributes its best-ranked model, not its first catalog entry");
	const shared = autoChainFor(routes.slice(7), { provider: "p1", model: "m1" });
	assert.deepEqual(shared, [{ provider: "p7", model: "other-w" }], "an explicit usage id collapses aliases too");
	const pinned = normalizeFailoverConfig({
		failoverChain: [{ provider: "zai", model: "glm-5.3-flash" }, { provider: "zai", model: "glm-5.4" }]
	});
	assert.equal(pinned.chain.length, 2, "a chain the user pinned is never re-deduplicated");
});

test("edge: a subscription contributes its best-ranked model, not its first catalog entry", () => {
	// Real catalogs list dozens of models per gateway, in no affinity order: a
	// first-entry-wins dedupe used to hide the exact model match behind them.
	const routes = [
		{ provider: "gateway", model: "claude-sonnet-5-5" },
		{ provider: "gateway", model: "deepseek-v4.1-flash" },
		{ provider: "other", model: "glm-5.3-flash" }
	];
	const chain = autoChainFor(routes, { provider: "opencode-go", model: "deepseek-v4.1-flash" });
	assert.deepEqual(chain, [
		{ provider: "gateway", model: "deepseek-v4.1-flash" },
		{ provider: "other", model: "glm-5.3-flash" }
	]);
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
	assert.deepEqual(routes(h), ["zai-coding-cn/glm-5.4"]);
});

test("edge: Kimi Code and MiniMax routes gate on their own plan and never repeat a subscription", async () => {
	// DSH's catalog names kimi-coding, minimax and minimax-cn. The two MiniMax
	// routes drain one plan, so automatic discovery keeps only the best-ranked
	// one of them (ties go to provider priority, as with zai / zai-coding-cn /
	// bigmodel), and Kimi Code ranks ahead of MiniMax.
	const h = harness({
		config: { failoverEnabled: true },
		providers: ["minimax-cn", "kimi-coding", "minimax", "p4"],
		models: {
			"minimax-cn": ["MiniMax-M2"],
			"kimi-coding": ["kimi-k2.7-code"],
			minimax: ["MiniMax-M2.5"],
			p4: ["other-x"]
		}
	});
	await h.run(requestOf(), { throw: quotaError() });
	const status = h.failover.getStatus();
	assert.deepEqual(status.chain.map((route) => route.provider + "/" + route.model), [
		"kimi-coding/kimi-k2.7-code",
		"minimax/MiniMax-M2.5",
		"p4/other-x"
	]);
	assert.deepEqual(status.chain.map((route) => route.usage), ["kimi", "minimax", "p4"]);
	// The first candidate answered, so the request never went further.
	assert.deepEqual(routes(h), ["kimi-coding/kimi-k2.7-code"]);
});

test("edge: the two new vendors' routes map to their own usage card", () => {
	assert.equal(usageProviderFor("kimi-coding"), "kimi");
	assert.equal(usageProviderFor("kimi"), "kimi");
	assert.equal(usageProviderFor("minimax"), "minimax");
	assert.equal(usageProviderFor("minimax-cn"), "minimax", "both MiniMax hosts drain one plan");
	assert.equal(usageProviderFor("some-other-provider"), "some-other-provider", "an unknown provider is its own usage id");
	assert.equal(usageProviderFor("constructor"), "constructor", "an inherited member is not an alias");
	assert.equal(usageProviderFor(""), "");
	assert.equal(usageProviderFor(42), "");
});

test("edge: a candidate is probed before switching and a cached answer is reused", async () => {
	const h = harness({ config: BASE, install: { probeCandidates: true } });
	const probeCalls = () => h.calls.filter((call) => call.request?.purpose === "failover-probe");
	const realCalls = () => h.calls.filter((call) => call.request?.purpose !== "failover-probe");
	await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(probeCalls().map((call) => call.provider), ["p2"], "the candidate is probed once before it is used");
	assert.equal(probeCalls()[0].request.purpose, "failover-probe");
	assert.equal(probeCalls()[0].request.maxTokens, 1, "the probe asks for one token");
	assert.equal(probeCalls()[0].request[INTERNAL], true, "the probe is marked internal so failover does not recurse");
	assert.equal(probeCalls()[0].request.sessionId, undefined, "the probe carries no session id");
	assert.equal(probeCalls()[0].request.tools, undefined, "the probe carries no caller tool declarations");
	assert.equal(probeCalls()[0].request.toolHistory, undefined, "and no caller tool history");
	assert.equal(probeCalls()[0].request.system, undefined, "and no caller system prompt");
	assert.deepEqual(
		probeCalls()[0].request.messages.map((message) => message.id),
		["failover-probe"],
		"the probe sends only its own ping message"
	);
	assert.deepEqual(realCalls().map((call) => call.provider), ["p2"], "the probed candidate then serves the request");

	const before = h.calls.length;
	await h.run(requestOf("p1", "m1", { sessionId: "probe-cache" }), { throw: quotaError() });
	assert.equal(
		h.calls.slice(before).filter((call) => call.request?.purpose === "failover-probe").length,
		0,
		"a fresh positive answer is reused instead of probing again"
	);

	h.state.clock += 5 * 60_000 + 1;
	const afterExpiry = h.calls.length;
	await h.run(requestOf("p1", "m1", { sessionId: "probe-expired" }), { throw: quotaError() });
	assert.equal(
		h.calls.slice(afterExpiry).filter((call) => call.request?.purpose === "failover-probe").length,
		1,
		"an expired answer is probed again"
	);
});

test("edge: a failed probe skips the candidate and records its health", async () => {
	const h = harness({
		config: BASE,
		install: { probeCandidates: true },
		planFor: (request) => request.purpose === "failover-probe" && request.provider === "p2"
			? { finish: failureFinish("QUOTA", "probe quota") }
			: undefined
	});
	const chunks = await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(
		h.calls.filter((call) => call.request?.purpose === "failover-probe").map((call) => call.provider),
		["p2", "p3"],
		"after the first probe fails, the next candidate is probed too"
	);
	assert.deepEqual(
		h.calls.filter((call) => call.request?.purpose !== "failover-probe").map((call) => call.provider),
		["p3"],
		"the candidate whose probe failed is never used for the real request"
	);
	assert.match(JSON.stringify(chunks), /fallback:p3\/m3/);
	assert.ok(
		h.failover.getStatus().health.some((entry) => entry.provider === "p2"),
		"the failed probe is recorded as health evidence"
	);
});

test("edge: a hanging probe times out without blocking the real switch", async () => {
	const h = harness({
		config: BASE,
		install: { probeCandidates: true, probeTimeoutMs: 5 },
		planFor: (request) => request.purpose === "failover-probe" ? { hang: true } : undefined
	});
	const chunks = await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(h.calls.map((call) => call.provider), ["p2", "p2"], "the probe times out, then the real request runs");
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
	assert.deepEqual(
		h.failover.getStatus().health.map((entry) => entry.provider),
		["p1"],
		"a timeout is unknown, not a provider failure: only the primary's quota is recorded"
	);
});

test("edge: probe verdicts across several models stay conservative", async () => {
	const cases = [
		{ model: "deepseek/deepseek-v4.1-flash", probe: {}, real: "commandcode", health: false },
		{ model: "zai-org/GLM-5.4", probe: { finish: failureFinish("QUOTA", "quota") }, real: "p3", health: true },
		{ model: "moonshotai/Kimi-K3.1-Pro", probe: { finish: failureFinish("EMPTY_RESPONSE", "empty") }, real: "p3", health: false },
		{ model: "meta/muse-ember-1.1:free", probe: { finish: failureFinish("INVALID_REQUEST", "bad probe") }, real: "p3", health: false },
		{ model: "Qwen/Qwen4-Max", probe: { finish: failureFinish("RATE_LIMIT", "429") }, real: "p3", health: true },
		{ model: "google/gemini-4-carbon", probe: { finish: failureFinish("AUTH", "401") }, real: "p3", health: true },
		{ model: "MiniMaxAI/MiniMax-M3", probe: { finish: failureFinish("NO_ADAPTER", "no adapter") }, real: "p3", health: false },
		{ model: "claude-sonnet-5-5", probe: { finish: failureFinish("SERVER", "500") }, real: "p3", health: true },
		{ model: "gpt-6.3-astra", probe: { finish: failureFinish("TIMEOUT", "timeout") }, real: "p3", health: true },
		{ model: "xiaomi/mimo-v2.6-flash", probe: { finish: failureFinish("UNKNOWN_MODEL", "missing") }, real: "p3", health: false },
		{ model: "stealth/crux-alpha:free", probe: {}, real: "commandcode", health: false },
		{ model: "tencent/hy4-flash", probe: { finish: failureFinish("UNSUPPORTED_CONTENT", "unsupported") }, real: "p3", health: false }
	];
	for (const entry of cases) {
		const h = harness({
			config: { ...BASE, failoverChain: [{ provider: "commandcode", model: entry.model }, P3] },
			install: { probeCandidates: true },
			planFor: (request) => request.purpose === "failover-probe" && request.provider === "commandcode"
				? entry.probe
				: undefined
		});
		await h.run(requestOf(), { throw: quotaError() });
		const probes = h.calls.filter((call) => call.request?.purpose === "failover-probe");
		const real = h.calls.filter((call) => call.request?.purpose !== "failover-probe");
		assert.equal(probes[0]?.model, entry.model, entry.model + " is probed first");
		assert.equal(real[0]?.provider, entry.real, entry.model + " uses the expected route");
		assert.equal(
			h.failover.getStatus().health.some((record) => record.provider === "command-code"),
			entry.health,
			entry.model + " health verdict"
		);
	}

	const off = harness({ config: BASE });
	await off.run(requestOf(), { throw: quotaError() });
	assert.equal(
		off.calls.filter((call) => call.request?.purpose === "failover-probe").length,
		0,
		"probing is opt-in"
	);
});

test("edge: a probe passes only after a terminal answer, not after the first chunk", async () => {
	const h = harness({
		config: BASE,
		install: { probeCandidates: true },
		planFor: (request) => request.purpose === "failover-probe" && request.provider === "p2"
			? {
				chunks: [{ type: "text-delta", text: "partial" }],
				finish: failureFinish("SERVER", "probe died mid-stream")
			}
			: undefined
	});
	await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(
		h.calls.filter((call) => call.request?.purpose === "failover-probe").map((call) => call.provider),
		["p2", "p3"],
		"a probe that errors after its first chunk still fails"
	);
	assert.equal(
		h.calls.filter((call) => call.request?.purpose !== "failover-probe")[0]?.provider,
		"p3",
		"the route whose probe never finished is not used"
	);
});

test("edge: a probe stream without a finish is inconclusive, not a provider failure", async () => {
	const h = harness({
		config: BASE,
		install: { probeCandidates: true },
		planFor: (request) => request.purpose === "failover-probe" && request.provider === "p2"
			? { chunks: [{ type: "text-delta", text: "partial" }], noFinish: true }
			: undefined
	});
	await h.run(requestOf(), { throw: quotaError() });
	assert.equal(
		h.calls.filter((call) => call.request?.purpose !== "failover-probe")[0]?.provider,
		"p2",
		"an inconclusive probe does not block the route"
	);
	assert.deepEqual(
		h.failover.getStatus().health.map((entry) => entry.provider),
		["p1"],
		"only the primary's quota is recorded; the inconclusive probe writes no health"
	);
});

test("edge: when every candidate probe fails, no untested route serves the request", async () => {
	const h = harness({
		config: BASE,
		install: { probeCandidates: true },
		planFor: (request) => request.purpose === "failover-probe"
			? { finish: failureFinish("QUOTA", "probe quota") }
			: undefined
	});
	const chunks = await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(
		h.calls.filter((call) => call.request?.purpose === "failover-probe").map((call) => call.provider),
		["p2", "p3"],
		"every candidate is probed"
	);
	assert.equal(
		h.calls.filter((call) => call.request?.purpose !== "failover-probe").length,
		0,
		"no candidate is dispatched without a passing probe"
	);
	assert.equal(chunks.at(-1)?.type, "finish", "the request ends with the last real failure");
});

test("edge: resetting health forgets negative probe verdicts", async () => {
	let failP2Probe = true;
	const h = harness({
		config: BASE,
		install: { probeCandidates: true },
		planFor: (request) => request.purpose === "failover-probe" && request.provider === "p2" && failP2Probe
			? { finish: failureFinish("QUOTA", "probe quota") }
			: undefined
	});
	await h.run(requestOf(), { throw: quotaError() });
	assert.equal(
		h.calls.filter((call) => call.request?.purpose !== "failover-probe").at(-1)?.provider,
		"p3",
		"the failed probe sends the first request to the next candidate"
	);

	failP2Probe = false;
	h.failover.resetHealth();
	const before = h.calls.length;
	await h.run(requestOf("p1", "m1", { sessionId: "probe-reset" }), { throw: quotaError() });
	assert.deepEqual(
		h.calls.slice(before).filter((call) => call.request?.purpose === "failover-probe").map((call) => call.provider),
		["p2"],
		"a reset health retests the route instead of trusting the negative probe cache"
	);
	assert.equal(
		h.calls.slice(before).filter((call) => call.request?.purpose !== "failover-probe")[0]?.provider,
		"p2",
		"the retested route serves the request"
	);
});

test("edge: a free model's usage limit blocks the route, not the subscription", async () => {
	for (const code of ["RATE_LIMIT", "QUOTA"]) {
		const h = harness({
			config: { failoverEnabled: true, failoverProactive: false, failoverRetrySameRoute: 0 },
			providers: ["p2"],
			models: { p2: ["m-free:free", "m-paid"] },
			planFor: (request) => request.model === "m-free:free"
				? { finish: failureFinish(code, "free limit") }
				: undefined
		});
		await h.run(requestOf("p1", "m1", { sessionId: `free-${code}` }), { throw: quotaError() });
		assert.deepEqual(
			h.calls.map((call) => call.provider + "/" + call.model),
			["p2/m-free:free", "p2/m-paid"],
			`${code}: the free route fails, the paid sibling of the same subscription takes over`
		);
		const status = h.failover.getStatus();
		assert.equal(
			status.health.some((entry) => entry.provider === "p2"),
			false,
			`${code}: the subscription is not blocked`
		);
		assert.deepEqual(
			status.routeHealth.map((entry) => entry.provider + "/" + entry.model + ":" + entry.blocked),
			["p2/m-free:free:true"],
			`${code}: only the free route is blocked`
		);
		h.failover.resetHealth();
		assert.deepEqual(h.failover.getStatus().routeHealth, [], `${code}: a reset clears the route block`);
	}
});

test("edge: a free model is preferred again after its limit resets", async () => {
	let failures = 1;
	const h = harness({
		config: { failoverEnabled: true, failoverProactive: false, failoverRetrySameRoute: 0 },
		providers: ["p2"],
		models: { p2: ["m-free:free", "m-paid"] },
		planFor: (request) => request.model === "m-free:free" && failures-- > 0
			? { finish: failureFinish("RATE_LIMIT", "free limit") }
			: undefined
	});
	await h.run(requestOf("p1", "m1", { sessionId: "free-recover-1" }), { throw: quotaError() });
	assert.deepEqual(h.calls.map((call) => call.model), ["m-free:free", "m-paid"]);

	h.state.clock += 60_001;
	const before = h.calls.length;
	await h.run(requestOf("p1", "m1", { sessionId: "free-recover-2" }), { throw: quotaError() });
	assert.deepEqual(
		h.calls.slice(before).map((call) => call.model),
		["m-free:free"],
		"once the route cooldown expires the free model is tried first again (and now answers)"
	);
});

test("edge: a paid model's quota still blocks the subscription", async () => {
	const h = harness({
		config: { failoverEnabled: true, failoverProactive: false },
		providers: ["p2"],
		models: { p2: ["m-paid"] },
		planFor: (request) => request.model === "m-paid"
			? { finish: failureFinish("QUOTA", "account quota") }
			: undefined
	});
	await h.run(requestOf("p1", "m1", { sessionId: "paid-quota" }), { throw: quotaError() });
	assert.ok(
		h.failover.getStatus().health.some((entry) => entry.provider === "p2"),
		"a paid model's quota is a subscription fact"
	);
	assert.deepEqual(h.failover.getStatus().routeHealth, [], "no route-level block is written");
});

test("edge: a free primary model may fall back to the paid model of its own subscription", async () => {
	const h = harness({
		config: { failoverEnabled: true, failoverProactive: false, failoverRetrySameRoute: 0 },
		providers: ["p2"],
		models: { p2: ["m-free:free", "m-paid"] }
	});
	await h.run(
		requestOf("p2", "m-free:free", { sessionId: "free-primary" }),
		{ throw: codedError("RATE_LIMIT", "free limit") }
	);
	assert.deepEqual(
		h.calls.map((call) => call.provider + "/" + call.model),
		["p2/m-paid"],
		"the same-provider exclusion yields to the paid sibling of a free primary"
	);
	assert.equal(
		h.failover.getStatus().health.some((entry) => entry.provider === "p2"),
		false,
		"the subscription stays healthy"
	);
});

test("edge: a request that relies on mid-conversation updates only uses candidates that understand them", async () => {
	const request = () => requestOf("p1", "m1", {
		sessionId: "shape",
		messages: [
			{ role: "user", content: [{ type: "text", text: "hi" }] },
			{ role: "system", content: [{ type: "text", text: "new instructions" }] },
			{ role: "developer", content: [{ type: "tool-addition", tools: [] }, { type: "tool-removal", tools: [] }] }
		]
	});
	const infoFor = (provider) => provider === "p2"
		? { inputModalities: ["text"], context: { contextWindow: 200_000 } }
		: {
			inputModalities: ["text"],
			context: { contextWindow: 200_000 },
			systemPromptUpdate: "in-history",
			toolUpdate: "in-history"
		};
	const plain = harness({ config: BASE, resolveModelInfo: infoFor });
	await plain.run(request(), { throw: quotaError() });
	assert.deepEqual(
		routes(plain),
		["p3/m3"],
		"a candidate that only reads a leading system prompt and complete tool lists is skipped"
	);

	const capable = harness({ config: BASE, resolveModelInfo: () => infoFor("p3") });
	await capable.run(request(), { throw: quotaError() });
	assert.deepEqual(routes(capable), ["p2/m2"], "a candidate that understands the updates takes over first");

	// The primary is exempt: DSH assembled this request for it, so its own
	// metadata gap must not make the engine skip the user's chosen route.
	const primary = harness({ config: BASE, resolveModelInfo: () => ({ context: { contextWindow: 200_000 } }) });
	const primaryChunks = await primary.run(request(), { chunks: [{ type: "text-delta", text: "primary:" }] });
	assert.match(JSON.stringify(primaryChunks), /primary:/, "the primary is dispatched without update metadata");
	assert.deepEqual(routes(primary), [], "and no fallback is needed");
});

test("edge: a model limit is route-scoped only while another model of the subscription can take over", async () => {
	let failPaid = false;
	const h = harness({
		config: { ...BASE, failoverChain: [{ provider: "p2", model: "m-a" }, { provider: "p2", model: "m-b" }] },
		planFor: (request) => request.provider === "p2" && (request.model === "m-a" || failPaid)
			? { finish: failureFinish("QUOTA", "model quota") }
			: undefined
	});
	await h.run(requestOf(), { throw: quotaError() });
	const first = h.failover.getStatus();
	assert.deepEqual(
		first.routeHealth.map((entry) => entry.provider + "/" + entry.model),
		["p2/m-a"],
		"the limited model is blocked on its own"
	);
	assert.equal(
		first.health.some((entry) => entry.provider === "p2"),
		false,
		"the subscription is not blocked while its other model can take over"
	);

	failPaid = true;
	await h.run(requestOf("p1", "m1", { sessionId: "two-models" }), { throw: quotaError() });
	assert.ok(
		h.failover.getStatus().health.some((entry) => entry.provider === "p2"),
		"a second limited model on the same subscription blocks the subscription"
	);
});

test("edge: a background request retries even after partial output", async () => {
	async function* partialThenFail() {
		yield { type: "text-delta", text: "partial-title" };
		throw quotaError();
	}
	const background = harness({ config: BASE });
	const bgChunks = await background.run(
		{ ...requestOf("p1", "m1", { sessionId: "bg" }), purpose: "session-title" },
		{ stream: partialThenFail() }
	);
	assert.doesNotMatch(JSON.stringify(bgChunks), /partial-title/, "the failed attempt's output is discarded");
	assert.match(JSON.stringify(bgChunks), /fallback:p2\/m2/, "a background request is replayed on the next candidate");

	const foreground = harness({ config: BASE });
	const fgChunks = [];
	await assert.rejects(async () => {
		for await (const chunk of foreground.open(requestOf("p1", "m1", { sessionId: "fg" }), { stream: partialThenFail() })) {
			fgChunks.push(chunk);
		}
	});
	assert.match(JSON.stringify(fgChunks), /partial-title/, "a foreground request keeps output it already showed");
	assert.doesNotMatch(JSON.stringify(fgChunks), /fallback:p2\/m2/, "and is not replayed after visible output");
});

test("edge: a model that leaves the catalog drops its route state", async () => {
	const models = { p2: ["m-free:free", "m-paid"] };
	const h = harness({
		config: { failoverEnabled: true, failoverProactive: false },
		providers: ["p2"],
		models,
		planFor: (request) => request.model === "m-free:free"
			? { finish: failureFinish("RATE_LIMIT", "free limit") }
			: undefined
	});
	await h.run(requestOf("p1", "m1", { sessionId: "prune-1" }), { throw: quotaError() });
	assert.equal(h.failover.getStatus().routeHealth.length, 1, "the free route is blocked");

	models.p2 = ["m-paid"];
	h.state.clock += 30_001;
	await h.run(requestOf("p1", "m1", { sessionId: "prune-2" }), { throw: quotaError() });
	assert.deepEqual(
		h.failover.getStatus().routeHealth,
		[],
		"a model that left the catalog cannot come back, so its block is dropped"
	);
});

test("edge: a candidate with no message budget is skipped before compaction can fail", async () => {
	const h = harness({
		config: BASE,
		resolveModelInfo: (provider) => provider === "p2"
			? { inputModalities: ["text"], context: { contextWindow: 1_000 }, defaultMaxTokens: 1_000 }
			: { inputModalities: ["text"], context: { contextWindow: 200_000 }, defaultMaxTokens: 1_000 }
	});
	const chunks = await h.run(requestOf(), { throw: quotaError() });
	assert.deepEqual(routes(h), ["p3/m3"], "the fully reserved candidate is not dispatched");
	assert.match(JSON.stringify(chunks), /fallback:p3\/m3/);
});

test("edge: an exhausted subscription is not a candidate and leaves the published chain", async () => {
	const quotaSnapshot = (glmExceeded) => snapshotOf([
		{ id: "opencode-go", status: "ok", windows: [windowOf(10)] },
		{ id: "command-code", status: "ok", windows: [windowOf(20)] },
		{
			id: "glm",
			status: "ok",
			windows: glmExceeded
				? [{ key: "weekly", status: "exceeded", percent: 100, resetsAt: new Date(T0 + 86_400_000).toISOString() }]
				: [windowOf(25)]
		}
	]);
	const h = harness({
		config: { failoverEnabled: true },
		providers: ["opencode-go", "command-code", "zai-coding-cn"],
		models: {
			"opencode-go": ["deepseek/deepseek-v4.1-flash"],
			"command-code": ["deepseek-v4.1-flash"],
			"zai-coding-cn": ["glm-5.3-flash"]
		},
		snapshot: quotaSnapshot(false)
	});
	const path = (route) => route.provider + "/" + route.model;
	await h.run(
		{ provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash", sessionId: "quota-chain", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary" }] }
	);
	assert.deepEqual(h.failover.getStatus().chain.map(path), [
		"command-code/deepseek-v4.1-flash",
		"zai-coding-cn/glm-5.3-flash"
	]);
	// The chain was frozen while GLM had quota. Polling the widget after the
	// weekly window ran out must hide it without waiting for a new request.
	h.setSnapshot(quotaSnapshot(true));
	assert.deepEqual(h.failover.getStatus().chain.map(path), ["command-code/deepseek-v4.1-flash"]);
});

test("edge: chain quota filtering uses proactive switching and trusts stale exhaustion only before its reset", async () => {
	const exceeded = (at, reset = T0 + 86_400_000) => snapshotOf([
		{ id: "opencode-go", status: "ok", windows: [windowOf(10)] },
		{ id: "glm", status: "ok", windows: [{ key: "weekly", status: "exceeded", percent: 100, resetsAt: new Date(reset).toISOString() }] }
	], at);
	const providers = ["opencode-go", "zai-coding-cn"];
	const models = {
		"opencode-go": ["deepseek/deepseek-v4.1-flash"],
		"zai-coding-cn": ["glm-5.3-flash"]
	};
	const hasGlm = (h) => h.failover.getStatus().chain.some((route) => route.usage === "glm");
	const request = { provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash", sessionId: "gates", messages: [] };

	const stale = harness({ config: { failoverEnabled: true }, providers, models, snapshot: exceeded(T0) });
	stale.state.clock = T0 + 11 * 60_000;
	await stale.run(request, { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(hasGlm(stale), false, "a stale exhausted window with a future reset is still excluded");

	const resetPassed = harness({
		config: { failoverEnabled: true },
		providers,
		models,
		snapshot: exceeded(T0, T0 + 60_000)
	});
	resetPassed.state.clock = T0 + 11 * 60_000;
	await resetPassed.run(request, { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(hasGlm(resetPassed), true, "a stale window whose reset already passed is history, not a block");

	const freshPastReset = harness({
		config: { failoverEnabled: true },
		providers,
		models,
		snapshot: exceeded(T0, T0 - 1_000)
	});
	await freshPastReset.run(request, { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(hasGlm(freshPastReset), true, "a fresh snapshot whose window reset already passed does not block either");

	const passive = harness({
		config: { failoverEnabled: true, failoverProactive: false },
		providers,
		models,
		snapshot: exceeded(T0)
	});
	await passive.run(request, { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.equal(hasGlm(passive), true, "proactive switching off means the snapshot is not consulted");
});

test("edge: a quota-blocked subscription with usable credit stays a candidate", async () => {
	const h = harness({
		config: {
			failoverEnabled: true,
			failoverBalancePolicy: "when-all-blocked",
			failoverOpencodeExtraUsage: true
		},
		providers: ["p1", "opencode-go", "p2"],
		models: { "opencode-go": ["m-go"], p2: ["m2"] },
		snapshot: snapshotOf([
			{ id: "p1", status: "ok", windows: [windowOf(10)] },
			{ id: "opencode-go", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } },
			{ id: "p2", status: "ok", windows: [windowOf(100)] }
		])
	});
	await h.run(requestOf(), { chunks: [{ type: "text-delta", text: "primary" }] });
	assert.deepEqual(h.failover.getStatus().chain.map((route) => route.provider + "/" + route.model), [
		"opencode-go/m-go"
	], "top-up credit keeps the subscription while a plan-only route is dropped");
});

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
