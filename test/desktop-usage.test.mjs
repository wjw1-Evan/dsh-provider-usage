// The standalone collector mirrors the host's cache semantics: TTL,
// stale-while-revalidate, forced refreshes, in-flight joins and last-good data
// for transient vendor failures. Readers and clock are injected, so no network.
import { test } from "node:test";
import assert from "node:assert/strict";

import { normalizeDesktopConfig } from "../desktop/lib/config.mjs";
import { DEFAULT_DESKTOP_READERS, DESKTOP_PROVIDERS, createUsageCollector } from "../desktop/lib/usage.mjs";
import { ProviderError } from "../lib/providers.js";
import { installWire, kimiFixture } from "./support/harness.mjs";

const IDS = ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"];

/** Per-provider read counts, with the given providers changed from zero. */
function callsOf(counts = {}) {
	return Object.fromEntries(IDS.map((id) => [id, counts[id] ?? 0]));
}

/** The provider with this id from a snapshot. */
function providerById(providers, id) {
	return providers.find((entry) => entry.id === id);
}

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
	assert.deepEqual(harness.calls, callsOf({ deepseek: 1, "opencode-go": 1, "command-code": 1, glm: 1, kimi: 1, minimax: 1 }));

	harness.advance(10);
	const cached = await harness.collector.collect(false);
	assert.deepEqual(harness.calls, callsOf({ deepseek: 1, "opencode-go": 1, "command-code": 1, glm: 1, kimi: 1, minimax: 1 }));
	assert.equal(providerById(cached.providers, "opencode-go").windows[0].percent, 11);
	assert.equal(cached.servedStale, false);
});

test("a forced refresh bypasses a fresh cache entry", async () => {
	const harness = makeHarness({ clock: 0 });
	await harness.collector.collect(false);
	const forced = await harness.collector.collect(true);
	assert.deepEqual(harness.calls, callsOf({ deepseek: 2, "opencode-go": 2, "command-code": 2, glm: 2, kimi: 2, minimax: 2 }));
	assert.equal(providerById(forced.providers, "opencode-go").windows[0].percent, 12);
});

test("an expired entry is served stale while the background read refreshes it", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 100 } });
	const first = await harness.collector.collect(false);
	assert.equal(providerById(first.providers, "opencode-go").windows[0].percent, 11);

	// Expire every entry naturally, then gate only this provider's refresh so
	// the stale answer must come from the previous snapshot, not the new read.
	const gate = deferred();
	harness.modes["opencode-go"] = () => gate.promise;
	harness.setClock(200);
	const stale = await harness.collector.collect(false);
	assert.equal(stale.servedStale, true);
	assert.equal(providerById(stale.providers, "opencode-go").windows[0].percent, 11);
	assert.equal(harness.calls["opencode-go"], 2, "the refresh starts immediately");

	gate.resolve(provider("opencode-go", 13));
	await new Promise((resolve) => setImmediate(resolve));

	harness.setClock(201);
	const fresh = await harness.collector.collect(false);
	assert.equal(fresh.servedStale, false);
	assert.equal(providerById(fresh.providers, "opencode-go").windows[0].percent, 13);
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
	assert.equal("dataAt" in JSON.parse(JSON.stringify(providerById(stale.providers, "opencode-go"))), false);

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
	assert.equal(providerById(a.providers, "opencode-go").windows[0].percent, 42);
	assert.equal(providerById(b.providers, "opencode-go").windows[0].percent, 42);
	assert.equal(harness.calls["opencode-go"], 1);
});

test("a transient failure reuses the last good snapshot and marks it stale", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 0 } });
	harness.modes["opencode-go"] = () => provider("opencode-go", 42);
	const first = await harness.collector.collect(false);
	assert.equal(providerById(first.providers, "opencode-go").windows[0].percent, 42);

	harness.modes["opencode-go"] = new ProviderError("network-error", "offline");
	harness.advance(10_000);
	const fallback = await harness.collector.collect(true);
	assert.equal(fallback.ok, true);
	assert.equal(fallback.servedStale, true);
	assert.deepEqual(fallback.errors, []);
	const go = providerById(fallback.providers, "opencode-go");
	assert.equal(go.status, "ok");
	assert.equal(go.servedStale, true);
	assert.equal(go.windows[0].percent, 42);
	assert.equal(fallback.dataFetchedAt, first.dataFetchedAt);
	harness.advance(10_000);
	harness.collector.invalidate("opencode-go");
	assert.equal((await harness.collector.collect(true)).dataFetchedAt, first.dataFetchedAt);

	harness.modes["opencode-go"] = new ProviderError("no-credential", "missing key");
	const hard = await harness.collector.collect(true);
	assert.equal(hard.ok, true);
	assert.equal(providerById(hard.providers, "opencode-go").status, "error");
	assert.equal(providerById(hard.providers, "opencode-go").code, "no-credential");
	assert.equal(providerById(hard.providers, "opencode-go").servedStale, undefined);
	assert.deepEqual(hard.errors, [{ id: "opencode-go", code: "no-credential", error: "missing key", transient: false }]);

	// The hard failure cleared lastGood, so a later blip cannot resurrect it.
	harness.modes["opencode-go"] = new ProviderError("network-error", "offline again");
	const afterHard = await harness.collector.collect(true);
	assert.equal(providerById(afterHard.providers, "opencode-go").status, "error");
	assert.equal(afterHard.servedStale, false);
});

test("changing a provider identity prevents old last-good data from leaking", async () => {
	const harness = makeHarness({ clock: 0, config: { cacheMs: 0 } });
	harness.modes.glm = () => provider("glm", 77);
	await harness.collector.collect(false);

	harness.setConfig({ glmApiKeyEnv: "GLM_TEAM_KEY" });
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
	assert.equal(providerById(result.providers, "opencode-go").windows[0].percent, 11);
	assert.deepEqual(providerById(result.providers, "opencode-go").balance, { amount: 5.25, currency: "USD", labelKey: "balance.zen" });
});

test("invalidating a provider refreshes only that provider next time", async () => {
	const harness = makeHarness({ clock: 0 });
	await harness.collector.collect(false);
	harness.collector.invalidate("glm");
	const result = await harness.collector.collect(false);
	assert.deepEqual(harness.calls, callsOf({ deepseek: 1, "opencode-go": 1, "command-code": 1, glm: 2, kimi: 1, minimax: 1 }));
	assert.equal(result.providers.length, 6);
	assert.equal(harness.collector.stats().find((entry) => entry.id === "glm").hasValue, true);
});

test("a settings save drops only the providers whose identity changed", async () => {
	const harness = makeHarness({ clock: 0 });
	await harness.collector.collect(false);

	// Language, cadence and visibility are not part of any provider's identity.
	const previous = harness.config;
	harness.setConfig({ locale: "en", refreshMs: 120000, cacheMs: 45000, showBalances: false });
	assert.deepEqual(harness.collector.invalidateChanged(previous), []);
	await harness.collector.collect(false);
	assert.deepEqual(harness.calls, callsOf({ deepseek: 1, "opencode-go": 1, "command-code": 1, glm: 1, kimi: 1, minimax: 1 }), "no upstream request for a cosmetic change");

	// A host or region change is, for that provider only.
	const beforeRegion = harness.config;
	harness.setConfig({ kimiRegion: "cn", glmRegion: "bigmodel" });
	assert.deepEqual(harness.collector.invalidateChanged(beforeRegion).sort(), ["glm", "kimi"]);
	await harness.collector.collect(false);
	assert.deepEqual(harness.calls, callsOf({ deepseek: 1, "opencode-go": 1, "command-code": 1, glm: 2, kimi: 2, minimax: 1 }));

	// A key saved for one provider is part of that provider's identity alone:
	// the others keep their numbers instead of flashing "loading" again.
	const beforeKey = harness.config;
	harness.setConfig({ credentials: { KIMI_API_KEY: "sk-new" } });
	assert.deepEqual(harness.collector.invalidateChanged(beforeKey), ["kimi"]);
	const beforeGlmKey = harness.config;
	harness.setConfig({ credentials: { KIMI_API_KEY: "sk-new", ZAI_CODING_CN_API_KEY: "sk-glm" } });
	assert.deepEqual(harness.collector.invalidateChanged(beforeGlmKey), ["glm"]);

	// A credential name both vendors are configured to read belongs to both
	// (possible only with the custom-endpoints opt-in, since the name is
	// otherwise tied to one vendor's prefix).
	harness.setConfig({ customEndpoints: true });
	const beforeShared = harness.config;
	harness.setConfig({ glmApiKeyEnv: "KIMI_SHARED_KEY", kimiApiKeyEnv: "KIMI_SHARED_KEY", credentials: { KIMI_API_KEY: "sk-new", ZAI_CODING_CN_API_KEY: "sk-glm" } });
	harness.collector.invalidateChanged(beforeShared);
	const beforeSharedKey = harness.config;
	harness.setConfig({ credentials: { KIMI_API_KEY: "sk-new", ZAI_CODING_CN_API_KEY: "sk-glm", KIMI_SHARED_KEY: "sk-shared" } });
	assert.deepEqual(harness.collector.invalidateChanged(beforeSharedKey).sort(), ["glm", "kimi"]);
});

test("read() answers one provider from the same cache, never stale when forced, and nothing when disabled", async () => {
	const harness = makeHarness({ clock: 1000 });
	const first = await harness.collector.read("glm", true);
	assert.equal(first.id, "glm");
	assert.deepEqual(harness.calls, callsOf({ glm: 1 }), "only the provider asked for is read");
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
			deepseekEnabled: false,
			opencodeGoEnabled: false,
			commandCodeEnabled: false,
			glmEnabled: false,
			kimiEnabled: false,
			minimaxEnabled: false,
			providerOrder: ["glm", "command-code", "opencode-go"]
		}
	});
	const result = await harness.collector.collect(false);
	assert.equal(result.ok, false);
	assert.deepEqual(result.providers, []);
	assert.deepEqual(result.enabled, []);
	assert.deepEqual(result.errors, []);
	// A partial order keeps what it names first and appends the other providers.
	assert.deepEqual(result.providerOrder, ["glm", "command-code", "opencode-go", "deepseek", "kimi", "minimax"]);
	assert.deepEqual(harness.calls, callsOf());
});

test("provider metadata and the default reader map stay in sync", () => {
	assert.deepEqual(DESKTOP_PROVIDERS.map((entry) => entry.id), IDS);
	assert.deepEqual(Object.keys(DEFAULT_DESKTOP_READERS), IDS);
	assert.equal(typeof DEFAULT_DESKTOP_READERS["opencode-go"], "function");
});

/** A collector over the real adapters, the hermetic wire and an environment. */
function wireHarness(options = {}) {
	const wire = installWire(options.wire ?? {});
	const collector = createUsageCollector({
		getConfig: () => config({
			deepseekEnabled: false,
			opencodeGoEnabled: false,
			commandCodeEnabled: false,
			glmEnabled: false,
			kimiEnabled: true,
			minimaxEnabled: true,
			...(options.config ?? {})
		}),
		env: { KIMI_API_KEY: "sk-kimi", MINIMAX_API_KEY: "sk-minimax", ...(options.env ?? {}) },
		fetchImpl: (input, init) => globalThis.fetch(input, init)
	});
	return { collector, wire };
}

test("the panel reads Kimi Code and MiniMax through the shared two-host adapters", async () => {
	const { collector, wire } = wireHarness();
	const result = await collector.collect(true);
	assert.deepEqual(result.errors, []);
	const byId = Object.fromEntries(result.providers.map((provider) => [provider.id, provider]));

	assert.equal(byId.kimi.status, "ok");
	assert.deepEqual(byId.kimi.windows.map((window) => [window.key, window.percent]), [["five-hour", 12.5], ["weekly", 26], ["monthly", 50]]);
	assert.equal(byId.kimi.plan.name, "Allegretto", "the badge is the plan's own name for the level the vendor reports");
	assert.equal(byId.kimi.meta.regionKind, "cn", "the plain KIMI_API_KEY asks the China host first");

	assert.equal(byId.minimax.status, "ok");
	assert.deepEqual(byId.minimax.windows.map((window) => [window.key, window.percent]), [["five-hour", 4], ["weekly", 1]]);
	assert.equal(byId.minimax.plan.name, "Token Plan · TokenPlanPlus-年度会员");
	assert.equal(byId.minimax.meta.regionKind, "intl");
	assert.equal(byId.minimax.meta.quotaEndpoint, "token-plan-percent");

	assert.deepEqual(wire.requests.map((request) => request.url).sort(), [
		"https://api.kimi.com/coding/v1/usages",
		"https://api.minimax.io/backend/account/token_plan/remains_percent"
	]);
	const kimiRequest = wire.requests.find((request) => request.url.includes("api.kimi.com"));
	assert.match(kimiRequest.headers.get("authorization"), /^Bearer sk-/, "the key rides in the Authorization header");
});

test("a host-specific MiniMax credential asks the China host first", async () => {
	// No DSH model routes exist in the panel, so the credential's name is the
	// only signal that says which plan to ask before the other one.
	const { collector, wire } = wireHarness({
		env: { MINIMAX_API_KEY: "", MINIMAX_CN_API_KEY: "sk-cn" },
		wire: { minimax: { intl: null, cn: minimaxFixtureAnswer() } }
	});
	const result = await collector.collect(true);
	assert.deepEqual(result.errors, []);
	const minimax = result.providers.find((provider) => provider.id === "minimax");
	assert.equal(minimax.account.ref, "MINIMAX_CN_API_KEY");
	assert.equal(minimax.meta.regionKind, "cn");
	assert.equal(minimax.meta.regionHintFrom, "credential");
	const minimaxRequests = wire.requests.filter((request) => /api\.minimax/i.test(request.url));
	assert.deepEqual(minimaxRequests.map((request) => request.url), [
		"https://api.minimaxi.com/backend/account/token_plan/remains_percent"
	], "the China-named key is sent to its own host, which answered");
});

test("a wire blip keeps the last good numbers, a key both hosts refuse does not", async () => {
	const { collector, wire } = wireHarness();
	const first = await collector.collect(true);
	assert.equal(first.providers.length, 2);

	// Kimi fails on the wire: the panel keeps its numbers, marked stale,
	// instead of replacing the card with "fetch failed". MiniMax is refused by
	// both hosts: that is a setup the user has to see, never stale numbers.
	wire.state.kimiError = new TypeError("fetch failed");
	wire.state.minimax = { intl: null, cn: null };
	const second = await collector.collect(true);
	assert.equal(second.servedStale, true);
	const kimi = second.providers.find((provider) => provider.id === "kimi");
	assert.equal(kimi.status, "ok");
	assert.equal(kimi.servedStale, true);
	assert.deepEqual(kimi.windows.map((window) => window.percent), [12.5, 26, 50]);
	const minimax = second.providers.find((provider) => provider.id === "minimax");
	assert.equal(minimax.status, "error");
	assert.equal(minimax.code, "http-error");
	assert.equal(minimax.transient, undefined);
	assert.equal(minimax.servedStale, undefined);
	assert.deepEqual(second.errors.map((entry) => [entry.id, entry.code, entry.transient]), [["minimax", "http-error", false]]);

	// The refusal cleared lastGood, so a later blip cannot resurrect it.
	wire.state.kimiError = null;
	wire.state.minimaxError = new TypeError("fetch failed");
	const third = await collector.collect(true);
	assert.equal(third.providers.find((provider) => provider.id === "minimax").status, "error");
	assert.equal(third.providers.find((provider) => provider.id === "kimi").servedStale, undefined, "Kimi recovered on its own");
});

test("the region setting is part of a two-host provider's cache identity", async () => {
	let current = { kimiRegion: "auto" };
	const wire = installWire({ kimi: { cn: kimiFixture(), intl: kimiFixture({ user: { membership: { level: "LEVEL_PRO" } } }) } });
	const collector = createUsageCollector({
		getConfig: () => config({
			deepseekEnabled: false,
			opencodeGoEnabled: false,
			commandCodeEnabled: false,
			glmEnabled: false,
			kimiEnabled: true,
			...current
		}),
		env: { KIMI_API_KEY: "sk-kimi" },
		fetchImpl: (input, init) => globalThis.fetch(input, init)
	});
	const first = await collector.collect(true);
	assert.equal(first.providers[0].plan.name, "Allegretto");
	assert.equal(first.providers[0].meta.regionKind, "cn");

	current = { kimiRegion: "intl" };
	const second = await collector.collect(true);
	assert.equal(second.providers[0].meta.regionKind, "intl", "a changed setting is a different identity, not a stale answer");
	assert.equal(second.providers[0].plan.name, "Pro");
	assert.deepEqual(wire.requests.map((request) => request.url), [
		"https://api.kimi.com/coding/v1/usages",
		"https://api.kimi.ai/coding/v1/usages"
	], "a pinned region asks that host alone");
});

/** A MiniMax answer for the China host: the legacy coding-plan shape, with prompt counts. */
function minimaxFixtureAnswer() {
	return {
		base_resp: { status_code: 0 },
		plan_name: "Plus",
		model_remains: [{
			model_name: "MiniMax-M2",
			current_interval_total_count: 300,
			current_interval_usage_count: 180,
			start_time: 4070908800000,
			end_time: 4070926800000
		}]
	};
}

test("the desktop GLM reader asks the documented credential order, China first", async () => {
	const read = DEFAULT_DESKTOP_READERS.glm;
	let seen = null;
	const resolver = async (refs) => { seen = refs; return null; };
	// The schema default (`ZAI_API_KEY`) is a placeholder, not a choice: the
	// documented order applies and the China-named key is read first.
	await assert.rejects(() => read({ config: config({}), resolveCredential: resolver }), (error) => error.code === "no-credential");
	assert.equal(seen[0], "ZAI_CODING_CN_API_KEY", "the China-named key leads over the international one");
	// A ref the user actually chose still leads.
	await assert.rejects(
		() => read({ config: config({ glmApiKeyEnv: "GLM_TEAM_KEY" }), resolveCredential: resolver }),
		(error) => error.code === "no-credential"
	);
	assert.equal(seen[0], "GLM_TEAM_KEY", "an explicitly configured ref leads");
});

test("a slow console token read keeps the previous Token summary in the panel too", async () => {
	const harness = makeHarness({ clock: 1000 });
	const withUsage = (tokensUsed, usage) => provider("opencode-go", 10, {
		windows: [{ key: "monthly", labelKey: "window.monthly", percent: 10, status: "ok", resetsAt: "2026-12-31T00:00:00.000Z", windowMs: 2592000000, ...(tokensUsed === undefined ? {} : { tokensUsed }) }],
		meta: { opencodeUsage: usage, totals: { requests: 9 }, models: [{ model: "deepseek-v4-pro", tokensUsed: 100, requests: 1, share: 1 }] }
	});
	harness.modes["opencode-go"] = () => withUsage(1160, { ok: true, from: "2026-12-01", to: "2026-12-18", source: "console" });
	const first = await harness.collector.collect(true);
	assert.equal(providerById(first.providers, "opencode-go").windows[0].tokensUsed, 1160);
	harness.advance(1000);
	harness.modes["opencode-go"] = () => withUsage(undefined, { ok: false, reason: "read-failed", transient: true, message: "timed out" });
	const second = await harness.collector.collect(true);
	const go = providerById(second.providers, "opencode-go");
	assert.equal(go.windows[0].tokensUsed, 1160, "the panel keeps the last summary");
	assert.equal(go.meta.opencodeUsage.transient, true, "and still marks it as an old summary");
	assert.equal(go.meta.totals.requests, 9);
});

test("an expired desktop error stays an error during background refresh", async () => {
	const harness = makeHarness({ config: { cacheMs: 30_000 } });
	harness.modes["opencode-go"] = new ProviderError("no-credential", "missing key");
	await harness.collector.collect();
	harness.advance(31_000);
	const result = await harness.collector.collect();
	const go = providerById(result.providers, "opencode-go");
	assert.equal(go.status, "error");
	assert.equal(go.servedStale, undefined);
	assert.equal(harness.calls["opencode-go"], 2);
});

test("Claude snapshot changes and removal are visible within the online cache TTL", async t => {
	const { mkdtemp, rm } = await import("node:fs/promises");
	const { join } = await import("node:path");
	const { tmpdir } = await import("node:os");
	const { claudePath, saveClaudeSnapshot } = await import("../lib/providers/claude-snapshot.js");
	const dir = await mkdtemp(join(tmpdir(), "quota-local-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const env = { DSH_PROVIDER_USAGE_HOME: dir };
	const file = claudePath(env);
	const current = config({ extraAccounts: { claude: true, codex: false, accounts: [] } });
	let calls = 0;
	const readers = Object.fromEntries(IDS.map(id => [id, async () => { calls++; return provider(id); }]));
	const collector = createUsageCollector({ getConfig: () => current, env, readers, resolveCredential: async () => null });
	const local = async () => providerById((await collector.collect(false)).providers, "claude-local");
	for (const percent of [14, 33]) {
		await saveClaudeSnapshot(file, { five_hour: { used_percentage: percent, resets_at: Math.floor(Date.now() / 1000) + 3600 } });
		assert.equal((await local()).windows[0].percent, percent);
	}
	await rm(file);
	assert.equal((await local()).status, "error");
	assert.equal(calls, IDS.length);
});
