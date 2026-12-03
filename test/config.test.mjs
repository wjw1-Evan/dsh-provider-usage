// Config schema and normalizers: the public knobs stay backward compatible and
// every field is volatile (DSH 2.x exposes those through settings.describe).
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHost } from "./support/harness.mjs";

const host = await loadHost();

test("the exported Config schema carries every provider knob", () => {
	const dict = host.Config.dict;
	assert.ok(dict && typeof dict === "object");
	for (const key of [
		"failoverEnabled",
		"opencodeGoEnabled",
		"opencodeGoSource",
		"opencodeGoApiKeyEnv",
		"opencodeGoBaseUrl",
		"opencodeConsoleEnabled",
		"opencodeConsoleApiKeyEnv",
		"opencodeConsoleOrgId",
		"opencodeConsoleAuthFile",
		"opencodeConsoleDbFile",
		"opencodeConsoleBaseUrl",
		"commandCodeEnabled",
		"commandCodeApiKeyEnv",
		"commandCodeBaseUrl",
		"commandCodeAuthFile",
		"glmEnabled",
		"glmApiKeyEnv",
		"glmBaseUrl",
		"glmRegion",
		"cacheMs",
		"updateCheck",
		"autoUpdate",
		"autoUpdateCheckHours",
		"injectSessionHeader",
		"providerOrder"
	]) {
		assert.ok(Object.hasOwn(dict, key), `Config has ${key}`);
	}
	// Failover is zero-config: only the master switch is public; its tuning
	// stays internal, so the generic settings descriptor must not expose it.
	for (const key of [
		"failoverChain",
		"failoverSwitchAtPercent",
		"failoverCooldownMs",
		"failoverAuthCooldownMs",
		"failoverMaxAttempts",
		"failoverRequireEmptyAttempt",
		"failoverOnCodes",
		"failoverUsageAliases",
		"failoverProactive",
		"failoverUsageMaxAgeMs",
		"failoverRefreshMinIntervalMs",
		"failoverStrikeResetMs",
		"failoverBalancePolicy",
		"failoverOpencodeExtraUsage",
		"failoverProbeTtlMs"
	]) {
		assert.equal(Object.hasOwn(dict, key), false, `Config hides internal ${key}`);
	}
});

test("normalizers are closed sets with documented defaults", () => {
	assert.equal(host.normalizeOpencodeGoSource("builtin"), "builtin");
	assert.equal(host.normalizeOpencodeGoSource("bogus"), "opencode-go");
	assert.deepEqual(
		host.normalizeProviderOrder(["glm", "bogus", "opencode-go", "glm"]),
		["glm", "opencode-go", "command-code"]
	);
	assert.deepEqual(host.normalizeProviderOrder("bogus"), ["opencode-go", "command-code", "glm"]);
	assert.equal(host.normalizeGlmRegion("bigmodel"), "bigmodel");
	assert.equal(host.normalizeGlmRegion("bogus"), "auto");
});

test("the exported runtime info names the routes and command", () => {
	assert.equal(host.PROVIDER_USAGE_INFO.usageRoute, "/provider-usage/usage");
	assert.equal(host.PROVIDER_USAGE_INFO.settingsRoute, "/provider-usage/settings");
	assert.equal(host.PROVIDER_USAGE_INFO.failoverRoute, "/provider-usage/failover");
	assert.equal(host.PROVIDER_USAGE_INFO.commandName, "provider-usage");
	assert.deepEqual(host.PROVIDER_USAGE_INFO.providerIds, ["opencode-go", "command-code", "glm"]);
});
