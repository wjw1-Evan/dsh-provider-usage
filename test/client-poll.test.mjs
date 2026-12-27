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
	findClassName,
	findType,
} from "./support/client-runtime.mjs";

test("a failed read keeps the last document under the cached badge until the host answers again", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, etag: '"v1"', body: usageBody() },
		{ throw: "host restarting" },
		{ status: 304, etag: '"v1"' },
		{ status: 200, etag: '"v1"', body: usageBody() }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.notEqual(engine.peek(0), null, "the first document renders");
		assert.equal(net.requests[0].init.headers, undefined, "the first read carries no validator");
		assert.equal(engine.peek(8), false, "a fresh document is not marked cached");

		// A poll tick fails while a document is on screen: the cards stay, the
		// error line goes beneath them and the cached badge explains why — the
		// settings page keeps its snapshot the same way, and a restarting host
		// no longer blanks the widget.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.notEqual(engine.peek(0), null, "a failed read keeps the document");
		assert.equal(engine.peek(0).providers.length, 1, "with its providers");
		assert.equal(engine.peek(1), "host restarting", "and the error beneath it");
		assert.equal(engine.peek(8), true, "under the cached badge");
		assert.equal(net.requests[1].init.headers["if-none-match"], '"v1"', "the poll keeps the validator");

		// The host answers 304: the document on screen is still the current one,
		// so the error line and the cached mark go away — without a refetch.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.equal(net.requests.length, 3, "a 304 for a kept document needs no refetch");
		assert.equal(engine.peek(1), null, "the error line is cleared");
		assert.equal(engine.peek(8), false, "and the cached mark with it");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a 304 with nothing on screen is refetched unconditionally", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ throw: "upstream hiccup" },
		{ status: 304, etag: '"v1"' },
		{ status: 200, etag: '"v1"', body: usageBody() },
		{ status: 200, etag: '"v1"', body: usageBody() }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		assert.equal(engine.peek(0), null, "a failed first read leaves no document");
		assert.equal(typeof engine.peek(1), "string", "and surfaces the error");
		assert.equal(net.requests[0].init.headers, undefined, "the first read carries no validator");

		// The next poll is answered 304 although nothing is on screen: the
		// client must drop the validator and refetch instead of staying empty.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		const recovery = net.requests[2];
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
		assert.notEqual(engine.peek(0), null, "the failed read keeps the document");
		assert.equal(engine.peek(1), "upstream hiccup", "under the error line");

		// A host that ignores If-None-Match answers with the identical document:
		// the byte-compare shortcut must not swallow the recovery — the kept
		// document is confirmed current and the error line goes away.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.equal(net.requests.length, 3);
		assert.notEqual(engine.peek(0), null, "the identical document stays rendered");
		assert.equal(engine.peek(1), null, "and the error is cleared");
		assert.equal(engine.peek(8), false, "as is the cached mark");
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
	const net = installFetch([
		{ status: 200, body: settingsBody },
		{ status: 200, body: staleBody },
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


// Exercise both mounted surfaces sharing one plugin instance. The settings
// controls must update the widget without waiting for another usage request.
async function mountSurfaces(engine) {
	const { Widget, SettingsPage } = loadExportsWith(engine);
	await engine.mount(props => [Widget(props), SettingsPage(props)], {
		wide: true, t: (key, vars) => key === "view.days" ? key + vars.n : key
	});
	assert.equal(findClassName(engine.tree[0], "dpu-options"), null);
	assert.ok(findClassName(engine.tree[1], "dpu-options"));
}

function initialReads(usage) {
	return [usage, { status: 200, body: { value: {}, revision: 1 } }, usage];
}

// Web Crypto resolves on the worker pool, independently of the React test
// engine's microtask queue. Wait for an observable result before asserting.
async function paintHistory(engine, ready) {
	const deadline = Date.now() + 5000;
	do {
		await engine.paint();
		if (ready()) return;
		await new Promise(resolve => setTimeout(resolve, 5));
	} while (Date.now() < deadline);
	assert.fail("history view did not settle: " + JSON.stringify(findClassName(engine.tree, "dpu-options")));
}

test("daily snapshots and alerts require consent and ignore stale answers and local snapshots", async () => {
	const engine = createHookEngine();
	resetTimers();
	const saved = new Map();
	const notifications = [];
	const fakeStorage = {
		getItem: key => saved.get(key) ?? null,
		setItem: (key, value) => saved.set(key, value),
		removeItem: key => saved.delete(key)
	};
	const originals = { ...window };
	const originalCreate = document.createElement;
	const oldUrl = URL.createObjectURL;
	const blobs = [];
	const key = "dsh-multi-provider-usage:daily:v2";
	const body = percent => {
		const data = usageBody(percent);
		const base = data.providers[0];
		base.account = { name: "private-name", ref: "private-ref" };
		base.windows[0].tokensUsed = 120000;
		base.windows.push({ key: "weekly", tokensUsed: 2000, percent: 5 });
		base.meta = { totals: { tokensIn: 100000, tokensOut: 20000 } };
		data.providers.push(
			{ ...base, id: "kimi", servedStale: true },
			{ ...base, id: "claude-local" },
			{ ...base, id: "codex-local", meta: { snapshotAt: new Date().toISOString() } },
			{ ...base, id: "openrouter:WORK", windows: [], balance: { amount: 42, currency: "USD" } },
			{ ...base, id: "=cmd()" }
		);
		data.servedStale = true;
		return data;
	};
	const net = installFetch([...initialReads({ status: 200, body: body(93) }), ...[94, 21].map(percent => ({ status: 200, body: body(percent) }))]);
	window.localStorage = fakeStorage;
	window.Notification = class {
		static permission = "default";
		static async requestPermission() { return this.permission = "granted"; }
		constructor(title, options) { notifications.push({ title, ...options }); }
	};
	window.confirm = () => true;
	URL.createObjectURL = blob => { blobs.push(blob); return "blob:test"; };
	document.createElement = tag => tag === "a" ? { click() {} } : originalCreate(tag);
	const toggle = name => findType(engine.tree, "label")
		.find(node => node.props.children[1] === "view." + name).props.children[0].props.onChange();
	const click = label => findType(engine.tree, "button")
		.find(node => node.props.children === label).props.onClick();
	try {
		await mountSurfaces(engine);
		assert.equal(saved.has(key), false);
		const cards = findClassName(engine.tree, "dpu-providers").props.children;
		assert.deepEqual(cards.map(card => card.key), ["command-code", "kimi", "claude-local", "codex-local", "openrouter:WORK", "=cmd()"]);
		assert.equal(notifications.length, 0);
		assert.equal(window.Notification.permission, "default");
		click("view.compact");
		await engine.paint();
		assert.equal(engine.tree[0].props["data-mode"], "compact");
		assert.ok(findClassName(engine.tree[0], "dpu-provider-body"));
		toggle("priority");
		await engine.paint();
		assert.equal(JSON.parse(saved.get("dsh-multi-provider-usage:view:v1")).priority, true);
		assert.equal(net.requests.length, 3, "local preferences never submit host settings");
		toggle("history");
		await paintHistory(engine, () => findClassName(engine.tree, "dpu-trend"));
		assert.ok(findClassName(engine.tree, "dpu-trend"));
		assert.equal(findClassName(engine.tree, "dpu-spark").props.children.length, 7);
		click("view.days30");
		await engine.paint();
		assert.equal(findClassName(engine.tree, "dpu-spark").props.children.length, 30);
		const snapshots = JSON.parse(saved.get(key));
		assert.equal(snapshots.length, 2);
		assert.deepEqual(snapshots.map(point => point.tokens), [120000, null]);
		assert.equal(snapshots[0].tokensIn, 100000);
		assert.equal(snapshots[0].tokensOut, 20000);
		assert.equal(snapshots[0].tokenPeriod, "monthly");
		assert.match(snapshots[0].scope, /^[0-9a-f]{64}$/);
		assert.doesNotMatch(saved.get(key), /private|WORK|command-code/);
		await toggle("alerts");
		await paintHistory(engine, () => notifications.length > 0);
		assert.deepEqual(notifications.map(n => n.body), ["view.high"]);
		for (const pct of [94, 21]) {
			findClassName(engine.tree, "dpu-refresh").props.onClick();
			await paintHistory(engine, () => JSON.parse(saved.get(key))[0].used === pct && findClassName(engine.tree, "dpu-trend"));
			const rows = JSON.parse(saved.get(key));
			assert.equal(rows.length, 2);
			assert.equal(rows[0].used, pct);
		}
		assert.deepEqual(notifications.map(n => n.body), ["view.high", "view.recovered"]);
		click("CSV");
		click("JSON");
		assert.match(await blobs[0].text(), /openrouter:WORK,.*,,42,USD/);
		assert.deepEqual(JSON.parse(await blobs[1].text()).map(row => row.id), ["command-code", "openrouter:WORK"]);
		assert.doesNotMatch(await blobs[1].text(), /scope|private/);
		click("view.clear");
		await engine.paint();
		assert.equal(saved.has(key), false);
		assert.equal(findClassName(engine.tree, "dpu-trend"), null);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
		for (const prop of ["localStorage", "Notification", "confirm"]) {
			if (Object.hasOwn(originals, prop)) window[prop] = originals[prop];
			else delete window[prop];
		}
		document.createElement = originalCreate;
		URL.createObjectURL = oldUrl;
	}
});

test("account isolation, UTC date filters, GLM token series, restart deduplication and separate legacy export", async () => {
	const prefix = "dsh-multi-provider-usage:";
	const key = prefix + "daily:v2";
	const old = prefix + "daily:v1";
	const today = new Date().toISOString().slice(0, 10);
	const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
	const saved = new Map([
		[prefix + "view:v1", JSON.stringify({ history: true, mode: "pro", alerts: true })],
		[old, JSON.stringify([{ day: today, id: "glm", used: 71 }])]
	]);
	const notifications = [];
	const records = [];
	const originals = { ...window };
	const originalCreate = document.createElement;
	const oldUrl = URL.createObjectURL;
	window.localStorage = {
		getItem: key => saved.get(key) ?? null,
		setItem: (key, value) => saved.set(key, value),
		removeItem: key => saved.delete(key)
	};
	window.Notification = class {
		static permission = "granted";
		constructor(title, opts) { notifications.push(opts.body); }
	};
	window.confirm = () => true;
	URL.createObjectURL = blob => { records.push(blob); return "blob:test"; };
	document.createElement = tag => tag === "a" ? { click() {} } : originalCreate(tag);
	const snapshot = (accountScope, tokens) => ({ status: 200, body: {
		providers: [{
			status: "ok", id: "glm", accountScope, source: "sensitive-ref",
			account: { name: "same-account-name" },
			windows: [{ key: "weekly", percent: 93 }],
			meta: { usage: {
				totalTokens: tokens, rangeStart: yesterday, rangeEnd: today,
				totals: { tokensIn: tokens - 4, tokensOut: 4, tokensCached: 1 }
			} }
		}]
	} });
	const net = installFetch([...initialReads(snapshot("first-secret", 200)), ...initialReads(snapshot("first-secret", 230)),
		snapshot("second-secret", 900), snapshot("second-secret", 900), snapshot("first-secret", 240), snapshot("first-secret", 240)]);
	let engine;
	const mount = async () => {
		engine?.unmount();
		resetTimers();
		engine = createHookEngine();
		await mountSurfaces(engine);
		await paintHistory(engine, () => findClassName(engine.tree, "dpu-trend") && !find("JSON").props.disabled);
	};
	const find = name => findType(engine.tree, "button").find(node => node.props.children === name);
	const dates = () => findType(engine.tree, "input").filter(input => input.props.type === "date");
	const click = async name => {
		assert.ok(!find(name).props.disabled);
		find(name).props.onClick();
		await engine.paint();
	};
	const latest = async () => JSON.parse(await records.at(-1).text());
	try {
		await mount();
		const [first] = JSON.parse(saved.get(key));
		assert.equal(first.tokens, 200);
		assert.equal(first.tokensCached, 1);
		assert.equal(first.tokenStart, yesterday);
		assert.equal(first.tokenPeriod, "subscription");
		assert.deepEqual(notifications, ["view.high"]);
		saved.set(key, JSON.stringify([{ ...first, day: yesterday }, first]));
		await mount();
		assert.deepEqual(notifications, ["view.high"], "alert already delivered by the previous mount");
		await click("view.custom");
		dates()[1].props.onChange({ target: { value: yesterday } });
		await engine.paint();
		await click("JSON");
		assert.deepEqual((await latest()).map(row => row.tokens), [200]);
		dates()[0].props.onChange({ target: { value: today } });
		await engine.paint();
		assert.equal(find("CSV").props.disabled, true, "inverted range rejects exports");
		await click("view.today");
		await click("JSON");
		assert.deepEqual((await latest()).map(row => row.tokens), [230]);
		await click("view.legacy");
		assert.deepEqual((await latest()).map(row => row.used), [71]);
		findClassName(engine.tree, "dpu-refresh").props.onClick();
		find("cfg.usage.refresh").props.onClick();
		await paintHistory(engine, () => findClassName(engine.tree, "dpu-trend") && !find("JSON").props.disabled);
		await click("JSON");
		assert.deepEqual((await latest()).map(row => row.tokens), [900], "no rows from a different scope");
		assert.equal(notifications.length, 2, "same vendor, different account needs its own alert");
		findClassName(engine.tree, "dpu-refresh").props.onClick();
		find("cfg.usage.refresh").props.onClick();
		await paintHistory(engine, () => findClassName(engine.tree, "dpu-trend") && !find("JSON").props.disabled);
		await click("view.custom");
		await click("JSON");
		assert.deepEqual((await latest()).map(row => row.tokens), [240]);
		assert.equal(notifications.length, 2);
		assert.doesNotMatch(JSON.stringify([...saved]), /first-secret|second-secret|same-account-name|sensitive-ref/);
		await click("view.clear");
		assert.equal(saved.has(old), false);
		assert.equal(saved.has(key), false);
	} finally {
		engine?.unmount();
		net.restore();
		resetTimers();
		for (const prop of ["localStorage", "Notification", "confirm"]) {
			if (Object.hasOwn(originals, prop)) window[prop] = originals[prop];
			else delete window[prop];
		}
		document.createElement = originalCreate;
		URL.createObjectURL = oldUrl;
	}
});

test("display preferences still reach the sidebar when browser storage is full", async () => {
	const engine = createHookEngine();
	const net = installFetch(initialReads({ status: 200, body: usageBody() }));
	const previous = window.localStorage;
	window.localStorage = { getItem: () => null, setItem() { throw new Error("quota exceeded"); } };
	try {
		await mountSurfaces(engine);
		assert.ok(findClassName(engine.tree[0], "dpu-provider-body"));
		findClassName(engine.tree[1], "dpu-mode").props.children[0].props.onClick();
		await engine.paint();
		assert.equal(engine.tree[0].props["data-mode"], "compact");
		assert.ok(findClassName(engine.tree[0], "dpu-provider-body"));
		assert.match(JSON.stringify(engine.tree[1]), /view\.storageError/);
		assert.equal(net.requests.length, 3);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
		if (previous === undefined) delete window.localStorage;
		else window.localStorage = previous;
	}
});

test("every display mode shares per-account collapse choices across refresh and remount", async () => {
	const previous = window.localStorage;
	const saved = new Map();
	const collapseKey = "dsh-multi-provider-usage:collapsed";
	window.localStorage = {
		getItem: key => saved.get(key) ?? null,
		setItem: (key, value) => saved.set(key, value)
	};
	const data = usageBody();
	data.providers.push({ ...data.providers[0], id: "command_code:WORK" });
	const usage = { status: 200, body: data };
	const net = installFetch([...initialReads(usage), { status: 200, body: {
		providers: [{ ...data.providers[0], status: "error", code: "read-failed", error: "offline" }, data.providers[1]]
	} }, ...initialReads(usage)]);
	let engine = createHookEngine();
	const cards = () => findClassName(engine.tree[0], "dpu-providers").props.children;
	const head = card => findClassName(card, "dpu-provider-head");
	const check = expected => {
		assert.deepEqual(cards().map(card => head(card).props["aria-expanded"]), expected);
		assert.deepEqual(cards().map(card => !!findClassName(card, "dpu-provider-body")), expected);
	};
	const mode = async name => {
		const before = saved.get(collapseKey);
		findType(engine.tree[1], "button").find(button => button.props.children === "view." + name).props.onClick();
		await engine.paint();
		assert.equal(engine.tree[0].props["data-mode"], name);
		assert.equal(saved.get(collapseKey), before);
	};
	try {
		await mountSurfaces(engine);
		check([true, true]);
		head(cards()[0]).props.onClick();
		await engine.paint();
		for (const name of ["compact", "pro", "standard", "compact"]) {
			await mode(name);
			check([false, true]);
		}
		head(cards()[0]).props.onClick();
		await engine.paint();
		head(cards()[1]).props.onClick();
		await engine.paint();
		check([true, false]);
		assert.deepEqual(JSON.parse(saved.get(collapseKey)), ["command_code:WORK"]);
		findClassName(engine.tree[0], "dpu-refresh").props.onClick();
		await engine.paint();
		check([true, false]);
		await mode("pro");
		check([true, false]);
		engine.unmount();
		engine = createHookEngine();
		await mountSurfaces(engine);
		check([true, false]);
		await mode("standard");
		check([true, false]);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
		if (previous === undefined) delete window.localStorage;
		else window.localStorage = previous;
	}
});

test("local snapshots keep a 15s poll through revalidation until removed", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const data = usageBody();
	data.providers[0].id = "claude-local";
	const net = installFetch([
		{ status: 200, etag: '"v1"', body: data },
		{ status: 304, etag: '"v1"' },
		{ status: 200, etag: '"v2"', body: usageBody() }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: key => key });
		await fireTimer(engine, timersWithDelay(15_000)[0]);
		await fireTimer(engine, timersWithDelay(15_000)[0]);
		assert.equal(timersWithDelay(30_000).length, 1);
	} finally {
		net.restore();
		resetTimers();
	}
});
