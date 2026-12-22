// Provider adapters: the OpenCode GO quota, the console balance and the shared transport guards.

// Every test uses the hermetic wire from support/harness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { readRegularFileSync } from "../lib/opencode-console/store.js";
import {
	glmFixture,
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

// ── Security audit regressions (audits/2026-12-04-security-audit.md, "providers") ──

test("P-M2 a hanging console usage read is abandoned after 3 s and never holds the quota", async () => {
	installWire();
	let aborted = false;
	const hanging = async (url, init) => {
		if (String(url).includes("/console/api/v2/usage/export")) {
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
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/inference/go", console: { enabled: false } },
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
	const quotaCalls = wire.requests.filter((request) => new URL(request.url).pathname.endsWith("/v1/usage"));
	assert.equal(quotaCalls.length, 1);
	assert.match(quotaCalls[0].url, /^https:\/\/opencode\.ai\/inference\/go\/v1\/usage/);
	assert.equal(quotaCalls[0].headers.get("authorization"), "Bearer sk-go", "the key is sent to the default host only");
	assert.equal(wire.requests.some((request) => request.url.includes("evil.example") || request.url.includes("other.example")), false);
	assert.ok(warnings.some((message) => message.startsWith("opencodeGoBaseUrl http://evil.example") && /using https:\/\/opencode\.ai\/inference\/go$/.test(message)), warnings.join("\n"));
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
	assert.equal(providers.summarizeErrorBody("Invalid token st_abcdefgh"), "Invalid token [redacted-key]");
	assert.equal(providers.summarizeErrorBody("oc_sk_abcdefgh"), "[redacted-key]");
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

test("readRegularFileSync refuses devices and FIFOs without blocking", { skip: process.platform === "win32" }, () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-regular-file-"));
	try {
		const file = join(dir, "auth.json");
		writeFileSync(file, '{"k":"v"}');
		assert.equal(readRegularFileSync(file), '{"k":"v"}');
		assert.equal(readRegularFileSync(file, 3), null, "a body over the cap is refused before reading");
		assert.equal(readRegularFileSync(dir), null, "a directory is not a regular file");
		assert.equal(readRegularFileSync(join(dir, "missing.json")), null);
		if (existsSync("/dev/zero")) {
			assert.equal(readRegularFileSync("/dev/zero"), null, "a device is refused without an endless read");
		}
		const fifo = join(dir, "auth.fifo");
		execFileSync("mkfifo", [fifo]);
		const startedAt = Date.now();
		assert.equal(readRegularFileSync(fifo), null, "a FIFO is refused");
		assert.ok(Date.now() - startedAt < 1000, "opening a FIFO must not wait for a writer");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
