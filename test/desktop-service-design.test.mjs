// Design-level behaviour of the desktop service that crosses modules: the
// detached update runner against a fake registry (a preload replaces fetch,
// nothing touches the network), the server's update route over a long-lived
// panel, and secret hygiene in the log.
//
// The runner is deliberately self-contained (Node builtins + /usr/bin/tar and
// ditto), so it is exercised as a real child process on macOS; the pure
// parts run everywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createDesktopServer } from "../desktop/server.mjs";
import { createUpdateService } from "../desktop/lib/update.mjs";
import { desktopHome } from "../desktop/lib/paths.mjs";

const TARGET = "9.9.9";
const OLD_VERSION = "0.38.2-old";
const TOKEN = "design-token-0123456789abcdef";
const darwinOnly = process.platform !== "darwin";

function tempHome() {
	return mkdtempSync(join(tmpdir(), "dsh-desktop-design-"));
}

/** A fake installed app: Info.plist with a version and an executable file. */
function installFakeApp(appPath, version) {
	mkdirSync(join(appPath, "Contents", "MacOS"), { recursive: true });
	writeFileSync(join(appPath, "Contents", "Info.plist"), `<plist><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
	writeFileSync(join(appPath, "Contents", "MacOS", "DSHProviderUsage"), "#!/bin/sh\nexit 0\n");
	return appPath;
}

function bundleVersion(appPath) {
	return /<string>([^<]+)<\/string>/.exec(readFileSync(join(appPath, "Contents", "Info.plist"), "utf8"))[1];
}

/** The published-package stand-in: a tarball with package/package.json and a scripted desktop/cli.mjs. */
function makeTarball(dir, version, installerSource) {
	const root = join(dir, "pkg");
	mkdirSync(join(root, "package", "desktop"), { recursive: true });
	writeFileSync(join(root, "package", "package.json"), JSON.stringify({ name: "dsh-multi-provider-usage", version }));
	writeFileSync(join(root, "package", "desktop", "cli.mjs"), installerSource);
	const tgz = join(dir, "package.tgz");
	execFileSync("/usr/bin/tar", ["-czf", tgz, "-C", root, "package"], { stdio: "ignore" });
	const bytes = readFileSync(tgz);
	return { tgz, bytes, integrity: "sha512-" + createHash("sha512").update(bytes).digest("base64") };
}

/**
 * The installer the tarball carries. It replaces the bundle like the real one
 * does; "ok" also publishes a server record for a live dummy process (the
 * new app's server came up), "broken" publishes nothing, "fail" exits 1
 * before touching the bundle (a failed build).
 */
const FAKE_INSTALLER = [
	'import { mkdirSync, rmSync, writeFileSync } from "node:fs";',
	'import { spawn } from "node:child_process";',
	'import { join } from "node:path";',
	'const mode = process.env.FAKE_INSTALLER_MODE ?? "ok";',
	'if (mode === "fail") { console.error("simulated build failure"); process.exit(1); }',
	'const appPath = process.env.FAKE_APP_PATH;',
	'const home = process.env.FAKE_DESKTOP_HOME;',
	'const version = process.env.FAKE_VERSION;',
	'rmSync(appPath, { recursive: true, force: true });',
	'mkdirSync(join(appPath, "Contents", "MacOS"), { recursive: true });',
	'writeFileSync(join(appPath, "Contents", "Info.plist"), `<plist><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);',
	'writeFileSync(join(appPath, "Contents", "MacOS", "DSHProviderUsage"), "#!/bin/sh\\n");',
	'if (mode === "ok") {',
	'	const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore", detached: true });',
	'	child.unref();',
	'	writeFileSync(join(home, "fake-server.pid"), String(child.pid));',
	'	writeFileSync(join(home, "server.json"), JSON.stringify({ pid: child.pid, port: 4321, version, startedAt: new Date().toISOString() }));',
	'}',
	'process.exit(0);'
].join("\n");

/** A preload module that replaces fetch with a fake npm registry. */
const FAKE_FETCH = [
	'const metadata = JSON.parse(Buffer.from(process.env.FAKE_METADATA_B64, "base64").toString("utf8"));',
	'const mode = process.env.FAKE_FETCH_MODE ?? "tarball";',
	'globalThis.fetch = async (url) => {',
	'	if (String(url).endsWith("/latest")) {',
	'		if (mode === "huge-metadata") {',
	'			let sent = 0;',
	'			return new Response(new ReadableStream({ pull(controller) {',
	'				if (sent >= 300 * 1024) { controller.close(); return; }',
	'				const chunk = new Uint8Array(64 * 1024).fill(32);',
	'				sent += chunk.length; controller.enqueue(chunk);',
	'			} }), { status: 200 });',
	'		}',
	'		return new Response(JSON.stringify(metadata), { status: 200 });',
	'	}',
	'	if (String(url) === metadata.dist.tarball) {',
	'		if (mode === "huge-tarball") {',
	'			let sent = 0;',
	'			return new Response(new ReadableStream({ pull(controller) {',
	'				if (sent >= 21 * 1024 * 1024) { controller.close(); return; }',
	'				const chunk = new Uint8Array(1024 * 1024).fill(7);',
	'				sent += chunk.length; controller.enqueue(chunk);',
	'			} }), { status: 200 });',
	'		}',
	'		return new Response(Buffer.from(process.env.FAKE_TGZ_B64, "base64"), { status: 200 });',
	'	}',
	'	return new Response("not found", { status: 404 });',
	'};'
].join("\n");

/**
 * Run the real runner against the fake registry.
 * @param {{ home: string, appPath: string, integrity?: string | null, version?: string, installerMode?: "ok" | "broken" | "fail", fetchMode?: string, withoutIntegrity?: boolean }} scenario
 */
function runRunner(scenario) {
	const home = scenario.home;
	const desktop = desktopHome({ home, env: {} });
	mkdirSync(join(desktop, "updates"), { recursive: true });
	const work = join(home, "work");
	mkdirSync(work, { recursive: true });
	const { tgz, bytes, integrity } = makeTarball(work, TARGET, FAKE_INSTALLER);
	const preload = join(work, "fake-registry.mjs");
	writeFileSync(preload, FAKE_FETCH);
	// The runner as the server stages it: a standalone copy outside the tree.
	const runner = join(work, "runner-copy.mjs");
	writeFileSync(runner, readFileSync(new URL("../desktop/lib/update-runner.mjs", import.meta.url)));
	const metadata = {
		version: TARGET,
		dist: {
			tarball: `https://registry.npmjs.org/dsh-multi-provider-usage/-/dsh-multi-provider-usage-${TARGET}.tgz`,
			...(scenario.withoutIntegrity ? {} : { integrity: scenario.integrity ?? integrity })
		}
	};
	const logPath = join(desktop, "desktop.log");
	// As the server attaches it: the runner's output goes to desktop.log.
	const logFd = openSync(logPath, "a", 0o600);
	const env = {
		PATH: process.env.PATH,
		HOME: home,
		FAKE_METADATA_B64: Buffer.from(JSON.stringify(metadata)).toString("base64"),
		FAKE_TGZ_B64: bytes.toString("base64"),
		FAKE_INSTALLER_MODE: scenario.installerMode ?? "ok",
		FAKE_FETCH_MODE: scenario.fetchMode ?? "tarball",
		FAKE_APP_PATH: scenario.appPath,
		FAKE_DESKTOP_HOME: desktop,
		FAKE_VERSION: TARGET
	};
	const result = spawnSync(process.execPath, [
		"--import", preload,
		runner,
		"--version", scenario.version ?? TARGET,
		"--app", scenario.appPath,
		"--desktop-home", desktop,
		"--log", logPath,
		"--login", "0",
		"--start-timeout", "1500"
	], { env, encoding: "utf8", timeout: 90000, stdio: ["ignore", logFd, logFd] });
	closeSync(logFd);
	const stateFile = join(desktop, "update-state.json");
	return {
		...result,
		state: existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : null,
		log: existsSync(logPath) ? readFileSync(logPath, "utf8") : "",
		desktop,
		tgz
	};
}

test("the runner installs only once the new app's server is up, then removes the backup", { skip: darwinOnly, timeout: 120000 }, async () => {
	const home = tempHome();
	const appPath = join(home, "Applications", "DSH Provider Usage.app");
	installFakeApp(appPath, OLD_VERSION);
	try {
		const run = runRunner({ home, appPath, installerMode: "ok" });
		assert.equal(run.status, 0, "stdout: " + run.stdout + "\nstderr: " + run.stderr + "\nlog: " + run.log);
		assert.equal(run.state.phase, "installed");
		assert.equal(bundleVersion(appPath), TARGET, "the new bundle is in place");
		assert.equal(existsSync(join(run.desktop, "updates", "backup", `${TARGET}.app`)), false, "the backup goes once the new server answered");
		assert.equal(existsSync(join(run.desktop, "updates", TARGET)), false, "the staged package goes with it");
		assert.match(run.log, /the new server \(version 9\.9\.9\) is up/);
	} finally {
		const pidFile = join(desktopHome({ home, env: {} }), "fake-server.pid");
		if (existsSync(pidFile)) {
			try {
				process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL");
			} catch {
				// Already gone.
			}
		}
		rmSync(home, { recursive: true, force: true });
	}
});

test("a new app that starts no server is rolled back to the previous version", { skip: darwinOnly, timeout: 120000 }, async () => {
	const home = tempHome();
	const appPath = join(home, "Applications", "DSH Provider Usage.app");
	installFakeApp(appPath, OLD_VERSION);
	try {
		const run = runRunner({ home, appPath, installerMode: "broken" });
		assert.equal(run.status, 1);
		assert.equal(run.state.phase, "failed");
		assert.match(run.state.message, /did not start within 1\.5 s; restoring the previous version/);
		assert.equal(bundleVersion(appPath), OLD_VERSION, "the previous bundle was put back, not left replaced by a dead one");
		assert.match(run.log, /rolled back to the previous version/);
		assert.equal(existsSync(join(home, "server.json")), false, "nothing claimed the broken app was up");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("a failed installer leaves the installed app alone and records why", { skip: darwinOnly, timeout: 120000 }, async () => {
	const home = tempHome();
	const appPath = join(home, "Applications", "DSH Provider Usage.app");
	installFakeApp(appPath, OLD_VERSION);
	try {
		const run = runRunner({ home, appPath, installerMode: "fail" });
		assert.equal(run.status, 1);
		assert.equal(run.state.phase, "failed");
		assert.match(run.state.message, /installer exited with 1/);
		assert.equal(bundleVersion(appPath), OLD_VERSION);
		assert.equal(existsSync(join(run.desktop, "updates", "backup", `${TARGET}.app`)), true, "the backup is kept for diagnostics");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the runner refuses a tarball that fails its integrity check before touching the app", { skip: darwinOnly, timeout: 120000 }, async () => {
	const home = tempHome();
	const appPath = join(home, "Applications", "DSH Provider Usage.app");
	installFakeApp(appPath, OLD_VERSION);
	try {
		const run = runRunner({ home, appPath, integrity: "sha512-" + createHash("sha512").update("something else").digest("base64") });
		assert.equal(run.status, 1);
		assert.equal(run.state.phase, "failed");
		assert.match(run.state.message, /integrity check failed/);
		assert.equal(bundleVersion(appPath), OLD_VERSION);
		assert.equal(existsSync(join(run.desktop, "updates", "backup")), false, "nothing was backed up: the app was never in play");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("the runner refuses registry metadata without integrity, with a mismatched version, or oversized", { skip: darwinOnly, timeout: 120000 }, async () => {
	for (const [scenario, expected] of [
		[{ withoutIntegrity: true }, /no sha512 integrity/],
		[{ version: "9.9.8" }, /does not match the requested update/],
		[{ fetchMode: "huge-metadata" }, /metadata is too large/],
		[{ fetchMode: "huge-tarball" }, /tarball is too large/]
	]) {
		const home = tempHome();
		const appPath = join(home, "Applications", "DSH Provider Usage.app");
		installFakeApp(appPath, OLD_VERSION);
		try {
			const run = runRunner({ home, appPath, ...scenario });
			assert.equal(run.status, 1, JSON.stringify(scenario) + " log: " + run.log);
			assert.equal(run.state.phase, "failed");
			assert.match(run.state.message, expected);
			assert.equal(bundleVersion(appPath), OLD_VERSION);
		} finally {
			rmSync(home, { recursive: true, force: true });
		}
	}
});

test("the update route repeats a stale check for a panel that stays open for days", async (t) => {
	const home = tempHome();
	let clock = Date.now();
	let checks = 0;
	const fetchImpl = async () => {
		checks += 1;
		const body = JSON.stringify({ version: "0.0.1", dist: { tarball: "https://registry.npmjs.org/dsh-multi-provider-usage/-/x.tgz", integrity: "sha512-" + createHash("sha512").update("x").digest("base64") } });
		return new Response(body, { status: 200 });
	};
	const instance = createDesktopServer({
		home,
		env: {},
		version: "0.0.1",
		token: TOKEN,
		readers: {},
		now: () => clock,
		update: createUpdateService({ home, env: {}, version: "0.0.1", appPath: join(home, "Applications", "DSH Provider Usage.app"), runtime: null, fetchImpl, now: () => clock, platform: "darwin", buildTools: () => false, loginEnabled: false })
	});
	const { port } = await instance.start({ port: 0 });
	t.after(async () => {
		await instance.stop();
		rmSync(home, { recursive: true, force: true });
	});
	const get = () => new Promise((resolvePromise, rejectPromise) => {
		const request = httpRequest({ host: "127.0.0.1", port, path: "/api/update", headers: { authorization: `Bearer ${TOKEN}`, host: `127.0.0.1:${port}` } }, (response) => {
			let body = "";
			response.setEncoding("utf8");
			response.on("data", (chunk) => { body += chunk; });
			response.on("end", () => resolvePromise(JSON.parse(body)));
		});
		request.on("error", rejectPromise);
		request.end();
	});
	await get();
	assert.equal(checks, 1, "checked at launch");
	await get();
	assert.equal(checks, 1, "the result is trusted for a day, not re-fetched on every poll");
	clock += 25 * 60 * 60 * 1000;
	await get();
	assert.equal(checks, 2, "a day later the next poll checks again");
});

test("the server never writes the bearer token or a stack trace to its log", async (t) => {
	const home = tempHome();
	const lines = [];
	const originalError = console.error;
	console.error = (...parts) => { lines.push(parts.map(String).join(" ")); };
	const instance = createDesktopServer({ home, env: {}, version: "0.0.1", token: TOKEN, readers: {} });
	const errors = [];
	try {
		const { port } = await instance.start({ port: 0 });
		// A request that fails inside the handler, and a few that are refused.
		const issue = (path, headers = {}) => new Promise((resolvePromise) => {
			const all = { authorization: `Bearer ${TOKEN}`, host: `127.0.0.1:${port}`, "x-dsh-desktop": "1", origin: `http://127.0.0.1:${port}`, ...headers };
			for (const [name, value] of Object.entries(all)) {
				if (value === undefined) delete all[name];
			}
			const request = httpRequest({ host: "127.0.0.1", port, path, method: "POST", headers: all }, (response) => {
				response.resume();
				response.on("end", () => resolvePromise(response.statusCode));
			});
			request.on("error", (error) => { errors.push(error); resolvePromise(0); });
			request.end('{"version":"x","confirm":true}');
		});
		await issue("/api/update");
		await issue("/api/settings", { origin: undefined });
		await issue("/api/settings");
	} finally {
		await instance.stop();
		console.error = originalError;
		rmSync(home, { recursive: true, force: true });
	}
	assert.equal(errors.length, 0, "every request was answered");
	assert.equal(lines.some((line) => line.includes(TOKEN)), false, "the token is not logged: " + lines.join("\n"));
	assert.equal(lines.some((line) => /^\s+at /.test(line)), false, "no stack traces in the log");
});

test("state and journal files the desktop writes are private and never world-readable", { skip: darwinOnly }, async () => {
	const home = tempHome();
	try {
		const appPath = join(home, "Applications", "DSH Provider Usage.app");
		installFakeApp(appPath, OLD_VERSION);
		const run = runRunner({ home, appPath, installerMode: "fail" });
		assert.equal(run.state.phase, "failed");
		const desktop = run.desktop;
		for (const name of ["update-state.json", "desktop.log"]) {
			assert.equal(statMode(join(desktop, name)) & 0o077, 0, name + " is private (0600)");
		}
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

function statMode(file) {
	return parseInt(execFileSync("/usr/bin/stat", ["-f", "%Lp", file], { encoding: "utf8" }).trim(), 8);
}
