// The standalone collector mirrors the host's cache semantics: TTL,
// stale-while-revalidate, forced refreshes, in-flight joins and last-good data
// for transient vendor failures. Readers and clock are injected, so no network.
import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeDesktopConfig } from "../desktop/lib/config.mjs";
import { DEFAULT_DESKTOP_READERS, DESKTOP_PROVIDERS, createUsageCollector } from "../desktop/lib/usage.mjs";
import { ProviderError } from "../lib/providers.js";

const IDS = ["opencode-go", "command-code", "glm"];

function config(overrides = {}) {
	return normalizeDesktopConfig(overrides);
}

function provider(id, percent = 10, extra = {}) {
	return {
		id,
		name: id,
		short: id,
		status: "ok",
		account: null,
		plan: null,
		source: "test",
		requested: null,
		fallback: null,
		balance: null,
		windows: [{
			key: "weekly",
			labelKey: "window.weekly",
			hintKey: null,
			percent,
			status: "ok",
			resetsAt: null,
			windowMs: 604800000
		}],
		meta: {},
		...extra
	};
}

function deferred() {
	let resolve;
	let reject;
	const promise = new Promise((resolvePromise, rejectPromise) => {
		resolve = resolvePromise;
		reject = rejectPromise;
	});
	return { promise, resolve, reject };
}

function makeHarness(options = {}) {
	let clock = options.clock ?? 0;
	let current = config(options.config);
	const calls = Object.fromEntries(IDS.map((id) => [id, 0]));
	const modes = {};
	const readers = Object.fromEntries(IDS.map((id) => [id, async (input) => {
		calls[id] += 1;
		const mode = modes[id];
		if (typeof mode === "function") return mode({ calls: calls[id], input });
		if (mode instanceof Error) throw mode;
		return provider(id, 10 + calls[id]);
	}]));
	const collector = createUsageCollector({
		getConfig: () => current,
		resolveCredential: async () => null,
		readers,
		now: () => clock
	});
	return {
		collector,
		calls,
		modes,
		get clock() { return clock; },
		setClock(value) { clock = value; },
		advance(ms) { clock += ms; },
		setConfig(next) { current = config({ ...current, ...next }); },
		get config() { return current; }
	};
}

test("all enabled providers are collected once and reused inside the cache TTL", async () => {
	const harness = makeHarness({ clock: 1000 });
	const first = await harness.collector.collect(false);
	assert.equal(first.ok, true);
	assert.deepEqual(first.enabled, IDS);
	assert.deepEqual(first.providerOrder, IDS);
	assert.deepEqual(first.providers.map((entry) => entry.id), IDS);
	assert.deepEqual(first.errors, []);
	assert.equal(first.servedStale, false);
	assert.equal(first.fetchedAt, new Date(1000).toISOString());
	assert.deepEqual(harness.calls, { "opencode-go": 1, "command-code": 1, glm: 1 });

	harness.advance(10);
	const cached = await harness.collector.collect(false);
	assert.deepEqual(harness.calls, { "opencode-go": 1, "command-code": 1, glm: 1 });
	assert.equal(cached.providers[0].windows[0].percent, 11);
	assert.equal(cached.servedStale, false);
});

test("a forced refresh bypasses a fresh cache entry", async () => {
	const harness = makeHarness({ clock: 0 });
	await harness.collector.collect(false);
	const forced = await harness.collector.collect(true);
	assert.deepEqual(harness.calls, { "opencode-go": 2, "command-code": 2, glm: 2 });
	assert.equal(forced.providers[0].windows[0].percent, 12);
});

test("an expired entry is served stale while the background read refreshes it", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 100 } });
	const first = await harness.collector.collect(false);
	assert.equal(first.providers[0].windows[0].percent, 11);

	// Expire every entry naturally, then gate only this provider's refresh so
	// the stale answer must come from the previous snapshot, not the new read.
	const gate = deferred();
	harness.modes["opencode-go"] = () => gate.promise;
	harness.setClock(200);
	const stale = await harness.collector.collect(false);
	assert.equal(stale.servedStale, true);
	assert.equal(stale.providers[0].windows[0].percent, 11);
	assert.equal(harness.calls["opencode-go"], 2, "the refresh starts immediately");

	gate.resolve(provider("opencode-go", 13));
	await new Promise((resolve) => setImmediate(resolve));

	harness.setClock(201);
	const fresh = await harness.collector.collect(false);
	assert.equal(fresh.servedStale, false);
	assert.equal(fresh.providers[0].windows[0].percent, 13);
});

test("cacheMs 0 never serves stale data", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 0 } });
	await harness.collector.collect(false);
	harness.advance(1);
	const result = await harness.collector.collect(false);
	assert.equal(result.servedStale, false);
	assert.equal(harness.calls["opencode-go"], 2);
});

test("dataFetchedAt ages with the served data, not with each poll", async () => {
	const harness = makeHarness({ clock: 1_000, config: { cacheMs: 30_000 } });
	const fresh = await harness.collector.collect(true);
	assert.equal(fresh.dataFetchedAt, new Date(1_000).toISOString());
	assert.equal(fresh.fetchedAt, new Date(1_000).toISOString());

	harness.advance(60_000);
	const stale = await harness.collector.collect(false);
	assert.equal(stale.servedStale, true);
	// The poll ran at 61 s, but every number on screen was read at 1 s.
	assert.equal(stale.fetchedAt, new Date(61_000).toISOString());
	assert.equal(stale.dataFetchedAt, new Date(1_000).toISOString());
	// Nothing in the wire payload leaks the internal stamp.
	assert.equal("dataAt" in JSON.parse(JSON.stringify(stale.providers[0])), false);

	harness.advance(5_000);
	const forced = await harness.collector.collect(true);
	assert.equal(forced.servedStale, false);
	assert.equal(forced.dataFetchedAt, new Date(66_000).toISOString());
});

test("concurrent collections join the same in-flight provider read", async () => {
	const harness = makeHarness();
	const gate = deferred();
	harness.modes["opencode-go"] = () => gate.promise;
	const first = harness.collector.collect(true);
	const second = harness.collector.collect(true);
	assert.equal(harness.calls["opencode-go"], 1);
	gate.resolve(provider("opencode-go", 42));
	const [a, b] = await Promise.all([first, second]);
	assert.equal(a.providers[0].windows[0].percent, 42);
	assert.equal(b.providers[0].windows[0].percent, 42);
	assert.equal(harness.calls["opencode-go"], 1);
});

test("a transient failure reuses the last good snapshot and marks it stale", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 0 } });
	harness.modes["opencode-go"] = () => provider("opencode-go", 42);
	const first = await harness.collector.collect(false);
	assert.equal(first.providers[0].windows[0].percent, 42);

	harness.modes["opencode-go"] = new ProviderError("network-error", "offline");
	const fallback = await harness.collector.collect(true);
	assert.equal(fallback.ok, true);
	assert.equal(fallback.servedStale, true);
	assert.deepEqual(fallback.errors, []);
	const go = fallback.providers[0];
	assert.equal(go.status, "ok");
	assert.equal(go.servedStale, true);
	assert.equal(go.windows[0].percent, 42);

	harness.modes["opencode-go"] = new ProviderError("no-credential", "missing key");
	const hard = await harness.collector.collect(true);
	assert.equal(hard.ok, true);
	assert.equal(hard.providers[0].status, "error");
	assert.equal(hard.providers[0].code, "no-credential");
	assert.equal(hard.providers[0].servedStale, undefined);
	assert.deepEqual(hard.errors, [{ id: "opencode-go", code: "no-credential", error: "missing key", transient: false }]);

	// The hard failure cleared lastGood, so a later blip cannot resurrect it.
	harness.modes["opencode-go"] = new ProviderError("network-error", "offline again");
	const afterHard = await harness.collector.collect(true);
	assert.equal(afterHard.providers[0].status, "error");
	assert.equal(afterHard.servedStale, false);
});

test("changing a provider identity prevents old last-good data from leaking", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 0 } });
	harness.modes.glm = () => provider("glm", 77);
	await harness.collector.collect(false);

	harness.setConfig({ glmApiKeyEnv: "OTHER_GLM_KEY" });
	harness.modes.glm = new ProviderError("network-error", "offline");
	const result = await harness.collector.collect(true);
	const glm = result.providers.find((entry) => entry.id === "glm");
	assert.equal(glm.status, "error");
	assert.equal(glm.windows.length, 0);
});

test("carryBalance keeps the last balance when only the balance sub-request failed", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 0 } });
	harness.modes["opencode-go"] = () => provider("opencode-go", 10, {
		balance: { amount: 5.25, currency: "USD", labelKey: "balance.zen" }
	});
	await harness.collector.collect(false);
	harness.modes["opencode-go"] = () => provider("opencode-go", 11, {
		balance: null,
		meta: { balanceTransient: true }
	});
	const result = await harness.collector.collect(true);
	assert.equal(result.providers[0].windows[0].percent, 11);
	assert.deepEqual(result.providers[0].balance, { amount: 5.25, currency: "USD", labelKey: "balance.zen" });
});

test("invalidating a provider refreshes only that provider next time", async () => {
	const harness = makeHarness({ clock: 0 });
	await harness.collector.collect(false);
	harness.collector.invalidate("glm");
	const result = await harness.collector.collect(false);
	assert.deepEqual(harness.calls, { "opencode-go": 1, "command-code": 1, glm: 2 });
	assert.equal(result.providers.length, 3);
	assert.equal(harness.collector.stats().find((entry) => entry.id === "glm").hasValue, true);
});

test("read() answers one provider from the same cache, never stale when forced, and nothing when disabled", async () => {
	const harness = makeHarness({ clock: 1000 });
	const first = await harness.collector.read("glm", true);
	assert.equal(first.id, "glm");
	assert.deepEqual(harness.calls, { "opencode-go": 0, "command-code": 0, glm: 1 }, "only the provider asked for is read");
	assert.equal(await harness.collector.read("glm", false), first, "inside the cache window the same value is handed back");
	assert.equal(harness.calls.glm, 1);

	// Past the cache window an ordinary read is stale while it refreshes behind
	// the answer; the forced read joins that refresh and waits for it.
	harness.advance(60_000);
	const stale = await harness.collector.read("glm", false);
	assert.equal(stale.servedStale, true);
	const fresh = await harness.collector.read("glm", true);
	assert.notEqual(fresh.servedStale, true, "a forced read never decides on stale numbers");
	assert.equal(fresh.windows[0].percent, 12, "it is the refresh that was already on its way");
	assert.equal(harness.calls.glm, 2);

	// An invalidated entry is read afresh, and keeps its last good data as the fallback.
	harness.collector.invalidate("glm");
	const again = await harness.collector.read("glm", true);
	assert.equal(again.windows[0].percent, 13);
	assert.equal(harness.calls.glm, 3);

	harness.setConfig({ glmEnabled: false });
	assert.equal(await harness.collector.read("glm", true), null, "a disabled provider reads nothing");
	assert.equal(harness.calls.glm, 3);
});

test("disabling every provider yields an empty, non-error snapshot", async () => {
	const harness = makeHarness({
		config: {
			opencodeGoEnabled: false,
			commandCodeEnabled: false,
			glmEnabled: false,
			providerOrder: ["glm", "command-code", "opencode-go"]
		}
	});
	const result = await harness.collector.collect(false);
	assert.equal(result.ok, false);
	assert.deepEqual(result.providers, []);
	assert.deepEqual(result.enabled, []);
	assert.deepEqual(result.errors, []);
	assert.deepEqual(result.providerOrder, ["glm", "command-code", "opencode-go"]);
	assert.deepEqual(harness.calls, { "opencode-go": 0, "command-code": 0, glm: 0 });
});

test("provider metadata and the default reader map stay in sync", () => {
	assert.deepEqual(DESKTOP_PROVIDERS.map((entry) => entry.id), IDS);
	assert.deepEqual(Object.keys(DEFAULT_DESKTOP_READERS), IDS);
	assert.equal(typeof DEFAULT_DESKTOP_READERS["opencode-go"], "function");
});
