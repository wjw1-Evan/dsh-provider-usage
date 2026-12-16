// Config schema and normalizers: the public knobs stay backward compatible and
// every field is volatile (DSH 2.x exposes those through settings.describe).
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHost } from "./support/harness.mjs";
import { unwrap } from "../lib/host/common.js";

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
		"glmResetAutoUse",
		"glmResetAutoUseBefore",
		"kimiEnabled",
		"kimiApiKeyEnv",
		"kimiBaseUrl",
		"kimiRegion",
		"minimaxEnabled",
		"minimaxApiKeyEnv",
		"minimaxBaseUrl",
		"minimaxRegion",
		"cacheMs",
		"updateCheck",
		"injectSessionHeader",
		"providerOrder",
		"failoverAllowedProviders"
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
		"failoverRetrySameRoute",
		"failoverRetryDelayMs",
		"failoverRetryMaxDelayMs",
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
		["glm", "opencode-go", "command-code", "kimi", "minimax"]
	);
	assert.deepEqual(host.normalizeProviderOrder("bogus"), ["opencode-go", "command-code", "glm", "kimi", "minimax"]);
	assert.equal(host.normalizeGlmRegion("bigmodel"), "bigmodel");
	assert.equal(host.normalizeGlmRegion("bogus"), "auto");
	assert.equal(host.normalizeKimiRegion("intl"), "intl");
	assert.equal(host.normalizeKimiRegion("cn"), "cn");
	assert.equal(host.normalizeKimiRegion("zai"), "auto", "another vendor's version is not a Kimi region");
	assert.equal(host.normalizeMinimaxRegion("cn"), "cn");
	assert.equal(host.normalizeMinimaxRegion(undefined), "auto");
	assert.deepEqual([...host.KIMI_REGIONS], ["auto", "intl", "cn", "custom"]);
	assert.deepEqual([...host.MINIMAX_REGIONS], ["auto", "intl", "cn", "custom"]);
	assert.equal(host.normalizeGlmResetAutoUseBefore("24h"), "24h");
	assert.equal(host.normalizeGlmResetAutoUseBefore("5m"), "5m");
	assert.equal(host.normalizeGlmResetAutoUseBefore("30m"), "5m", "an unknown lead is the five-minute default");
	assert.equal(host.normalizeGlmResetAutoUseBefore(undefined), "5m");
	assert.deepEqual([...host.GLM_RESET_AUTO_USE_LEADS], ["5m", "1h", "6h", "24h", "72h"]);
});

test("the reset-card switch is on by default and its lead is five minutes", () => {
	const resolved = host.Config({});
	assert.equal(unwrap(resolved.glmResetAutoUse), true);
	assert.equal(unwrap(resolved.glmResetAutoUseBefore), "5m");
	// The schema itself refuses a lead outside the set, before the normalizer.
	assert.throws(() => host.Config({ glmResetAutoUseBefore: "bogus" }), /expected "5m" \| "1h" \| "6h" \| "24h" \| "72h"/);
});

test("the exported runtime info names the routes and command", () => {
	assert.equal(host.PROVIDER_USAGE_INFO.usageRoute, "/provider-usage/usage");
	assert.equal(host.PROVIDER_USAGE_INFO.settingsRoute, "/provider-usage/settings");
	assert.equal(host.PROVIDER_USAGE_INFO.failoverRoute, "/provider-usage/failover");
	assert.equal(host.PROVIDER_USAGE_INFO.commandName, "provider-usage");
	assert.deepEqual(host.PROVIDER_USAGE_INFO.providerIds, ["opencode-go", "command-code", "glm", "kimi", "minimax"]);
});

test("the two new providers are on by default with their documented regions", () => {
	// A fresh profile shows every provider; each one that has no key yet says so
	// on its own card until it is configured or switched off.
	const resolved = host.Config({});
	for (const key of ["kimiEnabled", "minimaxEnabled", "kimiRegion", "minimaxRegion", "kimiApiKeyEnv", "minimaxApiKeyEnv"]) {
		assert.equal(unwrap(resolved[key]), { kimiEnabled: true, minimaxEnabled: true, kimiRegion: "auto", minimaxRegion: "auto", kimiApiKeyEnv: "KIMI_API_KEY", minimaxApiKeyEnv: "MINIMAX_API_KEY" }[key], key);
	}
	assert.throws(() => host.Config({ kimiRegion: "zai" }), /expected "auto" \| "intl" \| "cn" \| "custom"/);
});
