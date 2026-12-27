import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { promisify } from "node:util";

const script = `
import { readCopilotCli } from "${new URL("../lib/providers/copilot-cli.js", import.meta.url)}";
try { console.log(JSON.stringify(await readCopilotCli())); }
catch (error) { console.log(JSON.stringify({code: error.code, message: error.message})); }
`;
const mock = String.raw`#!/usr/bin/env node
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
for (const name of ["GITHUB_TOKEN", "GH_TOKEN", "COPILOT_GITHUB_TOKEN", "COPILOT_SDK_AUTH_TOKEN",
	"COPILOT_CUSTOM_INSTRUCTIONS_DIRS", "COPILOT_HOME", "GITHUB_COPILOT_PROMPT_MODE_EXTENSIONS", "DSH_QUOTA_TEST_KEY", "NODE_OPTIONS"]) {
	assert.equal(process.env[name], undefined);
}
assert.deepEqual(fs.readdirSync("."), []);
assert.ok(path.basename(process.cwd()).startsWith("dsh-copilot-"));
assert.deepEqual(process.argv.slice(2), ["--headless", "--stdio", "--no-auto-update", "--no-custom-instructions",
	"--disable-builtin-mcps", "--disable-client-telemetry", "--sync-session=off", "--log-level", "none"]);
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", data => {
	input += data;
	const [header, body] = input.split("\r\n\r\n");
	if (!body || Buffer.byteLength(body) < Number(header.split(":")[1])) return;
	assert.equal(header, "Content-Length: " + Buffer.byteLength(body));
	assert.deepEqual(JSON.parse(body), {jsonrpc:"2.0", id:1, method:"account.getQuota", params:{}});
	function frame(value) {
		const text = JSON.stringify(value);
		return "Content-Length: " + Buffer.byteLength(text) + "\r\n\r\n" + text;
	}
	const reply = JSON.parse(fs.readFileSync(path.join(process.env.HOME, "response.json"), "utf8"));
	console.error("private-stderr");
	if (typeof reply === "string") return process.stdout.write(reply);
	const bytes = Buffer.from(frame({jsonrpc:"2.0", method:"notify", params:{name:"私密"}})
		+ frame({jsonrpc:"2.0", id:1, ...reply}));
	process.stdout.write(bytes.subarray(0, 7));
	setTimeout(() => process.stdout.write(bytes.subarray(7)), 5);
});
`;

// Use a separate process to avoid touching real account directories or
// mutating the PATH seen by the rest of the single-process test runner.
async function fixture(t) {
	const home = await mkdtemp(join(tmpdir(), "quota-cli-"));
	t.after(() => rm(home, {recursive: true, force: true}));
	const dir = join(home, "mock bin");
	const loader = process.platform === "win32" ? join(dir, "node_modules/@github/copilot/npm-loader.js") : join(dir, "copilot");
	await mkdir(dirname(loader), {recursive: true});
	await writeFile(loader, mock, {mode: 0o700});
	await writeFile(join(home, "AGENTS.md"), "private");
	const env = {
		HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot, TMPDIR: home, TEMP: home, TMP: home,
		PATH: [".", dir, dirname(process.execPath)].join(delimiter),
		GITHUB_TOKEN: "private", GH_TOKEN: "private", COPILOT_GITHUB_TOKEN: "private",
		COPILOT_SDK_AUTH_TOKEN: "private", COPILOT_HOME: "private", COPILOT_CUSTOM_INSTRUCTIONS_DIRS: "private",
		GITHUB_COPILOT_PROMPT_MODE_EXTENSIONS: "true", DSH_QUOTA_TEST_KEY: "private", NODE_OPTIONS: "--no-warnings"
	};
	return async response => {
		await writeFile(join(home, "response.json"), JSON.stringify(response));
		const result = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", script],
			{cwd: home, env, timeout: 18000});
		assert.doesNotMatch(result.stdout + result.stderr, /private|quota-cli-|私密/);
		return JSON.parse(result.stdout);
	};
}

const limited = {
	isUnlimitedEntitlement: false, entitlementRequests: 300, usedRequests: 75,
	remainingPercentage: 75, resetDate: "2099-01-01T00:00:00Z", privateData: "private"
};
const quota = row => ({result: {quotaSnapshots: {premium_interactions: row, completions: limited}, user: "private"}});

test("Copilot CLI sends only account.getQuota in an isolated directory and normalizes premium requests", async t => {
	const run = await fixture(t);
	const result = await run(quota(limited));
	assert.equal(result.status, "ok");
	assert.equal(result.source, "copilot-cli");
	assert.equal(result.account, null);
	assert.equal(result.balance, null);
	assert.equal(result.windows.length, 1);
	const [window] = result.windows;
	assert.equal(window.key, "copilot-premium");
	assert.equal(window.labelKey, "window.copilot-premium");
	assert.deepEqual([window.used, window.cap, window.remaining, window.percent, window.unit], [75, 300, 225, 25, "requests"]);
	assert.equal(window.resetsAt, "2099-01-01T00:00:00.000Z");
});

test("Copilot CLI never invents caps or exposes private diagnostics", async t => {
	const run = await fixture(t);
	for (const [response, code] of [
		[quota({...limited, isUnlimitedEntitlement: true}), "no-quota"],
		[quota({...limited, entitlementRequests: 0}), "invalid-response"],
		[quota({...limited, remainingPercentage: 101}), "invalid-response"],
		[quota({...limited, resetDate: "2020-01-01T00:00:00Z"}), "invalid-response"],
		[{error: {code: -32603, message: "private"}}, "cli-unavailable"],
		["Content-Length: 9999999\r\n\r\nprivate", "invalid-response"]
	]) assert.equal((await run(response)).code, code);
});
