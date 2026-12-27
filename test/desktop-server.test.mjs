// The desktop server is loopback-only, serves the standalone UI, and never
// returns credentials. Tests inject fake readers so nothing touches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { Agent, request as httpRequest } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createDesktopServer } from "../desktop/server.mjs";
import { desktopConfigPath } from "../desktop/lib/paths.mjs";

const IDS = ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"];
const TOKEN = "test-token-0123456789abcdef";

function provider(id, percent) {
	return {
		id,
		name: id,
		short: id,
		status: "ok",
		account: { ref: "TEST_KEY", id: "test", name: "Test Account" },
		plan: "Test Plan",
		source: "test",
		requested: null,
		fallback: null,
		balance: null,
		windows: [{
			key: "weekly",
			labelKey: "window.weekly",
			hintKey: null,
			percent,
			status: "ok",
			resetsAt: null,
			windowMs: 604800000
		}],
		meta: {}
	};
}

function fakeReaders() {
	return Object.fromEntries(IDS.map((id) => [id, async () => provider(id, 40 + IDS.indexOf(id))]));
}

function tempHome() {
	return mkdtempSync(join(tmpdir(), "dsh-desktop-server-"));
}

/**
 * Issue a request. Every API call is authenticated unless `auth: false` is
 * passed; a POST carries the panel's Origin unless `headers.origin` is set
 * (pass `undefined` to omit it); `chunks` writes the body in separate TCP
 * round trips.
 */
function request(port, path, options = {}) {
	return new Promise((resolvePromise, rejectPromise) => {
		const authorization = "token" in options ? options.token : TOKEN;
		const headers = {
			host: "127.0.0.1:" + port,
			...(options.auth === false ? {} : { authorization: `Bearer ${authorization}` }),
			...((options.method ?? "GET") === "POST" && !("origin" in (options.headers ?? {})) ? { origin: "http://127.0.0.1:" + port } : {}),
			...(options.headers ?? {})
		};
		for (const [name, value] of Object.entries(headers)) {
			if (value === undefined) delete headers[name];
		}
		const request = httpRequest({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers, agent: options.agent }, (response) => {
			let body = "";
			response.setEncoding("utf8");
			response.on("data", (chunk) => { body += chunk; });
			response.on("end", () => {
				let json = null;
				try { json = JSON.parse(body); } catch { /* HTML / plain text */ }
				resolvePromise({ status: response.statusCode, headers: response.headers, body, json, socket });
			});
		});
		request.on("error", rejectPromise);
		// Node detaches response.socket once the message ends; keep our own reference.
		let socket = null;
		request.on("socket", (assigned) => { socket = assigned; });
		if (options.chunks !== undefined) {
			request.write(options.chunks[0]);
			// A separate write after a pause arrives as its own chunk on the server.
			setTimeout(() => {
				for (const chunk of options.chunks.slice(1)) request.write(chunk);
				request.end();
			}, 30);
			return;
		}
		if (options.body !== undefined) request.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
		request.end();
	});
}

async function startServer(t, overrides = {}) {
	const home = overrides.home ?? tempHome();
	const items = new Map();
	const instance = createDesktopServer({
		keychain(operation, account, credentials) {
			if (operation === "read") return structuredClone(items.get(account));
			if (operation === "remove") return items.delete(account);
			items.set(account, structuredClone(credentials));
		},
		home,
		env: {},
		version: "9.9.9-test",
		readers: fakeReaders(),
		token: TOKEN,
		...overrides
	});
	const { port } = await instance.start({ port: 0 });
	t.after(async () => {
		await instance.stop();
		rmSync(home, { recursive: true, force: true });
	});
	return { home, instance, port, items };
}

test("health, UI, and unknown API routes respond over loopback", async (t) => {
	const { port } = await startServer(t);

	const health = await request(port, "/api/health");
	assert.equal(health.status, 200);
	assert.equal(health.json.ok, true);
	assert.equal(health.json.service, "dsh-provider-usage-desktop");
	assert.equal(health.json.version, "9.9.9-test");
	assert.equal(health.json.port, port);
	assert.equal(health.headers["cache-control"], "no-store");

	const page = await request(port, "/");
	assert.equal(page.status, 200);
	assert.match(page.headers["content-type"], /^text\/html/);
	assert.match(page.body, /id="panel"/);
	assert.match(page.headers["content-security-policy"], /default-src 'self'/);
	assert.equal(page.headers["x-frame-options"], "DENY");
	assert.equal(page.headers["cache-control"], "no-cache");

	const missing = await request(port, "/api/not-here");
	assert.equal(missing.status, 404);
	assert.deepEqual(missing.json, { error: "not-found" });
});

test("every /api route requires the per-launch bearer token", async (t) => {
	const { port } = await startServer(t);

	const anonymous = await request(port, "/api/health", { auth: false });
	assert.equal(anonymous.status, 401);
	assert.equal(anonymous.json.error, "unauthorized");
	assert.equal(anonymous.headers["www-authenticate"], "Bearer");
	assert.equal(anonymous.headers["cache-control"], "no-store");

	const wrong = await request(port, "/api/usage", { token: "test-token-ffffffffffff" });
	assert.equal(wrong.status, 401);
	const wrongScheme = await request(port, "/api/usage", { headers: { authorization: `Basic ${TOKEN}` } });
	assert.equal(wrongScheme.status, 401);
	const anonymousPost = await request(port, "/api/settings", { method: "POST", auth: false, headers: { "x-dsh-desktop": "1" }, body: { cacheMs: 1 } });
	assert.equal(anonymousPost.status, 401, "authentication precedes the POST guards");
	const unknown = await request(port, "/api/not-here", { auth: false });
	assert.equal(unknown.status, 401, "authentication precedes routing");

	// Static assets are public and never leak the token.
	const page = await request(port, "/", { auth: false });
	assert.equal(page.status, 200);
	const script = await request(port, "/app.js", { auth: false });
	assert.equal(script.status, 200);
	assert.equal(page.body.includes(TOKEN) || script.body.includes(TOKEN), false);
});

test("a server without an explicit token generates a fresh one per instance", async (t) => {
	const first = createDesktopServer({ home: tempHome(), env: {}, readers: fakeReaders() });
	const second = createDesktopServer({ home: tempHome(), env: {}, readers: fakeReaders() });
	assert.match(first.token, /^[A-Za-z0-9_-]{40,}$/);
	assert.notEqual(first.token, second.token);
	assert.equal(typeof first.token, "string");
});

test("a forced refresh inside the throttle window serves the cache", async (t) => {
	let clock = 1_000_000;
	let calls = 0;
	const readers = Object.fromEntries(IDS.map((id) => [id, async () => {
		calls += 1;
		return provider(id, 25);
	}]));
	const { port } = await startServer(t, { readers, now: () => clock });

	const first = await request(port, "/api/usage?refresh=1");
	assert.equal(first.status, 200);
	assert.equal(calls, IDS.length);
	const throttled = await request(port, "/api/usage?refresh=1");
	assert.equal(throttled.status, 200);
	assert.equal(calls, IDS.length, "a second forced refresh inside the window reuses the cache");
	clock += 5000;
	const later = await request(port, "/api/usage?refresh=1");
	assert.equal(later.status, 200);
	assert.equal(calls, IDS.length * 2, "after the window a forced refresh reads every provider again");
});

test("request bodies are decoded after the chunks are joined", async (t) => {
	const { port } = await startServer(t);
	const payload = Buffer.from(JSON.stringify({ opencodeConsoleOrgId: "org-日本語-テスト" }), "utf8");
	// Cut inside the 3-byte sequence for 日 so the halves land in different chunks.
	const cut = payload.indexOf(0xe6) + 1;
	assert.ok(cut > 1 && cut < payload.length);
	const saved = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		chunks: [payload.subarray(0, cut), payload.subarray(cut)]
	});
	assert.equal(saved.status, 200, saved.body);
	assert.equal(saved.json.config.opencodeConsoleOrgId, "org-日本語-テスト");
});

test("every route answers a HEAD request instead of leaving it hanging", async (t) => {
	const { port } = await startServer(t);
	// handle() accepts HEAD for the whole server, so a route that only acts on
	// GET/POST must still end the response: otherwise the request hangs until
	// the socket times out.
	const expectations = [
		["/api/health", 200],
		["/api/settings", 405],
		["/api/launch-at-login", 405],
		["/api/usage", 405],
		["/api/update", 405],
		["/api/not-here", 404],
		["/", 200],
		["/app.js", 200]
	];
	for (const [path, status] of expectations) {
		const response = await Promise.race([
			request(port, path, { method: "HEAD" }),
			new Promise((_, rejectPromise) => setTimeout(() => rejectPromise(new Error("HEAD " + path + " hung")), 2000))
		]);
		assert.equal(response.status, status, "HEAD " + path);
	}
});

test("stop() closes keep-alive sockets instead of waiting on them", async (t) => {
	const { instance, port } = await startServer(t);
	const agent = new Agent({ keepAlive: true });
	const first = await request(port, "/api/health", { agent });
	assert.equal(first.status, 200);
	const socket = first.socket;
	assert.equal(socket.destroyed, false, "the keep-alive agent keeps the socket open");
	const closed = new Promise((resolvePromise) => socket.on("close", resolvePromise));
	const startedAt = Date.now();
	await instance.stop();
	assert.equal(Date.now() - startedAt < 1500, true, "stop() does not wait for the keep-alive timeout");
	await Promise.race([closed, new Promise((_, rejectPromise) => setTimeout(() => rejectPromise(new Error("socket was left open")), 1000))]);
	agent.destroy();
});

test("usage is cached and refresh=1 forces a new read", async (t) => {
	let calls = 0;
	const readers = Object.fromEntries(IDS.map((id) => [id, async () => {
		calls += 1;
		return provider(id, 10 + IDS.indexOf(id));
	}]));
	const { port } = await startServer(t, { readers });

	const first = await request(port, "/api/usage");
	assert.equal(first.status, 200);
	assert.equal(first.json.ok, true);
	assert.deepEqual(first.json.providers.map((entry) => entry.id), IDS);
	assert.equal(first.json.providers[0].windows[0].percent, 10);
	assert.equal(first.json.servedStale, false);
	assert.equal(calls, IDS.length);

	const cached = await request(port, "/api/usage");
	assert.equal(cached.status, 200);
	assert.equal(calls, IDS.length, "a second poll inside the TTL reuses the cache");

	const forced = await request(port, "/api/usage?refresh=1");
	assert.equal(forced.status, 200);
	assert.equal(calls, IDS.length * 2, "refresh=1 reads every provider again");
	assert.equal(forced.json.fetchedAt.length > 0, true);
});

test("settings redact credentials and the settings patch cannot write keys", async (t) => {
	const { home, port } = await startServer(t);

	const settings = await request(port, "/api/settings");
	assert.equal(settings.status, 200);
	assert.equal(settings.json.config.credentials, undefined);
	assert.equal(settings.json.config.credentialOverrideCount, 0);
	assert.deepEqual(settings.json.credentials["opencode-go"], {
		ref: "OPENCODE_GO_API_KEY",
		configured: false,
		source: null
	});
	assert.equal(settings.json.launchAtLogin.appInstalled, false);
	assert.equal(settings.json.app.version, "9.9.9-test");
	assert.equal(settings.json.app.runtimePath, join(home, ".dsh-provider-usage", "runtime.json"));
	assert.equal(settings.json.app.bundleVersion, null);
	assert.equal(typeof settings.json.app.nodePath, "string");
	assert.equal(typeof settings.json.app.nodeKind, "string");
	assert.equal(settings.json.file, desktopConfigPath({ home, env: {} }));

	const noHeader = await request(port, "/api/settings", {
		method: "POST",
		body: { cacheMs: 12345 }
	});
	assert.equal(noHeader.status, 403);
	assert.equal(noHeader.json.error, "missing-desktop-header");

	const evilOrigin = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1", origin: "http://evil.example" },
		body: { cacheMs: 12345 }
	});
	assert.equal(evilOrigin.status, 403);
	assert.equal(evilOrigin.json.error, "forbidden-origin");

	const saved = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1", origin: "http://127.0.0.1:" + port },
		body: {
			cacheMs: 12345,
			refreshMs: 30000,
			credentials: { DEEPSEEK_API_KEY: "must-not-be-written" }
		}
	});
	assert.equal(saved.status, 200);
	assert.equal(saved.json.config.cacheMs, 12345);
	assert.equal(saved.json.config.credentialOverrideCount, 0);
	assert.equal(saved.json.config.credentials, undefined);

	const file = desktopConfigPath({ home, env: {} });
	assert.equal(readFileSync(file, "utf8").includes("must-not-be-written"), false);
	assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("a provider key under a fallback name reads as configured", async (t) => {
	const { port } = await startServer(t, { env: { OPENCODE_API_KEY: "sk-test" } });
	const settings = await request(port, "/api/settings");
	assert.deepEqual(settings.json.credentials["opencode-go"], {
		ref: "OPENCODE_API_KEY",
		configured: true,
		source: "env"
	});
});

test("the reset-card schedule starts and stops with the server, and follows saved settings", async (t) => {
	const calls = [];
	const autoRedeem = {
		decorateUsage(snapshot) {
			calls.push("decorate");
			return { ...snapshot, decorated: true };
		},
		invalidateConfig() { calls.push("invalidate"); },
		start() { calls.push("start"); },
		stop() { calls.push("stop"); }
	};
	const { port, instance } = await startServer(t, { autoRedeem });
	assert.deepEqual(calls, ["start"], "the schedule runs for as long as the server does, panel open or not");

	const usage = await request(port, "/api/usage");
	assert.equal(usage.status, 200);
	assert.equal(usage.json.decorated, true, "usage answers through the reset-card view");

	const saved = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { glmResetAutoUse: false, glmResetAutoUseBefore: "1h" }
	});
	assert.equal(saved.status, 200);
	assert.equal(saved.json.config.glmResetAutoUse, false);
	assert.equal(saved.json.config.glmResetAutoUseBefore, "1h");
	assert.equal(calls.filter((call) => call === "invalidate").length, 1, "a saved switch or lead reaches the schedule at once");

	// A lead outside the set, or a switch that is not a boolean, is refused
	// by name and nothing of the patch is stored.
	const bogus = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { glmResetAutoUseBefore: "0s", glmResetAutoUse: "false" }
	});
	assert.equal(bogus.status, 400);
	assert.equal(bogus.json.error, "invalid-setting");
	assert.equal(bogus.json.field, "glmResetAutoUseBefore");
	assert.match(bogus.json.message, /must be one of/);
	const afterBogus = await request(port, "/api/settings");
	assert.equal(afterBogus.json.config.glmResetAutoUseBefore, "1h");
	assert.equal(afterBogus.json.config.glmResetAutoUse, false);

	await instance.stop();
	assert.equal(calls.at(-1), "stop");
});

test("a reset card the schedule already used shows on the GLM card after the inventory is gone", async (t) => {
	const home = tempHome();
	const usedAt = Date.now() - 60_000;
	mkdirSync(join(home, ".dsh-provider-usage"), { recursive: true });
	writeFileSync(join(home, ".dsh-provider-usage", "glm-auto-redeem.json"), JSON.stringify({
		version: 1,
		uses: [{ at: usedAt, kind: "week", recordId: 16, expireTime: "2027-01-03 23:59:59" }],
		lastError: null
	}));
	const instance = createDesktopServer({ home, env: {}, version: "9.9.9-test", readers: fakeReaders(), token: TOKEN });
	const { port } = await instance.start({ port: 0 });
	t.after(async () => {
		await instance.stop();
		rmSync(home, { recursive: true, force: true });
	});

	const usage = await request(port, "/api/usage");
	assert.equal(usage.status, 200);
	const glm = usage.json.providers.find((entry) => entry.id === "glm");
	assert.deepEqual(glm.meta, {
		resetCards: {
			fiveHour: [],
			week: [],
			auto: { enabled: false, before: "5m", next: null, used: { count: 1, last: { at: usedAt, kind: "week" } }, error: null }
		}
	});
	// Only the GLM card gains the segment; the other providers answer as they were read.
	assert.deepEqual(usage.json.providers.find((entry) => entry.id === "command-code").meta, {});
	assert.equal(instance.collector.stats().find((entry) => entry.id === "glm").hasValue, true);
});

test("the credential route saves a key to Keychain and never returns it", async (t) => {
	const { home, port, items } = await startServer(t);
	const secret = "sk-live-very-secret";
	const headers = { "x-dsh-desktop": "1", origin: "http://127.0.0.1:" + port };

	const noHeader = await request(port, "/api/credentials", {
		method: "POST",
		body: { provider: "opencode-go", value: secret }
	});
	assert.equal(noHeader.status, 403);
	assert.equal(noHeader.json.error, "missing-desktop-header");

	const unknown = await request(port, "/api/credentials", {
		method: "POST",
		headers,
		body: { provider: "not-a-provider", value: secret }
	});
	assert.equal(unknown.status, 400);
	assert.equal(unknown.json.error, "unknown-credential-provider");

	const saved = await request(port, "/api/credentials", {
		method: "POST",
		headers,
		body: { provider: "opencode-go", value: secret }
	});
	assert.equal(saved.status, 200);
	assert.deepEqual(saved.json.credentials["opencode-go"], {
		ref: "OPENCODE_GO_API_KEY",
		configured: true,
		source: "keychain"
	});
	assert.equal(JSON.stringify(saved.json).includes(secret), false);

	const file = desktopConfigPath({ home, env: {} });
	const stored = JSON.parse(readFileSync(file, "utf8"));
	assert.deepEqual(stored.credentials, {});
	assert.equal(items.get(stored.keychainId).OPENCODE_GO_API_KEY, secret);
	assert.ok(!JSON.stringify(stored).includes(secret));
	assert.equal(statSync(file).mode & 0o777, 0o600);

	const settings = await request(port, "/api/settings");
	assert.equal(settings.json.config.credentialOverrideCount, 1);
	assert.equal(settings.json.credentials["opencode-go"].source, "keychain");
	assert.equal(JSON.stringify(settings.json).includes(secret), false);

	// Saving ordinary settings must not drop the key.
	const patched = await request(port, "/api/settings", {
		method: "POST",
		headers,
		body: { refreshMs: 120000 }
	});
	assert.equal(patched.status, 200);
	assert.equal(patched.json.config.credentialOverrideCount, 1);
	assert.ok(!readFileSync(file, "utf8").includes(secret));
	assert.equal(items.get(stored.keychainId).OPENCODE_GO_API_KEY, secret);
	assert.equal(patched.json.config.keychainId, undefined);

	const cleared = await request(port, "/api/credentials", {
		method: "POST",
		headers,
		body: { provider: "opencode-go", value: "" }
	});
	assert.equal(cleared.status, 200);
	assert.deepEqual(items.get(stored.keychainId), {});
	assert.equal(cleared.json.credentials["opencode-go"].configured, false);
	assert.equal(Object.hasOwn(JSON.parse(readFileSync(file, "utf8")).credentials, "OPENCODE_GO_API_KEY"), false);
});

test("the credential route knows Kimi Code and MiniMax, and a row reports the key the card reads", async (t) => {
	// Only the China plan's MiniMax name is in the environment: the row must
	// not say "missing" while the card reads through that name.
	const { home, port, items } = await startServer(t, { env: { MINIMAX_CN_API_KEY: "env-cn-secret" } });
	const headers = { "x-dsh-desktop": "1", origin: "http://127.0.0.1:" + port };

	const before = await request(port, "/api/settings");
	assert.deepEqual(before.json.credentials.kimi, { ref: "KIMI_API_KEY", configured: false, source: null });
	assert.deepEqual(before.json.credentials.minimax, { ref: "MINIMAX_CN_API_KEY", configured: true, source: "env" });
	assert.equal(JSON.stringify(before.json).includes("env-cn-secret"), false);

	const saved = await request(port, "/api/credentials", {
		method: "POST",
		headers,
		body: { provider: "kimi", value: " sk-kimi-secret " }
	});
	assert.equal(saved.status, 200);
	assert.deepEqual(saved.json.credentials.kimi, { ref: "KIMI_API_KEY", configured: true, source: "keychain" });
	assert.equal(JSON.stringify(saved.json).includes("sk-kimi-secret"), false, "the value never travels back");
	assert.equal(items.get(JSON.parse(readFileSync(desktopConfigPath({ home, env: {} }), "utf8")).keychainId).KIMI_API_KEY, "sk-kimi-secret");

	// A key saved for MiniMax lands under the configured name, and outranks the
	// one the environment carries under the other name.
	const minimax = await request(port, "/api/credentials", {
		method: "POST",
		headers,
		body: { provider: "minimax", value: "sk-minimax-secret" }
	});
	assert.equal(minimax.status, 200);
	assert.deepEqual(minimax.json.credentials.minimax, { ref: "MINIMAX_API_KEY", configured: true, source: "keychain" });

	const cleared = await request(port, "/api/credentials", {
		method: "POST",
		headers,
		body: { provider: "minimax", value: "" }
	});
	assert.deepEqual(cleared.json.credentials.minimax, { ref: "MINIMAX_CN_API_KEY", configured: true, source: "env" }, "clearing the saved key falls back to the environment's other name");
	assert.equal(Object.hasOwn(JSON.parse(readFileSync(desktopConfigPath({ home, env: {} }), "utf8")).credentials, "MINIMAX_API_KEY"), false);
});

test("credential status reports the environment fallback without the value", async (t) => {
	const { port } = await startServer(t, { env: { ZAI_API_KEY: "env-only-secret" } });
	const settings = await request(port, "/api/settings");
	assert.deepEqual(settings.json.credentials.glm, {
		ref: "ZAI_API_KEY",
		configured: true,
		source: "env"
	});
	assert.equal(JSON.stringify(settings.json).includes("env-only-secret"), false);
});

test("the app update route checks and applies behind the existing auth guards", async (t) => {
	const calls = { check: 0, apply: [] };
	const payload = {
		current: "0.17.0",
		latest: "0.18.0",
		available: true,
		checkedAt: "2026-12-06T10:00:00.000Z",
		error: null,
		canApply: true,
		reason: null,
		job: null
	};
	const update = {
		hasChecked: () => true,
		check: async () => { calls.check += 1; return payload; },
		status: () => payload,
		apply: async (version) => {
			calls.apply.push(version);
			return { ok: true, phase: "starting", version };
		}
	};
	const { port } = await startServer(t, { update });

	const unauthorized = await request(port, "/api/update", { auth: false });
	assert.equal(unauthorized.status, 401);

	const checked = await request(port, "/api/update");
	assert.equal(checked.status, 200);
	assert.equal(checked.json.latest, "0.18.0");
	assert.equal(checked.json.available, true);
	assert.equal(calls.check, 0, "a cached check answers without another registry read");

	const forced = await request(port, "/api/update?refresh=1");
	assert.equal(forced.status, 200);
	assert.equal(calls.check, 1);

	const noHeader = await request(port, "/api/update", {
		method: "POST",
		body: { version: "0.18.0", confirm: true }
	});
	assert.equal(noHeader.status, 403);
	assert.equal(noHeader.json.error, "missing-desktop-header");

	const noConfirm = await request(port, "/api/update", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { version: "0.18.0" }
	});
	assert.equal(noConfirm.status, 400);
	assert.equal(noConfirm.json.error, "update-confirm-required");

	const applied = await request(port, "/api/update", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { version: "0.18.0", confirm: true }
	});
	assert.equal(applied.status, 202);
	assert.deepEqual(applied.json, { ok: true, phase: "starting", version: "0.18.0" });
	assert.deepEqual(calls.apply, ["0.18.0"]);
});

test("the app update route surfaces a refused apply with its reason", async (t) => {
	const update = {
		hasChecked: () => true,
		check: async () => ({ available: true }),
		status: () => ({ available: true }),
		apply: async () => {
			const error = new Error("missing build tools");
			error.code = "update-unsupported";
			error.status = 409;
			error.details = { reason: "build-tools-missing" };
			throw error;
		}
	};
	const { port } = await startServer(t, { update });
	const response = await request(port, "/api/update", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { version: "0.18.0", confirm: true }
	});
	assert.equal(response.status, 409);
	assert.equal(response.json.error, "update-unsupported");
	assert.equal(response.json.reason, "build-tools-missing");
});

test("launch-at-login refuses uninstalled apps and enables the agent when present", async (t) => {
	const { home, port } = await startServer(t);
	const refused = await request(port, "/api/launch-at-login", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { enabled: true }
	});
	assert.equal(refused.status, 409);
	assert.equal(refused.json.error, "app-not-installed");
	assert.equal(typeof refused.json.appPath, "string");

	const appPath = join(home, "Applications", "DSH Provider Usage.app");
	mkdirSync(join(appPath, "Contents", "MacOS"), { recursive: true });
	writeFileSync(join(appPath, "Contents", "MacOS", "DSHProviderUsage"), "");
	// Recreate the server with the fake app visible at its install path.
	const second = createDesktopServer({
		home,
		env: {},
		version: "9.9.9-test",
		readers: fakeReaders(),
		token: TOKEN,
		appPath
	});
	const { port: secondPort } = await second.start({ port: 0 });
	t.after(() => second.stop());
	const enabled = await request(secondPort, "/api/launch-at-login", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { enabled: true }
	});
	assert.equal(enabled.status, 200);
	assert.equal(enabled.json.launchAtLogin.enabled, true);
	assert.equal(existsSync(enabled.json.launchAtLogin.path), true);

	const disabled = await request(secondPort, "/api/launch-at-login", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { enabled: false }
	});
	assert.equal(disabled.status, 200);
	assert.equal(disabled.json.launchAtLogin.enabled, false);
});

test("a POST without an Origin is refused, token and desktop header or not", async (t) => {
	const { port } = await startServer(t);
	const missing = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1", origin: undefined },
		body: { cacheMs: 1000 }
	});
	assert.equal(missing.status, 403);
	assert.equal(missing.json.error, "forbidden-origin");
	assert.match(missing.json.message, /Origin/);
	const after = await request(port, "/api/settings");
	assert.equal(after.json.config.cacheMs, 30000, "nothing was written");
	// The same for every mutating route.
	for (const path of ["/api/credentials", "/api/launch-at-login", "/api/update"]) {
		const refused = await request(port, path, { method: "POST", headers: { "x-dsh-desktop": "1", origin: undefined }, body: {} });
		assert.equal(refused.status, 403, path);
	}
});

test("an invalid settings value is refused with its field and rule, and the opt-in cannot be widened through the API", async (t) => {
	const { home, port } = await startServer(t);
	// The defence-in-depth case: a bearer-token holder names another program's
	// secret and a host of their own.
	const exfiltrate = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { kimiApiKeyEnv: "AWS_SECRET_ACCESS_KEY", kimiBaseUrl: "https://attacker.example", cacheMs: 1000 }
	});
	assert.equal(exfiltrate.status, 400);
	assert.equal(exfiltrate.json.error, "invalid-setting");
	assert.equal(exfiltrate.json.field, "kimiApiKeyEnv");
	assert.match(exfiltrate.json.message, /KIMI_API_KEY/);
	assert.match(exfiltrate.json.message, /customEndpoints/);
	const after = await request(port, "/api/settings");
	assert.equal(after.json.config.kimiApiKeyEnv, "KIMI_API_KEY");
	assert.equal(after.json.config.kimiBaseUrl, "");
	assert.equal(after.json.config.cacheMs, 30000, "the whole patch is refused, valid fields included");

	const host = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { kimiBaseUrl: "https://attacker.example" }
	});
	assert.equal(host.status, 400);
	assert.equal(host.json.field, "kimiBaseUrl");
	assert.match(host.json.message, /https:\/\/api\.kimi\.ai or https:\/\/api\.kimi\.com/);

	const file = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { opencodeConsoleDbFile: "/Users/someone/Library/Cookies.sqlite" }
	});
	assert.equal(file.status, 400);
	assert.equal(file.json.field, "opencodeConsoleDbFile");

	// The opt-in itself is not writable, so a later patch cannot use it.
	const widen = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { customEndpoints: true }
	});
	assert.equal(widen.status, 200);
	assert.equal(widen.json.config.customEndpoints, false);
	assert.equal(readFileSync(desktopConfigPath({ home, env: {} }), "utf8").includes("attacker.example"), false);

	// An official host (any path) is accepted without any opt-in.
	const official = await request(port, "/api/settings", {
		method: "POST",
		headers: { "x-dsh-desktop": "1" },
		body: { kimiBaseUrl: "https://api.kimi.com/coding/v1" }
	});
	assert.equal(official.status, 200);
	assert.equal(official.json.config.kimiBaseUrl, "https://api.kimi.com/coding/v1");
});

test("a hand-edited file with a foreign credential name is reported, and never read as a credential", async (t) => {
	const home = tempHome();
	mkdirSync(join(home, ".dsh-provider-usage"), { recursive: true });
	writeFileSync(desktopConfigPath({ home, env: {} }), JSON.stringify({
		kimiApiKeyEnv: "AWS_SECRET_ACCESS_KEY",
		kimiBaseUrl: "https://attacker.example",
		glmApiKeyEnv: "GLM_TEAM_KEY"
	}));
	const seen = [];
	const { port, instance } = await startServer(t, {
		home,
		env: { AWS_SECRET_ACCESS_KEY: "aws-secret" },
		readers: { ...fakeReaders(), kimi: async ({ config, resolveCredential }) => {
			const hit = await resolveCredential([config.kimiApiKeyEnv, "KIMI_API_KEY"]);
			seen.push({ ref: hit && hit.ref, base: config.kimiBaseUrl });
			return provider("kimi", 40);
		} }
	});
	t.after(() => rmSync(home, { recursive: true, force: true }));
	const settings = await request(port, "/api/settings");
	assert.equal(settings.json.config.kimiApiKeyEnv, "KIMI_API_KEY", "the foreign name fell back to the vendor's own");
	assert.equal(settings.json.config.glmApiKeyEnv, "GLM_TEAM_KEY", "a vendor-prefixed rename survives");
	assert.equal(settings.json.warnings.length, 2);
	assert.match(settings.json.warnings[0], /^kimiApiKeyEnv was ignored: "AWS_SECRET_ACCESS_KEY"/);
	await request(port, "/api/usage");
	assert.deepEqual(seen, [{ ref: null, base: "" }], "the reader asked for Kimi's own names and nothing answered");
	assert.equal(instance.collector.stats().length, 6);
});

test("a settings save keeps the cache of every provider it does not touch", async (t) => {
	const calls = Object.fromEntries(IDS.map((id) => [id, 0]));
	const counting = Object.fromEntries(IDS.map((id) => [id, async () => { calls[id] += 1; return provider(id, 40); }]));
	const { port } = await startServer(t, { readers: counting });
	await request(port, "/api/usage");
	assert.deepEqual(calls, Object.fromEntries(IDS.map((id) => [id, 1])));

	const cosmetic = await request(port, "/api/settings", { method: "POST", headers: { "x-dsh-desktop": "1" }, body: { locale: "en", refreshMs: 120000 } });
	assert.equal(cosmetic.status, 200);
	await request(port, "/api/usage");
	assert.deepEqual(calls, Object.fromEntries(IDS.map((id) => [id, 1])), "a language or cadence change costs no upstream request");

	const region = await request(port, "/api/settings", { method: "POST", headers: { "x-dsh-desktop": "1" }, body: { kimiRegion: "cn" } });
	assert.equal(region.status, 200);
	await request(port, "/api/usage");
	assert.equal(calls.kimi, 2, "only the provider whose host changed is read again");
	assert.equal(calls.glm, 1);

	const key = await request(port, "/api/credentials", { method: "POST", headers: { "x-dsh-desktop": "1" }, body: { provider: "glm", value: "sk-glm" } });
	assert.equal(key.status, 200);
	await request(port, "/api/usage");
	assert.equal(calls.glm, 2, "a saved key belongs to its own provider");
	assert.equal(calls.kimi, 2);
	assert.equal(calls.minimax, 1);
});

test("every 405 names the allowed methods and every response is same-origin only", async (t) => {
	const { port } = await startServer(t);
	const usage = await request(port, "/api/usage", { method: "POST", headers: { "x-dsh-desktop": "1" }, body: {} });
	assert.equal(usage.status, 405);
	assert.equal(usage.headers.allow, "GET");
	const health = await request(port, "/api/health", { method: "POST", headers: { "x-dsh-desktop": "1" }, body: {} });
	assert.equal(health.status, 405);
	assert.equal(health.headers.allow, "GET, HEAD");
	const settings = await request(port, "/api/settings", { method: "PUT", body: "" });
	assert.equal(settings.status, 405);
	assert.equal(settings.headers.allow, "GET, HEAD, POST");

	// The panel's document and its API are for the panel's own origin: another
	// site's page gets neither a window handle nor a readable resource.
	const page = await request(port, "/");
	assert.equal(page.headers["cross-origin-opener-policy"], "same-origin");
	assert.equal(page.headers["cross-origin-resource-policy"], "same-origin");
	const api = await request(port, "/api/health");
	assert.equal(api.headers["cross-origin-resource-policy"], "same-origin");
	assert.equal(api.headers["access-control-allow-origin"], undefined, "still no CORS");
});

test("the server records its own pid, port and version for the CLI and the updater, never the token", async (t) => {
	const { home, instance, port } = await startServer(t);
	const stateFile = join(home, ".dsh-provider-usage", "server.json");
	const state = JSON.parse(readFileSync(stateFile, "utf8"));
	assert.equal(state.pid, process.pid);
	assert.equal(state.port, port);
	assert.equal(state.version, "9.9.9-test");
	assert.equal(typeof state.startedAt, "string");
	assert.equal(readFileSync(stateFile, "utf8").includes(TOKEN), false);
	assert.equal("token" in state, false);
	await instance.stop();
	assert.equal(existsSync(stateFile), false, "a clean stop removes the record");
});

test("the server starts when it is launched through a symlinked path", { timeout: 30000 }, async (t) => {
	// The entry check compares this module with process.argv[1]. argv keeps the
	// symlinks of the launch path while the module has its real path, so a
	// launch from a linked directory (macOS /tmp, a symlinked home) used to end
	// in exit 0 without a word and without a server.
	const dir = mkdtempSync(join(tmpdir(), "dsh-server-link-"));
	const home = join(dir, "home");
	mkdirSync(home);
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const link = join(dir, "linked-server.mjs");
	try {
		symlinkSync(fileURLToPath(new URL("../desktop/server.mjs", import.meta.url)), link);
	} catch (error) {
		// A shell without the privilege to create symlinks cannot build this.
		t.skip("symlinks are not available here: " + error.code);
		return;
	}

	// A scrubbed environment and a throwaway home keep the real keys and the
	// real journal out of the child; without a credential it calls no vendor.
	const child = spawn(process.execPath, [link, "--port", "0"], {
		env: { PATH: process.env.PATH, HOME: home, DSH_PROVIDER_USAGE_HOME: home, npm_config_registry: "http://127.0.0.1:9/" },
		stdio: ["ignore", "pipe", "pipe"]
	});
	t.after(() => {
		if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
	});
	let stderr = "";
	child.stderr.setEncoding("utf8");
	child.stderr.on("data", (chunk) => { stderr += chunk; });
	const ready = await new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("no DSH_DESKTOP_READY line within 15 s; stderr: " + stderr)), 15000);
		let stdout = "";
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			stdout += chunk;
			const line = stdout.split("\n").find((entry) => entry.startsWith("DSH_DESKTOP_READY "));
			if (line === undefined) return;
			clearTimeout(timer);
			resolve(JSON.parse(line.slice("DSH_DESKTOP_READY ".length)));
		});
		child.on("exit", (code) => {
			clearTimeout(timer);
			reject(new Error("the server exited with code " + code + " before it was ready; stderr: " + stderr));
		});
	});
	assert.equal(Number.isInteger(ready.port) && ready.port > 0, true, "a port was chosen");
	assert.equal(ready.version, JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);

	// SIGTERM is how the native shell stops it; the server then exits cleanly.
	const exited = new Promise((resolve) => child.on("exit", (code) => resolve(code)));
	child.kill("SIGTERM");
	const code = await exited;
	if (process.platform !== "win32") assert.equal(code, 0, "a clean shutdown");
});

test("Keychain migration verifies the complete legacy set, never downgrades on failure", async (t) => {
	const { home, port, items } = await startServer(t);
	const file = desktopConfigPath({ home, env: {} });
	writeFileSync(file, JSON.stringify({ credentials: { KIMI_API_KEY: "legacy" } }));
	const save = (provider, value) => request(port, "/api/credentials", {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body: { provider, value }
	});
	const migrated = await save("deepseek", "fresh");
	assert.equal(migrated.status, 200);
	const stored = JSON.parse(readFileSync(file, "utf8"));
	assert.deepEqual(stored.credentials, {});
	assert.deepEqual(items.get(stored.keychainId), { KIMI_API_KEY: "legacy", DEEPSEEK_API_KEY: "fresh" });
	assert.equal(migrated.json.credentials.kimi.source, "keychain");
	items.delete(stored.keychainId);
	const failed = await save("deepseek", "sensitive");
	assert.equal(failed.status, 500);
	assert.ok(!failed.body.includes("sensitive"));
	assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), stored);
});

test("Keychain migration rolls back a failed readback without exposing values", async (t) => {
	const operations = [];
	const { home, port } = await startServer(t, { keychain(op) {
		operations.push(op);
		if (op === "read") throw new Error("sensitive");
	} });
	const file = desktopConfigPath({ home, env: {} });
	const previous = JSON.stringify({ credentials: { KIMI_API_KEY: "legacy" } });
	writeFileSync(file, previous);
	const failed = await request(port, "/api/credentials", {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body: { provider: "deepseek", value: "sensitive" }
	});
	assert.equal(failed.status, 500);
	assert.ok(!failed.body.includes("sensitive"));
	assert.deepEqual(operations, ["create", "read", "remove"]);
	assert.equal(readFileSync(file, "utf8"), previous);
});

test("a fresh server reads saved keys from Keychain and refuses fallback when locked", async (t) => {
	const { home, port, items } = await startServer(t, { env: { KIMI_API_KEY: "env-fallback" } });
	const id = "325a53a1-48b4-40ed-9b6b-94bb79a30f1e";
	const file = desktopConfigPath({ home, env: {} });
	writeFileSync(file, JSON.stringify({ keychainId: id }));
	const locked = await request(port, "/api/settings");
	assert.equal(locked.status, 503);
	assert.equal(locked.json.error, "keychain-unavailable");
	assert.ok(!locked.body.includes("env-fallback"));
	items.set(id, { KIMI_API_KEY: "from-vault" });
	const restored = await request(port, "/api/settings");
	assert.equal(restored.status, 200);
	assert.equal(restored.json.credentials.kimi.source, "keychain");
	assert.ok(!restored.body.includes("from-vault"));
	assert.ok(!restored.body.includes(id));
});

test("named desktop accounts stay vendor-bound, keychain-only and editable", async t => {
	const calls = [];
	const { home, port, items } = await startServer(t, {
		fetchImpl: async (url, init) => {
			calls.push([url, init.headers.Authorization]);
			return Response.json({ data: { total_credits: 22, total_usage: 4 } });
		}
	});
	const send = (body, path = "/api/accounts") => request(port, path, {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body
	});
	const create = { action: "add", vendor: "OPENROUTER", alias: "LAB", enabled: true, value: "private-alpha" };
	const added = await send(create);
	assert.equal(added.status, 200);
	const row = added.json.extraAccounts.accounts[0];
	assert.match(row.ref, /^DSH_QUOTA_OPENROUTER_KEY_[0-9A-F]{32}$/);
	const stored = () => [...items.values()][0];
	assert.equal(stored()[row.ref], "private-alpha");
	assert.equal((await send(create)).status, 400);
	assert.equal((await send({ ...create, alias: "NEW", ref: "GITHUB_TOKEN" })).status, 400);
	assert.equal((await send({ ...create, alias: "bad alias" })).status, 400);
	assert.equal((await send({ ...create, vendor: "VERCEL", ref: row.ref, action: "edit" })).status, 400);
	assert.equal((await send({ ...create, vendor: "UNKNOWN" })).status, 400);
	await send({ extraAccounts: { codex: true, claude: true, accounts: [] } }, "/api/settings");
	const settings = await request(port, "/api/settings");
	assert.deepEqual(settings.json.config.extraAccounts, added.json.extraAccounts);
	const usage = await request(port, "/api/usage");
	assert.equal(usage.json.providers.at(-1).id, "openrouter:LAB");
	assert.equal(usage.json.providers.at(-1).balance.amount, 18);
	assert.equal(usage.json.enabled.at(-1), "openrouter:LAB");
	await request(port, "/api/usage");
	assert.deepEqual(calls, [["https://openrouter.ai/api/v1/credits", "Bearer private-alpha"]]);
	const edit = { ...row, alias: "TEAM", action: "edit", value: "private-beta" };
	const edited = await send(edit);
	assert.equal(edited.status, 200);
	assert.equal(stored()[row.ref], "private-beta");
	assert.equal((await request(port, "/api/usage")).json.providers.at(-1).id, "openrouter:TEAM");
	assert.equal(calls.at(-1)[1], "Bearer private-beta");
	assert.equal((await send({ ...edit, enabled: false, value: "" })).status, 200);
	assert.equal((await request(port, "/api/usage")).json.providers.length, IDS.length);
	assert.equal(stored()[row.ref], "private-beta");
	const snapshots = await send({ action: "snapshots", codex: true, claude: true });
	assert.equal(snapshots.json.extraAccounts.codex, true);
	assert.equal(snapshots.json.extraAccounts.claude, true);
	assert.equal((await send({ action: "delete", ref: row.ref })).status, 200);
	assert.equal(stored()[row.ref], undefined);
	assert.equal((await send({ action: "delete", ref: "DEEPSEEK_API_KEY" })).status, 400);
	const file = readFileSync(desktopConfigPath({ home, env: {} }), "utf8");
	assert.deepEqual(JSON.parse(file).extraAccounts.accounts, []);
	for (const text of [file, added.body, edited.body, settings.body, usage.body]) assert.doesNotMatch(text, /private-alpha|private-beta/);
});

test("desktop refuses unverified Keychain account creation and rolls back metadata", async t => {
	const { home, port } = await startServer(t, { keychain: operation => operation === "read" ? {} : undefined });
	const result = await request(port, "/api/accounts", {
		method: "POST", headers: { "x-dsh-desktop": "1" },
		body: { action: "add", vendor: "GLM_INTL", alias: "", enabled: true, value: "private-secret" }
	});
	assert.equal(result.status, 500);
	assert.doesNotMatch(result.body, /private-secret/);
	assert.equal(existsSync(desktopConfigPath({ home, env: {} })), false);
});

test("startup links available keys without copying secrets, enabling snapshots or making provider requests", async (t) => {
	const env = { OPENROUTER_API_KEY: "router-secret", VERCEL_AI_GATEWAY_API_KEY: "gateway-secret", UNRELATED: "other-secret" };
	let requests = 0;
	const { port, home, items } = await startServer(t, { env, fetchImpl: async () => { requests++; throw new Error("unexpected provider read"); } });
	for (const dir of [".commandcode", ".local/share/opencode", ".codex", ".claude"]) mkdirSync(join(home, dir), { recursive: true });
	writeFileSync(join(home, ".commandcode/auth.json"), JSON.stringify({ apiKey: "command-secret" }));
	writeFileSync(join(home, ".local/share/opencode/auth.json"), JSON.stringify({ opencode: { access: "console-secret" } }));
	writeFileSync(join(home, ".codex/auth.json"), "codex-secret");
	writeFileSync(join(home, ".claude/.credentials.json"), "claude-secret");
	assert.equal((await request(port, "/api/discovery", { auth: false })).status, 401);
	const detection = await request(port, "/api/discovery");
	assert.deepEqual(detection.json, { codex: true, claude: true, opencode: true, commandCode: true, vendors: ["OPENROUTER", "VERCEL"] });
	assert.ok(!detection.body.includes("secret"));
	assert.equal(items.size, 0);
	const settings = await request(port, "/api/settings");
	assert.doesNotMatch(settings.body, /secret/);
	assert.deepEqual(settings.json.config.extraAccounts, {
		codex: false, claude: false, accounts: [
			{ vendor: "OPENROUTER", ref: "OPENROUTER_API_KEY", alias: "", enabled: true },
			{ vendor: "VERCEL", ref: "VERCEL_AI_GATEWAY_API_KEY", alias: "", enabled: true }
		]
	});
	const send = vendor => request(port, "/api/accounts", {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body: { action: "import", vendor, ref: "UNRELATED" }
	});
	for (const vendor of ["UNRELATED", "DEEPSEEK", "VERCEL"]) assert.equal((await send(vendor)).status, 400);
	assert.equal(items.size, 0);
	assert.ok(!readFileSync(desktopConfigPath({ home, env }), "utf8").includes("secret"));
	assert.equal(requests, 0);
});

test("the unified editor stores a regional default and additional Kimi account independently", async t => {
	const { home, port, items } = await startServer(t);
	const post = (body, route = "/api/credentials") => request(port, route, {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body
	});
	const base = { provider: "kimi", vendor: "KIMI_CN", enabled: true, alias: "WORK", action: "add", value: "primary-secret" };
	assert.equal((await post({ ...base, region: "auto" })).status, 400);
	const added = await post({ ...base, region: "CN" });
	assert.equal(added.status, 200);
	assert.equal(added.json.config.kimiRegion, "cn");
	assert.equal(added.json.config.accountAliases.kimi, "WORK");
	assert.ok(!added.body.includes("primary-secret"));
	assert.equal((await post({ ...base, region: "INTL" })).status, 400, "adding again cannot replace the default");
	const other = await post({ vendor: "KIMI_INTL", alias: "HOME", enabled: true, action: "add", value: "named-secret" }, "/api/accounts");
	assert.equal(other.status, 200);
	const ref = other.json.extraAccounts.accounts[0].ref;
	const renamed = await post({ ...base, action: "edit", alias: "TEAM", enabled: false, value: "" });
	assert.equal(renamed.json.config.kimiRegion, "cn");
	assert.equal(renamed.json.config.accountAliases.kimi, "TEAM");
	assert.equal(renamed.json.config.kimiEnabled, false);
	assert.equal(renamed.json.config.extraAccounts.accounts[0].ref, ref);
	assert.deepEqual([...items.values()], [{ KIMI_API_KEY: "primary-secret", [ref]: "named-secret" }]);
	const update = await post({ ...base, action: "edit", value: "updated-secret" });
	assert.equal(update.json.config.kimiEnabled, true);
	assert.equal(update.json.config.kimiRegion, "cn");
	assert.deepEqual([...items.values()], [{ KIMI_API_KEY: "updated-secret", [ref]: "named-secret" }]);
	const deleted = await post({ ...base, action: "delete", value: "" });
	assert.equal(deleted.json.config.accountAliases.kimi, undefined);
	assert.equal(deleted.json.credentials.kimi.configured, false);
	assert.deepEqual([...items.values()], [{ [ref]: "named-secret" }]);
	assert.ok(!readFileSync(desktopConfigPath({home, env: {}}), "utf8").includes("secret"));
});

test("environment accounts remain external and a GLM key replacement resets spending consent", async t => {
	const { port, items } = await startServer(t, { env: { ZAI_API_KEY: "external-secret" } });
	const post = (body, route = "/api/credentials") => request(port, route, {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body
	});
	await post({ glmResetAutoUse: true }, "/api/settings");
	const base = { provider: "glm", vendor: "GLM", enabled: false, alias: "WORK", action: "edit", value: "" };
	const disabled = await post(base);
	assert.equal(disabled.json.config.glmEnabled, false);
	assert.equal(disabled.json.config.glmResetAutoUse, true);
	assert.equal(items.size, 0);
	assert.ok(!disabled.body.includes("external-secret"));
	assert.equal((await post({ ...base, action: "delete" })).status, 400);
	const override = await post({ ...base, enabled: true, value: "replacement" });
	assert.equal(override.json.config.glmResetAutoUse, false);
	assert.equal(override.json.credentials.glm.source, "keychain");
	const fallback = await post({ ...base, action: "delete" });
	assert.equal(fallback.json.credentials.glm.configured, false, "deletion prevents automatic re-linking");
});

test("regional edits route existing and replacement keys to the selected hosts and reject conflicts", async t => {
	const calls = [];
	const readers = fakeReaders();
	delete readers.kimi;
	const { port, items, home } = await startServer(t, { readers, fetchImpl: async (url, init) => {
		calls.push([new URL(url).hostname, new Headers(init.headers).get("authorization")]);
		return Response.json({ usages: { limit_5h: { used_ratio: 0.1, reset_time: "2099-01-01T10:00:00Z" } } });
	} });
	const post = body => request(port, body.provider ? "/api/credentials" : "/api/accounts", {
		method: "POST", headers: { "x-dsh-desktop": "1" }, body
	});
	const primary = { provider: "kimi", vendor: "KIMI_CN", region: "CN", enabled: true, alias: "A", action: "add", value: "primary" };
	assert.equal((await post(primary)).status, 200);
	const added = await post({ vendor: "KIMI_INTL", alias: "B", action: "add", enabled: true, value: "named" });
	const account = added.json.extraAccounts.accounts[0];
	const move = { ...account, action: "edit", vendor: "KIMI_CN", value: "", alias: "C" };
	const edit = { ...primary, action: "edit", region: "INTL", vendor: "KIMI_INTL", value: "", alias: "D" };
	const file = desktopConfigPath({home, env: {}});
	const before = readFileSync(file, "utf8");
	assert.equal((await post({ ...move, alias: "A", value: "danger" })).status, 400);
	assert.equal((await post({ ...edit, alias: "B", value: "danger" })).status, 400);
	assert.equal((await post({ ...move, vendor: "MINIMAX_CN" })).status, 400);
	assert.equal((await post({ ...edit, vendor: "GLM_INTL" })).status, 400);
	assert.equal((await post({ ...edit, region: "EU" })).status, 400);
	assert.equal(readFileSync(file, "utf8"), before);
	assert.equal((await post(move)).json.extraAccounts.accounts[0].ref, account.ref);
	assert.equal((await post(edit)).json.config.kimiRegion, "intl");
	assert.deepEqual([...items.values()], [{ KIMI_API_KEY: "primary", [account.ref]: "named" }]);
	await request(port, "/api/usage");
	assert.deepEqual(calls.sort(), [["api.kimi.ai", "Bearer primary"], ["api.kimi.com", "Bearer named"]]);
	calls.length = 0;
	assert.equal((await post({ ...edit, region: "CN", vendor: "KIMI_CN", value: "new-primary" })).status, 200);
	assert.equal((await post({ ...move, vendor: "KIMI_INTL", value: "new-named" })).status, 200);
	await request(port, "/api/usage");
	assert.deepEqual(calls.sort(), [["api.kimi.ai", "Bearer new-named"], ["api.kimi.com", "Bearer new-primary"]]);
	assert.doesNotMatch(readFileSync(file, "utf8"), /new-primary|new-named/);
});

test("a failing Keychain verification rolls back an edited region, alias and credential", async t => {
	let vault, fail = false, corrupt = false;
	const { port, home } = await startServer(t, {keychain(op, id, data) {
		if (op === "read") return corrupt ? {} : structuredClone(vault);
		vault = structuredClone(data);
		corrupt = fail;
		fail = false;
	}});
	const post = body => request(port, "/api/accounts", {method:"POST", headers:{"x-dsh-desktop":"1"}, body});
	const add = await post({action:"add", vendor:"MINIMAX_CN", enabled:true, alias:"OLD", value:"original"});
	const account = add.json.extraAccounts.accounts[0];
	const file = desktopConfigPath({home, env:{}});
	const before = readFileSync(file, "utf8");
	fail = true;
	const failed = await post({...account, action:"edit", vendor:"MINIMAX_INTL", alias:"NEW", value:"replacement"});
	assert.equal(failed.status, 500);
	assert.equal(readFileSync(file, "utf8"), before);
	assert.deepEqual(vault, {[account.ref]:"original"});
	assert.doesNotMatch(failed.body, /original|replacement/);
});

test("GLM switching away from a custom endpoint also withdraws prior auto-use consent", async t => {
	const { port } = await startServer(t, {env:{ ZAI_API_KEY:"synthetic" }, autoRedeem:{}});
	const post = (body, route = "/api/credentials") => request(port, route, {method:"POST", headers:{"x-dsh-desktop":"1"}, body});
	await post({glmBaseUrl:"https://open.bigmodel.cn"}, "/api/settings");
	await post({glmResetAutoUse:true}, "/api/settings");
	const change = {provider:"glm", vendor:"GLM", alias:"HOME", action:"edit", value:"", enabled:true};
	const renamed = await post(change);
	assert.equal(renamed.json.config.glmResetAutoUse, true);
	assert.equal(renamed.json.config.glmBaseUrl, "https://open.bigmodel.cn");
	const moved = await post({...change, vendor:"GLM_INTL", region:"INTL"});
	assert.equal(moved.json.config.glmResetAutoUse, false);
	assert.equal(moved.json.config.glmRegion, "zai");
	assert.equal(moved.json.config.glmBaseUrl, "");
	assert.equal(moved.json.credentials.glm.source, "env");
});

test("linked keys resolve only at use, can move to Keychain and stay removed after restart", async t => {
	const env = { OPENROUTER_API_KEY: "external-secret", DSH_QUOTA_OPENROUTER_KEY_ALT: "alternate-secret",
		DSH_QUOTA_CODEX_LOCAL: "1", DSH_QUOTA_CLAUDE_LOCAL: "1", AI_GATEWAY_API_KEY: "broken\nsecret" };
	const calls = [];
	const { home, port, instance, items } = await startServer(t, { env, fetchImpl: async (url, init) => {
		calls.push([url, init.headers.Authorization]);
		return Response.json({ data: { total_credits: 22, total_usage: 4 } });
	} });
	const file = desktopConfigPath({ home, env });
	const extra = JSON.parse(readFileSync(file, "utf8")).extraAccounts;
	assert.deepEqual(extra, { codex: false, claude: false, accounts: [
		{ vendor: "OPENROUTER", ref: "OPENROUTER_API_KEY", alias: "", enabled: true }
	] });
	assert.deepEqual(calls, []);
	const post = body => request(port, "/api/accounts", {method: "POST", headers: {"x-dsh-desktop": "1"}, body});
	const row = extra.accounts[0];
	await request(port, "/api/usage");
	assert.deepEqual(calls, [["https://openrouter.ai/api/v1/credits", "Bearer external-secret"]]);
	const renamed = await post({ ...row, alias: "LAB", action: "edit", value: "" });
	assert.equal(renamed.json.extraAccounts.accounts[0].ref, row.ref);
	assert.equal(items.size, 0);
	const replacement = await post({ ...row, alias: "LAB", action: "edit", value: "private-secret" });
	const saved = replacement.json.extraAccounts.accounts[0];
	assert.match(saved.ref, /^DSH_QUOTA_OPENROUTER_KEY_[0-9A-F]{32}$/);
	assert.deepEqual([...items.values()], [{ [saved.ref]: "private-secret" }]);
	await request(port, "/api/usage");
	assert.equal(calls.at(-1)[1], "Bearer private-secret");
	assert.equal((await post({ action: "delete", ref: saved.ref })).status, 200);
	const before = readFileSync(file, "utf8");
	assert.doesNotMatch(before, /secret/);
	await instance.stop();
	const restarted = await startServer(t, { home, env, keychain: (_, id) => items.get(id) });
	assert.equal(readFileSync(file, "utf8"), before);
	assert.deepEqual((await request(restarted.port, "/api/settings")).json.config.extraAccounts.accounts, []);
	assert.deepEqual((await request(restarted.port, "/api/discovery")).json.vendors, []);
});

test("startup skips configured, disabled and cross-region accounts and preserves unrelated fields", async t => {
	const home = tempHome();
	const env = {
		DSH_QUOTA_GLM_CN_KEY_WORK: "new-secret", DSH_QUOTA_KIMI_CN_KEY_WORK: "new-secret",
		DSH_QUOTA_MINIMAX_CN_KEY_A: "first-secret", DSH_QUOTA_MINIMAX_INTL_KEY_B: "second-secret",
		DSH_QUOTA_DEEPSEEK_KEY_TEAM: "new-secret", KIMI_API_KEY: "new-secret",
		ZAI_CODING_CN_API_KEY: "new-secret", OPENROUTER_API_KEY: "new-secret",
		DSH_QUOTA_VERCEL_KEY_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA: "reserved-secret"
	};
	const file = desktopConfigPath({ home, env });
	mkdirSync(join(file, ".."), { recursive: true });
	const existing = [
		{ vendor: "KIMI_INTL", alias: "OFF", ref: "DSH_QUOTA_KIMI_INTL_KEY_OFF", enabled: false },
		{ vendor: "OPENROUTER", alias: "LAB", ref: "DSH_QUOTA_OPENROUTER_KEY_LAB", enabled: false }
	];
	const config = { deepseekEnabled: false, customFutureField: 17, credentials: { ZAI_API_KEY: "existing" },
		extraAccounts: { codex: false, claude: false, accounts: existing } };
	writeFileSync(file, JSON.stringify(config));
	const {port, instance} = await startServer(t, { home, env });
	const data = await request(port, "/api/settings");
	assert.equal(data.json.credentials.kimi.configured, false);
	assert.equal(data.json.credentials.glm.ref, "ZAI_API_KEY");
	assert.equal(data.json.config.glmResetAutoUse, false);
	assert.doesNotMatch(data.body, /secret|existing/);
	const snapshot = readFileSync(file, "utf8");
	assert.deepEqual(JSON.parse(snapshot), { ...config, extraAccounts: { ...config.extraAccounts, accounts: [
		...existing, { vendor: "MINIMAX_CN", alias: "A", ref: "DSH_QUOTA_MINIMAX_CN_KEY_A", enabled: true }
	] } });
	await instance.stop();
	await startServer(t, {home, env});
	assert.equal(readFileSync(file, "utf8"), snapshot);
});

test("startup leaves damaged settings untouched and never accepts a different vendor's key", async t => {
	for (const text of ["{", JSON.stringify({extraAccounts: {codex: false, claude: false, accounts: [
		{vendor: "VERCEL", alias: "", enabled: true, ref: "OPENROUTER_API_KEY"}
	]}})]) {
		const home = tempHome();
		const env = { OPENROUTER_API_KEY: "synthetic" };
		const file = desktopConfigPath({ home, env });
		mkdirSync(join(file, ".."), { recursive: true });
		writeFileSync(file, text);
		const {port} = await startServer(t, {home, env});
		assert.equal(readFileSync(file, "utf8"), text);
		assert.deepEqual((await request(port, "/api/settings")).json.config.extraAccounts.accounts, []);
	}
});

test("MiMo and Moonshot link each fresh region once and preserve disabled and removed families", async t => {
	const env = {
		XIAOMI_API_KEY: "sk-wallet-secret", XIAOMI_TOKEN_PLAN_CN_API_KEY: "tp-cn-secret",
		XIAOMI_TOKEN_PLAN_SGP_API_KEY: "tp-sgp-secret", XIAOMI_TOKEN_PLAN_AMS_API_KEY: "tp-ams-secret",
		MOONSHOT_API_KEY: "fallback-secret", MOONSHOT_CN_API_KEY: "cn-secret", MOONSHOT_INTL_API_KEY: "intl-secret",
		DSH_QUOTA_MOONSHOT_CN_KEY_WORK: "duplicate-secret"
	};
	const {home, port, instance, items} = await startServer(t, {env});
	const settings = await request(port, "/api/settings");
	const accounts = settings.json.config.extraAccounts.accounts;
	assert.equal(accounts.length, 6);
	assert.ok(accounts.every(row => row.enabled));
	assert.deepEqual(Object.fromEntries(accounts.map(row => [row.vendor, row.ref])), {
		XIAOMI: "XIAOMI_API_KEY", XIAOMI_TOKEN_PLAN_CN: "XIAOMI_TOKEN_PLAN_CN_API_KEY",
		XIAOMI_TOKEN_PLAN_AMS: "XIAOMI_TOKEN_PLAN_AMS_API_KEY", XIAOMI_TOKEN_PLAN_SGP: "XIAOMI_TOKEN_PLAN_SGP_API_KEY",
		MOONSHOT_CN: "MOONSHOT_CN_API_KEY", MOONSHOT_INTL: "MOONSHOT_INTL_API_KEY"
	});
	assert.equal(settings.json.credentials.kimi.configured, false);
	assert.doesNotMatch(settings.body, /secret/);
	const post = body => request(port, "/api/accounts", {method: "POST", headers: {"x-dsh-desktop": "1"}, body});
	for (const row of accounts) {
		const action = row.vendor === "MOONSHOT_CN" ? "edit" : "delete";
		assert.equal((await post({...row, action, enabled: false, value: ""})).status, 200);
	}
	const file = desktopConfigPath({home, env});
	const before = readFileSync(file, "utf8");
	assert.doesNotMatch(before, /secret/);
	assert.equal(items.size, 0);
	await instance.stop();
	const next = await startServer(t, {home, env});
	const after = await request(next.port, "/api/settings");
	assert.deepEqual(after.json.config.extraAccounts.accounts, [
		{vendor: "MOONSHOT_CN", alias: "", ref: "MOONSHOT_CN_API_KEY", enabled: false}
	]);
	assert.equal(readFileSync(file, "utf8"), before);
});

test("MiMo and Moonshot region edits retain keys, isolate products, and route to the selected host", async t => {
	const calls = new Map();
	const env = { XIAOMI_TOKEN_PLAN_SGP_API_KEY: "tp-plan-secret", MOONSHOT_API_KEY: "moon-secret", XIAOMI_API_KEY: "tp-wrong" };
	const {home, port, items} = await startServer(t, {env, fetchImpl: async (url, init) => {
		calls.set(String(url), new Headers(init.headers).get("authorization"));
		if (String(url).includes("moonshot")) return Response.json({code: 0, status: true, data: {available_balance: 20}});
		if (String(url).endsWith("balance")) return Response.json({object: "balance", is_available: true, balance_infos: [{currency: "CNY", total_available: "2.55"}]});
		return Response.json({object: "token_plan", period: {start_at: "2026-09-21 23:59:59", end_at: "2027-09-21 23:59:59"},
			quota: {total_credits: 100, used_credits: 25, remaining_credits: 75}});
	}});
	const post = body => request(port, "/api/accounts", {method: "POST", headers: {"x-dsh-desktop": "1"}, body});
	const read = async () => (await request(port, "/api/settings")).json.config.extraAccounts.accounts;
	const rows = await read();
	assert.equal(rows.length, 2);
	const plan = rows.find(row => row.vendor === "XIAOMI_TOKEN_PLAN_SGP");
	const moon = rows.find(row => row.vendor === "MOONSHOT_CN");
	assert.equal(moon.ref, "MOONSHOT_API_KEY");
	const change = (row, vendor, alias, value = "") => post({...row, vendor, alias, value, action: "edit"});
	assert.equal((await change(plan, "XIAOMI", "LAB")).status, 400);
	assert.equal((await change(plan, "XIAOMI_TOKEN_PLAN_AMS", "LAB", "sk-bad")).status, 400);
	assert.equal((await change(moon, "KIMI_CN", "TEAM")).status, 400);
	assert.equal((await change(plan, "XIAOMI_TOKEN_PLAN_AMS", "LAB")).status, 200);
	assert.equal((await change(moon, "MOONSHOT_INTL", "TEAM")).status, 200);
	assert.equal(items.size, 0);
	const add = (vendor, alias, value) => post({vendor, alias, value, action: "add", enabled: true});
	assert.equal((await add("XIAOMI", "", "sk-wallet-secret")).status, 200);
	assert.equal((await add("XIAOMI_TOKEN_PLAN_CN", "DEV", "tp-dev-secret")).status, 200);
	const saved = (await read()).find(row => row.alias === "DEV");
	assert.equal((await change(saved, "XIAOMI_TOKEN_PLAN_AMS", "LAB")).status, 400);
	assert.equal((await change(saved, "XIAOMI_TOKEN_PLAN_SGP", "WORK")).status, 200);
	assert.equal((await read()).find(row => row.alias === "WORK").ref, saved.ref);
	const usage = await request(port, "/api/usage");
	assert.deepEqual(Object.fromEntries(calls), {
		"https://api.xiaomimimo.com/v1/platform/balance": "Bearer sk-wallet-secret",
		"https://token-plan-ams.xiaomimimo.com/v1/platform/token_plan": "Bearer tp-plan-secret",
		"https://token-plan-sgp.xiaomimimo.com/v1/platform/token_plan": "Bearer tp-dev-secret",
		"https://api.moonshot.ai/v1/users/me/balance": "Bearer moon-secret"
	});
	const extras = usage.json.providers.slice(-4);
	assert.ok(extras.every(row => row.status === "ok"));
	assert.equal(extras.find(row => row.id.endsWith(":LAB")).windows[0].percent, 25);
	assert.equal(extras.find(row => row.id.endsWith(":TEAM")).balance.amount, 20);
	assert.equal(extras.find(row => row.id === "xiaomi").balance.amount, 2.55);
	assert.doesNotMatch(usage.body + readFileSync(desktopConfigPath({home, env}), "utf8"), /secret/);
});

test("Copilot uses only dedicated billing tokens and passes actual usage through without a cap", async t => {
	const env = { GITHUB_TOKEN: "unrelated-secret", GH_TOKEN: "cli-secret", GITHUB_COPILOT_BILLING_TOKEN: "github_pat_billingsecret" };
	const calls = [];
	const {home, port, items} = await startServer(t, {env, fetchImpl: async (target, init) => {
		const url = new URL(target);
		const token = new Headers(init.headers).get("authorization");
		const login = token === "Bearer github_pat_billingsecret" ? "octocat" : "test-user";
		calls.push({url, token});
		if (url.pathname === "/user") return Response.json({login});
		return Response.json({user: login, usageItems: [{product: "Copilot AI Credits", sku: "AI Credit",
			unitType: "ai-credits", grossQuantity: login === "octocat" ? 37.5 : 42}]});
	}});
	assert.equal(calls.length, 0);
	const settings = await request(port, "/api/settings");
	assert.deepEqual(settings.json.config.extraAccounts.accounts, [
		{vendor: "GITHUB_COPILOT", alias: "", ref: "GITHUB_COPILOT_BILLING_TOKEN", enabled: true}
	]);
	assert.equal(items.size, 0);
	const post = body => request(port, "/api/accounts", {method: "POST", headers: {"x-dsh-desktop": "1"}, body});
	const add = await post({action: "add", vendor: "GITHUB_COPILOT", alias: "DEV", value: "github_pat_devsecret", enabled: true});
	assert.equal(add.status, 200);
	const saved = add.json.extraAccounts.accounts[1];
	assert.match(saved.ref, /^DSH_QUOTA_GITHUB_COPILOT_KEY_[0-9A-F]{32}$/);
	assert.equal((await post({...saved, vendor: "QWEN_TOKEN_PLAN_TEAM_CN", action: "edit", value: ""})).status, 400);
	const usage = await request(port, "/api/usage");
	assert.equal(calls.length, 4);
	assert.ok(calls.every(call => call.url.origin === "https://api.github.com"));
	for (const [login, token, alias, quantity] of [["octocat", "billing", "", 37.5], ["test-user", "dev", ":DEV", 42]]) {
		const urls = calls.filter(call => call.token === "Bearer github_pat_" + token + "secret").map(call => call.url);
		assert.deepEqual(urls.map(url => url.pathname), ["/user", "/users/" + login + "/settings/billing/ai_credit/usage"]);
		const row = usage.json.providers.find(row => row.id === "github_copilot" + alias);
		assert.equal(row.status, "ok");
		assert.deepEqual(row.windows, []);
		assert.equal(row.balance, null);
		assert.equal(row.meta.usageOnly, true);
		assert.equal(row.meta.unit, "credits");
		assert.equal(row.meta.used, quantity);
		const query = urls[1].searchParams;
		assert.equal(row.meta.period, query.get("year") + "-" + query.get("month").padStart(2, "0"));
	}
	assert.doesNotMatch(settings.body + add.body + usage.body + readFileSync(desktopConfigPath({home, env}), "utf8"), /secret|octocat|test-user/);
});

test("Qwen links dedicated billing credentials by plan and region, preserving removals and disabled accounts", async t => {
	const env = {
		QWEN_TOKEN_PLAN_TEAM_CN_BILLING: "seat:seat-123:demo:cnsecret",
		QWEN_TOKEN_PLAN_TEAM_INTL_BILLING: "seat:seat-456:demo:intlsecret",
		QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING: "console:cnsecret",
		QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING: "console:intlsecret"
	};
	const {home, port, instance, items} = await startServer(t, {env});
	const settings = await request(port, "/api/settings");
	const rows = settings.json.config.extraAccounts.accounts;
	assert.equal(rows.length, 4);
	assert.deepEqual(rows.map(row => row.ref).sort(), Object.keys(env).sort());
	assert.ok(rows.every(row => row.ref === row.vendor + "_BILLING" && row.enabled));
	assert.doesNotMatch(settings.body, /secret|seat-123|seat-456/);
	const post = body => request(port, "/api/accounts", {method: "POST", headers: {"x-dsh-desktop": "1"}, body});
	for (const row of rows) {
		const action = row.vendor === "QWEN_TOKEN_PLAN_TEAM_CN" ? "edit" : "delete";
		assert.equal((await post({...row, action, enabled: false, value: ""})).status, 200);
	}
	assert.equal(items.size, 0);
	const file = desktopConfigPath({home, env});
	const before = readFileSync(file, "utf8");
	assert.doesNotMatch(before, /secret|seat-123|seat-456/);
	await instance.stop();
	const next = await startServer(t, {home, env});
	const saved = (await request(next.port, "/api/settings")).json.config.extraAccounts.accounts;
	assert.deepEqual(saved, [{vendor: "QWEN_TOKEN_PLAN_TEAM_CN", alias: "", ref: "QWEN_TOKEN_PLAN_TEAM_CN_BILLING", enabled: false}]);
	assert.equal(readFileSync(file, "utf8"), before);
});

test("Qwen Keychain edits preserve billing credentials across regions and refuse model keys", async t => {
	const calls = [];
	const env = {
		QWEN_TOKEN_PLAN_TEAM_CN_BILLING: "sk-modelsecret", QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING: "sk-modelsecret",
		GITHUB_COPILOT_BILLING_TOKEN: "ghp-unrelatedsecret", GH_TOKEN: "github_pat_unrelatedsecret"
	};
	const {home, port, items} = await startServer(t, {env, fetchImpl: async (target, init) => {
		const url = new URL(target);
		calls.push([init.method || "GET", url.hostname, url.pathname, url.searchParams.get("SeatId")]);
		if (url.hostname.startsWith("modelstudio.")) return Response.json({Success: true, Data: {Items: [
			{SeatId: "seat-123", EquityList: [{EquityType: "CREDITS", CycleTotalValue: 100, CycleSurplusValue: 33}]}
		]}});
		return Response.json({data: {per5HourPercentage: 12, per1WeekPercentage: 35}});
	}});
	const post = body => request(port, "/api/accounts", {method: "POST", headers: {"x-dsh-desktop": "1"}, body});
	const add = (vendor, alias, value) => post({vendor, alias, value, enabled: true, action: "add"});
	const edit = (row, vendor, alias, value = "") => post({...row, action: "edit", vendor, alias, value});
	assert.deepEqual((await request(port, "/api/settings")).json.config.extraAccounts.accounts, []);
	for (const vendor of ["QWEN_TOKEN_PLAN_TEAM_CN", "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", "GITHUB_COPILOT"]) {
		assert.equal((await add(vendor, "LAB", "sk-wrongsecret")).status, 400);
	}
	assert.equal(items.size, 0);
	const first = await add("QWEN_TOKEN_PLAN_TEAM_CN", "WORK", "seat:seat-123:demo:teamsecret");
	assert.equal(first.status, 200);
	const second = await add("QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", "LAB", "console:personalsecret");
	assert.equal(second.status, 200);
	const [team, personal] = second.json.extraAccounts.accounts;
	assert.equal((await edit(team, personal.vendor, "OTHER")).status, 400);
	assert.equal((await edit(personal, team.vendor, "OTHER")).status, 400);
	const original = structuredClone([...items.values()]);
	const move = await edit(team, "QWEN_TOKEN_PLAN_TEAM_INTL", "DEV");
	assert.equal(move.status, 200);
	assert.equal(move.json.extraAccounts.accounts[0].ref, team.ref);
	const change = await edit(personal, "QWEN_TOKEN_PLAN_INDIVIDUAL_CN", "HOME");
	assert.equal(change.status, 200);
	assert.equal(change.json.extraAccounts.accounts[1].ref, personal.ref);
	assert.deepEqual([...items.values()], original);
	const usage = await request(port, "/api/usage");
	assert.deepEqual(calls.sort(), [
		["GET", "modelstudio.ap-southeast-1.aliyuncs.com", "/tokenplan/subscription/seat-detail", "seat-123"],
		["POST", "bailian-cs.console.aliyun.com", "/cli/api.json", null]
	]);
	const teamRow = usage.json.providers.find(row => row.id.endsWith(":DEV"));
	assert.deepEqual(teamRow.windows.map(row => [row.key, row.percent]), [["billing-period", 67]]);
	const individualRow = usage.json.providers.find(row => row.id.endsWith(":HOME"));
	assert.deepEqual(individualRow.windows.map(row => [row.key, row.percent]), [["five-hour", 12], ["weekly", 35]]);
	assert.doesNotMatch(usage.body + second.body + readFileSync(desktopConfigPath({home, env}), "utf8"), /secret|seat-123/);
});

test("Qwen personal profiles are linked by reference, and model keys and invalid profile names are rejected", async t => {
	const env = {QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING: "bl:local_test", QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING: "console:sk-test"};
	const {port, home, items} = await startServer(t, {env});
	const settings = await request(port, "/api/settings");
	assert.deepEqual(settings.json.config.extraAccounts.accounts, [
		{vendor: "QWEN_TOKEN_PLAN_INDIVIDUAL_CN", alias: "", ref: "QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING", enabled: true}
	]);
	const add = value => request(port, "/api/accounts", {
		method: "POST", headers: {"x-dsh-desktop": "1"},
		body: {vendor: "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", alias: "DEV", value, action: "add", enabled: false}
	});
	for (const value of ["bl:../work", "bl:-v", "bl:" + "a".repeat(65), "console:sk-test"]) {
		assert.equal((await add(value)).status, 400);
	}
	assert.equal(items.size, 0);
	const saved = await add("bl:private_test");
	assert.equal(saved.status, 200);
	const ref = saved.json.extraAccounts.accounts[1].ref;
	assert.deepEqual([...items.values()], [{[ref]: "bl:private_test"}]);
	assert.doesNotMatch(saved.body + settings.body + readFileSync(desktopConfigPath({home, env}), "utf8"), /private_test|local_test|sk-test/);
});
