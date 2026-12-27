// Widget rendering: provider cards, quota windows, balances and balance
// breakdowns, GLM/OpenCode GO/Command Code tooltips and the
// defensive rendering of malformed or missing payloads.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	code,
	react,
	loadExports,
	findType,
	findClassName,
	renderWidgetData,
} from "./support/client-runtime.mjs";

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

test("the provider header follows the most constrained window", () => {
	const data = {
		providers: [{
			id: "glm",
			name: "GLM Code Plan",
			short: "GLM",
			status: "ok",
			account: null,
			plan: null,
			fallback: null,
			balance: null,
			windows: [
				{ key: "five-hour", labelKey: "window.five-hour", percent: 0, status: "ok", resetsAt: null, windowMs: null },
				{ key: "weekly", labelKey: "window.weekly", percent: 100, status: "exceeded", resetsAt: null, windowMs: null }
			],
			meta: {}
		}]
	};
	const tree = renderWidgetData(data, (key) => key);
	const providers = tree.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
	const header = providers.props.children[0].props.children[0];
	const pct = findClassName(header, "dpu-provider-pct");
	assert.equal(pct.props.children, "100%");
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
		update: { available: true, latest: "0.15.1" }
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
	assert.match(JSON.stringify(first), /dpu-update/);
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
			provider("command-code", "Command Code", "ok", ["Command Code /v1/whoami 500: boom"]),
			provider("glm", "GLM Code Plan", "error"),
			provider("glm-lite", "GLM Lite", "disabled")
		],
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

test("onboarding hides only missing credentials and retains actionable failures or partial balances", () => {
	const missing = { id: "kimi", status: "error", code: "no-credential", error: "no key" };
	const setup = renderWidgetData({ providers: [missing] }, key => key);
	assert.equal(findClassName(setup, "dpu-add").props.children, "view.start");
	assert.equal(findClassName(setup, "dpu-provider"), null);

	const mixed = renderWidgetData({ providers: [
		missing,
		{ ...missing, id: "glm", code: "unauthorized", error: "expired" },
		{ ...missing, id: "opencode-go", balance: { amount: 10, currency: "USD" } },
		{ ...missing, id: "command-code", fallback: { reason: "read-failed" } },
		{ id: "openrouter:TEST", name: "OpenRouter · TEST", status: "ok", meta: { balanceOnly: true },
			balance: { amount: 5, currency: "USD" }, windows: [] }
	] }, key => key);
	const cards = findClassName(mixed, "dpu-providers").props.children;
	assert.deepEqual(cards.map(card => card.key), ["glm", "opencode-go", "command-code", "openrouter:TEST"]);
	assert.equal(findClassName(mixed, "dpu-add").props.children, "view.add");
	assert.match(JSON.stringify(cards.at(-1)), /view.balance/);
	assert.doesNotMatch(JSON.stringify(cards.at(-1)), /widget.noData/);
});

test("compact headers expand independently, and usage priority preserves the host order when off", () => {
	const row = (id, percent) => ({ id, name: id, status: "ok", windows: [{ key: "monthly", percent }] });
	const data = { providers: [row("kimi", 91), row("glm", 45)], providerOrder: ["glm", "kimi"] };
	const { Widget } = loadExports();
	const render = () => { react.rewind(); return Widget({ t: key => key, wide: true }); };
	react.reset();
	react.seed(0, data);
	const first = render();
	assert.equal(findClassName(first, "dpu-providers").props.children[0].key, "glm");
	assert.equal(findClassName(first, "dpu-mode"), null);
	const stored = window.localStorage;
	const load = priority => {
		window.localStorage = { getItem: key => key.endsWith(":view:v1") ? JSON.stringify({ mode: "compact", priority }) : null };
		react.reset();
		react.seed(0, data);
		try { return render(); } finally { window.localStorage = stored; }
	};
	const compact = load(false);
	assert.equal(findType(compact, "div").filter(node => node.props.className === "dpu-provider-body").length, 2);
	findClassName(compact, "dpu-provider-head").props.onClick();
	const toggled = findClassName(render(), "dpu-providers").props.children;
	assert.equal(findClassName(toggled[0], "dpu-provider-body"), null);
	assert.ok(findClassName(toggled[1], "dpu-provider-body"));
	assert.equal(findClassName(load(true), "dpu-providers").props.children[0].key, "kimi");
	assert.deepEqual(data.providerOrder, ["glm", "kimi"]);
});

test("compact shows every quota window on one line and preserves warnings and reset details", () => {
	const saved = window.localStorage;
	const { Widget } = loadExports();
	const resetsAt = new Date(Date.now() + 7200000).toISOString();
	const data = { providers: [{
		id: "opencode-go", name: "OpenCode GO", status: "ok", plan: { name: "Team" },
		windows: [
			{ key: "rolling", labelKey: "window.five-hour", windowMs: 18000000, percent: 0.01, resetsAt },
			{ key: "weekly", windowMs: 604800000, percent: 110, status: "exceeded", resetsAt }
		]
	}] };
	const render = mode => {
		window.localStorage = { getItem: key => key.endsWith(":view:v1") ? JSON.stringify({ mode }) : null };
		react.reset();
		react.seed(0, data);
		return Widget({ wide: true, t: key => key });
	};
	try {
		const compact = render("compact");
		const rows = findType(compact, "div").filter(node => node.props.className === "dpu-compact-row");
		assert.equal(rows.length, 2);
		assert.equal(rows[0].props.children[0].props.children, "compact.five-hour");
		assert.equal(findClassName(rows[0], "dpu-compact-reset").props.children, "time.hours");
		assert.equal(findClassName(rows[0], "dpu-fill").props.style.minWidth, "2px");
		assert.equal(findClassName(rows[1], "dpu-fill").props.style.width, "100%");
		assert.match(rows[1].props.title, /time.resetsAt/);
		assert.ok(findClassName(rows[1], "dpu-window-status dpu-status-exceeded"));
		assert.equal(findClassName(compact, "dpu-timetrack"), null);
		assert.equal(findClassName(compact, "dpu-provider-pct"), null);
		assert.equal(findClassName(compact, "dpu-plan"), null);
		findClassName(compact, "dpu-provider-head").props.onClick();
		react.rewind();
		const folded = Widget({ wide: true, t: key => key });
		assert.ok(findClassName(folded, "dpu-provider-pct"));
		assert.equal(findClassName(folded, "dpu-provider-body"), null);
		for (const mode of ["standard", "pro"]) {
			const full = render(mode);
			assert.ok(findClassName(full, "dpu-timetrack"));
			assert.ok(findClassName(full, "dpu-plan"));
			assert.equal(findClassName(full, "dpu-compact-row"), null);
		}
	} finally {
		react.reset();
		if (saved === undefined) delete window.localStorage;
		else window.localStorage = saved;
	}
});
