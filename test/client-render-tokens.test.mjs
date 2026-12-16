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
	usageBody,
	renderWidgetData,
	firstProviderRows,
	firstProviderTokenLine,
} from "./support/client-runtime.mjs";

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

	const weekly = rows[0].props.children[0].props.children[1];
	assert.equal(weekly.props.children, 'time.days:{"n":3,"m":2}', "an exhausted window still counts down");
	assert.match(weekly.props.title, /time\.resetsAt/, "the tooltip carries the absolute reset time");
	assert.match(weekly.props.title, /exceeded/, "the exhausted state is still named in the tooltip");

	const weeklyValue = rows[0].props.children[0].props.children[2];
	assert.equal(weeklyValue.props.children[0].props.children, "100%", "the percentage is still shown");
	const chip = weeklyValue.props.children[1];
	assert.equal(chip.props.children, "exceeded", "the status sits right after the percentage");
	assert.equal(chip.props.className, "dpu-window-status dpu-status-exceeded", "an exhausted window reads as an error chip");

	const monthly = rows[1].props.children[0].props.children[1];
	assert.equal(monthly.props.children, "", "a window without a reset time and without a hint stays empty");
	assert.equal(rows[1].props.children[0].props.children[2].props.children[1], null, "a healthy window carries no status chip");

	const noReset = rows[2].props.children[0].props.children[1];
	assert.equal(noReset.props.children, "exceeded", "without a reset time the status label fills the slot");
});

test("the monthly token total is a bottom summary line, not a row metric", () => {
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
	assert.equal(monthlyLabel.length, 3, "the monthly row keeps only the label, time and percentage");
	assert.equal(monthlyLabel[2].props.className, "dpu-row-value");
	assert.equal(monthlyLabel[1].props.className, "dpu-row-time");
	const monthlyMeta = rows[0].props.children[1].props.children;
	assert.equal(monthlyMeta.length, 1, "the bars row no longer carries a separate time column");
	assert.equal(monthlyMeta[0].props.className, "dpu-bars", "the bars span the full row");

	const stats = firstProviderTokenLine(widget);
	assert.ok(stats, "the token total moved to the bottom summary");
	assert.equal(stats.props.className, "dpu-glm-stats", "the summary uses the GLM line style");
	assert.equal(stats.props.children, 'widget.tokens.metric:{"v":"2B"}', "the token count renders with a unit through the locale table");
	assert.equal(stats.props.text, "window.tokens.title: 2B", "the tooltip names the metric");

	const weeklyLabel = rows[1].props.children[0].props.children;
	assert.equal(weeklyLabel.length, 3, "a window without used/cap keeps the label, time and percentage");
	assert.equal(weeklyLabel[2].props.className, "dpu-row-value");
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
	assert.equal(ccLabel.length, 4, "the label holds the name, projection, time and percentage");
	assert.equal(ccLabel[1].props.className, "dpu-row-projection", "the exhaustion date follows the label");
	assert.match(ccLabel[1].props.children, /^window\.projection\.short:\{"date":/);
	assert.equal(ccLabel[2].props.className, "dpu-row-time", "the countdown precedes the percentage");
	assert.equal(ccLabel[3].props.className, "dpu-row-value", "the percentage still ends the label row");

	const stats = firstProviderTokenLine(widget);
	assert.ok(stats, "the monthly token total is a bottom summary");
	assert.equal(stats.props.children, 'widget.tokens.metric:{"v":"2B"}');
	assert.equal(
		stats.props.text,
		'window.tokens.title: 2B\nwindow.tokens.breakdown:{"in":"2B","out":"7.5M"}\nwindow.totals.text:{"requests":"9.9K","rate":"100"}',
		"the token tooltip carries the in/out split and request totals"
	);

	const glmLabel = glmRows[0].props.children[0].props.children;
	assert.equal(glmRows[0].props.children.length, 2, "rows without billing metadata stay two-element");
	assert.equal(glmLabel.length, 4, "the mcp label gains one metric element before the time and percentage");
	assert.equal(glmLabel[1].props.className, "dpu-row-tokens", "the used/cap pair reuses the metric slot");
	assert.equal(glmLabel[1].props.children, "123 / 1K");
	assert.equal(glmLabel[1].props.text, "window.calls.title: 123 / 1K");
	assert.equal(glmLabel[2].props.className, "dpu-row-time");
	assert.equal(glmLabel[3].props.className, "dpu-row-value");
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

test("the GLM card shows only the subscription-period token total on its first layer", () => {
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
					rangeDays: 30,
					rangeStart: "2026-11-25",
					rangeEnd: "2026-12-25",
					cacheHitRate: 98.49,
					offPeakUsageRate: 77.58,
					totalTokens: 1179706638,
					totals: { tokensIn: 700000000, tokensOut: 120000000, tokensCached: 359706638 },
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
		'widget.tokens.metric:{"v":"1.2B"}',
		"the first layer is the token metric alone; the range context stays in the popover"
	);
	assert.equal(
		stats.props.text,
		'glm.stats.period:{"start":"2026-11-25","end":"2026-12-25"}\nwindow.tokens.title: 1.2B\nwindow.tokens.breakdown.cached:{"in":"700M","out":"120M","cached":"359.7M"}\nwindow.tokens.cacheHit:{"rate":"98.5"}\nglm.stats.offPeakDetail:{"rate":"77.6"}\nwindow.models.text:{"models":"GLM-5.4 66.5%"}\nGLM-5.3-Flash 33.5%',
		"the popover names the subscription period and adds the split, cache hit rate and top models"
	);
});

test("the GLM card falls back to the seven-day wording without a subscription period", () => {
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
			meta: { usage: { rangeDays: 7, totalTokens: 1179706638 } }
		}],
		defaultProvider: "auto"
	};
	const stats = findClassName(renderWidgetData(data, tt), "dpu-glm-stats");
	assert.ok(stats, "the summary line renders in the GLM card");
	assert.match(stats.props.text, /^glm\.stats\.range:\{"days":7\}/, "the fallback keeps the range wording");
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
	assert.match(row.props.children[0].props.children, /widget\.tokens\.metric/, "the seven-day token summary comes first");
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
	assert.deepEqual(clean.next, { provider: "glm", model: "glm-5" }, "the first usable chain entry becomes the next target");
	assert.equal(clean.complete, true);
	assert.equal("chain" in clean, false, "the ranked chain does not leak into the UI state");
	assert.equal("health" in clean, false);
	assert.equal("active" in clean, false);
	assert.equal("lastDecision" in clean, false);
	assert.equal(clean.current.model, "glm-5");
	assert.equal(clean.lastError.message, "boom");
	assert.equal(exports.normalizeFailover(null), null);
	assert.equal(exports.normalizeFailover([]), null);
	assert.equal(exports.normalizeFailover({ enabled: "yes" }).enabled, false);
	// Reduced snapshots (older host) stay partial instead of claiming there is
	// no fallback.
	const partial = exports.normalizeFailover({ enabled: true, current: { provider: "a", model: "b" } });
	assert.equal(partial.complete, false);
	assert.equal(partial.next, null);
	assert.match(exports.failoverNotice(tt, partial), /widget\.failover\.pending$/);
	assert.equal(
		exports.failoverNotice(tt, dirty),
		"widget.failover.current{\"to\":\"glm/glm-5\"} · widget.failover.next{\"to\":\"glm/glm-5\"}",
		"the line names the model in use and the next target"
	);
	assert.match(
		exports.failoverDetail(tt, dirty),
		/^widget\.failover\.current\{"to":"glm\/glm-5"\}\nwidget\.failover\.nextDetail/,
		"the popover explains the current model and the next target"
	);
	assert.equal(exports.failoverDetail(tt, null), "");
	assert.equal(exports.failoverNotice(tt, null), "");
	// The widget itself renders such a document without throwing.
	const glm = { id: "glm", name: "GLM Code Plan", short: "GLM", status: "ok", account: null, plan: null, fallback: null, balance: null, windows: [], meta: {} };
	const widget = renderWidgetData({ providers: [glm], providerOrder: ["glm"], failover: dirty }, tt);
	assert.match(JSON.stringify(widget), /widget\.failover\./);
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
