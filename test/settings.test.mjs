// GET/POST /provider-usage/settings: descriptor passthrough, detection,
// revision conflicts, write whitelist and cross-origin refusal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	callRoute,
	installWire,
	loadHost,
	makeCtx,
	makeSettings
} from "./support/harness.mjs";

const host = await loadHost();

const CREDS = {
	OPENCODE_GO_API_KEY: "sk-go",
	COMMANDCODE_API_KEY: "sk-cc",
	ZAI_API_KEY: "sk-glm"
};

/** Boot one plugin instance with a fake settings service. */
function boot({ config = {}, entries = [], credentialMap = CREDS, settings, services, port = 1234, entryConfig } = {}) {
	const wire = installWire({});
	const merged = { ...(services ?? {}), ...(settings === undefined ? {} : { settings }) };
	const { ctx, routes, commands } = makeCtx({ entries, services: merged, credentialMap, port, entryConfig });
	const resolved = config;
	if (resolved.cacheMs === undefined) resolved.cacheMs = 0;
	if (resolved.commandCodeAuthFile === undefined) resolved.commandCodeAuthFile = "/nonexistent/commandcode-auth.json";
	if (resolved.opencodeConsoleEnabled === undefined) resolved.opencodeConsoleEnabled = false;
	host.apply(ctx, resolved);
	return { ctx, routes, commands, config: resolved, wire };
}

const DEFAULTS = {
	failoverEnabled: true,
	opencodeGoEnabled: true,
	commandCodeEnabled: true,
	glmEnabled: true,
	providerOrder: ["glm", "opencode-go", "command-code"]
};

test("GET settings returns the descriptor value, revision and detection", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 7 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings");

	assert.equal(res.status, 200);
	assert.equal(res.body.ok, true);
	assert.equal(res.body.namespace, "dsh-multi-provider-usage");
	assert.equal(res.body.revision, 7);
	assert.equal(res.body.value.opencodeGoEnabled, true);
	assert.deepEqual(res.body.detection.providerOrder, ["opencode-go", "command-code", "glm"]);
	assert.deepEqual(res.body.detection.enabled, ["opencode-go", "command-code", "glm"]);

	const detection = res.body.detection.providers;
	assert.equal(detection["opencode-go"].configured, true);
	assert.equal(detection["opencode-go"].credentialRef, "OPENCODE_GO_API_KEY");
	assert.equal(detection["opencode-go"].entryFound, false);
	assert.equal(detection["opencode-go"].fallback.reason, "not-installed");
	assert.equal(detection["command-code"].configured, true);
	assert.equal(detection["command-code"].credentialRef, "COMMANDCODE_API_KEY");
	assert.equal(detection.glm.configured, true);
	assert.equal(detection.glm.credentialRef, "ZAI_API_KEY");
	assert.equal(detection.glm.region, "auto", "the GLM version mode is reported");
});

test("GET settings reports the GLM version implied by the model route", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	// The China plan key is the only GLM credential, and the llm-pi-ai entry
	// routes it through the China model route (open.bigmodel.cn).
	const entry = {
		id: "llm-pi-ai",
		options: { id: "llm-pi-ai", name: "@deepseek-ai/dsh-llm-pi-ai" },
		disabled: false,
		fiber: { uid: 7, config: { providers: { "zai-coding-cn": { apiKeyEnv: "ZAI_CODING_CN_API_KEY" } } } }
	};
	const { routes } = boot({
		settings,
		entries: [entry],
		// Both keys are present on the machine: the China key must still be the
		// one reported, because the GLM model route is the China route.
		credentialMap: {
			OPENCODE_GO_API_KEY: "sk-go",
			COMMANDCODE_API_KEY: "sk-cc",
			ZAI_API_KEY: "sk-intl",
			ZAI_CODING_CN_API_KEY: "sk-cn"
		}
	});
	const res = await callRoute(routes, "/provider-usage/settings");
	const glm = res.body.detection.providers.glm;

	assert.equal(glm.credentialRef, "ZAI_CODING_CN_API_KEY");
	assert.equal(glm.credentialSource, "route", "the settings page names the model route as the key's origin");
	assert.equal(glm.region, "auto");
	assert.equal(glm.regionHint, "bigmodel", "the settings page can name the auto-detected version");
	assert.equal(glm.regionHintFrom, "route:zai-coding-cn");
});

test("GET settings reports a pinned GLM credential as the configured source", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const entry = {
		id: "llm-pi-ai",
		options: { id: "llm-pi-ai", name: "@deepseek-ai/dsh-llm-pi-ai" },
		disabled: false,
		fiber: { uid: 7, config: { providers: { "zai-coding-cn": { apiKeyEnv: "ZAI_CODING_CN_API_KEY" } } } }
	};
	const { routes } = boot({
		settings,
		entries: [entry],
		entryConfig: { glmApiKeyEnv: "ZAI_API_KEY" },
		credentialMap: {
			OPENCODE_GO_API_KEY: "sk-go",
			COMMANDCODE_API_KEY: "sk-cc",
			ZAI_API_KEY: "sk-intl",
			ZAI_CODING_CN_API_KEY: "sk-cn"
		}
	});
	const res = await callRoute(routes, "/provider-usage/settings");
	const glm = res.body.detection.providers.glm;

	assert.equal(glm.credentialRef, "ZAI_API_KEY", "a ref saved in settings wins over the route");
	assert.equal(glm.credentialSource, "configured");
});

test("GET settings reports the OpenCode console balance source", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({
		settings,
		credentialMap: { ...CREDS, OPENCODE_CONSOLE_TOKEN: "sk-console" },
		config: { opencodeConsoleEnabled: true }
	});
	const res = await callRoute(routes, "/provider-usage/settings");
	assert.equal(res.status, 200);
	const consoleInfo = res.body.detection.providers["opencode-go"].console;
	assert.equal(consoleInfo.enabled, true);
	assert.equal(consoleInfo.configured, true);
	assert.equal(consoleInfo.source, "credential:OPENCODE_CONSOLE_TOKEN");
});

test("GET settings explains an API-key-only or expired OpenCode console login", async () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-provider-usage-"));
	try {
		const authFile = join(dir, "auth.json");
		const dbFile = join(dir, "missing.db");
		const readConsole = async () => {
			const settings = makeSettings({ value: DEFAULTS, revision: 1 });
			const { routes } = boot({
				settings,
				config: { opencodeConsoleEnabled: true, opencodeConsoleAuthFile: authFile, opencodeConsoleDbFile: dbFile }
			});
			const res = await callRoute(routes, "/provider-usage/settings");
			return res.body.detection.providers["opencode-go"].console;
		};

		writeFileSync(authFile, JSON.stringify({ opencode: { type: "key", key: "oc_sk_service_account" } }));
		const apiKey = await readConsole();
		assert.equal(apiKey.configured, false);
		assert.equal(apiKey.reason, "api-key", "the settings page can explain the API-key login");

		writeFileSync(authFile, JSON.stringify({
			opencode: { type: "oauth", access: "st-expired", expires: Date.now() - 60_000 }
		}));
		const expired = await readConsole();
		assert.equal(expired.configured, true);
		assert.equal(expired.expired, true);
		assert.equal(expired.reason, "expired");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("GET settings marks a provider unconfigured when its credential is missing", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings, credentialMap: {} });
	const res = await callRoute(routes, "/provider-usage/settings");
	assert.equal(res.status, 200);
	assert.equal(res.body.detection.providers["command-code"].configured, false);
	assert.equal(res.body.detection.providers.glm.configured, false);
});

test("GET settings returns 503 when the settings service or namespace is absent", async () => {
	const absent = boot({});
	const noService = await callRoute(absent.routes, "/provider-usage/settings");
	assert.equal(noService.status, 503);
	assert.equal(noService.body.ok, false);

	const emptySettings = { describe: () => [], update: async () => {} };
	const noNamespace = boot({ settings: emptySettings });
	const noDescriptor = await callRoute(noNamespace.routes, "/provider-usage/settings");
	assert.equal(noDescriptor.status, 503);
	assert.match(String(noDescriptor.body.hint), /Config/);
});

test("POST settings writes only whitelisted fields and answers with the new revision", async () => {
	const config = { ...DEFAULTS, cacheMs: 0, updateCheck: false, commandCodeAuthFile: "/nonexistent/commandcode-auth.json" };
	const settings = makeSettings({
		value: DEFAULTS,
		revision: 7,
		onUpdate: (patch, next) => {
			Object.assign(config, next);
		}
	});
	const { routes } = boot({ settings, config });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: {
				commandCodeEnabled: false,
				providerOrder: ["glm", "bogus", "opencode-go", "glm"],
				apiKeyEnv: "HACKED",
				baseUrl: "https://evil.example",
				notAField: true
			},
			expectedRevision: 7
		})
	});

	assert.equal(res.status, 200);
	assert.equal(res.body.ok, true);
	assert.equal(res.body.revision, 8);
	assert.equal(settings.updates.length, 1);
	assert.deepEqual(settings.updates[0].patch, {
		commandCodeEnabled: false,
		providerOrder: ["glm", "opencode-go", "command-code"]
	});
	assert.deepEqual(res.body.detection.enabled, ["opencode-go", "glm"]);
	assert.deepEqual(res.body.detection.providerOrder, ["glm", "opencode-go", "command-code"]);
});

test("POST settings accepts the console balance fields", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 4 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: {
				opencodeConsoleEnabled: false,
				opencodeConsoleApiKeyEnv: "MY_OPENCODE_CONSOLE_TOKEN",
				opencodeConsoleOrgId: "org_123",
				opencodeConsoleAuthFile: "/tmp/auth.json",
				opencodeConsoleDbFile: "/tmp/opencode.db",
				opencodeConsoleBaseUrl: "https://console.example"
			},
			expectedRevision: 4
		})
	});
	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, {
		opencodeConsoleEnabled: false,
		opencodeConsoleApiKeyEnv: "MY_OPENCODE_CONSOLE_TOKEN",
		opencodeConsoleOrgId: "org_123",
		opencodeConsoleAuthFile: "/tmp/auth.json",
		opencodeConsoleDbFile: "/tmp/opencode.db",
		opencodeConsoleBaseUrl: "https://console.example"
	});
});

test("POST settings persists only the failover master switch", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 5 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: { failoverEnabled: false, failoverMaxAttempts: 9 },
			expectedRevision: 5
		})
	});

	assert.equal(res.status, 200);
	assert.equal(settings.updates.length, 1);
	assert.deepEqual(settings.updates[0].patch, { failoverEnabled: false }, "tuning fields stay internal");
	assert.equal(settings.describe()[0].value.failoverEnabled, false);
	assert.equal(res.body.revision, 6);
});

test("POST settings accepts the reset-card switch and its lead, and nothing else about it", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 5 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: {
				glmResetAutoUse: false,
				glmResetAutoUseBefore: "24h",
				glmResetAutoUseBeforeMs: 999999999,
				glmResetCardRecordId: 16
			},
			expectedRevision: 5
		})
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, { glmResetAutoUse: false, glmResetAutoUseBefore: "24h" });
	assert.equal(settings.describe()[0].value.glmResetAutoUse, false);

	// An unknown lead is dropped rather than guessed at, and so is a switch
	// that is not a boolean: the patch then has nothing valid left.
	const refused = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmResetAutoUseBefore: "0s", glmResetAutoUse: "false" }, expectedRevision: 6 })
	});
	assert.equal(refused.status, 400);
	assert.equal(settings.updates.length, 1);
});

test("POST settings ignores legacy failover keys mixed into a valid patch", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 5 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: {
				glmRegion: "zai",
				failoverEnabled: false,
				failoverChain: [{ provider: "p2", model: "m2" }]
			},
			expectedRevision: 5
		})
	});

	assert.equal(res.status, 200);
	assert.equal(settings.updates.length, 1);
	assert.deepEqual(settings.updates[0].patch, { glmRegion: "zai", failoverEnabled: false });
	assert.equal(res.body.revision, 6);
});

test("POST settings drops base URLs and env names that would redirect credentials", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 5 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: {
				// plain http to a non-loopback host, embedded credentials, a query string, a fragment
				glmBaseUrl: "https://api.z.ai",
				opencodeGoBaseUrl: "http://evil.example/v1",
				opencodeConsoleBaseUrl: "https://user:pw@evil.example/v1",
				commandCodeBaseUrl: "https://ok.example/v1?token=abc#frag",
				// env names that are not identifiers
				commandCodeApiKeyEnv: "MY_KEY",
				glmApiKeyEnv: "TO\tKEN",
				opencodeGoApiKeyEnv: "https://evil.example",
				opencodeConsoleApiKeyEnv: "$(curl evil.example)",
				opencodeConsoleOrgId: "org-1"
				},
			expectedRevision: 5
			})
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, {
		glmBaseUrl: "https://api.z.ai",
		commandCodeApiKeyEnv: "MY_KEY",
		opencodeConsoleOrgId: "org-1"
	});
});

test("POST settings accepts a loopback http base URL and an empty GLM override", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			patch: { opencodeGoBaseUrl: "http://127.0.0.1:8080/", glmBaseUrl: "" },
			expectedRevision: 1
			})
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, { opencodeGoBaseUrl: "http://127.0.0.1:8080/", glmBaseUrl: "" });
});

test("POST settings accepts an emptied credential field as 'back to auto'", async () => {
	const settings = makeSettings({ value: { ...DEFAULTS, glmApiKeyEnv: "MY_GLM_KEY" }, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmApiKeyEnv: "" }, expectedRevision: 1 })
	});

	// Clearing the field is how the settings page asks for the model-route-aware
	// auto credential again, so it must be a real, savable value — not an
	// "invalid patch" (400) and not silently dropped from a larger patch.
	assert.equal(res.status, 200);
	assert.equal(res.body.ok, true);
	assert.equal(settings.updates.length, 1);
	assert.deepEqual(settings.updates[0].patch, { glmApiKeyEnv: "" });
	assert.equal(settings.describe()[0].value.glmApiKeyEnv, "");
	assert.equal(res.body.detection.providers.glm.credentialRef, "ZAI_API_KEY", "the schema default answers again in auto mode");
	assert.notEqual(res.body.detection.providers.glm.credentialSource, "configured", "auto mode no longer reports a pinned key");
});

test("POST settings accepts an emptied credential field mixed with another change", async () => {
	const settings = makeSettings({ value: { ...DEFAULTS, glmApiKeyEnv: "MY_GLM_KEY" }, revision: 3 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmApiKeyEnv: "", glmEnabled: false }, expectedRevision: 3 })
	});

	assert.equal(res.status, 200);
	// The credential key must not be dropped just because it sits next to a
	// valid boolean: a silent drop would leave the old pinned key in place.
	assert.deepEqual(settings.updates[0].patch, { glmApiKeyEnv: "", glmEnabled: false });
});

test("POST settings accepts every emptied credential ref and base URL override", async () => {
	const patch = {
		opencodeGoApiKeyEnv: "",
		opencodeConsoleApiKeyEnv: "",
		commandCodeApiKeyEnv: "",
		glmApiKeyEnv: "",
		opencodeGoBaseUrl: "",
		opencodeConsoleBaseUrl: "",
		commandCodeBaseUrl: "",
		glmBaseUrl: ""
	};
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch, expectedRevision: 1 })
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, patch, "an empty string unsets the override instead of failing validation");
});

test("POST settings trims a whitespace-only credential to the empty 'auto' value", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmApiKeyEnv: "   " }, expectedRevision: 1 })
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, { glmApiKeyEnv: "" });
});

test("POST settings still drops a non-empty credential base URL that is not safe", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			// A non-empty value stays subject to the full validation: user info,
			// a query string and a fragment are still refused, never normalized.
			patch: { commandCodeBaseUrl: "https://user:pw@evil.example/v1?token=abc#frag", commandCodeApiKeyEnv: "MY_KEY" },
			expectedRevision: 1
		})
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, { commandCodeApiKeyEnv: "MY_KEY" }, "the unsafe URL is dropped, the identifier is kept");
});

test("POST settings rejects a patch whose only URL/env entries are unsafe", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { commandCodeBaseUrl: "http://evil.example" }, expectedRevision: 1 })
	});
	assert.equal(res.status, 400);
	assert.equal(settings.updates.length, 0);
});

test("the usage route only answers GET and HEAD", async () => {
	const { routes } = boot({ settings: makeSettings({ value: DEFAULTS, revision: 1 }) });
	for (const method of ["POST", "PUT", "DELETE"]) {
		const res = await callRoute(routes, "/provider-usage/usage", { method, body: "{}" });
		assert.equal(res.status, 405, method);
		assert.equal(res.body.error, "method not allowed");
	}
	const head = await callRoute(routes, "/provider-usage/usage", { method: "HEAD" });
	assert.equal(head.status, 200);
});

test("POST settings accepts the GLM Code Plan version", async () => {
	const config = { ...DEFAULTS, cacheMs: 0, updateCheck: false, commandCodeAuthFile: "/nonexistent/commandcode-auth.json" };
	const settings = makeSettings({
		value: DEFAULTS,
		revision: 2,
		onUpdate: (patch, next) => {
			Object.assign(config, next);
		}
	});
	const { routes } = boot({ settings, config });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmRegion: "zai" }, expectedRevision: 2 })
	});

	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, { glmRegion: "zai" });
	assert.equal(res.body.detection.providers.glm.region, "zai");
	assert.equal(res.body.detection.providers.glm.baseUrl, "https://api.z.ai");
});

test("POST settings rejects an empty or invalid patch", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 2 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { nonsense: 1 }, expectedRevision: 2 })
	});
	assert.equal(res.status, 400);
	assert.match(res.body.error, /missing or invalid/);
});

test("a stale expectedRevision yields 409 with the current revision", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 9 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmEnabled: false }, expectedRevision: 3 })
	});
	assert.equal(res.status, 409);
	assert.equal(res.body.conflict, true);
	assert.equal(res.body.currentRevision, 9);
});

test("a cross-origin settings write is refused", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	const res = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { origin: "https://evil.example", "content-type": "application/json" },
		body: JSON.stringify({ patch: { glmEnabled: false }, expectedRevision: 1 })
	});
	assert.equal(res.status, 403);
	assert.equal(settings.updates.length, 0);
});

test("both routes run the Host/Origin fence, reads included", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });

	const cases = [
		{ label: "no Host header", request: { host: "" }, status: 403 },
		{ label: "sec-fetch-site: cross-site", request: { secFetchSite: "cross-site" }, status: 403 },
		{ label: "Origin disagrees with Host", request: { origin: "http://evil.example:1234" }, status: 403 },
		{ label: "same loopback Origin", request: { origin: "http://127.0.0.1:1234" }, status: 200 },
		{ label: "localhost Origin", request: { host: "localhost:1234", origin: "http://localhost:1234" }, status: 200 }
	];
	for (const item of cases) {
		for (const routePath of ["/provider-usage/settings", "/provider-usage/usage", "/provider-usage/failover"]) {
			const res = await callRoute(routes, routePath, item.request);
			assert.equal(res.status, item.status, `${routePath}: ${item.label}`);
			if (item.status === 403) {
				assert.equal(res.body.ok, false, `${routePath}: ${item.label} answers JSON`);
				assert.match(res.body.error, /cross-origin/);
			}
		}
	}
});

test("the fence mirrors DSH: trusted hosts from the connection service, no rebinding", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const lan = "192.168.1.20:1234";

	// Without a connection service the authority allow-list is skipped, so a
	// headless composition keeps working from its own loopback origin.
	const headless = boot({ settings });
	assert.equal((await callRoute(headless.routes, "/provider-usage/settings")).status, 200);

	// A declared LAN authority (what the Web composition puts in trustedHosts)
	// is same-origin for this deployment.
	const web = boot({ settings, services: { connection: { trustedHosts: [lan] } } });
	assert.equal((await callRoute(web.routes, "/provider-usage/settings", {
		host: lan,
		origin: `http://${lan}`
	})).status, 200);

	// A rebound page forges Host and Origin together; with the connection
	// service present and the authority not trusted, the read is refused.
	const rebound = await callRoute(web.routes, "/provider-usage/settings", {
		host: "rebound.evil.test:1234",
		origin: "http://rebound.evil.test:1234"
	});
	assert.equal(rebound.status, 403);
	assert.equal(rebound.body.namespace, undefined, "no settings document leaks on a refused read");

	// Loopback stays admitted even when the allow-list is present and empty.
	const desktop = boot({ settings, services: { connection: { trustedHosts: [] } } });
	assert.equal((await callRoute(desktop.routes, "/provider-usage/settings")).status, 200);
});

test("the command is registered and renders all providers", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { commands } = boot({ settings });
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	assert.ok(command !== undefined);
	const result = await command.handler();
	assert.equal(result.kind, "success");
	assert.match(result.text, /OpenCode GO/);
	assert.match(result.text, /Command Code/);
	assert.match(result.text, /GLM Code Plan/);
	assert.match(result.text, /充值余额/);
});

test("saving settings clears the usage cache so a changed apikey is served fresh", async () => {
	const config = { ...DEFAULTS, cacheMs: 60_000, updateCheck: false, commandCodeAuthFile: "/nonexistent/commandcode-auth.json" };
	const settings = makeSettings({
		value: DEFAULTS,
		revision: 3,
		onUpdate: (patch, next) => {
			Object.assign(config, next);
		}
	});
	const { routes, wire } = boot({ settings, config });
	const upstreamReads = () => wire.requests.filter((request) =>
		request.url.includes("/v1/usage")
		|| request.url.includes("api.commandcode.ai")
		|| request.url.includes("api.z.ai")
		|| request.url.includes("open.bigmodel.cn")).length;

	await callRoute(routes, "/provider-usage/usage");
	const first = upstreamReads();
	assert.ok(first >= 3, "the first read reaches every enabled provider");

	await callRoute(routes, "/provider-usage/usage");
	assert.equal(upstreamReads(), first, "the TTL serves the immediate follow-up read from cache");

	const saved = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "http://127.0.0.1:1234" },
		body: JSON.stringify({ patch: { glmEnabled: true }, expectedRevision: 3 })
	});
	assert.equal(saved.status, 200);

	await callRoute(routes, "/provider-usage/usage");
	assert.ok(upstreamReads() > first, "a save must drop the cache so the next read hits upstream with the saved credentials");
});

test("a save during an upstream blip keeps the last good read", async () => {
	const config = { ...DEFAULTS, cacheMs: 60_000, updateCheck: false, commandCodeAuthFile: "/nonexistent/commandcode-auth.json" };
	const settings = makeSettings({
		value: DEFAULTS,
		revision: 5,
		onUpdate: (patch, next) => {
			Object.assign(config, next);
		}
	});
	const { routes, wire } = boot({ settings, config });

	const first = await callRoute(routes, "/provider-usage/usage");
	const before = first.body.providers.find((provider) => provider.id === "command-code");
	const monthly = before.windows.find((window) => window.key === "monthly").percent;

	// A reorder-only save drops the cached reads (the next poll re-reads
	// upstream), but the last good numbers stay as the fallback.
	wire.state.commandCodeFail = "/alpha/";
	wire.state.commandCodeFailError = new Error("fetch failed");
	const saved = await callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json", origin: "http://127.0.0.1:1234" },
		body: JSON.stringify({ patch: { providerOrder: ["command-code", "opencode-go", "glm"] }, expectedRevision: 5 })
	});
	assert.equal(saved.status, 200);

	const after = await callRoute(routes, "/provider-usage/usage");
	const cc = after.body.providers.find((provider) => provider.id === "command-code");
	assert.equal(cc.status, "ok");
	assert.equal(cc.servedStale, true);
	assert.equal(cc.windows.find((window) => window.key === "monthly").percent, monthly);
	assert.equal(JSON.stringify(after.body).includes("fetch failed"), false);
});
