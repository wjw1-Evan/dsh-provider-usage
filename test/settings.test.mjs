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
	assert.deepEqual(res.body.detection.providerOrder, ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"]);
	assert.deepEqual(res.body.detection.enabled, ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"]);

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
	// The two new providers are on by default and report their own state: no
	// key on this machine, so the settings page can say exactly that.
	assert.deepEqual(detection.kimi, {
		id: "kimi",
		name: "Kimi Code",
		enabled: true,
		configured: false,
		credentialRef: "KIMI_API_KEY",
		source: null,
		region: "auto",
		baseUrl: null
	});
	assert.deepEqual(detection.minimax, {
		id: "minimax",
		name: "MiniMax Coding Plan",
		enabled: true,
		configured: false,
		credentialRef: "MINIMAX_API_KEY",
		source: null,
		region: "auto",
		baseUrl: null
	});
	// DeepSeek has no region: detection reports the ref and the host only.
	assert.deepEqual(detection.deepseek, {
		id: "deepseek",
		name: "DeepSeek",
		enabled: true,
		configured: false,
		credentialRef: "DEEPSEEK_API_KEY",
		source: null,
		baseUrl: "https://api.deepseek.com"
	});
});

test("GET settings marks DeepSeek configured when its key resolves", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings, credentialMap: { ...CREDS, DEEPSEEK_API_KEY: "sk-deepseek" } });
	const res = await callRoute(routes, "/provider-usage/settings");
	const detection = res.body.detection.providers.deepseek;
	assert.equal(detection.configured, true);
	assert.equal(detection.source, "credential");
	assert.equal(detection.credentialRef, "DEEPSEEK_API_KEY");
});

test("GET settings reports the Kimi Code and MiniMax plan their model routes name", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	// Both MiniMax keys are on the machine and the llm-pi-ai entry routes chat
	// traffic through the China route; the Kimi route is the catalog's own.
	const entry = {
		id: "llm-pi-ai",
		options: { id: "llm-pi-ai", name: "@deepseek-ai/dsh-llm-pi-ai" },
		disabled: false,
		fiber: {
			uid: 7,
			config: {
				providers: {
					"kimi-coding": { apiKeyEnv: "KIMI_API_KEY" },
					"minimax-cn": { apiKeyEnv: "MINIMAX_CN_API_KEY" }
				}
			}
		}
	};
	const { routes } = boot({
		settings,
		entries: [entry],
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-kimi", MINIMAX_API_KEY: "sk-intl", MINIMAX_CN_API_KEY: "sk-cn" }
	});
	const res = await callRoute(routes, "/provider-usage/settings");
	const kimi = res.body.detection.providers.kimi;
	const minimax = res.body.detection.providers.minimax;

	assert.equal(kimi.configured, true);
	assert.equal(kimi.credentialRef, "KIMI_API_KEY");
	assert.equal(kimi.credentialSource, "route");
	assert.equal(kimi.regionHint, "cn", "DSH's kimi-coding route defaults to the China host");
	assert.equal(kimi.regionHintFrom, "route:kimi-coding");
	assert.equal(kimi.region, "auto");
	assert.equal(kimi.baseUrl, null, "auto mode names no host before the first read");

	assert.equal(minimax.configured, true);
	assert.equal(minimax.credentialRef, "MINIMAX_CN_API_KEY", "the route's China key wins over the schema default MINIMAX_API_KEY");
	assert.equal(minimax.credentialSource, "route");
	assert.equal(minimax.regionHint, "cn");
	assert.equal(minimax.regionHintFrom, "route:minimax-cn");
});

test("GET settings reports a pinned region and base URL for the two new providers", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({
		settings,
		config: { kimiRegion: "intl", minimaxRegion: "cn", minimaxBaseUrl: "https://proxy.example/minimax" }
	});
	const res = await callRoute(routes, "/provider-usage/settings");
	const providers = res.body.detection.providers;

	assert.equal(providers.kimi.region, "intl");
	assert.equal(providers.kimi.baseUrl, "https://api.kimi.ai", "a pinned region reports the host it asks");
	assert.equal(providers.kimi.regionHint, undefined, "a pinned region needs no hint");
	assert.equal(providers.minimax.region, "cn");
	assert.equal(providers.minimax.baseUrl, "https://proxy.example/minimax", "an explicit base URL outranks the region's host");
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
		// An order that names three providers still lists the others at the end.
		providerOrder: ["glm", "opencode-go", "deepseek", "command-code", "kimi", "minimax"]
	});
	assert.deepEqual(res.body.detection.enabled, ["deepseek", "opencode-go", "glm", "kimi", "minimax"]);
	assert.deepEqual(res.body.detection.providerOrder, ["glm", "opencode-go", "deepseek", "command-code", "kimi", "minimax"]);
});

test("POST settings accepts the Kimi Code and MiniMax fields and drops what is not theirs", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 3 });
	const { routes } = boot({ settings });
	const post = (patch) => callRoute(routes, "/provider-usage/settings", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch, expectedRevision: 3 })
	});

	const res = await post({
		kimiEnabled: false,
		kimiApiKeyEnv: "MY_KIMI_KEY",
		kimiBaseUrl: "https://proxy.example/kimi",
		kimiRegion: "intl",
		minimaxEnabled: true,
		minimaxApiKeyEnv: "MINIMAX_CN_API_KEY",
		// The empty string is a real value: it unsets the override.
		minimaxBaseUrl: "",
		minimaxRegion: "cn"
	});
	assert.equal(res.status, 200);
	assert.deepEqual(settings.updates[0].patch, {
		kimiEnabled: false,
		kimiApiKeyEnv: "MY_KIMI_KEY",
		kimiBaseUrl: "https://proxy.example/kimi",
		kimiRegion: "intl",
		minimaxEnabled: true,
		minimaxApiKeyEnv: "MINIMAX_CN_API_KEY",
		minimaxBaseUrl: "",
		minimaxRegion: "cn"
	});

	// Another vendor's version, a wrong-typed switch and a pasted secret used as
	// a ref are not values these fields can hold; none of them is written.
	const dropped = await post({ kimiRegion: "bigmodel", minimaxRegion: "zai", kimiEnabled: "false", minimaxApiKeyEnv: "sk-not-a-ref", notAField: true });
	assert.equal(dropped.status, 400, "a patch without one valid field writes nothing");
	assert.equal(settings.updates.length, 1);
});

test("POST settings refuses a Kimi Code or MiniMax base URL that would leak the key", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({ settings });
	for (const key of ["kimiBaseUrl", "minimaxBaseUrl"]) {
		for (const value of ["http://api.evil.example", "https://user:pass@api.evil.example", "https://api.evil.example?key=x"]) {
			const res = await callRoute(routes, "/provider-usage/settings", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({ patch: { [key]: value }, expectedRevision: 1 })
			});
			assert.equal(res.status, 400, `${key}=${value} must be refused`);
			assert.equal(settings.updates.length, 0, "nothing was written");
		}
	}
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

test("POST settings drops unknown legacy keys mixed into a valid patch", async () => {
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
	assert.deepEqual(settings.updates[0].patch, { glmRegion: "zai" }, "unknown legacy keys are dropped");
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
		for (const routePath of ["/provider-usage/settings", "/provider-usage/usage"]) {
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
		new URL(request.url).pathname.endsWith("/v1/usage")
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

	const after = await callRoute(routes, "/provider-usage/usage");
	// The save expires the cache: the poll answers at once with the previous
	// values, marked stale like any expired entry, while every provider is
	// re-read in the background.
	assert.equal(after.body.servedStale, true);
	await new Promise((resolve) => setImmediate(resolve));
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
	wire.state.commandCodeFail = "/v1/";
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

test("GET settings reports the signed-in DSH DeepSeek account", async () => {
	const settings = makeSettings({ value: DEFAULTS, revision: 1 });
	const { routes } = boot({
		settings,
		services: { deepseekAccount: { getBalance: async () => null, getState: async () => ({ status: "credential-stored" }) } }
	});
	const detection = (await callRoute(routes, "/provider-usage/settings")).body.detection.providers.deepseek;
	assert.equal(detection.configured, true);
	assert.equal(detection.source, "account");
	assert.equal(detection.credentialRef, "deepseek-account");
});

test("extra account settings save, reload, query, disable and remove without exposing keys", async t => {
	const config = {
		deepseekEnabled: false, opencodeGoEnabled: false, commandCodeEnabled: false,
		glmEnabled: false, kimiEnabled: false, minimaxEnabled: false, updateCheck: false
	};
	const old = globalThis.fetch;
	const settings = makeSettings({ value: config, onUpdate: patch => Object.assign(config, patch) });
	const { routes } = boot({ settings, config, credentialMap: { OPENROUTER_WORK: "key-synthetic", VERCEL_TEAM: "key-test" } });
	const path = "/provider-usage/settings";
	const post = (extraAccounts, revision) => callRoute(routes, path, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { extraAccounts }, expectedRevision: revision })
	});
	t.after(() => { globalThis.fetch = old; delete process.env.DSH_QUOTA_OPENROUTER_KEY_WORK; });
	process.env.DSH_QUOTA_OPENROUTER_KEY_WORK = "key-env";
	const discovered = (await callRoute(routes, path)).body.extraAccounts;
	assert.deepEqual(discovered.accounts, [{ vendor: "OPENROUTER", alias: "WORK", enabled: true, ref: "DSH_QUOTA_OPENROUTER_KEY_WORK" }]);
	const extra = { codex: false, claude: false, accounts: [
		{ vendor: "OPENROUTER", alias: "WORK", ref: "OPENROUTER_WORK", enabled: true },
		{ vendor: "VERCEL", alias: "TEAM", ref: "VERCEL_TEAM", enabled: true }
	] };
	const requested = [];
	globalThis.fetch = async (url, init) => {
		requested.push([url, init.headers.Authorization]);
		return Response.json(url.includes("openrouter") ? { data: { total_credits: 25, total_usage: 5 } } : { balance: 12 });
	};
	assert.equal((await post(extra, 1)).status, 200);
	const saved = await callRoute(routes, path);
	assert.deepEqual(saved.body.extraAccounts, extra);
	const first = await callRoute(routes, "/provider-usage/usage");
	assert.deepEqual(first.body.providers.map(p => [p.id, p.balance.amount]), [["openrouter:WORK", 20], ["vercel:TEAM", 12]]);
	assert.deepEqual(requested, [
		["https://openrouter.ai/api/v1/credits", "Bearer key-synthetic"],
		["https://ai-gateway.vercel.sh/v1/credits", "Bearer key-test"]
	]);
	assert.doesNotMatch(JSON.stringify([saved.body, first.body, settings.updates]), /key-(env|synthetic|test)/);
	const disabled = { ...extra, accounts: [{ ...extra.accounts[0], enabled: false }] };
	assert.equal((await post(disabled, 1)).status, 409);
	assert.equal((await post(disabled, 2)).status, 200);
	assert.deepEqual((await callRoute(routes, "/provider-usage/usage")).body.providers, []);
	assert.equal((await post({ ...extra, accounts: [] }, 3)).status, 200);
	assert.deepEqual((await callRoute(routes, path)).body.extraAccounts.accounts, []);
	assert.deepEqual((await callRoute(routes, "/provider-usage/usage")).body.providers, []);
	assert.equal(requested.length, 2);
});

test("reject the whole settings write for duplicate accounts, mismatched refs, secrets and invalid switches", async () => {
	const settings = makeSettings();
	const { routes } = boot({ settings });
	const row = { vendor: "OPENROUTER", alias: "HOME", enabled: true, ref: "OPENROUTER_API_KEY" };
	for (const accounts of [[row, row], [{ ...row, value: "private" }], [{ ...row, ref: "VERCEL_TEAM" }],
		[{ ...row, vendor: "XIAOMI", ref: "XIAOMI_TOKEN_PLAN_AMS_API_KEY" }],
		[{ ...row, vendor: "XIAOMI_TOKEN_PLAN_SGP", ref: "XIAOMI_API_KEY" }],
		[{ ...row, vendor: "MOONSHOT_INTL", ref: "KIMI_API_KEY" }],
		[{ ...row, alias: "x/y" }], [{ ...row, vendor: "CUSTOM" }], [{ ...row, enabled: "yes" }],
		Array.from({length: 17}, (_, i) => ({...row, alias: String(i)}))]) {
		const res = await callRoute(routes, "/provider-usage/settings", {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ patch: { glmEnabled: false, extraAccounts: { codex: false, claude: false, accounts } } })
		});
		assert.equal(res.status, 400);
		assert.doesNotMatch(JSON.stringify(res.body), /private/);
	}
	assert.equal(settings.updates.length, 0);
});

test("settings discovery suggests local credentials but leaves saved accounts and snapshot permissions intact", async () => {
	const { routes, wire } = boot({ config: { updateCheck: false }, settings: makeSettings({ value: DEFAULTS }), credentialMap: {
		OPENROUTER_API_KEY: "synthetic-private", AI_GATEWAY_API_KEY: "synthetic-gateway"
	} });
	const { body } = await callRoute(routes, "/provider-usage/settings");
	const refs = body.detection.extras.suggestions.map(item => item.ref);
	assert.ok(refs.includes("OPENROUTER_API_KEY"));
	assert.ok(refs.includes("AI_GATEWAY_API_KEY"));
	assert.doesNotMatch(JSON.stringify(body), /synthetic-private|synthetic-gateway/);
	assert.ok(!body.extraAccounts.accounts.some(row => refs.includes(row.ref)));
	assert.equal(wire.requests.length, 0);
});

test("Kimi primary and named accounts keep their labels, regions and enable flags independently", async t => {
	const config = {
		deepseekEnabled: false, opencodeGoEnabled: false, commandCodeEnabled: false,
		glmEnabled: false, kimiEnabled: true, minimaxEnabled: false, updateCheck: false
	};
	const settings = makeSettings({ value: config, onUpdate: patch => Object.assign(config, patch) });
	const before = globalThis.fetch;
	t.after(() => { globalThis.fetch = before; });
	const { routes, wire } = boot({ settings, config, credentialMap: { KIMI_WORK: "key-one", KIMI_HOME: "key-two" } });
	const path = "/provider-usage/settings";
	const post = patch => callRoute(routes, path, {
		method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ patch })
	});
	const primary = { id: "kimi", alias: "WORK", removed: false };
	const second = { vendor: "KIMI_INTL", alias: "HOME", ref: "KIMI_HOME", enabled: true };
	for (const bad of [[primary, primary], [{ ...primary, alias: "bad!" }], [{ ...primary, key: "secret" }], [{ ...primary, id: "unknown" }]]) {
		assert.equal((await post({ primaryAccounts: bad })).status, 400);
	}
	assert.equal((await post({
		primaryAccounts: [primary], kimiApiKeyEnv: "KIMI_WORK", kimiRegion: "cn",
		extraAccounts: { accounts: [second], codex: false, claude: false }
	})).status, 200);
	const usage = async () => (await callRoute(routes, "/provider-usage/usage")).body.providers;
	const both = await usage();
	assert.equal(both.length, 2);
	assert.match(both[0].name, /WORK$/);
	assert.match(both[1].name, /HOME$/);
	assert.ok(wire.requests.some(r => r.url.includes("api.kimi.com")));
	assert.ok(wire.requests.some(r => r.url.includes("api.kimi.ai")));
	assert.doesNotMatch(JSON.stringify(both), /key-one|key-two/);
	assert.equal((await post({ primaryAccounts: [{ ...primary, removed: true }], kimiEnabled: false, kimiApiKeyEnv: "" })).status, 200);
	assert.deepEqual((await usage()).map(row => row.id), ["kimi_intl:HOME"]);
});

test("regional edits route the same saved DSH key only to the selected host of that provider", async t => {
	const config = {
		deepseekEnabled: false, opencodeGoEnabled: false, commandCodeEnabled: false,
		glmEnabled: false, kimiEnabled: false, minimaxEnabled: false, updateCheck: false
	};
	const before = globalThis.fetch;
	t.after(() => { globalThis.fetch = before; });
	const settings = makeSettings({ value: config, onUpdate: patch => Object.assign(config, patch) });
	const ref = "DSH_QUOTA_KIMI_CN_KEY_FIRST";
	const { routes, wire } = boot({ settings, config, credentialMap: { [ref]: "synthetic-token" } });
	const path = "/provider-usage/settings";
	const write = (vendor, alias) => callRoute(routes, path, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { extraAccounts: {
			codex: false, claude: false, accounts: [{ vendor, alias, enabled: true, ref }]
		} } })
	});
	for (const [vendor, alias, host] of [["KIMI_CN", "FIRST", "api.kimi.com"], ["KIMI_INTL", "SECOND", "api.kimi.ai"]]) {
		assert.equal((await write(vendor, alias)).status, 200);
		const { body } = await callRoute(routes, "/provider-usage/usage");
		assert.deepEqual(body.providers.map(p => p.id), [vendor.toLowerCase() + ":" + alias]);
		assert.equal(new URL(wire.requests.at(-1).url).hostname, host);
		assert.equal(wire.requests.at(-1).headers.get("authorization"), "Bearer synthetic-token");
		assert.doesNotMatch(JSON.stringify(body), /synthetic-token/);
	}
	assert.equal((await write("MINIMAX_INTL", "THIRD")).status, 400);
	assert.equal((await callRoute(routes, path)).body.extraAccounts.accounts[0].alias, "SECOND");
	assert.equal(wire.requests.length, 2);
});
