// Load/poll state machine: ETag revalidation, 304 handling, retry reads,
// servedStale follow-ups, the visibility-driven poll chain, overlapping
// answers and the registration disposers.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	host,
	documentListeners,
	code,
	loadExports,
	createHookEngine,
	loadExportsWith,
	resetTimers,
	timersWithDelay,
	fireTimer,
	installFetch,
	usageBody,
	renderWidgetData,
	firstProviderRows,
	firstProviderTokenLine,
	findRetryControl,
} from "./support/client-runtime.mjs";

test("the current-provider marker follows the failover status poll", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const initial = usageBody();
	initial.failover = { enabled: true, current: null };
	const status = (model, at) => ({
		ok: true,
		status: { enabled: true, current: { provider: "command-code", model, usage: "command-code", at } }
	});
	const net = installFetch([
		{ status: 200, body: initial },
		{ status: 200, body: status("model-one", "2026-12-03T14:00:00.000Z") },
		{ status: 200, body: status("model-two", "2026-12-03T14:00:05.000Z") }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key, params) => params ? key + JSON.stringify(params) : key });
		assert.equal(net.requests[1].url, "/provider-usage/failover", "the widget reads the current route without re-reading quotas");
		assert.equal(engine.peek(0).failover.current.model, "model-one", "the first status read seeds the marker");
		assert.match(JSON.stringify(engine.tree), /widget\.current/);
		assert.match(JSON.stringify(engine.tree), /model-one/);

		// The 5 s rhythm is what makes a switch land quickly; it repeats twice
		// before the marker falls back to the idle cadence.
		await fireTimer(engine, timersWithDelay(5_000)[0]);
		assert.equal(engine.peek(0).failover.current.model, "model-two", "the next status read follows an automatic switch");
		assert.match(JSON.stringify(engine.tree), /model-two/);
		assert.equal(timersWithDelay(5_000).length, 1, "the fast rhythm is still armed after one read");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a failed read recovers when the next poll is answered with 304", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, etag: '"v1"', body: usageBody() },
		{ throw: "upstream hiccup" },
		{ status: 304, etag: '"v1"' },
		{ status: 200, etag: '"v1"', body: usageBody() }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.notEqual(engine.peek(0), null, "the first document renders");
		assert.equal(net.requests[0].init.headers, undefined, "the first read carries no validator");

		// A poll tick fails: the panel drops to the error line.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.equal(engine.peek(0), null, "a failed read clears the document");
		assert.equal(typeof engine.peek(1), "string", "a failed read surfaces the error");
		assert.equal(net.requests[1].init.headers["if-none-match"], '"v1"', "the poll keeps the validator");

		// The next poll is answered 304 although nothing is on screen: the
		// client must drop the validator and refetch instead of staying empty.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		const recovery = net.requests[3];
		assert.ok(recovery !== undefined, "a 304 without data triggers one unconditional refetch");
		assert.match(recovery.url, /\?refresh=1/, "the recovery read is forced");
		assert.equal(recovery.init.headers, undefined, "a forced read carries no if-none-match");
		assert.notEqual(engine.peek(0), null, "the recovery read renders the document");
		assert.equal(engine.peek(1), null, "and clears the error");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a 304 for a stale document keeps chasing and does not back off", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const stale = { ...usageBody(), servedStale: true };
	const net = installFetch([
		{ status: 200, etag: '"s1"', body: stale },
		{ status: 304, etag: '"s1"' },
		{ status: 200, etag: '"s2"', body: usageBody(43) }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.equal(timersWithDelay(4_000).length, 1, "the stale document schedules its follow-up");
		await fireTimer(engine, timersWithDelay(4_000)[0]);
		assert.equal(timersWithDelay(4_000).length, 1, "the unchanged stale answer keeps the follow-up armed");
		assert.equal(timersWithDelay(30_000).length, 1, "and the poll stays at the base delay");
		assert.equal(timersWithDelay(45_000).length, 0, "the backoff does not step up while the host is refreshing");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a failed read recovers when the recovery answer repeats the old body byte for byte", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const body = usageBody();
	const net = installFetch([
		{ status: 200, etag: '"v1"', body },
		{ throw: "upstream hiccup" },
		{ status: 200, body }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.equal(engine.peek(0), null, "the failed read clears the document");

		// A host that ignores If-None-Match answers with the identical document:
		// the byte-compare shortcut must not swallow the recovery.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.equal(net.requests.length, 3);
		assert.notEqual(engine.peek(0), null, "the identical document is rendered again");
		assert.equal(engine.peek(1), null, "and the error is cleared");
		assert.equal(engine.peek(0).providers.length, 1, "the recovered document carries its provider");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("the click-to-retry read is forced and carries no stale validator", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, etag: '"v1"', body: usageBody() },
		{ throw: "upstream hiccup" },
		{ status: 200, etag: '"v1"', body: usageBody() }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		const retry = findRetryControl(engine.tree);
		assert.ok(retry !== null, "the error line is a retry control");
		retry.props.onClick();
		await engine.paint();
		assert.match(net.requests[2].url, /\?refresh=1/, "the retry forces an upstream read");
		assert.equal(net.requests[2].init.headers, undefined, "and drops the stale if-none-match");
		assert.notEqual(engine.peek(0), null, "the retry restores the document");
		assert.equal(engine.peek(1), null, "the retry clears the error");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("an all-disabled host answer renders the localized notice, not the host wording", async () => {
	const render = async (step) => {
		const engine = createHookEngine();
		const exports = loadExportsWith(engine);
		resetTimers();
		const net = installFetch([step]);
		try {
			const tree = await engine.mount(exports.Widget, { wide: true, t: (key) => key });
			return { flat: JSON.stringify(tree), engine, net };
		} finally {
			net.restore();
		}
	};

	try {
		// Current host: 200 with an empty provider list and no error string.
		const current = await render({ status: 200, body: { ok: false, providers: [], enabled: [], servedStale: false } });
		assert.match(current.flat, /"className":"dpu-err","children":"noProviders"/, "the localized notice renders for the current host");
		assert.equal(current.engine.peek(1), null, "a configuration state is not an error");
		assert.notEqual(current.engine.peek(0), null, "the empty document is kept");

		// Older host: the same state answered as 502 with its English wording.
		const legacy = await render({ status: 502, body: { ok: false, providers: [], enabled: [], error: "no providers enabled", servedStale: false } });
		assert.match(legacy.flat, /"className":"dpu-err","children":"noProviders"/, "the legacy 502 is folded into the same notice");
		assert.doesNotMatch(legacy.flat, /no providers enabled/, "the host's English wording is not shown");
		assert.equal(legacy.engine.peek(1), null, "the legacy 502 is not treated as a failure");

		// A host exception also sends empty lists; its own message must survive.
		const failed = await render({ status: 502, body: { ok: false, providers: [], enabled: [], error: "collectUsage exploded" } });
		assert.doesNotMatch(failed.flat, /noProviders/, "a real host failure is not mistaken for a configuration state");
		assert.equal(failed.engine.peek(1), "collectUsage exploded", "the host failure keeps its message");
	} finally {
		resetTimers();
	}
});

test("a reset less than a minute away reads as resets-soon, not zero minutes", () => {
	const windowRow = (resetsAt) => ({
		key: "five-hour",
		labelKey: "window.five-hour",
		hintKey: "window.five-hour.hint",
		percent: 10,
		status: "ok",
		resetsAt,
		windowMs: 5 * 3600e3
	});
	const provider = (win) => ({
		id: "command-code",
		name: "Command Code",
		status: "ok",
		account: null,
		plan: null,
		fallback: null,
		balance: null,
		windows: [win],
		meta: {}
	});
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	const slotText = (win) => {
		const rows = firstProviderRows(renderWidgetData({ providers: [provider(win)], providerOrder: ["command-code"] }, tt));
		return rows[0].props.children[0].props.children[1];
	};

	const soon = slotText(windowRow(new Date(Date.now() + 30_000).toISOString()));
	assert.equal(soon.props.children, "time.soon", "30s out is not '0m'");

	// 5.5 minutes, not exactly 5: the countdown floors, so a few milliseconds
	// between seeding and rendering must not flip it to "4".
	const fiveMinutes = slotText(windowRow(new Date(Date.now() + 5 * 60_000 + 30_000).toISOString()));
	assert.equal(fiveMinutes.props.children, 'time.minutes{"n":5}', "ordinary countdowns keep the minute label");
});

test("tokensUsed keeps its unit after rounding", () => {
	const tokens = (value, locale) => {
		const t = (key, params) => (key === "unit.locale" ? locale : params ? key + JSON.stringify(params) : key);
		const data = {
			providers: [{
				id: "command-code",
				name: "Command Code",
				status: "ok",
				account: null,
				plan: null,
				fallback: null,
				balance: null,
				windows: [{ key: "monthly", labelKey: "window.monthly", percent: 50, status: "ok", resetsAt: null, windowMs: null, tokensUsed: value }],
				meta: {}
			}],
			providerOrder: ["command-code"]
		};
		const widget = renderWidgetData(data, t);
		const stats = firstProviderTokenLine(widget);
		assert.ok(stats, "the token total is rendered in the bottom summary");
		return stats.props.children;
	};

	assert.equal(tokens(999_499, "en"), "widget.tokens.metric{\"v\":\"999.5K\"}", "a value that stays below the next unit keeps one decimal");
	assert.equal(tokens(999_999, "en"), "widget.tokens.metric{\"v\":\"1M\"}", "999,999 rounds into M, not 1000K");
	assert.equal(tokens(999_999_999, "en"), "widget.tokens.metric{\"v\":\"1B\"}", "999,999,999 rounds into B, not 1000M");
	assert.equal(tokens(1e12, "en"), "widget.tokens.metric{\"v\":\"1T\"}", "1e12 promotes into T");
	assert.equal(tokens(99_999_999, "zh"), "widget.tokens.metric{\"v\":\"1亿\"}", "中文 99,999,999 进位到 1亿，而不是 10000万");
	assert.equal(tokens(9999, "zh"), "widget.tokens.metric{\"v\":\"9,999\"}", "低于万的值保留分组数字");
});

test("the settings-page registration hands its disposer back to the host", () => {
	const exports = loadExports();

	// slots.inject(callback): the callback's return value is the cleanup that
	// ctx.effect installs, so both registrations must return one.
	const injected = new Map();
	const disposed = [];
	const injectCtx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: {
			inject: (name, callback) => { injected.set(name, callback); },
			register: (options) => {
				const dispose = () => disposed.push(options.name);
				return dispose;
			}
		}
	};
	exports.apply(injectCtx);
	const widgetDispose = injected.get("sidebar.footer.action")();
	const configDispose = injected.get("plugins.bundle.config")();
	assert.equal(typeof widgetDispose, "function", "the widget returns its slot disposer");
	assert.equal(typeof configDispose, "function", "the settings page returns its slot disposer too");
	configDispose();
	assert.deepEqual(disposed, ["plugins.bundle.config"], "the keyed config entry is released on teardown");

	// A host without slots.inject registers through ctx.effect: its cleanup
	// must dispose both entries as well.
	const effectCleanups = [];
	const legacyDisposed = [];
	const legacyCtx = {
		effect: (fn) => {
			const cleanup = fn();
			if (typeof cleanup === "function") effectCleanups.push(cleanup);
			return cleanup;
		},
		locale: { register: () => () => {} },
		slots: { register: (options) => () => legacyDisposed.push(options.name) }
	};
	exports.apply(legacyCtx);
	assert.equal(effectCleanups.length, 4, "context, dictionaries, widget and settings page each install an effect");
	for (const cleanup of effectCleanups) cleanup();
	assert.deepEqual(legacyDisposed, ["sidebar.footer.action", "plugins.bundle.config"], "the legacy path disposes both registrations");
});

test("the settings page follows up a servedStale usage answer", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const settingsBody = {
		ok: true,
		namespace: "dsh-multi-provider-usage",
		revision: 1,
		value: { providerOrder: ["opencode-go", "command-code", "glm"] },
		detection: null
	};
	const staleBody = { ok: true, providers: [], enabled: [], providerOrder: [], servedStale: true };
	const freshBody = { ok: true, providers: [], enabled: [], providerOrder: [], servedStale: false };
	const failoverBody = { ok: true, available: true, status: { enabled: false }, catalog: [] };
	const net = installFetch([
		{ status: 200, body: settingsBody },
		{ status: 200, body: staleBody },
		{ status: 200, body: failoverBody },
		{ status: 200, body: staleBody },
		{ status: 200, body: freshBody }
	]);
	const usageRequests = () => net.requests.filter((request) => request.url.startsWith("/provider-usage/usage"));
	try {
		await engine.mount(exports.SettingsPage, {});
		assert.equal(usageRequests().length, 1, "the page reads the usage snapshot on mount");
		assert.equal(timersWithDelay(4000).length, 1, "a servedStale answer schedules one follow-up read");

		await fireTimer(engine, timersWithDelay(4000)[0]);
		assert.equal(usageRequests().length, 2, "the follow-up re-reads the snapshot");
		assert.equal(timersWithDelay(4000).length, 1, "still stale, so another follow-up is queued");

		await fireTimer(engine, timersWithDelay(4000)[0]);
		assert.equal(usageRequests().length, 3);
		assert.equal(timersWithDelay(4000).length, 0, "a fresh answer cancels the follow-up");
		assert.equal(engine.peek(5).error, null, "the page settles on the fresh snapshot");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("the settings page cancels a pending stale follow-up on unmount", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision: 1, value: {}, detection: null } },
		{ status: 200, body: { ok: true, providers: [], enabled: [], servedStale: true } }
	]);
	try {
		await engine.mount(exports.SettingsPage, {});
		assert.equal(timersWithDelay(4000).length, 1);
		engine.unmount();
		assert.equal(timersWithDelay(4000).length, 0, "unmounting drops the pending follow-up timer");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a hidden tab stops the poll chain until it becomes visible again", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	document.hidden = true;
	const net = installFetch([{ status: 200, etag: '"v1"', body: usageBody() }]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.equal(net.requests.length, 0, "a hidden mount does not read");
		assert.equal(timersWithDelay(30_000).length, 1, "the poll chain is armed");

		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.equal(net.requests.length, 0, "a hidden wakeup does not read");
		assert.equal(timersWithDelay(30_000).length, 0, "and it does not re-arm the chain");

		document.hidden = false;
		for (const listener of documentListeners.get("visibilitychange") ?? []) listener();
		await engine.paint();
		assert.equal(net.requests.length, 1, "becoming visible catches up with one read");
		assert.equal(timersWithDelay(30_000).length, 1, "and restarts the chain");
		assert.notEqual(engine.peek(0), null, "the catch-up read renders the document");
	} finally {
		net.restore();
		resetTimers();
		document.hidden = false;
	}
});

test("a failed usage refresh keeps the previous snapshot and its stamp", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision: 1, value: { providerOrder: ["command-code"] }, detection: null } },
		{ status: 200, body: usageBody(42) },
		{ status: 200, body: { ok: true, available: true, status: { enabled: false }, catalog: [] } },
		{ throw: "network gone" }
	]);
	const findKey = (node, key, found = []) => {
		if (!node || typeof node !== "object") return found;
		if (Array.isArray(node)) {
			for (const child of node) findKey(child, key, found);
			return found;
		}
		if (node.key === key) found.push(node);
		if (node.props && node.props.children !== undefined) findKey(node.props.children, key, found);
		return found;
	};
	try {
		await engine.mount(exports.SettingsPage, {});
		const usage = engine.peek(5);
		assert.equal(usage.phase, "ready", "the mount read settles ready");
		assert.ok(typeof usage.at === "number" && usage.at > 0, "a successful read stamps the snapshot");

		const [refresh] = findKey(engine.tree, "usage-refresh");
		assert.ok(refresh !== undefined, "the usage refresh control is rendered");
		refresh.props.onClick();
		await engine.paint();

		const failed = engine.peek(5);
		assert.equal(failed.phase, "error", "the failed refresh surfaces the error");
		assert.equal(failed.error, "network gone");
		assert.equal(failed.at, usage.at, "the stamp keeps its original time");
		assert.equal(failed.data.providers[0].windows[0].percent, 42, "the previous snapshot stays for rendering");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a slow overlapping poll cannot overwrite a newer snapshot", async () => {
	// The poll tick hangs upstream while a visibility catch-up answers fast:
	// the late stale answer must be discarded instead of settling last-wins.
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const original = globalThis.fetch;
	const calls = [];
	let releaseHeld;
	const held = new Promise((resolve) => { releaseHeld = resolve; });
	const answer = (body) => ({
		status: 200,
		headers: { get: () => null },
		json: async () => JSON.parse(JSON.stringify(body))
	});
	globalThis.fetch = async (url, init) => {
		calls.push({ url: String(url), init: init ?? {} });
		if (calls.length === 2) {
			await held;
			return answer(usageBody(30));
		}
		return answer(calls.length === 1 ? usageBody(42) : usageBody(50));
	};
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.equal(engine.peek(0).providers[0].windows[0].percent, 42, "the boot read renders");

		await fireTimer(engine, timersWithDelay(30_000)[0]);
		for (const listener of documentListeners.get("visibilitychange") ?? []) listener();
		await engine.paint();
		assert.equal(engine.peek(0).providers[0].windows[0].percent, 50, "the newer catch-up read renders first");

		releaseHeld();
		await engine.paint();
		assert.equal(engine.peek(0).providers[0].windows[0].percent, 50, "the stale late answer does not overwrite the screen");
		assert.equal(engine.peek(1), null, "the discarded read raises no error");
		assert.equal(timersWithDelay(30_000).length, 1, "exactly one poll chain stays armed");
	} finally {
		globalThis.fetch = original;
		resetTimers();
	}
});

test("the current-provider marker backs off once the route stops changing", async () => {
	// A visible widget must not wake the renderer every 5 s forever. Two fast
	// reads cover a just-happened switch; then the marker falls back to the idle
	// rhythm, and a visibility catch-up puts the fast rhythm back.
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const initial = usageBody();
	initial.failover = { enabled: true, current: null };
	const status = (model, at) => ({
		ok: true,
		status: { enabled: true, current: { provider: "command-code", model, usage: "command-code", at } }
	});
	const net = installFetch([
		{ status: 200, body: initial },
		{ status: 200, body: status("model-one", "2026-12-03T14:00:00.000Z") },
		{ status: 200, body: status("model-one", "2026-12-03T14:00:00.000Z") },
		{ status: 200, body: status("model-two", "2026-12-03T14:00:20.000Z") },
		{ status: 200, body: status("model-two", "2026-12-03T14:00:20.000Z") },
		{ status: 200, body: status("model-two", "2026-12-03T14:00:20.000Z") },
		{ status: 200, body: status("model-two", "2026-12-03T14:00:20.000Z") }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.equal(engine.peek(0).failover.current.model, "model-one", "the boot read seeds the marker");
		assert.equal(timersWithDelay(5_000).length, 1, "the first read arms the fast rhythm");

		await fireTimer(engine, timersWithDelay(5_000)[0]);
		assert.equal(timersWithDelay(5_000).length, 1, "the second read is still fast");

		await fireTimer(engine, timersWithDelay(5_000)[0]);
		assert.equal(timersWithDelay(5_000).length, 0, "an unchanged route stops the 5 s wakeups");
		assert.equal(timersWithDelay(15_000).length, 1, "and settles into a slower step");

		// The slower step still follows a switch.
		await fireTimer(engine, timersWithDelay(15_000)[0]);
		assert.equal(engine.peek(0).failover.current.model, "model-two", "the slower step still follows a switch");

		// Coming back to the visible tab re-reads immediately and restarts fast,
		// dropping the pending slow step instead of waiting it out.
		document.hidden = false;
		const markerReads = () => net.requests.filter((request) => request.url === "/provider-usage/failover").length;
		const before = markerReads();
		for (const listener of documentListeners.get("visibilitychange") ?? []) listener();
		assert.equal(timersWithDelay(5_000).length, 1, "the catch-up re-arms the fast rhythm");
		assert.equal(timersWithDelay(15_000).length, 0, "and drops the pending slow step");
		await engine.paint();
		assert.equal(markerReads() - before, 1, "while re-reading the marker exactly once");
	} finally {
		net.restore();
		resetTimers();
		document.hidden = false;
	}
});
