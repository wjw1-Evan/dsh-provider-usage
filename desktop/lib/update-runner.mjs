#!/usr/bin/env node
// @ts-check
/**
 * Detached app-only update runner.
 *
 * The server starts this file as a separate process so it survives the
 * installer stopping the app and its server. It is deliberately self-contained
 * (Node builtins + macOS tools only): the installer deletes the old app bundle,
 * so importing modules from it after that point would fail.
 *
 * "Installed" means the new app's server came up, not merely that the
 * installer exited 0: the runner waits for the server's own record
 * (server.json, written at startup) before it deletes the backup. A bundle
 * that cannot start is replaced by the previous one again.
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const PACKAGE_NAME = "dsh-multi-provider-usage";
const REGISTRY_URL = "https://registry.npmjs.org/dsh-multi-provider-usage/latest";
const MAX_METADATA_BYTES = 256 * 1024;
const MAX_TARBALL_BYTES = 20 * 1024 * 1024;
/** Upper bound for what one tarball may unpack to, checked before extraction. */
const MAX_EXTRACTED_BYTES = 100 * 1024 * 1024;
/** Upper bound on the number of entries in one tarball. */
const MAX_TAR_ENTRIES = 20_000;
const FETCH_TIMEOUT_MS = 10_000;
const TARBALL_TIMEOUT_MS = 60_000;
/** How long the new app's server may take to come up before the runner rolls back. */
const START_CONFIRM_TIMEOUT_MS = 45_000;
const START_CONFIRM_POLL_MS = 500;
const APP_EXECUTABLE = join("Contents", "MacOS", "DSHProviderUsage");

function argValue(name) {
	const index = process.argv.indexOf(name);
	return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : "";
}

const version = argValue("--version").trim();
const rawAppPath = argValue("--app").trim();
const rawDesktopHome = argValue("--desktop-home").trim();
const rawLogPath = argValue("--log").trim();
const rawStartTimeout = argValue("--start-timeout").trim();
const appPath = rawAppPath === "" ? "" : resolve(rawAppPath);
const desktopHome = rawDesktopHome === "" ? "" : resolve(rawDesktopHome);
const logPath = rawLogPath === "" ? "" : resolve(rawLogPath);
const login = argValue("--login") !== "0";
const serverStatePath = join(desktopHome, "server.json");
// The confirmation window; only tests shorten it.
const startConfirmTimeoutMs = rawStartTimeout === "" ? START_CONFIRM_TIMEOUT_MS : Number(rawStartTimeout);

/** A synchronous pause (the runner is a plain script with no event loop to keep alive). */
function sleepSync(milliseconds) {
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version) || !appPath || !desktopHome || !logPath
	|| !Number.isSafeInteger(startConfirmTimeoutMs) || startConfirmTimeoutMs < 100) {
	console.error("[update] invalid runner arguments");
	process.exit(2);
}

const statePath = join(desktopHome, "update-state.json");
const updatesRoot = join(desktopHome, "updates");
const stageRoot = join(updatesRoot, version);
const tarballPath = join(stageRoot, "package.tgz");
const extractRoot = join(stageRoot, "extract");
const backupRoot = join(updatesRoot, "backup");
const backupPath = join(backupRoot, `${version}.app`);
const startedAt = new Date().toISOString();

function log(message) {
	try {
		console.log(`[update] ${message}`);
	} catch {
		// The log fd may be gone; the state journal still records the result.
	}
}

function writeState(phase, extra = {}) {
	mkdirSync(dirname(statePath), { recursive: true, mode: 0o700 });
	const value = {
		phase,
		version,
		startedAt,
		// Read by status() as "still making progress".
		updatedAt: new Date().toISOString(),
		...extra
	};
	// Same discipline as the server's writes: an exclusively created
	// temporary, then a rename over the target (a symlink there is replaced,
	// not followed).
	const temporary = `${statePath}.${process.pid}.${Date.now()}.tmp`;
	const fd = openSync(temporary, "wx", 0o600);
	try {
		writeFileSync(fd, `${JSON.stringify(value, null, 2)}\n`);
	} finally {
		closeSync(fd);
	}
	chmodSync(temporary, 0o600);
	renameSync(temporary, statePath);
}

function isRegistryTarball(value) {
	if (typeof value !== "string") return false;
	let url;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	return url.protocol === "https:"
		&& url.hostname === "registry.npmjs.org"
		&& url.pathname.startsWith("/dsh-multi-provider-usage/-/");
}

function integrityValue(value) {
	if (typeof value !== "string") return "";
	const match = /^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(value.trim());
	return match === null ? "" : match[1];
}

async function fetchMetadata() {
	const response = await fetch(REGISTRY_URL, {
		headers: { Accept: "application/json" },
		redirect: "error",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`registry answered HTTP ${response.status}`);
	// Stream with a cap: a missing or lying content-length must not let an
	// arbitrary body land in memory first.
	const chunks = [];
	let total = 0;
	const reader = response.body?.getReader();
	if (!reader) throw new Error("registry metadata has no body");
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > MAX_METADATA_BYTES) {
			await reader.cancel().catch(() => {});
			throw new Error("registry metadata is too large");
		}
		chunks.push(Buffer.from(value));
	}
	const metadata = JSON.parse(Buffer.concat(chunks, total).toString("utf8"));
	if (!metadata || typeof metadata !== "object" || metadata.version !== version) {
		throw new Error("registry latest version does not match the requested update");
	}
	const dist = metadata.dist && typeof metadata.dist === "object" ? metadata.dist : null;
	if (dist === null || !isRegistryTarball(dist.tarball)) throw new Error("registry tarball URL is not trusted");
	const integrity = integrityValue(dist.integrity);
	if (integrity === "") throw new Error("registry tarball has no sha512 integrity");
	return { tarball: dist.tarball, integrity };
}

async function downloadTarball(url, integrity) {
	const response = await fetch(url, {
		redirect: "error",
		signal: AbortSignal.timeout(TARBALL_TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`tarball answered HTTP ${response.status}`);
	const length = Number(response.headers.get("content-length"));
	if (Number.isFinite(length) && length > MAX_TARBALL_BYTES) throw new Error("tarball is too large");
	// Count while streaming: a missing or lying content-length must not let the
	// whole body land in memory before it is checked.
	const chunks = [];
	let total = 0;
	const reader = response.body?.getReader();
	if (reader === undefined) throw new Error("tarball has no body");
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > MAX_TARBALL_BYTES) {
			await reader.cancel().catch(() => {});
			throw new Error("tarball is too large");
		}
		chunks.push(Buffer.from(value));
	}
	const buffer = Buffer.concat(chunks, total);
	const digest = createHash("sha512").update(buffer).digest("base64");
	if (digest !== integrity) throw new Error("tarball integrity check failed");
	mkdirSync(stageRoot, { recursive: true, mode: 0o700 });
	writeFileSync(tarballPath, buffer, { mode: 0o600 });
	chmodSync(tarballPath, 0o600);
}

function validateTar() {
	const names = execFileSync("/usr/bin/tar", ["-tzf", tarballPath], {
		encoding: "utf8",
		maxBuffer: 8 * 1024 * 1024
	}).split("\n").filter(Boolean);
	for (const name of names) {
		if (name.startsWith("/") || name.split("/").includes("..") || !(name === "package" || name.startsWith("package/"))) {
			throw new Error(`tarball entry is outside package/: ${name}`);
		}
	}
	const verbose = execFileSync("/usr/bin/tar", ["-tvzf", tarballPath], {
		encoding: "utf8",
		maxBuffer: 8 * 1024 * 1024
	}).split("\n").filter(Boolean);
	let extracted = 0;
	let entries = 0;
	for (const line of verbose) {
		const type = line[0];
		if (type === "l" || type === "h" || type === "c" || type === "b" || type === "p") {
			throw new Error("tarball contains a link or special file");
		}
		const size = Number(line.trim().split(/\s+/)[4]);
		if (!Number.isSafeInteger(size) || size < 0) throw new Error("tarball entry has no readable size");
		entries += 1;
		extracted += size;
		if (entries > MAX_TAR_ENTRIES) throw new Error("tarball has too many entries");
		if (extracted > MAX_EXTRACTED_BYTES) throw new Error("tarball expands to too much data");
	}
}

function extractTar() {
	rmSync(extractRoot, { recursive: true, force: true });
	mkdirSync(extractRoot, { recursive: true, mode: 0o700 });
	execFileSync("/usr/bin/tar", ["-xzf", tarballPath, "-C", extractRoot], {
		stdio: ["ignore", "ignore", "pipe"]
	});
}

function validatePackage() {
	const packageJson = join(extractRoot, "package", "package.json");
	const parsed = JSON.parse(readFileSync(packageJson, "utf8"));
	if (parsed.name !== PACKAGE_NAME || parsed.version !== version) {
		throw new Error("downloaded package does not match the requested name/version");
	}
	const installer = join(extractRoot, "package", "desktop", "cli.mjs");
	if (!existsSync(installer)) throw new Error("downloaded package has no desktop installer");
	return installer;
}

function backupApp() {
	if (!existsSync(appPath)) return false;
	mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
	rmSync(backupPath, { recursive: true, force: true });
	execFileSync("/usr/bin/ditto", [appPath, backupPath], { stdio: "ignore" });
	return existsSync(backupPath);
}

/** True when a process started from the installed executable is running. */
function appIsRunning() {
	return appPids().length > 0;
}

/** Pids of processes started from the installed executable (never anyone else's). */
function appPids() {
	try {
		const output = execFileSync("/bin/ps", ["-axo", "pid=,comm="], { encoding: "utf8" });
		const executable = appPath + "/" + APP_EXECUTABLE;
		return output.split("\n")
			.map((line) => /^\s*(\d+)\s+(\/.*)$/.exec(line))
			.filter((match) => match !== null && match[2].trim() === executable)
			.map((match) => Number(match[1]))
			.filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== process.pid);
	} catch {
		return [];
	}
}

/** Stop a running copy (its shell may be up while its server is not): SIGTERM, then SIGKILL. */
function stopApp() {
	const pids = appPids();
	for (const pid of pids) {
		try {
			process.kill(pid, "SIGTERM");
		} catch {
			// Already gone.
		}
	}
	const deadline = Date.now() + 4000;
	while (Date.now() < deadline && appPids().length > 0) {
		sleepSync(100);
	}
	for (const pid of appPids()) {
		try {
			process.kill(pid, "SIGKILL");
		} catch {
			// Already gone.
		}
	}
}

/**
 * The new bundle starts no server: put the previous version back. The old
 * bundle was backed up before the installer ran, so the user is never left
 * without a working app because a release turned out to be broken.
 */
function rollbackToBackup() {
	stopApp();
	if (!existsSync(backupPath)) {
		log("no backup to roll back to; leaving the installed bundle in place");
		return;
	}
	try {
		rmSync(appPath, { recursive: true, force: true });
		execFileSync("/usr/bin/ditto", [backupPath, appPath], { stdio: "ignore" });
		log("rolled back to the previous version");
		openApp(appPath);
	} catch (error) {
		log(`could not roll back: ${error instanceof Error ? error.message : String(error)}`);
	}
}

/** Thrown when the installed app's server never came up; triggers a rollback. */
class StartNotConfirmedError extends Error {
	constructor(message) {
		super(message);
		this.name = "StartNotConfirmedError";
	}
}

/**
 * Wait for the new app's server to publish its record. A record counts only
 * when it names the target version and its pid is alive: the previous app's
 * record names the old version, and a record left by a killed server has
 * no live pid, so neither passes for the new server.
 */
async function confirmNewServer() {
	const deadline = Date.now() + startConfirmTimeoutMs;
	while (Date.now() < deadline) {
		if (newServerStarted()) return true;
		await new Promise((resolvePromise) => setTimeout(resolvePromise, START_CONFIRM_POLL_MS));
	}
	return newServerStarted();
}

function newServerStarted() {
	try {
		const state = JSON.parse(readFileSync(serverStatePath, "utf8"));
		if (state.version !== version || !Number.isInteger(state.pid)) return false;
		process.kill(state.pid, 0);
		return true;
	} catch {
		return false;
	}
}

function openApp(path) {
	// `open` on a running app reveals its panel (and steals focus); after a
	// failed build the old app was never stopped, so leave it alone.
	if (appIsRunning()) {
		log("the app is already running; not reopening it");
		return;
	}
	try {
		execFileSync("/usr/bin/open", [path], { stdio: "ignore" });
	} catch (error) {
		log(`could not open ${path}: ${error instanceof Error ? error.message : String(error)}`);
	}
}

function restoreOldApp() {
	const executable = join(appPath, APP_EXECUTABLE);
	if (existsSync(executable)) {
		openApp(appPath);
		return;
	}
	if (existsSync(backupPath)) {
		try {
			rmSync(appPath, { recursive: true, force: true });
			execFileSync("/usr/bin/ditto", [backupPath, appPath], { stdio: "ignore" });
			openApp(appPath);
			log("restored the previous app bundle");
			return;
		} catch (error) {
			log(`could not restore the previous app: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	log("no app bundle is available to reopen");
}

function runInstaller(installer) {
	const args = [installer, "install"];
	if (!login) args.push("--no-login");
	return new Promise((resolvePromise, rejectPromise) => {
		const child = spawn(process.execPath, args, {
			cwd: dirname(installer),
			env: process.env,
			stdio: ["ignore", "inherit", "inherit"]
		});
		child.once("error", rejectPromise);
		child.once("exit", (code, signal) => {
			resolvePromise({ code: typeof code === "number" ? code : 1, signal: signal ?? "" });
		});
	});
}

async function main() {
	writeState("downloading");
	log(`updating to ${version}`);
	const metadata = await fetchMetadata();
	writeState("verifying");
	await downloadTarball(metadata.tarball, metadata.integrity);
	validateTar();
	writeState("extracting");
	extractTar();
	const installer = validatePackage();
	const backedUp = backupApp();
	log(backedUp ? "backed up the current app" : "no current app bundle to back up");
	writeState("installing");
	const result = await runInstaller(installer);
	if (result.code !== 0) {
		throw new Error(`installer exited with ${result.code}${result.signal === "" ? "" : ` (${result.signal})`}`);
	}
	if (!(await confirmNewServer())) {
		throw new StartNotConfirmedError(`the new app did not start within ${startConfirmTimeoutMs / 1000} s; restoring the previous version`);
	}
	writeState("installed", { finishedAt: new Date().toISOString() });
	log(`update installed; the new server (version ${version}) is up`);
	try {
		rmSync(backupPath, { recursive: true, force: true });
		rmSync(stageRoot, { recursive: true, force: true });
	} catch {
		// Temporary files are safe to leave behind.
	}
}

main().then(() => {
	process.exit(0);
}).catch((error) => {
	const message = error instanceof Error ? error.message : String(error);
	log(`update failed: ${message}`);
	try {
		writeState("failed", { finishedAt: new Date().toISOString(), message });
	} catch {
		// The journal is best effort.
	}
	if (error instanceof StartNotConfirmedError) rollbackToBackup();
	else restoreOldApp();
	process.exit(1);
});
