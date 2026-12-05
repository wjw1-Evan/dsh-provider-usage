// Client-bundle contract: module-loader id, slot registrations, the view
// boundary, exported components and the no-top-level-globals constraint.
// The bundle is a plain factory, so a small window/react stub can load it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { loadHost, readClientText } from "./support/harness.mjs";

const host = await loadHost();
const pkg = JSON.parse(readFileSync(path.resolve("package.json"), "utf8"));

// ── browser shell stubs ────────────────────────────────────────────────────
const styleTags = [];
const documentListeners = new Map();
globalThis.document = {
	hidden: false,
	querySelector: () => null,
	createElement: () => ({ dataset: {}, textContent: "" }),
	head: { appendChild: (tag) => styleTags.push(tag) },
	addEventListener: (type, listener) => {
		const list = documentListeners.get(type) ?? [];
		list.push(listener);
		documentListeners.set(type, list);
	},
	removeEventListener: (type, listener) => {
		const list = documentListeners.get(type) ?? [];
		documentListeners.set(type, list.filter((entry) => entry !== listener));
	}
};

/** Fake timers the widget/settings page schedule through `window.*`. */
const fakeTimers = new Map();
let fakeTimerSeq = 0;
const addFakeTimer = (repeat) => (fn, ms) => {
	const id = ++fakeTimerSeq;
	fakeTimers.set(id, { id, fn, ms, repeat });
	return id;
};
const clearFakeTimer = (id) => { fakeTimers.delete(id); };

let captured = null;
globalThis.window = {
	__ModuleLoader__: {
		load: (entry) => { captured = entry; }
	},
	setTimeout: addFakeTimer(false),
	clearTimeout: clearFakeTimer,
	setInterval: addFakeTimer(true),
	clearInterval: clearFakeTimer
};

/** Minimal hook implementation: enough to construct elements, no effects. */
function installHooks() {
	const states = [];
	let cursor = 0;
	return {
		reset() { cursor = 0; states.length = 0; },
		rewind() { cursor = 0; },
		seed(index, value) { states[index] = value; },
		/** Read one state slot without re-rendering (assertions). */
		peek(index) { return states[index]; },
		useState(initial) {
			const index = cursor++;
			if (!(index in states)) states[index] = typeof initial === "function" ? initial() : initial;
			return [states[index], (next) => { states[index] = typeof next === "function" ? next(states[index]) : next; }];
		},
		useEffect() {},
		useRef(initial) { return { current: initial }; },
		useCallback(fn) { return fn; },
		Fragment: Symbol("Fragment")
	};
}

const react = installHooks();
const jsxRuntime = {
	jsx: (type, props, key) => ({ type, props: props ?? {}, key }),
	jsxs: (type, props, key) => ({ type, props: props ?? {}, key }),
	Fragment: react.Fragment
};

const code = readFileSync(path.resolve("lib/client.js"), "utf8");
const factory = new Function("window", "document", "require", code);
factory(globalThis.window, globalThis.document, (specifier) => {
	if (specifier === "react") return react;
	if (specifier === "react/jsx-runtime") return jsxRuntime;
	throw new Error(`unexpected require in client bundle: ${specifier}`);
});

function loadExports() {
	return captured.factory((specifier) => {
		if (specifier === "react") return react;
		if (specifier === "react/jsx-runtime") return jsxRuntime;
		throw new Error(specifier);
	});
}

/** Collect every element of one component type in a rendered element tree. */
function findType(node, type, found = []) {
	if (!node || typeof node !== "object") return found;
	if (Array.isArray(node)) {
		for (const child of node) findType(child, type, found);
		return found;
	}
	if (node.type === type) found.push(node);
	if (node.props && node.props.children !== undefined) findType(node.props.children, type, found);
	return found;
}

/** First element carrying this exact className in a rendered tree, or null. */
function findClassName(node, className) {
	if (!node || typeof node !== "object") return null;
	if (Array.isArray(node)) {
		for (const child of node) {
			const hit = findClassName(child, className);
			if (hit !== null) return hit;
		}
		return null;
	}
	if (node.props && node.props.className !== undefined) {
		if (node.props.className === className || node.props.className.split(" ").includes(className)) return node;
	}
	return findClassName(node.props && node.props.children, className);
}

// ── effectful runtime for the load/poll state machine ─────────────────────
// The plain stub above builds elements but never runs effects, which is all
// the render assertions need. The widget's error recovery, the settings page's
// stale follow-up and the hidden-tab poll chain only exist inside effects, so
// those tests mount the real component on a tiny hook engine with controllable
// fetch and timers.

/** Render one component to completion on a shared hook engine. */
function createHookEngine() {
	const slots = [];
	let cursor = 0;
	let dirty = false;
	/** Let every pending promise (fetch, json, state updates) land. */
	const settle = async (rounds = 12) => {
		for (let i = 0; i < rounds; i++) await new Promise((resolve) => setImmediate(resolve));
	};
	const commit = () => {
		for (const slot of slots) {
			if (slot.kind !== "effect" || !slot.pending) continue;
			slot.pending = false;
			slot.ran = true;
			if (typeof slot.cleanup === "function") slot.cleanup();
			const cleanup = slot.fn();
			slot.cleanup = typeof cleanup === "function" ? cleanup : null;
		}
	};
	const depsEqual = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length
		&& a.every((value, index) => Object.is(value, b[index]));
	const engine = {
		Fragment: Symbol("Fragment"),
		/** Latest rendered element tree (kept across external state changes). */
		tree: null,
		component: null,
		props: null,
		peek(index) { return slots[index]?.value; },
		useState(initial) {
			const index = cursor++;
			if (!slots[index]) slots[index] = { kind: "state", value: typeof initial === "function" ? initial() : initial };
			const slot = slots[index];
			return [slot.value, (next) => {
				const value = typeof next === "function" ? next(slot.value) : next;
				if (!Object.is(value, slot.value)) {
					slot.value = value;
					dirty = true;
				}
			}];
		},
		useRef(initial) {
			const index = cursor++;
			if (!slots[index]) slots[index] = { kind: "ref", value: { current: initial } };
			return slots[index].value;
		},
		useEffect(fn, deps) {
			const index = cursor++;
			if (!slots[index]) slots[index] = { kind: "effect", ran: false };
			const slot = slots[index];
			const same = slot.ran && depsEqual(deps, slot.deps);
			slot.fn = fn;
			slot.deps = deps;
			if (!same) slot.pending = true;
		},
		useCallback(fn, deps) {
			const index = cursor++;
			if (!slots[index]) slots[index] = { kind: "callback" };
			const slot = slots[index];
			if (!depsEqual(deps, slot.deps)) {
				slot.fn = fn;
				slot.deps = deps;
			}
			return slot.fn;
		},
		/** Re-render until no effect/state change is left. */
		async paint() {
			for (let pass = 0; pass < 25; pass++) {
				dirty = false;
				cursor = 0;
				engine.tree = engine.component(engine.props);
				commit();
				await settle();
				if (!dirty) return engine.tree;
			}
			throw new Error("component did not settle");
		},
		async mount(component, props) {
			engine.component = component;
			engine.props = props;
			return engine.paint();
		},
		unmount() {
			for (const slot of slots) {
				if (slot.kind === "effect" && typeof slot.cleanup === "function") slot.cleanup();
				slot.cleanup = null;
			}
		}
	};
	return engine;
}

/** Load the bundle with a custom react implementation (fresh module instance). */
function loadExportsWith(reactImpl) {
	return captured.factory((specifier) => {
		if (specifier === "react") return reactImpl;
		if (specifier === "react/jsx-runtime") return jsxRuntime;
		throw new Error(specifier);
	});
}

/** Drop every scheduled fake timer and recorded document listener. */
function resetTimers() {
	fakeTimers.clear();
	documentListeners.clear();
}
function timersWithDelay(ms) {
	return [...fakeTimers.values()].filter((timer) => timer.ms === ms);
}
/** Run one fake timer, then let the component settle. */
async function fireTimer(engine, timer) {
	assert.ok(timer !== undefined, "the expected timer is scheduled");
	fakeTimers.delete(timer.id);
	await timer.fn();
	await engine.paint();
}

/** Install a scripted fetch; returns the request log and a restore function. */
function installFetch(steps) {
	const original = globalThis.fetch;
	const requests = [];
	globalThis.fetch = async (url, init) => {
		const step = steps.shift();
		requests.push({ url: String(url), init: init ?? {} });
		if (!step) throw new Error(`unexpected fetch #${requests.length} ${url}`);
		if (step.throw) throw new Error(step.throw);
		return {
			status: step.status,
			headers: { get: (name) => (String(name).toLowerCase() === "etag" ? (step.etag ?? null) : null) },
			json: async () => JSON.parse(JSON.stringify(step.body ?? {}))
		};
	};
	return { requests, restore: () => { globalThis.fetch = original; } };
}

/** One canonical usage document; `percent` keeps the body bytes distinct. */
function usageBody(percent = 42) {
	return {
		ok: true,
		enabled: ["command-code"],
		providerOrder: ["command-code"],
		providers: [{
			id: "command-code",
			name: "Command Code",
			short: "CC",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", hintKey: null, percent, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
		servedStale: false
	};
}

/** Render the expanded widget from a seeded payload (no effects involved). */
function renderWidgetData(data, t) {
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});
	return loadExports().Widget({ wide: true, t });
}

/** The per-window rows of the first provider card. */
function firstProviderRows(tree) {
	const providers = tree.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const body = providers.props.children[0].props.children[1];
	return body.props.children[0].props.children;
}

test("the bundle registers under the package name", () => {
	assert.ok(captured !== null, "window.__ModuleLoader__.load was called");
	assert.equal(captured.id, pkg.name);
	assert.equal(typeof captured.factory, "function");
});

test("apply registers the sidebar widget and the Plugins-panel config page", () => {
	const exports = loadExports();
	const registrations = [];
	const locales = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: (ns, tables) => { locales.push({ ns, tables }); return () => {}; } },
		slots: {
			inject: (_name, callback) => { callback(); },
			register: (options, component) => {
				registrations.push({ options, component });
				return () => {};
			}
		}
	};
	exports.apply(ctx);

	assert.deepEqual(locales.map((entry) => entry.ns), ["dsh-multi-provider-usage"]);
	assert.ok(locales[0].tables.zh["widget.brand"]);
	assert.ok(locales[0].tables.en["widget.brand"]);
	assert.equal(locales[0].tables.zh["window.rolling"], "5 小时窗口");
	assert.equal(locales[0].tables.zh["window.five-hour"], "5 小时窗口");
	assert.equal(locales[0].tables.zh["cfg.invite"], "推广链接");
	assert.equal(locales[0].tables.en["cfg.invite"], "Referral link");
	assert.ok(locales[0].tables.zh["cfg.invite.copy"]);
	assert.ok(locales[0].tables.en["cfg.invite.copy"]);
	assert.ok(locales[0].tables.zh["widget.current"] && locales[0].tables.en["widget.current"], "the current-provider badge is localized");
	assert.ok(locales[0].tables.zh["cfg.failover.currentNow"] && locales[0].tables.en["cfg.failover.currentNow"]);
	assert.ok(locales[0].tables.zh["cfg.failover.chainEmpty"] && locales[0].tables.en["cfg.failover.chainEmpty"], "the empty-chain hint is localized");
	assert.ok(locales[0].tables.zh["cfg.failover.partial"] && locales[0].tables.en["cfg.failover.partial"], "the stale-runtime hint is localized");
	assert.ok(locales[0].tables.zh["cfg.failover.statusUnavailable"] && locales[0].tables.en["cfg.failover.statusUnavailable"], "the status-unavailable hint is localized");

	const widget = registrations.find((entry) => entry.options.name === "sidebar.footer.action");
	assert.ok(widget !== undefined, "sidebar.footer.action registered");
	assert.equal(widget.options.id, pkg.name);

	const config = registrations.find((entry) => entry.options.name === "plugins.bundle.config");
	assert.ok(config !== undefined, "plugins.bundle.config registered");
	assert.equal(config.options.key, pkg.name, "the config cell is keyed by the package name");
	assert.equal(config.options.locale, "dsh-multi-provider-usage");
});

test("summary view is a plain string; page view mounts the settings page", () => {
	const exports = loadExports();
	const summary = exports.BundleConfig({ view: "summary" });
	assert.equal(typeof summary, "string");
	assert.ok(summary.length > 0);

	const page = exports.BundleConfig({ view: "page" });
	assert.ok(page !== null && typeof page === "object", "page view returns an element");
	assert.equal(page.type, exports.SettingsPage);

	react.reset();
	const loading = exports.SettingsPage({});
	assert.ok(loading !== null && typeof loading === "object");
	assert.equal(loading.props.style.display, "flex");
});

test("the widget renders a collapsed rail and an expanded panel", () => {
	const exports = loadExports();
	react.reset();
	const rail = exports.Widget({ wide: false, t: (key) => key });
	assert.equal(rail.type, "div");
	assert.equal(rail.props.className, "dpu-rail");
	assert.ok(typeof rail.props.title === "string");

	react.reset();
	const panel = exports.Widget({ wide: true, t: (key) => key });
	assert.equal(panel.type, "div");
	assert.equal(panel.props.className, "dpu-widget");
});

test("all providers render in one column and each header collapses independently", () => {
	const exports = loadExports();
	const provider = (id, name, percent, amount) => ({
		id,
		name,
		short: id,
		status: "ok",
		account: { name: "", ref: "REF", id: null },
		plan: null,
		fallback: null,
		balance: { amount, currency: "USD", labelKey: "balance.extra", source: "test" },
		windows: [{ key: "monthly", labelKey: "window.monthly", percent, status: "ok", resetsAt: null, windowMs: null }],
		meta: {}
	});
	const data = {
		providers: [
			provider("opencode-go", "OpenCode GO", 56, 4.88),
			provider("command-code", "Command Code", 51.9, 7.44),
			provider("glm", "GLM Code Plan", 12.3, 0)
		],
		defaultProvider: "auto",
		autoUpdate: { status: "updated", restartRequired: true, version: "0.3.1" },
		failover: {
			enabled: true,
			current: { provider: "command-code", model: "deepseek/deepseek-v4.1-flash", usage: "command-code", at: "2026-12-03T14:00:00.000Z" }
		}
	};
	data.providers[0].fallback = { from: "opencode-go", reason: "not-installed", message: "fixture" };
	data.providers[1].account = { name: "Evan", ref: "REF", id: null };
	data.providers[1].plan = { id: "individual-goat", name: "GOAT", status: "active" };
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, { "opencode-go": { amount: -0.26, currency: "USD", from: 5.14, to: 4.88 } });

	const first = exports.Widget({ wide: true, t: (key) => key });
	const providers = first.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	assert.equal(providers.props.children.length, 3);
	const names = providers.props.children.map((section) => findClassName(section.props.children[0], "dpu-provider-name").props.children);
	assert.deepEqual(names, ["OpenCode GO", "Command Code", "GLM Code Plan"]);
	const logos = providers.props.children.map((section) => findClassName(section.props.children[0], "dpu-provider-logo"));
	assert.deepEqual(logos.map((logo) => logo.props.children), ["GO", "CC", "GLM"]);
	assert.match(logos[1].props.className, /dpu-logo-command-code/);
	assert.match(JSON.stringify(first), /autoUpdate\.updated/);
	const firstSection = providers.props.children[0];
	// The header is a row: the collapse button plus a side slot for the balance
	// controls, so no interactive content ever sits inside a <button>.
	const row = firstSection.props.children[0];
	assert.equal(row.props.className, "dpu-provider-row");
	const head = row.props.children[0];
	const side = row.props.children[1];
	assert.equal(side.props.className, "dpu-provider-side");
	assert.equal(head.props.className, "dpu-provider-head");
	assert.equal(head.props["aria-expanded"], true);
	assert.match(JSON.stringify(head), /dpu-badge/, "the fallback badge belongs in the header");
	assert.equal(findClassName(head, "dpu-current"), null, "only the provider actually in use is marked");
	const currentHead = providers.props.children[1].props.children[0];
	assert.match(JSON.stringify(currentHead), /dpu-current/, "the current provider carries a badge");
	assert.match(JSON.stringify(currentHead), /widget\.current/, "the badge is localized");
	assert.match(providers.props.children[1].props.className, /dpu-current-provider/);
	assert.match(JSON.stringify(side), /dpu-provider-balance dpu-hit/, "the balance value pulses");
	assert.doesNotMatch(JSON.stringify(head), /dpu-provider-balance|dpu-balance-float/, "the balance controls live beside the collapse button");
	assert.match(JSON.stringify(side), /dpu-balance-float dpu-down-text/, "the delta flies away in red");
	assert.match(JSON.stringify(side), /-0\.26/, "the flying delta is compact");
	assert.doesNotMatch(JSON.stringify(firstSection.props.children[1]), /dpu-sub/, "metadata must not wrap to a second line");
	assert.ok(firstSection.props.children[1] !== null, "expanded by default");

	head.props.onClick();
	react.rewind();
	const second = exports.Widget({ wide: true, t: (key) => key });
	const secondProviders = second.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	assert.equal(secondProviders.props.children[0].props.children[1], null, "clicked header collapsed only its body");
	assert.ok(secondProviders.props.children[1].props.children[1] !== null, "sibling stays expanded");
	const ccHead = secondProviders.props.children[1].props.children[0];
	assert.match(JSON.stringify(ccHead), /dpu-account/);
	assert.match(JSON.stringify(ccHead), /dpu-plan/);
	assert.match(JSON.stringify(ccHead), /GOAT/);
});

test("an unavailable provider greys out its logo while usable providers keep their brand mark", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	const provider = (id, name, status, errors = []) => ({
		id,
		name,
		short: id,
		status,
		account: { name: "", ref: "REF", id: null },
		plan: null,
		fallback: null,
		balance: null,
		windows: [{ key: "monthly", labelKey: "window.monthly", percent: 40, status: "ok", resetsAt: null, windowMs: null }],
		meta: { errors }
	});
	const data = {
		providers: [
			provider("opencode-go", "OpenCode GO", "ok"),
			provider("command-code", "Command Code", "ok", ["Command Code /alpha/whoami 500: boom"]),
			provider("glm", "GLM Code Plan", "error"),
			provider("glm-lite", "GLM Lite", "disabled")
		],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());

	const widget = exports.Widget({ wide: true, t: tt });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const logos = providers.props.children.map((section) => findClassName(section.props.children[0], "dpu-provider-logo"));
	assert.equal(logos.length, 4);
	assert.match(logos[0].props.className, /dpu-logo-opencode-go/, "the healthy provider keeps its brand class");
	assert.doesNotMatch(logos[0].props.className, /dpu-logo-muted/);
	assert.doesNotMatch(logos[1].props.className, /dpu-logo-muted/, "partial endpoint failures are not an outage");
	assert.match(logos[1].props.className, /dpu-logo-command-code/);
	assert.match(logos[2].props.className, /dpu-logo-muted/, "an errored provider is greyed out");
	assert.match(logos[3].props.className, /dpu-logo-muted/, "a disabled provider is greyed out");
});

test("the widget header line reports blocked, active and recovered failover states", () => {
	const exports = loadExports();
	const health = [{ provider: "glm", code: "QUOTA", blocked: true, blockedUntil: "2026-12-04T00:00:00.000Z", strikes: 1, message: "quota" }];
	const render = (failover) => {
		react.reset();
		react.seed(0, { providers: [], defaultProvider: "auto", failover });
		react.seed(1, null);
		react.seed(2, 0);
		react.seed(3, new Set());
		const tt = (key, params) => params ? key + JSON.stringify(params) : key;
		const tree = exports.Widget({ wide: true, t: tt });
		const footer = findClassName(tree, "dpu-failover");
		assert.ok(footer !== null, "a header line is rendered when failover is enabled");
		// The status shares the title row: title first, status right after it,
		// and the refresh/settings controls stay on the right.
		const head = findClassName(tree, "dpu-head");
		const left = findClassName(tree, "dpu-headleft");
		assert.equal(head.props.children[0], left, "the title and status share the header row");
		assert.equal(left.props.children[0].props.className, "dpu-brand", "the title comes first");
		assert.equal(left.props.children[1], footer, "the status follows the title on the same line");
		return footer;
	};

	const chain = [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }];
	const blocked = render({ enabled: true, chain, health, active: [], lastDecision: null });
	assert.match(JSON.stringify(blocked), /widget\.failover\.blocked/);
	assert.match(blocked.props.text, /widget\.failover\.blocked/, "the one-line status stays on the header");
	assert.match(blocked.props.detail, /glm · QUOTA/, "the popover explains the blocked candidate");
	assert.match(blocked.props.detail, /widget\.failover\.detail\.chain\{"n":2\}/, "every candidate is listed");

	// A live fallback wins over the block count: this session is already on it.
	const active = render({
		enabled: true,
		chain,
		health,
		active: [{ sessionId: "s1", primary: chain[0], active: chain[1], reason: "quota", attempts: 1 }],
		lastDecision: { from: chain[0], to: chain[1], reason: "quota" }
	});
	assert.match(JSON.stringify(active), /widget\.failover\.active/);
	assert.match(JSON.stringify(active), /p3\/m3/);

	// Recovery clears the live fallback; the header must not keep saying "switched".
	const recovered = render({
		enabled: true,
		chain,
		health: [],
		active: [],
		lastDecision: { from: chain[1], to: chain[0], reason: "recovered" }
	});
	assert.match(JSON.stringify(recovered), /widget\.failover\.recovered/);
	assert.match(JSON.stringify(recovered), /p2\/m2/);
});

test("the failover detail lists the chain, health, current route and last decision", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	const chain = [
		{ provider: "p1", model: "m1", usage: "opus" },
		{ provider: "p2", model: "m2" },
		{ provider: "p3", model: "m3" },
		{ provider: "p4", model: "m4" }
	];
	const failover = {
		enabled: true,
		chain,
		health: [
			{ provider: "p2", code: "QUOTA", blocked: true, blockedUntil: "2026-12-05T00:00:00.000Z", strikes: 2 },
			{ provider: "p3", code: "AUTH", halfOpen: true, strikes: 1 }
		],
		current: { provider: "p1", model: "m1", usage: "opus" },
		active: [{ sessionId: "s1", primary: chain[1], active: chain[2], reason: "quota", attempts: 1 }],
		lastDecision: { from: chain[1], to: chain[2], reason: "quota", at: "2026-12-04T00:00:00.000Z" },
		lastError: { provider: "p2", code: "QUOTA", message: "boom" }
	};
	const detail = exports.failoverDetail(tt, failover);
	const lines = detail.split("\n");
	assert.equal(lines.length, 12, "chain, health, current, active, decision and error lines");
	assert.equal(lines[0], "widget.failover.detail.chain{\"n\":4}");
	assert.equal(lines[1], "1. p1/m1widget.failover.detail.usage{\"usage\":\"opus\"}");
	assert.equal(lines[2], "2. p2/m2");
	assert.equal(lines[4], "4. p4/m4");
	assert.equal(lines[5], "widget.failover.detail.health");
	assert.match(lines[6], /^  p2 · QUOTA · cfg\.failover\.blockedUntil\{/);
	assert.match(lines[6], /cfg\.failover\.strikes\{"n":2\}$/);
	assert.match(lines[7], /^  p3 · AUTH · cfg\.failover\.halfOpen/);
	assert.equal(lines[8], "cfg.failover.currentNow{\"to\":\"p1/m1\"}");
	assert.equal(lines[9], "cfg.failover.activeNow{\"to\":\"p3/m3\"}");
	assert.equal(lines[10], "cfg.failover.lastDecision{\"from\":\"p2/m2\",\"to\":\"p3/m3\",\"reason\":\"quota\"}", "an untranslated reason falls back to the machine value");
	assert.equal(lines[11], "cfg.failover.lastError{\"error\":\"boom\"}");
	// Ready states still explain themselves, and disabled/reduced snapshots stay quiet.
	assert.match(exports.failoverDetail(tt, { enabled: true, chain, health: [] }), /widget\.failover\.detail\.healthy/);
	assert.equal(exports.failoverDetail(tt, { enabled: false, chain }), "");
	assert.equal(exports.failoverDetail(tt, { enabled: true }), "widget.failover.detail.unavailable");
	assert.equal(exports.failoverReasonLabel(tt, "weird"), "weird", "unknown reasons stay readable");
});

test("the failover badge opens its detail on hover and pins on click", () => {
	const exports = loadExports();
	react.reset();
	const props = { className: "dpu-failover", text: "widget.failover.ready{\"n\":4}", detail: "Candidates (4)\n· p1/m1" };

	let node = exports.FailoverBadge(props);
	assert.equal(node.props.role, "button", "the badge is keyboard reachable");
	assert.equal(node.props.tabIndex, 0);
	assert.equal(node.props["aria-expanded"], false);
	assert.equal(node.props.children[0].props.className, "dpu-failover-text");
	assert.equal(node.props.children[0].props.children, props.text, "the one-line notice stays visible");
	assert.equal(node.props.children[1], null, "closed until hover or focus");

	// Hover opens the detail immediately (no native-title delay).
	node.props.onMouseEnter();
	react.rewind();
	node = exports.FailoverBadge(props);
	assert.equal(node.props["aria-expanded"], true);
	const tip = node.props.children[1];
	assert.equal(tip.props.className, "dpu-tip");
	assert.equal(tip.props.role, "tooltip");
	assert.equal(tip.props.children, props.detail);
	assert.equal(tip.props.style.visibility, "hidden", "the first frame measures before it shows");

	// Clicking pins it: leaving the badge keeps the detail visible.
	node.props.onClick();
	node.props.onMouseLeave();
	react.rewind();
	node = exports.FailoverBadge(props);
	assert.equal(node.props["aria-expanded"], true, "a pinned detail survives mouse-out");
	assert.equal(node.props.children[1].props.className, "dpu-tip");
});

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

		await fireTimer(engine, timersWithDelay(5_000)[0]);
		assert.equal(engine.peek(0).failover.current.model, "model-two", "the next status read follows an automatic switch");
		assert.match(JSON.stringify(engine.tree), /model-two/);
	} finally {
		net.restore();
		resetTimers();
	}
});

test("a tiny non-zero window renders a sliver and a <0.1% label", () => {
	const exports = loadExports();
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			short: "CC",
			status: "ok",
			account: { name: "Evan", ref: "REF", id: null },
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "five-hour", labelKey: "window.five-hour", hintKey: "window.five-hour.hint", percent: 0.03, status: "ok", resetsAt: "2026-11-07T21:51:48.314Z", windowMs: 18000000 },
				{ key: "weekly", labelKey: "window.weekly", percent: 0, status: "ok", resetsAt: "2026-11-14T16:51:48.314Z", windowMs: 604800000 },
				{ key: "monthly", labelKey: "window.monthly", percent: 52.8, status: "ok", resetsAt: null, windowMs: null }
			],
			meta: {}
		}],
		defaultProvider: "auto",
		providerOrder: ["command-code"]
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});
	const tree = exports.Widget({ wide: true, t: (key) => key });
	const json = JSON.stringify(tree);

	// 0.03% used to render as "0%", which reads as "nothing consumed".
	assert.equal((json.match(/<0\.1%/g) ?? []).length, 1, "a sub-0.05% window renders <0.1%, not 0%");
	assert.match(json, /52\.8%/, "ordinary percentages keep one decimal");
	assert.equal((json.match(/"minWidth":"2px"/g) ?? []).length, 2, "each non-zero fill keeps a visible sliver");
	assert.match(json, /"width":"0%"/, "a 0% window still gets an empty track");
});

test("a missing console credential renders a clickable balance setup chip", () => {
	const exports = loadExports();
	const opened = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: {
			inject: (_name, callback) => { callback(); },
			register: () => () => {}
		},
		get: (name) => name === "pluginNavigation"
			? { openBundle: (packageName) => opened.push(packageName) }
			: undefined
	};
	exports.apply(ctx);

	const provider = (id, meta) => ({
		id,
		name: id,
		short: id,
		status: "ok",
		account: { name: "", ref: "REF", id: null },
		plan: null,
		fallback: null,
		balance: null,
		windows: [{ key: "rolling", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
		meta
	});
	const data = {
		providers: [
			provider("opencode-go", {
				balanceError: "OpenCode balance: no console credential (set OPENCODE_CONSOLE_TOKEN, or sign in with OpenCode)"
			}),
			provider("command-code", { balanceError: "Command Code 403: forbidden" })
		],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());

	const widget = exports.Widget({ wide: true, t: (key) => key });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const goRow = providers.props.children[0].props.children[0];
	const chip = goRow.props.children[1].props.children.find((child) => child && child.props && child.props.className === "dpu-balance-setup");
	assert.equal(goRow.props.children[0].type, "button", "the collapse control is a plain button");
	assert.ok(chip !== undefined, "the missing credential is visible as an action, not hidden");
	assert.equal(chip.props.role, "button", "the chip is exposed as a button");
	assert.equal(chip.props.tabIndex, 0, "the chip is keyboard reachable");
	assert.equal(chip.props.children, "balance.setup");
	assert.match(chip.props.title, /^balance\.setup\.title/, "the tooltip explains the fix");

	// The click must not bubble into the header's collapse toggle.
	let stopped = 0;
	chip.props.onClick({ preventDefault: () => {}, stopPropagation: () => { stopped += 1; } });
	assert.equal(stopped, 1, "the balance click does not toggle the provider card");
	assert.deepEqual(opened, [pkg.name], "clicking the chip opens this bundle in the Plugins panel");

	chip.props.onKeyDown({ key: "Enter", preventDefault: () => {}, stopPropagation: () => { stopped += 1; } });
	assert.deepEqual(opened, [pkg.name, pkg.name], "Enter activates the chip as well");
	chip.props.onKeyDown({ key: "Tab", preventDefault: () => {}, stopPropagation: () => { stopped += 1; } });
	assert.equal(stopped, 2, "other keys do not activate the chip");

	// A real balance failure still renders the muted badge and never the chip.
	const ccHead = providers.props.children[1].props.children[0];
	const ccTree = JSON.stringify(ccHead);
	assert.match(ccTree, /dpu-provider-balance dpu-muted/);
	assert.match(ccTree, /balance\.none\.title/);
	assert.doesNotMatch(ccTree, /dpu-balance-setup/);
});

test("the host balanceSetup marker renders the setup chip for an API-key login", () => {
	const exports = loadExports();
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: {
			inject: (_name, callback) => { callback(); },
			register: () => () => {}
		},
		get: () => undefined
	};
	exports.apply(ctx);

	const data = {
		providers: [{
			id: "opencode-go",
			name: "OpenCode GO",
			status: "ok",
			account: { name: "", ref: "REF", id: null },
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "rolling", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
			meta: {
				balanceSetup: "api-key",
				balanceError: "OpenCode balance: the local OpenCode login is an API key, not an OpenCode Console session"
			}
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());

	const widget = exports.Widget({ wide: true, t: (key) => key });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const head = providers.props.children[0].props.children[0];
	const chip = head.props.children[1].props.children.find((child) => child && child.props && child.props.className === "dpu-balance-setup");
	assert.ok(chip !== undefined, "an API-key-only login is actionable, not a mute dash");
	assert.equal(chip.props.children, "balance.setup");
	assert.match(chip.props.title, /API key/, "the tooltip carries the host explanation");
	assert.doesNotMatch(JSON.stringify(head), /dpu-provider-balance dpu-muted/, "it is not rendered as a balance error");
});

test("a credits response without top-up pools renders a no-top-up badge", () => {
	const exports = loadExports();
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: { name: "", ref: "REF", id: null },
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 51.9, status: "ok", resetsAt: null, windowMs: null }],
			meta: { balanceMissing: true }
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());

	const widget = exports.Widget({ wide: true, t: (key) => key });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const head = providers.props.children[0].props.children[0];
	const badge = head.props.children[1].props.children.find((child) => child && child.props && child.props.className === "dpu-provider-balance dpu-muted");
	assert.ok(badge !== undefined, "the missing pools are visible instead of blank");
	assert.equal(badge.props.children, "balance.missing");
	assert.equal(badge.props.title, "balance.missing.title");
	assert.doesNotMatch(JSON.stringify(head), /dpu-balance-setup/, "this is not a credential problem");
});

test("partial endpoint failures are named in the tooltip and the balance breakdown", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: { name: "", ref: "REF", id: null },
			plan: null,
			fallback: null,
			balance: {
				amount: 7.44,
				currency: "USD",
				labelKey: "balance.extra",
				source: "command-code-credits",
				details: { purchased: 7.44, free: 0 }
			},
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 51.9, status: "ok", resetsAt: null, windowMs: null }],
			meta: { errors: ["Command Code /alpha/whoami 500: boom"] }
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());

	const widget = exports.Widget({ wide: true, t: tt });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const head = providers.props.children[0].props.children[0];
	const headButton = head.props.children[0];
	assert.doesNotMatch(JSON.stringify(head), /dpu-dot|dpu-usage/, "the header carries no separate status icon");
	assert.match(headButton.props.title, /widget\.partial\.title/, "the tooltip names the failed endpoints");
	assert.match(headButton.props.title, /whoami 500/);

	const badge = head.props.children[1].props.children.find((child) => child && child.props && child.props.className === "dpu-provider-balance");
	assert.ok(badge !== undefined);
	assert.match(badge.props.title, /balance\.details\.extra/, "the tooltip explains purchased + free");
	assert.match(badge.props.title, /\$7\.44/, "purchased credits are named");
	assert.match(badge.props.title, /\$0\.00/, "free credits are named even when zero");
});

test("balance deltas compare only providers with a changed balance", () => {
	const exports = loadExports();
	const previous = { "opencode-go": { amount: 5.14, currency: "USD" } };
	const current = [{ id: "opencode-go", balance: { amount: 4.88, currency: "USD" } }];
	const change = exports.balanceDeltasBetween(previous, current)["opencode-go"];
	assert.deepEqual(change, { amount: -0.26, currency: "USD", from: 5.14, to: 4.88 });
	assert.equal(exports.formatSignedMoney(change), "-$0.26");
	assert.equal(exports.formatSignedMoney({ amount: 1.5, currency: "USD" }), "+$1.50");
	assert.equal(exports.formatSignedMoney({ amount: 0, currency: "USD" }), "$0.00");
	assert.equal(exports.formatDeltaShort({ amount: -0.1, currency: "USD" }), "-0.1");
	assert.equal(exports.formatDeltaShort({ amount: -0.26, currency: "USD" }), "-0.26");
	assert.equal(exports.formatDeltaShort({ amount: 1.5, currency: "USD" }), "+1.5");
	assert.deepEqual(exports.balanceDeltasBetween(null, current), {});
	assert.deepEqual(exports.balanceDeltasBetween(previous, [{ id: "glm", status: "error" }]), {});
});

test("the GLM card on the settings page carries the referral link", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	// SettingsPage hooks: state, form, busy, message, draggingId, usage, then refs.
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value: value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /https:\/\/zcode\.z\.ai\/invite\/SMBZKGEF/, "the invitation URL is rendered in the GLM card");
	assert.match(tree, /dpu-provider-logo/, "provider cards carry the colored mark");
	assert.match(tree, /"children":"GLM"/, "the GLM mark uses the short label");
	assert.match(tree, /"key":"invite"/, "the GLM card gets the invite row");
});

test("the settings page renders failover status with its master switch", () => {
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const status = {
		enabled: true,
		auto: true,
		chain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3", usage: "glm" }],
		balancePolicy: "never",
		current: { provider: "p3", model: "m3", usage: "glm", at: "2026-12-03T10:00:00.000Z" },
		health: [{ provider: "glm", code: "QUOTA", source: "error", strikes: 1, blocked: true, halfOpen: false, blockedUntil: "2026-12-04T00:00:00.000Z", probeUntil: null, lastFailureAt: "2026-12-03T10:00:00.000Z", message: "quota" }],
		active: [],
		lastDecision: null,
		lastError: null
	};
	// Slots: state, form, busy, message, draggingId, usage, failover.
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });
	react.seed(6, { phase: "ready", data: status, error: null, at: Date.now() });

	const tree = JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	assert.match(tree, /cfg\.failover\.title/);
	assert.match(tree, /cfg\.failover\.autoBadge/);
	assert.match(tree, /cfg\.failover\.turnOff/, "the switch can turn failover off");
	assert.doesNotMatch(tree, /cfg\.failover\.runtimeOff/, "an enabled switch does not claim the runtime is missing");
	assert.match(tree, /cfg\.failover\.chain/);
	assert.match(tree, /1\. p2\/m2/, "automatic candidates are listed as text");
	assert.match(tree, /2\. p3\/m3/);
	assert.match(tree, /cfg\.failover\.currentNow/, "the provider currently in use is shown");
	assert.match(tree, /p3\/m3/, "the current route names the provider and model");
	assert.doesNotMatch(tree, /"value":"p2"/, "the chain is not an editable input");
	assert.match(tree, /QUOTA/, "live health is shown next to the chain");
	assert.match(tree, /cfg\.failover\.reset/, "the health reset control is available");

	// Turning the switch off persists in the descriptor value and renders the
	// off badge plus the explanation, not the misleading "runtime missing" line.
	react.reset();
	react.seed(0, { phase: "ready", revision: 4, value: { ...value, failoverEnabled: false }, detection: null, error: null });
	react.seed(1, { ...value, failoverEnabled: false });
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });
	react.seed(6, { phase: "ready", data: { ...status, enabled: false, current: null }, error: null, at: Date.now() });
	const offTree = JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	assert.match(offTree, /cfg\.failover\.offBadge/, "the card shows the off state");
	assert.match(offTree, /cfg\.failover\.turnOn/, "the switch can turn failover back on");
	assert.match(offTree, /cfg\.failover\.disabledHint/, "the off state explains that requests stay put");
	assert.doesNotMatch(offTree, /cfg\.failover\.runtimeOff/, "a user-off state is not reported as a missing runtime");
});

test("the settings page degrades gracefully when the host status route fails", () => {
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const render = (fallback) => {
		react.reset();
		react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
		react.seed(1, value);
		react.seed(2, { save: false, reload: false, failover: false });
		react.seed(3, null);
		react.seed(4, null);
		react.seed(5, {
			phase: "ready",
			data: { providers: [], enabled: [], providerOrder: [], failover: fallback },
			error: null
		});
		react.seed(6, { phase: "error", data: null, error: "cannot get property \"llm\" without inject", at: null });
		return JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	};

	// A new client talking to an older host half only receives the reduced
	// usage snapshot. It must not surface the raw internal error, and it must
	// not pretend the candidate chain is empty.
	const staleTree = render({ enabled: false });
	assert.match(staleTree, /cfg\.failover\.partial/, "a reduced snapshot asks for a restart");
	assert.match(staleTree, /cfg\.failover\.turnOff/, "the master switch remains usable");
	assert.doesNotMatch(staleTree, /cfg\.failover\.runtimeOff/, "a reduced snapshot is not misreported as off");
	assert.doesNotMatch(staleTree, /cfg\.failover\.statusUnavailable/, "the fallback answers without the unavailable notice");
	assert.doesNotMatch(staleTree, /cannot get property/, "no internal error text leaks into the UI");
	assert.doesNotMatch(staleTree, /cfg\.failover\.chain/, "an incomplete snapshot does not render a misleading empty chain");
	assert.doesNotMatch(staleTree, /cfg\.failover\.health/, "an incomplete snapshot does not render empty health");

	const partialTree = render({ enabled: true });
	assert.match(partialTree, /cfg\.failover\.partial/, "an incomplete but enabled snapshot asks for a restart");
	assert.doesNotMatch(partialTree, /cfg\.failover\.runtimeOff/, "an enabled snapshot is not reported as off");
	assert.doesNotMatch(partialTree, /cfg\.failover\.statusUnavailable/, "the fallback answers without the unavailable notice");
	assert.doesNotMatch(partialTree, /cfg\.failover\.chain/, "the chain stays hidden until the full snapshot arrives");

	// With no fallback either, the card still must not echo the host's internal
	// inject error anywhere in the rendered tree.
	const downTree = render(null);
	assert.match(downTree, /cfg\.failover\.statusUnavailable/, "a total status failure shows the generic retry hint");
	assert.doesNotMatch(downTree, /cannot get property/, "the internal error is never used as visible copy");
	assert.doesNotMatch(downTree, /cfg\.failover\.partial/, "a missing fallback is not described as a partial snapshot");
});

test("the settings page toggles failover through the settings patch", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		commandCodeEnabled: true,
		glmEnabled: true,
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const status = (enabled) => ({
		enabled,
		auto: true,
		chain: [],
		health: [],
		active: [],
		lastDecision: null,
		lastError: null
	});
	const net = installFetch([
		{ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision: 3, value, detection: null } },
		{ status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } },
		{ status: 200, body: { ok: true, available: true, status: status(true) } },
		{ status: 200, body: { ok: true, revision: 4 } },
		{ status: 200, body: { ok: true, available: true, status: status(false) } }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: (key) => key });
		const toggle = findType(engine.tree, "button")
			.find((button) => button.props.children === "cfg.failover.turnOff");
		assert.ok(toggle, "the enabled card offers a switch to turn failover off");

		await toggle.props.onClick();
		await engine.paint();

		assert.equal(net.requests.length, 5, "the toggle writes settings and re-reads failover status");
		assert.equal(net.requests[3].url, "/provider-usage/settings");
		assert.equal(net.requests[3].init.method, "POST");
		const body = JSON.parse(net.requests[3].init.body);
		assert.deepEqual(body.patch, { failoverEnabled: false }, "only the master switch is written");
		assert.equal(body.expectedRevision, 3, "the current settings revision is sent");
		assert.equal(engine.peek(0).value.failoverEnabled, false, "the descriptor value follows the write");
		assert.equal(engine.peek(0).revision, 4, "the returned revision replaces the stale one");
		assert.equal(engine.peek(6).data.enabled, false, "the card re-reads the host status");
		const tree = JSON.stringify(engine.tree);
		assert.match(tree, /cfg\.failover\.turnOn/, "the switch now offers to turn failover back on");
		assert.match(tree, /cfg\.failover\.offBadge/, "the badge shows the off state");
		assert.match(tree, /cfg\.failover\.disabledDone/, "the save confirmation is shown");
	} finally {
		net.restore();
		resetTimers();
		engine.unmount();
	}
});

test("the settings page explains how to enable the balance when it is missing", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const render = (consoleInfo) => {
		react.reset();
		react.seed(0, {
			phase: "ready",
			revision: 3,
			value: value,
			detection: { providers: { "opencode-go": { console: consoleInfo } } },
			error: null
		});
		react.seed(1, value);
		react.seed(2, { save: false, reload: false });
		react.seed(3, null);
		react.seed(4, null);
		return exports.SettingsPage({ t: (key) => key });
	};
	const guide = (consoleInfo) => findType(render(consoleInfo), exports.ConsoleGuide);
	// An unconfigured or fixable balance mounts the step-by-step guide.
	assert.equal(guide({ configured: false, source: null }).length, 1, "an unconfigured balance mounts the guide");
	assert.equal(guide({ configured: true, source: "opencode-db" }).length, 0, "a working balance hides the guide");
	assert.equal(guide({ configured: false, source: null, reason: "api-key" })[0]?.props.reason, "api-key", "an API-key login names the precise fix");
	assert.equal(guide({ configured: true, source: "opencode-db", reason: "expired" })[0]?.props.reason, "expired", "an expired sign-in names the fix");
	// The guide is wired to the page's re-check flow.
	assert.equal(typeof guide({ configured: false, source: null })[0]?.props.onRecheck, "function");
});

test("the console guide carries the state-specific fix and copy actions", () => {
	const exports = loadExports();
	const t = (key) => key;
	const render = (props) => {
		react.reset();
		return JSON.stringify(exports.ConsoleGuide({ t, ...props }));
	};
	const generic = render({ reason: "", onRecheck: async () => {} });
	assert.match(generic, /cfg\.console\.guide\.title/);
	assert.match(generic, /cfg\.console\.hint/, "the generic lead-in for an unconfigured balance");
	assert.match(generic, /opencode auth login/, "the CLI sign-in command is shown");
	assert.match(generic, /cfg\.console\.copy\.command/, "the command has a copy button");
	assert.match(generic, /cfg\.console\.recheck/, "the guide offers re-check");

	// A specific reason replaces the generic hint instead of stacking on it.
	assert.match(render({ reason: "api-key", onRecheck: async () => {} }), /cfg\.console\.apiKey/);
	assert.doesNotMatch(render({ reason: "api-key", onRecheck: async () => {} }), /cfg\.console\.hint/);
	assert.match(render({ reason: "expired", onRecheck: async () => {} }), /cfg\.console\.expired/);
	assert.doesNotMatch(render({ reason: "expired", onRecheck: async () => {} }), /cfg\.console\.hint/);

	// The referral row and the guide share one CopyButton implementation.
	react.reset();
	const inviteRow = exports.InviteLink({ t, url: exports.GLM_INVITE_URL });
	assert.equal(findType(inviteRow, exports.CopyButton).length, 1, "the referral row reuses CopyButton");
	// The new guide copy ships in both locales.
	const locales = [];
	exports.apply({
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: (ns, tables) => { locales.push({ ns, tables }); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	for (const key of ["cfg.console.guide.title", "cfg.console.guide.step1", "cfg.console.guide.step2", "cfg.console.copy.command", "cfg.console.recheck", "cfg.console.rechecking", "cfg.console.copied", "cfg.console.copyFailed"]) {
		assert.ok(locales[0].tables.zh[key], `zh ${key} exists`);
		assert.ok(locales[0].tables.en[key], `en ${key} exists`);
	}
});

test("the referral row links out and offers a copy button", () => {
	const exports = loadExports();
	assert.equal(exports.GLM_INVITE_URL, "https://zcode.z.ai/invite/SMBZKGEF");

	react.reset();
	const row = exports.InviteLink({ t: (key) => key, url: exports.GLM_INVITE_URL });
	const tree = JSON.stringify(row);
	assert.match(tree, /"type":"a"/, "the URL is a real anchor");
	assert.match(tree, /"href":"https:\/\/zcode\.z\.ai\/invite\/SMBZKGEF"/);
	assert.match(tree, /"target":"_blank"/);
	assert.match(tree, /"rel":"noreferrer"/);
	assert.equal(findType(row, exports.CopyButton).length, 1, "a copy button is present");
	assert.doesNotMatch(tree, /方便|积分|首单/, "no marketing copy is rendered");
});

test("the usage section renders quota windows, balance and a failed provider", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const okProvider = {
		id: "command-code",
		name: "Command Code",
		status: "ok",
		balance: { amount: 7.44, currency: "USD", source: "command-code-credits", details: { purchased: 7.44, free: 0 } },
		windows: [
			{ key: "five-hour", labelKey: "window.five-hour", percent: 12.5, status: "ok", resetsAt: null, windowMs: null },
			{ key: "monthly", labelKey: "window.monthly", percent: 56, status: "ok", resetsAt: null, windowMs: null }
		],
		meta: {}
	};

	react.reset();
	const ready = JSON.stringify(exports.UsageSection({ t: tt, enabled: true, provider: okProvider, phase: "ready" }));
	assert.match(ready, /"key":"five-hour"/, "each quota window gets its own row");
	assert.match(ready, /12\.5%/);
	assert.match(ready, /56%/);
	assert.match(ready, /cfg\.usage\.balance/, "the balance row is labeled");
	assert.match(ready, /\$7\.44/, "the balance value is money-formatted");
	assert.match(ready, /balance\.details\.extra/, "the composition is explained");
	assert.match(ready, /\$0\.00/, "a zero free pool is still named");

	react.reset();
	const errored = JSON.stringify(exports.UsageSection({
		t: tt,
		enabled: true,
		provider: { id: "glm", name: "GLM Code Plan", status: "error", error: "GLM 500: boom", windows: [], meta: null },
		phase: "ready"
	}));
	assert.match(errored, /cfg\.usage\.error/, "a failed provider renders the error");
	assert.match(errored, /GLM 500: boom/);

	react.reset();
	const noSub = JSON.stringify(exports.UsageSection({
		t: tt,
		enabled: true,
		provider: { id: "opencode-go", name: "OpenCode GO", status: "error", code: "no-subscription", error: "OpenCode GO: this account has no active OpenCode GO subscription", windows: [], meta: null },
		phase: "ready"
	}));
	assert.match(noSub, /cfg\.usage\.no-subscription/, "a missing subscription is explained, not shown as a read failure");
	assert.doesNotMatch(noSub, /cfg\.usage\.error/);
});

test("the settings live usage mirrors the widget's actual and expected tracks", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const provider = {
		id: "opencode-go",
		name: "OpenCode GO",
		status: "ok",
		balance: null,
		windows: [{
			key: "five-hour",
			labelKey: "window.five-hour",
			percent: 40,
			status: "ok",
			resetsAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
			windowMs: 5 * 60 * 60 * 1000
		}],
		meta: {}
	};

	react.reset();
	const tree = exports.UsageSection({ t: tt, enabled: true, provider: provider, phase: "ready" });
	const bars = findClassName(tree, "dpu-bars");
	assert.ok(bars !== null, "the usage row carries the widget's bar stack");
	const [actual, expected] = bars.props.children;
	assert.equal(actual.props.className, "dpu-track", "the first bar is actual usage");
	assert.equal(actual.props.children.props.className, "dpu-fill");
	assert.equal(actual.props.children.props.style.width, "40%");
	assert.equal(expected.props.className, "dpu-timetrack", "the second bar is the time track");
	assert.match(expected.props.title, /time\.elapsed\.title/, "the time track explains elapsed vs expected");
	const [elapsed, remaining] = expected.props.children;
	const elapsedPct = parseFloat(elapsed.props.style.width);
	const remainingPct = parseFloat(remaining.props.style.width);
	assert.ok(Number.isFinite(elapsedPct) && Number.isFinite(remainingPct));
	assert.ok(Math.abs(elapsedPct + remainingPct - 100) < 0.0001, "the two time segments fill the track");
});

test("the usage section falls back to placeholders, not blanks", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const show = (props) => JSON.stringify(exports.UsageSection({ t: tt, ...props }));

	assert.match(show({ enabled: false, provider: null, phase: "ready" }), /cfg\.usage\.disabled/, "a disabled provider explains itself");
	assert.match(show({ enabled: true, provider: null, phase: "loading" }), /cfg\.usage\.loading/, "loading shows a placeholder");
	assert.match(show({ enabled: true, provider: null, phase: "error", error: "HTTP 502" }), /cfg\.usage\.loadFailed/, "a failed snapshot is named");
	assert.match(show({ enabled: true, provider: null, phase: "error", error: "HTTP 502" }), /HTTP 502/, "the route failure detail is carried");
	assert.match(show({ enabled: true, provider: null, phase: "idle" }), /cfg\.usage\.loading/, "the initial idle phase reads as loading");

	const noBalance = show({
		enabled: true,
		phase: "ready",
		provider: {
			id: "opencode-go",
			name: "OpenCode GO",
			status: "ok",
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
			meta: { balanceSetup: "api-key", balanceError: "the local OpenCode login is an API key" }
		}
	});
	assert.match(noBalance, /cfg\.usage\.noBalance/, "a setup-blocked balance renders muted instead of blank");
	assert.doesNotMatch(noBalance, /the local OpenCode login/, "the console hints above carry the precise fix");
});

test("the settings page renders live usage in every provider card", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const usage = {
		phase: "ready",
		at: 0,
		data: {
			providers: [
				{
					id: "opencode-go",
					name: "OpenCode GO",
					status: "ok",
					balance: { amount: 0.5, currency: "USD", source: "test" },
					windows: [{ key: "monthly", labelKey: "window.monthly", percent: 56, status: "ok", resetsAt: null, windowMs: null }],
					meta: {}
				},
				{ id: "command-code", name: "Command Code", status: "error", error: "Command Code 500: boom", windows: [], meta: null },
				{ id: "glm", name: "GLM Code Plan", status: "ok", balance: null, windows: [], meta: { balanceMissing: true } }
			]
		},
		error: null
	};
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value: value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, usage);

	const tree = JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	assert.equal((tree.match(/"key":"usage"/g) ?? []).length, 3, "each provider card embeds a usage section");
	assert.match(tree, /"provider":\{"id":"opencode-go"/, "the OpenCode GO card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"command-code"/, "the Command Code card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"glm"/, "the GLM card gets its usage slice");
	assert.match(tree, /"balance":\{"amount":0\.5/, "the balance reaches the section");
	assert.match(tree, /Command Code 500: boom/, "the failed provider reaches the section");
	assert.match(tree, /cfg\.usage\.refresh/, "a refresh control is present");
});

test("a low balance renders amber and a critical balance renders red", () => {
	const exports = loadExports();
	const data = {
		providers: [
			{ id: "a", name: "Healthy", status: "ok", account: null, plan: null, fallback: null, balance: { amount: 42, currency: "USD", source: "test" }, windows: [], meta: {} },
			{ id: "b", name: "Low", status: "ok", account: null, plan: null, fallback: null, balance: { amount: 4.88, currency: "USD", source: "test" }, windows: [], meta: {} },
			{ id: "c", name: "Critical", status: "ok", account: null, plan: null, fallback: null, balance: { amount: 0.5, currency: "CNY", source: "test" }, windows: [], meta: {} }
		],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: (key) => key });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const healthy = JSON.stringify(providers.props.children[0].props.children[0]);
	const low = JSON.stringify(providers.props.children[1].props.children[0]);
	const critical = JSON.stringify(providers.props.children[2].props.children[0]);
	assert.doesNotMatch(healthy, /dpu-low|dpu-critical/, "a healthy balance keeps the default green");
	assert.match(low, /dpu-provider-balance dpu-low/, "at or below 5 the chip turns amber");
	assert.match(critical, /dpu-provider-balance dpu-critical/, "at or below 1 the chip turns red");
	assert.doesNotMatch(low, /dpu-critical/, "amber does not leak into red");
});

test("an exhausted window keeps its countdown and labels the status after the percentage", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	// 3 days, 2 hours and 5 minutes out, so the countdown lands on 3d2h even
	// with the milliseconds the render consumes.
	const resetsAt = new Date(Date.now() + ((3 * 24 + 2) * 3600 + 5 * 60) * 1000).toISOString();
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "weekly", labelKey: "window.weekly", percent: 100, status: "exceeded", resetsAt, windowMs: 7 * 864e5 },
				{ key: "monthly", labelKey: "window.monthly", percent: 52.3, status: "ok", resetsAt: null, windowMs: null },
				{ key: "five-hour", labelKey: "window.five-hour", percent: 100, status: "exceeded", resetsAt: null, windowMs: null, hintKey: "window.five-hour.hint" }
			],
			meta: {}
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: tt });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	// div.dpu-provider → body → Fragment → one .dpu-row per window.
	const rows = providers.props.children[0].props.children[1].props.children[0].props.children;

	const weekly = rows[0].props.children[1].props.children[1];
	assert.equal(weekly.props.children, 'time.days:{"n":3,"m":2}', "an exhausted window still counts down");
	assert.match(weekly.props.title, /time\.resetsAt/, "the tooltip carries the absolute reset time");
	assert.match(weekly.props.title, /exceeded/, "the exhausted state is still named in the tooltip");

	const weeklyValue = rows[0].props.children[0].props.children[1];
	assert.equal(weeklyValue.props.children[0].props.children, "100%", "the percentage is still shown");
	const chip = weeklyValue.props.children[1];
	assert.equal(chip.props.children, "exceeded", "the status sits right after the percentage");
	assert.equal(chip.props.className, "dpu-window-status dpu-status-exceeded", "an exhausted window reads as an error chip");

	const monthly = rows[1].props.children[1].props.children[1];
	assert.equal(monthly.props.children, "", "a window without a reset time and without a hint stays empty");
	assert.equal(rows[1].props.children[0].props.children[1].props.children[1], null, "a healthy window carries no status chip");

	const noReset = rows[2].props.children[1].props.children[1];
	assert.equal(noReset.props.children, "exceeded", "without a reset time the status label fills the slot");
});

test("a window with tokensUsed shows its unit-suffixed count after the label", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "monthly", labelKey: "window.monthly", percent: 51.9, status: "ok", resetsAt: null, windowMs: null, tokensUsed: 1977073179 },
				{ key: "weekly", labelKey: "window.weekly", percent: 100, status: "exceeded", resetsAt: null, windowMs: null }
			],
			meta: {}
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: tt });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const rows = providers.props.children[0].props.children[1].props.children[0].props.children;

	const monthlyLabel = rows[0].props.children[0].props.children;
	assert.equal(monthlyLabel[1].props.className, "dpu-row-tokens", "the token count sits between the label and the percentage");
	assert.equal(monthlyLabel[1].props.children, 'widget.tokens.metric:{"v":"2B"}', "the token count renders with a unit through the locale table");
	assert.equal(monthlyLabel[1].props.text, "window.tokens.title: 2B", "the tooltip names the metric");
	assert.equal(monthlyLabel[2].props.className, "dpu-row-value", "the percentage slot follows the token count");

	const weeklyLabel = rows[1].props.children[0].props.children;
	assert.equal(weeklyLabel.length, 2, "a window without tokensUsed keeps the two-element label");
	assert.equal(weeklyLabel[1].props.className, "dpu-row-value");
});

test("the monthly tooltip carries billing context and the mcp row shows its used/cap pair", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [
			{
				id: "command-code",
				name: "Command Code",
				status: "ok",
				account: null,
				plan: null,
				fallback: null,
				balance: null,
				windows: [
					{ key: "monthly", labelKey: "window.monthly", percent: 51.9, status: "ok", resetsAt: null, windowMs: null, tokensUsed: 1977073179 }
				],
				meta: {
					projection: { runsOutInDays: 12.4 },
					totals: { requests: 9918, successRate: 100, tokensIn: 1969606152, tokensOut: 7467027 }
				}
			},
			{
				id: "glm",
				name: "GLM Code Plan",
				status: "ok",
				account: null,
				plan: null,
				fallback: null,
				balance: null,
				windows: [
					{ key: "mcp", labelKey: "window.mcp", hintKey: "window.mcp.hint", percent: 12.3, status: "ok", resetsAt: null, windowMs: null, used: 123, cap: 1000 }
				],
				meta: {}
			}
		],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: tt });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const sections = providers.props.children;
	const ccRows = sections[0].props.children[1].props.children[0].props.children;
	const glmRows = sections[1].props.children[1].props.children[0].props.children;

	const ccLabel = ccRows[0].props.children[0].props.children;
	assert.equal(ccLabel[1].props.children, 'widget.tokens.metric:{"v":"2B"}');
	assert.equal(
		ccLabel[1].props.text,
		'window.tokens.title: 2B\nwindow.tokens.breakdown:{"in":"2B","out":"7.5M"}\nwindow.totals.text:{"requests":"9.9K","rate":"100"}',
		"the token tooltip carries the in/out split and request totals"
	);

	assert.equal(ccLabel.length, 4, "the label holds the name, token count, projection and percentage");
	assert.equal(ccLabel[1].props.className, "dpu-row-tokens dpu-inline", "the token count makes room for the projection");
	assert.match(ccLabel[2].props.children, /^window\.projection\.short:\{"date":/, "the exhaustion date follows the token count");
	assert.equal(ccLabel[3].props.className, "dpu-row-value", "the percentage still ends the label row");

	const glmLabel = glmRows[0].props.children[0].props.children;
	assert.equal(glmRows[0].props.children.length, 2, "rows without billing metadata stay two-element");
	assert.equal(glmLabel.length, 3, "the mcp label gains one metric element");
	assert.equal(glmLabel[1].props.className, "dpu-row-tokens", "the used/cap pair reuses the metric slot");
	assert.equal(glmLabel[1].props.children, "123 / 1K");
	assert.equal(glmLabel[1].props.text, "window.calls.title: 123 / 1K");
});

test("GLM credit windows show their pool and remaining, and MCP rows list tools", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "ok",
			account: null,
			plan: { name: "pro" },
			fallback: null,
			balance: null,
			windows: [
				{ key: "five-hour", labelKey: "window.five-hour", hintKey: "window.five-hour.hint", percent: 0, status: "ok", resetsAt: null, windowMs: null, used: 0, cap: 12000, remaining: 12000, unit: "credits" },
				{ key: "weekly", labelKey: "window.weekly", percent: 100, status: "exceeded", resetsAt: null, windowMs: null, used: 60001, cap: 60000, remaining: 0, unit: "credits" },
				{ key: "mcp", labelKey: "window.mcp", hintKey: "window.mcp.hint", percent: 12.3, status: "ok", resetsAt: null, windowMs: null, used: 123, cap: 1000, details: [{ name: "联网搜索", usage: 2 }, { name: "web-reader", usage: 1 }] }
			],
			meta: {}
		}],
		defaultProvider: "auto"
	};
	const rows = firstProviderRows(renderWidgetData(data, tt));

	const fiveLabel = rows[0].props.children[0].props.children;
	assert.equal(fiveLabel[1].props.children, "0 / 12,000", "the credit pool keeps thousands separators");
	assert.equal(
		fiveLabel[1].props.text,
		'window.credits.title: 0 / 12,000\nwindow.credits.left:{"remaining":"12,000"}',
		"the credit tooltip names the absolute remainder"
	);

	const weeklyLabel = rows[1].props.children[0].props.children;
	assert.equal(weeklyLabel[1].props.children, "60,001 / 60,000");
	assert.equal(weeklyLabel[1].props.text, 'window.credits.title: 60,001 / 60,000\nwindow.credits.left:{"remaining":"0"}');

	const mcpLabel = rows[2].props.children[0].props.children;
	assert.equal(mcpLabel[1].props.children, "123 / 1K");
	assert.equal(
		mcpLabel[1].props.text,
		'window.calls.title: 123 / 1K\nwindow.mcp.detail:{"name":"联网搜索","usage":"2"}\nwindow.mcp.detail:{"name":"web-reader","usage":"1"}',
		"the MCP tooltip lists the per-tool counts"
	);
});

test("the GLM card shows the seven-day cache and off-peak summary", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "ok",
			account: null,
			plan: { name: "pro" },
			fallback: null,
			balance: null,
			windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
			meta: {
				usage: {
					rangeDays: 7,
					cacheHitRate: 98.49,
					offPeakUsageRate: 77.58,
					totalTokens: 1179706638,
					models: [
						{ model: "GLM-5.4", tokensUsed: 783959194, share: 66.5 },
						{ model: "GLM-5.3-Flash", tokensUsed: 395747444, share: 33.5 }
					]
				}
			}
		}],
		defaultProvider: "auto"
	};
	const widget = renderWidgetData(data, tt);
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const body = providers.props.children[0].props.children[1];
	const stats = body.props.children.find((child) => child && child.props && child.props.className === "dpu-glm-stats");

	assert.ok(stats, "the summary line renders in the GLM card");
	assert.equal(
		stats.props.children,
		'glm.stats.range:{"days":7} glm.stats.cache:{"rate":"98.5"} · glm.stats.offPeak:{"rate":"77.6"}',
		"the visible line carries the cache and off-peak rates"
	);
	assert.equal(
		stats.props.text,
		'glm.stats.range:{"days":7}\nwindow.tokens.cacheHit:{"rate":"98.5"}\nglm.stats.offPeakDetail:{"rate":"77.6"}\nglm.stats.tokens:{"tokens":"1.2B"}\nwindow.models.text:{"models":"GLM-5.4 66.5%"}\nGLM-5.3-Flash 33.5%',
		"the popover adds total tokens and top models"
	);
});

test("the GLM card keeps the summary and reset lines on one wrapping row", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "ok",
			account: null,
			plan: { name: "pro" },
			fallback: null,
			balance: null,
			windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
			meta: {
				usage: { rangeDays: 7, cacheHitRate: 98.1, offPeakUsageRate: 80.5, totalTokens: 1179706638 },
				resetCards: {
					fiveHour: [],
					week: [{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-01-03 23:59:59" }]
				}
			}
		}],
		defaultProvider: "auto"
	};
	const row = findClassName(renderWidgetData(data, tt), "dpu-glm-meta");
	assert.ok(row !== null, "both metric lines share one row container");
	assert.deepEqual(
		row.props.children.map((child) => child.props.className),
		["dpu-glm-stats", "dpu-glm-stats"],
		"the summary and the reset inventory are the two row items"
	);
	assert.match(row.props.children[0].props.children, /glm\.stats\.cache/, "the seven-day summary comes first");
	assert.match(row.props.children[1].props.children, /glm\.reset\.label/, "the reset inventory follows");
	// The row is a plain flex container: flex-wrap moves the second metric
	// onto its own line on a narrow card instead of truncating either one.
	const style = styleTags.map((tag) => tag.textContent).join("");
	assert.match(style, /\.dpu-glm-meta\{display:flex;flex-wrap:wrap/, "the row wraps instead of clipping");
});

test("the GLM plan badge tooltip names the subscription and renewal", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "ok",
			account: null,
			plan: { name: "pro" },
			fallback: null,
			balance: null,
			windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 0, status: "ok", resetsAt: null, windowMs: null }],
			meta: {
				subscription: {
					productName: "GLM Coding Pro",
					billingCycle: "monthly",
					nextRenewTime: "2026-12-25",
					autoRenew: false,
					status: "VALID"
				}
			}
		}],
		defaultProvider: "auto"
	};
	const widget = renderWidgetData(data, tt);
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const head = providers.props.children[0].props.children[0];
	const planBadge = head.props.children[0].props.children.find((child) => child && child.props && child.props.className === "dpu-plan");

	assert.ok(planBadge, "the plan badge stays visible");
	assert.equal(planBadge.props.children, "pro");
	assert.equal(
		planBadge.props.title,
		'GLM Coding Pro · plan.monthly · plan.renews:{"date":"2026-12-25"}',
		"the tooltip names the product, cycle and next renewal"
	);
});

test("the OpenCode GO monthly tooltip names cached tokens and the request count", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "opencode-go",
			name: "OpenCode GO",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "monthly", labelKey: "window.monthly", percent: 27, status: "ok", resetsAt: null, windowMs: null, tokensUsed: 6836539703 }
			],
			meta: {
				// The console reports cache reads and request counts but no
				// success rate, so the tooltip ends at the request total.
				totals: {
					requests: 22512,
					tokensIn: 106465814,
					tokensOut: 14855457,
					tokensCached: 6715218432,
					cacheHitRate: 98.439
				},
				period: { start: "2026-11-26T08:29:24.000Z", end: "2026-12-26T08:29:24.000Z" },
				models: [{ model: "deepseek-v4.1-flash", tokensUsed: 6836539703, requests: 22512, share: 100 }],
				opencodeUsage: { ok: true, from: "2026-11-26", to: "2026-12-02", source: "opencode-db", orgName: "Default" }
			}
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: tt });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const rows = providers.props.children[0].props.children[1].props.children[0].props.children;
	const label = rows[0].props.children[0].props.children;

	assert.equal(label[1].props.children, 'widget.tokens.metric:{"v":"6.8B"}');
	assert.equal(
		label[1].props.text,
		'window.tokens.title: 6.8B\nwindow.period.text:{"start":"2026-11-26","end":"2026-12-26"}\nwindow.source.workspace:{"name":"Default"}\nwindow.tokens.breakdown.cached:{"in":"106.5M","out":"14.9M","cached":"6.7B"}\nwindow.tokens.cacheHit:{"rate":"98.4"}\nwindow.models.text:{"models":"deepseek-v4.1-flash 100%"}\nwindow.tokens.requests:{"requests":"22.5K"}',
		"the tooltip carries the period, workspace, cache hit rate, top model and request count"
	);
});

test("a metric tooltip opens on hover and pins on click", () => {
	const exports = loadExports();
	react.reset();
	const props = { className: "dpu-row-tokens", text: "window.tokens.title: 1B\nin 2B · out 3B", children: "widget.tokens.metric{\"v\":\"1B\"}" };

	let node = exports.MetricTip(props);
	assert.equal(node.props.role, "button", "the metric is keyboard reachable");
	assert.equal(node.props.tabIndex, 0);
	assert.equal(node.props["aria-expanded"], false);
	assert.equal(node.props.children[0].props.className, "dpu-row-tokens-text");
	assert.equal(node.props.children[0].props.children, "widget.tokens.metric{\"v\":\"1B\"}");
	assert.equal(node.props.children[1], null, "closed until hover or focus");

	// Hover opens the popover immediately (no native-title delay).
	node.props.onMouseEnter();
	react.rewind();
	node = exports.MetricTip(props);
	assert.equal(node.props["aria-expanded"], true);
	const tip = node.props.children[1];
	assert.equal(tip.props.className, "dpu-tip");
	assert.equal(tip.props.role, "tooltip");
	assert.equal(tip.props.children, props.text);
	assert.equal(tip.props.style.visibility, "hidden", "the first frame measures before it shows");

	// A click pins it: leaving the row keeps the detail visible.
	node.props.onClick();
	node.props.onMouseLeave();
	react.rewind();
	node = exports.MetricTip(props);
	assert.equal(node.props["aria-expanded"], true, "a pinned tooltip survives mouse-out");
	assert.equal(node.props.children[1].props.className, "dpu-tip");

	// Clicking again while not hovered closes it.
	node.props.onClick();
	react.rewind();
	node = exports.MetricTip(props);
	assert.equal(node.props.children[1], null, "unpinning with no hover closes the popover");
});

test("the Command Code monthly tooltip adds the period and remaining credits", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "five-hour", labelKey: "window.five-hour", hintKey: "window.five-hour.hint", percent: 0.08913378, status: "ok", resetsAt: null, windowMs: null, used: 0.0124787292, cap: 14, unit: "credits" },
				{ key: "weekly", labelKey: "window.weekly", percent: 35.625172272, status: "ok", resetsAt: null, windowMs: null, used: 12.4688102952, cap: 35, unit: "credits" },
				{ key: "monthly", labelKey: "window.monthly", percent: 17.6, status: "ok", resetsAt: null, windowMs: null, tokensUsed: 716269706 }
			],
			meta: {
				period: { start: "2026-11-30T16:48:56.000Z", end: "2026-12-31T16:48:56.000Z" },
				totals: { requests: 7545, successRate: 100, tokensIn: 706325586, tokensOut: 9944120 },
				monthly: { remaining: 57.638408737, cap: 70 }
			}
		}],
		defaultProvider: "auto"
	};
	const rows = firstProviderRows(renderWidgetData(data, tt));

	const fiveHourLabel = rows[0].props.children[0].props.children;
	assert.equal(fiveHourLabel[1].props.children, "0.012 / 14", "small fractional credit usage keeps its precision");
	assert.equal(fiveHourLabel[1].props.text, "window.credits.title: 0.012 / 14", "the pair is labeled as plan credits");
	const weeklyLabel = rows[1].props.children[0].props.children;
	assert.equal(weeklyLabel[1].props.children, "12.5 / 35");

	const label = rows[2].props.children[0].props.children;
	assert.equal(label[1].props.children, 'widget.tokens.metric:{"v":"716.3M"}');
	assert.equal(
		label[1].props.text,
		'window.tokens.title: 716.3M\nwindow.period.text:{"start":"2026-11-30","end":"2026-12-31"}\nwindow.tokens.breakdown:{"in":"706.3M","out":"9.9M"}\nwindow.credits.remaining:{"remaining":"57.6","cap":"70"}\nwindow.totals.text:{"requests":"7.5K","rate":"100"}',
		"the tooltip names the billing period and the plan credits left"
	);
});

test("OpenCode GO shows per-window run-out projections", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "opencode-go",
			name: "OpenCode GO",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "weekly", labelKey: "window.weekly", percent: 70, status: "ok", resetsAt: null, windowMs: null },
				{ key: "monthly", labelKey: "window.monthly", percent: 50, status: "ok", resetsAt: null, windowMs: null, tokensUsed: 123456789 }
			],
			meta: {
				projections: {
					weekly: { runsOutInDays: 1.7 },
					monthly: { runsOutInDays: 10 }
				}
			}
		}],
		defaultProvider: "auto"
	};
	const rows = firstProviderRows(renderWidgetData(data, tt));

	const weeklyLabel = rows[0].props.children[0].props.children;
	assert.equal(weeklyLabel.length, 3, "the weekly row gains a projection span");
	assert.equal(weeklyLabel[1].props.className, "dpu-row-projection");
	assert.match(weeklyLabel[1].props.children, /^window\.projection\.short:/);
	assert.equal(weeklyLabel[1].props.title, "window.projection.title");

	const monthlyLabel = rows[1].props.children[0].props.children;
	assert.equal(monthlyLabel.length, 4, "the monthly row keeps its token count and adds the projection");
	assert.equal(monthlyLabel[2].props.className, "dpu-row-projection");
});

test("a servedStale payload shows the cached-data chip", () => {
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [],
			meta: {}
		}],
		servedStale: true,
		defaultProvider: "auto"
	};
	const widget = renderWidgetData(data, tt);
	const head = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-head");
	const headright = head.props.children[1];
	const stale = headright.props.children.find((child) => child && child.props && child.props.className === "dpu-stale");
	assert.ok(stale, "the header carries the cached-data chip");
	assert.equal(stale.props.children, "widget.stale");
	assert.equal(stale.props.title, 'widget.stale.title:{"time":"—"}', "the title points at the last fresh update");
});

test("an error line is a keyboard-reachable retry control", () => {
	const exports = loadExports();
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "error",
			error: "GLM 500: boom",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [],
			meta: null
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 5);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: (key) => key });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const section = providers.props.children[0];
	const body = section.props.children[1];
	const errorLine = body.props.children[0];
	assert.equal(errorLine.props.className, "dpu-provider-error dpu-retry");
	assert.equal(errorLine.props.role, "button");
	assert.equal(errorLine.props.tabIndex, 0, "the retry is keyboard reachable");
	assert.match(errorLine.props.title, /error\.retry/);

	// Enter and Space activate the retry; other keys do not.
	const stampBefore = react.peek(2);
	errorLine.props.onKeyDown({ key: "Enter", preventDefault: () => {} });
	assert.equal(react.peek(2), stampBefore + 1, "Enter forces a refresh");
	errorLine.props.onKeyDown({ key: "Tab", preventDefault: () => {} });
	assert.equal(react.peek(2), stampBefore + 1, "Tab does not force a refresh");
});

test("a missing OpenCode GO subscription renders guidance, not the raw entitlement envelope", () => {
	const exports = loadExports();
	const data = {
		providers: [{
			id: "opencode-go",
			name: "OpenCode GO",
			status: "error",
			code: "no-subscription",
			error: "OpenCode GO: this account has no active OpenCode GO subscription",
			account: null,
			plan: null,
			fallback: { from: "opencode-go", reason: "not-installed", message: "dsh-opencode-go is not installed" },
			balance: null,
			windows: [],
			meta: null
		}],
		defaultProvider: "auto"
	};
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 5);
	react.seed(3, new Set());
	react.seed(4, {});

	const widget = exports.Widget({ wide: true, t: (key) => key });
	const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const errorLine = providers.props.children[0].props.children[1].props.children[0];
	assert.equal(errorLine.props.children, "error.no-subscription", "the line names the subscription, not the HTTP body");
	assert.match(errorLine.props.title, /no active OpenCode GO subscription/, "the vendor's reason stays available on hover");
	assert.match(errorLine.props.title, /error\.retry/);
});

test("the settings page reloads usage after saving and can force a refresh", async () => {
	const text = await readClientText();
	assert.match(text, /USAGE_PATH \+ \(force \? "\?refresh=1" : ""\)/, "usage reads honor the host's forced-refresh flag");
	assert.match(text, /void loadUsage\(true\)/, "saving forces one upstream re-read so a changed apikey shows its own numbers");
	assert.match(text, /void loadUsage\(false\)/, "the page loads the usage snapshot when it mounts");
});

test("the settings button opens this bundle in the Plugins panel", () => {
	const exports = loadExports();
	const opened = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: {
			inject: (_name, callback) => { callback(); },
			register: () => () => {}
		},
		get: (name) => name === "pluginNavigation"
			? { openBundle: (packageName) => opened.push(packageName) }
			: undefined
	};
	exports.apply(ctx);
	react.reset();
	react.seed(0, { providers: [], defaultProvider: "auto" });
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, { "opencode-go": { amount: -0.26, currency: "USD", from: 5.14, to: 4.88 } });
	const widget = exports.Widget({ wide: true, t: (key) => key });
	const head = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-head");
	const right = head.props.children[1];
	const classes = right.props.children.map((child) => child && child.props && child.props.className);
	assert.ok(classes.indexOf("dpu-settings") > classes.indexOf("dpu-refresh"), "settings sits right of refresh");
	const button = right.props.children.find((child) => child && child.props && child.props.className === "dpu-settings");
	button.props.onClick();
	assert.deepEqual(opened, [pkg.name]);
});

test("top-level bundle code does not collide with another plugin's globals", () => {
	// The shell evaluates every client bundle as a classic script in one shared
	// global lexical scope. Another plugin may declare `PACKAGE_NAME` at top
	// level; ours must keep its identifiers factory-local.
	const context = vm.createContext({
		window: { __ModuleLoader__: { load() {} } }
	});
	vm.runInContext('var PACKAGE_NAME = "@astervolans/dsh-opencode-go-usage"; var CONFIG_KEY = PACKAGE_NAME;', context);
	assert.doesNotThrow(
		() => vm.runInContext(code, context),
		"client bundle must not declare top-level lexical identifiers"
	);
});

test("host and client agree on the routes and provider ids", async () => {
	const text = await readClientText();
	assert.ok(text.includes(host.PROVIDER_USAGE_INFO.usageRoute), "client polls the usage route");
	assert.ok(text.includes(host.PROVIDER_USAGE_INFO.settingsRoute), "client calls the settings route");
	for (const id of host.PROVIDER_USAGE_INFO.providerIds) {
		assert.ok(text.includes(`"${id}"`), `client mentions provider ${id}`);
	}
	assert.ok(text.includes("plugins.bundle.config"), "client uses the official config slot");
	assert.ok(text.includes("sidebar.footer.action"), "client uses the sidebar footer slot");
});

test("the GLM card names the Code Plan version that answered", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const render = (meta) => {
		react.reset();
		react.seed(0, {
			providers: [{
				id: "glm",
				name: "GLM Code Plan",
				status: "ok",
				account: null,
				plan: null,
				fallback: null,
				balance: null,
				windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 12, status: "ok", resetsAt: null, windowMs: null }],
				meta
			}],
			defaultProvider: "auto"
		});
		react.seed(1, null);
		react.seed(2, 0);
		react.seed(3, new Set());
		react.seed(4, {});
		const widget = exports.Widget({ wide: true, t: tt });
		const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
		return JSON.stringify(providers.props.children[0]);
	};

	const international = render({ region: "https://api.z.ai", regionKind: "zai" });
	assert.match(international, /"children":"region\.zai"/, "the international version is badged");
	assert.match(international, /api\.z\.ai/, "the badge tooltip names the host");
	const china = render({ region: "https://open.bigmodel.cn" });
	assert.match(china, /"children":"region\.bigmodel"/, "older payloads derive the version from the base URL");
	assert.doesNotMatch(render({ attempts: [] }), /region\.(zai|bigmodel|custom)/, "an unknown version shows no badge");
});

test("the GLM settings card offers the version choice and reports the detected one", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		glmRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: { providers: { glm: { configured: true, credentialRef: "ZAI_API_KEY", region: "zai", baseUrl: "https://api.z.ai" } } },
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, {
		phase: "ready",
		at: 0,
		data: {
			providers: [{
				id: "glm",
				name: "GLM Code Plan",
				status: "ok",
				balance: null,
				windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 40, status: "ok", resetsAt: null, windowMs: null }],
				meta: { region: "https://api.z.ai", regionKind: "zai" }
			}]
		},
		error: null
	});

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /"key":"glm-region"/, "the GLM card carries the version selector");
	for (const kind of ["auto", "zai", "bigmodel", "custom"]) {
		assert.match(tree, new RegExp('"value":"' + kind + '"'), `the ${kind} option exists`);
	}
	assert.match(tree, /cfg\.status\.region: region\.zai/, "the status line reports the configured version");

	// The live-usage inset is an element at this level; render it directly to
	// check that it names the version the numbers came from.
	const glmProvider = {
		id: "glm",
		name: "GLM Code Plan",
		status: "ok",
		balance: null,
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 40, status: "ok", resetsAt: null, windowMs: null }],
		meta: { region: "https://api.z.ai", regionKind: "zai" }
	};
	const usageTree = JSON.stringify(exports.UsageSection({ t: (key) => key, enabled: true, provider: glmProvider, phase: "ready" }));
	assert.match(usageTree, /"children":"region\.zai"/, "live usage names the version that answered");
	assert.match(usageTree, /https:\/\/api\.z\.ai/, "the live usage row carries the host");

	const select = findType(page, "select")[0];
	assert.equal(select.props.value, "auto");
	select.props.onChange({ target: { value: "bigmodel" } });
	assert.equal(react.peek(1).glmRegion, "bigmodel", "choosing a version updates the form");
});

test("the GLM settings card names the auto-detected Code Plan version", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_CODING_CN_API_KEY",
		glmRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: {
			providers: {
				glm: {
					configured: true,
					credentialRef: "ZAI_CODING_CN_API_KEY",
					region: "auto",
					regionHint: "bigmodel",
					regionHintFrom: "route:zai-coding-cn"
				}
			}
		},
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, {
		phase: "ready",
		at: 0,
		data: { providers: [] },
		error: null
	});

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /cfg\.status\.region: region\.auto · region\.bigmodel/, "auto mode reports the inferred China version");
	assert.doesNotMatch(tree, /cfg\.status\.region: region\.auto"/, "auto mode is never a bare guess once the route is known");
});

test("the GLM settings card names where the answering credential came from", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "",
		glmRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: {
			providers: {
				glm: {
					configured: true,
					credentialRef: "ZAI_CODING_CN_API_KEY",
					credentialSource: "route",
					region: "auto",
					regionHint: "bigmodel",
					regionHintFrom: "route:zai-coding-cn"
				}
			}
		},
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, {
		phase: "ready",
		at: 0,
		data: { providers: [] },
		error: null
	});

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /ZAI_CODING_CN_API_KEY · cfg\.credential\.route/, "the status line says the model route chose the key");
	assert.match(tree, /"placeholder":"cfg\.credential\.auto"/, "an empty credential ref advertises auto selection");
});

test("both locales name the two GLM Code Plan versions", () => {
	const locales = [];
	loadExports().apply({
		effect: (fn) => fn(),
		locale: { register: (_ns, tables) => { locales.push(tables); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	const tables = locales[0];
	for (const key of [
		"region.auto",
		"region.zai",
		"region.bigmodel",
		"region.custom",
		"widget.region.title",
		"cfg.glm.region",
		"cfg.glm.region.auto",
		"cfg.glm.region.zai",
		"cfg.glm.region.bigmodel",
		"cfg.glm.region.custom",
		"cfg.status.region"
	]) {
		assert.ok(tables.zh[key], `zh ${key} exists`);
		assert.ok(tables.en[key], `en ${key} exists`);
	}
	assert.equal(tables.zh["region.zai"], "国际版");
	assert.equal(tables.zh["region.bigmodel"], "国内版");
	assert.equal(tables.en["region.zai"], "International");
	assert.equal(tables.en["region.bigmodel"], "China");
});

// ── load/poll state machine, formatting boundaries and registration cleanup ─

/** Find the clickable error/retry line of a rendered widget tree. */
function findRetryControl(node) {
	if (!node || typeof node !== "object") return null;
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = findRetryControl(child);
			if (found) return found;
		}
		return null;
	}
	if (node.props && node.props.className === "dpu-err dpu-retry") return node;
	return findRetryControl(node.props && node.props.children);
}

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
		return rows[0].props.children[1].props.children[1];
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
		const rows = firstProviderRows(renderWidgetData(data, t));
		return rows[0].props.children[0].props.children[1].props.children;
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

test("GLM peak state follows the UTC+8 workday window", () => {
	const exports = loadExports();
	const at = (iso) => exports.glmPeakInfo(Date.parse(iso));

	const before = at("2026-11-26T13:59:00+08:00");
	assert.equal(before.peak, false, "13:59 is still off-peak");
	assert.equal(before.untilNextChangeMs, 60_000, "one minute until the window opens");

	const opening = at("2026-11-26T14:00:00+08:00");
	assert.equal(opening.peak, true, "14:00 opens the window");
	assert.equal(opening.untilNextChangeMs, 240 * 60_000, "a four-hour peak window");

	assert.equal(at("2026-11-26T17:59:00+08:00").untilNextChangeMs, 60_000, "one minute until it closes");
	assert.equal(at("2026-11-26T18:00:00+08:00").peak, false, "18:00 closes the window");
	assert.equal(at("2026-11-26T18:00:00+08:00").untilNextChangeMs, 20 * 3600_000, "Thursday 18:00 → Friday 14:00");
	assert.equal(at("2026-11-27T18:00:00+08:00").untilNextChangeMs, 68 * 3600_000, "Friday 18:00 waits for Monday 14:00");

	assert.equal(at("2026-11-28T15:00:00+08:00").peak, false, "the weekend is off-peak");
	assert.equal(at("2026-11-28T15:00:00+08:00").untilNextChangeMs, 47 * 3600_000, "Saturday 15:00 → Monday 14:00");
	assert.equal(at("2026-11-29T15:00:00+08:00").untilNextChangeMs, 23 * 3600_000, "Sunday 15:00 → Monday 14:00");

	// The window is Beijing time, not the host's local zone: 06:00 UTC is 14:00
	// in UTC+8 and therefore peak, whatever zone this test runs in.
	assert.equal(at("2026-11-26T06:00:00Z").peak, true, "06:00 UTC is the 14:00 Beijing start");
	assert.equal(at("2026-11-26T09:59:00Z").peak, true, "09:59 UTC is 17:59 Beijing");
	assert.equal(at("2026-11-26T10:00:00Z").peak, false, "10:00 UTC is the 18:00 Beijing end");
});

test("the GLM card shows the peak window and flips with the Beijing clock", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const glmData = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 12, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
		defaultProvider: "auto"
	};
	const realNow = Date.now;
	try {
		Date.now = () => Date.parse("2026-11-26T15:30:00+08:00");
		const peak = findClassName(renderWidgetData(glmData, tt), "dpu-peak");
		assert.ok(peak !== null, "the GLM card carries a peak-hours line");
		assert.equal(peak.props.children[0].props.children, "peak.now", "a workday afternoon reads as peak");
		assert.equal(peak.props.children[0].props.className, "dpu-peak-chip dpu-peak-now", "the peak chip is highlighted");
		assert.equal(peak.props.children[1].props.children, "peak.glm.window", "the line names the window");
		assert.match(peak.props.title, /peak\.glm\.title/, "the tooltip explains the window");
		assert.match(peak.props.title, /15:30/, "the tooltip carries the Beijing clock");
		assert.match(peak.props.title, /peak\.ends/, "peak names the time until it ends");

		Date.now = () => Date.parse("2026-11-26T09:05:00+08:00");
		const off = findClassName(renderWidgetData(glmData, tt), "dpu-peak");
		assert.equal(off.props.children[0].props.children, "peak.off", "a morning reads as off-peak");
		assert.equal(off.props.children[0].props.className, "dpu-peak-chip", "the off-peak chip is neutral");
		assert.match(off.props.title, /09:05/, "the tooltip follows the clock");
		assert.match(off.props.title, /peak\.starts/, "off-peak names the time until the window opens");

		Date.now = () => Date.parse("2026-11-28T15:30:00+08:00");
		const weekend = findClassName(renderWidgetData(glmData, tt), "dpu-peak");
		assert.equal(weekend.props.children[0].props.children, "peak.off", "Saturday afternoon is off-peak");

		const opencodeGo = {
			providers: [{
				id: "opencode-go",
				name: "OpenCode GO",
				status: "ok",
				windows: [{ key: "rolling", labelKey: "window.five-hour", percent: 20, status: "ok", resetsAt: null, windowMs: null }],
				meta: {}
			}],
			defaultProvider: "auto"
		};
		assert.equal(findClassName(renderWidgetData(opencodeGo, tt), "dpu-peak"), null, "providers without a peak schedule carry no line");
	} finally {
		Date.now = realNow;
	}
});

test("the GLM card lists available reset cards and hides an empty inventory", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const base = {
		id: "glm",
		name: "GLM Code Plan",
		status: "ok",
		account: null,
		plan: null,
		fallback: null,
		balance: null,
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 12, status: "ok", resetsAt: null, windowMs: null }]
	};
	const withCards = {
		providers: [{
			...base,
			meta: {
				resetCards: {
					fiveHour: [
						{ recordId: 3, grantType: "DIRECT", expireTime: "2026-12-20 10:00:00" },
						{ recordId: 2, grantType: "DIRECT", expireTime: "2026-12-10 10:00:00" }
					],
					week: [{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-01-03 23:59:59" }]
				}
			}
		}],
		defaultProvider: "auto"
	};
	const reset = findClassName(renderWidgetData(withCards, tt), "dpu-glm-stats");
	assert.ok(reset !== null, "the reset inventory renders under the quota rows");
	const visible = reset.props.children;
	assert.match(visible, /glm\.reset\.label/);
	assert.match(visible, /glm\.reset\.count:\{"type":"glm\.reset\.fiveHour","count":2\}/, "both five-hour cards are counted");
	assert.match(visible, /glm\.reset\.count:\{"type":"glm\.reset\.week","count":1\}/);
	assert.match(visible, /glm\.reset\.expires:\{"date":"2026-12-10"\}/, "the earliest expiry is the visible deadline");
	const tip = reset.props.text;
	assert.match(tip, /glm\.reset\.title/, "the popover is titled");
	assert.match(tip, /glm\.reset\.card:\{"type":"glm\.reset\.fiveHour","grantType":"DIRECT","expireTime":"2026-12-10 10:00:00"\}/);
	assert.match(tip, /2027-01-03 23:59:59/, "the weekly card keeps its full timestamp");
	assert.match(tip, /glm\.reset\.note/, "the popover explains what a card does");

	const withoutCards = { providers: [{ ...base, meta: {} }], defaultProvider: "auto" };
	assert.equal(findClassName(renderWidgetData(withoutCards, tt), "dpu-glm-stats"), null, "no cards means no line");
	const emptyCards = { providers: [{ ...base, meta: { resetCards: { fiveHour: [], week: [] } } }], defaultProvider: "auto" };
	assert.equal(findClassName(renderWidgetData(emptyCards, tt), "dpu-glm-stats"), null, "an empty inventory is hidden too");
});

test("Command Code DeepSeek peak state follows the UTC+8 workday windows", () => {
	const exports = loadExports();
	const at = (iso) => exports.commandCodePeakInfo(Date.parse(iso));

	assert.equal(at("2026-11-26T08:59:00+08:00").peak, false, "08:59 is before the first window");
	assert.equal(at("2026-11-26T08:59:00+08:00").untilNextChangeMs, 60_000);
	assert.equal(at("2026-11-26T09:00:00+08:00").peak, true, "09:00 opens the morning window");
	assert.equal(at("2026-11-26T09:00:00+08:00").untilNextChangeMs, 180 * 60_000, "a three-hour morning window");
	assert.equal(at("2026-11-26T11:59:00+08:00").untilNextChangeMs, 60_000);
	assert.equal(at("2026-11-26T12:00:00+08:00").peak, false, "12:00 closes the morning window");
	assert.equal(at("2026-11-26T12:00:00+08:00").untilNextChangeMs, 120 * 60_000, "the afternoon window starts at 14:00");
	assert.equal(at("2026-11-26T14:00:00+08:00").peak, true, "14:00 opens the afternoon window");
	assert.equal(at("2026-11-26T14:00:00+08:00").untilNextChangeMs, 240 * 60_000, "a four-hour afternoon window");
	assert.equal(at("2026-11-26T17:59:00+08:00").untilNextChangeMs, 60_000);
	assert.equal(at("2026-11-26T18:00:00+08:00").peak, false, "18:00 closes the afternoon window");
	assert.equal(at("2026-11-26T18:00:00+08:00").untilNextChangeMs, 15 * 3600_000, "Thursday 18:00 → Friday 09:00");

	assert.equal(at("2026-11-27T18:00:00+08:00").untilNextChangeMs, 63 * 3600_000, "Friday 18:00 → Monday 09:00");
	assert.equal(at("2026-11-28T10:00:00+08:00").peak, false, "Saturday is off-peak all day");
	assert.equal(at("2026-11-28T10:00:00+08:00").untilNextChangeMs, 47 * 3600_000, "Saturday 10:00 → Monday 09:00");
	assert.equal(at("2026-11-29T20:00:00+08:00").untilNextChangeMs, 13 * 3600_000, "Sunday 20:00 → Monday 09:00");

	// The windows are Beijing time: 01:00 UTC is the 09:00 Beijing start.
	assert.equal(at("2026-11-26T01:00:00Z").peak, true);
	assert.equal(at("2026-11-26T03:59:00Z").peak, true);
	assert.equal(at("2026-11-26T04:00:00Z").peak, false, "04:00 UTC pauses until 06:00");
	assert.equal(at("2026-11-26T06:00:00Z").peak, true);
	assert.equal(at("2026-11-26T10:00:00Z").peak, false, "10:00 UTC ends the DeepSeek day");
});

test("the Command Code card shows the DeepSeek peak windows", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const ccData = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
			meta: {}
		}],
		defaultProvider: "auto"
	};
	const realNow = Date.now;
	try {
		Date.now = () => Date.parse("2026-11-26T15:30:00+08:00");
		const peak = findClassName(renderWidgetData(ccData, tt), "dpu-peak");
		assert.ok(peak !== null, "the Command Code card carries a peak-hours line");
		assert.equal(peak.props.children[0].props.children, "peak.now", "Thursday 15:30 is peak for DeepSeek");
		assert.equal(peak.props.children[0].props.className, "dpu-peak-chip dpu-peak-now");
		assert.equal(peak.props.children[1].props.children, "peak.cc.window", "the line names the DeepSeek windows");
		assert.match(peak.props.title, /peak\.cc\.title/);
		assert.match(peak.props.title, /15:30/, "the tooltip carries the Beijing clock");
		assert.match(peak.props.title, /peak\.ends/);

		Date.now = () => Date.parse("2026-11-26T12:30:00+08:00");
		const between = findClassName(renderWidgetData(ccData, tt), "dpu-peak");
		assert.equal(between.props.children[0].props.children, "peak.off", "the noon gap is off-peak");
		assert.equal(between.props.children[0].props.className, "dpu-peak-chip");
		assert.match(between.props.title, /peak\.starts/, "off-peak counts down to the 14:00 window");

		Date.now = () => Date.parse("2026-11-28T15:30:00+08:00");
		const weekend = findClassName(renderWidgetData(ccData, tt), "dpu-peak");
		assert.equal(weekend.props.children[0].props.children, "peak.off", "the weekend is off-peak for DeepSeek");
	} finally {
		Date.now = realNow;
	}
});

test("the settings live-usage inset carries the peak-hours line", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const glm = {
		id: "glm",
		name: "GLM Code Plan",
		status: "ok",
		balance: null,
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 40, status: "ok", resetsAt: null, windowMs: null }],
		meta: { region: "https://api.z.ai", regionKind: "zai" }
	};
	const commandCode = {
		id: "command-code",
		name: "Command Code",
		status: "ok",
		balance: null,
		windows: [{ key: "monthly", labelKey: "window.monthly", percent: 20, status: "ok", resetsAt: null, windowMs: null }],
		meta: {}
	};
	const opencodeGo = {
		id: "opencode-go",
		name: "OpenCode GO",
		status: "ok",
		balance: null,
		windows: [{ key: "rolling", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
		meta: {}
	};
	const realNow = Date.now;
	try {
		Date.now = () => Date.parse("2026-11-26T15:30:00+08:00");
		react.reset();
		const tree = JSON.stringify(exports.UsageSection({ t: tt, enabled: true, phase: "ready", provider: glm }));
		assert.match(tree, /"key":"peak"/, "the inset gains a peak row");
		assert.match(tree, /peak\.now/, "the row names the live state");
		assert.match(tree, /peak\.glm\.window/, "the row names the window");
		assert.match(tree, /15:30/, "the tooltip carries the Beijing clock");

		react.reset();
		const ccTree = JSON.stringify(exports.UsageSection({ t: tt, enabled: true, phase: "ready", provider: commandCode }));
		assert.match(ccTree, /"key":"peak"/, "the Command Code inset gains the DeepSeek row");
		assert.match(ccTree, /peak\.cc\.window/, "it names the DeepSeek windows");
		assert.match(ccTree, /peak\.now/, "Thursday 15:30 is peak for DeepSeek");

		react.reset();
		const goTree = JSON.stringify(exports.UsageSection({ t: tt, enabled: true, phase: "ready", provider: opencodeGo }));
		assert.doesNotMatch(goTree, /"key":"peak"/, "a provider without a schedule gets no row");
	} finally {
		Date.now = realNow;
	}
});

test("malformed failover records never crash the widget notices", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	const dirty = {
		enabled: true,
		chain: [null, { provider: "glm" }, { provider: "glm", model: "glm-5" }, "text"],
		health: [null, "x", { provider: "glm", code: "QUOTA", blocked: true, blockedUntil: "2026-12-05T00:00:00.000Z" }],
		active: [null, { active: { provider: "glm", model: "glm-5" } }],
		current: { provider: "glm", model: "glm-5", usage: "glm" },
		lastDecision: { reason: "recovered", from: null, to: null },
		lastError: { at: 1, message: "boom" }
	};
	const clean = exports.normalizeFailover(dirty);
	assert.equal(clean.enabled, true);
	assert.deepEqual(clean.chain, [{ provider: "glm", model: "glm-5" }]);
	assert.deepEqual(clean.health.map((record) => record.provider), ["glm"]);
	assert.deepEqual(clean.active, [{ sessionId: "", primary: null, active: { provider: "glm", model: "glm-5" }, reason: "", attempts: 0 }]);
	assert.equal(clean.current.model, "glm-5");
	assert.equal(clean.lastDecision.to, null);
	assert.equal(clean.lastError.message, "boom");
	assert.equal(exports.normalizeFailover(null), null);
	assert.equal(exports.normalizeFailover([]), null);
	assert.equal(exports.normalizeFailover({ enabled: "yes" }).enabled, false);
	// Reduced snapshots (older host) stay partial: no chain/health arrays appear.
	const partial = exports.normalizeFailover({ enabled: true, current: { provider: "a", model: "b" } });
	assert.equal("chain" in partial, false);
	assert.equal("health" in partial, false);
	assert.match(exports.failoverNotice(tt, dirty), /^widget\.failover\./);
	assert.match(exports.failoverDetail(tt, dirty), /glm · QUOTA/);
	assert.equal(exports.failoverDetail(tt, null), "");
	assert.equal(exports.failoverNotice(tt, null), "");
	// The widget itself renders such a document without throwing.
	const glm = { id: "glm", name: "GLM Code Plan", short: "GLM", status: "ok", account: null, plan: null, fallback: null, balance: null, windows: [], meta: {} };
	const widget = renderWidgetData({ providers: [glm], providerOrder: ["glm"], failover: dirty }, tt);
	assert.match(JSON.stringify(widget), /widget\.failover\./);
});

test("an unconfirmed update is announced instead of silently withheld", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	const state = { status: "unconfirmed", latestVersion: "0.4.0", message: "release v0.4.0 is reported only by npm" };
	assert.equal(exports.autoUpdateNotice(tt, state), 'autoUpdate.unconfirmed{"message":"release v0.4.0 is reported only by npm"}');
	assert.equal(exports.autoUpdateTitle(state), "release v0.4.0 is reported only by npm");
	assert.equal(exports.autoUpdateNotice(tt, { status: "unconfirmed" }), "");
	assert.equal(exports.autoUpdateNotice(tt, { status: "up-to-date" }), "");
});

test("window labels only accept plugin-shaped translation keys", () => {
	const exports = loadExports();
	const t = (key) => (key === "window.weekly" ? "Weekly" : key);
	// A host-supplied key that is not a plugin key falls back to the window id,
	// never to an inherited object member such as "constructor".
	assert.equal(exports.windowLabel(t, { key: "monthly", labelKey: "constructor" }), "monthly");
	assert.equal(exports.windowLabel(t, { key: "monthly", labelKey: "__proto__" }), "monthly");
	assert.equal(exports.windowLabel(t, { key: "monthly", labelKey: "cfg.title" }), "monthly");
	assert.equal(exports.windowLabel(t, { key: "weekly", labelKey: "window.weekly" }), "Weekly", "a plugin-shaped key is translated");
	assert.equal(exports.windowLabel(t, { key: "weekly", labelKey: "balance.extra" }), "weekly", "an untranslated key falls back to the window id");
});

test("formFromValue keeps only values of the default type", () => {
	const exports = loadExports();
	const form = exports.formFromValue({
		opencodeGoEnabled: "false",
		commandCodeEnabled: 0,
		glmApiKeyEnv: 5,
		providerOrder: "glm",
		glmRegion: "zai"
	});
	assert.equal(form.opencodeGoEnabled, true, "a string \"false\" never reads as an explicit choice");
	assert.equal(form.commandCodeEnabled, true);
	assert.equal(form.glmApiKeyEnv, "");
	assert.deepEqual(form.providerOrder, ["opencode-go", "command-code", "glm"]);
	assert.equal(form.glmRegion, "zai", "a well-typed value is kept");
	assert.deepEqual(exports.formFromValue({ providerOrder: ["glm", 3, "glm", "nope"] }).providerOrder, ["glm", "opencode-go", "command-code"], "the order is canonicalised like the form does on save");
});

test("formatMoney never renders an object currency", () => {
	const exports = loadExports();
	assert.equal(exports.formatMoney({ amount: 1.5, currency: {} }), "$1.50");
	assert.equal(exports.formatMoney({ amount: 1.5, currency: "CNY" }), "1.50 CNY");
	assert.equal(exports.formatMoney({ amount: Number.NaN }), "");
});

test("the widget slot is registered behind the local error boundary", () => {
	const exports = loadExports();
	// The test harness has no React.Component, so the boundary degrades to the
	// bare widget; with a real React it is a class with the lifecycle hooks.
	assert.equal(typeof exports.WidgetBoundary, "function");
	assert.equal(exports.WidgetBoundary, exports.Widget);
});

test("null provider rows and windows render without crashing", () => {
	// A host that races a settings save can answer a partially built document:
	// null holes inside providers and windows must be skipped, never dereferenced.
	const data = usageBody(42);
	data.providers = [null, data.providers[0]];
	data.providers[1].windows = [null, data.providers[1].windows[0]];
	const tree = renderWidgetData(data, (key) => key);
	assert.ok(firstProviderRows(tree).length >= 1, "the real window row still renders");
	assert.match(JSON.stringify(tree), /42%/, "the surviving window keeps its numbers");

	// The collapsed rail reads the primary window of every provider — the same
	// null rows flow through primaryPercent there.
	react.reset();
	react.seed(0, data);
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, {});
	const rail = loadExports().Widget({ wide: false, t: (key) => key });
	assert.equal(rail.props.className, "dpu-rail", "the compact rail renders");
	assert.equal(rail.props.children, "42%", "the rail keeps the surviving provider's percentage");
});

test("a failed usage refresh keeps the stale numbers, the stamp and the error line", () => {
	// The page must degrade to "stale numbers + error line + old stamp", never
	// to a blank card that hides the last known percentages.
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const t = (key) => key;
	const provider = usageBody(42).providers[0];

	// UsageSection: the error line renders above the stale rows.
	react.reset();
	const section = JSON.stringify(exports.UsageSection({ t, enabled: true, phase: "error", error: "network gone", provider }));
	assert.match(section, /cfg\.usage\.loadFailed/, "the error line renders above the stale rows");
	assert.match(section, /42%/, "the stale rows stay visible");

	// A failed refresh over stale-but-unusable data: the error is all that is
	// left, and it must not read as plain "no data".
	react.reset();
	const empty = JSON.stringify(exports.UsageSection({ t, enabled: true, phase: "error", error: "boom", provider: { ...provider, windows: [null] } }));
	assert.match(empty, /cfg\.usage\.loadFailed/, "unusable stale data still shows the failure");
	assert.doesNotMatch(empty, /cfg\.usage\.noData/, "a failed read is not reported as plain no-data");

	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "error", data: usageBody(42), error: "network gone", at: 1234567890000 });
	react.seed(6, { phase: "error", data: { enabled: true, chain: [], health: [] }, error: "HTTP 503", at: 9 });
	const flat = JSON.stringify(exports.SettingsPage({ t }));
	assert.match(flat, /cfg\.usage\.updatedAt/, "the updated stamp survives a failed refresh");
	assert.match(flat, /"phase":"error","error":"network gone"/, "the cards receive the error phase with the stale snapshot");
	assert.match(flat, /"percent":42/, "the stale snapshot travels into the cards");
	assert.match(flat, /cfg\.failover\.statusUnavailable/, "a dead status route still shows the retry hint over a stale status");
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

