// Failover runs in the transport waterfall: an exhausted subscription is
// detected from the usage snapshot before dispatch, or from an empty QUOTA
// failure after dispatch, and the same request is replayed on an automatically
// discovered model without asking the user for any configuration.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	DEFAULT_FAILOVER_CHAIN,
	FAILOVER_DEFAULTS,
	attemptIsEmpty,
	autoChainFor,
	describeModel,
	isFreeModel,
	installFailover,
	normalizeFailoverConfig,
	routeKey,
	streamChunkHasVisibleContent,
	usageProviderFor
} from "../lib/failover.js";

const T0 = 1_000_000;

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const quotaFinish = (message = "subscription window exhausted") => ({
	type: "finish",
	reason: { kind: "error", failure: { code: "QUOTA", message } }
});
const quotaError = (message = "subscription window exhausted") => Object.assign(new Error(message), { code: "QUOTA" });
const codedError = (code, message = code) => Object.assign(new Error(message), { code });

async function* streamFrom(plan = {}) {
	if (plan.throw !== undefined) throw plan.throw;
	for (const chunk of plan.chunks ?? []) yield chunk;
	if (plan.noFinish === true) return;
	yield plan.finish ?? okFinish();
}

function windowOf(percent, resetsAt = T0 + 60_000) {
	return { key: "5h", status: percent >= 100 ? "exceeded" : "ok", percent, resetsAt: new Date(resetsAt).toISOString() };
}

function snapshotOf(providers, at = T0) {
	return { at, data: { ok: true, providers } };
}

function harness(options = {}) {
	const listeners = new Map();
	const state = { clock: options.clock ?? T0 };
	const calls = [];
	const plans = options.plans ?? new Map();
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
				chunks: [{ type: "text-delta", text: `fallback:${request.provider}/${request.model}` }]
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
		readConfig: () => options.config ?? {},
		getUsageSnapshot: () => options.snapshot ?? null,
		refreshUsage: options.refreshUsage ?? null,
		accountGate: options.accountGate ?? null,
		logger: ctx.logger,
		now: () => state.clock,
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
	return { ctx, failover, listeners, state, calls, open, run, llm };
}

const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }],
	failoverProactive: false,
	failoverCooldownMs: 60_000
};

test("normalization is zero-config by default and still accepts explicit routes", () => {
	const defaults = normalizeFailoverConfig({});
	assert.equal(defaults.enabled, true);
	assert.deepEqual(defaults.chain, []);
	assert.equal(defaults.maxAttempts, 3);
	assert.equal(defaults.proactive, true);
	assert.equal(defaults.balancePolicy, "never");
	assert.deepEqual(defaults.onCodes, [...FAILOVER_DEFAULTS.onCodes]);

	const custom = normalizeFailoverConfig({
		failoverChain: [{ provider: " a ", model: " m " }, { provider: "", model: "bad" }, { provider: "a", model: "m" }],
		failoverMaxAttempts: 99,
		failoverBalancePolicy: "always"
	});
	assert.deepEqual(custom.chain, [{ provider: "a", model: "m" }]);
	assert.equal(custom.maxAttempts, 5);
	assert.equal(custom.balancePolicy, "never");
	assert.equal(usageProviderFor("zai-coding-cn"), "glm");
	assert.equal(usageProviderFor("commandcode"), "command-code", "the installed Command Code key maps to its usage card");
	assert.equal(usageProviderFor("deepseek-official"), "deepseek-account", "the DeepSeek adapter route maps to the account");
	assert.equal(routeKey({ provider: "a", model: "m" }), "a::m");
});

test("the master switch off passes requests through without switching or recording health", async () => {
	const proactive = harness({
		config: { failoverEnabled: false, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }])
	});
	const chunks = await proactive.run(
		{ provider: "p1", model: "m1" },
		{ chunks: [{ type: "text-delta", text: "primary" }], finish: okFinish() }
	);
	assert.equal(chunks[0].text, "primary", "an exhausted window does not trigger proactive switching when disabled");
	assert.equal(proactive.calls.length, 0, "no fallback was dispatched");

	const reactive = harness({ config: { failoverEnabled: false } });
	await assert.rejects(
		() => reactive.run({ provider: "p1", model: "m1" }, { throw: quotaError() }),
		/subscription window exhausted/,
		"a quota error is surfaced instead of retried elsewhere"
	);
	assert.equal(reactive.calls.length, 0, "the disabled engine never switches on an empty failure");
	assert.deepEqual(reactive.failover.getStatus().health, [], "a disabled engine records no health");
	assert.equal(reactive.failover.getStatus().enabled, false);
});

test("model description and automatic chain rank affinity, exclude the same subscription, and cap the list", () => {
	assert.deepEqual(describeModel("deepseek/deepseek-v4.1-flash"), {
		base: "deepseek-v4.1-flash",
		identity: "deepseek-v4.1-flash",
		tier: "flash",
		family: "deepseek"
	});
	const resolved = { provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash" };
	const routes = [
		{ provider: "opencode-go", model: "other/model" },
		{ provider: "command-code", model: "deepseek-v4.1-flash" },
		{ provider: "command-code", model: "deepseek-v4.1" },
		{ provider: "zai", model: "glm-5.3-flash" },
		{ provider: "zai", model: "glm-5.4" },
		{ provider: "p4", model: "other-x" },
		{ provider: "p5", model: "other-y" }
	];
	const chain = autoChainFor(routes, resolved);
	assert.deepEqual(chain[0], { provider: "command-code", model: "deepseek-v4.1-flash" });
	assert.deepEqual(chain[1], { provider: "zai", model: "glm-5.3-flash" });
	assert.equal(chain.length, 4);
	assert.equal(chain.some((route) => route.provider === "opencode-go"), false);

	const glm = autoChainFor(
		[{ provider: "zai", model: "glm-5.4" }, { provider: "zai-coding-cn", model: "glm-5.3-flash" }, { provider: "p2", model: "x-flash" }],
		{ provider: "zai-coding-cn", model: "glm-5.4" }
	);
	assert.deepEqual(glm, [{ provider: "p2", model: "x-flash" }], "all GLM aliases share one subscription");
});

test("automatic chains prefer an exact model match, then free models", () => {
	const resolved = { provider: "opencode-go", model: "deepseek-v4.1-flash" };
	const chain = autoChainFor([
		{ provider: "paid", model: "deepseek-v4.1-flash" },
		{ provider: "free", model: "mystery:free" },
		{ provider: "other", model: "glm-5.3-flash" }
	], resolved);
	assert.deepEqual(
		chain.map((route) => route.provider),
		["paid", "free", "other"],
		"the same model name wins, then the free route before an unrelated paid one"
	);

	const gateway = autoChainFor([
		{ provider: "gateway", model: "deepseek-v4.1-flash" },
		{ provider: "gateway", model: "experimental:free" }
	], resolved);
	assert.deepEqual(
		gateway,
		[
			{ provider: "gateway", model: "deepseek-v4.1-flash" },
			{ provider: "gateway", model: "experimental:free" }
		],
		"a subscription keeps its exact match first and its free model as the fallback"
	);

	assert.equal(isFreeModel("stealth/crux-alpha:free"), true);
	assert.equal(isFreeModel("free-model"), true);
	assert.equal(isFreeModel("freedom-model"), false, "the letters alone do not make a model free");
	assert.equal(isFreeModel(""), false);
});

test("automatic chains use measured latency only to break exact ties", () => {
	const resolved = { provider: "opencode-go", model: "q-flash" };
	const routes = [
		{ provider: "aaa", model: "x-flash" },
		{ provider: "zzz", model: "y-flash" }
	];
	assert.deepEqual(
		autoChainFor(routes, resolved, {}, { latency: (route) => route.provider === "zzz" ? 50 : 900 })
			.map((route) => route.provider),
		["zzz", "aaa"],
		"the faster route wins an exact tie"
	);
	assert.deepEqual(
		autoChainFor(routes, resolved, {}, { latency: () => Infinity }).map((route) => route.provider),
		["aaa", "zzz"],
		"without data the stable id order decides"
	);
});

test("automatic chains drop spent subscriptions before the cap and backfill the slot", () => {
	const resolved = { provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash" };
	const routes = [
		{ provider: "command-code", model: "deepseek-v4.1-flash" },
		{ provider: "zai-coding-cn", model: "glm-5.3-flash" },
		{ provider: "p4", model: "other-flash" },
		{ provider: "p5", model: "other2-flash" },
		{ provider: "p6", model: "other3-flash" }
	];
	const label = (route) => `${route.provider}/${route.model}`;
	assert.deepEqual(autoChainFor(routes, resolved).map(label), [
		"command-code/deepseek-v4.1-flash",
		"zai-coding-cn/glm-5.3-flash",
		"p4/other-flash",
		"p5/other2-flash"
	], "without a usage snapshot the structural ranking still fills four slots");
	const filtered = autoChainFor(routes, resolved, {}, {
		blocked: (route) => route.provider === "zai-coding-cn"
	});
	assert.deepEqual(filtered.map(label), [
		"command-code/deepseek-v4.1-flash",
		"p4/other-flash",
		"p5/other2-flash",
		"p6/other3-flash"
	], "a blocked subscription frees its slot for the next candidate");
});

test("visible-output helpers recognize text, reasoning, tool calls and durable attempts", () => {
	assert.equal(streamChunkHasVisibleContent({ type: "text-delta", text: "  " }), false);
	assert.equal(streamChunkHasVisibleContent({ type: "text-delta", text: "hi" }), true);
	assert.equal(streamChunkHasVisibleContent({ type: "reasoning-delta", text: "why" }), true);
	assert.equal(streamChunkHasVisibleContent({ type: "tool-call-delta", name: "read" }), true);
	assert.equal(attemptIsEmpty([{ type: "assistant/attempt", data: { turn: 1, step: 1, stream: [] } }], 1, 1), true);
	assert.equal(attemptIsEmpty([{ type: "assistant/message", data: { turn: 1, step: 1 } }], 1, 1), false);
});

test("an exhausted primary is replaced before dispatch", async () => {
	const h = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }])
	});
	let primaryCalled = false;
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "s1", messages: [] },
		{ stream: (async function* () { primaryCalled = true; yield quotaFinish(); })() }
	);
	assert.equal(primaryCalled, false);
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }]);
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
	assert.equal(h.failover.getStatus().lastDecision.reason, "proactive");
	assert.deepEqual(h.failover.getStatus().current, {
		provider: "p2",
		model: "m2",
		usage: "p2",
		at: new Date(T0).toISOString()
	});
});

test("the current route follows foreground switches but ignores background purposes", async () => {
	const h = harness({ config: BASE });
	assert.equal(h.failover.getStatus().current, null);
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "current", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary" }] }
	);
	assert.equal(h.failover.getStatus().current.provider, "p1");

	// A session-title request may fail over on its own, but the widget's
	// current-provider marker describes the foreground conversation.
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "current", purpose: "session-title", messages: [] },
		{ throw: quotaError() }
	);
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }]);
	assert.equal(h.failover.getStatus().current.provider, "p1");
	// The per-session markers must not move either: the background switch is
	// not this conversation's route.
	const status = h.failover.getStatus();
	assert.equal(status.active[0].active, null, "a background switch leaves the session's route alone");
	assert.equal(
		status.currentSessions.find((entry) => entry.sessionId === "current").provider,
		"p1",
		"the live conversation still reports its foreground route"
	);
});

test("an empty QUOTA failure walks the frozen chain and never repeats a route", async () => {
	const plans = new Map([
		["p2::m2", { throw: quotaError() }],
		["p3::m3", { chunks: [{ type: "text-delta", text: "p3-ok" }] }]
	]);
	const h = harness({ config: { ...BASE, failoverCooldownMs: 1_000 }, plans });
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "s2", messages: [] },
		{ throw: quotaError() }
	);
	assert.deepEqual(h.calls.map((call) => `${call.provider}/${call.model}`), ["p2/m2", "p3/m3"]);
	assert.match(JSON.stringify(chunks), /p3-ok/);
	const status = h.failover.getStatus();
	assert.equal(status.lastDecision.reason, "quota");
	assert.equal(status.current.provider, "p3", "the marker follows a reactive switch too");
	assert.equal(status.active[0].active.provider, "p3");
	assert.deepEqual(status.health.map((entry) => entry.provider).sort(), ["p1", "p2"]);
});

test("visible output, aborted streams and unrelated failures never switch", async () => {
	const visible = harness({ config: BASE });
	const visibleChunks = await visible.run(
		{ provider: "p1", model: "m1", sessionId: "visible", messages: [] },
		{ chunks: [{ type: "text-delta", text: "partial" }], finish: quotaFinish("quota after text") }
	);
	assert.deepEqual(visible.calls, []);
	assert.match(JSON.stringify(visibleChunks), /partial/);
	assert.match(JSON.stringify(visibleChunks), /quota after text/);

	const aborted = harness({ config: BASE });
	const abortedChunks = await aborted.run(
		{ provider: "p1", model: "m1", sessionId: "aborted", messages: [] },
		{ finish: { type: "finish", reason: { kind: "aborted" } } }
	);
	assert.deepEqual(aborted.calls, []);
	assert.match(JSON.stringify(abortedChunks), /aborted/);

	for (const code of ["INVALID_REQUEST", "UNSUPPORTED_CONTENT"]) {
		const unrelated = harness({ config: BASE });
		const unrelatedChunks = await unrelated.run(
			{ provider: "p1", model: "m1", sessionId: "unrelated", messages: [] },
			{ finish: { type: "finish", reason: { kind: "error", failure: { code, message: code } } } }
		);
		assert.deepEqual(unrelated.calls, [], code + " is not a switch code");
		assert.match(JSON.stringify(unrelatedChunks), new RegExp(code));
	}
});

test("transient provider failures switch routes and cool down briefly", async () => {
	const config = { ...BASE, failoverCooldownMs: 30 * 60_000 };
	for (const code of ["RATE_LIMIT", "SERVER", "TIMEOUT", "TRANSPORT", "MODEL_BACKEND_ERROR"]) {
		const h = harness({ config });
		await h.run({ provider: "p1", model: "m1" }, { throw: codedError(code) });
		assert.deepEqual(h.calls.map((call) => call.provider), ["p2"], code + " switches to the next route");
		const entry = h.failover.getStatus().health[0];
		assert.equal(entry.provider, "p1");
		assert.equal(entry.code, code);
		assert.equal(h.failover.getStatus().lastDecision.reason, code.toLowerCase().replace(/_/g, "-"));
		assert.equal(
			entry.blockedUntil,
			new Date(T0 + 60_000).toISOString(),
			code + " gets the short transient cooldown, not the 30 minute one"
		);
	}

	const retryAfter = harness({ config });
	await retryAfter.run(
		{ provider: "p1", model: "m1" },
		{ throw: Object.assign(codedError("RATE_LIMIT"), { providerRetryAfterMs: 5 * 60_000 }) }
	);
	assert.equal(
		retryAfter.failover.getStatus().health[0].blockedUntil,
		new Date(T0 + 5 * 60_000).toISOString(),
		"an explicit retry-after wins over the short cooldown"
	);
});

test("a model backend error from the gateway switches to another model and retries", async () => {
	// The provider answers in the stream: "model_backend_error: The model is
	// temporarily unavailable. Please try again later." — lowercase code, the
	// way the gateway reports it. It is a transient backend error, not a dead
	// subscription: switch and cool down briefly.
	const config = { ...BASE, failoverCooldownMs: 30 * 60_000 };
	const h = harness({ config });
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "backend-error", messages: [] },
		{ finish: { type: "finish", reason: { kind: "error", failure: { code: "model_backend_error", message: "model_backend_error: The model is temporarily unavailable. Please try again later." } } } }
	);
	assert.deepEqual(h.calls.map((call) => `${call.provider}/${call.model}`), ["p2/m2"], "the request is replayed on the next candidate");
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
	const status = h.failover.getStatus();
	assert.equal(status.lastDecision.reason, "model-backend-error");
	assert.equal(status.health[0].provider, "p1");
	assert.equal(status.health[0].blockedUntil, new Date(T0 + 60_000).toISOString(), "the transient short cooldown, not the quota one");

	// The adapter may also throw before a stream exists (code still lowercase).
	const thrown = harness({ config });
	await thrown.run(
		{ provider: "p1", model: "m1", sessionId: "backend-error-thrown", messages: [] },
		{ throw: codedError("model_backend_error", "The model is temporarily unavailable. Please try again later.") }
	);
	assert.deepEqual(thrown.calls.map((call) => `${call.provider}/${call.model}`), ["p2/m2"]);
});

test("an empty response switches without blocking the provider", async () => {
	const h = harness({ config: BASE });
	await h.run(
		{ provider: "p1", model: "m1" },
		{ finish: { type: "finish", reason: { kind: "error", failure: { code: "EMPTY_RESPONSE", message: "empty" } } } }
	);
	assert.deepEqual(h.calls.map((call) => call.provider), ["p2"], "the empty attempt is replayed elsewhere");
	assert.deepEqual(h.failover.getStatus().health, [], "a degenerate answer is not a provider outage");
});

test("an unclassified connect timeout becomes a transport failure and switches", async () => {
	const message = "Request timed out.: Connect Timeout Error (attempted address: opencode.ai:443, timeout: 10000ms) (UND_ERR_CONNECT_TIMEOUT)";
	const unknown = harness({ config: BASE });
	await unknown.run(
		{ provider: "p1", model: "m1" },
		{ throw: Object.assign(new Error(message), { code: "UNKNOWN" }) }
	);
	assert.deepEqual(unknown.calls.map((call) => call.provider), ["p2"], "the timeout is retried elsewhere");
	assert.equal(unknown.failover.getStatus().health[0].code, "TRANSPORT");
	assert.equal(unknown.failover.getStatus().lastDecision.reason, "transport");

	const undici = harness({ config: BASE });
	await undici.run(
		{ provider: "p1", model: "m1" },
		{ throw: Object.assign(new Error(message), { code: "UND_ERR_CONNECT_TIMEOUT" }) }
	);
	assert.deepEqual(undici.calls.map((call) => call.provider), ["p2"], "the raw undici code is normalized too");
});

test("a context overflow switches to a candidate that fits, without blocking anyone", async () => {
	const h = harness({ config: BASE });
	await h.run(
		{ provider: "p1", model: "m1" },
		{ finish: { type: "finish", reason: { kind: "error", failure: { code: "CONTEXT_WINDOW_EXCEEDED", message: "too long" } } } }
	);
	assert.deepEqual(h.calls.map((call) => call.provider), ["p2"], "the request is replayed on a wider model");
	assert.deepEqual(h.failover.getStatus().health, [], "the provider is not blocked for a request-size failure");
});

test("the attempt budget stops an endless fallback walk and keeps the last failure", async () => {
	const plans = new Map([
		["p2::m2", { throw: quotaError("second") }],
		["p3::m3", { throw: quotaError() }]
	]);
	const h = harness({ config: { ...BASE, failoverMaxAttempts: 1 }, plans });
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "budget", messages: [] },
		{ throw: quotaError("first") }
	);
	assert.deepEqual(h.calls.map((call) => call.provider), ["p2"]);
	assert.match(JSON.stringify(chunks), /second/, "the last failure is surfaced when the budget is spent");
	assert.equal(h.failover.getStatus().active[0].attempts, 1);
});

test("the primary route is retried after its cooldown and recovers without a user action", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 0 } });
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "recover", messages: [] },
		{ throw: quotaError() }
	);
	assert.equal(h.failover.getStatus().active[0].active.provider, "p2");

	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "recover", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary-back" }] }
	);
	assert.match(JSON.stringify(chunks), /primary-back/);
	const status = h.failover.getStatus();
	assert.equal(status.active[0].active, null);
	assert.equal(status.lastDecision.reason, "recovered");
});

test("an active fallback stays sticky on header replay, while a third route resets the primary", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 60_000 } });
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "sticky", messages: [] },
		{ throw: quotaError() }
	);
	assert.equal(h.failover.getStatus().active[0].active.provider, "p2");
	const dispatchedBeforeReplay = h.calls.length;

	const sticky = await h.run(
		{ provider: "p2", model: "m2", sessionId: "sticky", messages: [] },
		{ chunks: [{ type: "text-delta", text: "replayed-active" }] }
	);
	assert.match(JSON.stringify(sticky), /replayed-active/, "an already-resolved active route uses the caller stream");
	assert.equal(h.calls.length, dispatchedBeforeReplay, "the replay is not dispatched through the plugin again");
	assert.deepEqual(h.failover.getStatus().active[0].primary, { provider: "p1", model: "m1" });

	const reset = await h.run(
		{ provider: "p3", model: "m3", sessionId: "sticky", messages: [] },
		{ chunks: [{ type: "text-delta", text: "new-primary" }] }
	);
	assert.match(JSON.stringify(reset), /new-primary/);
	const status = h.failover.getStatus();
	assert.deepEqual(status.active[0].primary, { provider: "p3", model: "m3" });
	assert.equal(status.active[0].active, null);
});

test("auto discovery picks a similar model on another subscription with no configuration", async () => {
	const h = harness({
		config: { failoverEnabled: true },
		providers: ["opencode-go", "command-code", "zai-coding-cn"],
		models: {
			"opencode-go": ["deepseek/deepseek-v4.1-flash"],
			"command-code": ["deepseek-v4.1-flash", "deepseek-v4.1"],
			"zai-coding-cn": ["glm-5.3-flash", "glm-5.4"]
		}
	});
	// The catalog contains the primary itself; discovery must exclude it.
	const chunks = await h.run(
		{ provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash", sessionId: "auto", messages: [] },
		{ throw: quotaError() }
	);
	assert.equal(h.calls[0].provider, "command-code");
	assert.equal(h.calls[0].model, "deepseek-v4.1-flash");
	assert.match(JSON.stringify(chunks), /fallback:command-code\/deepseek-v4.1-flash/);
	const status = h.failover.getStatus();
	assert.equal(status.auto, true);
	// F-M1: the chain holds at most one route per usage identity (command-code and glm
	// subscriptions each appear once even though the catalog lists two models per provider).
	assert.deepEqual(status.chain.map((route) => `${route.provider}/${route.model}`), [
		"command-code/deepseek-v4.1-flash",
		"zai-coding-cn/glm-5.3-flash"
	]);
	assert.deepEqual(status.chain.map((route) => route.usage), ["command-code", "glm"]);
});

test("auto discovery never offers a subscription whose weekly quota is spent", async () => {
	const h = harness({
		config: { failoverEnabled: true },
		providers: ["opencode-go", "command-code", "zai-coding-cn", "p4"],
		models: {
			"opencode-go": ["deepseek/deepseek-v4.1-flash"],
			"command-code": ["deepseek-v4.1-flash"],
			"zai-coding-cn": ["glm-5.3-flash", "glm-5.4"],
			p4: ["other-flash"]
		},
		snapshot: snapshotOf([
			{ id: "opencode-go", status: "ok", windows: [windowOf(10)] },
			{ id: "command-code", status: "ok", windows: [windowOf(20)] },
			{
				id: "glm",
				status: "ok",
				windows: [
					{ key: "5h", status: "ok", percent: 25, resetsAt: new Date(T0 + 60_000).toISOString() },
					{ key: "weekly", status: "exceeded", percent: 100, resetsAt: new Date(T0 + 86_400_000).toISOString() }
				]
			}
		])
	});
	// The primary still has quota, so the request is not switched before
	// dispatch; the QUOTA failure makes the engine walk the discovered chain.
	const chunks = await h.run(
		{ provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash", sessionId: "weekly", messages: [] },
		{ throw: quotaError() }
	);
	assert.match(JSON.stringify(chunks), /fallback:command-code\/deepseek-v4.1-flash/);
	assert.deepEqual(h.calls.map((call) => `${call.provider}/${call.model}`), ["command-code/deepseek-v4.1-flash"]);
	const status = h.failover.getStatus();
	assert.deepEqual(status.chain.map((route) => `${route.provider}/${route.model}`), [
		"command-code/deepseek-v4.1-flash",
		"p4/other-flash"
	], "the exhausted GLM plan is skipped and a later subscription backfills the chain");
	assert.equal(status.chain.some((route) => route.usage === "glm"), false);
	assert.equal(status.current.provider, "command-code");
});

test("auto discovery never offers a DeepSeek account with an empty wallet", async () => {
	let refreshes = 0;
	const h = harness({
		config: { failoverEnabled: true },
		providers: ["opencode-go", "deepseek-account"],
		models: {
			"opencode-go": ["deepseek/deepseek-v4.1-flash"],
			"deepseek-account": ["deepseek-v4.1-flash"]
		},
		accountGate: {
			blocked: (provider) => provider === "deepseek-account",
			refresh: async () => {
				refreshes += 1;
			}
		}
	});
	const chunks = await h.run(
		{ provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash", sessionId: "wallet", messages: [] },
		{ throw: quotaError() }
	);
	assert.deepEqual(h.calls, [], "the empty wallet is never dispatched");
	assert.match(JSON.stringify(chunks), /QUOTA/, "the primary error is surfaced when no fallback can pay");
	assert.deepEqual(h.failover.getStatus().chain, [], "the published chain omits the empty account");
	assert.ok(refreshes >= 1, "the request path refreshes the wallet");

	const renamed = harness({
		config: { failoverEnabled: true },
		providers: ["opencode-go", "my-deepseek"],
		models: {
			"opencode-go": ["deepseek/deepseek-v4.1-flash"],
			"my-deepseek": ["deepseek-v4.1-flash"]
		},
		accountGate: {
			blocked: (provider) => provider === "deepseek-account",
			refresh: async () => {}
		},
		install: { usageAliases: { "my-deepseek": "deepseek-account" } }
	});
	await renamed.run(
		{ provider: "opencode-go", model: "deepseek/deepseek-v4.1-flash", sessionId: "renamed-wallet", messages: [] },
		{ throw: quotaError() }
	);
	assert.deepEqual(renamed.calls, [], "a renamed DeepSeek route is gated by its endpoint-derived usage id");
});

test("an explicit chain still skips a known-empty DeepSeek account when selecting", async () => {
	const h = harness({
		config: {
			...BASE,
			failoverProactive: true,
			failoverChain: [{ provider: "deepseek-account", model: "deepseek-v4.1-flash" }]
		},
		accountGate: {
			blocked: (provider) => provider === "deepseek-account",
			refresh: async () => {}
		}
	});
	const chunks = await h.run(
		{ provider: "p1", model: "m1", sessionId: "wallet-explicit", messages: [] },
		{ throw: quotaError() }
	);
	assert.deepEqual(h.calls, [], "an explicit chain may name it, but selection skips it");
	assert.match(JSON.stringify(chunks), /QUOTA/);
	assert.deepEqual(h.failover.getStatus().chain, []);
});

test("image and oversized requests skip routes that cannot serve them", async () => {
	const imageInfo = new Map([
		["p2::m2", { inputModalities: ["text"], context: { contextWindow: 200_000 } }],
		["p3::m3", { inputModalities: ["text", "image"], context: { contextWindow: 200_000 } }]
	]);
	const image = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }]),
		resolveModelInfo: (provider, model) => imageInfo.get(routeKey({ provider, model })) ?? null
	});
	const imageChunks = await image.run({
		provider: "p1",
		model: "m1",
		sessionId: "image",
		messages: [{ role: "user", content: [{ type: "image", mimeType: "image/png" }] }]
	});
	assert.equal(image.calls[0].provider, "p3");
	assert.match(JSON.stringify(imageChunks), /fallback:p3\/m3/);

	const contextInfo = new Map([
		["p2::m2", { inputModalities: ["text"], context: { contextWindow: 12_000 } }],
		["p3::m3", { inputModalities: ["text"], context: { contextWindow: 128_000 } }]
	]);
	const context = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }]),
		resolveModelInfo: (provider, model) => contextInfo.get(routeKey({ provider, model })) ?? null
	});
	await context.run({
		provider: "p1",
		model: "m1",
		sessionId: "context",
		messages: [{ role: "user", content: [{ type: "text", text: "x".repeat(40_000) }] }]
	});
	assert.equal(context.calls[0].provider, "p3");
});

test("an unresolved fallback model is skipped instead of sending a request blind", async () => {
	const h = harness({
		config: { ...BASE, failoverProactive: true },
		snapshot: snapshotOf([{ id: "p1", status: "ok", windows: [windowOf(100)] }]),
		resolveModelInfo: (provider, model) => (routeKey({ provider, model }) === "p3::m3" ? { inputModalities: ["text"] } : null)
	});
	await h.run({ provider: "p1", model: "m1", sessionId: "unknown", messages: [] });
	assert.deepEqual(h.calls.map((call) => call.provider), ["p3"]);
});

test("the balance policy is explicit and disabled by default", async () => {
	const blocked = (id, balance = false) => ({
		id,
		status: "ok",
		windows: [windowOf(100)],
		...(balance ? { balance: { amount: 10 } } : {})
	});
	const snapshot = snapshotOf([blocked("p1"), blocked("p2", true)]);
	const never = harness({
		config: { ...BASE, failoverProactive: true, failoverChain: [{ provider: "p2", model: "m2" }] },
		snapshot
	});
	await never.run(
		{ provider: "p1", model: "m1", sessionId: "balance-never", messages: [] },
		{ chunks: [{ type: "text-delta", text: "primary-without-balance" }] }
	);
	assert.deepEqual(never.calls, []);
	assert.equal(never.failover.getStatus().lastDecision, null);

	const allowed = harness({
		config: {
			...BASE,
			failoverProactive: true,
			failoverChain: [{ provider: "p2", model: "m2" }],
			failoverBalancePolicy: "when-all-blocked"
		},
		snapshot
	});
	await allowed.run(
		{ provider: "p1", model: "m1", sessionId: "balance-allowed", messages: [] },
		{ chunks: [{ type: "text-delta", text: "should-not-run" }] }
	);
	assert.deepEqual(allowed.calls, [{ provider: "p2", model: "m2" }]);
	assert.equal(allowed.failover.getStatus().lastDecision.balance, true);
});

test("a half-open probe is claimed once and another request stays on the fallback", async () => {
	const h = harness({ config: { ...BASE, failoverCooldownMs: 1_000 } });
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "probe", messages: [] },
		{ throw: quotaError() }
	);
	assert.equal(h.failover.getStatus().health.find((entry) => entry.provider === "p1").blocked, true);

	h.state.clock += 1_001;
	let release;
	const gate = new Promise((resolve) => {
		release = resolve;
	});
	const gated = (async function* () {
		yield { type: "text-delta", text: "probe-started" };
		await gate;
		yield okFinish();
	})();
	const first = h.open({ provider: "p1", model: "m1", sessionId: "probe", messages: [] }, { stream: gated });
	const firstChunk = await first.next();
	assert.match(JSON.stringify(firstChunk.value), /probe-started/);
	assert.equal(h.failover.getStatus().health.find((entry) => entry.provider === "p1").halfOpen, true);

	const concurrent = await h.run({ provider: "p1", model: "m1", sessionId: "probe", messages: [] });
	assert.deepEqual(h.calls.at(-1), { provider: "p2", model: "m2" });
	assert.match(JSON.stringify(concurrent), /fallback:p2\/m2/);

	release();
	for await (const _chunk of first) {
		// drain the probe so the success is committed
	}
	assert.equal(h.failover.getStatus().health.some((entry) => entry.provider === "p1"), false);
});
