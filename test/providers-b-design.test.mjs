// Design-audit regressions for area B: GLM Code Plan, Kimi Code, MiniMax, the
// dual-host rule, the shared helpers and the transport
// (audits/2026-12-18-design-b.md). Each test pins one behaviour a mature usage
// monitor is expected to have, next to the probe that showed the old one.

import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonResponse, loadProviders } from "./support/harness.mjs";

const providers = await loadProviders();
const { fetchJson, redactSecrets, retryAfterMs } = await import("../lib/providers/common.js");
const { glmEnvelopeFailure } = await import("../lib/providers/glm/read.js");

/** A resolver over one credential map. */
function resolver(map = {}) {
	return async (refs) => {
		for (const ref of refs) {
			if (Object.hasOwn(map, ref)) return { ref, value: map[ref] };
		}
		return null;
	};
}

/** A JSON `Response` with extra headers (a throttle's `Retry-After`). */
function jsonWithHeaders(body, status, headers) {
	return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

const GLM_QUOTA = { limits: [{ type: "TOKENS_LIMIT", unit: 3, percentage: 1 }, { type: "TOKENS_LIMIT", unit: 6, percentage: 2 }] };

// ── common helpers ─────────────────────────────────────────────────────────

test("toIso reads a numeric value as an epoch only when it can be a reset time", () => {
	// `20260101` is a calendar stamp, not 20 million seconds into 1970.
	assert.equal(providers.toIso("20260101"), null);
	assert.equal(providers.toIso("20261218"), null);
	assert.equal(providers.toIso(1), null);
	assert.equal(providers.toIso(999), null);
	assert.equal(providers.toIso(new Date(0)), null);
	// Real vendor values keep working: milliseconds, seconds, numeric strings.
	assert.equal(providers.toIso(1794070179518), "2026-11-07T16:49:39.518Z");
	assert.equal(providers.toIso(4070908800), "2099-01-01T00:00:00.000Z");
	assert.equal(providers.toIso("1794070179518"), "2026-11-07T16:49:39.518Z");
});

test("toIso reads a zone-less wall-clock stamp as UTC, whatever the host's time zone", () => {
	const previous = process.env.TZ;
	try {
		for (const zone of ["Asia/Shanghai", "America/New_York", "UTC"]) {
			process.env.TZ = zone;
			assert.equal(providers.toIso("2026-12-25T10:00:00"), "2026-12-25T10:00:00.000Z", zone);
			assert.equal(providers.toIso("2026-12-25 10:00:00"), "2026-12-25T10:00:00.000Z", zone);
			assert.equal(providers.toIso("2026-12-25"), "2026-12-25T00:00:00.000Z", zone);
		}
	} finally {
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	}
	// A zoned string is still read with its own offset, and an impossible
	// date has no instant.
	assert.equal(providers.toIso("2026-12-25T10:00:00+08:00"), "2026-12-25T02:00:00.000Z");
	assert.equal(providers.toIso("2026-02-31T10:00:00"), null);
	assert.equal(providers.toIso("2026-13-01"), null);
});

test("redactSecrets removes the credential a vendor echoes and the vendor key shapes it does not know", () => {
	const glmKey = "a1b2c3d4e5f60718293a4b5c6d7e8f90.AbCdEfGhIjKlMnOp";
	const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N";
	// The exact credential, with or without a stored Bearer prefix.
	assert.equal(redactSecrets(`token ${glmKey} rejected`, [glmKey]), "token [redacted-key] rejected");
	assert.equal(redactSecrets(`token ${glmKey} rejected`, [`Bearer ${glmKey}`]), "token [redacted-key] rejected");
	// A key of another account, by shape.
	assert.equal(redactSecrets(`bad key ${jwt}`, []), "bad key [redacted-key]");
	assert.equal(redactSecrets(`bad key ${glmKey}`, []), "bad key [redacted-key]");
	// Ordinary text and short values are left alone; non-strings are safe.
	assert.equal(redactSecrets("invalid api key: check KIMI_API_KEY", ["sk-1"]), "invalid api key: check KIMI_API_KEY");
	assert.equal(redactSecrets(null, ["sk-123456789"]), "");
});

test("a transport failure says which failure it was: a timeout, an abort, or the system error code", async () => {
	const timeout = new DOMException("The operation was aborted due to timeout", "TimeoutError");
	await assert.rejects(fetchJson(async () => { throw timeout; }, "https://api.z.ai/api/x", {}, "GLM Code Plan (https://api.z.ai)"), /timed out$/);
	const aborted = new DOMException("The operation was aborted", "AbortError");
	await assert.rejects(fetchJson(async () => { throw aborted; }, "https://api.z.ai/api/x", {}, "GLM"), /: aborted$/);
	// undici's `fetch failed` carries the reason in `cause`; without it the
	// user cannot tell DNS from a refused connection.
	const dns = new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.z.ai"), { code: "ENOTFOUND" }) });
	await assert.rejects(fetchJson(async () => { throw dns; }, "https://api.z.ai/api/x", {}, "GLM Code Plan (https://api.z.ai)"), (error) => {
		assert.equal(error.code, "network-error");
		assert.equal(providers.isTransientProviderError(error), true);
		assert.equal(error.message, "GLM Code Plan (https://api.z.ai): fetch failed (ENOTFOUND)");
		return true;
	});
	// A plain error without a cause keeps its text.
	await assert.rejects(fetchJson(async () => { throw new TypeError("fetch failed"); }, "https://api.z.ai/api/x", {}, "Kimi Code"), (error) => {
		assert.equal(error.message, "Kimi Code: fetch failed");
		return true;
	});
});

// ── transport: Retry-After ─────────────────────────────────────────────────

test("a throttle's Retry-After is parsed and carried on the error, and nowhere else", async () => {
	const at = Date.now();
	// Delay-seconds and HTTP-date forms (RFC 9110 §10.2.3); an HTTP-date has
	// whole seconds, so the delay is just under the minute.
	assert.equal(retryAfterMs({ status: 429, headers: new Headers({ "retry-after": "120" }) }, at), 120_000);
	const dated = retryAfterMs({ status: 503, headers: new Headers({ "retry-after": new Date(at + 60_000).toUTCString() }) }, at);
	assert.ok(dated !== null && dated > 58_000 && dated <= 60_000, `HTTP-date delay ≈ 60 s, got ${dated}`);
	// Absent, malformed, past, over a day, or on a status that is not a throttle.
	assert.equal(retryAfterMs({ status: 429, headers: new Headers() }, at), null);
	assert.equal(retryAfterMs({ status: 429, headers: new Headers({ "retry-after": "soon" }) }, at), null);
	assert.equal(retryAfterMs({ status: 429, headers: new Headers({ "retry-after": new Date(at - 1000).toUTCString() }) }, at), null);
	assert.equal(retryAfterMs({ status: 429, headers: new Headers({ "retry-after": "90000" }) }, at), null);
	assert.equal(retryAfterMs({ status: 500, headers: new Headers({ "retry-after": "120" }) }, at), null);

	// fetchJson records it on the http-error, and the two-host reader keeps it
	// through its re-throw so the host can wait that long instead of a fixed
	// poll interval.
	const throttled = async () => jsonWithHeaders({ error: "slow down" }, 429, { "retry-after": "120" });
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "cn" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl: throttled
	}), (error) => {
		assert.equal(error.code, "http-error");
		assert.equal(error.httpStatus, 429);
		assert.equal(error.transient, true);
		assert.equal(error.retryAfterMs, 120_000);
		return true;
	});
	const plain = async () => jsonResponse({ error: "boom" }, 500);
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "cn" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl: plain
	}), (error) => {
		assert.equal("retryAfterMs" in error, false, "a failure without the header does not invent one");
		return true;
	});
});

test("an error body that echoes a vendor key shape is redacted by the transport itself", async () => {
	const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N";
	const glmKey = "a1b2c3d4e5f60718293a4b5c6d7e8f90.AbCdEfGhIjKlMnOp";
	await assert.rejects(fetchJson(async () => jsonResponse({ error: `login fail: not valid jwt ${jwt}` }, 401), "https://api.minimax.io/x", {}, "MiniMax"), (error) => {
		assert.equal(error.message, "MiniMax 401: login fail: not valid jwt [redacted-key]");
		assert.equal(error.body.includes(jwt), false, "the raw excerpt on the error is redacted too");
		return true;
	});
	await assert.rejects(fetchJson(async () => jsonResponse({ error: `invalid token ${glmKey}` }, 401), "https://api.z.ai/x", {}, "GLM"), (error) => {
		assert.equal(error.message.includes(glmKey), false);
		return true;
	});
});

// ── the dual-host rule and its messages ────────────────────────────────────

test("GLM forwards the token only when the envelope says the site has no plan for the key", async () => {
	const config = { apiKeyEnv: "ZAI_API_KEY", region: "auto" };
	const resolveCredential = resolver({ ZAI_API_KEY: "sk-glm" });
	const probe = async (first) => {
		const quotaCalls = [];
		const fetchImpl = async (url) => {
			if (!String(url).includes("/quota/limit")) return jsonResponse({});
			quotaCalls.push(new URL(String(url)).host);
			return String(url).includes("api.z.ai") ? jsonResponse(first) : jsonResponse(GLM_QUOTA);
		};
		try {
			const result = await providers.readGlm({ config, resolveCredential, fetchImpl });
			return { ok: true, kind: result.meta.regionKind, quotaCalls };
		} catch (error) {
			return { ok: false, code: error.code, transient: error.transient, message: error.message, quotaCalls };
		}
	};
	const other = ["api.z.ai", "open.bigmodel.cn"];

	// The documented "no plan here" answers move on to the other version.
	assert.deepEqual(await probe({ success: false, msg: "当前用户不存在coding plan" }), { ok: true, kind: "bigmodel", quotaCalls: other });
	assert.deepEqual(await probe({ code: 1000, msg: "Authorization Token 非法或过期" }), { ok: true, kind: "bigmodel", quotaCalls: other }, "an auth failure without `success` is classified by its code");
	assert.deepEqual(await probe({ success: false, msg: "user does not have a coding plan" }), { ok: true, kind: "bigmodel", quotaCalls: other });
	assert.deepEqual(await probe({ success: false, code: 1309, msg: "您的 GLM Coding Plan 套餐已到期" }), { ok: true, kind: "bigmodel", quotaCalls: other }, "an expired plan on this site is the other site's to answer");

	// A throttle is transient and final for this read: the token stays.
	const throttle = await probe({ success: false, code: 1002, msg: "您的API调用过于频繁,请稍后重试" });
	assert.equal(throttle.ok, false);
	assert.equal(throttle.code, "api-error");
	assert.equal(throttle.transient, true);
	assert.deepEqual(throttle.quotaCalls, ["api.z.ai"]);
	const throttleByText = await probe({ success: false, msg: "您的账户已达到速率限制，请您控制请求频率" });
	assert.deepEqual([throttleByText.transient, throttleByText.quotaCalls], [true, ["api.z.ai"]]);

	// So is the vendor's own failure.
	const server = await probe({ success: false, code: 1200, msg: "API 调用失败" });
	assert.deepEqual([server.code, server.transient, server.quotaCalls], ["api-error", true, ["api.z.ai"]]);
	const serverByText = await probe({ success: false, msg: "系统异常,请稍后重试" });
	assert.deepEqual([serverByText.transient, serverByText.quotaCalls], [true, ["api.z.ai"]]);

	// Any other account state is the user's to see, on this site's word alone.
	const unpaid = await probe({ success: false, code: 1113, msg: "您的账户已欠费，请充值后重试" });
	assert.deepEqual([unpaid.code, unpaid.transient, unpaid.quotaCalls], ["api-error", false, ["api.z.ai"]]);
	assert.match(unpaid.message, /欠费/);
	const unknown = await probe({ success: false, msg: "something new" });
	assert.deepEqual([unknown.code, unknown.transient, unknown.quotaCalls], ["api-error", false, ["api.z.ai"]]);

	// The classifier itself: a quota payload is not a failure envelope.
	assert.equal(glmEnvelopeFailure({ success: true, limits: [] }), null);
	assert.equal(glmEnvelopeFailure({ code: 200, data: GLM_QUOTA }), null);
	assert.equal(glmEnvelopeFailure(GLM_QUOTA), null);
	assert.equal(glmEnvelopeFailure(null), null);
	assert.deepEqual(glmEnvelopeFailure({ error: { code: "1001", message: "Header 中未收到 Authentication 参数" } }), {
		rejected: true,
		transient: false,
		message: "Header 中未收到 Authentication 参数"
	});
});

test("GLM's failure message names each version once, not the provider twice", async () => {
	const fetchImpl = async (url) => jsonResponse(
		String(url).includes("api.z.ai") ? { error: "invalid token" } : { error: "no plan" },
		String(url).includes("api.z.ai") ? 401 : 403
	);
	await assert.rejects(providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl
	}), (error) => {
		assert.match(error.message, /^GLM Code Plan：国际版（api\.z\.ai）: 401: invalid token；国内版（open\.bigmodel\.cn）: 403: no plan$/);
		assert.equal(error.message.includes("GLM Code Plan ("), false, "the transport label is not repeated inside the summary");
		return true;
	});
	const single = async () => jsonResponse({ error: "invalid token" }, 401);
	await assert.rejects(providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl: single
	}), (error) => {
		assert.equal(error.message, "GLM Code Plan (https://api.z.ai): 401: invalid token");
		return true;
	});
});

test("a vendor that echoes the credential never sees it again in the error text or the diagnostics", async () => {
	const glmKey = "a1b2c3d4e5f60718293a4b5c6d7e8f90.AbCdEfGhIjKlMnOp";
	const glmFetch = async (url) => jsonResponse(
		{ error: `invalid token ${glmKey}` },
		String(url).includes("api.z.ai") ? 401 : 403
	);
	await assert.rejects(providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" },
		resolveCredential: resolver({ ZAI_API_KEY: glmKey }),
		fetchImpl: glmFetch
	}), (error) => {
		assert.equal(JSON.stringify(error).includes(glmKey), false, "neither the message nor `meta.attempts` carries the key");
		assert.equal(JSON.stringify(error.meta.attempts).includes("[redacted-key]"), true);
		return true;
	});
	// The envelope's `msg` is redacted the same way.
	const envelope = async (url) => jsonResponse({ success: false, msg: `token ${glmKey} 无效` });
	await assert.rejects(providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: glmKey }),
		fetchImpl: envelope
	}), (error) => {
		assert.equal(JSON.stringify(error).includes(glmKey), false);
		return true;
	});

	const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N";
	const mmFetch = async () => jsonResponse({ base_resp: { status_code: 1004, status_msg: `login fail: not valid jwt ${jwt}` } });
	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: jwt }),
		fetchImpl: mmFetch
	}), (error) => {
		assert.equal(JSON.stringify(error).includes(jwt), false);
		assert.match(error.message, /both api\.minimax\.io and api\.minimaxi\.com answered "login fail: not valid jwt \[redacted-key\]"/);
		return true;
	});
});

test("the region badge names the version whose host answered, for a documented base with a path too", () => {
	assert.equal(providers.kimiBaseKind("https://api.kimi.com"), "cn");
	assert.equal(providers.kimiBaseKind("https://api.kimi.com/coding"), "cn");
	assert.equal(providers.kimiBaseKind("https://api.kimi.com/coding/v1"), "cn");
	assert.equal(providers.kimiBaseKind("https://api.kimi.ai/"), "intl");
	assert.equal(providers.kimiBaseKind("https://proxy.example/kimi/coding/v1"), "custom");
	assert.equal(providers.minimaxBaseKind("https://api.minimax.io"), "intl");
	assert.equal(providers.minimaxBaseKind("https://api.minimax.io/v1"), "intl");
	assert.equal(providers.minimaxBaseKind("https://api.minimaxi.com/"), "cn");
	assert.equal(providers.minimaxBaseKind("https://api.minimax.cn"), "cn");
	assert.equal(providers.minimaxBaseKind("https://proxy.example"), "custom");
});

// ── GLM: region inference, quota and statistics ────────────────────────────

test("a direct GLM caller without a chosen ref reads the China-named key first, as the README's order says", async () => {
	const both = { ZAI_API_KEY: "sk-intl", ZAI_CODING_CN_API_KEY: "sk-cn" };
	const wireFor = (fetchImpl) => {
		const urls = [];
		return {
			urls,
			fetchImpl: async (url) => {
				urls.push(String(url));
				return fetchImpl(url);
			}
		};
	};
	// The schema default is a placeholder: the documented order is
	// ZAI_CODING_CN_API_KEY before ZAI_API_KEY.
	const placeholder = wireFor(async () => jsonResponse(GLM_QUOTA));
	const byDefault = await providers.readGlm({ config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" }, resolveCredential: resolver(both), fetchImpl: placeholder.fetchImpl });
	assert.equal(byDefault.account.ref, "ZAI_CODING_CN_API_KEY");
	assert.equal(byDefault.meta.regionKind, "bigmodel");
	assert.equal(placeholder.urls[0].includes("open.bigmodel.cn"), true, "the China host is asked first");
	// A ref the caller chose stays first.
	const chosen = wireFor(async () => jsonResponse(GLM_QUOTA));
	const byChoice = await providers.readGlm({ config: { apiKeyEnv: "MY_OWN_GLM_KEY", region: "auto" }, resolveCredential: resolver({ ...both, MY_OWN_GLM_KEY: "sk-mine" }), fetchImpl: chosen.fetchImpl });
	assert.equal(byChoice.account.ref, "MY_OWN_GLM_KEY");
	// Without the China key the international one is read as before.
	const intl = await providers.readGlm({ config: { apiKeyEnv: "ZAI_API_KEY", region: "auto" }, resolveCredential: resolver({ ZAI_API_KEY: "sk-intl" }), fetchImpl: async () => jsonResponse(GLM_QUOTA) });
	assert.equal(intl.account.ref, "ZAI_API_KEY");
});

test("GLM percentages sent with a percent sign are read, not dropped", () => {
	const windows = providers.normalizeGlmUsage({ limits: [{ type: "TOKENS_LIMIT", unit: 3, percentage: "40.5%" }, { type: "TOKENS_LIMIT", unit: 6, percentage: 52 }] });
	assert.deepEqual(windows.map((window) => [window.key, window.percent]), [["five-hour", 40.5], ["weekly", 52]]);
});

test("the GLM usage window ends today: a yearly plan in its third month asks for the last 31 days, not a future one", () => {
	const { glmUsageRange, glmMonitorStamp } = providers;
	const march = glmUsageRange({ currentRenewTime: "2026-01-01", nextRenewTime: "2027-01-01" }, Date.parse("2026-03-18T04:00:00Z"));
	assert.equal(glmMonitorStamp(march.start), "2026-02-16 00:00:00");
	assert.equal(glmMonitorStamp(march.end), "2026-03-18 23:59:59");
	assert.equal(march.rangeDays, 31);
	assert.equal(march.partial, true);
	assert.equal(march.rangeEnd, "2027-01-01", "the label still names the renewal date");
	// The last month of a yearly plan covers the period's own last 31 days,
	// which is what the label "本订阅周期最近 31 天" promises.
	const december = glmUsageRange({ currentRenewTime: "2026-01-01", nextRenewTime: "2027-01-01" }, Date.parse("2026-12-20T04:00:00Z"));
	assert.equal(glmMonitorStamp(december.start), "2026-11-20 00:00:00");
	assert.equal(glmMonitorStamp(december.end), "2026-12-20 23:59:59");
	// A period that has not opened yet (the host clock behind the vendor's)
	// has nothing to ask for: the seven-day fallback answers.
	const ahead = glmUsageRange({ currentRenewTime: "2027-01-01", nextRenewTime: "2027-02-01" }, Date.parse("2026-03-18T04:00:00Z"));
	assert.equal(ahead.rangeDays, 7);
	assert.equal(ahead.rangeStart, null);
});

test("a quota that arrived is never outlived by a hanging subscription, reset-card or usage endpoint", async () => {
	const started = Date.now();
	const fetchImpl = async (url) => {
		if (String(url).includes("/quota/limit")) return jsonResponse(GLM_QUOTA);
		// The auxiliary planes never answer.
		return new Promise(() => {});
	};
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl,
		auxBudgetMs: 120
	});
	assert.equal(result.status, "ok");
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly"]);
	assert.equal(result.meta.usage, undefined);
	assert.equal(result.meta.subscription, undefined);
	assert.equal(result.meta.resetCards, undefined);
	assert.ok(Date.now() - started < 5_000, "the read ends with its budget, not with the host's 20 s timeout");
	assert.equal(result.plan.periodStart, null);
	assert.equal(result.plan.periodEnd, null);
});

test("the canonical GLM plan carries the billing period the subscription named", async () => {
	const subscription = {
		code: 200,
		success: true,
		data: [{ productName: "GLM Coding Pro", status: "VALID", inCurrentPeriod: true, billingCycle: "monthly", currentRenewTime: "2026-11-25", nextRenewTime: "2026-12-25", autoRenew: 1 }]
	};
	const fetchImpl = async (url) => {
		if (String(url).includes("/quota/limit")) return jsonResponse({ ...GLM_QUOTA, level: "pro" });
		if (String(url).includes("/subscription/list")) return jsonResponse(subscription);
		return jsonResponse({});
	};
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl
	});
	assert.deepEqual(result.plan, {
		id: null,
		name: "pro",
		status: null,
		// BigModel's UTC+8 stamps as instants.
		periodStart: "2026-11-24T16:00:00.000Z",
		periodEnd: "2026-12-24T16:00:00.000Z",
		totalCredits: null
	});
});

test("the credit-usage total prefers the vendor's own total over a truncated model list", async () => {
	const fetchImpl = async (url) => {
		if (String(url).includes("/quota/limit")) return jsonResponse({ level: "pro", limits: [{ type: "CREDIT_LIMIT", unit: 3, usage: 10, currentValue: 1, remaining: 9, percentage: 10 }] });
		if (String(url).includes("/usage-detail")) {
			return jsonResponse({
				code: 200,
				success: true,
				data: {
					summary: { totalCredits: { value: "10" } },
					modelUsage: {
						totalUsage: { totalTokens: 1_000_000, totalCredits: "10" },
						// The vendor lists the top models only.
						modelDataList: [{ modelName: "GLM-5.4", totalTokens: 400_000 }, { modelName: "GLM-5.3-Flash", totalTokens: 100_000 }]
					}
				}
			});
		}
		return jsonResponse({});
	};
	const result = await providers.readGlm({
		config: { apiKeyEnv: "ZAI_API_KEY", region: "zai" },
		resolveCredential: resolver({ ZAI_API_KEY: "sk-glm" }),
		fetchImpl
	});
	assert.equal(result.meta.usage.totalTokens, 1_000_000);
	// Shares stay relative to the vendor's total, so a truncated list does not
	// claim the whole period.
	assert.deepEqual(result.meta.usage.models.map((model) => [model.model, model.share]), [["GLM-5.4", 40], ["GLM-5.3-Flash", 10]]);
});

// ── Kimi Code ──────────────────────────────────────────────────────────────

test("a week- or month-long Kimi counter is never shown as the five-hour window for lack of a known unit", () => {
	const weekly = providers.normalizeKimiUsage({ limits: [{ window: { duration: 1, timeUnit: "TIME_UNIT_WEEK" }, detail: { limit: "1000", used: "400" } }] });
	assert.deepEqual(weekly.map((window) => [window.key, window.percent]), [["weekly", 40]]);
	const monthly = providers.normalizeKimiUsage({ limits: [{ window: { duration: 1, timeUnit: "TIME_UNIT_MONTH" }, detail: { limit: "1000", used: "400" } }] });
	assert.deepEqual(monthly.map((window) => [window.key, window.percent]), [["weekly", 40]], "a month counter stands in for the weekly window, as a 30-day row does");
	const session = providers.normalizeKimiUsage({ limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_SECOND" }, detail: { limit: "1000", used: "400" } }] });
	assert.deepEqual(session.map((window) => [window.key, window.percent]), [["five-hour", 40]]);
});

test("a Kimi zone-less reset stamp does not move with the host's time zone", () => {
	const previous = process.env.TZ;
	try {
		process.env.TZ = "America/Los_Angeles";
		const [window] = providers.normalizeKimiUsage({ usages: { limit_5h: { used_ratio: 0.5, reset_time: "2099-02-07 12:00:00" } } });
		assert.equal(window.resetsAt, "2099-02-07T12:00:00.000Z");
	} finally {
		if (previous === undefined) delete process.env.TZ;
		else process.env.TZ = previous;
	}
});

// ── MiniMax ────────────────────────────────────────────────────────────────

const MINIMAX_EPOCH = 4070908800000;

test("a small weekly remainder beside a millisecond five-hour remainder reads in the same unit", () => {
	const now = MINIMAX_EPOCH + 1_000_000;
	// 9,000,000 can only be milliseconds of a five-hour window; the weekly
	// 600,000 beside it is therefore ten minutes in milliseconds, not the
	// 6.9 days a seconds reading would make of it.
	const ms = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "general", current_interval_remaining_percent: "50", remains_time: 9_000_000, current_weekly_remaining_percent: "80", weekly_remains_time: 600_000 }]
	}, now);
	assert.equal(ms.windows[1].resetsAt, new Date(now + 600_000).toISOString());
	assert.equal(ms.windows[0].resetsAt, new Date(now + 9_000_000).toISOString());
	// Seconds are still the documented reading when nothing says otherwise.
	const seconds = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "general", current_interval_remaining_percent: "50", remains_time: 9000, current_weekly_remaining_percent: "80", weekly_remains_time: 600 }]
	}, now);
	assert.equal(seconds.windows[0].resetsAt, new Date(now + 9_000_000).toISOString());
	assert.equal(seconds.windows[1].resetsAt, new Date(now + 600_000).toISOString());
	// A value that fits no reading of its window names no reset time rather
	// than one far in the future.
	const bogus = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "general", current_interval_remaining_percent: "50", remains_time: 1e13 }]
	}, now);
	assert.equal(bogus.windows[0].resetsAt, null);
});
