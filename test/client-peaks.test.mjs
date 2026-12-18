// Peak-hours widgets: the GLM, Command Code DeepSeek and OpenCode GO DeepSeek
// workday windows in Beijing time, their cards in the widget and the settings
// live-usage inset, and the GLM reset-card inventory.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	host,
	code,
	react,
	loadExports,
	findClassName,
	renderWidgetData,
} from "./support/client-runtime.mjs";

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
		};
		Date.now = () => Date.parse("2026-11-26T15:30:00+08:00");
		const goPeak = findClassName(renderWidgetData(opencodeGo, tt), "dpu-peak");
		assert.ok(goPeak !== null, "the OpenCode GO card carries the DeepSeek peak line");
		assert.equal(goPeak.props.children[0].props.children, "peak.now", "Thursday 15:30 is peak for DeepSeek");
		assert.equal(goPeak.props.children[1].props.children, "peak.go.window", "the line names the DeepSeek windows");
		assert.match(goPeak.props.title, /peak\.go\.title/, "the tooltip explains the Go schedule");
		// The hint follows the models the console actually reports: OpenCode GO
		// only prices DeepSeek on this schedule.
		const withModels = (models) => ({
			providers: [{ ...opencodeGo.providers[0], meta: { models } }],
		});
		assert.equal(
			findClassName(renderWidgetData(withModels([{ model: "claude-sonnet-4", tokensUsed: 10, requests: 1 }]), tt), "dpu-peak"),
			null,
			"an account whose models are all non-DeepSeek is not shown the DeepSeek schedule"
		);
		assert.ok(
			findClassName(renderWidgetData(withModels([{ model: "deepseek-v4-pro", tokensUsed: 10, requests: 1 }]), tt), "dpu-peak") !== null,
			"a DeepSeek model keeps the hint"
		);
		assert.ok(
			findClassName(renderWidgetData(withModels([]), tt), "dpu-peak") !== null,
			"an empty model list is unknown, not proof that DeepSeek is unused"
		);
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

	const withoutCards = { providers: [{ ...base, meta: {} }] };
	assert.equal(findClassName(renderWidgetData(withoutCards, tt), "dpu-glm-stats"), null, "no cards means no line");
	const emptyCards = { providers: [{ ...base, meta: { resetCards: { fiveHour: [], week: [] } } }] };
	assert.equal(findClassName(renderWidgetData(emptyCards, tt), "dpu-glm-stats"), null, "an empty inventory is hidden too");
});

test("the reset-card line names the waiting card, the day's uses and the rule", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const MINUTE = 60_000;
	const now = Date.parse("2027-01-03T12:00:00Z");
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
	const cards = {
		fiveHour: [{ recordId: 7, grantType: "DIRECT", expireTime: "2027-01-03 20:04:20" }],
		week: [{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-02-01 23:59:59" }]
	};
	const line = (auto, inventory = cards) => findClassName(
		renderWidgetData({ providers: [{ ...base, meta: { resetCards: { ...inventory, auto } } }] }, tt),
		"dpu-glm-stats"
	);
	const realNow = Date.now;
	/** The visible line: the label, then the segments separated by a middle dot. */
	const visible = (segments) => tt("glm.reset.label") + " " + segments.join(" · ");
	try {
		Date.now = () => now;

		// A card inside its lead: its countdown stands where the expiry date was.
		const waiting = line({
			enabled: true,
			before: "5m",
			next: { kind: "five-hour", recordId: 7, expireTime: "2027-01-03 20:04:20", expireAt: now + 4 * MINUTE + 20_000 },
			used: { count: 2, last: { at: now - 60 * MINUTE, kind: "week" } },
			error: null
		});
		assert.equal(waiting.props.children, visible([
			tt("glm.reset.count", { type: tt("glm.reset.fiveHour"), count: 1 }),
			tt("glm.reset.count", { type: tt("glm.reset.week"), count: 1 }),
			tt("glm.reset.autoIn", { time: tt("time.minutes", { n: 4 }) }),
			tt("glm.reset.autoUsed", { n: 2 })
		]));
		const lines = waiting.props.text.split("\n");
		assert.equal(lines.length, 6);
		assert.equal(lines[0], tt("glm.reset.title"));
		assert.equal(lines[1], tt("glm.reset.card", { type: tt("glm.reset.fiveHour"), grantType: "DIRECT", expireTime: "2027-01-03 20:04:20" }) + " · " + tt("glm.reset.autoMark"), "the waiting card is the marked one");
		assert.equal(lines[2], tt("glm.reset.card", { type: tt("glm.reset.week"), grantType: "GLOBAL", expireTime: "2027-02-01 23:59:59" }), "the other card carries no mark");
		assert.equal(lines[3], tt("glm.reset.autoPolicy", { lead: tt("glm.reset.lead.5m") }));
		assert.match(lines[4], /^glm\.reset\.autoUsedAt:\{"time":".+","type":"glm\.reset\.week"\}$/);
		assert.equal(lines[5], tt("glm.reset.note"));

		// The last minute is still a card about to be spent, never "resets soon".
		const lastMinute = line({
			enabled: true,
			before: "5m",
			next: { kind: "five-hour", recordId: 7, expireTime: "2027-01-03 20:00:10", expireAt: now + 10_000 },
			used: null,
			error: null
		});
		assert.ok(lastMinute.props.children.includes(tt("glm.reset.autoIn", { time: tt("time.minutes", { n: 1 }) })));
		assert.doesNotMatch(lastMinute.props.children, /time\.soon/);

		// Switched off: the expiry date returns and the popover says why.
		const off = line({ enabled: false, before: "5m", next: null, used: null, error: null });
		assert.equal(off.props.children, visible([
			tt("glm.reset.count", { type: tt("glm.reset.fiveHour"), count: 1 }),
			tt("glm.reset.count", { type: tt("glm.reset.week"), count: 1 }),
			tt("glm.reset.expires", { date: "2027-01-03" })
		]));
		assert.ok(off.props.text.includes("\n" + tt("glm.reset.autoOff") + "\n"));

		// The inventory is gone but a card was spent today: the line stays to say so.
		const spent = line({
			enabled: true,
			before: "5m",
			next: null,
			used: { count: 1, last: { at: now - MINUTE, kind: "five-hour" } },
			error: null
		}, { fiveHour: [], week: [] });
		assert.equal(spent.props.children, tt("glm.reset.label") + " " + tt("glm.reset.autoUsed", { n: 1 }));
		assert.equal(spent.props.text.split("\n").length, 4, "title, rule, last use, note");

		// A failure is reported with its reason; a lead this build does not know
		// is not printed as its raw key.
		const failing = line({ enabled: true, before: "3d", next: null, used: null, error: { at: now - MINUTE, message: "boom" } });
		assert.equal(failing.props.children, visible([
			tt("glm.reset.count", { type: tt("glm.reset.fiveHour"), count: 1 }),
			tt("glm.reset.count", { type: tt("glm.reset.week"), count: 1 }),
			tt("glm.reset.expires", { date: "2027-01-03" }),
			tt("glm.reset.autoFailedShort")
		]), "a failure shows on the line itself, not only in the popover");
		assert.match(failing.props.text, /glm\.reset\.autoFailed:\{"time":".+","message":"boom"\}/);
		assert.doesNotMatch(failing.props.text, /glm\.reset\.lead\./);

		// The inventory is gone and no card was used: the failure alone keeps the
		// line, so a card that expired unsung is still reported.
		const lost = line({ enabled: true, before: "5m", next: null, used: null, error: { at: now - MINUTE, message: "boom" } }, { fiveHour: [], week: [] });
		assert.equal(lost.props.children, tt("glm.reset.label") + " " + tt("glm.reset.autoFailedShort"));
		assert.equal(lost.props.text.split("\n").length, 4, "title, rule, failure, note");
	} finally {
		Date.now = realNow;
	}
	assert.equal(exports.GLM_RESET_LEADS, undefined, "the lead list is internal to the bundle");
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

test("OpenCode GO's DeepSeek peak state follows the same UTC+8 workday windows", () => {
	const exports = loadExports();
	const at = (iso) => exports.opencodeGoPeakInfo(Date.parse(iso));

	assert.equal(at("2026-11-26T08:59:00+08:00").peak, false, "08:59 is before the first window");
	assert.equal(at("2026-11-26T09:00:00+08:00").peak, true, "09:00 opens the morning window");
	assert.equal(at("2026-11-26T09:00:00+08:00").untilNextChangeMs, 180 * 60_000, "a three-hour morning window");
	assert.equal(at("2026-11-26T12:00:00+08:00").peak, false, "12:00 closes the morning window");
	assert.equal(at("2026-11-26T14:00:00+08:00").untilNextChangeMs, 240 * 60_000, "a four-hour afternoon window");
	assert.equal(at("2026-11-26T18:00:00+08:00").peak, false, "18:00 closes the DeepSeek day");
	assert.equal(at("2026-11-27T18:00:00+08:00").untilNextChangeMs, 63 * 3600_000, "Friday 18:00 → Monday 09:00");
	assert.equal(at("2026-11-28T15:00:00+08:00").peak, false, "the weekend is off-peak all day");
	assert.equal(at("2026-11-28T15:00:00+08:00").untilNextChangeMs, 42 * 3600_000, "Saturday 15:00 → Monday 09:00");

	// The weeks are Beijing time: 01:00 UTC is the 09:00 Beijing start.
	assert.equal(at("2026-11-26T01:00:00Z").peak, true);
	assert.equal(at("2026-11-26T04:00:00Z").peak, false, "04:00 UTC pauses until 06:00");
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
		assert.match(goTree, /"key":"peak"/, "the OpenCode GO inset gains the DeepSeek row");
		assert.match(goTree, /peak\.go\.window/, "it names the DeepSeek windows");
		assert.match(goTree, /peak\.now/, "Thursday 15:30 is peak for DeepSeek");
	} finally {
		Date.now = realNow;
	}
});
