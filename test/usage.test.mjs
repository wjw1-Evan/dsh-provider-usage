// GET /provider-usage/usage: multi-provider aggregation, isolation of failures,
// caching, forced refreshes and the optional dsh-opencode-go integration.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	callRoute,
	commandCodeFixture,
	glmFixture,
	goEntry,
	kimiFixture,
	loadHost,
	makeSettings,
	minimaxFixture,
	usagePayload,
	usageService
} from "./support/harness.mjs";

const host = await loadHost();

const CREDS = {
	OPENCODE_GO_API_KEY: "sk-go",
	COMMANDCODE_API_KEY: "sk-cc",
	ZAI_API_KEY: "sk-glm"
};

/** Boot with the defaults used by most tests. */
async function bootWith(overrides = {}) {
	const wire = (await import("./support/harness.mjs")).installWire(overrides.wire ?? {});
	const { makeCtx } = await import("./support/harness.mjs");
	const { ctx, routes, commands } = makeCtx({
		entries: overrides.entries ?? [],
		services: overrides.services ?? {},
		credentialMap: overrides.credentialMap ?? CREDS,
		entryConfig: overrides.entryConfig,
		port: 1234
	});
	const config = {
		cacheMs: 0,
		updateCheck: false,
		opencodeConsoleEnabled: false,
		commandCodeAuthFile: "/nonexistent/commandcode-auth.json",
		// Kimi Code and MiniMax stay off unless a test opts in (see the two-host
		// tests at the end of this file).
		// DeepSeek likewise stays off here: its own tests opt in (the balance
		// adapter has no plan windows to mix into the quota assertions).
		deepseekEnabled: false,
		kimiEnabled: false,
		minimaxEnabled: false,
		...overrides.config
	};
	host.apply(ctx, config);
	return { wire, ctx, routes, commands, config };
}

test("GET usage returns the enabled providers in display order", async () => {
	const { routes } = await bootWith();
	const res = await callRoute(routes, "/provider-usage/usage");

	assert.equal(res.status, 200);
	assert.equal(res.body.ok, true);
	assert.deepEqual(res.body.providers.map((provider) => provider.id), ["opencode-go", "command-code", "glm"]);
	assert.deepEqual(res.body.enabled, ["opencode-go", "command-code", "glm"]);
	// The saved display order lists every provider, including the ones this
	// suite's default boot keeps off: the widget sorts what it is given by it.
	assert.deepEqual(res.body.providerOrder, ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"]);

	const [go, cc, glm] = res.body.providers;
	assert.equal(go.status, "ok");
	assert.equal(go.windows.find((window) => window.key === "monthly").percent, 56);
	assert.equal(cc.status, "ok");
	assert.equal(Math.round(cc.windows.find((window) => window.key === "monthly").percent * 100) / 100, 50.09);
	assert.equal(glm.status, "ok");
	assert.deepEqual(glm.windows.map((window) => window.key), ["five-hour", "weekly", "mcp"]);
	// The 5-hour window uses the same label key for every provider, so the
	// widget and the turn-usage card cannot drift apart again.
	const fiveHourKeys = [
		go.windows.find((window) => window.key === "rolling").labelKey,
		cc.windows.find((window) => window.key === "five-hour").labelKey,
		glm.windows.find((window) => window.key === "five-hour").labelKey
	];
	assert.deepEqual(fiveHourKeys, ["window.five-hour", "window.five-hour", "window.five-hour"]);
	assert.equal(res.body.sessionHeader.active, true);
});

/** A live llm-pi-ai entry: the GLM model route names the Code Plan version. */
function piAiEntry(providers) {
	return {
		id: "llm-pi-ai",
		options: { id: "llm-pi-ai", name: "@deepseek-ai/dsh-llm-pi-ai" },
		disabled: false,
		fiber: { uid: 77, config: { providers } }
	};
}

test("auto GLM asks and badges the plan its model route names", async () => {
	const { routes, wire } = await bootWith({
		entries: [piAiEntry({ "zai-coding-cn": { apiKeyEnv: "ZAI_CODING_CN_API_KEY" } })],
		// The user's only GLM credential is the China plan key; both hosts answer
		// it with the same quota, so the probe order must follow the model route.
		credentialMap: { OPENCODE_GO_API_KEY: "sk-go", COMMANDCODE_API_KEY: "sk-cc", ZAI_CODING_CN_API_KEY: "sk-cn" },
		wire: { glm: { zai: glmFixture(), bigmodel: glmFixture() } }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const glm = res.body.providers.find((provider) => provider.id === "glm");

	assert.equal(glm.status, "ok");
	assert.equal(glm.account.ref, "ZAI_CODING_CN_API_KEY");
	assert.equal(glm.meta.regionKind, "bigmodel", "the China plan is badged as China even though api.z.ai answers too");
	assert.equal(glm.meta.regionHint, "bigmodel");
	const firstGlmCall = wire.requests.find((request) => request.url.includes("/monitor/usage/quota/limit"));
	assert.match(firstGlmCall.url, /open\.bigmodel\.cn/, "the plan's own host is asked first");
});

test("a changed GLM model route invalidates the cached region badge", async () => {
	const entry = piAiEntry({ zai: { apiKeyEnv: "ZAI_API_KEY" } });
	const { ctx, routes } = await bootWith({
		entries: [entry],
		config: { cacheMs: 60_000 },
		wire: { glm: { zai: glmFixture(), bigmodel: glmFixture() } }
	});

	const first = await callRoute(routes, "/provider-usage/usage");
	assert.equal(first.body.providers.find((provider) => provider.id === "glm").meta.regionKind, "zai");

	// Same credential, different route: the quota cache must not keep serving
	// the previous version's badge.
	entry.fiber.config.providers = { "zai-coding-cn": { apiKeyEnv: "ZAI_API_KEY" } };
	const second = await callRoute(routes, "/provider-usage/usage");
	assert.equal(second.body.providers.find((provider) => provider.id === "glm").meta.regionKind, "bigmodel");
	assert.ok(ctx);
});

test("both GLM keys present: the model route's key answers instead of the default ref", async () => {
	const { routes, wire } = await bootWith({
		entries: [piAiEntry({ "zai-coding-cn": { apiKeyEnv: "ZAI_CODING_CN_API_KEY" } })],
		credentialMap: {
			OPENCODE_GO_API_KEY: "sk-go",
			COMMANDCODE_API_KEY: "sk-cc",
			ZAI_API_KEY: "sk-intl",
			ZAI_CODING_CN_API_KEY: "sk-cn"
		},
		wire: { glm: { zai: glmFixture(), bigmodel: glmFixture() } }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const glm = res.body.providers.find((provider) => provider.id === "glm");

	assert.equal(glm.status, "ok");
	assert.equal(glm.account.ref, "ZAI_CODING_CN_API_KEY", "the route's China key wins over the schema-default ZAI_API_KEY");
	assert.equal(glm.meta.regionKind, "bigmodel");
	const firstGlmCall = wire.requests.find((request) => request.url.includes("/monitor/usage/quota/limit"));
	assert.match(firstGlmCall.url, /open\.bigmodel\.cn/);
});

test("both GLM keys present without a model route: the China-first order answers", async () => {
	const { routes } = await bootWith({
		entries: [],
		credentialMap: {
			OPENCODE_GO_API_KEY: "sk-go",
			COMMANDCODE_API_KEY: "sk-cc",
			ZAI_API_KEY: "sk-intl",
			ZAI_CODING_CN_API_KEY: "sk-cn"
		},
		wire: { glm: { zai: glmFixture(), bigmodel: glmFixture() } }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const glm = res.body.providers.find((provider) => provider.id === "glm");

	assert.equal(glm.account.ref, "ZAI_CODING_CN_API_KEY", "the documented ZAI_CODING_CN_API_KEY-first order still applies");
	assert.equal(glm.meta.regionKind, "bigmodel");
});

test("an explicitly pinned GLM credential outranks the model route", async () => {
	const { routes } = await bootWith({
		entries: [piAiEntry({ "zai-coding-cn": { apiKeyEnv: "ZAI_CODING_CN_API_KEY" } })],
		entryConfig: { glmApiKeyEnv: "ZAI_API_KEY" },
		credentialMap: {
			OPENCODE_GO_API_KEY: "sk-go",
			COMMANDCODE_API_KEY: "sk-cc",
			ZAI_API_KEY: "sk-intl",
			ZAI_CODING_CN_API_KEY: "sk-cn"
		},
		wire: { glm: { zai: glmFixture(), bigmodel: glmFixture() } }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const glm = res.body.providers.find((provider) => provider.id === "glm");

	assert.equal(glm.account.ref, "ZAI_API_KEY", "a ref saved in settings decides, not the model route");
	assert.equal(glm.meta.regionKind, "zai");
});

test("one broken provider does not hide the other two", async () => {
	const { routes } = await bootWith({ wire: { commandCodeFail: "/v1/" } });
	const res = await callRoute(routes, "/provider-usage/usage");

	assert.equal(res.status, 200);
	assert.equal(res.body.ok, true);
	const byId = Object.fromEntries(res.body.providers.map((provider) => [provider.id, provider]));
	assert.equal(byId["opencode-go"].status, "ok");
	assert.equal(byId.glm.status, "ok");
	assert.equal(byId["command-code"].status, "error");
	assert.equal(byId["command-code"].code, "read-failed");
	assert.match(byId["command-code"].error, /Command Code/);
});

test("all providers failing returns 502 with per-provider errors", async () => {
	const { routes } = await bootWith({ credentialMap: {} });
	const res = await callRoute(routes, "/provider-usage/usage");

	assert.equal(res.status, 502);
	assert.equal(res.body.ok, false);
	assert.equal(res.body.providers.length, 3);
	for (const provider of res.body.providers) {
		assert.equal(provider.status, "error");
		assert.equal(provider.code, "no-credential");
	}
	assert.match(res.body.error, /OpenCode GO/);
});

test("a disabled provider is omitted entirely", async () => {
	const { routes } = await bootWith({ config: { commandCodeEnabled: false } });
	const res = await callRoute(routes, "/provider-usage/usage");
	assert.equal(res.status, 200);
	assert.deepEqual(res.body.enabled, ["opencode-go", "glm"]);
	assert.deepEqual(res.body.providers.map((provider) => provider.id), ["opencode-go", "glm"]);
});

test("no enabled provider is a successful empty response, not an error", async () => {
	const { routes } = await bootWith({
		config: { opencodeGoEnabled: false, commandCodeEnabled: false, glmEnabled: false }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	// An all-disabled configuration is a state, not a failure: the widget
	// renders its own localized empty hint for an empty provider list, and a
	// string `error` here would make it show raw host text instead.
	assert.equal(res.status, 200);
	assert.deepEqual(res.body.providers, []);
	assert.deepEqual(res.body.enabled, []);
	assert.equal(res.body.ok, false);
	assert.equal(res.body.error, undefined);
	assert.equal(typeof res.headers.etag, "string", "the empty state is negotiated like any other document");
});

test("the host cache collapses repeated polls and refresh=1 bypasses it", async () => {
	const { wire, routes } = await bootWith({ config: { cacheMs: 60_000 } });
	await callRoute(routes, "/provider-usage/usage");
	await callRoute(routes, "/provider-usage/usage");
	const usageCalls = () => wire.requests.filter((request) => new URL(request.url).pathname.endsWith("/v1/usage")).length;
	assert.equal(usageCalls(), 1, "the second poll must be served from cache");

	await callRoute(routes, "/provider-usage/usage", { url: "/provider-usage/usage?refresh=1" });
	assert.equal(usageCalls(), 2, "refresh=1 must bypass the cache");
});

test("opencodeGoSource=opencode-go reads the live service and reports the account", async () => {
	const service = usageService(() => usagePayload({ monthly: { status: "ok", percent: 73, resetsAt: null } }));
	const { wire, routes } = await bootWith({
		entries: [goEntry()],
		services: { opencodeGoUsage: service },
		config: { opencodeGoSource: "opencode-go" }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const go = res.body.providers.find((provider) => provider.id === "opencode-go");

	assert.equal(go.source, "opencode-go");
	assert.equal(go.account.name, "mekki");
	assert.equal(go.windows.find((window) => window.key === "monthly").percent, 73);
	assert.equal(wire.requests.filter((request) => new URL(request.url).pathname.endsWith("/v1/usage")).length, 0);
});

test("opencodeGoSource=builtin never reads the dsh-opencode-go service", async () => {
	const service = usageService(() => usagePayload({ monthly: { status: "ok", percent: 99, resetsAt: null } }));
	const { wire, routes } = await bootWith({
		entries: [goEntry()],
		services: { opencodeGoUsage: service },
		config: { opencodeGoSource: "builtin" }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const go = res.body.providers.find((provider) => provider.id === "opencode-go");

	assert.equal(go.source, "builtin");
	assert.equal(go.fallback, null);
	assert.equal(service.calls, 0);
	assert.equal(wire.requests.filter((request) => new URL(request.url).pathname.endsWith("/v1/usage")).length, 1);
});

test("a service failure is reported on the provider while the built-in fallback succeeds", async () => {
	const service = usageService(() => { throw new Error("boom from read"); });
	const { routes } = await bootWith({
		entries: [goEntry()],
		services: { opencodeGoUsage: service },
		config: { opencodeGoSource: "opencode-go" }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const go = res.body.providers.find((provider) => provider.id === "opencode-go");

	assert.equal(go.status, "ok");
	assert.equal(go.source, "builtin");
	assert.equal(go.fallback.reason, "read-failed");
	assert.match(go.fallback.message, /boom from read/);
	assert.equal(go.meta.opencodeGo.reason, "read-failed");
});


test("GET usage includes the OpenCode GO and Command Code top-up balances", async () => {
	const { routes } = await bootWith({
		credentialMap: { ...CREDS, OPENCODE_CONSOLE_TOKEN: "sk-console" },
		config: { opencodeConsoleEnabled: true },
		wire: { console: { availableMicroCents: "501495352" } }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const go = res.body.providers.find((provider) => provider.id === "opencode-go");
	const cc = res.body.providers.find((provider) => provider.id === "command-code");

	assert.equal(go.balance.amount, 5.01495352);
	assert.equal(go.balance.labelKey, "balance.zen");
	assert.equal(cc.balance.amount, 7.444241674);
	assert.equal(cc.balance.labelKey, "balance.extra");
});

test("the chat command reports missing and partial balances instead of omitting them", async () => {
	const command = (booted) => booted.commands.find((candidate) => candidate.name === "provider-usage");

	const missing = await bootWith({
		config: {
			opencodeConsoleEnabled: true,
			opencodeConsoleApiKeyEnv: "MISSING_CONSOLE_REF",
			opencodeConsoleAuthFile: "/nonexistent/auth.json",
			opencodeConsoleDbFile: "/nonexistent/opencode.db"
		}
	});
	const missingText = (await command(missing).handler()).text;
	assert.match(missingText, /未配置/);
	assert.match(missingText, /opencode auth login/);

	const fixture = commandCodeFixture();
	const noTopUp = await bootWith({
		wire: {
			commandCode: {
				...fixture,
				credits: { credits: { monthlyCredits: 34.9 }, windowLimits: fixture.credits.windowLimits }
			}
		}
	});
	const noTopUpText = (await command(noTopUp).handler()).text;
	assert.match(noTopUpText, /无充值额度/);

	// A rejected call (4xx) is a real answer worth reporting; a transport blip
	// is not (that path is covered by the stale-fallback tests).
	const partial = await bootWith({ wire: { commandCodeFail: "/v1/whoami", commandCodeFailStatus: 403 } });
	const partialText = (await command(partial).handler()).text;
	assert.match(partialText, /部分接口失败/);
	assert.match(partialText, /whoami/);
	assert.match(partialText, /购买 \$7\.44 \+ 免费 \$0\.00/, "the balance line names purchased and free credits");
});

test("the chat command names a missing OpenCode GO subscription instead of quoting the gateway", async () => {
	const { commands } = await bootWith({
		wire: {
			opencode: { type: "error", error: { type: "EntitlementError", message: "OpenCode Go subscription required." } },
			opencodeStatus: 403
		}
	});
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const text = (await command.handler()).text;
	assert.match(text, /没有 OpenCode GO 订阅/);
	assert.doesNotMatch(text, /EntitlementError|subscription required/);
});

test("the chat command follows the configured provider order", async () => {
	// The widget sorts cards by `providerOrder`; the command output must tell
	// the same story instead of always listing the canonical order.
	const { commands } = await bootWith({
		config: { providerOrder: ["glm", "command-code", "opencode-go"] }
	});
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const text = (await command.handler()).text;
	const glm = text.indexOf("GLM Code Plan");
	const cc = text.indexOf("Command Code");
	const go = text.indexOf("OpenCode GO");
	assert.ok(glm !== -1 && cc !== -1 && go !== -1, "all three providers render");
	assert.ok(glm < cc && cc < go, `saved order is followed (glm ${glm} < cc ${cc} < go ${go})`);
});

test("the chat command guides API-key and expired console logins to re-authenticate", async () => {
	const command = (booted) => booted.commands.find((candidate) => candidate.name === "provider-usage");
	const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
	const { tmpdir } = await import("node:os");
	const nodePath = await import("node:path");
	const dir = await mkdtemp(nodePath.join(tmpdir(), "dpu-console-"));
	try {
		// An API-key-only login (oc_sk_…) carries no console balance; the
		// command must name the fix instead of a generic failure.
		const authFile = nodePath.join(dir, "auth.json");
		await writeFile(authFile, JSON.stringify({ opencode: { type: "api", key: "oc_sk_local" } }));
		const apiKeyOnly = await bootWith({
			config: {
				opencodeConsoleEnabled: true,
				opencodeConsoleAuthFile: authFile,
				opencodeConsoleDbFile: nodePath.join(dir, "missing.db")
			}
		});
		const apiKeyText = (await command(apiKeyOnly).handler()).text;
		assert.match(apiKeyText, /API Key 登录/);
		assert.match(apiKeyText, /opencode auth login/);
		assert.match(apiKeyText, /OpenCode Console/);

		// A rejected console session (401/403 from the billing endpoint) is an
		// expired sign-in; the command names re-authentication.
		const expiredFile = nodePath.join(dir, "expired.json");
		await writeFile(expiredFile, JSON.stringify({ opencode: { access: "st_expired", expires: Date.now() - 1000 } }));
		const expired = await bootWith({
			wire: { console: null },
			config: {
				opencodeConsoleEnabled: true,
				opencodeConsoleAuthFile: expiredFile,
				opencodeConsoleDbFile: nodePath.join(dir, "missing.db")
			}
		});
		const expiredText = (await command(expired).handler()).text;
		assert.match(expiredText, /已过期/);
		assert.match(expiredText, /opencode auth login/);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("a Command Code error card keeps the plan it already resolved", async () => {
	const { routes } = await bootWith({ wire: { commandCodeFail: "/v1/billing/credits" } });
	const res = await callRoute(routes, "/provider-usage/usage");
	const cc = res.body.providers.find((provider) => provider.id === "command-code");
	assert.equal(cc.status, "error");
	assert.equal(cc.plan.name, "GOAT", "the known plan is not thrown away with the failure");
	assert.match(cc.error, /v1\/billing\/credits 500/, "the error names the failing call");
});

test("the usage ETag ignores the volatile session-header diagnostics", async () => {
	const session = await import("../lib/opencode-session.js");
	const { routes } = await bootWith({ config: { cacheMs: 60_000 } });
	const first = await callRoute(routes, "/provider-usage/usage");
	assert.equal(first.status, 200);

	// One llm/stream observation moves the diagnostics only; the quota document
	// is unchanged, so the negotiated cache must still answer 304. A tag folded
	// over the counters would re-download the document on every chat turn and
	// reset the client's idle backoff each time.
	session.recordStream({ provider: "opencode-go", hasSessionId: true, base: "https://opencode.ai/inference/go", baseFrom: "settings" });
	const second = await callRoute(routes, "/provider-usage/usage", {
		headers: { "if-none-match": first.headers.etag }
	});
	assert.equal(second.status, 304);
	assert.equal(second.text, "");

	// The response body itself still carries the diagnostics for the widget.
	const full = await callRoute(routes, "/provider-usage/usage");
	assert.equal(typeof full.body.sessionHeader.active, "boolean");
	assert.equal(typeof full.body.sessionHeader.count, "number");
	assert.equal(typeof full.body.sessionHeader.diag.streamSeen, "number");
	assert.ok(full.body.sessionHeader.diag.streamSeen >= 1);
});

test("two unchanged quota polls answer 304 even though the derived estimates moved", async () => {
	// `meta.projection.elapsedDays` / `runsOutInDays` are floats recomputed from
	// Date.now() on every read, and Command Code always carries them. Folding
	// them into the tag made every poll a new document, so the negotiated cache
	// never answered 304 for that provider.
	const { routes } = await bootWith({ config: { cacheMs: 0 } });
	const first = await callRoute(routes, "/provider-usage/usage");
	assert.equal(first.status, 200);
	const second = await callRoute(routes, "/provider-usage/usage", {
		headers: { "if-none-match": first.headers.etag }
	});
	assert.equal(second.status, 304, "the upstream quota document did not change");
	assert.equal(second.text, "");
});

test("the chat command renders a sub-0.1% window like the widget", async () => {
	const { glmFixture } = await import("./support/harness.mjs");
	// A tiny but non-zero share used to print as "0%", which reads as "no usage
	// at all"; the widget already renders "<0.1", so the command must too.
	const tiny = glmFixture({
		limits: [{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 0.04, nextResetTime: 1793371200000 }]
	});
	const { commands } = await bootWith({ wire: { glm: { zai: tiny, bigmodel: null } } });
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const text = (await command.handler()).text;
	// Scope the check to the GLM card: Command Code's own 0% five-hour window is
	// a genuine zero and must keep reading as "0%".
	const glmSection = text.slice(text.indexOf("GLM Code Plan"));
	assert.match(glmSection, /5 小时窗口: <0\.1%/);
	assert.doesNotMatch(glmSection, /5 小时窗口: 0%/);
});

test("the chat command keeps a regional English locale fully English", async () => {
	const localeEntry = {
		id: "locale",
		options: { id: "locale", name: "@deepseek-ai/dsh-client-locale" },
		disabled: false,
		fiber: { uid: 7, config: { preference: "en-US" } }
	};
	const { commands, routes } = await bootWith({
		entries: [localeEntry],
		wire: { registry: { version: "9.9.9" } },
		config: { updateCheck: true }
	});
	// Prime the npm update state the command reports on.
	await callRoute(routes, "/provider-usage/usage");
	await new Promise((resolve) => { setTimeout(resolve, 20); });

	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const text = (await command.handler()).text;
	assert.match(text, /^Provider usage:/m);
	assert.match(text, /Update available: v9\.9\.9/);
	assert.doesNotMatch(text, /发现新版本/, "the update line follows the same locale rule as the report");
});

// ── Kimi Code and MiniMax: the two-host contract ───────────────────────────
//
// Both are on by default, so a fresh profile that has no key yet sees one card
// per provider saying which variable to set. The reads themselves follow the
// shared lib/providers/dual-host.js rules: the hinted host is asked first and
// only a refused key is sent on to the other one.

/** Kimi-only and MiniMax-only boot: the three older providers stay off. */
async function bootTwoHost(overrides = {}) {
	return bootWith({
		...overrides,
		config: { opencodeGoEnabled: false, commandCodeEnabled: false, glmEnabled: false, ...overrides.config }
	});
}

const kimiRequests = (wire) => wire.requests.filter((request) => /api\.kimi\.(com|ai)\//.test(request.url));
const minimaxRequests = (wire) => wire.requests.filter((request) => /api\.minimax(i\.com|\.io)\//.test(request.url));
const providerById = (res, id) => res.body.providers.find((provider) => provider.id === id);

test("a fresh profile shows Kimi Code and MiniMax cards that name the missing key", async () => {
	const { routes, wire } = await bootWith({ config: { kimiEnabled: true, minimaxEnabled: true } });
	const res = await callRoute(routes, "/provider-usage/usage");

	assert.deepEqual(res.body.providers.map((provider) => provider.id), ["opencode-go", "command-code", "glm", "kimi", "minimax"]);
	const kimi = providerById(res, "kimi");
	assert.equal(kimi.name, "Kimi Code");
	assert.equal(kimi.status, "error");
	assert.equal(kimi.code, "no-credential");
	assert.equal(kimi.error, "Kimi Code: no API key (set KIMI_API_KEY)");
	const minimax = providerById(res, "minimax");
	assert.equal(minimax.name, "MiniMax Coding Plan");
	assert.equal(minimax.code, "no-credential");
	assert.equal(minimax.error, "MiniMax Coding Plan: no API key (set MINIMAX_API_KEY, or MINIMAX_CN_API_KEY / MINIMAX_API_TOKEN)");
	assert.equal(res.body.ok, true, "the providers that are configured still render");
	assert.equal(kimiRequests(wire).length + minimaxRequests(wire).length, 0, "without a key nothing is sent to either vendor");
	assert.deepEqual(res.body.enabled, ["opencode-go", "command-code", "glm", "kimi", "minimax"]);
});

test("Kimi Code reads its three windows and badges the host that answered", async () => {
	const { routes, wire } = await bootTwoHost({
		config: { kimiEnabled: true },
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-kimi" }
	});
	const kimi = providerById(await callRoute(routes, "/provider-usage/usage"), "kimi");

	assert.equal(kimi.status, "ok");
	assert.deepEqual(kimi.windows.map((window) => [window.key, window.labelKey, window.percent]), [
		["five-hour", "window.five-hour", 12.5],
		["weekly", "window.weekly", 26],
		["monthly", "window.monthly", 50]
	]);
	assert.equal(kimi.plan.id, "LEVEL_INTERMEDIATE");
	assert.equal(kimi.plan.name, "Allegretto", "the badge is the plan's own name for the level the vendor reports");
	assert.equal(kimi.account.ref, "KIMI_API_KEY");
	assert.equal(kimi.source, "credential:KIMI_API_KEY");
	assert.equal(kimi.balance, null, "the plan has no top-up balance");
	assert.equal(kimi.meta.region, "https://api.kimi.com");
	assert.equal(kimi.meta.regionKind, "cn", "DSH's kimi-coding route defaults to the China host, so auto mode asks it first");

	const [request] = kimiRequests(wire);
	assert.equal(request.url, "https://api.kimi.com/coding/v1/usages");
	assert.equal(request.method, "GET");
	assert.equal(request.headers.get("authorization"), "Bearer sk-kimi");
});

test("a key the China host refuses is sent on to the international one; a wire failure is not", async () => {
	const refused = await bootTwoHost({
		config: { kimiEnabled: true },
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-kimi" },
		wire: { kimi: { cn: null, intl: kimiFixture() } }
	});
	const kimi = providerById(await callRoute(refused.routes, "/provider-usage/usage"), "kimi");
	assert.equal(kimi.status, "ok");
	assert.equal(kimi.meta.regionKind, "intl", "the badge names the host that answered, not the one asked first");
	assert.deepEqual(kimiRequests(refused.wire).map((request) => request.url), [
		"https://api.kimi.com/coding/v1/usages",
		"https://api.kimi.ai/coding/v1/usages"
	]);

	// A host that failed on the wire was never asked properly: the credential
	// stays there, and the failure is transient so last good numbers can cover it.
	const offline = await bootTwoHost({
		config: { kimiEnabled: true },
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-kimi" },
		wire: { kimi: { cn: null, intl: kimiFixture() }, kimiError: new TypeError("fetch failed") }
	});
	const failed = providerById(await callRoute(offline.routes, "/provider-usage/usage"), "kimi");
	assert.equal(failed.status, "error");
	assert.equal(failed.code, "network-error");
	assert.equal(failed.transient, true);
	assert.equal(failed.error, "Kimi Code (api.kimi.com): fetch failed", "the message names the host that was asked");
	assert.equal(kimiRequests(offline.wire).length, 1, "the key is not forwarded after a transport failure");
});

test("a key both Kimi hosts refuse is an error the user has to see", async () => {
	const { routes } = await bootTwoHost({
		config: { kimiEnabled: true },
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-kimi" },
		wire: { kimi: { cn: null, intl: null } }
	});
	const kimi = providerById(await callRoute(routes, "/provider-usage/usage"), "kimi");

	assert.equal(kimi.status, "error");
	assert.equal(kimi.code, "http-error");
	assert.equal(kimi.transient, undefined, "a wrong key is never hidden behind stale numbers");
	assert.equal(kimi.error, 'Kimi Code: both api.kimi.com and api.kimi.ai answered "401: unauthorized"');
	assert.deepEqual(kimi.meta.attempts.map((attempt) => attempt.base), ["https://api.kimi.com", "https://api.kimi.ai"]);
});

test("the Kimi model route picks the key, the host asked first and the badge", async () => {
	// Both plans' keys are on the machine and Models routes chat traffic
	// through the international plan: that is the one the card must show.
	const entry = piAiEntry({ "kimi-coding": { apiKeyEnv: "KIMI_INTL_API_KEY", baseURL: "https://api.kimi.ai/coding/v1" } });
	const { routes, wire } = await bootTwoHost({
		config: { kimiEnabled: true },
		entries: [entry],
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-cn", KIMI_INTL_API_KEY: "sk-intl" },
		wire: { kimi: { cn: kimiFixture(), intl: kimiFixture() } }
	});
	const kimi = providerById(await callRoute(routes, "/provider-usage/usage"), "kimi");

	assert.equal(kimi.account.ref, "KIMI_INTL_API_KEY", "the route's key wins over the schema-default KIMI_API_KEY");
	assert.equal(kimi.meta.regionKind, "intl");
	assert.equal(kimi.meta.regionHint, "intl");
	assert.equal(kimi.meta.regionHintFrom, "route:kimi-coding");
	assert.equal(kimiRequests(wire)[0].url, "https://api.kimi.ai/coding/v1/usages", "the plan's own host is asked first");
});

test("a pinned Kimi region asks that host alone, whatever the model route says", async () => {
	const entry = piAiEntry({ "kimi-coding": { apiKeyEnv: "KIMI_INTL_API_KEY", baseURL: "https://api.kimi.ai/coding/v1" } });
	const { routes, wire } = await bootTwoHost({
		config: { kimiEnabled: true, kimiRegion: "cn" },
		entries: [entry],
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-cn", KIMI_INTL_API_KEY: "sk-intl" },
		wire: { kimi: { cn: kimiFixture(), intl: null } }
	});
	const kimi = providerById(await callRoute(routes, "/provider-usage/usage"), "kimi");

	assert.equal(kimi.status, "ok");
	assert.equal(kimi.meta.regionKind, "cn");
	assert.equal(kimi.meta.regionHint, undefined, "a pinned region needs no hint");
	assert.deepEqual(kimiRequests(wire).map((request) => request.url), ["https://api.kimi.com/coding/v1/usages"]);
});

test("a changed Kimi model route invalidates the cached region badge", async () => {
	const entry = piAiEntry({ "kimi-coding": { apiKeyEnv: "KIMI_CN_API_KEY", baseURL: "https://api.kimi.com/coding/v1" } });
	const { routes } = await bootTwoHost({
		config: { kimiEnabled: true, cacheMs: 60_000 },
		entries: [entry],
		credentialMap: { ...CREDS, KIMI_CN_API_KEY: "sk-cn", KIMI_INTL_API_KEY: "sk-intl" },
		wire: { kimi: { cn: kimiFixture(), intl: kimiFixture() } }
	});
	const first = await callRoute(routes, "/provider-usage/usage");
	assert.equal(providerById(first, "kimi").meta.regionKind, "cn");

	// Same keys, a different route: the cached card must not keep the badge
	// and the numbers of the plan that is no longer in use.
	entry.fiber.config.providers = { "kimi-coding": { apiKeyEnv: "KIMI_INTL_API_KEY", baseURL: "https://api.kimi.ai/coding/v1" } };
	const second = await callRoute(routes, "/provider-usage/usage");
	const kimi = providerById(second, "kimi");
	assert.equal(kimi.account.ref, "KIMI_INTL_API_KEY");
	assert.equal(kimi.meta.regionKind, "intl");
});

test("MiniMax reads the token plan and names the host and endpoint that answered", async () => {
	const { routes, wire } = await bootTwoHost({
		config: { minimaxEnabled: true },
		credentialMap: { ...CREDS, MINIMAX_API_KEY: "sk-minimax" }
	});
	const minimax = providerById(await callRoute(routes, "/provider-usage/usage"), "minimax");

	assert.equal(minimax.status, "ok");
	assert.deepEqual(minimax.windows.map((window) => [window.key, window.percent]), [["five-hour", 4], ["weekly", 1]]);
	assert.equal(minimax.plan.name, "Token Plan · TokenPlanPlus-年度会员");
	assert.equal(minimax.plan.periodEnd, "2100-01-01T00:00:00.000Z");
	assert.equal(minimax.account.ref, "MINIMAX_API_KEY");
	assert.equal(minimax.meta.region, "https://api.minimax.io");
	assert.equal(minimax.meta.regionKind, "intl", "DSH's minimax route defaults to the international host");
	assert.equal(minimax.meta.quotaEndpoint, "token-plan-percent");
	assert.deepEqual(minimaxRequests(wire).map((request) => request.url), ["https://api.minimax.io/backend/account/token_plan/remains_percent"]);
});

test("the minimax-cn model route sends the China key to the China host first", async () => {
	const entry = piAiEntry({ "minimax-cn": { apiKeyEnv: "MINIMAX_CN_API_KEY", baseURL: "https://api.minimaxi.com/anthropic" } });
	const { routes, wire } = await bootTwoHost({
		config: { minimaxEnabled: true },
		entries: [entry],
		credentialMap: { ...CREDS, MINIMAX_API_KEY: "sk-intl", MINIMAX_CN_API_KEY: "sk-cn" },
		wire: { minimax: { intl: minimaxFixture(), cn: minimaxFixture() } }
	});
	const minimax = providerById(await callRoute(routes, "/provider-usage/usage"), "minimax");

	assert.equal(minimax.account.ref, "MINIMAX_CN_API_KEY", "the route's China key wins over the schema default MINIMAX_API_KEY");
	assert.equal(minimax.meta.regionKind, "cn");
	assert.equal(minimax.meta.regionHint, "cn");
	assert.equal(minimax.meta.regionHintFrom, "route:minimax-cn");
	assert.equal(minimaxRequests(wire)[0].url, "https://api.minimaxi.com/backend/account/token_plan/remains_percent");
});

test("a MiniMax key both hosts refuse ends in an error, not in an empty card", async () => {
	const { routes, wire } = await bootTwoHost({
		config: { minimaxEnabled: true },
		credentialMap: { ...CREDS, MINIMAX_API_KEY: "sk-minimax" },
		wire: { minimax: { intl: null, cn: null } }
	});
	const minimax = providerById(await callRoute(routes, "/provider-usage/usage"), "minimax");

	assert.equal(minimax.status, "error");
	assert.equal(minimax.code, "http-error");
	assert.equal(minimax.transient, undefined);
	// One refusal per host: each host has a single quota endpoint now.
	assert.deepEqual(minimaxRequests(wire).map((request) => request.url), [
		"https://api.minimax.io/backend/account/token_plan/remains_percent",
		"https://api.minimaxi.com/backend/account/token_plan/remains_percent"
	]);
});

test("the chat command renders the two new providers like the older ones", async () => {
	const { commands } = await bootTwoHost({
		config: { kimiEnabled: true, minimaxEnabled: true },
		credentialMap: { ...CREDS, KIMI_API_KEY: "sk-kimi", MINIMAX_API_KEY: "sk-minimax" }
	});
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const text = (await command.handler()).text;
	const kimi = text.slice(text.indexOf("Kimi Code"));
	const minimax = text.slice(text.indexOf("MiniMax Coding Plan"));

	assert.match(kimi, /^Kimi Code \(Allegretto\)\n {4}5 小时窗口: 12\.5% \(正常\), 重置于 /);
	assert.match(kimi, /\n {4}月窗口: 50% \(正常\), 重置于 /);
	assert.match(minimax, /^MiniMax Coding Plan \(Token Plan · TokenPlanPlus-年度会员\)\n {4}5 小时窗口: 4% \(正常\), 重置于 /);
	assert.match(minimax, /\n {4}周窗口: 1% \(正常\), 重置于 /);
	assert.doesNotMatch(kimi, /充值余额|不可用/, "a plan without a top-up balance gets no balance line");
	assert.doesNotMatch(minimax, /充值余额|不可用/, "a plan without a top-up balance gets no balance line");
});

test("no route answer or command report carries a Kimi Code or MiniMax key", async () => {
	// The hosts read their key through the credential service. An answer names
	// the variable a card read, never its value.
	const keys = {
		KIMI_API_KEY: "kimi-secret-value-0001",
		MINIMAX_API_KEY: "intl-secret-value-0001",
		MINIMAX_CN_API_KEY: "cn-secret-value-0001"
	};
	const { routes, commands } = await bootTwoHost({
		config: { kimiEnabled: true, minimaxEnabled: true },
		credentialMap: { ...CREDS, ...keys },
		services: { settings: makeSettings({ value: {}, revision: 1 }) }
	});
	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const answers = [];
	for (const path of ["/provider-usage/usage", "/provider-usage/settings"]) {
		answers.push(await callRoute(routes, path));
	}
	answers.push(await command.handler());

	for (const answer of answers) {
		for (const [name, value] of Object.entries(keys)) {
			assert.equal(answer.text.includes(value), false, name + " appears in an answer");
		}
	}
	// The keys were in play: each card names the variable it read (the default
	// MiniMax name first, since no model route points at the China plan).
	const usage = answers[0].body;
	assert.equal(providerById({ body: usage }, "kimi").account.ref, "KIMI_API_KEY");
	assert.equal(providerById({ body: usage }, "minimax").account.ref, "MINIMAX_API_KEY");
	assert.equal(usage.providers.map((provider) => provider.id).join(","), "kimi,minimax");
});

test("DeepSeek reads its wallet balance as a windowless provider", async () => {
	const { routes, commands } = await bootWith({
		config: { deepseekEnabled: true },
		credentialMap: { ...CREDS, DEEPSEEK_API_KEY: "sk-deepseek" }
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	assert.equal(res.status, 200);
	const deepseek = providerById({ body: res.body }, "deepseek");
	assert.equal(deepseek.status, "ok");
	assert.deepEqual(deepseek.windows, [], "DeepSeek has no plan windows");
	assert.equal(deepseek.balance.amount, 110);
	assert.equal(deepseek.balance.currency, "CNY");
	assert.equal(deepseek.balance.labelKey, "balance.deepseek");
	assert.deepEqual(deepseek.balance.details, { granted: 10, toppedUp: 100 });

	const command = commands.find((candidate) => candidate.name === "provider-usage");
	const text = (await command.handler()).text;
	assert.match(text, /DeepSeek/);
	assert.match(text, /余额: ¥110\.00（充值 ¥100\.00 \+ 赠送 ¥10\.00）/);
});

test("DeepSeek without a key is a setup error, not an empty card", async () => {
	const { routes } = await bootWith({ config: { deepseekEnabled: true } });
	const res = await callRoute(routes, "/provider-usage/usage");
	const deepseek = providerById({ body: res.body }, "deepseek");
	assert.equal(deepseek.status, "error");
	assert.equal(deepseek.code, "no-credential");
	assert.equal(deepseek.meta.balanceSetup, "no-credential");
	assert.match(deepseek.error, /DEEPSEEK_API_KEY/);
});

test("DeepSeek prefers the signed-in DSH account over an API key", async () => {
	const accountCalls = [];
	const { wire, routes } = await bootWith({
		config: { deepseekEnabled: true },
		credentialMap: { ...CREDS, DEEPSEEK_API_KEY: "sk-stale" },
		services: {
			deepseekAccount: {
				getBalance: async (client) => {
					accountCalls.push(client);
					return {
						status: "ready",
						value: [{ currency: "CNY", balance: "50.00" }],
						bonusWallets: [{ currency: "CNY", balance: "5.00" }]
					};
				},
				getState: async () => ({ status: "credential-stored" })
			}
		}
	});
	const res = await callRoute(routes, "/provider-usage/usage");
	const deepseek = providerById({ body: res.body }, "deepseek");
	assert.equal(deepseek.status, "ok");
	assert.equal(deepseek.balance.amount, 55);
	assert.equal(deepseek.source, "account:deepseek");
	assert.equal(accountCalls.length, 1);
	assert.equal(
		wire.requests.filter((request) => request.url.includes("api.deepseek.com")).length,
		0,
		"the public API is not asked when the account answers"
	);
});

test("a slow named credential does not delay the start of primary provider reads", async () => {
	const { ctx, routes, wire } = await bootWith({ config: {
		commandCodeEnabled: false, glmEnabled: false,
		extraAccounts: { codex: false, claude: false, accounts: [
			{ vendor: "OPENROUTER", alias: "TEAM", enabled: true, ref: "OPENROUTER_TEAM" }
		] }
	} });
	const resolve = ctx.credentials.resolve;
	let release;
	const pending = new Promise(done => { release = done; });
	ctx.credentials.resolve = ref => ref === "OPENROUTER_TEAM" ? pending : resolve(ref);
	const response = callRoute(routes, "/provider-usage/usage");
	await new Promise(done => setImmediate(done));
	const started = wire.requests.some(request => request.url.includes("opencode.ai"));
	release(undefined);
	const result = await response;
	assert.ok(started);
	assert.deepEqual(result.body.providers.map(row => row.id), ["opencode-go", "openrouter:TEAM"]);
});
