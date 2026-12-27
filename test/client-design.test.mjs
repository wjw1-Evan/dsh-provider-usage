// Design review of the sidebar widget client (audit 2026-12-18, area D):
// honest 「缓存」/「上次更新」 semantics, reduced motion and screen-reader
// behaviour, the update badge against Sparkle / electron-updater prompts,
// and the settings page's validation, save/reload states and live refresh.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	pkg,
	react,
	loadExports,
	loadExportsWith,
	findType,
	findClassName,
	createHookEngine,
	resetTimers,
	timersWithDelay,
	fireTimer,
	installFetch,
	usageBody,
	renderWidgetData,
	styleTags,
	fakeTimers,
} from "./support/client-runtime.mjs";

/** `key` / `key:{"param":"value"}` — readable and placeholder-checked. */
const tt = (key, params) => (params === undefined ? key : key + ":" + JSON.stringify(params));
const keyOnly = (key) => key;

/** A localStorage backed by a Map, installed where the bundle reads it. */
function installStorage(initial = {}) {
	const store = new Map(Object.entries(initial));
	const previous = Object.getOwnPropertyDescriptor(globalThis.window, "localStorage");
	globalThis.window.localStorage = {
		getItem: (key) => (store.has(key) ? store.get(key) : null),
		setItem: (key, value) => { store.set(key, String(value)); },
		removeItem: (key) => { store.delete(key); }
	};
	return {
		store,
		restore: () => {
			if (previous === undefined) delete globalThis.window.localStorage;
			else Object.defineProperty(globalThis.window, "localStorage", previous);
		}
	};
}

/** Element whose component type carries this function name. */
function findComponent(node, name, found = []) {
	if (!node || typeof node !== "object") return found;
	if (Array.isArray(node)) {
		for (const child of node) findComponent(child, name, found);
		return found;
	}
	if (typeof node.type === "function" && node.type.name === name) found.push(node);
	if (node.props && node.props.children !== undefined) findComponent(node.props.children, name, found);
	return found;
}

const text = (tree) => JSON.stringify(tree);
/** True when `str` appears in the rendered tree (JSON-escaped like the tree). */
const shows = (tree, str) => text(tree).includes(JSON.stringify(str).slice(1, -1));

/** Render the widget with explicit hook slots (renderWidgetData seeds only 0–4). */
function renderSeeded(seeds, t, wide = true) {
	react.reset();
	for (const [index, value] of Object.entries(seeds)) react.seed(Number(index), value);
	return loadExports().Widget({ wide, t });
}

/** A dictionary seat whose number/clock locale is `locale`. */
const withLocale = (locale) => (key, params) => (key === "unit.locale" ? locale : tt(key, params));

function twoProviders(percent = 42) {
	const base = usageBody(percent);
	return {
		...base,
		enabled: ["command-code", "kimi"],
		providerOrder: ["command-code", "kimi"],
		providers: [
			...base.providers,
			{ id: "kimi", name: "Kimi Code", status: "ok", account: null, plan: null, fallback: null, balance: null,
				windows: [{ key: "weekly", labelKey: "window.weekly", percent: 10, status: "ok", resetsAt: null, windowMs: null }], meta: {} }
		]
	};
}

const updateBase = () => ({
	providers: usageBody().providers,
	update: { current: "0.15.0", installed: "0.15.0", available: true, latest: "0.16.0", managed: true, restartRequired: false }
});

// ── 「缓存」 and 「上次更新」 ─────────────────────────────────────────────────

test("a stale document's 304 never restamps the last update", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const stale = { ...usageBody(), servedStale: true };
	const net = installFetch([
		{ status: 200, etag: '"s1"', body: stale },
		{ status: 304, etag: '"s1"' },
		{ status: 304, etag: '"s1"' },
		{ status: 304, etag: '"s1"' }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: tt });
		assert.equal(engine.peek(6), 0, "a stale first answer is no fresh update");
		assert.equal(engine.peek(8), true, "and shows the cached badge");
		// Three follow-ups (the cap), each answered "unchanged": the host still
		// serves its last good read, so nothing on screen became fresh.
		for (let round = 0; round < 3; round += 1) {
			await fireTimer(engine, timersWithDelay(4_000)[0]);
			assert.equal(engine.peek(6), 0, "round " + round + ": the stamp is not moved");
			assert.equal(engine.peek(8), true, "round " + round + ": the badge stays");
		}
		assert.equal(timersWithDelay(4_000).length, 0, "the chase stops at the cap");
		assert.ok(findClassName(engine.tree, "dpu-stale") !== null, "the badge is still rendered");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a fresh document's 304 still counts as current", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const started = Date.now();
	const net = installFetch([
		{ status: 200, etag: '"f1"', body: usageBody() },
		{ status: 304, etag: '"f1"' }
	]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: tt });
		const first = engine.peek(6);
		assert.ok(first >= started, "a fresh answer is stamped");
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.ok(engine.peek(6) >= first, "an unchanged fresh document stays current");
		assert.equal(engine.peek(8), false, "with no cached badge");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("one stale card is named with its own time while the others stay current", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const doc = twoProviders();
	doc.providers[1] = { ...doc.providers[1], servedStale: true };
	doc.servedStale = true;
	const later = twoProviders();
	later.providers[0] = { ...later.providers[0], windows: [{ ...later.providers[0].windows[0], percent: 50 }] };
	later.providers[1] = { ...later.providers[1], servedStale: true };
	later.servedStale = true;
	const net = installFetch([
		{ status: 200, etag: '"a"', body: doc },
		{ status: 200, etag: '"b"', body: later }
	]);
	// A controlled clock: the mount and the timer must not land in the same
	// millisecond (then "later" would not be strictly greater and the test
	// would flake under load).
	const realNow = Date.now;
	let clock = Date.parse("2026-12-18T05:30:00Z");
	Date.now = () => clock;
	try {
		await engine.mount(exports.Widget, { wide: true, t: withLocale("zh") });
		const badge = findClassName(engine.tree, "dpu-stale");
		assert.ok(badge !== null, "the badge still warns that something is cached");
		assert.equal(badge.props.title, 'widget.stale.one.title:{"provider":"Kimi Code","time":"—"}',
			"the tooltip names the one card behind and when it last answered fresh");
		const first = engine.peek(6);
		assert.ok(first > 0, "the other card's fresh read is stamped");
		clock += 30_000;
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		assert.ok(engine.peek(6) > first, "the refresh tooltip follows the cards that are current, not the one that is not");
		const refresh = findType(engine.tree, "button").find((button) => button.props.className === "dpu-refresh");
		assert.match(refresh.props.title, /^refresh\.last:\{"time":"\d\d:\d\d"\}$/, "last update reads as a clock time");
	} finally {
		Date.now = realNow;
		net.restore();
		resetTimers();
	}
});

test("the low-balance tone follows the host's thresholds", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const doc = twoProviders();
	doc.providers[0] = {
		...doc.providers[0],
		balance: { amount: 8, currency: "USD", source: "test" },
		windows: []
	};
	doc.thresholds = { warn: 10, critical: 3 };
	const net = installFetch([{ status: 200, etag: '"t"', body: doc }]);
	try {
		await engine.mount(exports.Widget, { wide: true, t: withLocale("zh") });
		const badge = findClassName(engine.tree, "dpu-provider-balance");
		assert.ok(badge !== null, "the balance chip rendered");
		assert.match(badge.props.className, /dpu-low/, "8 is amber when the host sets warn at 10");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("several stale cards are listed with one time each", () => {
	const data = {
		providers: [
			{ id: "glm", name: "GLM Code Plan", status: "ok", account: null, plan: null, fallback: null, balance: null, windows: [], meta: {}, servedStale: true },
			{ id: "kimi", name: "", status: "ok", account: null, plan: null, fallback: null, balance: null, windows: [], meta: {}, servedStale: true },
			{ id: "minimax", name: "MiniMax Coding Plan", status: "ok", account: null, plan: null, fallback: null, balance: null, windows: [], meta: {} }
		],
		servedStale: true
	};
	const badge = findClassName(renderWidgetData(data, tt), "dpu-stale");
	assert.equal(badge.props.title, 'widget.stale.some.title:{"providers":"GLM Code Plan · provider.kimi","times":"GLM Code Plan — · provider.kimi —"}',
		"every card behind is named, with its own last-fresh time");
	// An older host that flags only the document keeps the single-stamp wording.
	const flaggedOnly = { ...data, providers: data.providers.map((provider) => ({ ...provider, servedStale: undefined })) };
	assert.equal(findClassName(renderWidgetData(flaggedOnly, tt), "dpu-stale").props.title, 'widget.stale.title:{"time":"—"}');
});

test("the settings page does not stamp a stale answer as updated now", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const settings = { status: 200, body: { ok: true, revision: 1, value: {}, detection: null } };
	const stale = twoProviders();
	stale.providers = stale.providers.map((provider) => ({ ...provider, servedStale: true }));
	stale.servedStale = true;
	const net = installFetch([settings, { status: 200, body: stale }, { status: 200, body: twoProviders() }]);
	try {
		await engine.mount(exports.SettingsPage, { t: withLocale("zh") });
		assert.equal(engine.peek(5).at, 0, "a first, stale answer carries no 「更新于」 stamp");
		assert.doesNotMatch(text(engine.tree), /cfg\.usage\.updatedAt/, "nothing vouches for the stale numbers");
		const chip = findClassName(engine.tree, "dpu-stale");
		assert.ok(chip !== null, "the cached chip is shown instead");
		assert.equal(chip.props.title, 'widget.stale.title:{"time":"—"}');
		const refresh = findType(engine.tree, "button").find((button) => button.key === "usage-refresh");
		await refresh.props.onClick();
		await engine.paint();
		assert.ok(engine.peek(5).at > 0, "the forced fresh read is stamped");
		assert.match(text(engine.tree), /cfg\.usage\.updatedAt:\{\\"time\\":\\"\d\d:\d\d\\"\}/, "the fresh read is stamped in the dictionary's clock form");
		assert.equal(findClassName(engine.tree, "dpu-stale"), null, "and the chip goes away");
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a refresh the user asked for shows progress and cannot be stacked; the poll does not", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, etag: '"v1"', body: usageBody() },
		{ status: 200, etag: '"v2"', body: usageBody(43) },
		{ status: 200, etag: '"v2"', body: usageBody(43) }
	]);
	const original = globalThis.fetch;
	let reads = 0;
	let release = null;
	globalThis.fetch = async (url, init) => {
		if (String(url).includes("/usage") && (reads += 1) >= 2) await new Promise((resolve) => { release = resolve; });
		return original(url, init);
	};
	const button = () => findType(engine.tree, "button").find((entry) => entry.props.className === "dpu-refresh");
	try {
		await engine.mount(exports.Widget, { wide: true, t: tt });
		assert.equal(button().props.disabled, false);
		assert.equal(button().props["aria-busy"], undefined);
		// A background poll tick: the button keeps its idle look.
		await fireTimer(engine, timersWithDelay(30_000)[0]);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(button().props.disabled, false, "the poll does not flip the button");
		assert.equal(button().props["aria-busy"], undefined);
		release();
		await engine.paint();
		// The refresh button forces a read: it shows progress and ignores a
		// second click until the answer is in.
		button().props.onClick();
		await engine.paint();
		assert.equal(button().props.disabled, true, "busy while the forced read is pending");
		assert.equal(button().props["aria-busy"], true);
		assert.equal(button().props.children, "refresh", "the label stays, so the header keeps its width");
		const forced = net.requests.filter((request) => request.url.includes("refresh=1")).length;
		button().props.onClick();
		await engine.paint();
		assert.equal(net.requests.filter((request) => request.url.includes("refresh=1")).length, forced, "a second click starts no second forced read");
		release();
		await engine.paint();
		assert.equal(button().props.disabled, false, "idle again once the answer landed");
		assert.equal(button().props["aria-busy"], undefined);
		assert.match(button().props.title, /^refresh\.last:/, "and the tooltip names the fresh read");
	} finally {
		globalThis.fetch = original;
		net.restore();
		resetTimers();
	}
});

// ── motion and screen readers ───────────────────────────────────────────────

test("the stylesheet honours reduced motion, hides sr-only text and rings the retry controls", () => {
	loadExports();
	const css = styleTags[styleTags.length - 1].textContent;
	assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{\.dpu-widget \*,\.dpu-widget \*::before,\.dpu-widget \*::after,\.dpu-rail \*,\.dpu-cfg \*,\.dpu-cfg \*::before,\.dpu-cfg \*::after\{[^}]*animation-duration:\.001ms !important;[^}]*animation-iteration-count:1 !important;[^}]*transition-duration:\.001ms !important;\}\}/,
		"the same kill switch as the macOS panel covers the widget, the rail and the settings page");
	assert.match(css, /\.dpu-sr-only\{[^}]*position:absolute;[^}]*width:1px;[^}]*clip:rect\(0 0 0 0\)/, "a standard visually-hidden class");
	assert.match(css, /\.dpu-err\.dpu-retry:focus-visible,\.dpu-provider-balance\.dpu-recharge:focus-visible\{[^}]*outline:1px solid var\(--dsw-alias-label-primary\)/,
		"the retry lines and the recharge link show the keyboard focus ring");
});

test("the rolling balance is sight-only and is skipped under reduced motion", async () => {
	const frames = [];
	const hadRaf = Object.getOwnPropertyDescriptor(globalThis.window, "requestAnimationFrame");
	const hadMatchMedia = Object.getOwnPropertyDescriptor(globalThis.window, "matchMedia");
	globalThis.window.requestAnimationFrame = (callback) => { frames.push(callback); return frames.length; };
	globalThis.window.cancelAnimationFrame = () => {};
	delete globalThis.window.matchMedia;
	try {
		const data = usageBody();
		data.providers[0].balance = { amount: 4.88, currency: "USD", source: "test" };
		const [animated] = findComponent(renderSeeded({
			0: data,
			4: { "command-code": { amount: -0.26, currency: "USD", from: 5.14, to: 4.88, seq: 1 } }
		}, keyOnly), "AnimatedBalance");
		assert.ok(animated !== undefined, "a changed balance renders through AnimatedBalance");

		const engine = createHookEngine();
		const exports = loadExportsWith(engine);
		// The component must come from the engine-bound bundle instance, so
		// its effects run on the engine's hook slots.
		await engine.mount(exports.AnimatedBalance, animated.props);
		const roll = engine.tree;
		assert.equal(roll.props.className, "dpu-balance-value");
		assert.equal(roll.props.children[0].props["aria-hidden"], "true", "the moving digits are hidden from assistive technology");
		assert.equal(roll.props.children[1].props.className, "dpu-sr-only", "and a static copy of the final value is announced instead");
		assert.equal(roll.props.children[1].props.children, "$4.88");
		assert.equal(frames.length, 1, "one frame drives the roll");
		frames.shift()(Date.now() + 325);
		await engine.paint();
		assert.equal(engine.tree.props.children[0].props.children, "$4.91", "half-way through the roll reads between the two values");
		assert.equal(engine.tree.props.children[1].props.children, "$4.88", "while the announced value is already final");
		frames.shift()(Date.now() + 2000);
		await engine.paint();
		assert.equal(engine.tree.props.children[0].props.children, "$4.88");
		assert.equal(exports.formatMoney({ amount: 4.88, currency: "USD" }), "$4.88", "sanity: the roll ends on the formatted target");
		// No delta (a plain balance) renders the bare text, no wrapper.
		assert.equal(exports.AnimatedBalance({ value: 4.88, currency: "USD", delta: null }), "$4.88", "without a delta the badge renders its text directly");
		assert.equal(exports.AnimatedBalance({ value: 4.88, currency: "USD", delta: { amount: 0, currency: "USD", from: 4.88, to: 4.88, seq: 2 } }), "$4.88", "nor does a delta that ends where it starts");
		assert.equal(engine.tree.props.children[0].props.children, "$4.88");

		// Reduced motion: no frame is scheduled at all, the value just changes.
		globalThis.window.matchMedia = (query) => ({ matches: /reduced-motion/.test(query) });
		const calm = createHookEngine();
		await calm.mount(loadExportsWith(calm).AnimatedBalance, animated.props);
		assert.equal(frames.length, 0, "reduced motion schedules no animation frame");
		assert.equal(calm.tree.props.children[0].props.children, "$4.88", "the final value is shown at once");
		calm.unmount();
	} finally {
		if (hadRaf === undefined) delete globalThis.window.requestAnimationFrame;
		else Object.defineProperty(globalThis.window, "requestAnimationFrame", hadRaf);
		if (hadMatchMedia === undefined) delete globalThis.window.matchMedia;
		else Object.defineProperty(globalThis.window, "matchMedia", hadMatchMedia);
	}
});

test("the widget announces errors and update phases through one polite live region", () => {
	react.reset();
	const quiet = renderWidgetData(usageBody(), tt);
	const live = findType(quiet, "span").filter((span) => span.props["aria-live"] !== undefined);
	assert.equal(live.length, 1, "exactly one live region");
	assert.equal(live[0].props.role, "status");
	assert.equal(live[0].props["aria-live"], "polite", "polite: a sidebar widget never interrupts");
	assert.equal(live[0].props.children, "", "silent while nothing is wrong");
	assert.equal(live[0].props.className, "dpu-sr-only", "and invisible");
	assert.equal((text(quiet).match(/aria-live/g) ?? []).length, 1, "no balance, delta or tooltip is ever announced frame by frame");

	const failed = renderSeeded({ 0: usageBody(), 1: "Kimi Code: 401" }, tt);
	assert.equal(findType(failed, "span").find((span) => span.props.role === "status").props.children, "Kimi Code: 401 · error.retry",
		"a failed read is announced with the way out");

	const done = renderSeeded({ 0: updateBase(), 7: { phase: "done", version: "0.16.0" } }, tt);
	assert.equal(findType(done, "span").find((span) => span.props.role === "status").props.children, "update.done. update.done.title:{\"v\":\"0.16.0\"}",
		"the update outcome is announced too");
	assert.doesNotMatch(text(done), /dpu-balance-float[^}]*aria-live/, "the floating delta stays decorative");
});

test("an open tooltip is described by its trigger", () => {
	react.reset();
	const exports = loadExports();
	const closed = exports.MetricTip({ className: "dpu-row-tokens", text: "detail", children: "1 / 2" });
	assert.equal(closed.props["aria-describedby"], undefined, "nothing to describe while closed");
	assert.equal(closed.props["aria-expanded"], false);
	react.reset();
	react.seed(0, true);
	const open = exports.MetricTip({ className: "dpu-row-tokens", text: "detail", children: "1 / 2" });
	assert.equal(open.props["aria-expanded"], true);
	const tip = open.props.children[1];
	assert.equal(tip.props.role, "tooltip");
	assert.equal(open.props["aria-describedby"], tip.props.id, "the trigger points at its tooltip (WAI-ARIA tooltip pattern)");
	assert.match(tip.props.id, /^dpu-tip-\d+$/);
});

test("the collapsed rail carries the whole summary as its label", () => {
	react.reset();
	react.seed(0, usageBody());
	const rail = loadExports().Widget({ wide: false, t: tt });
	assert.equal(rail.props.className, "dpu-rail");
	assert.equal(rail.props.role, "img");
	assert.equal(rail.props["aria-label"], 'rail.all:{"summary":"Command Code 42%"}', "a screen reader gets the summary, not a bare 42%");
	assert.equal(rail.props.children, "42%");
});

// ── update badge against Sparkle / electron-updater ──────────────────────────

test("a pending restart survives a page reload and is a chip, not a dead button", () => {
	const storage = installStorage({ "dsh-multi-provider-usage.applied-update": JSON.stringify({ v: "0.16.0", r: true }) });
	try {
		const exports = loadExports();
		assert.equal(exports.readAppliedUpdateVersion(), "0.16.0", "the version is still readable");
		assert.deepEqual(exports.readAppliedUpdate(), { version: "0.16.0", restartRequired: true });
		const chip = findClassName(renderWidgetData(updateBase(), tt), "dpu-update");
		assert.ok(chip !== null, "the restart reminder is still shown after the reload");
		assert.notEqual(chip.type, "button", "it is not a button: nothing the widget could do would restart DSH");
		assert.equal(chip.props.onClick, undefined);
		assert.equal(chip.props.children, "update.restartChip");
		assert.equal(chip.props.text, 'update.restart.title:{"v":"0.16.0"}');
		// A plain update that needed no reload stays quiet, as before.
		storage.store.set("dsh-multi-provider-usage.applied-update", JSON.stringify({ v: "0.16.0", r: false }));
		assert.equal(findClassName(renderWidgetData(updateBase(), tt), "dpu-update"), null);
		// A marker written by an older build is the bare version: no restart flag.
		storage.store.set("dsh-multi-provider-usage.applied-update", "0.16.0");
		assert.equal(findClassName(renderWidgetData(updateBase(), tt), "dpu-update"), null);
		assert.deepEqual(exports.readAppliedUpdate(), { version: "0.16.0", restartRequired: false });
		// The marker is written with the flag.
		exports.markUpdateApplied("0.17.0", true);
		assert.equal(storage.store.get("dsh-multi-provider-usage.applied-update"), JSON.stringify({ v: "0.17.0", r: true }));
	} finally {
		storage.restore();
	}
});

test("a skipped version stays quiet until a newer release, and can be unskipped", () => {
	const storage = installStorage();
	try {
		const exports = loadExports();
		exports.skipUpdateVersion("0.16.0");
		assert.equal(storage.store.get("dsh-multi-provider-usage.skipped-update"), "0.16.0");
		assert.equal(findClassName(renderWidgetData(updateBase(), tt), "dpu-update"), null, "the skipped release is not advertised");
		const newer = updateBase();
		newer.update = { ...newer.update, latest: "0.16.1" };
		const badge = findClassName(renderWidgetData(newer, tt), "dpu-update");
		assert.equal(badge.type, "button", "a newer release shows the button again");
		assert.equal(badge.props.children, 'update.available:{"v":"0.16.1"}');
		// Manual / unverified chips are offers too and obey the skip; the
		// restart reminder of a linked checkout is a fact and stays.
		const manual = updateBase();
		manual.update = { ...manual.update, managed: false };
		assert.equal(findClassName(renderWidgetData(manual, tt), "dpu-update"), null);
		const linked = updateBase();
		linked.update = { ...linked.update, managed: false, restartRequired: true, installed: "0.17.0" };
		assert.equal(findClassName(renderWidgetData(linked, tt), "dpu-update").props.children, "update.restartChip");
		exports.unskipUpdateVersion();
		assert.equal(storage.store.has("dsh-multi-provider-usage.skipped-update"), false);
		assert.equal(findClassName(renderWidgetData(updateBase(), tt), "dpu-update").type, "button", "unskipped, the badge is back");
	} finally {
		storage.restore();
	}
});

test("release notes link to the repository's tag", () => {
	const exports = loadExports();
	const repository = pkg.repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
	assert.equal(exports.releaseNotesUrl("0.38.3"), repository + "/releases/tag/v0.38.3");
	assert.equal(exports.releaseNotesUrl("v0.38.3"), repository + "/releases/tag/v0.38.3", "a leading v is not doubled");
	assert.match(repository, /^https:\/\/github\.com\//);
});

test("the settings update row carries release notes, skip and the way back", () => {
	const storage = installStorage();
	try {
		const exports = loadExports();
		const changed = [];
		react.reset();
		const row = exports.UpdateRow({ t: tt, update: { available: true, latest: "0.16.0", managed: true }, onChanged: () => changed.push(1) });
		assert.ok(shows(row, 'cfg.update.available:{"v":"0.16.0"}'));
		assert.equal(findType(row, "a")[0].props.href, exports.releaseNotesUrl("0.16.0"), "release notes are one click away");
		assert.equal(findType(row, "a")[0].props.target, "_blank");
		assert.match(text(row), /cfg\.update\.skip/);
		assert.match(text(row), /cfg\.update\.how/, "a manager-owned install is told where the update starts");
		const [skip] = findType(row, "button");
		assert.equal(skip.props.className, "dpu-cfg-button", "the small button keeps the shared hover/focus class");
		skip.props.onClick();
		assert.equal(storage.store.get("dsh-multi-provider-usage.skipped-update"), "0.16.0");
		assert.equal(changed.length, 1, "the widget is told to drop the badge now");

		react.reset();
		const skipped = exports.UpdateRow({ t: tt, update: { available: true, latest: "0.16.0", managed: true }, onChanged: () => changed.push(1) });
		assert.ok(shows(skipped, 'cfg.update.skipped:{"v":"0.16.0"}'));
		assert.match(text(skipped), /cfg\.update\.unskip/);
		assert.doesNotMatch(text(skipped), /cfg\.update\.how/);
		findType(skipped, "button")[0].props.onClick();
		assert.equal(storage.store.has("dsh-multi-provider-usage.skipped-update"), false);

		react.reset();
		const linked = exports.UpdateRow({ t: tt, update: { available: true, latest: "0.16.0", managed: false }, onChanged: () => {} });
		assert.doesNotMatch(text(linked), /cfg\.update\.how/, "a linked checkout is not sent to a button that must fail");
		assert.equal(exports.UpdateRow({ t: tt, update: { available: false, latest: null } }), null);
		assert.equal(exports.UpdateRow({ t: tt, update: null }), null);
	} finally {
		storage.restore();
	}
});

test("the settings page renders the update row from the usage snapshot", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const usage = twoProviders();
	usage.update = { current: "0.15.0", available: true, latest: "0.16.0", managed: true };
	const net = installFetch([
		{ status: 200, body: { ok: true, revision: 1, value: {}, detection: null } },
		{ status: 200, body: usage }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: tt });
		const row = findType(engine.tree, exports.UpdateRow)[0];
		assert.ok(row !== undefined, "the page mounts the update row from the usage snapshot");
		assert.deepEqual(Object.keys(row.props).sort(), ["onChanged", "t", "update"]);
		const rendered = exports.UpdateRow(row.props);
		assert.ok(shows(rendered, 'cfg.update.available:{"v":"0.16.0"}'), "the release is named on the page");
		assert.match(text(rendered), /releases\/tag\/v0\.16\.0/, "with its release notes");
	} finally {
		net.restore();
		resetTimers();
	}
});

// ── settings page: validation, save / reload states, live refresh ───────────

const settingsValue = () => ({
	opencodeGoEnabled: true,
	opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
	commandCodeEnabled: true,
	commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
	glmEnabled: true,
	glmApiKeyEnv: "ZAI_API_KEY",
	glmRegion: "auto",
	glmResetAutoUse: true,
	glmResetAutoUseBefore: "5m",
	providerOrder: ["opencode-go", "command-code", "glm"]
});

/** Mount-ready seeds of SettingsPage for the plain (hook-less) renderer. */
function renderSettings(form, value = {}) {
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
	react.seed(1, form);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null, at: 0 });
	return loadExports().SettingsPage({ t: tt });
}

test("an invalid credential ref is named inline, described to its input and blocks the save", () => {
	const exports = loadExports();
	const cases = (value) => {
		react.reset();
		return JSON.stringify(exports.formFromValue({ glmApiKeyEnv: value }));
	};
	// The host's rule, mirrored: identifier characters only, no leading digit.
	for (const bad of ["ZAI-KEY", "9KEY", "ZAI KEY", "ZAI.KEY", "x".repeat(129)]) {
		const form = exports.formFromValue({ glmApiKeyEnv: bad });
		const page = renderSettings(form, settingsValue());
		const input = findType(page, "input").find((entry) => entry.props["aria-invalid"] === true);
		assert.ok(input !== undefined, JSON.stringify(bad) + " is flagged");
		assert.equal(input.props["aria-describedby"], "glm-credential-error");
		const error = findType(page, "span").find((span) => span.props.id === "glm-credential-error");
		assert.equal(error.props.children, "cfg.credential.invalid", "the reason sits under the field");
		const save = findType(page, "button").find((button) => button.props.children === "cfg.save");
		assert.equal(save.props.disabled, true, "the save is held back");
		assert.ok(shows(page, 'cfg.credential.blocked:{"n":1}'), "and the footer counts why");
		assert.equal(cases(bad).includes("glmApiKeyEnv"), true);
	}
	for (const good of ["ZAI_API_KEY", "_KEY", "k2", "x".repeat(128), "", "  "]) {
		const page = renderSettings(exports.formFromValue({ glmApiKeyEnv: good }), settingsValue());
		assert.equal(findType(page, "input").some((entry) => entry.props["aria-invalid"] === true), false, JSON.stringify(good) + " passes");
		assert.doesNotMatch(text(page), /cfg\.credential\.(?:invalid|blocked)/);
		assert.equal(findType(page, "button").find((button) => button.props.children === "cfg.save").props.disabled, false);
	}
	// Surrounding whitespace is the host's trim, not an error.
	const padded = renderSettings(exports.formFromValue({ glmApiKeyEnv: " ZAI_API_KEY " }), settingsValue());
	assert.doesNotMatch(text(padded), /cfg\.credential\.invalid/);
});

test("a save reached despite an invalid ref explains instead of posting", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = settingsValue();
	const usage = { status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } };
	const net = installFetch([
		{ status: 200, body: { ok: true, revision: 3, value, detection: null } },
		usage
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: tt });
		const input = findType(engine.tree, "input").find((entry) => entry.props.value === "ZAI_API_KEY");
		input.props.onChange({ target: { value: "ZAI-KEY" } });
		await engine.paint();
		const save = findType(engine.tree, "button").find((button) => button.props.children === "cfg.save");
		assert.equal(save.props.disabled, true);
		await save.props.onClick();
		await engine.paint();
		assert.equal(net.requests.filter((request) => request.init.method === "POST").length, 0, "nothing is posted");
		assert.ok(shows(engine.tree, 'cfg.credential.blocked:{"n":1}'));
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a save posts trimmed credential refs", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = settingsValue();
	const usage = { status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } };
	const net = installFetch([
		{ status: 200, body: { ok: true, revision: 3, value, detection: null } },
		usage,
		{ status: 200, body: { ok: true, revision: 4 } },
		{ status: 200, body: { ok: true, revision: 4, value: { ...value, glmApiKeyEnv: "ZAI_CODING_KEY", glmResetAutoUse: false }, detection: null } },
		usage
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: tt });
		const input = findType(engine.tree, "input").find((entry) => entry.props.value === "ZAI_API_KEY");
		input.props.onChange({ target: { value: " ZAI_CODING_KEY " } });
		await engine.paint();
		await findType(engine.tree, "button").find((button) => button.props.children === "cfg.save").props.onClick();
		await engine.paint();
		const write = net.requests.find((request) => request.init.method === "POST");
		assert.deepEqual(JSON.parse(write.init.body), { patch: { glmApiKeyEnv: "ZAI_CODING_KEY", glmResetAutoUse: false }, expectedRevision: 3 }, "trim the reference and clear automatic spend permission on a new key");
		assert.equal(engine.peek(1).glmApiKeyEnv, "ZAI_CODING_KEY");
		assert.doesNotMatch(text(engine.tree), /cfg\.unsaved/);
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a failed reload after a save leaves no unsaved mark beside saved, and no second write", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = settingsValue();
	const usage = { status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } };
	const net = installFetch([
		{ status: 200, body: { ok: true, revision: 3, value, detection: null } },
		usage,
		{ status: 200, body: { ok: true, revision: 4 } },
		// The follow-up read fails although the write went through.
		{ status: 500, body: { ok: false, error: "boom" } },
		usage
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: tt });
		const select = findType(engine.tree, "select").find((entry) => entry.props.value === "5m");
		select.props.onChange({ target: { value: "1h" } });
		await engine.paint();
		assert.match(text(engine.tree), /cfg\.unsaved/);
		await findType(engine.tree, "button").find((button) => button.props.children === "cfg.save").props.onClick();
		await engine.paint();
		assert.match(text(engine.tree), /cfg\.saved/);
		assert.doesNotMatch(text(engine.tree), /cfg\.unsaved/, "the submitted value counts as saved");
		assert.doesNotMatch(text(engine.tree), /cfg\.loadFailed/, "the quiet re-read failure does not replace the page");
		assert.equal(engine.peek(0).value.glmResetAutoUseBefore, "1h", "the loaded value holds what was written");
		assert.equal(engine.peek(0).revision, 4, "and the host's revision, so the next save is valid");
		assert.equal(engine.peek(1).glmResetAutoUseBefore, "1h");
		// Saving again has nothing to write.
		await findType(engine.tree, "button").find((button) => button.props.children === "cfg.save").props.onClick();
		await engine.paint();
		assert.equal(net.requests.filter((request) => request.init.method === "POST").length, 1, "no repeated write of the same fields");
		assert.match(text(engine.tree), /cfg\.noChanges/);
	} finally {
		net.restore();
		resetTimers();
	}
});

test("edits typed while a save is in flight survive the reload", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = { ...settingsValue(), kimiEnabled: true, kimiApiKeyEnv: "", kimiRegion: "auto" };
	const usage = { status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } };
	const net = installFetch([
		{ status: 200, body: { ok: true, revision: 3, value, detection: null } },
		usage,
		{ status: 200, body: { ok: true, revision: 4 } },
		{ status: 200, body: { ok: true, revision: 4, value: { ...value, glmResetAutoUseBefore: "1h" }, detection: null } },
		usage
	]);
	const original = globalThis.fetch;
	let releasePost = null;
	globalThis.fetch = async (url, init) => {
		if (init && init.method === "POST") {
			await new Promise((resolve) => { releasePost = resolve; });
		}
		return original(url, init);
	};
	try {
		await engine.mount(exports.SettingsPage, { t: tt });
		const select = findType(engine.tree, "select").find((entry) => entry.props.value === "5m");
		select.props.onChange({ target: { value: "1h" } });
		await engine.paint();
		const save = findType(engine.tree, "button").find((button) => button.props.children === "cfg.save");
		const pending = save.props.onClick();
		await engine.paint();
		assert.equal(typeof releasePost, "function", "the write is in flight");
		// The user keeps typing while the save runs.
		const kimiToggle = findType(engine.tree, "input").find((entry) => entry.props.type === "checkbox" && entry.key === undefined);
		const toggles = findType(engine.tree, "input").filter((entry) => entry.props.type === "checkbox");
		const kimi = toggles.find((entry) => entry.props.checked === true && entry.props.children === undefined);
		assert.ok(kimi !== undefined || kimiToggle !== undefined);
		toggles[toggles.length - 1].props.onChange({ target: { checked: false } });
		await engine.paint();
		releasePost();
		await pending;
		await engine.paint();
		assert.equal(engine.peek(1).glmResetAutoUseBefore, "1h", "the saved field follows the saved value");
		assert.equal(engine.peek(1).providerOrder.includes("glm"), true);
		const lastToggle = findType(engine.tree, "input").filter((entry) => entry.props.type === "checkbox");
		assert.equal(lastToggle[lastToggle.length - 1].props.checked, false, "the edit made during the save is not reverted");
		assert.match(text(engine.tree), /cfg\.unsaved/, "and still reads as unsaved");
	} finally {
		globalThis.fetch = original;
		net.restore();
		resetTimers();
	}
});

test("the minute tick refreshes behind the numbers; only a forced read reads as refreshing", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const settings = { status: 200, body: { ok: true, revision: 1, value: {}, detection: null } };
	const net = installFetch([
		settings, { status: 200, body: twoProviders() },
		{ status: 200, body: twoProviders(43) },
		{ status: 200, body: twoProviders(44) }
	]);
	const original = globalThis.fetch;
	const gates = [];
	let usageReads = 0;
	globalThis.fetch = async (url, init) => {
		if (String(url).startsWith("/provider-usage/usage") && (usageReads += 1) > 1) {
			await new Promise((resolve) => { gates.push(resolve); });
		}
		return original(url, init);
	};
	const refreshButton = () => findType(engine.tree, "button").find((button) => button.key === "usage-refresh");
	try {
		await engine.mount(exports.SettingsPage, { t: tt });
		assert.equal(usageReads, 1, "the first read went through ungated");
		assert.equal(refreshButton().props.children, "cfg.usage.refresh");
		// The 60 s tick starts a read: the button keeps its label.
		const tick = [...fakeTimers.values()].find((timer) => timer.ms === 60_000 && timer.repeat === true);
		assert.ok(tick !== undefined, "the page polls every minute");
		tick.fn();
		await engine.paint();
		assert.equal(gates.length, 1, "a background read is pending");
		assert.equal(refreshButton().props.children, "cfg.usage.refresh", "no flicker on a background refresh");
		assert.equal(refreshButton().props.disabled, false, "and the button stays usable");
		gates.shift()();
		await engine.paint();
		assert.match(text(engine.tree), /"percent":43/, "the background read landed");
		// The button forces a read: now it says so.
		refreshButton().props.onClick();
		await engine.paint();
		assert.equal(gates.length, 1);
		assert.equal(refreshButton().props.children, "cfg.usage.refreshing", "a user-asked read shows progress");
		assert.equal(refreshButton().props.disabled, true);
		gates.shift()();
		await engine.paint();
		assert.equal(refreshButton().props.children, "cfg.usage.refresh");
	} finally {
		globalThis.fetch = original;
		net.restore();
		resetTimers();
	}
});

test("the settings message is a live region that exists before it speaks", () => {
	const page = renderSettings(loadExports().formFromValue(settingsValue()), settingsValue());
	const live = findType(page, "p").filter((line) => line.props.role === "status");
	assert.equal(live.length, 1, "one status line");
	assert.equal(live[0].key, "message");
	assert.equal(live[0].props.children, "", "present and silent before any message");
	assert.equal((text(page).match(/role":"status"/g) ?? []).length, 1, "and the only live region on the page");
});

// ── i18n and number / time formats ───────────────────────────────────────────

test("both locales carry the new keys with matching placeholders", () => {
	const tables = [];
	loadExports().apply({
		effect: (fn) => fn(),
		locale: { register: (_ns, dicts) => { tables.push(dicts); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	const [dicts] = tables;
	const placeholders = (value) => [...String(value).matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort().join(",");
	assert.deepEqual(Object.keys(dicts.zh).sort(), Object.keys(dicts.en).sort(), "same keys in both dictionaries");
	for (const key of Object.keys(dicts.zh)) {
		assert.equal(placeholders(dicts.zh[key]), placeholders(dicts.en[key]), key + " uses the same placeholders");
	}
	for (const key of ["widget.stale.one.title", "widget.stale.some.title", "cfg.credential.invalid", "cfg.credential.blocked",
		"cfg.update.available", "cfg.update.skipped", "cfg.update.notes", "cfg.update.skip", "cfg.update.unskip", "cfg.update.how"]) {
		assert.ok(key in dicts.zh, key + " exists");
		assert.ok(dicts.zh[key] !== dicts.en[key] || key === "cfg.update.notes", key + " is translated");
	}
	assert.match(dicts.zh["update.title"], /发行说明/, "the badge tooltip points at the release notes");
	assert.match(dicts.en["update.title"], /release notes/i);
	assert.doesNotMatch(dicts.en["cfg.update.how"], /\{/, "the hint carries no stray placeholder");
});

test("clock stamps follow the active dictionary, not the browser", () => {
	const at = new Date(2026, 11, 18, 14, 5).getTime();
	const stamp = (locale) => {
		const refresh = findType(renderSeeded({ 0: usageBody(), 6: at }, withLocale(locale)), "button").find((button) => button.props.className === "dpu-refresh");
		return refresh.props.title;
	};
	assert.equal(stamp("zh"), 'refresh.last:{"time":"14:05"}', "Chinese reads 24-hour");
	assert.match(stamp("en"), /^refresh\.last:\{"time":"02:05 PM"\}$/, "English keeps its own 12-hour clock");
});
