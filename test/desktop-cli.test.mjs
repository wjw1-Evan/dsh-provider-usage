// Regression tests for the desktop CLI argument parser.
//
// Bugs these lock down:
// - "--json status" used to fall back to the default command and run INSTALL
//   silently, because only argv[0] was considered as the command word.
// - "-h" was parsed as a command word ("unknown command: -h") because the
//   flag scanner only accepted "--" prefixed tokens.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { main, parseArgv } from "../desktop/cli.mjs";

const CLI = new URL("../desktop/cli.mjs", import.meta.url);
const PACKAGE_VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

function captureConsole() {
	const logs = [];
	const errors = [];
	const originalLog = console.log;
	const originalError = console.error;
	console.log = (...parts) => { logs.push(parts.join(" ")); };
	console.error = (...parts) => { errors.push(parts.join(" ")); };
	return {
		logs,
		errors,
		restore() {
			console.log = originalLog;
			console.error = originalError;
		}
	};
}

test("flags before the command still select the command", () => {
	assert.equal(parseArgv(["--json", "status"]).command, "status");
	assert.equal(parseArgv(["--purge", "uninstall"]).command, "uninstall");
	assert.equal(parseArgv(["--json", "--no-login", "install"]).command, "install");
	// Unknown flags are ignored, they never hijack the command word.
	assert.equal(parseArgv(["--bogus", "status"]).command, "status");
});

test("a --output value is not mistaken for the command word", () => {
	const parsed = parseArgv(["--output", "/tmp/fixture.app", "build"]);
	assert.equal(parsed.command, "build");
	assert.equal(parsed.values.get("--output"), "/tmp/fixture.app");
	assert.deepEqual(parsed.rest, ["--output", "/tmp/fixture.app"]);
	// The command-first order parses the same way.
	const reversed = parseArgv(["build", "--output", "/tmp/fixture.app", "--json"]);
	assert.equal(reversed.command, "build");
	assert.equal(reversed.values.get("--output"), "/tmp/fixture.app");
	assert.ok(reversed.flags.has("--json"));
	// The = form must not swallow a following command word.
	const inline = parseArgv(["--output=/tmp/fixture.app", "build"]);
	assert.equal(inline.command, "build");
	assert.equal(inline.values.get("--output"), "/tmp/fixture.app");
});

test("login keeps its on/off positional after flag skipping", () => {
	const parsed = parseArgv(["--json", "login", "on"]);
	assert.equal(parsed.command, "login");
	assert.deepEqual(parsed.rest, ["--json", "on"]);
	assert.ok(parsed.flags.has("--json"));
});

test("-h behaves like --help and is never a command word", () => {
	const short = parseArgv(["-h"]);
	assert.equal(short.command, "install");
	assert.ok(short.flags.has("-h"));
	const mixed = parseArgv(["-h", "status"]);
	assert.equal(mixed.command, "status");
	assert.ok(mixed.flags.has("-h"));
});

test("the default command stays install", () => {
	assert.deepEqual(parseArgv([]), { command: "install", rest: [], flags: new Set(), values: new Map() });
	const onlyFlags = parseArgv(["--json"]);
	assert.equal(onlyFlags.command, "install");
	assert.ok(onlyFlags.flags.has("--json"));
});

test("-h prints usage instead of failing with unknown command", async () => {
	const out = captureConsole();
	try {
		await main(["-h"]);
		const text = out.logs.join("\n");
		assert.match(text, /Usage:/);
		assert.match(text, /dsh-provider-usage-desktop status \[--json\]/);
	} finally {
		out.restore();
	}
});

test("unknown commands still fail with the usage text", async () => {
	await assert.rejects(() => main(["frobnicate"]), /unknown command: frobnicate/);
});

test("--version and -v print the package version and nothing else", async () => {
	const out = captureConsole();
	try {
		await main(["--version"]);
		assert.deepEqual(out.logs, [PACKAGE_VERSION]);
		await main(["-v"]);
		assert.deepEqual(out.logs, [PACKAGE_VERSION, PACKAGE_VERSION]);
	} finally {
		out.restore();
	}
});

test("a usage error exits with status 2; a failure exits with 1 and a JSON body under --json", () => {
	const usage = spawnSync(process.execPath, [CLI.pathname, "frobnicate"], { encoding: "utf8", timeout: 30000 });
	assert.equal(usage.status, 2, "usage errors use the conventional status: " + usage.stderr);
	assert.match(usage.stderr, /unknown command: frobnicate/);
	assert.equal(usage.stderr.startsWith("[desktop]"), false, "usage text is not prefixed as a runtime failure");

	const login = spawnSync(process.execPath, [CLI.pathname, "login"], { encoding: "utf8", timeout: 30000 });
	assert.equal(login.status, 2);
	assert.match(login.stderr, /login on\|off/);

	const json = spawnSync(process.execPath, [CLI.pathname, "--json", "login"], { encoding: "utf8", timeout: 30000 });
	assert.equal(json.status, 2);
	const reported = JSON.parse(json.stderr);
	assert.equal(reported.error, "command-failed");
	assert.match(reported.message, /login on\|off/);
	assert.equal(json.stdout, "", "nothing on stdout that a script could mistake for a result");
});

test("importing the cli never runs a command or sets an exit code", () => {
	// Regression: cli.mjs used to execute main(process.argv.slice(2)) at import
	// time. Under the single-process test runner argv[2] is empty, so every
	// `npm test` silently ran the default "install" command - and on
	// non-macOS runners installDesktop threw, leaving process.exitCode = 1 and
	// failing CI with 0 failing tests. The probe imports the module from a
	// child process with an empty script argv, exactly the old failure shape.
	const cliUrl = new URL("../desktop/cli.mjs", import.meta.url).href;
	const script = "import(" + JSON.stringify(cliUrl) + ").then(() => { console.log(\"exitCode:\" + String(process.exitCode)); });"
	const result = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 30000 });
	assert.equal(result.status, 0, "import exited " + result.status + ": " + result.stderr);
	assert.equal(result.stderr.trim(), "");
	assert.equal(result.stdout.trim(), "exitCode:undefined");
});

test("--json status reports status instead of running install", { skip: process.platform !== "darwin" }, async () => {
	const out = captureConsole();
	try {
		await main(["--json", "status"]);
		const reported = JSON.parse(out.logs.join(""));
		// The install result has no configPath/logPath keys; only the status
		// answer carries them, so their presence proves status ran.
		assert.equal(typeof reported.configPath, "string");
		assert.equal(typeof reported.logPath, "string");
		assert.equal(typeof reported.appPath, "string");
		// Flag order must not change the answer.
		out.logs.length = 0;
		await main(["status", "--json"]);
		assert.deepEqual(JSON.parse(out.logs.join("")), reported);
	} finally {
		out.restore();
	}
});
