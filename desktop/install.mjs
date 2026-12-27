// @ts-check
/**
 * Install, uninstall, and inspect the native macOS companion.
 *
 * Installation is deliberately boring: build the bundle, replace the copy in
 * ~/Applications, write a 0600 runtime.json that points at the Node binary,
 * and add a per-user LaunchAgent. The app itself owns the panel and starts the
 * local server, so it stays useful when DSH is not running.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { buildDesktopApp, PACKAGE_DIR, APP_BUNDLE_NAME, BUNDLE_IDENTIFIER } from "./build.mjs";
import { loadDesktopConfig } from "./lib/config.mjs";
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
import { readRuntime, readServerState, writeRuntime } from "./lib/runtime.mjs";

const MIN_NODE_MAJOR = 22;

function sleepSync(milliseconds) {
	const buffer = new SharedArrayBuffer(4);
	Atomics.wait(new Int32Array(buffer), 0, 0, milliseconds);
}

/** @param {string} output */
export function parseNodeVersion(output) {
	const match = /^v?(\d+)\./.exec(String(output).trim());
	return match === null ? null : Number(match[1]);
}

/** True when any of the owner/group/other execute bits is set. @param {number} mode */
export function hasExecutableBit(mode) {
	return (mode & 0o111) !== 0;
}

/** A regular file that carries at least one executable mode bit. @param {string} path */
export function isExecutableFile(path) {
	try {
		const stat = statSync(path);
		return stat.isFile() && hasExecutableBit(stat.mode);
	} catch {
		return false;
	}
}

/** @param {string} path */
function looksLikeElectron(path) {
	return /\.app\/Contents\/MacOS\//.test(path) && !/(^|\/)node(js)?$/.test(path);
}

/**
 * The .app bundle that owns an app-bundled runtime (DSH's Electron binary), or
 * "" for a standalone Node. runtime.json records it so the native shell can
 * trust exactly that bundle instead of all of /Applications.
 * @param {string} nodePath
 */
export function nodeBundleFor(nodePath) {
	const resolved = typeof nodePath === "string" ? nodePath.trim() : "";
	if (!resolved.startsWith("/")) return "";
	const marker = resolved.indexOf(".app/Contents/");
	if (marker <= 0) return "";
	return resolved.slice(0, marker + 4);
}

/**
 * Pick the first candidate that exists, is executable, and reports Node 22+.
 * The hooks make this testable without spawning processes.
 * @param {{ path: string, kind?: "node" | "electron" }[]} candidates
 * @param {{ isExecutable?: (path: string) => boolean, probe?: (path: string, kind: "node" | "electron") => string }} [hooks]
 */
export function pickNodeRuntime(candidates, hooks = {}) {
	const isExecutable = hooks.isExecutable ?? isExecutableFile;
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
			failures.push(candidate.path + " (missing or not executable)");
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

/** `which` prints one path per line (one per PATH hit); only the first is a candidate. @param {string} output */
export function parseWhichOutput(output) {
	return String(output).split("\n").map((line) => line.trim()).find(Boolean) ?? "";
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
	const whichNode = hooks.whichNode ?? ((name) => parseWhichOutput(execFileSync("/usr/bin/which", [name], { encoding: "utf8", env })));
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

/**
 * Executable paths whose processes count as "the app": the standard install
 * location, /Applications, the build output, the runtime.json record, and an
 * explicit extra appPath. Matching is by exact executable path, never by
 * process name, so unrelated processes that merely share the binary name are
 * left alone.
 * @param {{ home?: string, env?: Record<string, string | undefined>, appPath?: string }} [options]
 */
export function appExecutablePaths(options = {}) {
	const home = options.home ?? homedir();
	const env = options.env ?? process.env;
	const candidates = [appInstallPath({ home }), join("/Applications", APP_BUNDLE_NAME), join(PACKAGE_DIR, "desktop", "build", APP_BUNDLE_NAME)];
	const runtime = readRuntime({ home, env });
	if (runtime && typeof runtime.appPath === "string" && runtime.appPath !== "") candidates.push(runtime.appPath);
	if (typeof options.appPath === "string" && options.appPath !== "") candidates.push(options.appPath);
	const paths = new Set();
	for (const appPath of candidates) {
		const executable = appExecutablePath(appPath);
		paths.add(executable);
		try {
			paths.add(realpathSync(executable));
		} catch {
			// Not installed there right now.
		}
	}
	return paths;
}

/** Parse `ps -axo pid=,comm=` output (comm is the full executable path on macOS) into rows. @param {string} output */
export function parseProcessList(output) {
	const rows = [];
	for (const line of String(output).split("\n")) {
		const match = /^\s*(\d+)\s+(\/.*)$/.exec(line);
		if (match !== null) rows.push({ pid: Number(match[1]), path: match[2].trim() });
	}
	return rows;
}

/**
 * Running processes started from one of the app's known executables.
 * @param {{ home?: string, env?: Record<string, string | undefined>, appPath?: string, listProcesses?: () => string }} [options]
 */
export function listAppProcesses(options = {}) {
	const listProcesses = options.listProcesses ?? (() => execFileSync("ps", ["-axo", "pid=,comm="], { encoding: "utf8" }));
	const known = appExecutablePaths(options);
	return parseProcessList(listProcesses()).filter((row) => known.has(row.path));
}

/**
 * Ask every running copy of the app to quit (SIGTERM, then SIGKILL after
 * waitMs) and wait for them to exit. Returns false when nothing was running.
 * The hooks make this testable without signalling real processes.
 * @param {{ home?: string, env?: Record<string, string | undefined>, appPath?: string, waitMs?: number, quiet?: boolean, listProcesses?: (options: { home?: string, env?: Record<string, string | undefined>, appPath?: string }) => { pid: number }[], isAlive?: (pid: number) => boolean, kill?: (pid: number, signal: string) => void, sleep?: (ms: number) => void }} [options]
 */
export function stopRunningApp(options = {}) {
	const waitMs = options.waitMs ?? 4000;
	const listProcesses = options.listProcesses ?? ((scope) => listAppProcesses(scope));
	const isAlive = options.isAlive ?? ((pid) => {
		try {
			process.kill(pid, 0);
			return true;
		} catch (error) {
			// EPERM means the process exists but belongs to another user.
			return Boolean(error && typeof error === "object" && "code" in error && error.code === "EPERM");
		}
	});
	const kill = options.kill ?? ((pid, signal) => process.kill(pid, signal));
	const sleep = options.sleep ?? sleepSync;
	const scope = { home: options.home, env: options.env, appPath: options.appPath };
	// Only ever signal pids that came from the process list; never 0 (process
	// group), 1, or ourselves.
	let pids = listProcesses(scope)
		.map((row) => row.pid)
		.filter((pid) => Number.isInteger(pid) && pid > 1 && pid !== process.pid);
	if (pids.length === 0) return false;
	for (const pid of pids) {
		try {
			kill(pid, "SIGTERM");
		} catch {
			// Already gone.
		}
	}
	const deadline = Date.now() + waitMs;
	while (Date.now() < deadline) {
		pids = pids.filter((pid) => isAlive(pid));
		if (pids.length === 0) return true;
		sleep(100);
	}
	for (const pid of pids) {
		try {
			kill(pid, "SIGKILL");
		} catch {
			// Already gone.
		}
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

/** @param {{ home?: string, env?: Record<string, string | undefined>, isAlive?: (pid: number) => boolean }} [options] */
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
		// The running server's own record (null when it is not running).
		server: readServerState({ home, env, isAlive: options.isAlive }),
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
	const wasRunning = stopRunningApp({ quiet: true, home, appPath });

	const staging = appPath + ".installing";
	const previous = appPath + ".previous";
	rmSync(staging, { recursive: true, force: true });
	rmSync(previous, { recursive: true, force: true });
	try {
		execFileSync("ditto", [built.appPath, staging], { stdio: "pipe" });
		// Re-sign the copied bundle so the code directory matches the final
		// location and resource xattrs survive ditto.
		execFileSync("codesign", ["--force", "--sign", "-", "--timestamp=none", staging], { stdio: "pipe" });
		execFileSync("codesign", ["--verify", "--strict", staging], { stdio: "pipe" });
		// Swap by rename, keeping the previous bundle until the new one is in
		// place: a failure between the two never leaves no app at all.
		if (existsSync(appPath)) renameSync(appPath, previous);
		try {
			renameSync(staging, appPath);
		} catch (error) {
			if (existsSync(previous)) renameSync(previous, appPath);
			throw error;
		}
		rmSync(previous, { recursive: true, force: true });
	} catch (error) {
		rmSync(staging, { recursive: true, force: true });
		// The copy that was stopped for this install is still the installed
		// one when the swap failed before the rename: bring it back.
		if (wasRunning && existsSync(appExecutablePath(appPath))) {
			try {
				execFileSync("open", [appPath], { stdio: "ignore" });
			} catch {
				if (!quiet) console.warn("[desktop] the app was stopped for the install and could not be reopened");
			}
		}
		throw new Error("cannot install the app bundle: " + (error instanceof Error ? error.message : String(error)));
	}

	const version = readBundleVersion(appPath) || built.version;
	const runtime = writeRuntime({
		nodePath: node.nodePath,
		nodeKind: node.nodeKind,
		nodeBundle: nodeBundleFor(node.nodePath),
		serverPath: join(appPath, "Contents", "Resources", "desktop", "server.mjs"),
		packageDir: join(appPath, "Contents", "Resources"),
		appPath,
		version,
		installedAt: new Date().toISOString()
	}, { home, env });

	const login = options.login ?? true;
	const launchAtLogin = login
		? enableLaunchAgent({ home, appPath, logPath: desktopLogPath({ home, env }), env })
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
 * Vet a path that is about to be removed recursively. Refuses the filesystem
 * root, the home directory or any of its ancestors, and anything that is not
 * inside one of the allowed locations. Returns the resolved path.
 * @param {string} target
 * @param {{ home?: string, allowedParents: string[], description?: string }} options
 * @returns {string}
 */
export function assertSafeRemoval(target, options) {
	// Compare real paths: a symlink inside home must not smuggle a removal
	// target outside it (the lexical resolve alone cannot see that).
	const realLocation = (value) => {
		// A target that does not exist yet still needs its existing ancestors
		// resolved (/var is a symlink to /private/var on macOS), so walk up to
		// the nearest existing directory and re-append the missing segments.
		let current = resolve(value);
		const missing = [];
		while (true) {
			try {
				return join(realpathSync(current), ...missing.reverse());
			} catch {
				const parent = dirname(current);
				if (parent === current) return resolve(value);
				missing.push(basename(current));
				current = parent;
			}
		}
	};
	const home = resolve(options.home ?? homedir());
	const homeReal = realLocation(home);
	const description = options.description ?? "path";
	const resolvedTarget = resolve(target);
	const targetReal = realLocation(resolvedTarget);
	if (targetReal === sep || targetReal === homeReal || homeReal.startsWith(targetReal + sep)) {
		throw new Error("refusing to remove " + description + " " + resolvedTarget + ": it is the home directory or one of its ancestors");
	}
	const allowed = (options.allowedParents ?? []).map((parent) => resolve(parent));
	if (allowed.length === 0) throw new Error("refusing to remove " + description + " " + resolvedTarget + ": no allowed location is known");
	const inside = allowed.some((parent) => targetReal.startsWith(realLocation(parent) + sep));
	if (!inside) {
		throw new Error("refusing to remove " + description + " " + resolvedTarget + ": it is not inside " + allowed.join(", "));
	}
	return resolvedTarget;
}

/**
 * Remove the app and login item. Settings and logs are kept unless purge=true.
 * With purge=true the app's preferences and saved window state go too, so a
 * reinstall starts clean. Every removal target is vetted before anything is
 * stopped or deleted.
 * @param {{ home?: string, env?: Record<string, string | undefined>, quiet?: boolean, purge?: boolean, stopApp?: () => boolean, bootout?: () => void, disableLaunchAgent?: (options: { home: string }) => unknown, purgePreferences?: (identifier: string) => void }} [options]
 */
export function uninstallDesktop(options = {}) {
	const home = options.home ?? homedir();
	const env = options.env ?? process.env;
	const quiet = options.quiet ?? false;
	const stopApp = options.stopApp ?? (() => stopRunningApp({ home, quiet: true }));
	const bootout = options.bootout ?? bootoutLaunchAgent;
	const disableAgent = options.disableLaunchAgent ?? ((settings) => disableLaunchAgent(settings));
	const purgePreferences = options.purgePreferences ?? ((identifier) => {
		// `defaults` goes through cfprefsd for the real user; it must never
		// run against a test home (or anyone else's) preferences.
		if (process.platform !== "darwin" || resolve(home) !== resolve(homedir())) return;
		try {
			execFileSync("/usr/bin/defaults", ["delete", identifier], { stdio: "ignore" });
		} catch {
			// No preferences were ever written: the normal case.
		}
	});

	const appPath = appInstallPath({ home });
	if (basename(appPath) !== APP_BUNDLE_NAME) throw new Error("unexpected app path: " + appPath);
	const runtime = readRuntime({ home, env });
	const recordedDirs = runtime && typeof runtime.appPath === "string" && runtime.appPath !== "" ? [dirname(resolve(runtime.appPath))] : [];
	const appTarget = assertSafeRemoval(appPath, { home, description: "app", allowedParents: [join(home, "Applications"), "/Applications", ...recordedDirs] });

	let settingsTarget = null;
	/** @type {{ path: string, description: string }[]} */
	const stateTargets = [];
	if (options.purge) {
		// The settings directory is ~/.dsh-provider-usage or the
		// DSH_PROVIDER_USAGE_HOME override, which must live inside the home
		// directory (or the recorded install location) to be purged.
		const settingsDir = desktopHome({ home, env });
		settingsTarget = assertSafeRemoval(settingsDir, { home, description: "settings", allowedParents: [home, ...recordedDirs] });
		// Being inside home is not enough: `--purge` deletes recursively, so a
		// DSH_PROVIDER_USAGE_HOME pointing at Documents (or any other real
		// directory) must be refused unless it looks like this app's state.
		const isDefault = resolve(settingsDir) === join(resolve(home), ".dsh-provider-usage");
		// Only files this app itself writes count as evidence: `settings.json` and
		// `desktop.log` are too common to justify deleting a whole directory.
		const markers = ["runtime.json", "update-state.json", "glm-auto-redeem.json", "glm-auto-redeem.lock"];
		if (!isDefault && !markers.some((name) => existsSync(join(settingsTarget, name)))) {
			throw new Error("refusing to remove settings " + settingsTarget + ": it does not contain this app's files");
		}
		// Window position and size, folded cards and the panel mode persist in
		// the app's preferences and its saved application state.
		const library = join(home, "Library");
		for (const [relative, description] of [
			["Preferences" + sep + BUNDLE_IDENTIFIER + ".plist", "preferences"],
			["Saved Application State" + sep + BUNDLE_IDENTIFIER + ".savedState", "saved application state"]
		]) {
			const candidate = join(library, relative);
			if (!existsSync(candidate)) continue;
			stateTargets.push({ path: assertSafeRemoval(candidate, { home, description, allowedParents: [library] }), description });
		}
	}

	if (!quiet) console.log("[desktop] stopping app…");
	const appWasInstalled = existsSync(appPath);
	stopApp();
	bootout();
	disableAgent({ home });

	if (settingsTarget !== null && process.platform === "darwin" && resolve(home) === resolve(homedir())) {
		const { keychainId } = loadDesktopConfig({ home, env }).config;
		if (keychainId) {
			// Only the opaque account identifier goes on argv. The application
			// may already have been removed before a later uninstall --purge.
			const result = spawnSync("/usr/bin/security", ["delete-generic-password",
				"-s", "com.dsh.provider-usage.desktop.credentials", "-a", keychainId], { stdio: "ignore" });
			if (result.status !== 0 && result.status !== 44) throw new Error("Cannot remove the Keychain item. Unlock Keychain and retry --purge.");
		}
	}
	rmSync(appTarget, { recursive: true, force: true });
	if (!quiet) console.log("[desktop] removed " + appTarget);

	if (settingsTarget !== null) {
		rmSync(settingsTarget, { recursive: true, force: true });
		if (!quiet) console.log("[desktop] removed " + settingsTarget);
		// The on-disk preference files only mirror cfprefsd's copy: clear that too.
		purgePreferences(BUNDLE_IDENTIFIER);
		for (const target of stateTargets) rmSync(target.path, { recursive: true, force: true });
	} else if (!quiet) {
		console.log("[desktop] kept settings in " + desktopHome({ home, env }) + " (use --purge to remove)");
	}

	return {
		removed: appWasInstalled,
		appPath: appTarget,
		purged: options.purge === true,
		stateRemoved: stateTargets.map((target) => target.path)
	};
}

export { MIN_NODE_MAJOR };
