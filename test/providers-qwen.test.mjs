import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsAccountKey, accountDescriptor } from "../lib/providers/accounts.js";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { readTeam } from "../lib/providers/qwen-team.js";
import { acceptsQwenKey, personalWindows, readPersonal } from "../lib/providers/qwen.js";
import { hostExtras } from "../lib/host/extra-settings.js";

test("Qwen personal parses nested gateway and CLI quota reports with no fabricated limits", () => {
	const data = { per5HourPercentage: 0, per5HourResetTime: 1800000000000, per1WeekPercentage: "51.25", per1DayPercentage: 2 };
	for (const result of [data, { data: { DataV2: { data: { data } } } }]) {
		const windows = personalWindows(result);
		assert.deepEqual(windows.map(w => [w.key, w.percent]), [["five-hour", 0], ["daily", 2], ["weekly", 51.25]]);
		assert.equal(windows[0].resetsAt, new Date(1800000000000).toISOString());
		assert.equal(windows[1].labelKey, "window.daily");
		assert.equal(windows[2].cap, undefined);
	}
	for (const bad of [{ success: false, data }, { per5HourPercentage: -1 }, { hasQuotaData: false }, {}]) {
		assert.throws(() => personalWindows(bad), /No Qwen personal quota/);
	}
});

test("personal console credential remains bound to one region and errors cannot echo secrets", async () => {
	for (const intl of [true, false]) {
		const row = await readPersonal("console:private", intl, async (url, init) => {
			assert.equal(new URL(url).hostname, intl ? "bailian-singapore-cs.alibabacloud.com" : "bailian-cs.console.aliyun.com");
			assert.equal(init.method, "POST");
			assert.equal(init.redirect, "manual");
			assert.equal(init.headers.Authorization, "Bearer private");
			const params = new URLSearchParams(init.body);
			assert.equal(params.get("region"), intl ? "ap-southeast-1" : "cn-beijing");
			assert.equal(JSON.parse(params.get("params")).Api, "zeldaHttp.apikeyMgr./tokenplan/personal/api/v2/usage");
			return Response.json({ data: { per7DayPercentage: 65, email: "private" } });
		});
		assert.equal(row.windows[0].percent, 65);
		assert.doesNotMatch(JSON.stringify(row), /private/);
	}
	let count = 0;
	await assert.rejects(readPersonal("console:private", false, async () => {
		count++;
		return new Response("private", { status: 401 });
	}), error => !/private/.test(error.message + JSON.stringify(error)));
	assert.equal(count, 1);
});

test("billing references allow edits within a plan only and reject model keys and untrusted profile names", async () => {
	const personal = "QWEN_TOKEN_PLAN_INDIVIDUAL_CN";
	const value = (vendor, ref) => ({ codex: false, claude: false, accounts: [{ vendor, ref, alias: "", enabled: true }] });
	assert.ok(hostExtras(value(personal, "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING")));
	assert.ok(hostExtras(value("GITHUB_COPILOT", "GITHUB_COPILOT_BILLING_TOKEN")));
	assert.throws(() => hostExtras(value(personal, "QWEN_TOKEN_PLAN_TEAM_CN_BILLING")));
	assert.throws(() => hostExtras(value(personal, "QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY")));
	assert.throws(() => hostExtras(value("GITHUB_COPILOT", "GITHUB_TOKEN")));
	assert.ok(acceptsAccountKey(personal, "bl:work"));
	for (const key of ["sk-sp-private", "console:sk-sp-private", "bl:../../any", "bl:--help", "bl:work;id"]) {
		assert.equal(acceptsAccountKey(personal, key), false);
		await assert.rejects(accountDescriptor({ vendor: personal }, key, 0).read(), /billing credential/);
	}
});

test("Qwen CLI credentials require a specific seat for team and forbid option injection", async () => {
	for (const region of ["CN", "INTL"]) {
		const personal = "QWEN_TOKEN_PLAN_INDIVIDUAL_" + region;
		const team = "QWEN_TOKEN_PLAN_TEAM_" + region;
		for (const key of ["bl", "bl:work", "console:token"]) {
			assert.ok(acceptsQwenKey(personal, key));
			assert.equal(acceptsQwenKey(team, key), false);
		}
		for (const key of ["bl::seat-123", "bl:work:seat-123", "seat:seat-123:id:secret"]) {
			assert.ok(acceptsQwenKey(team, key));
			assert.equal(acceptsQwenKey(personal, key), false);
		}
		for (const key of ["bl:", "bl::", "bl:work:", "bl::--help", "bl:--help:seat", "bl::x&admin", "bl::work:seat", "bl:../../any:seat"]) {
			assert.equal(acceptsQwenKey(team, key), false);
			assert.equal(acceptsQwenKey(personal, key), false);
			await assert.rejects(readTeam(key, false), { code: "invalid-credential" });
		}
	}
});

test("Qwen CLI active and named profiles verify seat and region before a scoped team read", async t => {
	const home = mkdtempSync(join(tmpdir(), "qwen-cli-"));
	const original = process.env;
	t.after(() => {
		process.env = original;
		rmSync(home, { recursive: true, force: true });
	});
	process.env = { ...original, HOME: home, USERPROFILE: home, PATH: [home, dirname(process.execPath)].join(delimiter),
		BAILIAN_BASE_URL: "https://private.invalid", ALIBABA_CLOUD_ACCESS_KEY_SECRET: "private" };
	const entry = process.platform === "win32" ? join(home, "node_modules/bailian-cli/dist/bailian.mjs") : join(home, "bl");
	mkdirSync(dirname(entry), { recursive: true });
	writeFileSync(entry, `#!/usr/bin/env node
import("node:fs").then(fs => {
	if (process.env.BAILIAN_BASE_URL || process.env.ALIBABA_CLOUD_ACCESS_KEY_SECRET) process.exit(1);
	const args = process.argv.slice(2);
	fs.appendFileSync("calls", JSON.stringify(args) + "\\n");
	const data = JSON.parse(fs.readFileSync("fixture.json"));
	console.log(JSON.stringify(args.includes("--dry-run") ? data.preview : data.result));
});
`, { mode: 0o700 });
	const fixture = (result, preview) => {
		writeFileSync(join(home, "calls"), "");
		writeFileSync(join(home, "fixture.json"), JSON.stringify({ result, preview }));
	};
	const calls = () => readFileSync(join(home, "calls"), "utf8").trim().split("\n").map(line => JSON.parse(line));
	const report = { Success: true, Data: { Items: [{ SeatId: "seat-123", AccountName: "private",
		EquityList: [{ EquityType: "CREDITS", CycleTotalValue: 100, CycleSurplusValue: 33 }] }] } };
	for (const intl of [false, true]) {
		const profile = intl ? "work" : "";
		const config = profile ? ["--config", profile] : [];
		const region = intl ? "ap-southeast-1" : "cn-beijing";
		fixture({ per1DayPercentage: 34 });
		const personal = await readPersonal(profile ? "bl:work" : "bl", intl);
		assert.equal(personal.windows[0].percent, 34);
		assert.deepEqual(calls(), [["usage", "token-plan", ...config, "--console-site", intl ? "international" : "domestic",
			"--console-region", region, "--output", "json"]]);
		const preview = { endpoint: "https://modelstudio." + region + ".aliyuncs.com/tokenplan/subscription/seat-detail?SeatId=seat-123",
			query: { SeatId: "seat-123" } };
		fixture(report, preview);
		const key = "bl:" + profile + ":seat-123";
		const row = await readTeam(key, intl);
		assert.equal(row.source, "bailian-cli");
		assert.equal(row.windows[0].remaining, 33);
		assert.doesNotMatch(JSON.stringify(row), /private|seat-123/);
		const args = ["token-plan", "list-seats", "--seat-id", "seat-123", ...config, "--output", "json"];
		assert.deepEqual(calls(), [[...args, "--dry-run"], args]);
		fixture(report, intl ? { ...preview, query: {} } : preview);
		await assert.rejects(readTeam(key, true), { code: "cli-unavailable" });
		assert.deepEqual(calls(), [[...args, "--dry-run"]]);
	}
});
