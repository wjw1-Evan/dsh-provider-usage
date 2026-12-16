// Insufficient balance in automatic failover. Two sides:
// - reactive: an ACCOUNT_QUOTA failure (the first-party account's prepaid
//   balance ran out) is already in the default onCodes, so the request
//   switches; with no candidate available the error still surfaces AND the
//   provider is remembered, so the next request does not retry it.
// - proactive: a usage snapshot with no subscription window and a spent
//   spendable balance (amount <= 0) is skipped before dispatch. Windows
//   govern when they exist, GLM has no cash balance, and OpenCode GO's
//   console balance only counts when extra usage is opted into.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFailover } from "../lib/failover.js";

const T0 = 1_000_000;

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const balanceFinish = () => ({
	type: "finish",
	reason: { kind: "error", failure: { code: "ACCOUNT_QUOTA", message: "当前请求的额度已用尽" } }
});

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
			const key = request.provider + "::" + request.model;
			return streamFrom(plans.get(key) ?? {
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
		readConfig: () => options.config ?? {},
		getUsageSnapshot: () => options.snapshot ?? null,
		refreshUsage: options.refreshUsage ?? null,
		healthStore: options.healthStore ?? null,
		accountGate: options.accountGate ?? null,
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
	return { ctx, failover, listeners, state, calls, open, run, llm };
}

const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [{ provider: "command-code", model: "cc" }],
	failoverProactive: true,
	failoverCooldownMs: 60_000
};

const FIRST_PARTY = { provider: "deepseek", model: "v4", sessionId: "s-balance", messages: [] };

test("an ACCOUNT_QUOTA failure on the first-party provider switches and is remembered", async () => {
	const h = harness({
		config: BASE,
		snapshot: snapshotOf([{ id: "command-code", status: "ok", windows: [windowOf(10)], balance: { amount: 5 } }])
	});
	const chunks = await h.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(h.calls, [{ provider: "command-code", model: "cc" }], "the request replays on the chain");
	assert.match(JSON.stringify(chunks), /fallback:command-code\/cc/);
	assert.equal(h.failover.getStatus().lastDecision.reason, "quota");
	assert.deepEqual(
		h.failover.getStatus().health.map((entry) => [entry.provider, entry.code, entry.blocked]),
		[["deepseek", "ACCOUNT_QUOTA", true]]
	);
});

test("ACCOUNT_QUOTA with no candidate surfaces, is remembered, and the next request skips the account", async () => {
	// The allowlist leaves the fallback out: only the selected primary may
	// bypass it, so there is no candidate the engine may dispatch.
	const config = {
		...BASE,
		failoverChain: [{ provider: "p2", model: "m2" }],
		failoverAllowedProviders: ["mop"]
	};
	const h = harness({ config });
	// No candidate: the original error surfaces, but the exhausted account is
	// recorded so the failure is not repeated on every request.
	const first = await h.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(h.calls, [], "no fallback is dispatched");
	assert.match(JSON.stringify(first), /ACCOUNT_QUOTA/);
	assert.deepEqual(
		h.failover.getStatus().health.map((entry) => entry.provider),
		["deepseek"]
	);
	// A candidate becomes usable (the operator widens the allowlist): the
	// primary is not retried — a dispatch would leak its visible delta.
	config.failoverAllowedProviders = [];
	const chunks = await h.run(FIRST_PARTY, {
		chunks: [{ type: "text-delta", text: "BAD" }],
		finish: balanceFinish()
	});
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }]);
	assert.equal(JSON.stringify(chunks).includes("BAD"), false, "the exhausted primary is skipped before dispatch");
	assert.match(JSON.stringify(chunks), /fallback:p2\/m2/);
});

test("a spent pay-as-you-go balance with no window is skipped proactively", async () => {
	const h = harness({
		config: BASE,
		snapshot: snapshotOf([{ id: "command-code", status: "ok", windows: [], balance: { amount: 0 } }])
	});
	const chunks = await h.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(h.calls, [], "the balance route is not sent a request it cannot pay for");
	assert.match(JSON.stringify(chunks), /ACCOUNT_QUOTA/);
	// A positive balance is usable.
	const funded = harness({
		config: BASE,
		snapshot: snapshotOf([{ id: "command-code", status: "ok", windows: [], balance: { amount: 0.01 } }])
	});
	const ok = await funded.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(funded.calls, [{ provider: "command-code", model: "cc" }]);
	assert.match(JSON.stringify(ok), /fallback:command-code\/cc/);
});

test("subscription windows govern when they exist, even with a spent balance", async () => {
	const h = harness({
		config: BASE,
		snapshot: snapshotOf([{ id: "command-code", status: "ok", windows: [windowOf(10)], balance: { amount: 0 } }])
	});
	const chunks = await h.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(h.calls, [{ provider: "command-code", model: "cc" }]);
	assert.match(JSON.stringify(chunks), /fallback:command-code\/cc/);
});

test("GLM is plan-based and never balance-blocked", async () => {
	const h = harness({
		config: { ...BASE, failoverChain: [{ provider: "zai-coding-cn", model: "glm-5.4" }] },
		snapshot: snapshotOf([{ id: "glm", status: "ok", windows: [], balance: { amount: 0 } }])
	});
	const chunks = await h.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(h.calls, [{ provider: "zai-coding-cn", model: "glm-5.4" }]);
	assert.match(JSON.stringify(chunks), /fallback:zai-coding-cn\/glm-5\.4/);
});

test("OpenCode GO's console balance only blocks when extra usage is opted into", async () => {
	const noConsent = harness({
		config: { ...BASE, failoverChain: [{ provider: "opencode-go", model: "og" }] },
		snapshot: snapshotOf([{ id: "opencode-go", status: "ok", windows: [], balance: { amount: 0 } }])
	});
	const chunks = await noConsent.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(noConsent.calls, [{ provider: "opencode-go", model: "og" }], "without consent the balance is not the route's meter");
	assert.match(JSON.stringify(chunks), /fallback:opencode-go\/og/);

	const consented = harness({
		config: { ...BASE, failoverChain: [{ provider: "opencode-go", model: "og" }], failoverOpencodeExtraUsage: true },
		snapshot: snapshotOf([{ id: "opencode-go", status: "ok", windows: [], balance: { amount: 0 } }])
	});
	const held = await consented.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(consented.calls, [], "with consent a spent balance blocks the route");
	assert.match(JSON.stringify(held), /ACCOUNT_QUOTA/);
});

test("a stale snapshot never blocks on balance", async () => {
	const h = harness({
		config: BASE,
		snapshot: snapshotOf([{ id: "command-code", status: "ok", windows: [], balance: { amount: 0 } }], T0 - 11 * 60_000)
	});
	const chunks = await h.run(FIRST_PARTY, { finish: balanceFinish() });
	assert.deepEqual(h.calls, [{ provider: "command-code", model: "cc" }]);
	assert.match(JSON.stringify(chunks), /fallback:command-code\/cc/);
});

test("a first-party balance block survives a restart through the health store", async () => {
	const h = harness({
		config: { ...BASE, failoverChain: [{ provider: "p2", model: "m2" }] },
		healthStore: {
			load: () => [{
				provider: "deepseek",
				blockedUntil: T0 + 60_000,
				probeUntil: 0,
				code: "ACCOUNT_QUOTA",
				strikes: 1,
				lastFailureAt: T0,
				message: "当前请求的额度已用尽"
			}],
			loadSessions: () => [],
			save: () => true
		}
	});
	const status = h.failover.getStatus();
	assert.deepEqual(
		status.health.map((entry) => [entry.provider, entry.code, entry.blocked]),
		[["deepseek", "ACCOUNT_QUOTA", true]]
	);
	const chunks = await h.run(FIRST_PARTY, {
		chunks: [{ type: "text-delta", text: "BAD" }],
		finish: balanceFinish()
	});
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }], "the restored block routes around the account right away");
	assert.equal(JSON.stringify(chunks).includes("BAD"), false);
});

test("a balance route still obeys the account wallet gate", async () => {
	let blocked = false;
	const h = harness({
		config: { ...BASE, failoverBalancePolicy: "when-all-blocked", failoverChain: [{ provider: "p2", model: "m2" }] },
		snapshot: snapshotOf([{ id: "p2", status: "ok", windows: [windowOf(100)], balance: { amount: 10 } }]),
		accountGate: { blocked: () => blocked, refresh: () => Promise.resolve() }
	});
	const request = { provider: "p1", model: "m1", sessionId: "balance-gate", messages: [] };
	await h.run(request, { throw: Object.assign(new Error("p1 quota"), { code: "QUOTA" }) });
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }], "the balance route is used while the wallet is usable");
	assert.equal(h.failover.getStatus().active[0].active.provider, "p2");

	blocked = true;
	const before = h.calls.length;
	const chunks = await h.run(request, { chunks: [{ type: "text-delta", text: "primary-only" }] });
	assert.equal(h.calls.length, before, "an empty wallet is not dispatched as a balance route");
	assert.match(JSON.stringify(chunks), /primary-only/);
});

test("the balance pass does not replay a route that already failed normally", async () => {
	const h = harness({
		config: { ...BASE, failoverBalancePolicy: "when-all-blocked", failoverChain: [{ provider: "p2", model: "m2" }] },
		snapshot: snapshotOf([{ id: "p2", status: "ok", windows: [windowOf(10)], balance: { amount: 10 } }]),
		plans: new Map([["p2::m2", { throw: Object.assign(new Error("p2 quota"), { code: "QUOTA" }) }]])
	});
	await h.run(
		{ provider: "p1", model: "m1", sessionId: "balance-replay", messages: [] },
		{ throw: Object.assign(new Error("p1 quota"), { code: "QUOTA" }) }
	);
	assert.deepEqual(h.calls, [{ provider: "p2", model: "m2" }], "the failed route is not dispatched twice");
});
