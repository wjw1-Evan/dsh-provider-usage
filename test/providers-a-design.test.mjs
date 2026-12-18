// Design-review regressions for provider area A (DeepSeek, OpenCode GO,
// Command Code, the OpenCode console readers and the x-opencode-session fix).
//
// Each case pins a behaviour a mature usage monitor is expected to have and
// that the previous implementation got wrong; the audit is
// audits/2026-12-18-design-a.md (the id in each test name is its flaw id).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { consoleUsageFixture, jsonResponse, loadProviders, usagePayload } from "./support/harness.mjs";

const providers = await loadProviders();
const consoleMod = await import("../lib/opencode-console.js");
const session = await import("../lib/opencode-session.js");

/** A resolver over one credential map. */
function resolver(map = {}) {
	return async (refs) => {
		for (const ref of refs) {
			if (Object.hasOwn(map, ref)) return { ref, value: map[ref] };
		}
		return null;
	};
}

const packageVersion = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

// ── DeepSeek ────────────────────────────────────────────────────────────────

test("A-1 an exhausted DeepSeek account (no balance row, is_available false) reads as 0.00, not as a broken provider", () => {
	// DeepSeek documents `is_available` as "the balance is sufficient for API
	// calls"; an account at zero has no currency row to send. That used to be
	// an `invalid-response` error card exactly when the user needs the number.
	const reading = providers.normalizeDeepseekBalance({ is_available: false, balance_infos: [] });
	assert.deepEqual(reading, { amount: 0, currency: "CNY", granted: null, toppedUp: null, available: false });
	// Rows that exist but are unusable count as "no row" the same way.
	assert.equal(providers.normalizeDeepseekBalance({ is_available: false, balance_infos: [{ currency: "CNY", total_balance: "n/a" }] }).amount, 0);
	// Without the vendor's own verdict an empty answer is still malformed.
	assert.throws(() => providers.normalizeDeepseekBalance({ is_available: true, balance_infos: [] }), /no balance/);
	assert.throws(() => providers.normalizeDeepseekBalance({ balance_infos: [] }), /no balance/);
});

test("A-1 the exhausted account keeps the unavailable hint through the full read", async () => {
	const result = await providers.readDeepSeek({
		config: {},
		resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-x" }),
		fetchImpl: async () => jsonResponse({ is_available: false, balance_infos: [] }),
		warn: () => {}
	});
	assert.equal(result.status, "ok");
	assert.equal(result.balance.amount, 0);
	// The split fields the vendor did not send stay absent; the hint is what matters.
	assert.deepEqual(result.balance.details, { available: false });
});

test("A-2 a failed DSH account balance query is transient: the last good balance stays instead of an error card", async () => {
	// DSH's `deepseekAccount.getBalance` answers `{ status: "failed" }` for
	// every non-auth failure (network, timeout, 5xx, a changed schema) and
	// keeps its own last numbers through one; a rejected grant never lands
	// here (the service expires it and answers null).
	const service = { getBalance: async () => ({ status: "failed" }) };
	await assert.rejects(
		() => providers.readDeepSeek({ config: {}, service, resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-x" }) }),
		(error) => {
			assert.match(error.message, /balance query failed/);
			assert.equal(providers.isTransientProviderError(error), true);
			return true;
		}
	);
});

test("A-3 the DSH account service sees this plugin's version, not 0.0.0", async () => {
	const seen = [];
	await providers.readDeepSeek({
		config: {},
		service: { getBalance: async (client) => { seen.push(client); return null; } },
		resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-x" }),
		fetchImpl: async () => jsonResponse({ is_available: true, balance_infos: [{ currency: "CNY", total_balance: "1" }] }),
		warn: () => {}
	});
	assert.equal(seen[0].version, packageVersion);
	assert.notEqual(seen[0].version, "0.0.0");
});

test("A-4 a base URL pasted from a model route (the chat endpoint) still finds the balance endpoint", () => {
	assert.equal(providers.deepseekBalanceUrl("https://api.deepseek.com/v1/chat/completions"), "https://api.deepseek.com/user/balance");
	assert.equal(providers.deepseekBalanceUrl("https://api.deepseek.com/chat/completions/"), "https://api.deepseek.com/user/balance");
	assert.equal(providers.deepseekBalanceUrl("https://api.deepseek.com/v1"), "https://api.deepseek.com/user/balance");
});

// ── Command Code ────────────────────────────────────────────────────────────

/** A Command Code wire whose credits endpoint answers `credits`. */
function commandCodeWire(credits) {
	return async (url) => {
		if (url.includes("/alpha/whoami")) return jsonResponse({ success: true, user: { id: "u", name: "n" } });
		if (url.includes("/alpha/billing/subscriptions")) {
			return jsonResponse({ success: true, data: { id: "s", status: "active", planId: "individual-goat", currentPeriodStart: "2026-11-01T00:00:00Z", currentPeriodEnd: "2026-11-30T00:00:00Z" } });
		}
		if (url.includes("/alpha/billing/credits")) return credits();
		if (url.includes("/alpha/usage/summary")) {
			return jsonResponse({ totalCount: 1, totalCost: 1, totalMonthlyCredits: 1, totalTokens: 10, totalTokensIn: 9, totalTokensOut: 1, periodBasis: "billing-period", periodStart: "2026-11-01T00:00:00Z" });
		}
		throw new Error(`unexpected fetch: ${url}`);
	};
}

test("A-5 a Command Code throttle spelled as a success:false envelope is transient, like HTTP 429 would be", async () => {
	// The vendor reports a rate limit inside HTTP 200; on the HTTP path the
	// same condition is a 429 and keeps the last good numbers. The envelope
	// must not turn it into an error card.
	for (const envelope of [
		{ success: false, error: { code: "RATE_LIMITED", message: "Too Many Requests" } },
		{ success: false, error: { code: 429, message: "slow down" } },
		{ success: false, message: "rate limited, retry later" },
		{ success: false, type: "ServiceUnavailable", message: "please retry" },
		{ success: false, error: { message: "Internal server error" } }
	]) {
		await assert.rejects(
			() => providers.readCommandCode({ config: {}, resolveCredential: resolver({ COMMANDCODE_API_KEY: "k" }), warn: () => {}, fetchImpl: commandCodeWire(() => jsonResponse(envelope)) }),
			(error) => {
				assert.equal(error.code, "invalid-response");
				assert.equal(error.transient, true, JSON.stringify(envelope));
				return true;
			}
		);
	}
});

test("A-5 a Command Code refusal envelope stays a hard failure", async () => {
	for (const envelope of [
		{ success: false, error: { code: "FORBIDDEN", message: "no access to billing" } },
		{ success: false, error: { message: "invalid api key" } },
		{ success: false, error: { code: "USAGE_LIMIT_REACHED", message: "limit reached for this plan" } }
	]) {
		await assert.rejects(
			() => providers.readCommandCode({ config: {}, resolveCredential: resolver({ COMMANDCODE_API_KEY: "k" }), warn: () => {}, fetchImpl: commandCodeWire(() => jsonResponse(envelope)) }),
			(error) => {
				assert.notEqual(error.transient, true, JSON.stringify(envelope));
				return true;
			}
		);
	}
});

// ── OpenCode GO: the dsh-opencode-go service ────────────────────────────────

/** A loader entry shaped like an installed, enabled dsh-opencode-go. */
const goEntry = { found: true, enabled: true, ref: "OPENCODE_GO_API_KEY", baseURL: "https://opencode.ai/inference/go", account: { ref: "OPENCODE_GO_API_KEY", id: null, name: "" } };

test("A-6 a dsh-opencode-go service that timed out is skipped on the next read instead of costing its budget every poll", async () => {
	let calls = 0;
	const service = { read: () => { calls += 1; return new Promise(() => {}); } };
	const fetchImpl = async () => jsonResponse(usagePayload());
	const input = {
		config: { source: "opencode-go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: goEntry,
		service,
		fetchImpl,
		warn: () => {},
		serviceTimeoutMs: 20,
		serviceBackoffMs: 60_000
	};
	const first = await providers.readOpencodeGo(input);
	assert.equal(first.source, "builtin", "the built-in endpoint answered after the timeout");
	assert.equal(first.fallback.from, "opencode-go");
	assert.equal(first.fallback.reason, "read-failed");
	assert.match(first.fallback.message, /did not answer in time/);
	assert.equal(calls, 1);

	// Second read within the pause: the service is not consulted at all, so
	// the fallback has the whole read budget.
	const started = Date.now();
	const second = await providers.readOpencodeGo(input);
	assert.ok(Date.now() - started < input.serviceTimeoutMs, "no wait on the timed-out service");
	assert.equal(calls, 1, "the service was skipped");
	assert.equal(second.source, "builtin");
	assert.match(second.fallback.message, /skipped for \d+ more s/);

	// A service that answers with an error (not a timeout) is retried next time.
	let failing = 0;
	const failingService = { read: async () => { failing += 1; throw new Error("boom"); } };
	const third = await providers.readOpencodeGo({ ...input, service: failingService });
	const fourth = await providers.readOpencodeGo({ ...input, service: failingService });
	assert.equal(failing, 2, "an errored read is retried on the next poll");
	assert.equal(third.source, "builtin");
	assert.equal(fourth.source, "builtin");

	// A zero pause disables the skip (and a recovered service is used again).
	const recovered = await providers.readOpencodeGo({ ...input, service: { read: async () => usagePayload() } });
	assert.equal(recovered.source, "opencode-go");
});

test("A-7 a console token read that only failed on the wire is marked transient so the host can carry the label", async () => {
	const config = {
		source: "builtin",
		apiKeyEnv: "OPENCODE_GO_API_KEY",
		baseUrl: "https://opencode.ai/inference/go",
		console: { enabled: true, apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }
	};
	const resolveCredential = resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "st-console" });
	const transient = await providers.readOpencodeGo({
		config,
		resolveCredential,
		entry: null,
		fetchImpl: async (url) => {
			if (String(url).includes("/usage/export")) throw new TypeError("fetch failed");
			if (String(url).includes("/billing/status")) return jsonResponse({ availableMicroCents: "100000000" });
			return jsonResponse(usagePayload());
		}
	});
	assert.equal(transient.meta.opencodeUsage.ok, false);
	assert.equal(transient.meta.opencodeUsage.transient, true, "a wire failure is transient");
	assert.equal("tokensUsed" in transient.windows.find((window) => window.key === "monthly"), false);
	const refused = await providers.readOpencodeGo({
		config,
		resolveCredential,
		entry: null,
		fetchImpl: async (url) => {
			if (String(url).includes("/usage/export")) return jsonResponse({ _tag: "Forbidden" }, 403);
			if (String(url).includes("/billing/status")) return jsonResponse({ availableMicroCents: "100000000" });
			return jsonResponse(usagePayload());
		}
	});
	assert.equal(refused.meta.opencodeUsage.reason, "console-unauthorized");
	assert.equal(refused.meta.opencodeUsage.transient, undefined, "a refused session is a setup state, not a blip");
});

// ── OpenCode console usage reader ───────────────────────────────────────────

const csvHeader = "day,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens";
const csvRow = "2099-08-01,opencode-go,deepseek-v4.1-flash,1,100,10,1000,50,0";

/** `readOpencodeUsage` input over one explicit console token and a wire. */
function usageInput(fetchImpl, extra = {}) {
	return {
		config: { apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" },
		resolveCredential: resolver({ OPENCODE_CONSOLE_TOKEN: "st-console" }),
		from: "2099-07-22",
		to: "2099-08-21",
		fetchImpl,
		...extra
	};
}

test("A-8 a UTF-8 BOM in front of the CSV header does not hide the day column", async () => {
	const result = await consoleMod.readOpencodeUsage(usageInput(async () => new Response(`\uFEFF${csvHeader}\r\n${csvRow}\r\n`, { status: 200 })));
	assert.equal(result.tokensUsed, 1160);
});

test("A-9 an empty or inverted period is refused instead of summing to a false zero", async () => {
	for (const [from, to] of [["2099-08-21", "2099-08-21"], ["2099-08-22", "2099-08-21"], ["2026-02-30", "2099-08-21"], ["2099-13-01", "2099-08-21"]]) {
		await assert.rejects(
			() => consoleMod.readOpencodeUsage(usageInput(async () => new Response(`${csvHeader}\r\n${csvRow}\r\n`, { status: 200 }), { from, to })),
			(error) => {
				assert.equal(error.code, "invalid-range", `${from}..${to}`);
				assert.equal(error.name, "ConsoleError");
				return true;
			}
		);
	}
});

test("A-10 a team-sized CSV export is summed; only a body over 8 MiB is a malformed answer", async () => {
	const filler = Array.from({ length: 9000 }, (_, index) => `2099-08-01,opencode-go,model-${index}-${"y".repeat(240)},1,1,1,0,0,0`).join("\r\n");
	const big = `${csvHeader}\r\n${csvRow}\r\n${filler}`;
	assert.ok(Buffer.byteLength(big) > 2 * 1024 * 1024, "the fixture is over the old 2 MiB JSON cap");
	const result = await consoleMod.readOpencodeUsage(usageInput(async () => new Response(big, { status: 200 })));
	assert.equal(result.tokensUsed, 1160 + 9000 * 2);
	const tooBig = `${csvHeader}\r\n${Array.from({ length: 60000 }, (_, index) => `2099-08-01,opencode-go,model-${index},1,1,1,0,0,0,${"x".repeat(120)}`).join("\r\n")}`;
	assert.ok(Buffer.byteLength(tooBig) > 8 * 1024 * 1024);
	await assert.rejects(
		() => consoleMod.readOpencodeUsage(usageInput(async () => new Response(tooBig, { status: 200 }))),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.match(error.message, /exceeds 8388608 bytes/);
			return true;
		}
	);
});

test("A-12 a throttled console answers with the Retry-After wait, and the sent token never reaches the message", async () => {
	const throttled = (headers) => usageInput(async () => new Response(JSON.stringify({ error: { message: "slow down for st-console-token-value" } }), { status: 429, headers: { "content-type": "application/json", ...headers } }));
	await assert.rejects(() => consoleMod.readOpencodeUsage(throttled({ "retry-after": "120" })), (error) => {
		assert.equal(error.status, 429);
		assert.equal(error.retryAfterMs, 120_000);
		assert.doesNotMatch(error.message, /st-console-token-value/);
		assert.match(error.message, /\[redacted\]/);
		return true;
	});
	const at = new Date(Date.now() + 30_000).toUTCString();
	await assert.rejects(() => consoleMod.readOpencodeUsage(throttled({ "retry-after": at })), (error) => {
		assert.ok(error.retryAfterMs > 20_000 && error.retryAfterMs <= 30_000, "an HTTP-date is honoured: " + error.retryAfterMs);
		return true;
	});
	await assert.rejects(() => consoleMod.readOpencodeUsage(throttled({})), (error) => {
		assert.equal(error.retryAfterMs, null, "no header, no wait");
		return true;
	});
	// The balance read redacts the same way.
	await assert.rejects(
		() => consoleMod.readOpencodeBalance({ config: { apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }, resolveCredential: resolver({ OPENCODE_CONSOLE_TOKEN: "st-console-token-value" }), fetchImpl: async () => jsonResponse({ error: { message: "rejected st-console-token-value" } }, 403) }),
		(error) => {
			assert.equal(error.code, "console-unauthorized");
			assert.doesNotMatch(error.message, /st-console-token-value/);
			return true;
		}
	);
});

test("A-12 Retry-After parsing follows RFC 9110: delay-seconds or HTTP-date, never a past date or garbage", () => {
	const now = Date.parse("2026-12-18T12:00:00Z");
	assert.equal(consoleMod.retryAfterMs("3600", now), 3_600_000);
	assert.equal(consoleMod.retryAfterMs(" 5 ", now), 5_000);
	assert.equal(consoleMod.retryAfterMs("0", now), 0);
	assert.equal(consoleMod.retryAfterMs("Fri, 18 Dec 2026 13:00:00 GMT", now), 3_600_000);
	assert.equal(consoleMod.retryAfterMs("Thu, 17 Dec 2026 13:00:00 GMT", now), 0, "a date in the past asks for no wait");
	assert.equal(consoleMod.retryAfterMs("-5", now), null);
	assert.equal(consoleMod.retryAfterMs("soon", now), null);
	assert.equal(consoleMod.retryAfterMs("", now), null);
	assert.equal(consoleMod.retryAfterMs(null, now), null);
});

// ── error-body redaction ────────────────────────────────────────────────────

test("A-11 error excerpts redact JWTs, dotted keys, JSON token fields and Google keys", () => {
	const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U";
	assert.equal(providers.summarizeErrorBody(`{"error":{"message":"invalid token ${jwt}"}}`), "invalid token [redacted-key]");
	const dotted = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6.F1E2D3C4B5A69788796A5B4C3D2E1F01";
	assert.equal(providers.summarizeErrorBody(`{"error":{"message":"bad key ${dotted}"}}`), "bad key [redacted-key]");
	assert.equal(providers.summarizeErrorBody('request rejected: {"token": "abc123-def456-ghi789", "status": 401}'), 'request rejected: {"token": [redacted], "status": 401}');
	assert.equal(providers.summarizeErrorBody('request rejected: {"password": "hunter2hunter2", "x": 1}'), 'request rejected: {"password": [redacted], "x": 1}');
	assert.equal(providers.summarizeErrorBody("API key AIzaSyA1234567890abcdefghijklmnopqrstuv not valid"), "API key [redacted-key] not valid");
	// Ordinary text survives: version strings, ids, request ids.
	assert.equal(providers.summarizeErrorBody("model v1.2.3 unknown (request 4a9f0c2b-8d1e-4f7a-9b3c-2c1d0e9f8a7b)"), "model v1.2.3 unknown (request 4a9f0c2b-8d1e-4f7a-9b3c-2c1d0e9f8a7b)");
});

test("A-11 the credential the caller sent is removed exactly, whatever its shape", () => {
	assert.equal(providers.summarizeErrorBody("key Zx9QwErTyUiOp12 was rejected", 200, ["Zx9QwErTyUiOp12"]), "key [redacted] was rejected");
	assert.equal(providers.summarizeErrorBody("short ab was rejected", 200, ["ab"]), "short ab was rejected", "a value under 8 characters is not treated as a secret");
	assert.equal(providers.summarizeErrorBody("nothing here", 200, []), "nothing here");
	assert.equal(providers.summarizeErrorBody("nothing here", 200, null), "nothing here");
	// Exact removal runs before truncation, so a cut cannot expose a fragment.
	const secret = "QwErTyUiOpAsDfGh";
	const summary = providers.summarizeErrorBody(`${"m".repeat(190)} ${secret} tail`, 200, [secret]);
	assert.equal(summary.length, 200);
	assert.equal(summary.includes(secret), false);
});

// ── x-opencode-session: gateway-base matching ──────────────────────────────

test("A-13 the session header follows the URL parser too: a mixed-case host or an explicit :443 in the configured base still matches", async () => {
	const requests = [];
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		requests.push({ url: String(input), session: new Headers(init?.headers).get("x-opencode-session") });
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	};
	delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	session.patchFetch();
	try {
		const cases = [
			["https://opencode.ai/inference/go/v1/chat/completions", "https://OpenCode.ai/inference/go", "sid"],
			["https://opencode.ai/inference/go/v1/chat/completions", "https://opencode.ai:443/inference/go", "sid"],
			["https://opencode.ai/inference/go/v1/chat/completions", "https://opencode.ai/inference/go/", "sid"],
			["https://opencode.ai/inference/go.evil.example/v1/x", "https://opencode.ai/inference/go", null],
			["https://opencode.ai/inference/gopher/v1/chat/completions", "https://opencode.ai/inference/go", null],
			["https://opencode.ai.evil.example/inference/go/v1/chat/completions", "https://opencode.ai/inference/go", null]
		];
		for (const [url, base] of cases) {
			async function* source() {
				await fetch(url, { method: "POST" });
				yield 1;
			}
			for await (const _ of session.withSession(source(), { sessionId: "sid", base })) {
				// consume
			}
		}
		assert.deepEqual(requests.map((request) => request.session), cases.map(([, , expected]) => expected));
	} finally {
		globalThis.fetch = originalFetch;
		delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	}
});

test("the console usage fixture keeps its documented semantics (GO rows only, cache counted once)", async () => {
	const result = await consoleMod.readOpencodeUsage(usageInput(async () => new Response(consoleUsageFixture(), { status: 200 }), { from: "2026-08-01", to: "2099-08-21" }));
	// Two GO rows: 1,000,000 in + 250,000 out + 9,000,000 cache read + 100,000 cache write; the Zen row is excluded.
	assert.equal(result.tokensUsed, 10_350_000);
	assert.equal(result.tokensCached, 9_100_000);
	assert.equal(result.cacheHitRate, 90.0990099009901);
	assert.equal(result.models.length, 1);
});
