// Host-half regressions for the 2026-12-16 audit: chunked request bodies,
// expectedRevision validation, the 502 fallback, live account/route refs and
// bounded provider error text.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	callRoute,
	installWire,
	loadHost,
	makeCtx,
	makeSettings
} from "./support/harness.mjs";

const host = await loadHost();
const session = await import("../lib/opencode-session.js");
const probe = await import("../lib/host/probe.js");
const usage = await import("../lib/host/usage.js");
const { USAGE_ERROR_TEXT_MAX } = await import("../lib/host/common.js");

const CREDS = { OPENCODE_GO_API_KEY: "sk-go", COMMANDCODE_API_KEY: "sk-cc", ZAI_API_KEY: "sk-glm" };

/** Boot one plugin instance (the settings suite's helper, trimmed). */
function boot({ config = {}, entries = [], credentialMap = CREDS, settings, services, port = 1234, entryConfig } = {}) {
	installWire({});
	const merged = { ...(services ?? {}), ...(settings === undefined ? {} : { settings }) };
	const bundle = makeCtx({ entries, services: merged, credentialMap, port, entryConfig });
	const resolved = config;
	if (resolved.cacheMs === undefined) resolved.cacheMs = 0;
	if (resolved.commandCodeAuthFile === undefined) resolved.commandCodeAuthFile = "/nonexistent/commandcode-auth.json";
	if (resolved.opencodeConsoleEnabled === undefined) resolved.opencodeConsoleEnabled = false;
	host.apply(bundle.ctx, resolved);
	return { ...bundle, config: resolved };
}

const DEFAULTS = {
	opencodeGoEnabled: true,
	commandCodeEnabled: true,
	glmEnabled: true,
	providerOrder: ["glm", "opencode-go", "command-code"]
};
const JSON_HEADERS = { "content-type": "application/json" };

test("a settings body split inside a multi-byte character decodes once", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const body = Buffer.from(
		JSON.stringify({ patch: { opencodeConsoleOrgId: "组织-中文" }, expectedRevision: 1 }),
		"utf8"
	);
	const at = body.indexOf(Buffer.from("组", "utf8"));
	assert.ok(at > 0, "the body contains the multi-byte marker");
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: JSON_HEADERS,
		// Split after the first byte of 组: the second chunk starts mid-character.
		chunks: [body.subarray(0, at + 1), body.subarray(at + 1)]
	});
	assert.equal(res.status, 200);
	assert.equal(settings.updates[0].patch.opencodeConsoleOrgId, "组织-中文");
});

test("an over-limit settings body answers 413, not invalid JSON", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: JSON_HEADERS,
		body: "x".repeat(70_000)
	});
	assert.equal(res.status, 413);
	assert.equal(settings.updates.length, 0);
});

test("expectedRevision must be a non-negative integer when present", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	for (const expectedRevision of ["1", 1.5, -1, true]) {
		const res = await callRoute(routes, "/provider-usage/settings", {
			method: "POST",
			headers: JSON_HEADERS,
			body: JSON.stringify({ patch: { glmRegion: "zai" }, expectedRevision })
		});
		assert.equal(res.status, 400, JSON.stringify(expectedRevision));
	}
	assert.equal(settings.updates.length, 0);
	// null means "no CAS" and keeps working for clients without a revision.
	const ok = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: JSON_HEADERS,
		body: JSON.stringify({ patch: { glmRegion: "zai" }, expectedRevision: null })
	});
	assert.equal(ok.status, 200);
	assert.equal(settings.updates.length, 1);
});

test("a config read failure still answers the usage route with 502 JSON", async () => {
	const { routes, ctx } = boot({});
	ctx.loader.entries = () => {
		throw new Error("loader is gone");
	};
	const res = await callRoute(routes, "/provider-usage/usage");
	assert.equal(res.status, 502);
	assert.equal(res.body.ok, false);
	assert.deepEqual(res.body.providerOrder, []);
	assert.deepEqual(res.body.providers, []);
});

test("account fields that are live refs still match the active account", () => {
	const ctx = {
		loader: {
			entries: () => [{
				options: { id: "opencode-go" },
				fiber: {
					uid: 7,
					config: {
						apiKeyEnv: "OPENCODE_API_KEY",
						accounts: [
							{ apiKeyEnv: { get: () => "OPENCODE_API_KEY" }, name: "mekki" },
							{ apiKeyEnv: "OTHER_KEY", name: { get: () => "other" } }
						]
					}
				}
			}]
		}
	};
	const info = probe.opencodeGoEntryInfo(ctx);
	assert.equal(info.found, true);
	assert.equal(info.account.ref, "OPENCODE_API_KEY");
	assert.equal(info.account.name, "mekki");
	assert.deepEqual(info.accounts, [
		{ ref: "OPENCODE_API_KEY", name: "mekki" },
		{ ref: "OTHER_KEY", name: "other" }
	]);
});

test("provider error text is bounded before it reaches the widget", () => {
	const result = usage.errorResult("glm", new Error("x".repeat(1000)));
	assert.equal(result.error.length, USAGE_ERROR_TEXT_MAX + 1);
	assert.ok(result.error.endsWith("…"));
});

test("the session header uses a live-ref route baseURL", async () => {
	const entries = [{
		options: { id: "llm-pi-ai" },
		fiber: {
			uid: 9,
			config: { providers: { "opencode-go": { baseURL: { get: () => "https://custom.gateway.example" } } } }
		}
	}];
	const { listeners } = boot({ entries });
	const listener = listeners.find((entry) => entry.name === "llm/stream");
	assert.ok(listener, "the session-header listener is registered");
	const next = () => (async function* () {})();
	await listener.callback({ provider: "opencode-go", sessionId: "session-live" }, next);
	const last = session.sessionDiag().lastStream;
	assert.equal(last.base, "https://custom.gateway.example");
	assert.equal(last.baseFrom, "settings");
});
