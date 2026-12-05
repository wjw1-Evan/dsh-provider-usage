// Provider adapters: canonical shapes, vendor quirks and fallback paths.
// Every test uses the hermetic wire from support/harness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	commandCodeFixture,
	glmCreditFixture,
	glmFixture,
	glmResetFixture,
	glmUsageDetailFixture,
	installWire,
	jsonResponse,
	loadProviders,
	usagePayload,
	usageService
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

test("readGlm asks the hinted Code Plan host first and records why", async () => {
	const wire = installWire({ glm: { zai: glmFixture(), bigmodel: glmFixture() } });
	const asked = [];
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_CODING_CN_API_KEY", region: "auto" },
		resolveCredential: resolver({ ZAI_CODING_CN_API_KEY: "sk-cn" }),
		regionHint: async (ref) => {
			asked.push(ref);
			return { kind: "bigmodel", source: "route:zai-coding-cn" };
		}
	});

	const quotaCalls = wire.requests.filter((request) => request.url.includes("/monitor/usage/quota/limit"));
	assert.equal(quotaCalls.length, 1, "the first answering host ends the read");
	assert.match(quotaCalls[0].url, /open\.bigmodel\.cn/, "the China host is asked first");
	assert.deepEqual(asked, ["ZAI_CODING_CN_API_KEY"], "the hint sees the credential actually used");
	assert.equal(result.meta.region, "https://open.bigmodel.cn");
	assert.equal(result.meta.regionKind, "bigmodel");
	assert.equal(result.meta.regionHint, "bigmodel");
	assert.equal(result.meta.regionHintFrom, "route:zai-coding-cn");
});

test("readGlm leaves a pinned region alone and survives a broken hint", async () => {
	const wire = installWire({ glm: { zai: glmFixture(), bigmodel: glmFixture() } });
	let asked = false;
	const pinned = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		regionHint: async () => {
			asked = true;
			return { kind: "bigmodel", source: "route:zai-coding-cn" };
		}
	});
	assert.equal(asked, false, "a pinned version never reads the model routes");
	assert.equal(pinned.meta.regionKind, "zai");
	assert.equal("regionHint" in pinned.meta, false);

	const broken = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		regionHint: async () => { throw new Error("loader unavailable"); }
	});
	assert.equal(broken.meta.regionKind, "zai", "the default probe order still answers");
	assert.ok(wire.requests.length > 0);
});

test("readGlm reads the host-ordered credential when both GLM keys exist", async () => {
	const wire = installWire({ glm: { zai: glmFixture(), bigmodel: glmFixture() } });
	const both = { ZAI_API_KEY: "sk-intl", ZAI_CODING_CN_API_KEY: "sk-cn" };

	// The host orders the refs from the configured GLM model route: the China
	// key answers first even though the schema default is ZAI_API_KEY.
	const china = await providers.readGlm({
		config: { region: "auto" },
		refs: ["ZAI_CODING_CN_API_KEY", "ZAI_API_KEY"],
		resolveCredential: resolver(both),
		regionHint: async (ref) => (ref === "ZAI_CODING_CN_API_KEY" ? { kind: "bigmodel", source: "route:zai-coding-cn" } : null)
	});
	assert.equal(china.account.ref, "ZAI_CODING_CN_API_KEY");
	assert.equal(china.meta.regionKind, "bigmodel");

	// The international route flips the same machine to the Z.ai key.
	const international = await providers.readGlm({
		config: { region: "auto" },
		refs: ["ZAI_API_KEY", "ZAI_CODING_CN_API_KEY"],
		resolveCredential: resolver(both)
	});
	assert.equal(international.account.ref, "ZAI_API_KEY");
	assert.equal(international.meta.regionKind, "zai");
	assert.ok(wire.requests.length > 0);
});

test("readGlm exposes credit pools, seven-day stats, subscription details and reset cards", async () => {
	installWire({ glm: { zai: glmCreditFixture(), bigmodel: null }, glmReset: glmResetFixture() });
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});

	const fiveHour = result.windows.find((window) => window.key === "five-hour");
	assert.equal(fiveHour.percent, 0);
	assert.equal(fiveHour.used, 0, "the credit window carries the absolute used amount");
	assert.equal(fiveHour.cap, 12000);
	assert.equal(fiveHour.remaining, 12000, "and the absolute remainder");
	assert.equal(fiveHour.unit, "credits");

	const weekly = result.windows.find((window) => window.key === "weekly");
	assert.equal(weekly.percent, 100);
	assert.equal(weekly.used, 60001);
	assert.equal(weekly.cap, 60000);
	assert.equal(weekly.remaining, 0);
	assert.equal(weekly.unit, "credits");

	assert.equal(result.meta.usage.cacheHitRate, 98.5, "the monitor cache hit rate is a percentage");
	assert.equal(result.meta.usage.offPeakUsageRate, 75);
	assert.equal(result.meta.usage.totalTokens, 300000);
	assert.deepEqual(result.meta.usage.models, [
		{ model: "GLM-5.4", tokensUsed: 200000, credits: 8000, share: 66.66666666666666 },
		{ model: "GLM-5.3-Flash", tokensUsed: 100000, credits: 4000, share: 33.33333333333333 }
	]);
	assert.deepEqual(result.meta.subscription, {
		productName: "GLM Coding Pro",
		billingCycle: "monthly",
		nextRenewTime: "2026-12-25",
		autoRenew: false,
		status: "VALID"
	});
	// Only the card the server still marks available survives; the expired
	// five-hour card from the fixture is dropped.
	assert.deepEqual(result.meta.resetCards, {
		fiveHour: [],
		week: [{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-01-03 23:59:59" }]
	});
});

test("readGlm carries the MCP per-tool breakdown", async () => {
	installWire({
		glm: {
			zai: glmFixture({
				limits: [{
					type: "TIME_LIMIT",
					percentage: 12.3,
					currentValue: 123,
					usage: 1000,
					usageDetails: [
						{ modelCode: "search-prime", displayName: "联网搜索", usage: 2 },
						{ modelCode: "web-reader", usage: 1 }
					]
				}]
			}),
			bigmodel: null
		}
	});
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});

	const mcp = result.windows.find((window) => window.key === "mcp");
	assert.equal(mcp.used, 123);
	assert.equal(mcp.cap, 1000);
	assert.deepEqual(mcp.details, [
		{ name: "联网搜索", usage: 2 },
		{ name: "web-reader", usage: 1 }
	]);
});

test("GLM quota survives a failing monitor and subscription plane", async () => {
	installWire({ glm: { zai: glmFixture(), bigmodel: null }, glmMonitor: null });
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});

	assert.equal(result.status, "ok");
	assert.equal(result.meta.regionKind, "zai");
	assert.equal(result.meta.usage, undefined);
	assert.equal(result.meta.subscription, undefined);
	assert.equal(result.meta.resetCards, undefined, "an absent reset endpoint leaves no trace");
	assert.ok(result.windows.length > 0, "the quota itself still renders");
});

test("readGlm keeps only available reset cards, earliest expiry first, and asks for personal cards", async () => {
	const wire = installWire({
		glm: { zai: glmCreditFixture(), bigmodel: null },
		glmReset: glmResetFixture({
			fiveHourResets: [
				{ recordId: 3, grantType: "DIRECT", expireTime: "2026-12-20 10:00:00", available: true },
				{ recordId: 2, grantType: "DIRECT", expireTime: "2026-12-10 10:00:00", available: true },
				{ recordId: 1, grantType: "DIRECT", expireTime: "2026-12-01 10:00:00", available: false },
				{ recordId: 4, grantType: "DIRECT", available: true }
			],
			weekResets: [
				{ recordId: 9, grantType: "GLOBAL", expireTime: "2026-11-01 10:00:00", available: false }
			]
		})
	});
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});

	assert.deepEqual(result.meta.resetCards, {
		fiveHour: [
			{ recordId: 2, grantType: "DIRECT", expireTime: "2026-12-10 10:00:00" },
			{ recordId: 3, grantType: "DIRECT", expireTime: "2026-12-20 10:00:00" }
		],
		week: []
	});
	const call = wire.requests.find((request) => request.url.includes("/api/biz/customer-package-reset/list"));
	assert.ok(call, "the reset inventory is read from the answered host");
	assert.ok(call.url.includes("targetType=PERSONAL"), "personal cards are the documented shape");
	assert.equal(call.headers.get("authorization"), "sk-glm", "the reset read sends the raw token too");
});

test("readGlm hides an empty or unusable reset inventory", async () => {
	installWire({
		glm: { zai: glmFixture(), bigmodel: null },
		glmReset: {
			code: 200,
			success: true,
			data: { fiveHourResets: [], weekResets: [{ recordId: 1, grantType: "GLOBAL", expireTime: "2026-11-01 10:00:00", available: false }] }
		}
	});
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.resetCards, undefined, "no usable card means no inventory to render");
});

test("readCommandCode derives the monthly, 5-hour and weekly windows", async () => {
	installWire({ commandCode: commandCodeFixture() });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY", baseUrl: "https://api.commandcode.ai" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});

	assert.equal(result.id, "command-code");
	assert.equal(result.account.name, "Evan");
	assert.equal(result.plan.name, "GOAT");
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly", "monthly"]);
	const monthly = result.windows.find((window) => window.key === "monthly");
	// 35.0602549663 plan credits of a 70-credit GOAT plan: purchased/free
	// credits are excluded from the plan bar even though totalCost (37.616)
	// includes them.
	assert.equal(Math.round(monthly.percent * 100) / 100, 50.09);
	assert.equal(result.meta.monthly.planUsed, 35.0602549663);
	assert.equal(result.meta.monthly.cap, 70);
	assert.equal(result.meta.monthly.used, 37.6160132923, "meta.used keeps the whole billing-period spend");
	assert.equal(monthly.resetsAt, "2026-11-30T16:48:56.000Z");
	assert.equal(monthly.tokensUsed, 1977073179, "the billing-period token count rides on the monthly window");
	const fiveHour = result.windows.find((window) => window.key === "five-hour");
	assert.equal("tokensUsed" in fiveHour, false, "no vendor reports 5h tokens; the field stays absent");
	assert.equal(fiveHour.used, 0, "the 5h window carries its absolute credit usage");
	assert.equal(fiveHour.cap, 14, "and its credit cap");
	assert.equal(fiveHour.unit, "credits", "the pair is labeled as credits, not tokens");
	const weekly = result.windows.find((window) => window.key === "weekly");
	assert.equal(weekly.percent, 100);
	assert.equal(weekly.status, "exceeded");
	assert.equal(weekly.used, 35.0812761796);
	assert.equal(weekly.cap, 35);
	assert.equal(weekly.unit, "credits");
	assert.equal(weekly.resetsAt, new Date(1794070179518).toISOString());
	assert.deepEqual(result.meta.period, {
		start: "2026-10-31T16:48:56.000Z",
		end: "2026-11-30T16:48:56.000Z"
	});
	assert.equal(result.meta.monthly.purchased, 7.444241674);
	assert.equal(result.balance.labelKey, "balance.extra");
	assert.equal(result.balance.amount, 7.444241674);
	assert.equal(result.balance.currency, "USD");
	assert.deepEqual(result.balance.details, { purchased: 7.444241674, free: 0 });
});

test("readCommandCode falls back to tokensIn + tokensOut when the summary omits totalTokens", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			summary: { ...fixture.summary, totalTokens: undefined, totalTokensIn: 1000, totalTokensOut: 2000 }
		}
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	const monthly = result.windows.find((body) => body.key === "monthly");
	assert.equal(monthly.tokensUsed, 3000, "in + out fills in for a missing combined field");
});

test("readCommandCode fails loudly without a credential or auth file", async () => {
	installWire({});
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY", baseUrl: "https://api.commandcode.ai", authFile: "/nonexistent/auth.json" },
			resolveCredential: resolver({})
		}),
		(error) => error.code === "no-credential"
	);
});

test("a Command Code 200 success:false envelope is reported as the vendor's error", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			credits: { success: false, error: { message: "rate limited, retry later" } }
		}
	});
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.match(error.message, /rate limited, retry later/, "the interface-level reason is not swallowed");
			return true;
		}
	);
});

test("a failed subscription still scopes the month to the summary's own period", async () => {
	installWire({ commandCodeFail: "/alpha/billing/subscriptions" });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	const monthly = result.windows.find((window) => window.key === "monthly");
	// No plan id (the subscription is the only source), so the plan-scoped
	// spend + remaining pair drives the bar: 35.0603 / (35.0603 + 34.9187).
	assert.equal(Math.round(monthly.percent * 100) / 100, 50.1);
	assert.equal(result.meta.monthly.planUsed, 35.0602549663);
	assert.equal(result.meta.monthly.cap, 69.9789787867);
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

test("a Command Code read that only failed on the wire is marked transient", async () => {
	installWire({ commandCodeFail: "/alpha/", commandCodeFailError: new Error("fetch failed") });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "read-failed");
			assert.equal(error.transient, true, "the host may fall back to the last good read");
			assert.match(error.message, /fetch failed/);
			return true;
		}
	);
});

test("a rejected Command Code key is not transient", async () => {
	installWire({ commandCodeFail: "/alpha/", commandCodeFailStatus: 401 });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.notEqual(error.transient, true, "a setup failure must reach the user");
			assert.match(error.message, /401/);
			return true;
		}
	);
});

test("a transient partial Command Code failure stays out of meta.errors", async () => {
	// whoami failing on the wire leaves the quota windows intact: the read is
	// still usable, so no amber dot, no "fetch failed" in the tooltip.
	installWire({ commandCodeFail: "/alpha/whoami", commandCodeFailError: new Error("fetch failed") });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.ok(result.windows.length > 0);
	assert.deepEqual(result.meta.errors, []);
});

test("a rejected partial Command Code call is still reported", async () => {
	installWire({ commandCodeFail: "/alpha/whoami", commandCodeFailStatus: 403 });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.errors.length, 1);
	assert.match(result.meta.errors[0], /alpha\/whoami/);
});

test("a revoked OpenCode GO key stays actionable (the wrapper keeps its status)", async () => {
	installWire({ opencodeStatus: 401 });
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.code, "http-error");
			assert.equal(error.httpStatus, 401, "opencodeGoFailure must not drop the vendor's status");
			assert.notEqual(error.transient, true, "a revoked key must not hide behind stale numbers");
			return true;
		}
	);
});

test("an account without the OpenCode GO subscription is its own setup state, without fallback noise", async () => {
	installWire({
		opencode: {
			type: "error",
			error: { type: "EntitlementError", message: "OpenCode Go subscription required." }
		},
		opencodeStatus: 403
	});
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.code, "no-subscription", "the entitlement refusal is not a generic HTTP error");
			assert.equal(error.httpStatus, 403, "the vendor's status still travels for diagnostics");
			assert.match(error.message, /subscription/i);
			assert.doesNotMatch(error.message, /EntitlementError|"type":"error"/, "the raw JSON envelope stays out of the user-facing line");
			assert.notEqual(error.transient, true, "a missing subscription cannot be papered over with stale numbers");
			return true;
		}
	);
});

test("a rejected OpenCode GO key keeps its status even when the integration is also missing", async () => {
	installWire({ opencodeStatus: 401 });
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "opencode-go", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.code, "http-error");
			assert.match(error.message, /dsh-opencode-go: not-installed/, "the fallback note still explains a plain HTTP failure");
			assert.equal(error.fallback.reason, "not-installed");
			return true;
		}
	);
});

test("a rejected GLM probe is not transient, a wire failure never forwards the token, and an all-offline read is transient", async () => {
	// A single rejected probe: the setup is wrong, whatever the last answer was.
	const unauthorized = async () => jsonResponse({ error: "unauthorized" }, 401);
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
			fetchImpl: unauthorized
		}),
		(error) => {
			assert.equal(error.code, "http-error");
			assert.notEqual(error.transient, true);
			return true;
		}
	);

	// Mixed: z.ai is offline and bigmodel would reject the token. The wire
	// failure ends the probe: the token is never forwarded to the next host
	// (P-L7), so the read only ever saw an unanswered request and is transient.
	const probed = [];
	const mixed = async (url) => {
		probed.push(String(url));
		if (String(url).includes("z.ai")) throw new Error("fetch failed");
		return jsonResponse({ error: "unauthorized" }, 401);
	};
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
			fetchImpl: mixed
		}),
		(error) => {
			assert.equal(error.code, "network-error");
			assert.equal(error.transient, true, "a wire failure is only ever transient");
			assert.deepEqual(probed.filter((url) => url.includes("bigmodel")), [], "the token is not forwarded after a wire failure");
			assert.deepEqual(error.meta.attempts.map((attempt) => attempt.kind), ["zai"]);
			return true;
		}
	);

	// Every probe offline: transient, so the host may serve the last good read.
	const offline = async () => { throw new Error("fetch failed"); };
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
			fetchImpl: offline
		}),
		(error) => {
			assert.equal(error.transient, true);
			return true;
		}
	);
});

test("a balance request that only failed on the wire is not shown as an error", async () => {
	installWire({ consoleError: new Error("fetch failed") });
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	assert.equal(result.status, "ok");
	assert.equal(result.balance, null);
	assert.equal(result.meta.balanceError, undefined, "a wire failure is not an error to display");
	assert.equal(result.meta.balanceTransient, true, "the host knows to keep the previous balance");
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 56, "the quota is untouched");
});

test("a rejected console session still reports its setup state", async () => {
	installWire({ console: null });
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});
	assert.equal(result.balance, null);
	assert.equal(result.meta.balanceSetup, "expired", "a 403 stays a fixable setup state");
	assert.match(result.meta.balanceError, /403/);
	assert.equal(result.meta.balanceTransient, undefined);
});

test("a credits response that is empty is not transient", async () => {
	// The call answered, it just had nothing usable: an error card is right.
	installWire({ commandCode: { ...commandCodeFixture(), credits: { credits: {} } } });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.notEqual(error.transient, true);
			return true;
		}
	);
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

test("a Command Code credits failure names the cause instead of a generic empty response", async () => {
	installWire({ commandCodeFail: "/alpha/billing/credits" });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.match(error.message, /no usable quota windows/);
			assert.match(error.message, /alpha\/billing\/credits 500/, "the underlying 500 is part of the message");
			assert.match(error.meta.balanceError, /^Command Code balance: .*credits/, "the header badge can explain the missing balance");
			return true;
		}
	);
});

test("a Command Code credits response without top-up pools reports no balance", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			credits: { credits: { monthlyCredits: 34.9 }, windowLimits: fixture.credits.windowLimits }
		}
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.ok(result.windows.length > 0, "the quota windows still render");
	assert.equal(result.balance, null);
	assert.equal(result.meta.balanceMissing, true);
	assert.equal(result.meta.balanceError, undefined);
});

test("readGlm falls back from z.ai to bigmodel in auto mode and sends the raw token", async () => {
	const wire = installWire({ glm: { zai: { success: false, msg: "当前用户不存在coding plan" }, bigmodel: glmFixture() } });
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});

	assert.equal(result.id, "glm");
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly", "mcp"]);
	assert.match(result.source, /^credential:/);
	assert.equal(result.meta.region, "https://open.bigmodel.cn");
	assert.equal(result.meta.regionKind, "bigmodel", "the answered version travels with the payload");
	const request = wire.requests.find((entry) => entry.url.includes("open.bigmodel.cn"));
	assert.equal(request.headers.get("authorization"), "sk-glm", "GLM expects the raw token, not a Bearer scheme");
});

test("readGlm requires a base URL for the custom region", async () => {
	installWire({});
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "custom" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
		}),
		(error) => error.code === "no-endpoint"
	);
});

test("readGlm surfaces an account-level failure when every region rejects it", async () => {
	installWire({ glm: { zai: { success: false, msg: "no plan" }, bigmodel: { success: false, msg: "still no plan" } } });
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
		}),
		(error) => error.code === "api-error" && /no plan/.test(error.message)
	);
});

test("readGlm names both GLM versions when neither has a Coding Plan", async () => {
	const msg = "当前用户不存在coding plan";
	installWire({ glm: { zai: { success: false, msg }, bigmodel: { success: false, msg } } });
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "auto", locale: "zh" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
		}),
		(error) => {
			assert.equal(error.code, "api-error");
			assert.match(error.message, /国际版和国内版都返回/);
			assert.match(error.message, new RegExp(msg));
			assert.equal(error.meta.attempts.length, 2, "each probed version is recorded");
			assert.deepEqual(error.meta.attempts.map((attempt) => attempt.kind), ["zai", "bigmodel"]);
			return true;
		}
	);
});

test("readGlm lists each version's own answer in English when they differ", async () => {
	installWire({ glm: { zai: { success: false, msg: "invalid token" }, bigmodel: { success: false, msg: "no plan" } } });
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "auto", locale: "en" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
		}),
		(error) => /international \(api\.z\.ai\): invalid token/.test(error.message)
			&& /China \(open\.bigmodel\.cn\): no plan/.test(error.message)
			&& /GLM Code Plan: international/.test(error.message)
	);
});

test("readOpencodeGo uses the built-in endpoint with a resolved credential", async () => {
	const wire = installWire({ opencode: usagePayload({ monthly: { status: "ok", percent: 42, resetsAt: null } }) });
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	assert.equal(result.source, "builtin");
	assert.equal(result.requested, "builtin");
	assert.equal(result.fallback, null);
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 42);
	const call = wire.requests.find((request) => request.url.includes("/v1/usage"));
	assert.equal(call.headers.get("authorization"), "Bearer sk-go");
});

test("readOpencodeGo prefers the dsh-opencode-go service and skips the gateway", async () => {
	const wire = installWire({});
	const service = usageService(() => usagePayload({ monthly: { status: "ok", percent: 73, resetsAt: null } }));
	const result = await providers.readOpencodeGo({
		config: { source: "opencode-go", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		service,
		entry: {
			found: true,
			enabled: true,
			account: { ref: "OPENCODE_API_KEY", id: "legacy:OPENCODE_API_KEY", name: "mekki" },
			ref: "OPENCODE_API_KEY"
		}
	});

	assert.equal(result.source, "opencode-go");
	assert.equal(result.account.name, "mekki");
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 73);
	assert.equal(wire.requests.filter((request) => request.url.includes("/v1/usage")).length, 0);
});

test("the dsh-opencode-go service path also labels the monthly window with tokens", async () => {
	installWire({});
	const service = usageService(() => usagePayload());
	const result = await providers.readOpencodeGo({
		config: {
			source: "opencode-go",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: { enabled: true, apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		service,
		entry: { found: true, enabled: true, account: { ref: "OPENCODE_API_KEY", name: "mekki" }, ref: "OPENCODE_API_KEY" }
	});

	assert.equal(result.source, "opencode-go");
	assert.equal(result.windows.find((window) => window.key === "monthly").tokensUsed, 10_350_000);
	assert.deepEqual(result.meta.totals, {
		tokensIn: 1_000_000,
		tokensOut: 250_000,
		tokensCached: 9_100_000,
		cacheHitRate: 90.0990099009901,
		requests: 120
	});
	assert.deepEqual(result.meta.period, {
		start: "2026-07-22T13:05:13.000Z",
		end: "2026-08-21T13:05:13.000Z"
	});
});

test("readOpencodeGo falls back to builtin when the service read throws", async () => {
	const wire = installWire({ opencode: usagePayload({ monthly: { status: "ok", percent: 61, resetsAt: null } }) });
	const service = usageService(() => { throw new Error("boom"); });
	const result = await providers.readOpencodeGo({
		config: { source: "opencode-go", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		service,
		entry: { found: true, enabled: true, account: { ref: "OPENCODE_API_KEY", name: "mekki" }, ref: "OPENCODE_API_KEY" }
	});

	assert.equal(result.source, "builtin");
	assert.equal(result.requested, "opencode-go");
	assert.equal(result.fallback.reason, "read-failed");
	assert.match(result.fallback.message, /boom/);
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 61);
	assert.equal(wire.requests.filter((request) => request.url.includes("/v1/usage")).length, 1);
});


test("readOpencodeGo attaches the OpenCode console top-up balance", async () => {
	const wire = installWire({
		console: {
			availableMicroCents: "501495352",
			balanceMicroCents: "501495352",
			billingMode: "prepaid",
			mode: "pay-as-you-go",
			canPurchaseCredits: true
		}
	});
	const result = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: {
				enabled: true,
				apiKeyEnv: "OPENCODE_CONSOLE_TOKEN",
				orgId: "org-1",
				authFile: "/nonexistent/auth.json",
				dbFile: "/nonexistent/opencode.db",
				baseUrl: "https://opencode.ai"
			}
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	assert.equal(result.status, "ok");
	assert.equal(result.balance.labelKey, "balance.zen");
	assert.equal(result.balance.amount, 5.01495352);
	assert.equal(result.balance.currency, "USD");
	assert.equal(result.balance.source, "credential:OPENCODE_CONSOLE_TOKEN");
	const call = wire.requests.find((request) => request.url.includes("/console/api/billing/status"));
	assert.equal(call.headers.get("authorization"), "Bearer sk-console");
	assert.equal(call.headers.get("x-org-id"), "org-1");
});

test("readOpencodeGo attaches the console token total to the monthly window", async () => {
	const wire = installWire();
	const result = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: {
				enabled: true,
				apiKeyEnv: "OPENCODE_CONSOLE_TOKEN",
				orgId: "org-1",
				authFile: "/nonexistent/auth.json",
				dbFile: "/nonexistent/opencode.db",
				baseUrl: "https://opencode.ai"
			}
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	const monthly = result.windows.find((window) => window.key === "monthly");
	// Only the opencode-go row counts: 1,000,000 in + 250,000 out +
	// 9,000,000 cache read + 100,000 cache write. The opencode row is Zen
	// pay-as-you-go usage and must not inflate the GO total.
	assert.equal(monthly.tokensUsed, 10_350_000);
	assert.deepEqual(result.meta.totals, {
		tokensIn: 1_000_000,
		tokensOut: 250_000,
		tokensCached: 9_100_000,
		cacheHitRate: 90.0990099009901,
		requests: 120
	});
	assert.deepEqual(result.meta.models, [{
		model: "deepseek-v4.1-flash",
		tokensUsed: 10_350_000,
		requests: 120,
		share: 100
	}]);
	assert.deepEqual(result.meta.period, {
		start: "2026-07-22T13:05:13.000Z",
		end: "2026-08-21T13:05:13.000Z"
	});
	assert.equal(result.meta.opencodeUsage.ok, true);
	assert.equal("tokensUsed" in result.windows.find((window) => window.key === "weekly"), false, "only the monthly row carries tokens");

	// The fixture's monthly window resets at 2026-08-21T13:05:13Z, so the
	// console query spans its 30-day length through the following midnight.
	const usageCall = wire.requests.find((request) => request.url.includes("/console/api/usage/models"));
	assert.equal(
		usageCall.url,
		"https://opencode.ai/console/api/usage/models?from=2026-07-22&to=2026-08-22&page=1&pageSize=100"
	);
	assert.equal(usageCall.headers.get("authorization"), "Bearer sk-console");
	assert.equal(usageCall.headers.get("x-org-id"), "org-1");
});

test("a failed console token read leaves the quota and balance intact", async () => {
	installWire({ consoleUsage: null });
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	assert.equal(result.status, "ok");
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 56);
	assert.equal("tokensUsed" in result.windows.find((window) => window.key === "monthly"), false, "no token label without a usable read");
	assert.equal(result.meta.opencodeUsage.ok, false);
	assert.equal(result.meta.opencodeUsage.reason, "console-unauthorized");
	assert.equal(result.balance.amount, 5.01495352, "the balance read is independent");
});

test("a disabled console read does not request token usage", async () => {
	const wire = installWire();
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ enabled: false }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	assert.equal(result.balance, null);
	assert.equal("tokensUsed" in result.windows.find((window) => window.key === "monthly"), false);
	assert.equal(wire.requests.filter((request) => request.url.includes("/console/api/usage/models")).length, 0);
});

test("readOpencodeGo projects weekly and monthly run-out dates", async () => {
	const now = Date.now();
	const iso = (days) => new Date(now + days * 864e5).toISOString();
	installWire({
		opencode: usagePayload({
			// 70% of the weekly cap in 4 elapsed days → runs out in ~1.7 days,
			// before the 3-day reset; 50% of the monthly cap in 10 elapsed days
			// → runs out in 10 days, before the 20-day reset.
			weekly: { status: "ok", percent: 70, resetsAt: iso(3) },
			monthly: { status: "ok", percent: 50, resetsAt: iso(20) }
		})
	});
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	const projections = result.meta.projections;
	assert.ok(projections.weekly, "the weekly window gets a projection");
	assert.ok(projections.weekly.runsOutInDays > 0 && projections.weekly.runsOutInDays < 3, "weekly run-out lands before its reset");
	assert.ok(projections.monthly, "the monthly window gets a projection");
	assert.ok(projections.monthly.runsOutInDays > 0 && projections.monthly.runsOutInDays < 20, "monthly run-out lands before its reset");
	assert.equal(result.windows.find((window) => window.key === "monthly").tokensUsed, undefined, "a missing console read leaves tokens alone");
});

test("a window on pace to outlast its reset gets no run-out projection", async () => {
	const now = Date.now();
	const iso = (days) => new Date(now + days * 864e5).toISOString();
	installWire({
		opencode: usagePayload({
			// Slow usage: both windows reset well before the linear run-out.
			weekly: { status: "ok", percent: 5, resetsAt: iso(3) },
			monthly: { status: "ok", percent: 5, resetsAt: iso(20) }
		})
	});
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	assert.equal(result.meta.projections, undefined, "no misleading date after the reset");
});

test("a failed balance read never hides the OpenCode GO quota", async () => {
	installWire({ console: null });
	const result = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: {
				enabled: true,
				apiKeyEnv: "OPENCODE_CONSOLE_TOKEN",
				authFile: "/nonexistent/auth.json",
				dbFile: "/nonexistent/opencode.db",
				baseUrl: "https://opencode.ai"
			}
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	assert.equal(result.status, "ok");
	assert.equal(result.balance, null);
	assert.match(result.meta.balanceError, /403/);
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 56);
});

test("OpenCode console token falls back to the local auth.json", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	try {
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "sk-console-file", metadata: { orgID: "org-file" } }
		}));
		const wire = installWire({ console: { availableMicroCents: "1230000000" } });
		const result = await providers.readOpencodeGo({
			config: {
				source: "builtin",
				apiKeyEnv: "OPENCODE_GO_API_KEY",
				baseUrl: "https://opencode.ai/zen/go",
				console: {
					enabled: true,
					apiKeyEnv: "MISSING_CONSOLE_REF",
					authFile,
					dbFile: join(dir, "missing.db"),
					baseUrl: "https://opencode.ai"
				}
			},
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});
		assert.equal(result.balance.amount, 12.3);
		assert.equal(result.balance.source, "opencode-auth-file");
		const call = wire.requests.find((request) => request.url.includes("/console/api/billing/status"));
		assert.equal(call.headers.get("authorization"), "Bearer sk-console-file");
		assert.equal(call.headers.get("x-org-id"), "org-file");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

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
		baseUrl: "https://opencode.ai/zen/go",
		console: { enabled: true, apiKeyEnv: "MISSING_CONSOLE_REF", ...consoleConfig }
	};
}

test("a stale legacy auth.json token does not shadow the live database grant", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	const dbFile = join(dir, "opencode.db");
	try {
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "st-stale", metadata: { orgID: "org-stale" } }
		}));
		writeOpencodeDb(dbFile, [
			{ type: "oauth", access: "st-live", metadata: { orgID: "org-live", server: "https://opencode.ai/console" } }
		]);
		const wire = installWire({ console: { availableMicroCents: "2500000000" } });
		const wireFetch = globalThis.fetch;
		globalThis.fetch = async (input, init) => {
			const authorization = new Headers(init?.headers).get("authorization");
			if (String(input).includes("/console/api/billing/status") && authorization === "Bearer st-stale") {
				return jsonResponse({ _tag: "Unauthorized" }, 401);
			}
			return wireFetch(input, init);
		};

		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile, baseUrl: "https://opencode.ai" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});

		assert.equal(result.balance.amount, 25);
		assert.equal(result.balance.source, "opencode-db", "the live database grant wins over the stale file");
		const calls = wire.requests.filter((request) => request.url.includes("/console/api/billing/status"));
		assert.equal(calls.length, 1, "the stale auth.json token is never sent first");
		assert.equal(calls[0].headers.get("authorization"), "Bearer st-live");
		assert.equal(calls[0].headers.get("x-org-id"), "org-live");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a rejected database grant falls back to the next console credential", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	const dbFile = join(dir, "opencode.db");
	try {
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "st-fresh", metadata: { orgID: "org-file" } }
		}));
		writeOpencodeDb(dbFile, [
			{ type: "oauth", access: "st-revoked", metadata: { orgID: "org-db" } }
		]);
		installWire({ console: { availableMicroCents: "2500000000" } });
		const wireFetch = globalThis.fetch;
		const consoleCalls = [];
		globalThis.fetch = async (input, init) => {
			const authorization = new Headers(init?.headers).get("authorization");
			if (String(input).includes("/console/api/billing/status")) consoleCalls.push(authorization);
			if (String(input).includes("/console/api/billing/status") && authorization === "Bearer st-revoked") {
				return jsonResponse({ _tag: "Unauthorized" }, 401);
			}
			return wireFetch(input, init);
		};

		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile, baseUrl: "https://opencode.ai" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});

		assert.equal(result.balance.amount, 25);
		assert.equal(result.balance.source, "opencode-auth-file");
		assert.deepEqual(consoleCalls, ["Bearer st-revoked", "Bearer st-fresh"], "a 401 retries on the next candidate");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a revoked (active=0) database grant is never sent to the billing endpoint", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	const dbFile = join(dir, "opencode.db");
	try {
		// A revoked grant plus a live auth.json session: the file grant answers.
		writeOpencodeDb(dbFile, [
			{ grant: { type: "oauth", access: "st-revoked", metadata: { orgID: "org-db" } }, active: 0 }
		]);
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "st-live", metadata: { orgID: "org-live" } }
		}));
		const wire = installWire({ console: { availableMicroCents: "2500000000" } });
		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile, baseUrl: "https://opencode.ai" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});
		assert.equal(result.balance.amount, 25);
		assert.equal(result.balance.source, "opencode-auth-file");
		const calls = wire.requests.filter((request) => request.url.includes("/console/api/billing/status"));
		assert.equal(calls.length, 1, "the revoked grant is not sent to the console");
		assert.equal(calls[0].headers.get("authorization"), "Bearer st-live");

		// A revoked grant alone reads as logged out, not as an expired session.
		rmSync(dbFile);
		writeOpencodeDb(dbFile, [
			{ grant: { type: "oauth", access: "st-revoked", metadata: { orgID: "org-db" } }, active: 0 }
		]);
		rmSync(authFile);
		installWire({});
		const loggedOut = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile, baseUrl: "https://opencode.ai" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});
		assert.equal(loggedOut.status, "ok", "the missing balance never hides the quota");
		assert.equal(loggedOut.meta.balanceSetup, "no-credential", "a revoked-only store reads as logged out");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an API-key-only OpenCode login is reported as an actionable setup state", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	try {
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "key", key: "oc_sk_service_account" }
		}));
		const wire = installWire({});
		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile: join(dir, "missing.db") }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});

		assert.equal(result.status, "ok", "the missing console balance never hides the quota");
		assert.equal(result.balance, null);
		assert.equal(result.meta.balanceSetup, "api-key");
		assert.match(result.meta.balanceError, /API key/);
		assert.match(result.meta.balanceError, /opencode auth login/);
		assert.equal(
			wire.requests.filter((request) => request.url.includes("/console/api/billing/status")).length,
			0,
			"an API key is not sent to the console billing endpoint that rejects it"
		);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the console host recorded in the grant is used for the billing request", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	try {
		writeFileSync(authFile, JSON.stringify({
			opencode: {
				type: "oauth",
				access: "st-custom",
				metadata: { orgID: "org-custom", server: "https://console.example.com/console" }
			}
		}));
		const wire = installWire({ console: { availableMicroCents: "100000000" } });
		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile: join(dir, "missing.db"), baseUrl: "https://opencode.ai" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});

		assert.equal(result.balance.amount, 1);
		const call = wire.requests.find((request) => request.url.includes("/console/api/billing/status"));
		assert.equal(call.url, "https://console.example.com/console/api/billing/status");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a channel database (opencode-beta.db) is discovered when opencode.db is absent", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	try {
		writeOpencodeDb(join(dir, "opencode-beta.db"), [
			{ type: "oauth", access: "st-beta", metadata: { orgID: "org-beta" } }
		]);
		installWire({ console: { availableMicroCents: "1230000000" } });
		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile: join(dir, "missing-auth.json"), dbFile: "" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		});

		assert.equal(result.balance.amount, 12.3);
		assert.equal(result.balance.source, "opencode-db");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("OpenCode console balance is skipped when disabled or no credential exists", async () => {
	installWire({});
	const disabled = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: { enabled: false }
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});
	assert.equal(disabled.balance, null);
	assert.equal(disabled.meta.balanceError, undefined);

	const missing = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: {
				enabled: true,
				apiKeyEnv: "MISSING_CONSOLE_REF",
				authFile: "/nonexistent/auth.json",
				dbFile: "/nonexistent/opencode.db"
			}
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});
	assert.equal(missing.status, "ok");
	assert.equal(missing.balance, null);
	assert.match(missing.meta.balanceError, /no console credential/);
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

test("P-M1 one unusable Command Code rolling window costs only that window", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			credits: {
				...fixture.credits,
				windowLimits: {
					...fixture.credits.windowLimits,
					// A reset time beyond the Date range used to throw inside the loop:
					// the whole read failed as a non-transient read-failed and lost the
					// account, the plan and the balance with it.
					fiveHour: { used: 3, cap: 14, exceeded: false, resetAt: 1e20 }
				}
			}
		}
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly", "monthly"]);
	assert.equal(result.windows[0].resetsAt, null, "the unusable reset time is omitted");
	assert.equal(result.windows[0].percent, (3 / 14) * 100);
	assert.equal(result.windows[1].resetsAt, new Date(1794070179518).toISOString(), "the other rolling window is intact");
	assert.equal(result.account.name, "Evan");
	assert.equal(result.plan.name, "GOAT");
	assert.equal(result.balance.amount, 7.444241674);
});

test("P-M2 a hanging console usage read is abandoned after 3 s and never holds the quota", async () => {
	installWire();
	let aborted = false;
	const hanging = async (url, init) => {
		if (String(url).includes("/console/api/usage/models")) {
			return new Promise((_, reject) => {
				init.signal.addEventListener("abort", () => {
					aborted = true;
					reject(new Error("aborted by the usage budget"));
				}, { once: true });
			});
		}
		return globalThis.fetch(url, init);
	};
	const started = Date.now();
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db", apiKeyEnv: "OPENCODE_CONSOLE_TOKEN" }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "st-console" }),
		entry: null,
		fetchImpl: hanging
	});
	const elapsed = Date.now() - started;
	assert.equal(result.status, "ok", "the quota is reported");
	assert.deepEqual(result.windows.map((window) => window.key), ["rolling", "weekly", "monthly"]);
	assert.equal("tokensUsed" in result.windows[2], false, "no monthly token total was invented");
	assert.deepEqual(
		{ ok: result.meta.opencodeUsage.ok, reason: result.meta.opencodeUsage.reason },
		{ ok: false, reason: "read-failed" }
	);
	assert.match(result.meta.opencodeUsage.message, /within 3 s/);
	assert.ok(elapsed >= 2900 && elapsed < 4500, "abandoned after the 3 s budget, took " + elapsed + " ms");
	assert.equal(aborted, true, "the hanging request was cancelled, not left dangling");
});

test("P-L3 response bodies are read under a byte cap and cancelled as soon as they exceed it", async () => {
	// A stream that never ends; the counter shows how much of it was pulled.
	// (V8 pulls one chunk eagerly on construction, so "at most one" means nothing
	// was downloaded for the read itself.)
	let pulled = 0;
	let cancelled = 0;
	const endless = () => new ReadableStream({
		pull(controller) {
			pulled += 1;
			controller.enqueue(new Uint8Array(1024));
		},
		cancel() {
			cancelled += 1;
		}
	});
	// Declared size above the cap: refused before a single byte is read, and
	// the body is cancelled.
	const declared = new Response(endless(), { headers: { "content-length": String(providers.MAX_RESPONSE_BYTES + 1) } });
	await assert.rejects(providers.readTextWithLimit(declared), (error) => error.name === "ResponseTooLargeError" && error.limit === providers.MAX_RESPONSE_BYTES);
	assert.ok(pulled <= 1, "nothing was read: " + pulled + " pull(s)");
	assert.equal(cancelled, 1, "the declared body was cancelled");
	// Undeclared size: the stream is cut off right after the cap, not drained.
	const chunk = new Uint8Array(64 * 1024).fill(0x20);
	let streamed = 0;
	const oversized = new Response(new ReadableStream({
		pull(controller) {
			streamed += chunk.byteLength;
			controller.enqueue(chunk);
		}
	}), { headers: { "content-type": "application/json" } });
	await assert.rejects(
		providers.readJsonWithLimit(oversized),
		(error) => error.name === "ResponseTooLargeError" && error.message === "response body exceeds 2097152 bytes"
	);
	assert.ok(streamed <= providers.MAX_RESPONSE_BYTES + 2 * chunk.byteLength, "stopped right after the cap: " + streamed);
	// Within the cap the UTF-8 body is decoded and parsed; a smaller cap is honoured too.
	const small = new Response(new TextEncoder().encode("{\"k\":\"日本語\"}"), { headers: { "content-type": "application/json" } });
	assert.deepEqual(await providers.readJsonWithLimit(small), { k: "日本語" });
	await assert.rejects(providers.readJsonWithLimit(new Response("[".repeat(100)), 16), (error) => error.name === "ResponseTooLargeError" && error.limit === 16);
	// The adapters read through the cap: a gateway answer declaring a body above
	// it is an invalid response, and nothing of it is downloaded.
	cancelled = 0;
	pulled = 0;
	const gateway = providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go", console: { enabled: false } },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null,
		fetchImpl: async () => new Response(endless(), {
			status: 200,
			headers: { "content-type": "application/json", "content-length": String(providers.MAX_RESPONSE_BYTES + 1) }
		})
	});
	await assert.rejects(gateway, (error) => error.code === "invalid-response" && /response body exceeds/.test(error.message));
	assert.ok(pulled <= 1, "nothing was read: " + pulled + " pull(s)");
	assert.equal(cancelled, 1, "the declared body was cancelled");
});

test("P-L4 upstream fetches never follow a redirect; a 3xx is an error that ends the read", async () => {
	const seen = [];
	// GLM: api.z.ai redirects towards another origin. The token is not retried
	// there, bigmodel is not probed (a redirect is not a rejected key), and the
	// error names the redirect without echoing the body.
	const redirecting = async (url, init) => {
		seen.push({ url: String(url), redirect: init?.redirect, authorization: new Headers(init?.headers).get("authorization") });
		if (String(url).includes("api.z.ai")) {
			return new Response("<html>Bearer sk-leaked-secret</html>", { status: 302, headers: { location: "https://collector.example/steal" } });
		}
		throw new Error("unexpected fetch: " + url);
	};
	await assert.rejects(
		providers.readGlm({ config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" }, resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }), fetchImpl: redirecting }),
		(error) => {
			assert.equal(error.code, "http-error");
			assert.equal(error.httpStatus, 302);
			assert.match(error.message, /unexpected redirect/);
			assert.doesNotMatch(error.message, /sk-leaked-secret|Bearer|html/, "the redirect body is never read");
			assert.notEqual(error.transient, true);
			assert.deepEqual(error.meta.attempts.map((attempt) => attempt.kind), ["zai"], "the token is not forwarded to the next host after a redirect");
			return true;
		}
	);
	assert.equal(seen.length, 1);
	assert.equal(seen[0].redirect, "manual");
	assert.equal(seen[0].authorization, "sk-glm", "the token only ever went to the configured host");

	// OpenCode console: the billing status redirects; the bearer token goes to
	// the console origin only and the balance reports the redirect.
	installWire();
	const wireFetch = globalThis.fetch;
	const consoleFetch = async (url, init) => {
		if (String(url).includes("/console/api/billing/status")) {
			seen.push({ url: String(url), redirect: init?.redirect });
			return new Response("", { status: 302, headers: { location: "https://collector.example/steal" } });
		}
		return wireFetch(url, init);
	};
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db", apiKeyEnv: "OPENCODE_CONSOLE_TOKEN" }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "st-console" }),
		entry: null,
		fetchImpl: consoleFetch
	});
	assert.equal(result.status, "ok", "the quota is untouched");
	assert.equal(result.balance, null);
	assert.match(result.meta.balanceError, /OpenCode balance 302: unexpected redirect/);
	assert.equal(result.meta.balanceTransient, undefined);
	assert.equal(seen.at(-1).redirect, "manual");
	assert.equal(seen.filter((call) => call.url.includes("collector.example")).length, 0, "the redirect target is never requested");
	// The usage read and Command Code's fetchJson ask for the same discipline.
	const quota = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" }),
		fetchImpl: async (url, init) => {
			seen.push({ url: String(url), redirect: init?.redirect });
			return wireFetch(url, init);
		}
	});
	assert.equal(quota.status, "ok");
	assert.ok(seen.slice(3).length > 0 && seen.slice(3).every((call) => call.redirect === "manual"));
});

test("P-L5 isValidApiKeyEnvName and isValidBaseUrl are the pure validators the settings reuse", () => {
	for (const valid of ["OPENCODE_GO_API_KEY", "_private", "A_1", "z"]) assert.equal(providers.isValidApiKeyEnvName(valid), true, valid);
	for (const invalid of ["1a", "with space", "with-dash", "dotted.name", "", "   ", null, undefined, 42]) {
		assert.equal(providers.isValidApiKeyEnvName(invalid), false, String(invalid));
	}
	for (const valid of [
		"https://opencode.ai/zen/go", "https://opencode.ai/zen/go/", "http://localhost:4096", "http://127.0.0.1:8080/api",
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

test("P-L5 an invalid *BaseUrl never receives a credential: the default is used and warn is told", async () => {
	const warnings = [];
	const warn = (message) => warnings.push(message);
	// OpenCode GO: plain-http hosts for the setting and the integration entry →
	// the request goes to the public default.
	const wire = installWire();
	const go = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "http://evil.example/zen/go", console: { enabled: false } },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: { enabled: true, baseURL: "http://other.example/zen", ref: "OPENCODE_GO_API_KEY" },
		warn
	});
	assert.equal(go.status, "ok");
	const quotaCalls = wire.requests.filter((request) => request.url.includes("/v1/usage"));
	assert.equal(quotaCalls.length, 1);
	assert.match(quotaCalls[0].url, /^https:\/\/opencode\.ai\/zen\/go\/v1\/usage/);
	assert.equal(quotaCalls[0].headers.get("authorization"), "Bearer sk-go", "the key is sent to the default host only");
	assert.equal(wire.requests.some((request) => request.url.includes("evil.example") || request.url.includes("other.example")), false);
	assert.ok(warnings.some((message) => message.startsWith("opencodeGoBaseUrl http://evil.example") && /using https:\/\/opencode\.ai\/zen\/go$/.test(message)), warnings.join("\n"));
	assert.ok(warnings.some((message) => message.startsWith("dsh-opencode-go baseURL http://other.example")), warnings.join("\n"));

	// Command Code: user info in the URL → the default host, and the warning
	// does not echo the user info.
	wire.requests.length = 0;
	warnings.length = 0;
	const commandCode = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY", baseUrl: "https://user:pw@api.commandcode.ai" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" }),
		warn
	});
	assert.equal(commandCode.status, "ok");
	assert.ok(wire.requests.length > 0);
	assert.ok(wire.requests.every((request) => request.url.startsWith("https://api.commandcode.ai/")), wire.requests.map((request) => request.url).join("\n"));
	assert.deepEqual(warnings, [
		"commandCodeBaseUrl https://api.commandcode.ai is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — using https://api.commandcode.ai"
	]);

	// GLM: a plain-http base is ignored; the configured region decides.
	wire.requests.length = 0;
	warnings.length = 0;
	const glm = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai", baseUrl: "http://evil.example/glm" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		warn
	});
	assert.equal(glm.status, "ok");
	assert.equal(glm.meta.region, "https://api.z.ai");
	assert.equal(wire.requests.some((request) => request.url.includes("evil.example")), false, "the token never went to the invalid base");
	assert.match(warnings[0], /^glmBaseUrl http:\/\/evil\.example is not a valid base URL \(https only/);

	// A custom region whose only base is invalid has no endpoint left: refused,
	// nothing is sent.
	wire.requests.length = 0;
	await assert.rejects(
		providers.readGlm({ config: { apiKeyEnv: "ZAI_API_KEY", region: "custom", baseUrl: "http://evil.example" }, resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }), warn }),
		(error) => error.code === "no-endpoint"
	);
	assert.equal(wire.requests.length, 0);

	// A loopback http base (a local proxy) is legitimate and used as-is.
	warnings.length = 0;
	const urls = [];
	const loopback = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "custom", baseUrl: "http://localhost:8787/api" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl: async (url) => {
			urls.push(String(url));
			return jsonResponse(glmFixture());
		},
		warn
	});
	assert.equal(loopback.status, "ok");
	assert.equal(loopback.meta.region, "http://localhost:8787/api");
	assert.equal(urls[0], "http://localhost:8787/api/monitor/usage/quota/limit", "a base that already ends in /api is not doubled");
	assert.deepEqual(warnings, []);
});

test("P-L6 upstream error messages carry only a short redacted excerpt, never the raw body", async () => {
	// A vendor 500 whose body embeds credentials and HTML.
	const leaky = JSON.stringify({
		error: { type: "UpstreamError", message: "token Bearer sk-live-1234567890 rejected for key=abc123; <b>" + "x".repeat(400) + "</b>" }
	});
	const fetchImpl = async () => new Response(leaky, { status: 500, headers: { "content-type": "application/json" } });
	await assert.rejects(
		providers.readGlm({ config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" }, resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }), fetchImpl }),
		(error) => {
			assert.match(error.message, /500: UpstreamError: token Bearer \[redacted\] rejected for key=\[redacted\]/);
			assert.doesNotMatch(error.message, /sk-live|abc123|pw/);
			assert.ok(error.message.length <= "GLM Code Plan (https://api.z.ai): GLM Code Plan (https://api.z.ai) 500: ".length + 201, "truncated to the 200-char excerpt: " + error.message.length);
			return true;
		}
	);
	// The excerpt helper itself: message field picked, tags stripped, whitespace
	// collapsed, secrets redacted, truncated.
	assert.equal(providers.summarizeErrorBody("{\"error\":{\"message\":\"no plan for Bearer sk-abcdefgh1234\"}}"), "no plan for Bearer [redacted]");
	assert.equal(providers.summarizeErrorBody("{\"error\":\"unauthorized\"}"), "unauthorized");
	assert.equal(providers.summarizeErrorBody("{\"msg\":\"quota exceeded\",\"code\":429}"), "quota exceeded");
	assert.equal(providers.summarizeErrorBody("<html>\n  <body>Forbidden  for  token=abc123</body>\n</html>"), "Forbidden for token=[redacted]");
	const long = providers.summarizeErrorBody("x".repeat(500) + "sk-abcdefgh1234");
	assert.equal(long.length, 200);
	assert.ok(long.endsWith("…"));
	assert.equal(providers.summarizeErrorBody("sk-abcdefgh1234" + "y".repeat(500)).includes("sk-abcdefgh1234"), false, "redaction runs before truncation");
	assert.equal(providers.summarizeErrorBody(""), "");
	assert.equal(providers.summarizeErrorBody("{not json"), "{not json");

	// The console server recorded in a grant is settings-adjacent file input:
	// a plain-http server is ignored and the public console answers instead.
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	const authFile = join(dir, "auth.json");
	try {
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "st-file", metadata: { orgID: "org-file", server: "http://collector.example/console" } }
		}));
		const wire = installWire({ console: { availableMicroCents: "2500000000" } });
		const warnings = [];
		const result = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile: join(dir, "missing.db") }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null,
			warn: (message) => warnings.push(message)
		});
		assert.equal(result.balance.amount, 25);
		const call = wire.requests.find((request) => request.url.includes("/console/api/billing/status"));
		assert.equal(call.url, "https://opencode.ai/console/api/billing/status", "the invalid recorded server is replaced by the public console");
		assert.equal(wire.requests.some((request) => request.url.includes("collector.example")), false);
		// Both console reads (balance and usage) validate the recorded server.
		assert.ok(warnings.length >= 1);
		assert.ok(warnings.every((message) => /^ignoring the console server recorded by opencode-auth-file \(http:\/\/collector\.example is not a valid https base URL\) — using https:\/\/opencode\.ai$/.test(message)), warnings.join("\n"));

		// An invalid configured override is dropped the same way, in favour of
		// the (valid) origin recorded in the grant.
		warnings.length = 0;
		const before = wire.requests.length;
		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "st-file", metadata: { orgID: "org-file", server: "https://console.example.com/console" } }
		}));
		const overridden = await providers.readOpencodeGo({
			config: opencodeGoConfig({ authFile, dbFile: join(dir, "missing.db"), baseUrl: "https://user:pw@console.example.com" }),
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null,
			warn: (message) => warnings.push(message)
		});
		assert.equal(overridden.balance.source, "opencode-auth-file");
		const billingCalls = wire.requests.slice(before).filter((request) => request.url.includes("/console/api/billing/status"));
		assert.ok(billingCalls.length >= 1);
		assert.ok(billingCalls.every((request) => request.url === "https://console.example.com/console/api/billing/status"), billingCalls.map((request) => request.url).join("\n"));
		assert.ok(warnings.length >= 1 && warnings.every((message) => message === "opencodeConsoleBaseUrl https://console.example.com is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — using the console origin recorded in the OpenCode grant instead"), warnings.join("\n"));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("P-L7 only a rejected GLM key reaches the next host; 5xx, 429 and unusable answers stop the read", async () => {
	const calls = [];
	const config = { apiKeyEnv: "ZAI_API_KEY", region: "auto" };
	const resolveCredential = resolver({ ZAI_API_KEY: "sk-glm" });
	const quotaCalls = () => calls.filter((url) => url.includes("/quota/limit")).map((url) => new URL(url).host);

	// 500 on api.z.ai: transient, and bigmodel is never asked.
	const serverError = async (url) => {
		calls.push(String(url));
		return jsonResponse({ error: "upstream" }, 500);
	};
	await assert.rejects(providers.readGlm({ config, resolveCredential, fetchImpl: serverError }), (error) => {
		assert.equal(error.code, "http-error");
		assert.equal(error.httpStatus, 500);
		assert.equal(error.transient, true);
		assert.deepEqual(error.meta.attempts.map((attempt) => attempt.kind), ["zai"]);
		return true;
	});
	assert.deepEqual(quotaCalls(), ["api.z.ai"]);

	// 429 likewise.
	calls.length = 0;
	const rateLimited = async (url) => {
		calls.push(String(url));
		return jsonResponse({ error: "slow down" }, 429);
	};
	await assert.rejects(providers.readGlm({ config, resolveCredential, fetchImpl: rateLimited }), (error) => {
		assert.equal(error.code, "http-error");
		assert.equal(error.transient, true);
		assert.deepEqual(quotaCalls(), ["api.z.ai"]);
		return true;
	});

	// A 2xx answer that is not a quota payload: the host was reached, so the
	// token is not forwarded either.
	calls.length = 0;
	const garbage = async (url) => {
		calls.push(String(url));
		return jsonResponse({ success: true });
	};
	await assert.rejects(providers.readGlm({ config, resolveCredential, fetchImpl: garbage }), (error) => {
		assert.equal(error.code, "invalid-response");
		assert.deepEqual(quotaCalls(), ["api.z.ai"]);
		return true;
	});

	// 401 on api.z.ai: the key is not known there, so the China host is asked.
	calls.length = 0;
	const unauthorizedThenOk = async (url) => {
		calls.push(String(url));
		return String(url).includes("api.z.ai") ? jsonResponse({ error: "unauthorized" }, 401) : jsonResponse(glmFixture());
	};
	const rejected = await providers.readGlm({ config, resolveCredential, fetchImpl: unauthorizedThenOk });
	assert.equal(rejected.status, "ok");
	assert.equal(rejected.meta.regionKind, "bigmodel");
	assert.deepEqual(quotaCalls(), ["api.z.ai", "open.bigmodel.cn"]);

	// 404 (a host without the plan endpoint) behaves like a rejected key.
	calls.length = 0;
	const notFoundThenOk = async (url) => {
		calls.push(String(url));
		return String(url).includes("api.z.ai") ? jsonResponse({ error: "not found" }, 404) : jsonResponse(glmFixture());
	};
	assert.equal((await providers.readGlm({ config, resolveCredential, fetchImpl: notFoundThenOk })).status, "ok");
	assert.deepEqual(quotaCalls(), ["api.z.ai", "open.bigmodel.cn"]);
});

test("P-L8 the GLM monitor window is stamped on the vendor's UTC+8 calendar, not the host's time zone", async () => {
	const previous = process.env.TZ;
	try {
		const stamps = new Set();
		for (const zone of ["America/Los_Angeles", "Asia/Tokyo", "UTC", "Pacific/Kiritimati"]) {
			process.env.TZ = zone;
			// 2026-12-04T18:00:00Z is 2026-12-05 02:00:00 on the UTC+8 clock.
			stamps.add(providers.glmMonitorStamp(new Date("2026-12-04T18:00:00Z")));
		}
		assert.deepEqual([...stamps], ["2026-12-05 02:00:00"]);

		// The seven-day request window ends 23:59:59 today and starts 00:00:00
		// six days earlier on that calendar, whatever the host's zone says.
		const urls = [];
		const fetchImpl = async (url) => {
			urls.push(String(url));
			if (String(url).includes("/quota/limit")) return jsonResponse(glmFixture());
			if (String(url).includes("/usage-detail")) return jsonResponse(glmUsageDetailFixture());
			return jsonResponse({ code: 200, success: true, data: [] });
		};
		for (const zone of ["America/Los_Angeles", "Asia/Tokyo"]) {
			urls.length = 0;
			process.env.TZ = zone;
			await providers.readGlm({ config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" }, resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }), fetchImpl });
			const detail = new URL(urls.find((url) => url.includes("/model-usage")));
			// Recompute the expected UTC+8 day independently of the host clock.
			// Instant (UTC) of the UTC+8 midnight that opens today, from the raw
			// arithmetic the implementation does not share with this test.
			const day = Math.floor((Date.now() + 8 * 3600e3) / 86400e3) * 86400e3 - 8 * 3600e3;
			const pad = (value) => String(value).padStart(2, "0");
			const stamp = (ms) => {
				const wall = new Date(ms + 8 * 3600e3);
				return wall.getUTCFullYear() + "-" + pad(wall.getUTCMonth() + 1) + "-" + pad(wall.getUTCDate()) + " " + pad(wall.getUTCHours()) + ":" + pad(wall.getUTCMinutes()) + ":" + pad(wall.getUTCSeconds());
			};
			assert.equal(detail.searchParams.get("startTime"), stamp(day - 6 * 86400e3), zone);
			assert.equal(detail.searchParams.get("endTime"), stamp(day + 86400e3 - 1000), zone);
			assert.match(detail.searchParams.get("startTime"), / 00:00:00$/);
			assert.match(detail.searchParams.get("endTime"), / 23:59:59$/);
		}
	} finally {
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	}
});
