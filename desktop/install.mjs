// @ts-check
/**
 * Install, uninstall, and inspect the native macOS companion.
 *
 * Installation is deliberately boring: build the bundle, replace the copy in
 * ~/Applications, write a 0600 runtime.json that points at the Node binary,
 * and add a per-user LaunchAgent. The app itself owns the panel and starts the
 * local server, so it stays useful when DSH is not running.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { buildDesktopApp, PACKAGE_DIR, APP_BUNDLE_NAME, APP_EXECUTABLE_NAME } from "./build.mjs";
import { disableLaunchAgent, enableLaunchAgent, launchAgentStatus } from "./lib/launch-agent.mjs";
import {
	appExecutablePath,
	appInstallPath,
	desktopConfigPath,
	desktopHome,
	desktopLogPath,
	desktopRuntimePath,
	LAUNCH_AGENT_LABEL
} from "./lib/paths.mjs";
import { readRuntime, writeRuntime } from "./lib/runtime.mjs";

const MIN_NODE_MAJOR = 18;

function sleepSync(milliseconds) {
	const buffer = new SharedArrayBuffer(4);
	Atomics.wait(new Int32Array(buffer), 0, 0, milliseconds);
}

/** @param {string} output */
export function parseNodeVersion(output) {
	const match = /^v?(\d+)\./.exec(String(output).trim());
	return match === null ? null : Number(match[1]);
}

/** @param {string} path */
function looksLikeElectron(path) {
	return /\.app\/Contents\/MacOS\//.test(path) && !/(^|\/)node(js)?$/.test(path);
}

/**
 * Pick the first candidate that exists, is executable, and reports Node 18+.
 * The hooks make this testable without spawning processes.
 * @param {{ path: string, kind?: "node" | "electron" }[]} candidates
 * @param {{ isExecutable?: (path: string) => boolean, probe?: (path: string, kind: "node" | "electron") => string }} [hooks]
 */
export function pickNodeRuntime(candidates, hooks = {}) {
	const isExecutable = hooks.isExecutable ?? ((path) => {
		try {
			return statSync(path).isFile();
		} catch {
			return false;
		}
	});
	const probe = hooks.probe ?? ((path, kind) => execFileSync(path, ["--version"], {
		encoding: "utf8",
		env: { ...process.env, ...(kind === "electron" ? { ELECTRON_RUN_AS_NODE: "1" } : {}) }
	}));
	const seen = new Set();
	const failures = [];
	for (const candidate of candidates) {
		if (!candidate || typeof candidate.path !== "string" || candidate.path === "") continue;
		if (seen.has(candidate.path)) continue;
		seen.add(candidate.path);
		if (!isExecutable(candidate.path)) {
			failures.push(candidate.path + " (missing)");
			continue;
		}
		const kind = candidate.kind === "electron" ? "electron" : "node";
		let output;
		try {
			output = probe(candidate.path, kind);
		} catch (error) {
			failures.push(candidate.path + " (cannot run: " + (error instanceof Error ? error.message : String(error)) + ")");
			continue;
		}
		const major = parseNodeVersion(output);
		if (major === null || major < MIN_NODE_MAJOR) {
			failures.push(candidate.path + " (Node " + String(output).trim() + ", need " + MIN_NODE_MAJOR + "+)");
			continue;
		}
		return { nodePath: candidate.path, nodeKind: kind, nodeMajor: major, nodeVersion: String(output).trim() };
	}
	throw new Error("Node.js " + MIN_NODE_MAJOR + "+ was not found. Tried: " + (failures.length === 0 ? "no candidates" : failures.join("; ")));
}

/**
 * Resolve the Node executable used by the installed app. Prefer a standalone
 * Node so the companion keeps working when DSH is moved or removed; DSH's
 * bundled Electron binary is the last resort (it can run as Node).
 * @param {{ env?: Record<string, string | undefined>, execPath?: string, electron?: boolean, candidates?: { path: string, kind?: "node" | "electron" }[], hooks?: Parameters<typeof pickNodeRuntime>[1] & { whichNode?: (name: string) => string } }} [options]
 */
export function resolveNodeRuntime(options = {}) {
	const env = options.env ?? process.env;
	const execPath = options.execPath ?? process.execPath;
	const electron = options.electron ?? Boolean(process.versions.electron);
	const hooks = options.hooks ?? {};
	if (Array.isArray(options.candidates)) {
		return pickNodeRuntime(options.candidates, hooks);
	}
	const candidates = [];
	if (env.DSH_PROVIDER_USAGE_NODE) {
		candidates.push({ path: env.DSH_PROVIDER_USAGE_NODE, kind: looksLikeElectron(env.DSH_PROVIDER_USAGE_NODE) ? "electron" : "node" });
	}
	const whichNode = hooks.whichNode ?? ((name) => execFileSync("/usr/bin/which", [name], { encoding: "utf8", env }).trim());
	try {
		const which = whichNode("node");
		if (which !== "") candidates.push({ path: which, kind: "node" });
	} catch {
		// No PATH node; the explicit candidates below may still work.
	}
	candidates.push({ path: "/opt/homebrew/bin/node", kind: "node" });
	candidates.push({ path: "/usr/local/bin/node", kind: "node" });
	candidates.push({ path: "/usr/bin/node", kind: "node" });
	if (env.DSH_NODE_EXECUTABLE) {
		candidates.push({ path: env.DSH_NODE_EXECUTABLE, kind: looksLikeElectron(env.DSH_NODE_EXECUTABLE) || env.ELECTRON_RUN_AS_NODE === "1" ? "electron" : "node" });
	}
	candidates.push({ path: execPath, kind: electron ? "electron" : "node" });
	return pickNodeRuntime(candidates, hooks);
}

/** @param {string} appPath */
export function readBundleVersion(appPath) {
	try {
		const plist = readFileSync(join(appPath, "Contents", "Info.plist"), "utf8");
		const match = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
		return match === null ? "" : match[1];
	} catch {
		return "";
	}
}

function isAppRunning() {
	try {
		execFileSync("pgrep", ["-x", APP_EXECUTABLE_NAME], { stdio: "ignore" });
		return true;
	} catch {
		return false;
	}
}

/** Ask an already-running copy to quit, then wait briefly. */
export function stopRunningApp(options = {}) {
	const waitMs = options.waitMs ?? 4000;
	const quiet = options.quiet ?? true;
	if (!isAppRunning()) return false;
	try {
		execFileSync("killall", ["-TERM", APP_EXECUTABLE_NAME], { stdio: quiet ? "ignore" : "inherit" });
	} catch {
		// Already gone.
	}
	const deadline = Date.now() + waitMs;
	while (Date.now() < deadline) {
		if (!isAppRunning()) return true;
		sleepSync(100);
	}
	try {
		execFileSync("killall", ["-KILL", APP_EXECUTABLE_NAME], { stdio: "ignore" });
	} catch {
		// Already gone.
	}
	return true;
}

function bootoutLaunchAgent() {
	try {
		const uid = typeof process.getuid === "function" ? process.getuid() : "";
		execFileSync("launchctl", ["bootout", "gui/" + uid + "/" + LAUNCH_AGENT_LABEL], { stdio: "ignore" });
	} catch {
		// The agent was never bootstrapped, which is the normal case.
	}
}

/** @param {{ home?: string, env?: Record<string, string | undefined> }} [options] */
export function installStatus(options = {}) {
	const home = options.home ?? homedir();
	const env = options.env ?? process.env;
	const appPath = appInstallPath({ home });
	const executablePath = appExecutablePath(appPath);
	const runtime = readRuntime({ home, env });
	const login = launchAgentStatus({ home, appPath });
	return {
		appPath,
		appInstalled: existsSync(join(appPath, "Contents", "Info.plist")),
		executablePath,
		executableExists: existsSync(executablePath),
		version: readBundleVersion(appPath) || runtime?.version || "",
		runtimePath: desktopRuntimePath({ home, env }),
		runtime,
		configPath: desktopConfigPath({ home, env }),
		logPath: desktopLogPath({ home, env }),
		launchAtLogin: login,
		home
	};
}

/**
 * Build and install the companion app.
 * @param {{ home?: string, env?: Record<string, string | undefined>, quiet?: boolean, login?: boolean, open?: boolean, appPath?: string }} [options]
 */
export function installDesktop(options = {}) {
	if (process.platform !== "darwin") {
		throw new Error("The desktop companion can only be installed on macOS.");
	}
	const home = options.home ?? homedir();
	const env = options.env ?? process.env;
	const quiet = options.quiet ?? false;
	const appPath = resolve(options.appPath ?? appInstallPath({ home }));
	if (!appPath.endsWith(".app")) throw new Error("appPath must end in .app");
	const appDir = dirname(appPath);
	if (basename(appPath) !== APP_BUNDLE_NAME) {
		// A custom name is allowed, but refuse obvious mistakes like installing
		// over an unrelated application.
		if (!options.appPath) throw new Error("unexpected install path: " + appPath);
	}

	if (!quiet) console.log("[desktop] building native app…");
	const built = buildDesktopApp({ root: PACKAGE_DIR, quiet });
	if (!quiet) console.log("[desktop] build ready: " + built.appPath);

	if (!quiet) console.log("[desktop] resolving Node.js…");
	const node = resolveNodeRuntime({ env, electron: Boolean(process.versions.electron) });
	if (!quiet) console.log("[desktop] using " + node.nodePath + " (" + node.nodeVersion + ")");

	mkdirSync(appDir, { recursive: true });
	if (!quiet) console.log("[desktop] stopping running copy…");
	stopRunningApp({ quiet: true });

	const staging = appPath + ".installing";
	rmSync(staging, { recursive: true, force: true });
	try {
		execFileSync("ditto", [built.appPath, staging], { stdio: "pipe" });
		// Re-sign the copied bundle so the code directory matches the final
		// location and resource xattrs survive ditto.
		execFileSync("codesign", ["--force", "--sign", "-", "--timestamp=none", staging], { stdio: "pipe" });
		execFileSync("codesign", ["--verify", "--strict", staging], { stdio: "pipe" });
		rmSync(appPath, { recursive: true, force: true });
		renameSync(staging, appPath);
	} catch (error) {
		rmSync(staging, { recursive: true, force: true });
		throw new Error("cannot install the app bundle: " + (error instanceof Error ? error.message : String(error)));
	}

	const version = readBundleVersion(appPath) || built.version;
	const runtime = writeRuntime({
		nodePath: node.nodePath,
		nodeKind: node.nodeKind,
		serverPath: join(appPath, "Contents", "Resources", "desktop", "server.mjs"),
		packageDir: join(appPath, "Contents", "Resources"),
		appPath,
		version,
		installedAt: new Date().toISOString()
	}, { home, env });

	const login = options.login ?? true;
	const launchAtLogin = login
		? enableLaunchAgent({ home, appPath, logPath: desktopLogPath({ home, env }) })
		: disableLaunchAgent({ home });
	if (!quiet) console.log("[desktop] " + (login ? "login item enabled" : "login item disabled"));

	let opened = false;
	if (options.open ?? true) {
		let lastError = null;
		// LaunchServices can briefly reject the freshly replaced bundle while
		// it re-registers the new copy. A short retry avoids a broken install
		// that only needs a second `open`.
		for (let attempt = 0; attempt < 3 && !opened; attempt += 1) {
			try {
				execFileSync("open", [appPath], { stdio: "ignore" });
				opened = true;
			} catch (error) {
				lastError = error;
				if (attempt < 2) sleepSync(500);
			}
		}
		if (!opened && !quiet) console.warn("[desktop] installed, but could not open the app: " + (lastError instanceof Error ? lastError.message : String(lastError)));
	}

	return {
		installed: true,
		appPath,
		executablePath: appExecutablePath(appPath),
		version,
		nodePath: node.nodePath,
		nodeKind: node.nodeKind,
		runtime,
		launchAtLogin,
		opened
	};
}

/**
 * Remove the app and login item. Settings and logs are kept unless purge=true.
 * @param {{ home?: string, env?: Record<string, string | undefined>, quiet?: boolean, purge?: boolean }} [options]
 */
export function uninstallDesktop(options = {}) {
	const home = options.home ?? homedir();
	const env = options.env ?? process.env;
	const quiet = options.quiet ?? false;
	const appPath = appInstallPath({ home });
	if (basename(appPath) !== APP_BUNDLE_NAME) throw new Error("unexpected app path: " + appPath);

	if (!quiet) console.log("[desktop] stopping app…");
	stopRunningApp({ quiet: true });
	bootoutLaunchAgent();
	disableLaunchAgent({ home });

	rmSync(appPath, { recursive: true, force: true });
	if (!quiet) console.log("[desktop] removed " + appPath);

	if (options.purge) {
		const settingsDir = desktopHome({ home, env });
		if (basename(settingsDir) !== ".dsh-provider-usage") throw new Error("unexpected settings path: " + settingsDir);
		rmSync(settingsDir, { recursive: true, force: true });
		if (!quiet) console.log("[desktop] removed " + settingsDir);
	} else if (!quiet) {
		console.log("[desktop] kept settings in " + desktopHome({ home, env }) + " (use --purge to remove)");
	}

	return { removed: true, appPath, purged: options.purge === true };
}

export { MIN_NODE_MAJOR };
