import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsAccountKey, accountDescriptor } from "../lib/providers/accounts.js";
import { personalWindows, readPersonal } from "../lib/providers/qwen.js";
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
