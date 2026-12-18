// Widget rendering: provider cards, quota windows, balances and balance
// breakdowns, GLM/OpenCode GO/Command Code tooltips and the
// defensive rendering of malformed or missing payloads.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	host,
	pkg,
	code,
	react,
	fakeTimers,
	resetTimers,
	loadExports,
	renderWidgetData,
	firstProviderRows,
	firstProviderTokenLine,
} from "./support/client-runtime.mjs";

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

test("a low balance renders amber and a critical balance renders red", () => {
	const exports = loadExports();
	const data = {
		providers: [
			{ id: "a", name: "Healthy", status: "ok", account: null, plan: null, fallback: null, balance: { amount: 42, currency: "USD", source: "test" }, windows: [], meta: {} },
			{ id: "b", name: "Low", status: "ok", account: null, plan: null, fallback: null, balance: { amount: 4.88, currency: "USD", source: "test" }, windows: [], meta: {} },
			{ id: "c", name: "Critical", status: "ok", account: null, plan: null, fallback: null, balance: { amount: 0.5, currency: "CNY", source: "test" }, windows: [], meta: {} }
		],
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

	assert.equal(label.length, 3, "the monthly row has no inline token metric");
	assert.equal(label[1].props.className, "dpu-row-time");
	assert.equal(label[2].props.className, "dpu-row-value");
	const stats = firstProviderTokenLine(widget);
	assert.ok(stats, "the token total is a bottom summary");
	assert.equal(stats.props.children, 'widget.tokens.metric:{"v":"6.8B"}');
	assert.equal(
		stats.props.text,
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

	// Clicking again while not hovered closes it, once the leave delay passes.
	node.props.onClick();
	for (const timer of [...fakeTimers.values()]) timer.fn();
	react.rewind();
	node = exports.MetricTip(props);
	assert.equal(node.props.children[1], null, "unpinning with no hover closes the popover");
});

test("a tooltip can be entered to select and copy its text", () => {
	const exports = loadExports();
	react.reset();
	resetTimers();
	const props = { className: "dpu-row-tokens", text: "workspace: acme · model: deepseek-v4-pro", children: "tokens" };
	let node = exports.MetricTip(props);
	node.props.onMouseEnter();
	react.rewind();
	node = exports.MetricTip(props);
	const tip = node.props.children[1];
	assert.equal(typeof tip.props.onMouseEnter, "function", "the popover itself is hoverable");
	// Leaving the trigger schedules a close; entering the popover cancels it,
	// so the text can be selected and copied.
	node.props.onMouseLeave();
	tip.props.onMouseEnter();
	for (const timer of [...fakeTimers.values()]) timer.fn();
	react.rewind();
	node = exports.MetricTip(props);
	assert.equal(node.props["aria-expanded"], true, "the popover stays while the pointer is inside it");
	// Leaving the popover closes it after the same delay.
	node.props.children[1].props.onMouseLeave();
	for (const timer of [...fakeTimers.values()]) timer.fn();
	react.rewind();
	node = exports.MetricTip(props);
	assert.equal(node.props["aria-expanded"], false, "the popover closes once the pointer leaves it");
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
	};
	const widget = renderWidgetData(data, tt);
	const rows = firstProviderRows(widget);

	const fiveHourLabel = rows[0].props.children[0].props.children;
	assert.equal(fiveHourLabel[1].props.children, "0.012 / 14", "small fractional credit usage keeps its precision");
	assert.equal(fiveHourLabel[1].props.text, "window.credits.title: 0.012 / 14", "the pair is labeled as plan credits");
	const weeklyLabel = rows[1].props.children[0].props.children;
	assert.equal(weeklyLabel[1].props.children, "12.5 / 35");

	const label = rows[2].props.children[0].props.children;
	assert.equal(label.length, 3, "the monthly row has no inline token metric");
	assert.equal(label[1].props.className, "dpu-row-time");
	assert.equal(label[2].props.className, "dpu-row-value");
	const stats = firstProviderTokenLine(widget);
	assert.ok(stats, "the token total is a bottom summary");
	assert.equal(stats.props.children, 'widget.tokens.metric:{"v":"716.3M"}');
	assert.equal(
		stats.props.text,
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
	};
	const widget = renderWidgetData(data, tt);
	const rows = firstProviderRows(widget);

	const weeklyLabel = rows[0].props.children[0].props.children;
	assert.equal(weeklyLabel.length, 4, "the weekly row gains a projection span before the time");
	assert.equal(weeklyLabel[1].props.className, "dpu-row-projection");
	assert.match(weeklyLabel[1].props.children, /^window\.projection\.short:/);
	assert.equal(weeklyLabel[1].props.title, "window.projection.title");
	assert.equal(weeklyLabel[2].props.className, "dpu-row-time");
	assert.equal(weeklyLabel[3].props.className, "dpu-row-value");

	const monthlyLabel = rows[1].props.children[0].props.children;
	assert.equal(monthlyLabel.length, 4, "the monthly row keeps only the projection, time and percentage");
	assert.equal(monthlyLabel[1].props.className, "dpu-row-projection");
	assert.equal(monthlyLabel[2].props.className, "dpu-row-time");
	assert.equal(monthlyLabel[3].props.className, "dpu-row-value");
	const stats = firstProviderTokenLine(widget);
	assert.ok(stats, "the monthly token total stays in the bottom summary");
	assert.equal(stats.props.children, 'widget.tokens.metric:{"v":"123.5M"}');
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

test("a balance-only provider renders its wallet split instead of an empty card", () => {
	const exports = loadExports();
	const wallet = (details) => ({
		id: "deepseek",
		name: "DeepSeek",
		status: "ok",
		account: null,
		plan: null,
		fallback: null,
		balance: { amount: 123.45, currency: "CNY", source: "api:user/balance", labelKey: "balance.deepseek", details },
		windows: [],
		meta: {}
	});
	const render = (provider) => {
		react.reset();
		react.seed(0, { providers: [provider] });
		react.seed(1, null);
		react.seed(2, 0);
		react.seed(3, new Set());
		react.seed(4, {});
		const widget = exports.Widget({
			wide: true,
			t: (key, params) => params === undefined ? key : key + ":" + Object.values(params).join(",")
		});
		return JSON.stringify(widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers"));
	};
	const normal = render(wallet({ toppedUp: 113.45, granted: 10 }));
	assert.doesNotMatch(normal, /widget\.noData/, "a balance-only card is not an empty card");
	assert.match(normal, /balance\.deepseek\.split/);
	assert.doesNotMatch(normal, /dpu-provider-pct/, "no meaningless em-dash percentage");
	const unavailable = render(wallet({ available: false }));
	assert.match(unavailable, /balance\.deepseek\.unavailable/);
});
