// Client-half regressions for the 2026-12-16 audit: NaN time tracks, hostile
// provider fields, prototype-chain lookups, Escape dismissal and the settings
// page's post-unmount guard.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	createHookEngine,
	loadExports,
	loadExportsWith,
	react,
	renderWidgetData,
	resetTimers,
	timersWithDelay
} from "./support/client-runtime.mjs";

const t = (key) => key;

/**
 * Children React would reject: a plain object that is not an element. A
 * hostile `{ hostile: true }` must never reach a `children` slot.
 */
function invalidChildren(node, found = []) {
	if (node === null || node === undefined) return found;
	if (Array.isArray(node)) {
		for (const child of node) invalidChildren(child, found);
		return found;
	}
	if (typeof node !== "object" || !node.props) return found;
	const visit = (child) => {
		if (child === null || child === undefined || typeof child !== "object") return;
		if (Array.isArray(child)) {
			for (const item of child) visit(item);
			return;
		}
		if (typeof child.type !== "undefined" && child.props) {
			invalidChildren(child, found);
			return;
		}
		found.push(child);
	};
	visit(node.props.children);
	return found;
}

test("a malformed windowMs never renders NaN widths", () => {
	const data = {
		providers: [{
			id: "command-code",
			name: "Command Code",
			status: "ok",
			windows: [{ key: "weekly", percent: 10, resetsAt: new Date().toISOString(), windowMs: Infinity }],
			meta: {}
		}]
	};
	const tree = renderWidgetData(data, t);
	assert.doesNotMatch(JSON.stringify(tree), /NaN/);
});

test("hostile provider fields never become object children", () => {
	const data = {
		providers: [{
			id: "__proto__",
			name: { hostile: true },
			status: "ok",
			windows: [
				{ key: "weekly", percent: 10, resetsAt: null, hintKey: { hostile: true } },
				{ key: "monthly", percent: 20, resetsAt: null, labelKey: { hostile: true } }
			],
			meta: {}
		}]
	};
	const tree = renderWidgetData(data, t);
	assert.deepEqual(invalidChildren(tree), []);
	assert.doesNotMatch(JSON.stringify(tree), /hostile/);
});

test("Escape dismisses a hover-opened metric tooltip", () => {
	react.reset();
	react.seed(0, true); // hovered
	const tip = loadExports().MetricTip({ className: "dpu-row-tokens", text: "details", children: "label" });
	let prevented = false;
	tip.props.onKeyDown({ key: "Escape", preventDefault: () => { prevented = true; } });
	assert.equal(prevented, true);
	assert.equal(react.peek(0), false, "hover is cleared");
	assert.equal(react.peek(1), false, "nothing stays pinned");
});

test("an in-flight usage read after unmount does not schedule a follow-up", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	let release;
	const gate = new Promise((resolve) => { release = resolve; });
	const original = globalThis.fetch;
	globalThis.fetch = async (url) => {
		if (String(url).startsWith("/provider-usage/usage")) {
			await gate;
			return {
				status: 200,
				headers: { get: () => null },
				json: async () => ({ ok: true, providers: [], enabled: [], providerOrder: [], servedStale: true })
			};
		}
		return {
			status: 200,
			headers: { get: () => null },
			json: async () => ({ ok: true, namespace: "dsh-multi-provider-usage", revision: 1, value: {}, detection: null })
		};
	};
	try {
		await engine.mount(exports.SettingsPage, { t });
		engine.unmount();
		release();
		for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setImmediate(resolve));
		assert.equal(timersWithDelay(4000).length, 0, "the servedStale follow-up is not scheduled after unmount");
	} finally {
		globalThis.fetch = original;
		resetTimers();
	}
});
