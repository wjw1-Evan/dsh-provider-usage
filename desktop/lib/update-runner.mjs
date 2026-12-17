#!/usr/bin/env node
// @ts-check
/**
 * Detached app-only update runner.
 *
 * The server starts this file as a separate process so it survives the
 * installer stopping the app and its server. It is deliberately self-contained
 * (Node builtins + macOS tools only): the installer deletes the old app bundle,
 * so importing modules from it after that point would fail.
 */

import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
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
const APP_EXECUTABLE = join("Contents", "MacOS", "DSHProviderUsage");

function argValue(name) {
	const index = process.argv.indexOf(name);
	return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : "";
}

const version = argValue("--version").trim();
const rawAppPath = argValue("--app").trim();
const rawDesktopHome = argValue("--desktop-home").trim();
const rawLogPath = argValue("--log").trim();
const appPath = rawAppPath === "" ? "" : resolve(rawAppPath);
const desktopHome = rawDesktopHome === "" ? "" : resolve(rawDesktopHome);
const logPath = rawLogPath === "" ? "" : resolve(rawLogPath);
const login = argValue("--login") !== "0";

if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version) || !appPath || !desktopHome || !logPath) {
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
		updatedAt: new Date().toISOString(),
		...extra
	};
	const temporary = `${statePath}.${process.pid}.${Date.now()}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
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
	const text = await response.text();
	if (Buffer.byteLength(text) > MAX_METADATA_BYTES) throw new Error("registry metadata is too large");
	const metadata = JSON.parse(text);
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

function openApp(path) {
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
	writeState("installed", { finishedAt: new Date().toISOString() });
	log("update installed");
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
	restoreOldApp();
	process.exit(1);
});
