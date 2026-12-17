// Provider adapters: a response body that fails mid-transfer is a transient
// transport failure (not a malformed answer), and the auxiliary console reads
// never hold the OpenCode GO quota result.

import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchJson } from "../lib/providers/common.js";
import { readOpencodeBalance } from "../lib/opencode-console/balance.js";
import { readOpencodeUsage } from "../lib/opencode-console/usage.js";
import { loadProviders, usagePayload } from "./support/harness.mjs";

const providers = await loadProviders();

/** A 200 answer whose body rejects on read, like a terminated transfer. */
function failingBodyResponse(error) {
	return {
		ok: true,
		status: 200,
		headers: new Headers(),
		body: {
			getReader: () => ({
				read: async () => { throw error; },
				releaseLock: () => {},
				cancel: async () => {}
			})
		}
	};
}

/** The reason an aborted request signal carries. */
function abortError(name = "AbortError") {
	const error = new Error("The operation was aborted");
	error.name = name;
	return error;
}

/** Assert a broken transfer was classified as a transient provider failure. */
function assertTransient(error, code) {
	assert.equal(error.code, code);
	assert.equal(providers.isTransientProviderError(error), true, `${code} must be transient`);
	return true;
}

test("fetchJson reports an aborted body read as a transient network error", async () => {
	await assert.rejects(
		fetchJson(async (url, init) => failingBodyResponse(abortError()), "https://example.test/usage", {}, "probe"),
		(error) => assertTransient(error, "network-error")
	);
});

test("fetchJson reports a terminated body stream as a transient network error", async () => {
	await assert.rejects(
		fetchJson(async (url, init) => failingBodyResponse(new TypeError("terminated")), "https://example.test/usage", {}, "probe"),
		(error) => assertTransient(error, "network-error")
	);
});

test("fetchJson keeps a malformed or oversized answer an invalid response", async () => {
	await assert.rejects(
		fetchJson(async () => new Response("not json", { status: 200 }), "https://example.test/usage", {}, "probe"),
		(error) => error.code === "invalid-response" && /response is not JSON/.test(error.message)
	);
	await assert.rejects(
		fetchJson(
			async () => new Response("{}", { status: 200, headers: { "content-length": String(providers.MAX_RESPONSE_BYTES + 1) } }),
			"https://example.test/usage",
			{},
			"probe"
		),
		(error) => error.code === "invalid-response" && /exceeds/.test(error.message)
	);
});

test("the console balance read reports a broken transfer as a transient network error", async () => {
	await assert.rejects(
		readOpencodeBalance({
			config: { apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" },
			resolveCredential: async (refs) => ({ ref: refs[0], value: "st-console" }),
			fetchImpl: async () => failingBodyResponse(new TypeError("terminated"))
		}),
		(error) => {
			assert.equal(error.name, "ConsoleError");
			return assertTransient(error, "network-error");
		}
	);
});

test("the console usage read reports an aborted body read as a transient network error", async () => {
	await assert.rejects(
		readOpencodeUsage({
			config: { apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" },
			resolveCredential: async (refs) => ({ ref: refs[0], value: "st-console" }),
			fetchImpl: async () => failingBodyResponse(abortError("TimeoutError")),
			from: "2026-11-01",
			to: "2026-12-01"
		}),
		(error) => {
			assert.equal(error.name, "ConsoleError");
			return assertTransient(error, "network-error");
		}
	);
});

test("a hanging console balance cannot hold the OpenCode GO quota", async () => {
	const started = Date.now();
	const result = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/inference/go",
			console: {
				enabled: true,
				apiKeyEnv: "OPENCODE_CONSOLE_TOKEN",
				authFile: "/nonexistent/auth.json",
				dbFile: "/nonexistent/opencode.db"
			}
		},
		resolveCredential: async (refs) => ({ ref: refs[0], value: refs[0].includes("CONSOLE") ? "st-console" : "sk-go" }),
		entry: null,
		fetchImpl: async (url, init) => {
			if (String(url).includes("/console/api/billing/status")) {
				// A console that never answers; it only ends when its own
				// request timeout aborts it, long after the read was abandoned.
				return new Promise((_resolve, reject) => {
					init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
				});
			}
			if (String(url).includes("/console/api/v2/usage/export")) {
				return new Response("day,user_type,user_id,user_name,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_micro_cents,cost_usd\r\n", { status: 200 });
			}
			return new Response(JSON.stringify(usagePayload()), { status: 200, headers: { "content-type": "application/json" } });
		}
	});
	const elapsed = Date.now() - started;

	assert.equal(result.status, "ok", "the quota is reported");
	assert.deepEqual(result.windows.map((window) => window.key), ["rolling", "weekly", "monthly"]);
	assert.equal(result.balance, null, "the abandoned balance read contributes nothing");
	assert.equal(result.meta.balanceTransient, true, "the host keeps the previous balance for a transient miss");
	assert.ok(elapsed >= 2_900, `the balance read got its 3 s budget (${elapsed} ms)`);
	assert.ok(elapsed < 6_000, `the quota is not held until the 8 s request timeout (${elapsed} ms)`);
});

test("withTimeout rejects a read that never settles with a transient provider error", async () => {
	await assert.rejects(
		providers.withTimeout(new Promise(() => {}), 20, "service read timed out"),
		(error) => {
			assert.equal(error.name, "ProviderError");
			assert.equal(error.code, "read-failed");
			assert.equal(error.transient, true);
			assert.equal(providers.isTransientProviderError(error), true);
			return true;
		}
	);
	assert.equal(await providers.withTimeout(Promise.resolve("ok"), 50, "unused"), "ok");
});
