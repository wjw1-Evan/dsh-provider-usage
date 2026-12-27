import { test } from "node:test";
import assert from "node:assert/strict";
import { panelConfig, displayLines } from "../windows/snapshot.mjs";

test("Windows panel reads configured providers only, without copying credentials or provider errors into the UI", () => {
	const config = panelConfig({ DEEPSEEK_API_KEY: "sensitive", KIMI_API_KEY: " " });
	assert.equal(config.deepseekEnabled, true);
	assert.equal(config.kimiEnabled, false);
	assert.equal(config.glmResetAutoUse, false);
	assert.ok(!JSON.stringify(config).includes("sensitive"));
	assert.match(displayLines({providers: []}), /Settings/);
	assert.doesNotMatch(displayLines({providers: []}), /API_KEY/);
	const text = displayLines({providers: [
		{name:"DeepSeek", balance:{currency:"CNY", amount:42}, account:"sensitive"},
		{name:"GO", windows:[{key:"weekly", percent:43.33}]},
		{name:"Kimi", status:"error", error:"sensitive"}
	]});
	assert.match(text, /CNY  42.00/);
	assert.match(text, /weekly   43.3% used/);
	assert.doesNotMatch(text, /sensitive/);
});

import { panelKeys } from "../windows/snapshot.mjs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("Windows keys prefer saved provider credentials and discard unrelated variables", () => {
	const env = { DEEPSEEK_API_KEY: "legacy", KIMI_API_KEY: "kimi", PATH: "unrelated" };
	assert.deepEqual(panelKeys(env, { DEEPSEEK_API_KEY: " saved ", UNRELATED: "x" }), {
		DEEPSEEK_API_KEY: "saved", KIMI_API_KEY: "kimi"
	});
	assert.equal(panelKeys(env).DEEPSEEK_API_KEY, "legacy");
});

test("Windows panel shows local reset times and translated quota windows", () => {
	const model = { providers: [{ name: "Kimi", windows: [
		{ key: "weekly", percent: 84.9, resetsAt: "2026-12-27T23:59:00Z" },
		{ key: "monthly", percent: 1, resetsAt: "invalid" }
	] }] };
	assert.match(displayLines(model), /Resets  .+:/);
	assert.match(displayLines(model, true), /每周   已用 84.9%\n  重置时间  .+:/);
	assert.doesNotMatch(displayLines(model, true), /invalid|Invalid Date/);
});

test("Windows smoke mode ignores real environment and malformed pipe data stays private", () => {
	const args = [fileURLToPath(new URL("../windows/snapshot.mjs", import.meta.url)), "--pipe"];
	const options = { encoding: "utf8", env: { ...process.env, DEEPSEEK_API_KEY: "unrelated" } };
	const first = spawnSync(process.execPath, args, { ...options, input: "\uFEFF" + JSON.stringify({ smoke: true, zh: true }) });
	assert.equal(first.status, 0);
	assert.match(first.stdout, /密钥/);
	const bad = spawnSync(process.execPath, args, { ...options, input: "sensitive" });
	assert.equal(bad.status, 1);
	assert.doesNotMatch(bad.stdout + bad.stderr, /sensitive/);
});

import { windowsExtraUsage } from "../windows/snapshot.mjs";
import { ACCOUNT_VENDORS } from "../lib/providers/accounts.js";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Windows named accounts bind each credential to one vendor, region and alias", async () => {
	const ref = "DSH_QUOTA_OPENROUTER_KEY_WORK";
	const primary = { vendor: "OPENROUTER", alias: "WORK", ref, enabled: true };
	const other = { vendor: "VERCEL", alias: "", ref: "DSH_QUOTA_VERCEL_KEY", enabled: true };
	const settings = { accounts: [primary, other], credentials: { [ref]: "red", [other.ref]: "blue" } };
	const seen = new Map();
	const rows = await windowsExtraUsage(settings, { fetchImpl: async (url, options) => {
		seen.set(new URL(url).hostname, options.headers.Authorization);
		return Response.json({ balance: 3, data: { total_credits: 10, total_usage: 1 } });
	} });
	assert.equal(seen.get("openrouter.ai"), "Bearer red");
	assert.equal(seen.get("ai-gateway.vercel.sh"), "Bearer blue");
	assert.deepEqual(rows.map(row => row.balance.amount), [9, 3]);
	assert.match(displayLines({ providers: rows }), /WORK/);
	assert.doesNotMatch(displayLines({ providers: rows }), /Bearer|red|blue/);
	await assert.rejects(windowsExtraUsage({ ...settings, accounts: [{ ...primary, ref: other.ref }] }), /mismatch/);
	await assert.rejects(windowsExtraUsage({ ...settings, accounts: [primary, primary] }), /Duplicate/);
	assert.deepEqual(await windowsExtraUsage({ ...settings, accounts: [{ ...primary, enabled: false }] }), []);
});

test("Windows local snapshot switches are opt-in, independent and offline", async () => {
	const home = mkdtempSync(join(tmpdir(), "quota-windows-"));
	try {
		const options = { env: { CODEX_HOME: home, DSH_PROVIDER_USAGE_HOME: home } };
		assert.deepEqual(await windowsExtraUsage({}, options), []);
		const rows = await windowsExtraUsage({ codex: true, claude: true }, options);
		assert.deepEqual(rows.map(row => row.id), ["codex-local", "claude-local"]);
		assert.match(displayLines({ providers: rows }, true), /本地快照/);
		assert.deepEqual((await windowsExtraUsage({ claude: true }, options)).map(row => row.id), ["claude-local"]);
	} finally { rmSync(home, { recursive: true, force: true }); }
});

test("Windows Credential Manager supports all online account providers", () => {
	const source = readFileSync(new URL("../windows/CredentialStore.cs", import.meta.url), "utf8");
	const vendors = source.match(/string\[\] Vendors = \{([^}]+)\}/)[1].match(/[A-Z_]+/g);
	assert.deepEqual(vendors.sort(), [...ACCOUNT_VENDORS].sort());
});

import { providerGroups } from "../windows/providers.mjs";
import { mkdirSync, writeFileSync } from "node:fs";

test("Windows settings separate detected and saved providers from setup without activating them", async () => {
	const home = mkdtempSync(join(tmpdir(), "quota-windows-presence-"));
	try {
		const env = { USERPROFILE: home, HOME: home, DSH_PROVIDER_USAGE_HOME: home, XDG_DATA_HOME: home };
		const empty = await providerGroups({}, env);
		assert.deepEqual(empty.providers, []);
		assert.deepEqual(new Set(empty.more.filter(row => row.kind === "provider").map(row => row.vendor)), new Set([
			"DEEPSEEK", "OPENROUTER", "VERCEL", "COMMAND_CODE", "OPENCODE_GO", "GLM_CN", "KIMI_CN", "MINIMAX_CN",
			"XIAOMI", "XIAOMI_TOKEN_PLAN_CN", "MOONSHOT_CN",
			"QWEN_TOKEN_PLAN_TEAM_CN", "QWEN_TOKEN_PLAN_INDIVIDUAL_CN", "GITHUB_COPILOT"
		]));
		assert.equal(empty.more.filter(row => row.kind === "snapshot").length, 2);
		for (const [folder, file] of [[".codex", "auth.json"], [".claude", ".credentials.json"], [".commandcode", "auth.json"], ["opencode", "auth.json"]]) {
			mkdirSync(join(home, folder));
			writeFileSync(join(home, folder, file), "opaque-private-no-json");
		}
		Object.assign(env, {
			KIMI_API_KEY: "private-env", AI_GATEWAY_API_KEY: "private-vercel",
			OPENROUTER_API_KEY: "private-router", DSH_QUOTA_GLM_CN_KEY_RESEARCH: "private-team",
			MINIMAX_API_KEY: "  ", RANDOM_API_KEY: "private-other"
		});
		// Credential Manager passes existing saved and environment slots as
		// ordinary rows, not their secret values or reference names.
		const input = { codex: false, claude: false, accounts: [
			{ vendor: "DEEPSEEK", enabled: true }, { vendor: "KIMI_INTL", enabled: true }
		] };
		const original = structuredClone(input);
		const visible = await providerGroups(input, env);
		const vendors = visible.providers.filter(row => row.kind === "provider");
		assert.deepEqual(vendors.filter(row => row.state === "saved").map(row => row.vendor), ["DEEPSEEK", "KIMI_INTL"]);
		assert.deepEqual(vendors.filter(row => row.state === "detected").map(row => row.vendor),
			["OPENROUTER", "VERCEL", "COMMAND_CODE", "OPENCODE_GO", "GLM_CN"]);
		assert.deepEqual(visible.providers.filter(row => row.kind === "snapshot").map(row => row.state), ["detected", "detected"]);
		assert.doesNotMatch(JSON.stringify(visible), /private|RESEARCH|auth.json|API_KEY|quota-windows-presence/);
		assert.deepEqual(panelKeys(env), { KIMI_API_KEY: "private-env" }, "detection never enrolls an additional account");
		assert.deepEqual(input, original);
	} finally { rmSync(home, { recursive: true, force: true }); }
});

test("Windows settings regroup saved accounts, disabled rows, snapshot switches and deletions", async () => {
	const settings = { smoke: true, accounts: [] };
	const env = { OPENROUTER_API_KEY: "ignored-in-smoke" };
	assert.equal((await providerGroups(settings, env)).providers.length, 0);
	settings.codex = true;
	settings.accounts.push({ vendor: "OPENROUTER", enabled: true }, { vendor: "VERCEL", enabled: false });
	const groups = await providerGroups(settings, env);
	assert.deepEqual(groups.providers, [
		{ kind: "provider", vendor: "OPENROUTER", state: "saved", count: 1, active: 1 },
		{ kind: "provider", vendor: "VERCEL", state: "off", count: 1, active: 0 },
		{ kind: "snapshot", index: 0, state: "enabled" }
	]);
	assert.equal(groups.more.some(row => row.vendor === "OPENROUTER" || row.vendor === "VERCEL"), false);
	settings.accounts.shift();
	settings.codex = false;
	const changed = await providerGroups(settings, env);
	assert.deepEqual(changed.providers, [{ kind: "provider", vendor: "VERCEL", state: "off", count: 1, active: 0 }]);
	assert.ok(changed.more.some(row => row.vendor === "OPENROUTER"));
	assert.ok(changed.more.some(row => row.kind === "snapshot" && row.index === 0));
});

test("Windows uses one account entry per vendor across regions, legacy defaults and named credentials", async () => {
	const accounts = ACCOUNT_VENDORS.map(vendor => ({ vendor, enabled: true }));
	accounts.push({ vendor: "KIMI_INTL", enabled: false }, { vendor: "DEEPSEEK", enabled: true });
	const { providers, more } = await providerGroups({ smoke: true, accounts });
	assert.equal(providers.length, 14);
	assert.ok(providers.every(row => row.kind === "provider"));
	assert.ok(more.every(row => row.kind === "snapshot"));
	assert.deepEqual(providers.find(row => row.vendor.startsWith("KIMI")), {
		kind: "provider", vendor: "KIMI_CN", state: "saved", count: 3, active: 2
	});
	assert.equal(providers.find(row => row.vendor === "DEEPSEEK").count, 2);
	const panel = readFileSync(new URL("../windows/panel.ps1", import.meta.url), "utf8");
	assert.doesNotMatch(panel, /Edit-Keys|\$refs = @|\$names = @/);
	assert.match(panel, /'provider' \{ Edit-Accounts/);
});

test("disabled legacy environment rows cannot be reactivated by the Windows worker", () => {
	const args = [fileURLToPath(new URL("../windows/snapshot.mjs", import.meta.url)), "--pipe"];
	const output = spawnSync(process.execPath, args, {
		env: { ...process.env, KIMI_API_KEY: "blocked-env" }, timeout: 5000,
		input: JSON.stringify({ extra: { legacy: {}, accounts: [] } }), encoding: "utf8"
	});
	assert.equal(output.status, 0);
	assert.match(output.stdout, /Settings/);
	assert.doesNotMatch(output.stdout + output.stderr, /Kimi|blocked-env/);
});

import { createUsageCollector } from "../desktop/lib/usage.mjs";
import { primaryLabels } from "../windows/snapshot.mjs";

test("Windows default accounts route edited regions to the chosen host and label aliases without exposing credentials", async () => {
	const env = { KIMI_API_KEY: "synthetic-k", MINIMAX_API_KEY: "synthetic-m", ZAI_API_KEY: "synthetic-g" };
	for (const [region, hosts] of [
		["CN", ["api.kimi.com", "api.minimaxi.com", "open.bigmodel.cn"]],
		["INTL", ["api.kimi.ai", "api.minimax.io", "api.z.ai"]]
	]) {
		const profiles = {
			KIMI_API_KEY: { vendor: "KIMI_" + region, alias: "HOME", automatic: false },
			MINIMAX_API_KEY: { vendor: "MINIMAX_" + region, alias: "WORK", automatic: false },
			ZAI_API_KEY: { vendor: "GLM_" + region, alias: "TEAM", automatic: false }
		};
		const config = panelConfig(env, profiles);
		const calls = new Set();
		const collector = createUsageCollector({ getConfig: () => config, env, fetchImpl: async url => {
			calls.add(new URL(url).hostname);
			return Response.json({}, { status: 401 });
		} });
		const rows = primaryLabels((await collector.collect(false)).providers, profiles);
		assert.deepEqual(calls, new Set(hosts));
		const display = displayLines({ providers: rows });
		for (const profile of Object.values(profiles)) assert.ok(display.includes(region + " · " + profile.alias));
		assert.doesNotMatch(display, /synthetic/);
	}
	const automatic = { KIMI_API_KEY: { vendor: "KIMI_INTL", alias: "TRAVEL", automatic: true } };
	assert.equal(panelConfig(env, automatic).kimiRegion, "auto");
	assert.throws(() => panelConfig(env, { KIMI_API_KEY: { ...automatic.KIMI_API_KEY, vendor: "GLM_CN" } }));
});

test("Windows credentials roll back failed migrations and import missing providers once at startup", t => {
	const shell = process.platform === "win32" ? "powershell.exe" : "pwsh";
	const script = fileURLToPath(new URL("./windows-credentials.ps1", import.meta.url));
	const child = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-File", script], { encoding: "utf8", timeout: 30000 });
	if (child.error?.code === "ENOENT" && process.platform !== "win32") return t.skip("Requires PowerShell");
	assert.equal(child.status, 0, child.stderr || child.error?.message);
});

test("Windows imported gateway accounts use their own keys and removed providers stay in setup", async () => {
	const extra = {
		profiles: {
			OPENROUTER_API_KEY: { vendor: "OPENROUTER", automatic: false, alias: "WORK" },
			AI_GATEWAY_API_KEY: { vendor: "VERCEL", automatic: false, alias: "" }
		},
		legacy: { OPENROUTER_API_KEY: "synthetic-router", AI_GATEWAY_API_KEY: "synthetic-gateway" }
	};
	const requests = new Map();
	const rows = await windowsExtraUsage(extra, { fetchImpl: async (url, init) => {
		requests.set(new URL(url).hostname, init.headers.Authorization);
		return Response.json({ balance: 3, data: { total_credits: 10, total_usage: 1 } });
	} });
	assert.equal(requests.get("openrouter.ai"), "Bearer synthetic-router");
	assert.equal(requests.get("ai-gateway.vercel.sh"), "Bearer synthetic-gateway");
	assert.deepEqual(rows.map(row => row.id), ["openrouter:WORK", "vercel"]);
	assert.doesNotMatch(displayLines({ providers: rows }), /synthetic/);
	const { providers, more } = await providerGroups({ removed: ["OPENROUTER"] }, extra.legacy);
	assert.ok(more.some(row => row.vendor === "OPENROUTER"));
	assert.ok(providers.some(row => row.vendor === "VERCEL"));
	extra.profiles.OPENROUTER_API_KEY.vendor = "VERCEL";
	await assert.rejects(windowsExtraUsage(extra), /Invalid default provider/);
});

test("Windows separates MiMo from Token Plan and keeps regions together without restoring removed families", async () => {
	const env = {
		XIAOMI_API_KEY: "sk-private", XIAOMI_TOKEN_PLAN_SGP_API_KEY: "tp-private",
		MOONSHOT_INTL_API_KEY: "private-moon"
	};
	const detected = await providerGroups({}, env);
	for (const vendor of ["XIAOMI", "XIAOMI_TOKEN_PLAN_SGP", "MOONSHOT_INTL"]) {
		assert.ok(detected.providers.some(row => row.vendor === vendor && row.state === "detected"));
	}
	assert.doesNotMatch(JSON.stringify(detected), /private|API_KEY/);
	const { providers, more } = await providerGroups({
		removed: ["MOONSHOT"],
		accounts: [{ vendor: "XIAOMI_TOKEN_PLAN_AMS", enabled: false }, { vendor: "XIAOMI_TOKEN_PLAN_CN", enabled: true }]
	}, env);
	assert.ok(more.some(row => row.vendor === "MOONSHOT_CN"));
	assert.deepEqual(providers.find(row => row.vendor.startsWith("XIAOMI_TOKEN_PLAN")), {
		kind: "provider", vendor: "XIAOMI_TOKEN_PLAN_AMS", state: "saved", count: 2, active: 1
	});
});

test("Windows displays vendor-reported balance details and billing credits independently", () => {
	const providers = [
		{ name: "MiMo", balance: { currency: "CNY", amount: 3, details: { frozen: 1.5, creditLimit: 100, creditAvailable: 25 } } },
		{ name: "Moonshot", balance: { currency: "CNY", amount: 4, details: { toppedUp: 3, granted: 1 } } },
		{ name: "Token Plan", windows: [{ key: "billing-period", unit: "credits", used: 22, cap: 100, remaining: 78, percent: 22 }] }
	];
	const zh = displayLines({ providers }, true);
	assert.match(zh, /MiMo\nCNY  3\.00\n  冻结  CNY 1\.50/);
	assert.match(zh, /充值  CNY 3\.00\n  赠送  CNY 1\.00/);
	assert.match(zh, /计费周期   已用 22%\n  22 \/ 100 积分\n  剩余 78 积分/);
	assert.match(displayLines({ providers }), /Billing period   22% used\n  22 \/ 100 credits\n  Remaining 78 credits/);
});

test("Windows binds all MiMo and Moonshot slots to their own hosts after region edits", async () => {
	const extra = { legacy: {}, profiles: {} };
	const entries = [
		["XIAOMI", "sk-wallet", "api.xiaomimimo.com"],
		["XIAOMI_TOKEN_PLAN_CN", "tp-cn", "token-plan-cn.xiaomimimo.com"],
		["XIAOMI_TOKEN_PLAN_SGP", "tp-sgp", "token-plan-sgp.xiaomimimo.com"],
		["XIAOMI_TOKEN_PLAN_AMS", "tp-ams", "token-plan-ams.xiaomimimo.com"],
		["MOONSHOT_CN", "moon-cn", "api.moonshot.cn"],
		["MOONSHOT_INTL", "moon-intl", "api.moonshot.ai"]
	];
	for (const [vendor, key] of entries) {
		const ref = vendor + "_API_KEY";
		extra.profiles[ref] = { vendor, alias: "", automatic: false };
		extra.legacy[ref] = key;
	}
	const calls = new Map();
	const options = { fetchImpl: async (url, init) => {
		const host = new URL(url).hostname;
		calls.set(host, init.headers.Authorization);
		if (host === "api.xiaomimimo.com") return Response.json({
			object: "balance", is_available: true, balance_infos: [{ currency: "CNY", total_available: "2.55", frozen_balance: "1.25" }]
		});
		if (host.startsWith("token-plan-")) return Response.json({
			object: "token_plan", period: { start_at: "2026-09-21 23:59:59", end_at: "2027-09-21 23:59:59" },
			quota: { total_credits: 100, used_credits: 25, remaining_credits: 75 }
		});
		return Response.json({ code: 0, status: true, data: { available_balance: 20, cash_balance: -1, voucher_balance: 20 } });
	} };
	const result = await windowsExtraUsage(extra, options);
	for (const [, key, host] of entries) assert.equal(calls.get(host), "Bearer " + key);
	const text = displayLines({ providers: result }, true);
	assert.match(text, /CNY  2\.55\n  冻结  CNY 1\.25/);
	assert.match(text, /计费周期   已用 25%\n  25 \/ 100 积分\n  剩余 75 积分\n  重置时间/);
	assert.match(text, /USD  20\.00\n  充值  USD -1\.00\n  赠送  USD 20\.00/);
	assert.doesNotMatch(text, /sk-wallet|tp-sgp|moon-intl/);
	calls.clear();
	delete extra.profiles.XIAOMI_TOKEN_PLAN_CN_API_KEY;
	const profile = extra.profiles.XIAOMI_TOKEN_PLAN_AMS_API_KEY;
	profile.vendor = "XIAOMI_TOKEN_PLAN_CN";
	profile.alias = "WORK";
	await windowsExtraUsage(extra, options);
	assert.equal(calls.get("token-plan-cn.xiaomimimo.com"), "Bearer tp-ams");
	assert.ok(!calls.has("token-plan-ams.xiaomimimo.com"));
	const ref = "DSH_QUOTA_XIAOMI_TOKEN_PLAN_AMS_KEY_OFFICE";
	extra.accounts = [{ vendor: "XIAOMI_TOKEN_PLAN_AMS", alias: "OFFICE", ref, enabled: true }];
	extra.credentials = { [ref]: "tp-office" };
	const combined = await windowsExtraUsage(extra, options);
	assert.ok(combined.some(row => row.name.includes("OFFICE")));
	assert.equal(calls.get("token-plan-ams.xiaomimimo.com"), "Bearer tp-office");
	profile.vendor = "XIAOMI";
	await assert.rejects(windowsExtraUsage(extra, options), /Invalid default provider/);
});

test("Windows displays Copilot usage without inventing a quota or forwarding billing text", () => {
	for (const [used, unit, expected] of [[37.5, "credits", "37.5 积分"], [0, "requests", "0 次请求"]]) {
		const meta = { usageOnly: true, used, unit, period: "2026-12", user: "sensitive" };
		const providers = [{ name: "GitHub Copilot", status: "ok", balance: null, windows: [], meta }];
		assert.equal(displayLines({ providers }, true), "GitHub Copilot\n2026-12  已用 " + expected);
		assert.equal(displayLines({ providers }), "GitHub Copilot\n2026-12  Used " + used + " " + unit);
		meta.period = "sensitive";
		assert.doesNotMatch(displayLines({ providers }), /sensitive|%/);
		meta.used = NaN;
		assert.match(displayLines({ providers }), /No reading available/);
	}
});

test("Windows Copilot billing uses the explicit token, and disabled imports never use other GitHub credentials", async () => {
	const ref = "GITHUB_COPILOT_BILLING_TOKEN";
	const profiles = { [ref]: { vendor: "GITHUB_COPILOT", alias: "DEV", automatic: false } };
	const legacy = { [ref]: "github_pat_synthetic", GITHUB_TOKEN: "unrelated" };
	const calls = [];
	const options = { fetchImpl: async (url, init) => {
		const target = new URL(url);
		calls.push([target.origin, target.pathname, new Headers(init.headers).get("authorization")]);
		if (target.pathname === "/user") return Response.json({ login: "octocat" });
		return Response.json({ user: "octocat", usageItems: [
			{ product: "Copilot AI Credits", sku: "AI Credit", unitType: "ai-credits", grossQuantity: 37.5 }
		] });
	} };
	const providers = await windowsExtraUsage({ profiles, legacy }, options);
	assert.deepEqual(calls, [
		["https://api.github.com", "/user", "Bearer github_pat_synthetic"],
		["https://api.github.com", "/users/octocat/settings/billing/ai_credit/usage", "Bearer github_pat_synthetic"]
	]);
	const text = displayLines({ providers });
	assert.match(text, /DEV/);
	assert.match(text, /\d{4}-\d{2}  Used 37.5 credits/);
	assert.doesNotMatch(text, /%|octocat|synthetic|unrelated/);
	assert.deepEqual(await windowsExtraUsage({ profiles: {}, legacy }, options), []);
	assert.equal(calls.length, 2);
});

test("Windows settings group the two Qwen regions by plan and ignore implicit GitHub login", async () => {
	const env = {
		QWEN_TOKEN_PLAN_TEAM_CN_BILLING: "seat:seat-123:Demo:cn", QWEN_TOKEN_PLAN_TEAM_INTL_BILLING: "seat:seat-123:Demo:intl",
		QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING: "console:personal", GITHUB_TOKEN: "private", GH_TOKEN: "private"
	};
	const detected = await providerGroups({}, env);
	assert.ok(detected.providers.some(row => row.vendor === "QWEN_TOKEN_PLAN_TEAM_CN"));
	assert.ok(detected.providers.some(row => row.vendor === "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL"));
	assert.ok(detected.more.some(row => row.vendor === "GITHUB_COPILOT"));
	env.GITHUB_COPILOT_BILLING_TOKEN = "github_pat_synthetic";
	const grouped = await providerGroups({
		accounts: [{ vendor: "QWEN_TOKEN_PLAN_TEAM_CN", enabled: true }, { vendor: "QWEN_TOKEN_PLAN_TEAM_INTL", enabled: false }],
		removed: ["QWEN_TOKEN_PLAN_INDIVIDUAL"]
	}, env);
	assert.ok(grouped.providers.some(row => row.vendor === "GITHUB_COPILOT"));
	assert.ok(grouped.providers.some(row => row.vendor === "QWEN_TOKEN_PLAN_TEAM_CN" && row.count === 2 && row.active === 1));
	assert.ok(grouped.more.some(row => row.vendor.startsWith("QWEN_TOKEN_PLAN_INDIVIDUAL_")));
	assert.doesNotMatch(JSON.stringify(grouped), /private|synthetic|sk-|API_KEY/);
});

test("Windows Qwen individual credentials only reach the selected console and never display tokens", async () => {
	const profiles = {};
	const legacy = {};
	for (const region of ["CN", "INTL"]) {
		const vendor = "QWEN_TOKEN_PLAN_INDIVIDUAL_" + region;
		profiles[vendor + "_BILLING"] = { vendor, alias: "", automatic: false };
		legacy[vendor + "_BILLING"] = "console:synthetic-" + region;
	}
	const calls = new Map();
	const providers = await windowsExtraUsage({ profiles, legacy }, { fetchImpl: async (target, init) => {
		const url = new URL(target);
		calls.set(url.hostname, [init.method, url.pathname, new Headers(init.headers).get("authorization")]);
		return Response.json({ data: { per5HourPercentage: 12, per1DayPercentage: 17, per1WeekPercentage: 35 } });
	} });
	for (const [region, host] of [["CN", "bailian-cs.console.aliyun.com"], ["INTL", "bailian-singapore-cs.alibabacloud.com"]]) {
		assert.deepEqual(calls.get(host), ["POST", "/cli/api.json", "Bearer synthetic-" + region]);
	}
	const reading = displayLines({ providers }, true);
	assert.equal(reading.match(/已用 12%/g)?.length, 2);
	assert.equal(reading.match(/每日   已用 17%/g)?.length, 2);
	assert.equal(reading.match(/已用 35%/g)?.length, 2);
	assert.doesNotMatch(reading, /synthetic|console:/);
	profiles.QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING.vendor = "QWEN_TOKEN_PLAN_TEAM_CN";
	await assert.rejects(windowsExtraUsage({ profiles, legacy }), /Invalid default provider/);
});

test("Windows Qwen team seats use the official regional billing endpoint", async () => {
	const profiles = {};
	const legacy = {};
	for (const region of ["CN", "INTL"]) {
		const vendor = "QWEN_TOKEN_PLAN_TEAM_" + region;
		profiles[vendor + "_BILLING"] = { vendor, alias: "", automatic: false };
		legacy[vendor + "_BILLING"] = "seat:seat-123:Demo:synthetic";
	}
	const calls = new Map();
	const providers = await windowsExtraUsage({ profiles, legacy }, { fetchImpl: async (target, init) => {
		const url = new URL(target);
		calls.set(url.hostname, [init?.method ?? "GET", url.pathname]);
		return Response.json({
			Success: true, Data: { Items: [{ SeatId: "seat-123", EquityList: [{ EquityType: "CREDITS", CycleTotalValue: 100, CycleSurplusValue: 33 }] }] }
		});
	} });
	for (const host of ["modelstudio.cn-beijing.aliyuncs.com", "modelstudio.ap-southeast-1.aliyuncs.com"]) {
		assert.deepEqual(calls.get(host), ["GET", "/tokenplan/subscription/seat-detail"]);
	}
	const reading = displayLines({ providers }, true);
	assert.equal(reading.match(/已用 67%/g)?.length, 2);
	assert.doesNotMatch(reading, /synthetic|seat-123|Demo/);
});

test("Windows distinguishes Copilot CLI entitlement from a local billing budget", async () => {
	const ref = "GITHUB_COPILOT_BILLING_TOKEN";
	const profiles = { [ref]: { vendor: "GITHUB_COPILOT", alias: "DEV", automatic: false } };
	const legacy = { [ref]: "github_pat_synthetic|credits=1000" };
	const headers = [];
	const providers = await windowsExtraUsage({ profiles, legacy }, { fetchImpl: async (target, init) => {
		headers.push(new Headers(init.headers).get("authorization"));
		if (new URL(target).pathname === "/user") return Response.json({ login: "octocat" });
		return Response.json({ usageItems: [{ product: "Copilot", unitType: "ai-credits", grossQuantity: 250 }] });
	} });
	assert.deepEqual(headers, ["Bearer github_pat_synthetic", "Bearer github_pat_synthetic"]);
	const text = displayLines({ providers }, true);
	assert.match(text, /自定义月预算   已用 25%\n  250 \/ 1000 积分\n  剩余 750 积分/);
	assert.match(displayLines({ providers }), /Custom monthly budget/);
	assert.doesNotMatch(text, /高级请求|synthetic|octocat/);
	const cli = { providers: [{ name: "GitHub Copilot", windows: [
		{ key: "copilot-premium", percent: 40, used: 120, cap: 300, remaining: 180, unit: "requests" }
	] }] };
	assert.match(displayLines(cli), /Premium requests   40% used\n  120 \/ 300 requests\n  Remaining 180 requests/);
	assert.match(displayLines(cli, true), /高级请求/);
	assert.doesNotMatch(displayLines(cli, true), /月预算/);
});

test("Windows preserves wallet details alongside quotas and shows snapshot timestamps in local time", async () => {
	const vendor = "MINIMAX_CN";
	const ref = "DSH_QUOTA_MINIMAX_CN_KEY_WORK";
	const options = { accounts: [{ vendor, alias: "WORK", ref, enabled: true }], credentials: { [ref]: "sk-api-synthetic" } };
	const calls = [];
	const wallets = await windowsExtraUsage(options, { fetchImpl: async url => {
		calls.push(url);
		return Response.json({ base_resp: { status_code: 0 }, available_amount: "-1", voucher_balance: "2.50" });
	} });
	assert.deepEqual(calls, ["https://api.minimax.cn/account/query_balance"]);
	assert.match(displayLines({ providers: wallets }, true), /CNY  -1\.00\n  赠送  CNY 2\.50/);
	const snapshotAt = "2026-12-27T23:59:00Z";
	const clock = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(Date.parse(snapshotAt));
	const providers = [
		{ name: "GLM", balance: { currency: "CNY", amount: 12, details: { toppedUp: 10, granted: 2 } }, windows: [{ key: "weekly", percent: 16 }] },
		{ name: "Claude Code · Snapshot 12-27 23:59 UTC", source: "local-snapshot", meta: { snapshotAt }, windows: [{ key: "weekly", percent: 5 }] }
	];
	const result = displayLines({ providers });
	assert.match(result, /CNY  12\.00\n  Paid balance  CNY 10\.00\n  Promotional balance  CNY 2\.00\nweekly   16% used/);
	assert.ok(result.includes("Claude Code · Snapshot " + clock));
	assert.equal(result.match(/Snapshot/g)?.length, 1);
});
