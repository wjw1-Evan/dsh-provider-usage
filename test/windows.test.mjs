import { test } from "node:test";
import assert from "node:assert/strict";
import { panelConfig, displayLines } from "../windows/snapshot.mjs";

test("Windows panel reads configured providers only, without copying credentials or provider errors into the UI", () => {
	const config = panelConfig({ DEEPSEEK_API_KEY: "sensitive", KIMI_API_KEY: " " });
	assert.equal(config.deepseekEnabled, true);
	assert.equal(config.kimiEnabled, false);
	assert.equal(config.glmResetAutoUse, false);
	assert.ok(!JSON.stringify(config).includes("sensitive"));
	assert.match(displayLines({providers: []}), /DEEPSEEK_API_KEY/);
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
		assert.equal(empty.more.filter(row => row.kind === "key").length, 6);
		assert.deepEqual(empty.more.filter(row => row.kind === "new").map(row => row.vendor), ["OPENROUTER", "VERCEL"]);
		assert.equal(empty.more.filter(row => row.kind === "snapshot").length, 2);
		for (const [folder, file] of [[".codex", "auth.json"], [".claude", ".credentials.json"], [".commandcode", "auth.json"], ["opencode", "auth.json"]]) {
			mkdirSync(join(home, folder));
			writeFileSync(join(home, folder, file), "opaque-private-no-json");
		}
		Object.assign(env, {
			KIMI_API_KEY: "private-env", AI_GATEWAY_API_KEY: "private-vercel",
			OPENROUTER_API_KEY: "private-router", DSH_QUOTA_GLM_CN_KEY_TEAM: "private-team",
			MINIMAX_API_KEY: "  ", RANDOM_API_KEY: "private-other"
		});
		const input = { saved: [true], codex: false, claude: false, accounts: [] };
		const visible = await providerGroups(input, env);
		const keys = visible.providers.filter(row => row.kind === "key");
		assert.deepEqual(keys.map(row => row.index), [0, 1, 2, 4]);
		assert.deepEqual(keys.map(row => row.state), ["saved", "detected", "detected", "env"]);
		assert.deepEqual(visible.providers.filter(row => row.kind === "new").map(row => row.vendor), ["OPENROUTER", "VERCEL", "GLM_CN"]);
		assert.deepEqual(visible.providers.filter(row => row.kind === "snapshot").map(row => row.state), ["detected", "detected"]);
		assert.doesNotMatch(JSON.stringify(visible), /private|TEAM|auth.json|API_KEY|quota-windows-presence/);
		assert.deepEqual(panelKeys(env), { KIMI_API_KEY: "private-env" }, "detection never enrolls an additional account");
		assert.deepEqual(input, { saved: [true], codex: false, claude: false, accounts: [] });
	} finally { rmSync(home, { recursive: true, force: true }); }
});

test("Windows settings regroup saved accounts, disabled rows, snapshot switches and deletions", async () => {
	const settings = { smoke: true, accounts: [], saved: [] };
	const env = { OPENROUTER_API_KEY: "ignored-in-smoke" };
	assert.equal((await providerGroups(settings, env)).providers.length, 0);
	settings.saved[1] = true;
	settings.codex = true;
	settings.accounts.push({ vendor: "OPENROUTER", enabled: true }, { vendor: "VERCEL", enabled: false });
	const groups = await providerGroups(settings, env);
	assert.deepEqual(groups.providers, [
		{ kind: "key", index: 1, state: "saved" },
		{ kind: "account", index: 0, state: "saved" },
		{ kind: "account", index: 1, state: "off" },
		{ kind: "snapshot", index: 0, state: "enabled" }
	]);
	assert.equal(groups.more.some(row => row.kind === "new"), false);
	settings.accounts.shift();
	settings.saved[1] = false;
	settings.codex = false;
	const changed = await providerGroups(settings, env);
	assert.deepEqual(changed.providers, [{ kind: "account", index: 0, state: "off" }]);
	assert.ok(changed.more.some(row => row.vendor === "OPENROUTER"));
	assert.ok(changed.more.some(row => row.kind === "key" && row.index === 1));
	assert.ok(changed.more.some(row => row.kind === "snapshot" && row.index === 0));
});
