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
