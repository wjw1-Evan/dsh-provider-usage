import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quotaAccounts } from "../lib/providers/accounts.js";
import { readCodexSnapshot } from "../lib/providers/codex-snapshot.js";
import { jsonResponse } from "./support/harness.mjs";

const { collectUsage } = await import("../lib/host/usage.js");
const { renderUsageText } = await import("../lib/host/render.js");

test("extra DSH accounts are explicit, bounded and stable", () => {
	const env = { OPENROUTER_API_KEY: "ignore", DSH_QUOTA_DEEPSEEK_KEY: "", DSH_QUOTA_CODEX_LOCAL: "0" };
	assert.equal(quotaAccounts(env).size, 0);
	for (let i = 20; i > 0; i--) env["DSH_QUOTA_OPENROUTER_KEY_" + i] = String(i);
	const accounts = quotaAccounts(env);
	assert.equal(accounts.size, 16);
	assert.equal(accounts.keys().next().value, "openrouter:1");
});

test("host isolates named accounts and clears old values on credential changes", async t => {
	const cache = new Map();
	const read = (force = false) => collectUsage({}, () => ({ cacheMs: 60_000 }), cache, force);
	const env = {
		DSH_QUOTA_OPENROUTER_KEY: "secret-primary",
		DSH_QUOTA_OPENROUTER_KEY_WORK: "secret-work",
		DSH_QUOTA_DEEPSEEK_KEY_FAMILY: "secret-family"
	};
	const old = globalThis.fetch;
	t.after(() => {
		globalThis.fetch = old;
		for (const key of Object.keys(env)) delete process.env[key];
	});
	Object.assign(process.env, env);
	let calls = 0;
	globalThis.fetch = async (url, init) => {
		calls++;
		assert.equal(init.redirect, "manual");
		const auth = init.headers.Authorization;
		if (url === "https://api.deepseek.com/user/balance") {
			assert.equal(auth, "Bearer secret-family");
			return jsonResponse({ balance_infos: [{ currency: "CNY", total_balance: "3.10" }] });
		}
		assert.equal(url, "https://openrouter.ai/api/v1/credits");
		if (auth === "Bearer secret-rotated") return jsonResponse({ error: auth }, 403);
		const used = auth === "Bearer secret-work" ? 11 : 9;
		return jsonResponse({ data: { total_credits: 10, total_usage: used, ignored: auth } });
	};
	const [first] = await Promise.all([read(), read(true)]);
	assert.equal(calls, 3);
	assert.deepEqual(first.enabled, ["deepseek:FAMILY", "openrouter", "openrouter:WORK"]);
	assert.deepEqual(first.providers.map(p => p.balance?.amount), [3.1, 1, -1]);
	assert.equal(first.providers[2].name, "OpenRouter · WORK");
	assert.match(renderUsageText(first, "en"), /Balance: \$1\.00/);
	assert.doesNotMatch(JSON.stringify(first), /secret-/);
	process.env.DSH_QUOTA_OPENROUTER_KEY_WORK = "secret-rotated";
	const rotated = await read();
	assert.equal(calls, 4);
	assert.equal(rotated.providers[2].status, "error");
	assert.equal(rotated.providers[2].balance, null);
	assert.doesNotMatch(JSON.stringify(rotated), /secret-/);
	delete process.env.DSH_QUOTA_OPENROUTER_KEY_WORK;
	assert.equal((await read()).providers.length, 2);
	assert.equal(cache.has("openrouter:WORK"), false);
});

test("OpenRouter rejects incomplete balances and suppresses upstream errors", async t => {
	const account = quotaAccounts({ DSH_QUOTA_OPENROUTER_KEY: "do-not-export" }).get("openrouter");
	const old = globalThis.fetch;
	t.after(() => { globalThis.fetch = old; });
	globalThis.fetch = async () => jsonResponse({ data: { total_usage: 1 } });
	await assert.rejects(account.read(), /Invalid balance response/);
	globalThis.fetch = async () => { throw new Error("do-not-export"); };
	await assert.rejects(account.read(), { message: "Network error", code: "network-error" });
});

test("Codex local snapshot bounds age and expiry and never exports session content", async t => {
	const dir = await mkdtemp(join(tmpdir(), "quota-codex-"));
	t.after(() => rm(dir, { force: true, recursive: true }));
	const now = Date.parse("2026-03-26T14:00:00Z");
	const day = join(dir, "sessions", "2026", "03", "26");
	await mkdir(day, { recursive: true });
	const file = join(day, "rollout-sample.jsonl");
	const record = {
		timestamp: new Date(now - 1000).toISOString(),
		type: "event_msg",
		payload: { type: "token_count", hidden: "private", rate_limits: {
			limit_id: "codex",
			primary: { window_minutes: 300, used_percent: 28, resets_at: now / 1000 + 300 },
			secondary: { window_minutes: 10080, used_percent: 50, resets_at: now / 1000 + 86400 * 2 }
		} }
	};
	await writeFile(file, "private".repeat(50000) + "\n" + JSON.stringify(record) + "\n{");
	const snapshot = await readCodexSnapshot(dir, now);
	assert.equal(snapshot.meta.snapshotAt, record.timestamp);
	assert.deepEqual(snapshot.windows.map(w => w.percent), [28, 50]);
	assert.doesNotMatch(JSON.stringify(snapshot), /private/);
	assert.deepEqual((await readCodexSnapshot(dir, now + 301_000)).windows.map(w => w.key), ["weekly"]);
	await assert.rejects(readCodexSnapshot(dir, now + 86_400_000), { code: "no-snapshot" });
	record.payload.rate_limits.limit_id = "other";
	await writeFile(file, JSON.stringify(record));
	await assert.rejects(readCodexSnapshot(dir, now), { code: "no-snapshot" });
});

test("Codex opt-in exposes only a timestamped snapshot and a forced read clears it", async t => {
	const old = process.env.CODEX_HOME;
	const dir = await mkdtemp(join(tmpdir(), "quota-codex-home-"));
	t.after(async () => {
		if (old === undefined) delete process.env.CODEX_HOME;
		else process.env.CODEX_HOME = old;
		delete process.env.DSH_QUOTA_CODEX_LOCAL;
		await rm(dir, { force: true, recursive: true });
	});
	const now = new Date();
	const day = join(dir, "sessions", ...now.toISOString().slice(0, 10).split("-"));
	await mkdir(day, { recursive: true });
	const file = join(day, "rollout-active.jsonl");
	await writeFile(file, JSON.stringify({
		timestamp: now.toISOString(), type: "event_msg",
		payload: { type: "token_count", rate_limits: {
			primary: { window_minutes: 300, used_percent: 36, resets_at: Math.floor(now.getTime() / 1000) + 1200 }
		} }
	}));
	process.env.CODEX_HOME = dir;
	process.env.DSH_QUOTA_CODEX_LOCAL = "1";
	const cache = new Map();
	const read = (force = false) => collectUsage({}, () => ({ cacheMs: 30_000 }), cache, force);
	const result = await read();
	assert.equal(result.providers[0].id, "codex-local");
	assert.match(result.providers[0].name, /Snapshot .* UTC/);
	assert.doesNotMatch(JSON.stringify(result), /quota-codex-home/);
	await rm(file);
	assert.equal((await read(true)).providers[0].code, "no-snapshot");
	assert.equal((await read()).providers[0].status, "error");
});

test("Claude statusLine stores only numeric quotas privately and clears missing limits", async t => {
	const { spawnSync } = await import("node:child_process");
	const { fileURLToPath } = await import("node:url");
	const { readFile, stat } = await import("node:fs/promises");
	const home = await mkdtemp(join(tmpdir(), "quota-claude-"));
	t.after(() => rm(home, { force: true, recursive: true }));
	const env = { DSH_PROVIDER_USAGE_HOME: home, DSH_QUOTA_CLAUDE_LOCAL: "1" };
	const file = join(home, "claude-quota.json");
	const script = fileURLToPath(new URL("../lib/claude-status.js", import.meta.url));
	const run = (input, ...args) => spawnSync(process.execPath, [script, ...args], {
		env: { ...process.env, ...env }, input, encoding: "utf8"
	});
	const now = Math.floor(Date.now() / 1000);
	const input = JSON.stringify({
		session_id: "private", workspace: { current_dir: "private" },
		rate_limits: {
			five_hour: { used_percentage: 0, resets_at: now + 900, private: "private" },
			seven_day: { used_percentage: 52.3, resets_at: now + 86400 },
			spend_limit: { used_usd: 10 }
		}
	});
	const result = run(input);
	assert.equal(result.status, 0, result.stderr);
	assert.equal(result.stdout.trim(), "5h 0% · 7d 52.3%");
	const data = await readFile(file, "utf8");
	assert.doesNotMatch(data, /private|spend_limit|session_id/);
	if (process.platform !== "win32") assert.equal((await stat(file)).mode & 0o777, 0o600);
	const account = quotaAccounts(env).get("claude-local");
	const snapshot = await account.read();
	assert.deepEqual(snapshot.windows.map(w => w.percent), [0, 52.3]);
	assert.match(snapshot.name, /Snapshot .* UTC/);
	const broken = run("private");
	assert.notEqual(broken.status, 0);
	assert.doesNotMatch(broken.stderr, /private/);
	assert.equal(run("{}", "--quiet").stdout, "");
	await assert.rejects(account.read(), { code: "no-snapshot" });
});
