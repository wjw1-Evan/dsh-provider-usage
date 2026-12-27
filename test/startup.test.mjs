import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { callRoute, installWire, loadHost, makeCtx, makeSettings } from "./support/harness.mjs";

function isolate(t) {
	const home = process.env.DSH_PROFILE_DIR;
	for (const [key, next] of Object.entries({
		HOME: home, USERPROFILE: home, XDG_DATA_HOME: home,
		OPENROUTER_API_KEY: null, AI_GATEWAY_API_KEY: null, VERCEL_AI_GATEWAY_API_KEY: null
	})) {
		const previous = process.env[key];
		if (next === null) delete process.env[key];
		else process.env[key] = next;
		t.after(() => {
			if (previous === undefined) delete process.env[key];
			else process.env[key] = previous;
		});
	}
}

const host = await loadHost();

function fixture({ config = { updateCheck: false }, credentialMap = {}, providers = {} } = {}) {
	const settings = makeSettings({ value: config, revision: 3, onUpdate: patch => Object.assign(config, patch) });
	const entries = [{ options: { id: "llm-pi-ai" }, fiber: { uid: 3, config: { providers } } }];
	const open = () => {
		const instance = makeCtx({ services: { settings }, entries, credentialMap, port: 1234 });
		host.apply(instance.ctx, config);
		return instance;
	};
	return { settings, open, config };
}

test("startup reads DSH models and credentials once, stores names only and handles restart", async t => {
	isolate(t);
	const wire = installWire({});
	const { settings, open, config } = fixture({
		credentialMap: {
			KIMI_TEAM: "synthetic-kimi", DEEPSEEK_TEAM: "synthetic-ds", OPENROUTER_TEAM: "synthetic-or",
			AI_GATEWAY_API_KEY: "synthetic-vc", VERCEL_AI_GATEWAY_API_KEY: "synthetic-second",
			COMMANDCODE_TEST: "synthetic-command", MINIMAX_API_KEY: "   "
		},
		providers: {
			"kimi-coding": { apiKeyEnv: "KIMI_TEAM" },
			deepseek: { apiKeyEnv: "DEEPSEEK_TEAM" },
			team: { baseURL: "https://openrouter.ai/api/v1", apiKeyEnv: "OPENROUTER_TEAM" },
			commandcode: { baseURL: "https://example.org", apiKeyEnv: "COMMANDCODE_TEST" }
		}
	});
	const first = open();
	t.after(first.disposeAll);
	await delay(450);
	assert.equal(settings.updates.length, 1);
	assert.equal(settings.updates[0].expectedRevision, 3);
	assert.equal(config.deepseekApiKeyEnv, "DEEPSEEK_TEAM");
	assert.deepEqual(config.primaryAccounts.map(row => row.id), ["deepseek", "kimi"]);
	assert.deepEqual(config.extraAccounts, { codex: false, claude: false, accounts: [
		{ vendor: "OPENROUTER", ref: "OPENROUTER_TEAM", alias: "", enabled: true },
		{ vendor: "VERCEL", ref: "AI_GATEWAY_API_KEY", alias: "", enabled: true }
	] });
	assert.doesNotMatch(JSON.stringify(settings.updates), /synthetic-|AutoUse|COMMANDCODE_TEST/);
	first.disposeAll();
	t.after(open().disposeAll);
	await delay(450);
	assert.equal(settings.updates.length, 1);
	assert.equal(wire.requests.length, 0);
});

test("disabled, detached and cross-region named rows prevent implicit activation and settings writes", async t => {
	isolate(t);
	const wire = installWire({});
	const { open, settings } = fixture({
		config: {
			deepseekEnabled: false, commandCodeEnabled: false, opencodeGoEnabled: false,
			glmEnabled: false, minimaxEnabled: false, updateCheck: false,
			primaryAccounts: [{ id: "glm", alias: "", removed: true }],
			extraAccounts: { codex: false, claude: false, accounts: [
				{ vendor: "KIMI_INTL", ref: "KIMI_TEAM", alias: "TEAM", enabled: false },
				{ vendor: "VERCEL", ref: "VERCEL_WORK", alias: "WORK", enabled: false }
			] }
		},
		credentialMap: { DEEPSEEK_API_KEY: "fake", KIMI_API_KEY: "fake", AI_GATEWAY_API_KEY: "fake", ZAI_API_KEY: "fake" }
	});
	const instance = open();
	t.after(instance.disposeAll);
	await delay(450);
	assert.deepEqual(settings.updates, []);
	assert.deepEqual((await callRoute(instance.routes, "/provider-usage/usage")).body.providers, []);
	assert.equal(wire.requests.length, 0);
});

test("removing the last extra account prevents importing the key again on restart", async t => {
	isolate(t);
	const { settings, open, config } = fixture({
		config: { extraAccounts: { codex: false, claude: false, accounts: [
			{ vendor: "OPENROUTER", ref: "OPENROUTER_API_KEY", alias: "", enabled: true }
		] } },
		credentialMap: { OPENROUTER_API_KEY: "synthetic" }
	});
	const instance = open();
	const response = await callRoute(instance.routes, "/provider-usage/settings", {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ patch: { extraAccounts: { codex: false, claude: false, accounts: [] } } })
	});
	assert.equal(response.status, 200);
	instance.disposeAll();
	assert.deepEqual(config.ignoredProviders, ["openrouter"]);
	t.after(open().disposeAll);
	await delay(450);
	assert.equal(settings.updates.length, 1);
});

test("an edit during discovery wins the revision race", async t => {
	isolate(t);
	const { settings, open } = fixture();
	const instance = open();
	t.after(instance.disposeAll);
	instance.ctx.credentials.resolve = async ref => {
		if (ref !== "DEEPSEEK_API_KEY") return;
		await settings.update("dsh-multi-provider-usage", { deepseekEnabled: false }, 3);
		return { value: "private" };
	};
	await delay(450);
	assert.equal(settings.updates.length, 1);
	assert.deepEqual(settings.updates[0].patch, { deepseekEnabled: false });
	assert.doesNotMatch(JSON.stringify(instance.warns), /private/);
});

test("a stalled provider cannot block other startup accounts or add itself after timeout", async t => {
	isolate(t);
	const { ctx } = makeCtx();
	let release;
	const held = new Promise(done => { release = done; });
	const { startupPatch } = await import("../lib/host/startup.js");
	const { makeConfigReader } = await import("../lib/host/probe.js");
	const seen = [];
	const result = startupPatch(ctx, {}, makeConfigReader(ctx, {})(), async id => {
		seen.push(id);
		if (id === "deepseek") await held;
		return { configured: ["deepseek", "kimi"].includes(id) };
	}, {});
	assert.ok(seen.includes("kimi"), "Kimi starts while DeepSeek is pending");
	const patch = await result;
	assert.deepEqual(patch.primaryAccounts.map(row => row.id), ["kimi"]);
	release({ value: "private" });
	await delay(0);
	assert.deepEqual(patch.primaryAccounts.map(row => row.id), ["kimi"]);
});

test("MiMo and Moonshot discover distinct regions once and respect DSH routing of shared names", async t => {
	isolate(t);
	const wire = installWire({});
	const refs = {
		XIAOMI: "XIAOMI_API_KEY", XIAOMI_TOKEN_PLAN_CN: "XIAOMI_TOKEN_PLAN_CN_API_KEY",
		XIAOMI_TOKEN_PLAN_SGP: "XIAOMI_TOKEN_PLAN_SGP_API_KEY", XIAOMI_TOKEN_PLAN_AMS: "XIAOMI_TOKEN_PLAN_WORK",
		MOONSHOT_CN: "MOONSHOT_CN_API_KEY", MOONSHOT_INTL: "MOONSHOT_API_KEY"
	};
	const { open, config, settings } = fixture({
		credentialMap: Object.fromEntries(Object.values(refs).map(ref => [ref, (ref.includes("TOKEN_PLAN") ? "tp-" : "sk-") + "synthetic-" + ref])),
		providers: {
			moonshotai: { apiKeyEnv: "MOONSHOT_API_KEY" },
			work: { baseURL: "https://token-plan-ams.xiaomimimo.com/v1", apiKeyEnv: "XIAOMI_TOKEN_PLAN_WORK" }
		}
	});
	const first = open();
	t.after(first.disposeAll);
	await delay(450);
	const rows = config.extraAccounts.accounts;
	assert.equal(rows.length, 6);
	assert.deepEqual(Object.fromEntries(rows.map(row => [row.vendor, row.ref])), refs);
	assert.ok(rows.every(row => row.enabled));
	const { body } = await callRoute(first.routes, "/provider-usage/settings");
	assert.deepEqual(body.detection.extras.suggestions.filter(row => row.ref === "MOONSHOT_API_KEY"),
		[{ vendor: "MOONSHOT_INTL", ref: "MOONSHOT_API_KEY" }]);
	assert.doesNotMatch(JSON.stringify([body, settings.updates]), /synthetic-/);
	first.disposeAll();
	config.extraAccounts.accounts = rows.filter(row => row.vendor !== "MOONSHOT_INTL");
	config.extraAccounts.accounts.forEach(row => { row.enabled = false; });
	t.after(open().disposeAll);
	await delay(450);
	assert.equal(settings.updates.length, 1);
	assert.equal(wire.requests.length, 0);
});

test("ambiguous Moonshot credentials and custom endpoints are excluded from discovery", async t => {
	isolate(t);
	const { open, settings } = fixture({
		credentialMap: { MOONSHOT_API_KEY: "sk-private", XIAOMI_API_KEY: "sk-private", XIAOMI_TOKEN_PLAN_CN_API_KEY: "sk-wrong-product" },
		providers: {
			moonshotai: { apiKeyEnv: "MOONSHOT_API_KEY" },
			"moonshotai-cn": { apiKeyEnv: "MOONSHOT_API_KEY" },
			xiaomi: { apiKeyEnv: "XIAOMI_API_KEY", baseURL: "https://api.xiaomimimo.com.example.com/v1" }
		}
	});
	const instance = open();
	t.after(instance.disposeAll);
	await delay(450);
	assert.deepEqual(settings.updates, []);
	const { body } = await callRoute(instance.routes, "/provider-usage/settings");
	assert.deepEqual(body.detection.extras.suggestions, []);
});

test("start imports five dedicated billing slots once without reading unrelated GitHub or Qwen model keys", async t => {
	isolate(t);
	const wire = installWire({});
	const refs = {
		QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING: "bl:work", QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING: "console:synthetic",
		QWEN_TOKEN_PLAN_TEAM_CN_BILLING: "seat:cn:id:synthetic", QWEN_TOKEN_PLAN_TEAM_INTL_BILLING: "seat:intl:id:synthetic",
		GITHUB_COPILOT_BILLING_TOKEN: "github_pat_synthetic"
	};
	const { open, config, settings } = fixture({
		credentialMap: { ...refs, GH_TOKEN: "unrelated", GITHUB_TOKEN: "unrelated", QWEN_TOKEN_PLAN_API_KEY: "sk-private" },
		providers: { "github-copilot": { apiKeyEnv: "GH_TOKEN" }, "qwen-token-plan": { apiKeyEnv: "QWEN_TOKEN_PLAN_API_KEY" } }
	});
	const first = open();
	t.after(first.disposeAll);
	await delay(450);
	assert.deepEqual(config.extraAccounts.accounts.map(row => row.ref).sort(), Object.keys(refs).sort());
	assert.doesNotMatch(JSON.stringify(settings.updates), /synthetic|sk-private|unrelated|bl:work/);
	first.disposeAll();
	t.after(open().disposeAll);
	await delay(450);
	assert.equal(settings.updates.length, 1);
	assert.equal(wire.requests.length, 0);
});
