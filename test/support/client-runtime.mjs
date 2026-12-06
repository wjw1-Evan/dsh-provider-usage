// ── client runtime: sandbox, hook engine, render and query helpers ─────────
// Shared by the split client test files. The bundle under test is loaded as
// text and evaluated against a stub browser shell, so importing this module
// also installs globalThis.document and globalThis.window.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadHost } from "./harness.mjs";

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

/** The bottom token summary of the first provider card, or null. */
function firstProviderTokenLine(tree) {
	const providers = tree.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const body = providers.props.children[0].props.children[1];
	const children = Array.isArray(body.props.children) ? body.props.children : [body.props.children];
	return children.find((child) => child && child.key === "token-stats") ?? null;
}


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

export {
	host,
	pkg,
	styleTags,
	documentListeners,
	fakeTimers,
	captured,
	code,
	react,
	loadExports,
	findType,
	findClassName,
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
	findRetryControl
};
export { readClientText } from "./harness.mjs";
