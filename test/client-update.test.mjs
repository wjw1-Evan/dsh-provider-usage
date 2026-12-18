// DSH-managed updates: the badge phases, the optional update API probe,
// requestDshUpdate outcomes and the applied-version suppression.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	host,
	pkg,
	code,
	loadExports,
	findClassName,
	createHookEngine,
	loadExportsWith,
	resetTimers,
	installFetch,
	usageBody,
	renderWidgetData,
} from "./support/client-runtime.mjs";

// ── DSH-managed updates ───────────────────────────────────────────────────
// The plugin only reports a new version; DSH's plugin manager owns the
// installed files. These cases pin the small client-side contract that
// drives it and the fallback when the host exposes no update capability.

test("the update badge is a button that drives DSH's plugin manager", () => {
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 42, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
		update: { current: "0.15.0", available: true, latest: "0.16.0", managed: true }
	};
	const badge = findClassName(renderWidgetData(data, (key) => key), "dpu-update");
	assert.ok(badge !== null, "an available update renders the badge");
	assert.equal(badge.type, "button", "the badge is an action, not an external link");
	assert.equal(badge.props.type, "button");
	assert.equal(badge.props.className, "dpu-update");
	assert.equal(badge.props["data-phase"], undefined, "an idle badge carries no phase");
	assert.equal(badge.props.children, "update.available");
	assert.equal(badge.props.title, "update.title");
	assert.equal(badge.props["aria-label"], "update.title");
	assert.equal(typeof badge.props.onClick, "function");
});

test("the update badge names each phase of the DSH update", () => {
	const exports = loadExports();
	const calls = [];
	const t = (key, params) => { calls.push({ key, params }); return key; };
	const info = { latest: "0.16.0" };
	assert.deepEqual(exports.updateBadge(t, info, null), { text: "update.available", title: "update.title" });
	assert.equal(exports.updateBadge(t, info, { phase: "confirm" }).text, "update.confirm");
	assert.equal(exports.updateBadge(t, info, { phase: "running", step: "installing" }).title, "update.step.installing");
	assert.equal(exports.updateBadge(t, info, { phase: "running", step: "bogus" }).title, "update.step.checking", "an unknown step falls back to checking");
	assert.equal(exports.updateBadge(t, info, { phase: "done" }).text, "update.done");
	assert.equal(exports.updateBadge(t, info, { phase: "restart" }).text, "update.restart");
	const linked = `${pkg.name} is installed neither from a registry under its own name nor from a Git commit`;
	assert.equal(exports.updateBadge(t, info, { phase: "failed", message: linked }).text, "update.failed");
	assert.deepEqual(calls.at(-1), { key: "update.failed.title", params: { reason: "update.failed.linked" } }, "a linked checkout maps to the development-copy hint");
	assert.deepEqual(exports.updateBadge(t, info, { phase: "failed", message: "boom" }).title, "update.failed.title");
	assert.equal(calls.at(-1).params.reason, "boom", "other host errors travel verbatim");
	const timedOut = exports.updateBadge(t, info, { phase: "failed", reason: "timeout", message: "" });
	assert.equal(timedOut.text, "update.failed");
	assert.deepEqual(calls.at(-1), { key: "update.failed.title", params: { reason: "update.failed.timeout" } }, "a deadline gets its own explanation instead of a blank reason");
});

test("a linked install gets a restart or manual chip, never the update button", () => {
	const exports = loadExports();
	const calls = [];
	const t = (key, params) => { calls.push({ key, params }); return key; };
	const restart = exports.localUpdateBadge(t, { restartRequired: true, installed: "1.2.3", current: "1.2.2" });
	assert.deepEqual(restart, { kind: "restart", text: "update.restartChip", title: "update.restartLocal.title" });
	assert.deepEqual(calls.at(-1), {
		key: "update.restartLocal.title",
		params: { installed: "1.2.3", current: "1.2.2" }
	});
	const manual = exports.localUpdateBadge(t, { managed: false, available: true, latest: "1.3.0" });
	assert.deepEqual(manual, { kind: "manual", text: "update.manual", title: "update.manual.title" });
	assert.deepEqual(calls.at(-1), { key: "update.manual.title", params: { v: "1.3.0" } });
});

test("a linked checkout renders its chip instead of a plugin-manager button", () => {
	const base = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 42, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
	};
	const restart = findClassName(renderWidgetData({
		...base,
		update: { current: "0.24.0", installed: "0.25.0", available: false, latest: null, managed: false, restartRequired: true }
	}, (key) => key), "dpu-update");
	assert.ok(restart !== null, "a checkout ahead of the host still shows a badge");
	assert.notEqual(restart.type, "button", "the chip must not trigger the plugin manager");
	assert.equal(restart.props.children, "update.restartChip");
	assert.equal(restart.props.text, "update.restartLocal.title", "the instant tooltip carries the restart instruction");

	const manual = findClassName(renderWidgetData({
		...base,
		update: { current: "0.24.0", installed: "0.24.0", available: true, latest: "0.25.0", managed: false, restartRequired: false }
	}, (key) => key), "dpu-update");
	assert.ok(manual !== null);
	assert.notEqual(manual.type, "button");
	assert.equal(manual.props.children, "update.manual");
	assert.equal(manual.props.text, "update.manual.title");

	const managed = findClassName(renderWidgetData({
		...base,
		update: { current: "0.24.0", installed: "0.24.0", available: true, latest: "0.25.0", managed: true, restartRequired: false }
	}, (key) => key), "dpu-update");
	assert.equal(managed.type, "button", "a registry copy keeps the DSH-managed update button");
});

test("a copy whose install source the host did not name never gets the update button", () => {
	const base = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 42, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
	};
	const chip = (update) => findClassName(renderWidgetData({ ...base, update }, (key) => key), "dpu-update");
	// `managed: null` is what a host that cannot read the profile install spec
	// reports; a host that predates the field omits it. Both used to offer a
	// button whose updateBundle call can only fail (or never answer).
	const unknownSource = chip({ current: "0.24.0", installed: "0.24.0", available: true, latest: "0.25.0", managed: null, restartRequired: false });
	assert.ok(unknownSource !== null, "the newer release is still reported");
	assert.notEqual(unknownSource.type, "button", "an unnamed source must not start an update");
	assert.equal(unknownSource.props.children, "update.unverified");
	assert.equal(unknownSource.props.text, "update.unverified.title");
	const olderHost = chip({ current: "0.24.0", available: true, latest: "0.25.0" });
	assert.ok(olderHost !== null);
	assert.notEqual(olderHost.type, "button", "a host that omits managed entirely keeps the hint, not the button");
	assert.equal(olderHost.props.children, "update.unverified");
	const noUpdate = chip({ current: "0.24.0", installed: "0.24.0", available: false, latest: null, managed: null, restartRequired: false });
	assert.equal(noUpdate, null, "nothing newer means no chip at all");
});

test("the update API is optional and probed without throwing", async () => {
	const exports = loadExports();
	assert.equal(exports.dshUpdateApi(null), null);
	assert.equal(exports.dshUpdateApi({}), null);
	assert.equal(exports.dshUpdateApi({ get: () => undefined }), null);
	assert.equal(exports.dshUpdateApi({ get: () => { throw new Error("service missing"); } }), null);
	assert.equal(exports.dshUpdateApi({ get: () => ({ pluginManager: {} }) }), null);
	assert.deepEqual(await exports.requestDshUpdate(null, "0.16.0"), { ok: false, reason: "unavailable", message: "" });
	assert.deepEqual(await exports.requestDshUpdate({ get: () => undefined }, "0.16.0"), { ok: false, reason: "unavailable", message: "" });
	assert.deepEqual(await exports.requestDshUpdate({ get: () => undefined }, ""), { ok: false, reason: "unavailable", message: "" });
});

test("requestDshUpdate calls pluginManager.updateBundle and forwards matching progress", async () => {
	const exports = loadExports();
	const calls = [];
	let listener = null;
	let disposed = 0;
	const remote = {
		pluginManager: {
			updateBundle: async (name, version, options) => {
				calls.push({ name, version, options });
				return {
					ok: true,
					value: { from: "0.15.0", to: version, step: "install", result: { changed: true, application: "applied", stage: "install", target: {} } }
				};
			}
		},
		$on: (event, fn) => {
			assert.equal(event, "plugin-manager/update-state");
			listener = fn;
			return () => { disposed += 1; };
		}
	};
	const progress = [];
	const outcome = await exports.requestDshUpdate({ get: (name) => (name === "remote" ? remote : undefined) }, "0.16.0", (entry) => progress.push(entry));
	assert.deepEqual(outcome, { ok: true, restartRequired: false });
	assert.equal(calls.length, 1);
	assert.equal(calls[0].name, pkg.name);
	assert.equal(calls[0].version, "0.16.0");
	assert.equal(typeof calls[0].options.requestId, "string");
	listener({ requestId: "someone-else", step: "removing" });
	listener({ requestId: calls[0].options.requestId, step: "installing" });
	assert.deepEqual(progress, [{ requestId: calls[0].options.requestId, step: "installing" }], "only this request's progress reaches the UI");
	assert.equal(disposed, 1, "the progress subscription is released");
});

test("requestDshUpdate distinguishes a restart-needed update from failures", async () => {
	const exports = loadExports();
	const withAnswer = (answer) => ({ get: () => ({ pluginManager: { updateBundle: async () => answer } }) });
	const restart = await exports.requestDshUpdate(withAnswer({
		ok: true,
		value: { from: "0.15.0", to: "0.16.0", step: "install", result: { changed: true, application: "restart-required", stage: "install", target: {} } }
	}), "0.16.0");
	assert.deepEqual(restart, { ok: true, restartRequired: true });
	const refused = await exports.requestDshUpdate(withAnswer({ ok: false, error: { code: "bad-request", message: "not updatable" } }), "0.16.0");
	assert.deepEqual(refused, { ok: false, reason: "refused", message: "not updatable" });
	const rolledBack = await exports.requestDshUpdate(withAnswer({
		ok: true,
		value: { from: "0.15.0", to: "0.16.0", step: "install", result: { changed: true, application: "failed", stage: "install", target: {}, error: { message: "boom" } }, restore: { changed: true } }
	}), "0.16.0");
	assert.deepEqual(rolledBack, { ok: false, reason: "failed", message: "boom" }, "a rolled-back update is a failure");
	const threw = await exports.requestDshUpdate({ get: () => ({ pluginManager: { updateBundle: async () => { throw new Error("ipc down"); } } }) }, "0.16.0");
	assert.deepEqual(threw, { ok: false, reason: "failed", message: "ipc down" });
});

test("requestDshUpdate gives up when the plugin manager never answers", async () => {
	const exports = loadExports();
	let disposed = 0;
	const remote = {
		// A host that restarted (or a plugin module reloaded) mid-call leaves the
		// promise pending forever instead of rejecting it — the 「更新中…」 bug.
		pluginManager: { updateBundle: () => new Promise(() => {}) },
		$on: () => () => { disposed += 1; }
	};
	const outcome = await exports.requestDshUpdate({ get: () => remote }, "0.16.0", () => {}, { timeoutMs: 20 });
	assert.deepEqual(outcome, { ok: false, reason: "timeout", message: "" }, "a lost reply becomes a timeout, not a permanent running state");
	assert.equal(disposed, 1, "the progress subscription is released even on the deadline");
});

test("an applied update stays hidden until the host reports it as current", () => {
	const exports = loadExports();
	const storage = new Map();
	// The bundle reads storage through `window.localStorage`, like the
	// collapse state does.
	globalThis.window.localStorage = {
		getItem: (key) => (storage.has(key) ? storage.get(key) : null),
		setItem: (key, value) => { storage.set(key, String(value)); },
		removeItem: (key) => { storage.delete(key); }
	};
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 42, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
		update: { current: "0.15.0", available: true, latest: "0.16.0", managed: true }
	};
	try {
		assert.equal(exports.readAppliedUpdateVersion(), "");
		exports.markUpdateApplied("0.16.0");
		assert.equal(exports.readAppliedUpdateVersion(), "0.16.0");
		exports.markUpdateApplied("");
		assert.equal(exports.readAppliedUpdateVersion(), "0.16.0", "an empty version is ignored");
		assert.equal(findClassName(renderWidgetData(data, (key) => key), "dpu-update"), null, "the applied version stops advertising itself");
		const newer = { ...data, update: { current: "0.15.0", available: true, latest: "0.16.1", managed: true } };
		assert.ok(findClassName(renderWidgetData(newer, (key) => key), "dpu-update") !== null, "a newer release shows the badge again");
	} finally {
		delete globalThis.window.localStorage;
	}
});

test("clicking the badge asks DSH to update and shows the restart hint", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const updates = [];
	let progressListener = null;
	const remote = {
		pluginManager: {
			updateBundle: async (name, version, options) => {
				updates.push({ name, version, options });
				progressListener({ requestId: options.requestId, step: "installing" });
				return {
					ok: true,
					value: { from: "0.15.0", to: version, step: "install", result: { changed: true, application: "restart-required", stage: "install", target: {} } }
				};
			}
		},
		$on: (_event, fn) => { progressListener = fn; return () => {}; }
	};
	const opened = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} },
		get: (name) => {
			if (name === "remote") return remote;
			if (name === "pluginNavigation") return { openBundle: (id) => opened.push(id) };
			return undefined;
		}
	};
	exports.apply(ctx);
	const body = usageBody(42);
	body.update = { current: "0.15.0", available: true, latest: "0.16.0", managed: true };
	const net = installFetch([{ status: 200, body }]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: (key) => key });
		let badge = findClassName(engine.tree, "dpu-update");
		assert.ok(badge !== null, "the loaded payload advertises the update");
		assert.equal(badge.props["data-phase"], undefined);
		await badge.props.onClick();
		await engine.paint();
		badge = findClassName(engine.tree, "dpu-update");
		assert.equal(badge.props["data-phase"], "confirm", "the first click only asks for confirmation");
		assert.equal(updates.length, 0, "nothing is installed before the confirmation");
		await badge.props.onClick();
		await engine.paint();
		badge = findClassName(engine.tree, "dpu-update");
		assert.equal(updates.length, 1, "the second click runs the update");
		assert.equal(updates[0].name, pkg.name);
		assert.equal(updates[0].version, "0.16.0");
		// The restart phase is a reminder chip with a tooltip, not a button
		// whose click would do nothing: a restart is DSH's, not the widget's.
		assert.notEqual(badge.type, "button", "the restart hint is not a dead button");
		assert.equal(badge.props.onClick, undefined);
		assert.equal(badge.props.children, "update.restart");
		assert.equal(badge.props.text, "update.restart.title", "the chip's instant tooltip says a restart is needed");
		assert.equal(opened.length, 0, "a successful update does not open the plugin panel");
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
	}
});

test("the update fallback opens this bundle in DSH's Plugins panel", () => {
	const exports = loadExports();
	const opened = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} },
		get: (name) => (name === "pluginNavigation" ? { openBundle: (id) => opened.push(id) } : undefined)
	};
	exports.apply(ctx);
	assert.equal(exports.openPluginUpdateTarget(), true, "the official panel is the preferred fallback");
	assert.deepEqual(opened, [pkg.name]);

	const bare = loadExports();
	bare.apply({ ...ctx, get: () => undefined });
	assert.equal(bare.openPluginUpdateTarget(), false, "no panel and no browser window means no fallback");
});
