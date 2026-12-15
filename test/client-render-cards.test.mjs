// Widget rendering: provider cards, quota windows, balances and balance
// breakdowns, GLM/OpenCode GO/Command Code tooltips, failover notices and the
// defensive rendering of malformed or missing payloads.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	host,
	pkg,
	styleTags,
	code,
	react,
	loadExports,
	findClassName,
	findType,
	usageBody,
	renderWidgetData,
	firstProviderRows,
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
		}],
		failover: { enabled: false }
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
		defaultProvider: "auto",
		update: { available: true, latest: "0.15.1" },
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
	// A usage id equal to the provider adds nothing; only a shared subscription is named.
	const sameUsage = exports.failoverDetail(tt, {
		enabled: true,
		chain: [{ provider: "p1", model: "m1", usage: "p1" }],
		health: []
	}).split("\n");
	assert.equal(sameUsage[1], "1. p1/m1");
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

test("the widget header counts several conversations on fallbacks and lists them", () => {
	const exports = loadExports();
	const chain = [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3" }];
	const failover = {
		enabled: true,
		chain,
		health: [],
		active: [
			{ sessionId: "session-alpha", primary: chain[0], active: chain[1], reason: "quota", attempts: 1 },
			{ sessionId: "session-beta", primary: chain[0], active: chain[0], reason: "auth", attempts: 1 }
		],
		lastDecision: null
	};
	const tt = (key, params) => (params ? key + JSON.stringify(params) : key);
	assert.equal(exports.failoverNotice(tt, failover), "widget.failover.activeMany{\"n\":2}");
	const lines = exports.failoverDetail(tt, failover).split("\n");
	assert.equal(lines[4], "widget.failover.detail.active{\"n\":2}");
	assert.equal(lines[5], "  p3/m3 · widget.failover.detail.session{\"id\":\"session-\"}");
	assert.equal(lines[6], "  p2/m2 · widget.failover.detail.session{\"id\":\"session-\"}");

	// A single conversation keeps the specific route wording.
	const single = exports.failoverNotice(tt, { ...failover, active: failover.active.slice(0, 1) });
	assert.equal(single, "widget.failover.active{\"to\":\"p3/m3\"}");
});

test("several live conversations mark every provider in use, not one current", () => {
	const exports = loadExports();
	const provider = (id) => ({
		id,
		name: id,
		status: "ok",
		account: null,
		plan: null,
		fallback: null,
		balance: null,
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
		meta: {}
	});
	const failover = {
		enabled: true,
		chain: [],
		health: [],
		// The global marker says p1, but another conversation is on p3.
		current: { provider: "p1", model: "m1", usage: "p1" },
		currentSessions: [
			{ sessionId: "chat-a", provider: "p1", model: "m1", usage: "p1", running: true, at: "2026-12-11T07:00:00.000Z" },
			{ sessionId: "chat-b", provider: "p3", model: "m3", usage: "p3", running: false, at: "2026-12-11T06:59:00.000Z" }
		],
		lastDecision: null
	};
	const tree = renderWidgetData({ providers: [provider("p1"), provider("p2"), provider("p3")], defaultProvider: "auto", failover }, (key, params) => (params ? key + JSON.stringify(params) : key));
	const badges = findType(tree, "span").filter((node) => node.props && typeof node.props.className === "string" && node.props.className.includes("dpu-current"));
	assert.equal(badges.length, 2, "both providers used by a live conversation carry a marker");
	assert.equal(badges[0].props.children, "widget.inuse");
	assert.equal(badges[1].props.children, "widget.inuse");
	assert.match(badges[0].props.title, /widget\.inuse\.title/, "the marker explains how many conversations use it");
	const highlighted = findType(tree, "div").filter((node) => node.props && typeof node.props.className === "string" && node.props.className.includes("dpu-current-provider"));
	assert.equal(highlighted.length, 2);
});
