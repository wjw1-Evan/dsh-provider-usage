import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { quotaAccounts, detectLocalAccounts } from "../lib/providers/accounts.js";
import { readClaudeSnapshot, saveClaudeSnapshot } from "../lib/providers/claude-snapshot.js";
import { hasRecentSession, readCodexSnapshot } from "../lib/providers/codex-snapshot.js";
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

test("Claude statusLine keeps missing updates unchanged and honors explicit clears privately", async t => {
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
	assert.equal(await readFile(file, "utf8"), data, "transient omissions must not refresh or erase the snapshot");
	assert.equal(run('{"rate_limits":null}', "--quiet").stdout, "");
	await assert.rejects(account.read(), { code: "no-snapshot" });
});

test("named plan accounts never share credentials, request the console or touch GLM reset cards", async t => {
	const { installWire, glmFixture, minimaxFixture, kimiFixture } = await import("./support/harness.mjs");
	const previous = globalThis.fetch;
	t.after(() => { globalThis.fetch = previous; });
	const wire = installWire({
		glm: { bigmodel: glmFixture(), zai: glmFixture() },
		kimi: { cn: kimiFixture(), intl: kimiFixture() },
		minimax: { cn: minimaxFixture(), intl: minimaxFixture() }
	});
	const endpoints = {
		GLM_CN: "open.bigmodel.cn", GLM_INTL: "api.z.ai",
		KIMI_CN: "api.kimi.com", KIMI_INTL: "api.kimi.ai",
		MINIMAX_CN: "api.minimaxi.com", MINIMAX_INTL: "api.minimax.io",
		OPENCODE_GO: "opencode.ai", COMMAND_CODE: "api.commandcode.ai"
	};
	const env = {};
	for (const vendor of Object.keys(endpoints)) env["DSH_QUOTA_" + vendor + "_KEY_WORK"] = "secret-" + vendor;
	const accounts = quotaAccounts(env);
	assert.equal(accounts.size, 8);
	for (const [vendor, domain] of Object.entries(endpoints)) {
		const account = accounts.get(vendor.toLowerCase() + ":WORK");
		const result = await account.read();
		assert.ok(result.windows.length >= 2, vendor);
		assert.doesNotMatch(JSON.stringify(result), /secret-|Evan|user-1/);
		const calls = wire.requests.splice(0);
		assert.equal(calls.length, vendor === "COMMAND_CODE" ? 4 : vendor.startsWith("GLM_") ? 2 : 1);
		for (const request of calls) {
			assert.equal(request.method, "GET");
			assert.equal(new URL(request.url).origin, "https://" + domain);
			assert.equal(request.headers.get("authorization"), (vendor.startsWith("GLM_") ? "" : "Bearer ") + "secret-" + vendor);
		}
	}
});

test("rejected regional account keys are not retried on another host", async t => {
	const previous = globalThis.fetch;
	t.after(() => { globalThis.fetch = previous; });
	const calls = [];
	globalThis.fetch = async (url, init) => {
		calls.push([url, init.redirect]);
		return jsonResponse({ error: "secret-alias" }, 401);
	};
	for (const vendor of ["GLM_CN", "KIMI_INTL", "MINIMAX_CN"]) {
		const account = quotaAccounts({ ["DSH_QUOTA_" + vendor + "_KEY"]: "secret-alias" }).get(vendor.toLowerCase());
		await assert.rejects(account.read(), { code: "http-error", message: "Check API key and billing permissions" });
	}
	assert.equal(calls.length, 3);
	assert.ok(calls.every(([, redirect]) => redirect === "manual"));
	assert.equal(quotaAccounts({ DSH_QUOTA_KIMI_KEY: "ambiguous", DSH_QUOTA_GLM_KEY: "ambiguous" }).size, 0);
});

test("Vercel team balance excludes Token Pass and exposes its active five-hour window", async t => {
	const previous = globalThis.fetch;
	t.after(() => { globalThis.fetch = previous; });
	const account = quotaAccounts({ DSH_QUOTA_VERCEL_KEY_TEAM: "secret-team" }).get("vercel:TEAM");
	const payload = { balance: "4.25", total_used: "100", token_pass: {
		remaining: "8.00", window: { limit: "5", used: "1.25", resets_at: new Date(Date.now() + 3600000).toISOString() }
	} };
	globalThis.fetch = async (url, init) => {
		assert.equal(url, "https://ai-gateway.vercel.sh/v1/credits");
		assert.equal(init.headers.Authorization, "Bearer secret-team");
		return jsonResponse(payload);
	};
	const result = await account.read();
	assert.deepEqual(result.balance, { amount: 4.25, currency: "USD" });
	assert.equal(result.windows[0].percent, 25);
	assert.equal(result.windows[0].key, "five-hour");
	payload.token_pass.window.resets_at = "2020-01-02T03:04:05Z";
	assert.equal((await account.read()).windows.length, 0);
	payload.token_pass = null;
	assert.equal((await account.read()).meta.balanceOnly, true);
	payload.balance = null;
	await assert.rejects(account.read(), /Invalid balance/);
});

test("local account hints use file presence without opening tokens or opting in to snapshots", async t => {
	const home = await mkdtemp(join(tmpdir(), "quota-detect-"));
	t.after(() => rm(home, { recursive: true, force: true }));
	const env = { HOME: home, CODEX_HOME: join(home, "custom-codex"), CLAUDE_CONFIG_DIR: join(home, "custom-claude") };
	await mkdir(env.CODEX_HOME);
	await mkdir(env.CLAUDE_CONFIG_DIR);
	assert.deepEqual(await detectLocalAccounts(env), { codex: false, claude: false });
	await writeFile(join(env.CODEX_HOME, "auth.json"), "not-json");
	await writeFile(join(env.CLAUDE_CONFIG_DIR, ".credentials.json"), "not-json");
	assert.deepEqual(await detectLocalAccounts(env), { codex: true, claude: true });
	assert.equal(quotaAccounts(env).size, 0);
	await rm(join(env.CODEX_HOME, "auth.json"));
	const dir = join(env.CODEX_HOME, "sessions", ...new Date().toISOString().slice(0, 10).split("-"));
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "rollout-local.jsonl"), "synthetic");
	assert.equal((await detectLocalAccounts(env)).codex, true);
});

test("Codex finds active long-running sessions by mtime and extends short tails only within the byte bound", async t => {
	const home = await mkdtemp(join(tmpdir(), "quota-codex-long-"));
	t.after(() => rm(home, {recursive: true, force: true}));
	const now = Date.now();
	const day = join(home, "sessions", ...new Date(now - 9 * 86400_000).toISOString().slice(0, 10).split("-"));
	await mkdir(day, {recursive: true});
	const file = join(day, "rollout-0001.jsonl");
	for (let i = 0; i < 36; i++) {
		const other = join(day, "rollout-unused-" + i + ".jsonl");
		await writeFile(other, "private");
		const old = new Date(now - 2 * 86400_000);
		await utimes(other, old, old);
	}
	const record = JSON.stringify({timestamp: new Date(now - 3000).toISOString(), type: "event_msg",
		payload: {type: "token_count", rate_limits: {primary: {window_minutes: 300, used_percent: 36, resets_at: Math.floor(now / 1000) + 60}}}});
	await writeFile(file, record + "\n" + "private".repeat(90000) + "\n{");
	assert.equal(await hasRecentSession(home, now), true);
	const snapshot = await readCodexSnapshot(home, now);
	assert.deepEqual(snapshot.windows.map(w => w.percent), [36]);
	assert.doesNotMatch(JSON.stringify(snapshot), /private|rollout|quota-codex-long/);
	await writeFile(file, record + "\n" + "x".repeat(1024 * 1024));
	await assert.rejects(readCodexSnapshot(home, now), {code: "no-snapshot"});
	await writeFile(file, record);
	const old = new Date(now - 2 * 86400_000);
	await utimes(file, old, old);
	assert.equal(await hasRecentSession(home, now), false);
	await assert.rejects(readCodexSnapshot(home, now), {code: "no-snapshot"});
});

test("Codex never revives older quotas after a reset or joins windows across accounts", async t => {
	const home = await mkdtemp(join(tmpdir(), "quota-codex-account-"));
	t.after(() => rm(home, {recursive: true, force: true}));
	const now = Date.now();
	const day = join(home, "sessions", ...new Date(now).toISOString().slice(0, 10).split("-"));
	await mkdir(day, {recursive: true});
	const event = (ago, used, seconds, minutes = 300) => JSON.stringify({
		type: "event_msg", timestamp: new Date(now - ago).toISOString(),
		payload: {type: "token_count", rate_limits: {primary: {
			used_percent: used, resets_at: Math.floor(now / 1000) + seconds, window_minutes: minutes
		}}}
	});
	await writeFile(join(day, "rollout-old.jsonl"), event(8000, 87, 1000, 10080));
	const current = join(day, "rollout-current.jsonl");
	await writeFile(current, [event(2000, 42, 500), event(2000, 43, 500), event(3000, 41, 500)].join("\n"));
	assert.deepEqual((await readCodexSnapshot(home, now)).windows.map(w => w.percent), [43]);
	await writeFile(current, event(2000, 81, -1));
	await assert.rejects(readCodexSnapshot(home, now), {code: "no-snapshot"});
	await writeFile(current, event(2000, 101, 100));
	await assert.rejects(readCodexSnapshot(home, now), {code: "no-snapshot"});
});

test("local snapshots refuse symlinks to other session directories and files", {skip: process.platform === "win32"}, async t => {
	const home = await mkdtemp(join(tmpdir(), "quota-symlink-"));
	t.after(() => rm(home, {recursive: true, force: true}));
	const now = Date.now();
	const outside = join(home, "outside");
	await mkdir(outside);
	const target = join(outside, "rollout-private.jsonl");
	await writeFile(target, JSON.stringify({at: now, five_hour: {used_percentage: 10, resets_at: now / 1000 + 300}}));
	const day = join(home, "sessions", ...new Date(now).toISOString().slice(0, 10).split("-"));
	await mkdir(join(day, ".."), {recursive: true});
	await symlink(outside, day);
	assert.equal(await hasRecentSession(home, now), false);
	await rm(day);
	await mkdir(day);
	const link = join(day, "rollout-link.jsonl");
	await symlink(target, link);
	assert.equal(await hasRecentSession(home, now), false);
	await assert.rejects(readClaudeSnapshot(link, now), {code: "no-snapshot"});
});

test("concurrent Claude writers retain the latest invocation and never merge or restore older accounts", async t => {
	const home = await mkdtemp(join(tmpdir(), "quota-claude-race-"));
	t.after(() => rm(home, {recursive: true, force: true}));
	const file = join(home, "claude-quota.json");
	const now = Date.now();
	const reset = Math.floor(now / 1000) + 90;
	const limits = n => ({five_hour: {used_percentage: n, resets_at: reset}, session_id: "private"});
	await Promise.all([20, 32, 99, 55, 27, 8, 41].map(n => saveClaudeSnapshot(file, limits(n), now - 1000 + n)));
	const latest = await readClaudeSnapshot(file, now);
	assert.deepEqual(latest.windows.map(w => w.percent), [99]);
	assert.equal(latest.meta.snapshotAt, new Date(now - 901).toISOString());
	assert.deepEqual(await readdir(home), ["claude-quota.json"]);
	assert.doesNotMatch(await readFile(file, "utf8"), /private|session_id/);
	await saveClaudeSnapshot(file, {seven_day: {used_percentage: 0, resets_at: reset}}, now - 500);
	assert.deepEqual((await readClaudeSnapshot(file, now)).windows.map(w => w.key), ["weekly"]);
	await saveClaudeSnapshot(file, {}, now - 100);
	assert.equal(await saveClaudeSnapshot(file, limits(88), now - 200), null);
	await assert.rejects(readClaudeSnapshot(file, now), {code: "no-snapshot"});
	const lock = file + ".lock";
	await mkdir(lock);
	const old = new Date(now - 120_000);
	await utimes(lock, old, old);
	await saveClaudeSnapshot(file, limits(23), now);
	assert.deepEqual((await readClaudeSnapshot(file, now)).windows.map(w => w.percent), [23]);
	await assert.rejects(readClaudeSnapshot(file, reset * 1000), {code: "no-snapshot"});
});

test("Claude rejects stale snapshots, impossible reset times and oversized files", async t => {
	const home = await mkdtemp(join(tmpdir(), "quota-claude-age-"));
	t.after(() => rm(home, {recursive: true, force: true}));
	const file = join(home, "claude-quota.json");
	const now = Date.now();
	for (const raw of [
		{at: now - 86_400_000, seven_day: {used_percentage: 20, resets_at: now / 1000 + 600}},
		{at: now - 6 * 3600_000, five_hour: {used_percentage: 18, resets_at: now / 1000 + 600}},
		{at: now, five_hour: {used_percentage: 35, resets_at: now / 1000 + 600}, text: "private".repeat(1024)}
	]) {
		await writeFile(file, JSON.stringify(raw));
		await assert.rejects(readClaudeSnapshot(file, now), {code: "no-snapshot"});
	}
});
