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
