// The desktop server is loopback-only, serves the standalone UI, and never
// returns credentials. Tests inject fake readers so nothing touches the network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { request as httpRequest } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDesktopServer } from "../desktop/server.mjs";
import { desktopConfigPath } from "../desktop/lib/paths.mjs";

const IDS = ["opencode-go", "command-code", "glm"];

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

function request(port, path, options = {}) {
	return new Promise((resolvePromise, rejectPromise) => {
		const headers = { host: "127.0.0.1:" + port, ...(options.headers ?? {}) };
		const request = httpRequest({ host: "127.0.0.1", port, path, method: options.method ?? "GET", headers }, (response) => {
			let body = "";
			response.setEncoding("utf8");
			response.on("data", (chunk) => { body += chunk; });
			response.on("end", () => {
				let json = null;
				try { json = JSON.parse(body); } catch { /* HTML / plain text */ }
				resolvePromise({ status: response.statusCode, headers: response.headers, body, json });
			});
		});
		request.on("error", rejectPromise);
		if (options.body !== undefined) request.write(typeof options.body === "string" ? options.body : JSON.stringify(options.body));
		request.end();
	});
}

async function startServer(t, overrides = {}) {
	const home = tempHome();
	const instance = createDesktopServer({
		home,
		env: {},
		version: "9.9.9-test",
		readers: fakeReaders(),
		...overrides
	});
	const { port } = await instance.start({ port: 0 });
	t.after(async () => {
		await instance.stop();
		rmSync(home, { recursive: true, force: true });
	});
	return { home, instance, port };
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
	assert.equal(calls, 3);

	const cached = await request(port, "/api/usage");
	assert.equal(cached.status, 200);
	assert.equal(calls, 3, "a second poll inside the TTL reuses the cache");

	const forced = await request(port, "/api/usage?refresh=1");
	assert.equal(forced.status, 200);
	assert.equal(calls, 6, "refresh=1 reads every provider again");
	assert.equal(forced.json.fetchedAt.length > 0, true);
});

test("settings redact credentials and POSTs require the desktop header", async (t) => {
	const { home, port } = await startServer(t);

	const settings = await request(port, "/api/settings");
	assert.equal(settings.status, 200);
	assert.equal(settings.json.config.credentials, undefined);
	assert.equal(settings.json.config.credentialOverrideCount, 0);
	assert.equal(settings.json.launchAtLogin.appInstalled, false);
	assert.equal(settings.json.app.version, "9.9.9-test");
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
