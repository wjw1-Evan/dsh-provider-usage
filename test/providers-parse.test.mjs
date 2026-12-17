// Provider adapters: pure parsers, catalogue metadata and the shared validators.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
	glmFixture,
	loadProviders,
	usagePayload
} from "./support/harness.mjs";

const providers = await loadProviders();

/** A resolver over one credential map. */
function resolver(map = {}) {
	return async (refs) => {
		for (const ref of refs) {
			if (Object.hasOwn(map, ref)) return { ref, value: map[ref] };
		}
		return null;
	};
}

/** Write an OpenCode-shaped credential database for the balance tests. */
function writeOpencodeDb(path, grants) {
	const db = new DatabaseSync(path);
	try {
		db.exec("CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT, active INTEGER, time_created INTEGER)");
		const insert = db.prepare("INSERT INTO credential (id, integration_id, value, active, time_created) VALUES (?, ?, ?, ?, ?)");
		grants.forEach((entry, index) => {
			const grant = entry.grant ?? entry;
			insert.run(`cred-${index}`, "opencode", JSON.stringify(grant), entry.active ?? 1, Date.now() + index);
		});
	} finally {
		db.close();
	}
}

/** Provider config for an OpenCode GO balance test. */
function opencodeGoConfig(consoleConfig) {
	return {
		source: "builtin",
		apiKeyEnv: "OPENCODE_GO_API_KEY",
		baseUrl: "https://opencode.ai/inference/go",
		console: { enabled: true, apiKeyEnv: "MISSING_CONSOLE_REF", ...consoleConfig }
	};
}

test("OpenCode GO normalizes the gateway's three windows", () => {
	const windows = providers.normalizeOpencodeUsage(usagePayload());
	assert.deepEqual(windows.map((window) => window.key), ["rolling", "weekly", "monthly"]);
	assert.equal(windows[0].percent, 12);
	assert.equal(windows[2].windowMs, 30 * 86400e3);
});

test("OpenCode GO accepts the flat service shape as well", () => {
	const windows = providers.normalizeOpencodeUsage({
		rolling: { status: "ok", percent: 1, resetsAt: null },
		weekly: { status: "ok", percent: 2, resetsAt: null },
		monthly: { status: "ok", percent: 3, resetsAt: null }
	});
	assert.deepEqual(windows.map((window) => window.percent), [1, 2, 3]);
});

test("OpenCode GO rejects a payload missing a window instead of inventing zeroes", () => {
	assert.throws(
		() => providers.normalizeOpencodeUsage({ usage: { rolling: { percent: 1 }, weekly: { percent: 2 } } }),
		/invalid usage payload/
	);
});

test("Command Code plan ids resolve longest-first", () => {
	assert.deepEqual(providers.commandCodePlan("individual-goat"), { id: "individual-goat", name: "GOAT", totalCredits: 70 });
	assert.deepEqual(providers.commandCodePlan("individual-go-v1"), { id: "individual-go-v1", name: "Go", totalCredits: 10 });
	assert.deepEqual(providers.commandCodePlan("individual-pro-v1"), { id: "individual-pro-v1", name: "Pro", totalCredits: 80 });
	assert.equal(providers.commandCodePlan(null), null);
});

test("GLM quota normalization maps 5-hour, weekly and MCP limits", () => {
	const windows = providers.normalizeGlmUsage(glmFixture());
	assert.deepEqual(windows.map((window) => window.key), ["five-hour", "weekly", "mcp"]);
	assert.equal(windows[0].percent, 40.5);
	assert.equal(windows[1].windowMs, 7 * 86400e3);
	assert.equal(windows[2].labelKey, "window.mcp");
	assert.equal(windows[2].used, 123, "the TIME_LIMIT used count rides on the mcp window");
	assert.equal(windows[2].cap, 1000);
	assert.equal(windows[0].resetsAt, new Date(1793371200000).toISOString());
});

test("GLM quota rejects an envelope without limits", () => {
	assert.throws(() => providers.normalizeGlmUsage({ success: true }), /no limits array/);
});

test("GLM bases and quota URLs accept a bare host or an /api base", () => {
	assert.deepEqual(providers.glmBases({ region: "zai" }), ["https://api.z.ai"]);
	assert.deepEqual(providers.glmBases({ region: "bigmodel" }), ["https://open.bigmodel.cn"]);
	assert.deepEqual(providers.glmBases({ region: "auto" }), ["https://api.z.ai", "https://open.bigmodel.cn"]);
	assert.equal(providers.glmQuotaUrl("https://api.z.ai"), "https://api.z.ai/api/monitor/usage/quota/limit");
	assert.equal(providers.glmQuotaUrl("https://api.z.ai/api/"), "https://api.z.ai/api/monitor/usage/quota/limit");
});

test("GLM base kinds tell the international and China versions apart", () => {
	assert.equal(providers.glmBaseKind("https://api.z.ai"), "zai");
	assert.equal(providers.glmBaseKind("https://open.bigmodel.cn/"), "bigmodel");
	assert.equal(providers.glmBaseKind("https://glm.example.test"), "custom");
});

test("GLM endpoint and model-route kinds name the Code Plan version", () => {
	assert.equal(providers.glmEndpointKind("https://api.z.ai"), "zai");
	assert.equal(providers.glmEndpointKind("https://open.bigmodel.cn/api/anthropic"), "bigmodel");
	assert.equal(providers.glmEndpointKind("bigmodel.cn"), "bigmodel");
	assert.equal(providers.glmEndpointKind("https://glm.example.test/api"), null);
	assert.equal(providers.glmEndpointKind(""), null);

	assert.equal(providers.glmRouteKind("zai", ""), "zai");
	assert.equal(providers.glmRouteKind("zai-coding-cn", ""), "bigmodel");
	assert.equal(providers.glmRouteKind("custom", "https://api.z.ai/api/coding/paas/v4"), "zai");
	assert.equal(providers.glmRouteKind("zai", "https://open.bigmodel.cn/api/coding/paas/v4"), "bigmodel", "an explicit base URL wins over the route name");
	assert.equal(providers.glmRouteKind("my-glm", ""), null);
});

test("GLM credential names imply a version only when unambiguous", () => {
	assert.equal(providers.glmCredentialKind("ZAI_CODING_CN_API_KEY"), "bigmodel");
	assert.equal(providers.glmCredentialKind("BIGMODEL_API_KEY"), "bigmodel");
	assert.equal(providers.glmCredentialKind("ZHIPU_API_KEY"), "bigmodel");
	assert.equal(providers.glmCredentialKind("ZAI_API_KEY"), "zai");
	assert.equal(providers.glmCredentialKind("GLM_API_KEY"), null);
	assert.equal(providers.glmCredentialKind(""), null);
});

test("a GLM region hint reorders the auto probes and needs a matching route", () => {
	assert.deepEqual(providers.glmBases({ region: "auto", regionHint: "bigmodel" }), ["https://open.bigmodel.cn", "https://api.z.ai"]);
	assert.deepEqual(providers.glmBases({ region: "auto", regionHint: "zai" }), ["https://api.z.ai", "https://open.bigmodel.cn"]);
	assert.deepEqual(providers.glmBases({ region: "zai", regionHint: "bigmodel" }), ["https://api.z.ai"], "a pinned version ignores the hint");
	assert.deepEqual(providers.glmBases({ region: "auto", regionHint: "bogus" }), ["https://api.z.ai", "https://open.bigmodel.cn"]);

	const routes = [
		{ id: "zai-coding-cn", apiKeyEnv: "ZAI_CODING_CN_API_KEY" },
		{ id: "zai", apiKeyEnv: "ZAI_API_KEY" }
	];
	assert.deepEqual(providers.glmRegionHint(routes, "ZAI_CODING_CN_API_KEY"), { kind: "bigmodel", source: "route:zai-coding-cn" });
	assert.deepEqual(providers.glmRegionHint(routes, "ZAI_API_KEY"), { kind: "zai", source: "route:zai" });
	assert.deepEqual(
		providers.glmRegionHint([{ id: "zai", apiKeyEnv: "ZAI_API_KEY" }], "ZAI_CODING_CN_API_KEY"),
		{ kind: "bigmodel", source: "credential" },
		"another plan's route must not decide the version, so the credential name does"
	);
	assert.deepEqual(
		providers.glmRegionHint([{ id: "proxy", apiKeyEnv: "MY_CN_KEY", baseURL: "https://open.bigmodel.cn/api/anthropic" }], "MY_CN_KEY"),
		{ kind: "bigmodel", source: "route:proxy" }
	);
	assert.equal(providers.glmRegionHint(routes, ""), null, "two routes and no credential say nothing");
	assert.equal(providers.glmRegionHint([], "GLM_API_KEY"), null, "GLM_API_KEY is ambiguous");
	assert.match(providers.glmRouteSignature(routes), /zai-coding-cn:ZAI_CODING_CN_API_KEY:.*:bigmodel/);
});

// ── transient vs actionable failures ───────────────────────────────────────
// A network blip must not become an error card in the widget: the host serves
// the last good read for transient failures. These tests pin the boundary.

test("isTransientProviderError separates a transport hiccup from a setup failure", () => {
	const transient = [
		new providers.ProviderError("network-error", "Command Code /alpha/whoami: fetch failed"),
		new providers.ProviderError("http-error", "Command Code /alpha/usage/summary 503: boom", { httpStatus: 503 }),
		new providers.ProviderError("http-error", "Command Code 429: slow down", { httpStatus: 429 }),
		new providers.ProviderError("http-error", "Command Code 408: timeout", { httpStatus: 408 }),
		// The OpenCode console client reports the status as `status`.
		{ name: "ConsoleError", code: "http-error", status: 503 },
		new providers.ProviderError("read-failed", "the service did not answer in time", { transient: true })
	];
	for (const error of transient) {
		assert.equal(providers.isTransientProviderError(error), true, error.message);
	}
	const actionable = [
		new providers.ProviderError("no-credential", "Command Code: no API key"),
		new providers.ProviderError("http-error", "Command Code 401: bad key", { httpStatus: 401 }),
		new providers.ProviderError("http-error", "Command Code 403: forbidden", { httpStatus: 403 }),
		new providers.ProviderError("invalid-response", "invalid usage payload"),
		// No status means "could not classify": fail safe towards showing the
		// error rather than hiding a rejected key behind stale numbers.
		new providers.ProviderError("http-error", "wrapped without its status"),
		new Error("boom"),
		null
	];
	for (const error of actionable) {
		assert.equal(providers.isTransientProviderError(error), false, String(error));
	}
});

test("GLM duplicate limits keep the base window labels and time bars", () => {
	const windows = providers.normalizeGlmUsage({
		limits: [
			{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 10, nextResetTime: 1793371200000 },
			{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 20, nextResetTime: 1793371200000 }
		]
	});
	assert.deepEqual(windows.map((window) => window.key), ["five-hour", "five-hour-2"]);
	assert.equal(windows[1].labelKey, "window.five-hour", "the suffixed window keeps the 5-hour label");
	assert.equal(windows[1].hintKey, "window.five-hour.hint");
	assert.equal(windows[1].windowMs, 5 * 3600e3, "and its time bar length");
});

test("GLM credit-based plans map CREDIT_LIMIT windows by unit", () => {
	const windows = providers.normalizeGlmUsage({
		limits: [
			{ type: "CREDIT_LIMIT", unit: 3, percentage: 36, nextResetTime: 1795664385124 },
			{ type: "CREDIT_LIMIT", unit: 6, percentage: 57, nextResetTime: 1796108039979 }
		]
	});
	assert.deepEqual(windows.map((window) => window.key), ["five-hour", "weekly"], "credit windows keep their names");
	assert.equal(windows[0].labelKey, "window.five-hour");
	assert.equal(windows[0].windowMs, 5 * 3600e3, "the 5-hour time bar comes back");
	assert.equal(windows[1].labelKey, "window.weekly");
	assert.equal(windows[1].windowMs, 7 * 86400e3);
	assert.equal(windows[0].note, undefined, "the raw vendor type no longer leaks into the label");
	assert.equal(windows[0].percent, 36);
	assert.equal(windows[1].percent, 57);
});

test("GLM accepts string percentages and derives a missing MCP percentage from used/cap", () => {
	const windows = providers.normalizeGlmUsage({
		limits: [
			{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: "12.5" },
			{ type: "TIME_LIMIT", currentValue: "250", usage: "1000" }
		]
	});
	assert.equal(windows[0].percent, 12.5);
	const mcp = windows.find((window) => window.key === "mcp");
	assert.equal(mcp.percent, 25, "used/cap is the same relation when percentage is absent");
	assert.equal(mcp.used, 250);
	assert.equal(mcp.cap, 1000);
});

test("epoch timestamps survive a string serialization", () => {
	assert.equal(providers.toIso("1794070179518"), new Date(1794070179518).toISOString());
	assert.equal(providers.toIso(1794070179518), new Date(1794070179518).toISOString());
	assert.equal(providers.toIso("2026-11-08T00:00:00.000Z"), "2026-11-08T00:00:00.000Z");
	assert.equal(providers.toIso("not a date"), null);
	assert.equal(providers.toIso(0), null);
});

test("numeric strings count as finite numbers", () => {
	assert.equal(providers.finiteNumber("12.5"), 12.5);
	assert.equal(providers.finiteNumber(""), null);
	assert.equal(providers.finiteNumber("   "), null);
	assert.equal(providers.finiteNumber("abc"), null);
	assert.equal(providers.finiteNumber(Number.NaN), null);
	assert.equal(providers.finiteNumber(0), 0);
});

test("withTimeout abandons a provider read that never settles", async () => {
	await assert.rejects(
		providers.withTimeout(new Promise(() => {}), 20, "service read timed out"),
		(error) => {
			assert.equal(error.name, "ProviderError");
			assert.equal(error.code, "read-failed");
			assert.match(error.message, /timed out/);
			return true;
		}
	);
	assert.equal(await providers.withTimeout(Promise.resolve("ok"), 50, "unused"), "ok");
	assert.equal(await providers.withTimeout("plain", 50, "unused"), "plain");
});

// ── Security audit regressions (audits/2026-12-04-security-audit.md, "providers") ──

test("P-M1 toIso returns null for a date it cannot represent instead of throwing", () => {
	assert.equal(providers.toIso(1e20), null, "beyond the ±8.64e15 ms Date range");
	assert.equal(providers.toIso("99999999999999999999"), null, "a numeric string beyond the range");
	assert.equal(providers.toIso(new Date(Number.NaN)), null);
	assert.equal(providers.toIso(Number.POSITIVE_INFINITY), null);
	assert.equal(providers.toIso(-1), null, "before the epoch");
	assert.equal(providers.toIso(8.64e15), "+275760-09-13T00:00:00.000Z", "the boundary itself is representable");
	assert.equal(providers.makeWindow("five-hour", 10, { resetsAt: 1e20 }).resetsAt, null, "the window is still built");
});

test("P-L5 isValidApiKeyEnvName and isValidBaseUrl are the pure validators the settings reuse", () => {
	for (const valid of ["OPENCODE_GO_API_KEY", "_private", "A_1", "z"]) assert.equal(providers.isValidApiKeyEnvName(valid), true, valid);
	for (const invalid of ["1a", "with space", "with-dash", "dotted.name", "", "   ", null, undefined, 42]) {
		assert.equal(providers.isValidApiKeyEnvName(invalid), false, String(invalid));
	}
	for (const valid of [
		"https://opencode.ai/inference/go", "https://opencode.ai/inference/go/", "http://localhost:4096", "http://127.0.0.1:8080/api",
		"http://[::1]:8080/x", "HTTPS://OPENCODE.AI", " https://glm.example/// ", "http://localhost"
	]) {
		assert.equal(providers.isValidBaseUrl(valid), true, valid);
	}
	for (const invalid of [
		"http://opencode.ai", "http://127.0.0.2", "http://192.168.1.5", "https://user:pw@opencode.ai", "https://opencode.ai?x=1",
		"https://opencode.ai#frag", "https://opencode.ai/zen?go", "ftp://opencode.ai", "javascript:alert(1)", "file:///etc/passwd",
		"not a url", "https://opencode.ai/zen go", "https ://opencode.ai", "", "   ", null, 42
	]) {
		assert.equal(providers.isValidBaseUrl(invalid), false, String(invalid));
	}
});
