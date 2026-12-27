// Provider adapters: the GLM Code Plan read, its region routing and its quota shape.

// Every test uses the hermetic wire from support/harness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
	glmCreditFixture,
	glmFixture,
	glmResetFixture,
	glmUsageDetailFixture,
	installWire,
	jsonResponse,
	loadProviders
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

test("readGlm infers the plan from a direct caller's China credential", async () => {
	const wire = installWire({ glm: { zai: glmFixture(), bigmodel: glmFixture() } });
	const result = await providers.readGlm({
		config: { region: "auto" },
		refs: ["ZAI_CODING_CN_API_KEY", "ZAI_API_KEY"],
		resolveCredential: resolver({ ZAI_CODING_CN_API_KEY: "sk-cn", ZAI_API_KEY: "sk-intl" })
	});
	const quotaCalls = wire.requests.filter((request) => request.url.includes("/monitor/usage/quota/limit"));
	assert.match(quotaCalls[0].url, /open\.bigmodel\.cn/, "the China-named credential is asked first");
	assert.equal(result.account.ref, "ZAI_CODING_CN_API_KEY");
	assert.equal(result.meta.region, "https://open.bigmodel.cn");
	assert.equal(result.meta.regionKind, "bigmodel");
	assert.equal(result.meta.regionHint, "bigmodel");
	assert.equal(result.meta.regionHintFrom, "credential");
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

test("readGlm exposes credit pools, subscription-period stats, subscription details and reset cards", async () => {
	const wire = installWire({ glm: { zai: glmCreditFixture(), bigmodel: null }, glmReset: glmResetFixture() });
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		// The day before the renewal: the whole period has elapsed.
		now: () => Date.parse("2026-12-24T02:00:00Z")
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
	// The per-model series give the in/out/cache split the summary omits; the
	// three parts add back up to the vendor's total.
	assert.deepEqual(result.meta.usage.totals, { tokensIn: 230000, tokensOut: 40000, tokensCached: 30000 });
	assert.deepEqual(result.meta.usage.models, [
		{ model: "GLM-5.4", tokensUsed: 200000, credits: 8000, share: 66.66666666666666 },
		{ model: "GLM-5.3-Flash", tokensUsed: 100000, credits: 4000, share: 33.33333333333333 }
	]);
	assert.equal(result.meta.usage.rangeDays, 30);
	assert.equal(result.meta.usage.rangeStart, "2026-11-25");
	assert.equal(result.meta.usage.rangeEnd, "2026-12-25");
	assert.equal(result.meta.usage.periodPartial, undefined, "a monthly period fits the vendor's limit whole");
	// The stats request covers the subscription period, not the last seven days.
	const detail = new URL(wire.requests.find((request) => request.url.includes("/usage-detail")).url);
	assert.equal(detail.searchParams.get("startTime"), "2026-11-25 00:00:00");
	assert.equal(detail.searchParams.get("endTime"), "2026-12-24 23:59:59");
	assert.deepEqual(result.meta.subscription, {
		productName: "GLM Coding Pro",
		billingCycle: "monthly",
		currentRenewTime: "2026-11-25",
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

test("glmUsageRange covers the current subscription period and clamps long cycles", () => {
	const monthly = providers.glmUsageRange({
		currentRenewTime: "2026-11-25",
		nextRenewTime: "2026-12-25"
	}, Date.parse("2026-12-07T00:00:00Z"));
	assert.equal(monthly.rangeStart, "2026-11-25");
	assert.equal(monthly.rangeEnd, "2026-12-25", "the label names the renewal date");
	// Statistics cover what has happened: the window ends today, not with a
	// renewal still 18 days away.
	assert.equal(monthly.rangeDays, 13);
	assert.equal(monthly.partial, false);
	assert.equal(providers.glmMonitorStamp(monthly.start), "2026-11-25 00:00:00");
	assert.equal(providers.glmMonitorStamp(monthly.end), "2026-12-07 23:59:59");

	// A yearly cycle exceeds the vendor's 31-day cap: keep the 31 days ending
	// today and flag the partial window so the tooltip does not claim the whole
	// period.
	const yearly = providers.glmUsageRange({
		currentRenewTime: "2026-01-01",
		nextRenewTime: "2027-01-01"
	}, Date.parse("2026-12-07T00:00:00Z"));
	assert.equal(yearly.partial, true);
	assert.equal(yearly.rangeDays, 31);
	assert.equal(yearly.rangeStart, "2026-11-07");
	assert.equal(yearly.rangeEnd, "2027-01-01");
	assert.equal(providers.glmMonitorStamp(yearly.start), "2026-11-07 00:00:00");
	assert.equal(providers.glmMonitorStamp(yearly.end), "2026-12-07 23:59:59");

	// Without a period the reader keeps its seven-day fallback.
	const fallback = providers.glmUsageRange(null, Date.parse("2026-12-07T12:00:00Z"));
	assert.equal(fallback.rangeDays, 7);
	assert.equal(fallback.rangeStart, null);
	assert.equal(fallback.rangeEnd, null);
	assert.equal(providers.glmMonitorStamp(fallback.start), "2026-12-01 00:00:00");
	assert.equal(providers.glmMonitorStamp(fallback.end), "2026-12-07 23:59:59");
});

test("a GLM token plan's subscription-period summary keeps its single total and no split", async () => {
	installWire({ glm: { zai: glmFixture(), bigmodel: null } });
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" })
	});

	assert.equal(result.meta.usage.totalTokens, 300000);
	assert.equal(result.meta.usage.totals, undefined, "the legacy model-usage summary reports one total only");
	assert.deepEqual(result.meta.usage.models, [
		{ model: "GLM-5.4", tokensUsed: 200000, credits: null, share: 66.66666666666666 },
		{ model: "GLM-5.3-Flash", tokensUsed: 100000, credits: null, share: 33.33333333333333 }
	]);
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

test("a refused GLM key stays final when the second host fails on the wire", async () => {
	const mixed = async (url) => {
		if (String(url).includes("z.ai")) return jsonResponse({ error: "unauthorized" }, 401);
		return jsonResponse({ error: "boom" }, 500);
	};
	await assert.rejects(
		providers.readGlm({
			config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
			fetchImpl: mixed
		}),
		(error) => {
			assert.equal(error.transient, false, "one refusal makes the read final, whatever the last probe returned");
			assert.match(error.message, /api\.z\.ai/);
			assert.match(error.message, /open\.bigmodel\.cn/);
			return true;
		}
	);
});

test("a base ending in /api keeps every endpoint on a single /api", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(String(url));
		return jsonResponse(glmFixture());
	};
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "custom", baseUrl: "https://api.z.ai/api" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.regionKind, "zai", "the host still names the plan version");
	assert.ok(urls.length >= 2, "the auxiliary endpoints were attempted");
	for (const url of urls) {
		assert.match(url, /^https:\/\/api\.z\.ai\/api\//);
		assert.equal(url.includes("/api/api/"), false, url);
	}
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

// ── Security audit regressions (audits/2026-12-04-security-audit.md, "providers") ──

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

		// Without a subscription period the fallback window ends 23:59:59 today
		// and starts 00:00:00 six days earlier on that calendar, whatever the
		// host's zone says.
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

// ── using a reset card ─────────────────────────────────────────────────────

test("glmWallClockMs reads the vendor's UTC+8 stamps as instants", () => {
	assert.equal(providers.glmWallClockMs("2027-01-03 23:59:59"), Date.parse("2027-01-03T15:59:59Z"));
	assert.equal(providers.glmWallClockMs("2026-11-25"), Date.parse("2026-11-24T16:00:00Z"));
	assert.equal(providers.glmWallClockMs(" 2027-01-03T23:59:59 "), Date.parse("2027-01-03T15:59:59Z"));
	assert.equal(providers.glmWallClockMs("2026-13-01"), null);
	assert.equal(providers.glmWallClockMs("2026-02-31"), null, "an impossible day is not rolled into March");
	assert.equal(providers.glmWallClockMs("2026-04-31 12:00:00"), null);
	assert.equal(providers.glmWallClockMs("2026-11-25 25:00:00"), null);
	assert.equal(providers.glmWallClockMs(7), null);
	assert.equal(providers.glmWallClockMs(null), null);
});

test("useGlmResetCard spends one card by its record id and only trusts an explicit success", async () => {
	const wire = installWire({ glmResetUse: { code: 200, success: true, data: { lastWeekResetTime: "2027-01-03 20:00:00" } } });
	const card = { kind: "week", resetType: "WEEK", recordId: 16, grantType: "GLOBAL", expireTime: "2027-01-03 23:59:59", expireAt: 1798991999000 };
	const requestId = "11111111-2222-3333-4444-555555555555";
	const data = await providers.useGlmResetCard(globalThis.fetch, "https://open.bigmodel.cn/", "Bearer sk-glm", card, requestId);
	assert.deepEqual(data, { lastWeekResetTime: "2027-01-03 20:00:00" });
	assert.equal(wire.requests.length, 1, "exactly one request spends exactly one card");
	const call = wire.requests[0];
	assert.equal(call.method, "POST");
	assert.equal(call.url, "https://open.bigmodel.cn/api/biz/customer-package-reset/use", "the card is spent on the host that answered");
	assert.equal(call.headers.get("authorization"), "sk-glm", "the raw token, like every other GLM call");
	assert.equal(call.headers.get("content-type"), "application/json");
	assert.deepEqual(JSON.parse(call.body), {
		targetType: "PERSONAL",
		resetType: "WEEK",
		recordId: 16,
		grantType: "GLOBAL",
		requestId
	});

	// The endpoint answers HTTP 200 for failures too: only the envelope decides.
	for (const answer of [{ code: 200 }, { success: "true" }, { code: 500, success: false, msg: "reset record not found" }, null]) {
		wire.state.glmResetUse = answer;
		await assert.rejects(
			providers.useGlmResetCard(globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", card, requestId),
			(error) => error.code === "api-error" && /GLM reset card use/.test(error.message),
			JSON.stringify(answer) + " is not a use"
		);
	}
	wire.state.glmResetUse = { code: 500, success: false, msg: "reset record not found" };
	await assert.rejects(providers.useGlmResetCard(globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", card, requestId), /reset card use: reset record not found$/);
	for (const answer of [{ success: true }, { code: 0, success: true }, { code: 200, success: true, data: null }]) {
		wire.state.glmResetUse = answer;
		assert.equal(await providers.useGlmResetCard(globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", card, requestId), null, JSON.stringify(answer) + " is a use");
	}

	// A card without a grant type is spent without one.
	wire.state.glmResetUse = { code: 200, success: true, data: null };
	await providers.useGlmResetCard(globalThis.fetch, "https://api.z.ai", "sk-glm", { resetType: "FIVE_HOUR", recordId: 7, grantType: " " }, requestId);
	assert.deepEqual(JSON.parse(wire.requests.at(-1).body), {
		targetType: "PERSONAL",
		resetType: "FIVE_HOUR",
		recordId: 7,
		requestId
	});
});

test("useGlmResetCard never reaches the vendor without a record id, a request id or a usable host", async () => {
	const wire = installWire({});
	const good = { resetType: "WEEK", recordId: 16 };
	const attempts = [
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", { ...good, recordId: null }, "r1"],
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", { ...good, recordId: 0 }, "r1"],
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", { ...good, recordId: "16x" }, "r1"],
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", { ...good, recordId: undefined }, "r1"],
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", { ...good, resetType: "MONTHLY" }, "r1"],
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", good, ""],
		[globalThis.fetch, "https://open.bigmodel.cn", "sk-glm", good, undefined],
		[globalThis.fetch, "http://glm.example", "sk-glm", good, "r1"],
		[globalThis.fetch, "not a url", "sk-glm", good, "r1"],
		[globalThis.fetch, "", "sk-glm", good, "r1"]
	];
	for (const args of attempts) {
		await assert.rejects(
			providers.useGlmResetCard(...args),
			(error) => error.code === "api-error" && /GLM reset card use/.test(error.message),
			JSON.stringify(args.slice(1))
		);
	}
	assert.equal(wire.requests.length, 0, "nothing is sent, so nothing can be spent");
});

test("GLM reports the available wallet alongside the plan, or alone without an active plan", async () => {
	for (const plan of [true, false]) {
		const result = await providers.readGlm({
			config: { region: "bigmodel", apiKeyEnv: "ZAI_API_KEY" },
			resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
			fetchImpl: async url => jsonResponse(url.includes("query-customer-account-report")
				? { success: true, code: 200, data: { availableBalance: plan ? "" : 0, balance: "88.50", frozenBalance: "3" } }
				: url.includes("/quota/limit") ? (plan ? glmFixture() : { success: false, code: 1314 }) : {})
		});
		assert.equal(result.status, "ok");
		assert.deepEqual(result.balance, { amount: plan ? 88.5 : 0, currency: "CNY", details: { frozen: 3 } });
		assert.equal(result.windows.length > 0, plan);
	}
});

test("GLM wallet checks exclude custom origins and bad credentials even with ambiguous messages", async () => {
	const { readGlmBalance } = await import("../lib/providers/glm/account.js");
	const { glmMayHaveWallet } = await import("../lib/providers/glm/read.js");
	let calls = 0;
	assert.equal(await readGlmBalance(() => calls++, "https://proxy.invalid", "fake", 500), null);
	assert.equal(calls, 0);
	for (const code of [1001, 1302, 500]) assert.equal(glmMayHaveWallet({ success: false, code, msg: "no plan" }), false);
});
