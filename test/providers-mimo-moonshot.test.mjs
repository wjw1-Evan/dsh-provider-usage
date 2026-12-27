import { test } from "node:test";
import assert from "node:assert/strict";
import {
	acceptsAccountKey, accountFamily, EXTRA_KEY_REFS, isXiaomiRef, matchesAccountReference
} from "../lib/providers/accounts.js";
import { readExtraUsage } from "../lib/providers/extra-usage.js";

async function single(vendor, key, fetchImpl) {
	const accounts = [{ vendor, alias: "LAB", enabled: true, ref: EXTRA_KEY_REFS[vendor][0] }];
	const [row] = await readExtraUsage({ codex: false, claude: false, accounts }, async () => key, { fetchImpl });
	return row;
}

test("MiMo products stay isolated across region changes, including DSH alias and ordinary key refs", () => {
	assert.equal(accountFamily("XIAOMI"), "xiaomi");
	assert.equal(accountFamily("MOONSHOT_INTL"), "moonshot");
	assert.equal(accountFamily("XIAOMI_TOKEN_PLAN_SGP"), "xiaomi-token-plan");
	assert.deepEqual(EXTRA_KEY_REFS.MOONSHOT_CN, ["MOONSHOT_CN_API_KEY", "MOONSHOT_API_KEY"]);
	assert.equal(isXiaomiRef("XIAOMI", "XIAOMI_API_KEY"), true);
	assert.equal(isXiaomiRef("XIAOMI", "XIAOMI_TOKEN_PLAN_CN_API_KEY"), false);
	assert.equal(isXiaomiRef("XIAOMI_TOKEN_PLAN_AMS", "XIAOMI_API_KEY"), false);
	assert.equal(isXiaomiRef("XIAOMI_TOKEN_PLAN_AMS", "XIAOMI_TOKEN_PLAN_CN_API_KEY"), true);
	assert.equal(isXiaomiRef("MOONSHOT_CN", "XIAOMI_API_KEY"), false);
	assert.equal(matchesAccountReference("XIAOMI_TOKEN_PLAN_SGP", "DSH_QUOTA_XIAOMI_TOKEN_PLAN_AMS_KEY_WORK"), true);
	assert.equal(matchesAccountReference("XIAOMI", "DSH_QUOTA_XIAOMI_TOKEN_PLAN_AMS_KEY_WORK"), false);
	assert.equal(matchesAccountReference("MOONSHOT_INTL", "DSH_QUOTA_MOONSHOT_CN_KEY"), true);
	assert.equal(acceptsAccountKey("XIAOMI_TOKEN_PLAN_CN", "ttp-team"), false);
});

test("MiMo returns total available, credit and frozen components without a second summation", async () => {
	const row = await single("XIAOMI", "sk-private", async (url, init) => {
		assert.equal(url, "https://api.xiaomimimo.com/v1/platform/balance");
		assert.equal(init.headers.Authorization, "Bearer sk-private");
		assert.equal(init.redirect, "manual");
		return Response.json({
			object: "balance", is_available: false,
			balance_infos: [{
				currency: "CNY", cash_balance: "100.50", gift_balance: "20.00", frozen_balance: "130.50",
				credit_limit: "30.00", credit_available: "10.00", total_available: "130.50", private: "sk-private"
			}]
		});
	});
	assert.equal(row.status, "ok");
	assert.deepEqual(row.balance, {
		amount: 130.5, currency: "CNY",
		details: { toppedUp: 100.5, granted: 20, frozen: 130.5, creditLimit: 30, creditAvailable: 10, available: false }
	});
	assert.equal(row.meta.balanceOnly, true);
	assert.doesNotMatch(JSON.stringify(row), /sk-private/);
});

test("MiMo personal Token Plan uses each fixed regional host and the real UTC billing period", async () => {
	for (const region of ["CN", "SGP", "AMS"]) {
		const row = await single("XIAOMI_TOKEN_PLAN_" + region, "tp-private", async (url, init) => {
			assert.equal(url, "https://token-plan-" + region.toLowerCase() + ".xiaomimimo.com/v1/platform/token_plan");
			assert.equal(init.headers.Authorization, "Bearer tp-private");
			assert.equal(init.redirect, "manual");
			return Response.json({
				object: "token_plan", plan_code: "pro", period: { start_at: "2026-09-21 23:59:59", end_at: "2027-09-21 23:59:59" },
				quota: { total_credits: 10000000, used_credits: 1500000, remaining_credits: 8500000 }
			});
		});
		assert.equal(row.status, "ok");
		assert.equal(row.windows.length, 1);
		const [window] = row.windows;
		assert.equal(window.key, "billing-period");
		assert.equal(window.labelKey, "window.billing-period");
		assert.equal(window.percent, 15);
		assert.equal(window.resetsAt, "2027-09-21T23:59:59.000Z");
		assert.equal(window.windowMs, 365 * 86400000);
		assert.equal(window.remaining, 8500000);
		assert.equal(window.unit, "credits");
		assert.equal(window.used, 1500000);
		assert.equal(window.cap, 10000000);
	}
});

test("Moonshot uses the account balance including vouchers, even with a negative cash component", async () => {
	for (const [region, origin, currency] of [["CN", "api.moonshot.cn", "CNY"], ["INTL", "api.moonshot.ai", "USD"]]) {
		const row = await single("MOONSHOT_" + region, "private-key", async (url, init) => {
			assert.equal(url, "https://" + origin + "/v1/users/me/balance");
			assert.equal(init.headers.Authorization, "Bearer private-key");
			assert.equal(init.redirect, "manual");
			return Response.json({ code: 0, status: true, data: { available_balance: 4.12, voucher_balance: 4.12, cash_balance: -1 } });
		});
		assert.equal(row.meta.balanceOnly, true);
		assert.deepEqual(row.balance, { amount: 4.12, currency, details: { toppedUp: -1, granted: 4.12, available: true } });
	}
});

test("wrong MiMo keys make no requests, other failures stay on one host and never reflect the response", async () => {
	const calls = [];
	const refused = async url => {
		calls.push(url);
		return Response.json({ error: "secret" }, { status: 401 });
	};
	for (const [vendor, key] of [["XIAOMI", "tp-secret"], ["XIAOMI_TOKEN_PLAN_AMS", "sk-secret"]]) {
		const row = await single(vendor, key, refused);
		assert.equal(row.code, "invalid-credential");
		assert.doesNotMatch(JSON.stringify(row), /secret/);
	}
	assert.equal(calls.length, 0);
	const row = await single("MOONSHOT_INTL", "private-key", refused);
	assert.equal(row.status, "error");
	assert.doesNotMatch(JSON.stringify(row), /secret|private-key/);
	assert.deepEqual(calls, ["https://api.moonshot.ai/v1/users/me/balance"]);
	for (const [vendor, key, body] of [
		["MOONSHOT_CN", "private-key", { code: 401, data: { available_balance: 5 } }],
		["XIAOMI", "sk-private", { balance_infos: [{ currency: "CNY", cash_balance: 3 }] }],
		["XIAOMI_TOKEN_PLAN_SGP", "tp-private", { quota: { total_credits: 0, used_credits: 1 } }]
	]) {
		assert.equal((await single(vendor, key, async () => Response.json(body))).status, "error");
	}
});
