// The failover status route and the /provider-usage failover subcommand:
// they expose the zero-config runtime state and reset it without a reload.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot, callRoute } from "./support/harness.mjs";
import { makeConfigReader, usageAliasesFromRoutes } from "../lib/host/probe.js";

async function booted() {
	return boot();
}

test("GET /provider-usage/failover exposes automatic zero-config status", async () => {
	const { routes } = await booted();
	const res = await callRoute(routes, "/provider-usage/failover");
	assert.equal(res.status, 200);
	assert.equal(res.body.ok, true);
	assert.equal(res.body.available, true);
	assert.equal(res.body.status.enabled, true);
	assert.equal(res.body.status.auto, true, "failover runs without a configured chain");
	assert.deepEqual(res.body.status.chain, [], "no route is frozen before the first request");
	assert.equal(res.body.status.next, null, "no next target before the first request");
	assert.equal(res.body.status.current, null, "no foreground request has run yet");
	assert.deepEqual(res.body.status.health, []);
	assert.equal(Object.hasOwn(res.body, "catalog"), false, "the route no longer serves an editable catalog");
});

test("the host config reader forwards failoverSyncSelection to the engine", () => {
	// The engine reads failoverSyncSelection from this object; a missing field
	// silently forced the default (true) and made the documented switch a no-op.
	assert.equal(makeConfigReader({}, { failoverSyncSelection: false })().failoverSyncSelection, false);
	assert.equal(makeConfigReader({}, {})().failoverSyncSelection, true, "the default stays on");
});

test("POST /provider-usage/failover resets health and rejects unknown actions", async () => {
	const { routes } = await booted();
	const reset = await callRoute(routes, "/provider-usage/failover", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action: "reset" })
	});
	assert.equal(reset.status, 200);
	assert.equal(reset.body.ok, true);
	assert.equal(reset.body.available, true);
	assert.equal(reset.body.status.enabled, true);

	const unknown = await callRoute(routes, "/provider-usage/failover", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ action: "explode" })
	});
	assert.equal(unknown.status, 400);
	assert.equal(unknown.body.ok, false);

	const badJson = await callRoute(routes, "/provider-usage/failover", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: "{"
	});
	assert.equal(badJson.status, 400);

	const badMethod = await callRoute(routes, "/provider-usage/failover", { method: "PUT" });
	assert.equal(badMethod.status, 405);
});

// Regression: the allowlist used to be re-normalized against the usage provider
// ids only, so a model-route provider (zai-coding-cn bills the glm plan) was
// dropped and the empty list silently allowed every provider instead.
test("GET /provider-usage/failover keeps a model-route provider in the allowlist", async () => {
	const { routes } = await boot({ config: { failoverAllowedProviders: ["zai-coding-cn"] } });
	const res = await callRoute(routes, "/provider-usage/failover");
	assert.equal(res.status, 200);
	assert.deepEqual(
		res.body.status.allowedProviders,
		["zai-coding-cn"],
		"a known model-route provider must survive the production config wiring"
	);

	const allowed = await boot({ config: { failoverAllowedProviders: [" glm "] } });
	const allowedRes = await callRoute(allowed.routes, "/provider-usage/failover");
	assert.deepEqual(allowedRes.body.status.allowedProviders, ["glm"], "usage ids are normalized and kept");

	const typo = await boot({ config: { failoverAllowedProviders: [" not-a-provider "] } });
	const typoRes = await callRoute(typo.routes, "/provider-usage/failover");
	assert.deepEqual(typoRes.body.status.allowedProviders, [], "an unknown id still falls back to every provider");
});

test("the command reports and resets failover state", async () => {
	const { commands } = await booted();
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	assert.ok(command !== undefined);

	const details = await command.handler({ rawInput: " failover " });
	assert.equal(details.kind, "success");
	assert.match(details.text, /自动切换: 已启用/);
	assert.match(details.text, /余额策略: 从不使用余额/, "the policy is named in the user's language, not as a machine value");
	assert.match(details.text, /下一个切换目标:/);
	assert.match(details.text, /暂无可用线路（首次请求后确定）/, "the target is announced as pending before the first request");
	assert.doesNotMatch(details.text, /候选|备用路由|健康状态/, "only the next target is reported");

	const reset = await command.handler({ rawInput: "failover   reset" });
	assert.equal(reset.kind, "success");
	assert.equal(reset.text, "自动切换状态已重置。");
});

test("pi-ai provider ids map to usage subscriptions by their fixed endpoint", () => {
	assert.deepEqual(usageAliasesFromRoutes([
		{ id: "my-command-code", baseURL: "https://api.commandcode.ai/provider/v1" },
		{ id: "go", baseURL: "https://opencode.ai/zen/go" },
		{ id: "my-deepseek", baseURL: "https://api.deepseek.com/v1" },
		{ id: "glm-intl", baseURL: "https://api.z.ai/api/coding/paas/v4" },
		{ id: "glm-cn", baseURL: "https://open.bigmodel.cn/api/coding/paas/v4" },
		{ id: "kimi", baseURL: "https://api.kimi.com/coding/v1" },
		{ id: "mm", baseURL: "https://api.minimax.io/v1" },
		{ id: "same", baseURL: "https://api.z.ai/api/coding/paas/v4" },
		{ id: "same", baseURL: "https://open.bigmodel.cn/api/coding/paas/v4" },
		{ id: "conflict", baseURL: "https://api.commandcode.ai/provider/v1" },
		{ id: "conflict", baseURL: "https://api.z.ai/api/coding/paas/v4" },
		{ id: "unknown", baseURL: "https://example.com/v1" },
		{ id: "no-url" },
		{ id: "", baseURL: "https://api.commandcode.ai" },
		{ id: "bad", baseURL: "not a url" }
	]), {
		"my-command-code": "command-code",
		go: "opencode-go",
		"my-deepseek": "deepseek-account",
		"glm-intl": "glm",
		"glm-cn": "glm",
		kimi: "kimi",
		mm: "minimax",
		same: "glm"
	});
});
