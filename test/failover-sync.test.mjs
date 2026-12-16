// Automatic route changes are written back to the session's model selection
// (a `model/selection` event), so the composer's model picker follows the
// fallback and switches back when the primary recovers. The fake session here
// mirrors the real wiring in lib/index.js: session.append publishes its
// session/event synchronously, which is exactly what the engine's manual-pick
// detection has to distinguish from its own writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installFailover, routeKey } from "../lib/failover.js";

const T0 = 1_000_000;

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const quotaError = (message = "subscription window exhausted") => Object.assign(new Error(message), { code: "QUOTA" });
const json = (chunks) => JSON.stringify(chunks);

async function* streamFrom(plan = {}) {
	if (plan.throw !== undefined) throw plan.throw;
	for (const chunk of plan.chunks ?? []) yield chunk;
	yield plan.finish ?? okFinish();
}

function harness(options = {}) {
	const listeners = new Map();
	const state = { clock: options.clock ?? T0 };
	const calls = [];
	const plans = options.plans ?? new Map();
	const log = [];
	const agents = new Map();
	let seqCounter = 0;

	const sessionFor = (sessionId) => ({
		append(type, data) {
			const seq = ++seqCounter;
			const entry = { sessionId, seq, type, data };
			log.push(entry);
			// Real sessions publish synchronously inside append.
			for (const callback of listeners.get("session/event") ?? []) {
				callback({ id: sessionId }, { seq, type, data });
			}
			return { seq, type, data };
		}
	});

	const llm = {
		async listProviders() {
			return options.providers ?? [];
		},
		async listModels(provider) {
			return options.models?.[provider] ?? [];
		},
		async resolveModelInfo() {
			return { inputModalities: ["text"], context: { contextWindow: 200_000 } };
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
		// Mirrors lib/index.js syncSessionSelection: append and return the seq.
		agents: {
			get: (sessionId) => {
				if (options.agents === null) return null;
				if (!agents.has(sessionId)) agents.set(sessionId, { session: sessionFor(sessionId) });
				return agents.get(sessionId);
			}
		},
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
		syncSelection: options.syncSelection === undefined
			? (sessionId, route) => ctx.agents.get(sessionId)?.session.append("model/selection", route)?.seq ?? null
			: options.syncSelection,
		logger: ctx.logger,
		now: () => state.clock
	});

	// A user picking a model in the composer (never through the engine).
	const userPick = (sessionId, route) => {
		ctx.agents.get(sessionId).session.append("model/selection", route);
	};

	const run = async (request, primaryPlan = {}) => {
		const list = listeners.get("llm/stream") ?? [];
		assert.equal(list.length, 1, "one llm/stream listener");
		const chunks = [];
		const primary = primaryPlan.stream ?? streamFrom(primaryPlan);
		for await (const chunk of list[0](request, () => primary)) chunks.push(chunk);
		return chunks;
	};
	const selections = (sessionId) => log.filter((entry) => entry.sessionId === sessionId && entry.type === "model/selection");
	return { ctx, failover, listeners, state, calls, run, log, selections, agents, userPick };
}

const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }],
	failoverProactive: false,
	failoverCooldownMs: 0
};

const quotaRequest = (sessionId, extra = {}) => ({
	provider: "p1",
	model: "m1",
	sessionId,
	messages: [],
	...extra
});

test("an automatic switch writes the fallback into the session's model selection", async () => {
	const h = harness({ config: BASE });
	const chunks = await h.run(quotaRequest("s1"), { throw: quotaError() });
	assert.ok(json(chunks).includes("fallback:p2/m2"));
	const written = h.selections("s1");
	assert.equal(written.length, 1, "exactly one selection write");
	assert.deepEqual(written[0].data, { provider: "p2", model: "m2" });
	assert.equal(h.failover.getStatus().active[0].synced, true);
});

test("the selection recovers back to the primary when it is healthy again", async () => {
	const h = harness({ config: BASE });
	await h.run(quotaRequest("recover"), { throw: quotaError() });

	// The next step resolves on the synced fallback, and the engine switches
	// the selection back to the recovered primary.
	const chunks = await h.run(quotaRequest("recover", { provider: "p2", model: "m2" }));
	assert.ok(json(chunks).includes("fallback:p1/m1"));
	const written = h.selections("recover").map((entry) => entry.data);
	assert.deepEqual(written, [
		{ provider: "p2", model: "m2" },
		{ provider: "p1", model: "m1" }
	]);
	assert.equal(h.failover.getStatus().lastDecision.reason, "recovered");
});

test("the engine's own selection events never look like a manual pick", async () => {
	const h = harness({ config: BASE });
	await h.run(quotaRequest("own"), { throw: quotaError() });
	const written = h.selections("own");
	assert.equal(written.length, 1);

	// Replay the engine's own event through the listener (as an observer that
	// sees the session log again would): it must be recognized, not treated as
	// a user pick.
	for (const callback of h.listeners.get("session/event") ?? []) {
		callback({ id: "own" }, { seq: written[0].seq, type: written[0].type, data: written[0].data });
	}

	const chunks = await h.run(quotaRequest("own", { provider: "p2", model: "m2" }));
	assert.ok(json(chunks).includes("fallback:p1/m1"), "the primary still recovers over its own synced route");
	assert.equal(h.selections("own").length, 2);
});

test("a manual pick stops the auto sync and stays sticky", async () => {
	const h = harness({ config: BASE });
	await h.run(quotaRequest("manual"), { throw: quotaError() });
	assert.equal(h.selections("manual").length, 1);

	// The user confirms the same fallback by hand: the engine must stop owning
	// this route, so it stays sticky instead of auto-recovering the primary.
	h.userPick("manual", { provider: "p2", model: "m2" });
	assert.equal(h.failover.getStatus().active[0].synced, false);

	const dispatchedBefore = h.calls.length;
	// Two entries so far: the engine's automatic write and the user's pick.
	const writesBefore = h.selections("manual").length;
	const chunks = await h.run(quotaRequest("manual", { provider: "p2", model: "m2" }), {
		chunks: [{ type: "text-delta", text: "caller-stream" }]
	});
	assert.ok(json(chunks).includes("caller-stream"), "a sticky route uses the caller stream");
	assert.equal(h.calls.length, dispatchedBefore, "the sticky replay is not dispatched again");
	assert.equal(h.selections("manual").length, writesBefore, "no automatic write after a manual pick");
	assert.equal(h.failover.getStatus().lastDecision.reason, "quota", "no recovery decision");
	assert.deepEqual(h.failover.getStatus().active[0].primary, { provider: "p1", model: "m1" });
});

test("a manual pick of a different route resets the session like any user switch", async () => {
	const h = harness({ config: BASE });
	await h.run(quotaRequest("hand"), { throw: quotaError() });
	h.userPick("hand", { provider: "p3", model: "m3" });

	const chunks = await h.run(quotaRequest("hand", { provider: "p3", model: "m3" }), {
		chunks: [{ type: "text-delta", text: "caller-stream" }]
	});
	assert.ok(json(chunks).includes("caller-stream"));
	assert.deepEqual(h.failover.getStatus().active[0].primary, { provider: "p3", model: "m3" });
	assert.equal(h.failover.getStatus().active[0].synced, false);
});

test("background requests switch routes but never write the selection", async () => {
	const h = harness({ config: BASE });
	const chunks = await h.run(quotaRequest("title", { purpose: "session-title" }), { throw: quotaError() });
	assert.ok(json(chunks).includes("fallback:p2/m2"), "the request itself still fails over");
	assert.equal(h.selections("title").length, 0, "a background switch must not move the picker");
	assert.equal(h.failover.getStatus().active[0].synced, false);

	// The next foreground request resolves on the untouched primary and is
	// served directly: nothing was written behind the user's back.
	const dispatchedBefore = h.calls.length;
	await h.run(quotaRequest("title"));
	assert.equal(h.calls.length, dispatchedBefore, "the foreground request stays on the primary");
	assert.equal(h.selections("title").length, 0);
});

test("turning failoverSyncSelection off restores the old silent behavior", async () => {
	const h = harness({ config: { ...BASE, failoverSyncSelection: false } });
	const chunks = await h.run(quotaRequest("silent"), { throw: quotaError() });
	assert.ok(json(chunks).includes("fallback:p2/m2"));
	assert.equal(h.selections("silent").length, 0);
	assert.equal(h.failover.getStatus().active[0].synced, false);
});

test("a synced fallback does not bypass the provider allowlist", async () => {
	const config = { ...BASE };
	const h = harness({ config });
	await h.run(quotaRequest("allow"), { throw: quotaError() });
	assert.deepEqual(h.selections("allow").map((entry) => entry.data), [{ provider: "p2", model: "m2" }]);

	// Narrow the allowlist while the next step resolves on the engine's own
	// synced fallback: it is automatic, so it must not be exempt like a user pick.
	config.failoverAllowedProviders = ["p3"];
	const chunks = await h.run(quotaRequest("allow", { provider: "p2", model: "m2" }));
	assert.ok(json(chunks).includes("fallback:p3/m3"), "the disallowed synced route is skipped");
	assert.deepEqual(
		h.selections("allow").map((entry) => entry.data).at(-1),
		{ provider: "p3", model: "m3" }
	);
});

test("a failing write-back never breaks the request", async () => {
	const h = harness({
		config: BASE,
		syncSelection: () => {
			throw new Error("session is closed");
		}
	});
	const chunks = await h.run(quotaRequest("broken"), { throw: quotaError() });
	assert.ok(json(chunks).includes("fallback:p2/m2"), "the failover itself still works");
	assert.equal(h.selections("broken").length, 0);
	assert.equal(h.failover.getStatus().active[0].synced, false);
});

test("a session without a live agent is left alone", async () => {
	const h = harness({ config: BASE, agents: null });
	const chunks = await h.run(quotaRequest("orphan"), { throw: quotaError() });
	assert.ok(json(chunks).includes("fallback:p2/m2"));
	assert.equal(h.log.length, 0);
});

test("the synced selection survives a restart and still recovers", async () => {
	let savedSessions = [];
	const store = {
		load: () => [],
		save: (records, sessions) => {
			savedSessions = Array.isArray(sessions) ? sessions : [];
			return true;
		},
		loadSessions: () => savedSessions
	};
	const first = harness({ config: BASE, healthStore: store });
	await first.run(quotaRequest("restart"), { throw: quotaError() });
	assert.equal(savedSessions.length, 1);
	assert.deepEqual(savedSessions[0].autoRoute, { provider: "p2", model: "m2" });
	assert.deepEqual(savedSessions[0].primary, { provider: "p1", model: "m1" });

	// A fresh engine restores the session snapshot, so the fallback stays an
	// automatic choice: the primary may recover over it.
	const second = harness({ config: BASE, healthStore: store });
	const chunks = await second.run(quotaRequest("restart", { provider: "p2", model: "m2" }));
	assert.ok(json(chunks).includes("fallback:p1/m1"), "the restored session recovers to its primary");
	const written = second.selections("restart").map((entry) => entry.data);
	assert.deepEqual(written, [{ provider: "p1", model: "m1" }]);
	assert.equal(second.failover.getStatus().lastDecision.reason, "recovered");
});

test("a manual pick that confirms the fallback is persisted, so a restart does not override it", async () => {
	let savedSessions = [];
	const store = {
		load: () => [],
		save: (_records, sessions) => {
			savedSessions = Array.isArray(sessions) ? sessions : [];
			return true;
		},
		loadSessions: () => savedSessions
	};
	const first = harness({ config: BASE, healthStore: store });
	await first.run(quotaRequest("manual-restart"), { throw: quotaError() });
	assert.equal(savedSessions.length, 1, "the automatic switch is saved");
	first.userPick("manual-restart", { provider: "p2", model: "m2" });
	assert.deepEqual(savedSessions, [], "the manual pick clears the automatic marker on disk too");

	// Without the persisted clear the restored session looks automatic and the
	// primary is written back over the user's own choice.
	const second = harness({ config: BASE, healthStore: store });
	const writesBefore = second.selections("manual-restart").length;
	await second.run(
		quotaRequest("manual-restart", { provider: "p2", model: "m2" }),
		{ chunks: [{ type: "text-delta", text: "caller-stream" }] }
	);
	assert.equal(second.selections("manual-restart").length, writesBefore, "no automatic write after restart");
});

test("dispose detaches the session/event listener", async () => {
	const h = harness({ config: BASE });
	h.failover.dispose();
	assert.equal((h.listeners.get("session/event") ?? []).length, 0);
});
