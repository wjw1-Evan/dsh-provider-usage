// Several conversations may run at the same time, each with its own model
// selection. Failover must keep them isolated: a switch in one conversation
// writes only that conversation's selection, a manual pick in one never
// disturbs another, request budgets are per request, and health (subscription
// level) is the one state shared on purpose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LIVE_SESSION_MS, installFailover } from "../lib/failover.js";

const T0 = 1_000_000;

const okFinish = () => ({ type: "finish", reason: { kind: "completed" } });
const quotaError = (message = "subscription window exhausted") => Object.assign(new Error(message), { code: "QUOTA" });
const json = (chunks) => JSON.stringify(chunks);

async function* streamFrom(plan = {}) {
	if (plan.throw !== undefined) throw plan.throw;
	for (const chunk of plan.chunks ?? []) yield chunk;
	yield plan.finish ?? okFinish();
}

/**
 * A two-conversation harness. `calls` records the session id too, so a test
 * can tell which conversation dispatched a replay, and every selection event
 * lands in `log` exactly like the real synchronous session append.
 */
function harness(options = {}) {
	const listeners = new Map();
	const state = { clock: options.clock ?? T0 };
	const calls = [];
	const log = [];
	const agents = new Map();
	let seqCounter = 0;

	const sessionFor = (sessionId) => ({
		append(type, data) {
			const seq = ++seqCounter;
			const entry = { sessionId, seq, type, data };
			log.push(entry);
			for (const callback of listeners.get("session/event") ?? []) {
				callback({ id: sessionId }, { seq, type, data });
			}
			return { seq, type, data };
		}
	});

	const llm = {
		async listProviders() {
			return [];
		},
		async listModels() {
			return [];
		},
		async resolveModelInfo() {
			return { inputModalities: ["text"], context: { contextWindow: 200_000 } };
		},
		stream(request) {
			calls.push({ sessionId: request.sessionId, provider: request.provider, model: request.model });
			const plan = options.plans?.get(`${request.provider}/${request.model}`) ?? {};
			return streamFrom({
				chunks: [{ type: "text-delta", text: `fallback:${request.provider}/${request.model}` }],
				...plan
			});
		}
	};

	const ctx = {
		logger: { warn() {} },
		llm,
		agents: {
			get: (sessionId) => {
				if (!agents.has(sessionId)) agents.set(sessionId, { session: sessionFor(sessionId) });
				return agents.get(sessionId);
			}
		},
		on(name, callback) {
			const list = listeners.get(name) ?? [];
			list.push(callback);
			listeners.set(name, list);
			return () => {
				const index = list.indexOf(callback);
				if (index !== -1) list.splice(index, 1);
			};
		},
		effect: (fn) => fn(),
		get: (name) => (name === "llm" ? llm : null)
	};

	const failover = installFailover(ctx, {
		readConfig: () => options.config ?? {},
		getUsageSnapshot: () => null,
		syncSelection: (sessionId, route) => ctx.agents.get(sessionId)?.session.append("model/selection", route)?.seq ?? null,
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

	const selections = (sessionId) => log
		.filter((entry) => entry.sessionId === sessionId && entry.type === "model/selection")
		.map((entry) => `${entry.data.provider}/${entry.data.model}`);
	const userPick = (sessionId, provider, model) => {
		ctx.agents.get(sessionId).session.append("model/selection", { provider, model });
	};
	const activeFor = (sessionId) => failover.getStatus().active.find((entry) => entry.sessionId === sessionId);

	return { ctx, failover, calls, log, run, open, selections, userPick, activeFor, state };
}

const BASE = {
	failoverEnabled: true,
	failoverRetrySameRoute: 0,
	failoverChain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }],
	failoverProactive: false,
	failoverCooldownMs: 60_000
};

const request = (sessionId, provider = "p1", model = "m1", extra = {}) => ({
	provider,
	model,
	sessionId,
	messages: [],
	...extra
});

test("two conversations switch independently and write only their own selection", async () => {
	const h = harness({ config: BASE });
	const [a, b] = await Promise.all([
		h.run(request("chat-a"), { throw: quotaError() }),
		h.run(request("chat-b"), { throw: quotaError() })
	]);
	assert.ok(json(a).includes("fallback:p2/m2"), "chat A lands on the fallback");
	assert.ok(json(b).includes("fallback:p2/m2"), "chat B lands on the fallback");

	assert.deepEqual(h.selections("chat-a"), ["p2/m2"]);
	assert.deepEqual(h.selections("chat-b"), ["p2/m2"]);
	assert.equal(h.activeFor("chat-a").synced, true);
	assert.equal(h.activeFor("chat-b").synced, true);
	assert.deepEqual(h.activeFor("chat-a").primary, { provider: "p1", model: "m1" });
	assert.deepEqual(h.activeFor("chat-b").primary, { provider: "p1", model: "m1" });
});

test("conversations on different primaries keep their own primary and selection", async () => {
	const h = harness({ config: BASE });
	// A is using p1 and B is already on p2; both hit quota concurrently and
	// land on the same discovered fallback, but each conversation keeps its own
	// primary and writes only its own picker.
	const [a, b] = await Promise.all([
		h.run(request("left", "p1", "m1"), { throw: quotaError() }),
		h.run(request("right", "p2", "m2"), { throw: quotaError() })
	]);
	assert.ok(json(a).includes("fallback:"));
	assert.ok(json(b).includes("fallback:"));
	// Whatever fallback each conversation reaches (the shared health map may
	// block the first one's candidate for the other), the written selection is
	// exactly the route that served that conversation, never the other's.
	const lastCall = (sessionId) => h.calls.filter((call) => call.sessionId === sessionId).at(-1);
	assert.deepEqual(h.selections("left"), [`${lastCall("left").provider}/${lastCall("left").model}`]);
	assert.deepEqual(h.selections("right"), [`${lastCall("right").provider}/${lastCall("right").model}`]);
	assert.deepEqual(h.activeFor("left").primary, { provider: "p1", model: "m1" });
	assert.deepEqual(h.activeFor("right").primary, { provider: "p2", model: "m2" });
});

test("an exhausted subscription found by one conversation is skipped by another one", async () => {
	const h = harness({ config: BASE });
	await h.run(request("finder"), { throw: quotaError() });

	// The second conversation starts on the same subscription. It must skip the
	// blocked provider, but its own primary stays p1 so it can recover later.
	const chunks = await h.run(request("follower"));
	assert.ok(json(chunks).includes("fallback:p2/m2"));
	assert.deepEqual(h.selections("follower"), ["p2/m2"]);
	assert.deepEqual(h.activeFor("follower").primary, { provider: "p1", model: "m1" });

	// After the cooldown both recover to their own primary, still independently.
	h.state.clock += BASE.failoverCooldownMs + 1;
	const recovered = await h.run(request("follower", "p2", "m2"));
	assert.ok(json(recovered).includes("fallback:p1/m1"));
	assert.deepEqual(h.selections("follower"), ["p2/m2", "p1/m1"]);
	assert.deepEqual(h.activeFor("finder").primary, { provider: "p1", model: "m1" });
});

test("a manual pick in one conversation never clears another conversation's automatic route", async () => {
	const h = harness({ config: BASE });
	await Promise.all([
		h.run(request("auto"), { throw: quotaError() }),
		h.run(request("manual"), { throw: quotaError() })
	]);
	assert.equal(h.activeFor("auto").synced, true);
	assert.equal(h.activeFor("manual").synced, true);

	h.userPick("manual", "p3", "m3");
	assert.equal(h.activeFor("auto").synced, true, "the other conversation keeps its synced route");
	assert.equal(h.activeFor("manual").synced, false);

	// The untouched conversation still recovers to its primary on its own.
	h.state.clock += BASE.failoverCooldownMs + 1;
	await h.run(request("auto", "p2", "m2"));
	assert.deepEqual(h.selections("auto"), ["p2/m2", "p1/m1"]);
	assert.deepEqual(h.selections("manual"), ["p2/m2", "p3/m3"], "the manual pick is the last write");
});

test("a manual pick made while a switch is in flight is not overwritten", async () => {
	const h = harness({ config: BASE });
	let release;
	let reachedPrimary;
	const gate = new Promise((resolve) => { release = resolve; });
	const atPrimary = new Promise((resolve) => { reachedPrimary = resolve; });
	const primary = (async function* () {
		reachedPrimary();
		await gate;
		throw quotaError();
	})();
	const stream = h.open(request("chat-late"), { stream: primary });
	const iterator = stream[Symbol.asyncIterator]();
	// The request is parked on the gated primary attempt.
	const pending = iterator.next();
	await atPrimary;

	h.userPick("chat-late", "p3", "m3");
	release();
	await pending;
	while (!(await iterator.next()).done) {
		// drain the replay
	}

	// The turn itself may finish on the fallback it had already chosen, but the
	// user's newer selection must be the last thing the session sees.
	assert.deepEqual(h.selections("chat-late"), ["p3/m3"]);
	assert.equal(h.activeFor("chat-late").synced, false);
});

test("concurrent conversations keep independent switch budgets", async () => {
	const h = harness({
		config: BASE,
		plans: new Map([
			["p2/m2", { throw: quotaError() }]
		])
	});
	const [a, b] = await Promise.all([
		h.run(request("budget-a"), { throw: quotaError() }),
		h.run(request("budget-b"), { throw: quotaError() })
	]);
	// p1 → p2 → p3 for each conversation: a shared counter would stop one of
	// them at p2 (or make it swallow the other's failures).
	assert.ok(json(a).includes("fallback:p3/m3"));
	assert.ok(json(b).includes("fallback:p3/m3"));
	// The shared health map may let the second conversation skip p1, but each
	// request still spends its own three-attempt budget and reaches p3.
	const perSession = (sessionId) => h.calls.filter((call) => call.sessionId === sessionId).map((call) => call.provider);
	assert.equal(perSession("budget-a").at(-1), "p3");
	assert.equal(perSession("budget-b").at(-1), "p3");
	assert.ok(perSession("budget-a").length >= 2 && perSession("budget-b").length >= 2);
});

test("a background request in one conversation does not move another conversation's marker", async () => {
	const h = harness({ config: BASE });
	// Foreground conversation A switches p1 → p2 and owns the "current" marker.
	await h.run(request("foreground"), { throw: quotaError() });
	assert.deepEqual(h.failover.getStatus().current, {
		provider: "p2",
		model: "m2",
		usage: "p2",
		at: new Date(T0).toISOString()
	});

	// A background request in conversation B fails p2 and fails over to p3.
	const background = await h.run(request("background", "p2", "m2", { purpose: "session-title" }), { throw: quotaError() });
	assert.ok(json(background).includes("fallback:p3/m3"));
	assert.equal(h.selections("background").length, 0, "a background switch never moves a picker");
	assert.equal(h.failover.getStatus().current.provider, "p2", "the foreground conversation still owns the marker");
});


test("the status lists each live conversation's current route", async () => {
	const h = harness({ config: BASE });
	await Promise.all([
		h.run(request("live-a"), { throw: quotaError() }),
		h.run(request("live-b"), { throw: quotaError() })
	]);
	const sessions = h.failover.getStatus().currentSessions;
	assert.equal(sessions.length, 2);
	assert.deepEqual(sessions.map((entry) => entry.sessionId).sort(), ["live-a", "live-b"]);
	for (const entry of sessions) {
		assert.equal(entry.provider, "p2", "the route actually in use, not the primary");
		assert.equal(entry.model, "m2");
		assert.equal(entry.running, false);
		assert.equal(entry.at, new Date(T0).toISOString());
	}
});

test("a background request never shows up as a live conversation", async () => {
	const h = harness({ config: BASE });
	await h.run(request("title-only", "p1", "m1", { purpose: "session-title" }), { throw: quotaError() });
	assert.deepEqual(h.failover.getStatus().currentSessions, []);
});

test("a streaming conversation is marked running until the stream ends", async () => {
	const h = harness({ config: BASE });
	let release;
	let reached;
	const gate = new Promise((resolve) => { release = resolve; });
	const atPrimary = new Promise((resolve) => { reached = resolve; });
	const primary = (async function* () {
		reached();
		await gate;
		throw quotaError();
	})();
	const iterator = h.open(request("streaming"), { stream: primary })[Symbol.asyncIterator]();
	const pending = iterator.next();
	await atPrimary;
	let running = h.failover.getStatus().currentSessions;
	assert.equal(running.length, 1);
	assert.equal(running[0].running, true, "the status names the in-flight conversation");
	release();
	await pending;
	while (!(await iterator.next()).done) {
		// drain the fallback replay
	}
	running = h.failover.getStatus().currentSessions;
	assert.equal(running.length, 1);
	assert.equal(running[0].running, false, "the slot is released when the stream finishes");
});

test("an idle conversation drops out after the live window", async () => {
	const h = harness({ config: BASE });
	await h.run(request("idle-later"));
	assert.equal(h.failover.getStatus().currentSessions.length, 1);
	h.state.clock += LIVE_SESSION_MS + 1;
	assert.deepEqual(h.failover.getStatus().currentSessions, []);
});

test("current sessions are capped to the most recent conversations", async () => {
	const h = harness({ config: BASE });
	for (let index = 0; index < 9; index += 1) {
		h.state.clock += 1_000;
		await h.run(request(`many-${index}`));
	}
	const sessions = h.failover.getStatus().currentSessions;
	assert.equal(sessions.length, 8, "the payload stays bounded");
	assert.equal(sessions.some((entry) => entry.sessionId === "many-0"), false, "the oldest conversation is dropped first");
	assert.equal(sessions[0].sessionId, "many-8", "newest first");
});
