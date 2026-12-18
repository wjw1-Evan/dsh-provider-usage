// @ts-check
/**
 * runtime.json links the installed app to the plugin checkout it was built
 * from: the Node executable to spawn, the server entry point, and the package
 * directory. The installer writes it; the Swift shell reads it.
 *
 * server.json is the running server's own record (see paths.mjs).
 */

import { readFileSync } from "node:fs";
import { desktopRuntimePath, serverStatePath } from "./paths.mjs";
import { writePrivateFileSync } from "./atomic-write.mjs";

/** @param {unknown} value */
function text(value) {
	return typeof value === "string" ? value.trim() : "";
}

/**
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function readRuntime(options = {}) {
	const file = desktopRuntimePath(options);
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return null;
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
	const nodePath = text(parsed.nodePath);
	const serverPath = text(parsed.serverPath);
	const packageDir = text(parsed.packageDir);
	if (nodePath === "" || serverPath === "" || packageDir === "") return null;
	return {
		nodePath,
		nodeKind: parsed.nodeKind === "electron" ? "electron" : "node",
		// The .app bundle that owns nodePath when the installer fell back to an
		// app-bundled runtime (DSH's own Electron binary). Older runtime.json
		// files have no such field; the shell then derives it from nodePath.
		nodeBundle: text(parsed.nodeBundle),
		serverPath,
		packageDir,
		appPath: text(parsed.appPath),
		version: text(parsed.version),
		installedAt: text(parsed.installedAt)
	};
}

/**
 * @param {{ nodePath: string, nodeKind?: string, serverPath: string, packageDir: string, appPath?: string, version?: string, installedAt?: string }} runtime
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function writeRuntime(runtime, options = {}) {
	const file = desktopRuntimePath(options);
	const value = {
		nodePath: runtime.nodePath,
		nodeKind: runtime.nodeKind === "electron" ? "electron" : "node",
		nodeBundle: text(runtime.nodeBundle),
		serverPath: runtime.serverPath,
		packageDir: runtime.packageDir,
		appPath: runtime.appPath ?? "",
		version: runtime.version ?? "",
		installedAt: runtime.installedAt ?? new Date().toISOString()
	};
	// Atomic and 0600; a symlink at runtime.json is replaced, not written through.
	writePrivateFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
	return value;
}

/**
 * The record the running server wrote at startup, or null when there is
 * none. `running` is a liveness check of the recorded pid, so a record left
 * behind by a killed server never reads as a running one.
 * @param {{ home?: string, env?: NodeJS.ProcessEnv, isAlive?: (pid: number) => boolean }} [options]
 */
export function readServerState(options = {}) {
	const file = serverStatePath(options);
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return null;
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
	const pid = Number.isInteger(parsed.pid) ? parsed.pid : 0;
	const port = Number.isInteger(parsed.port) ? parsed.port : 0;
	if (pid <= 0 || port <= 0) return null;
	const isAlive = options.isAlive ?? ((candidate) => {
		try {
			process.kill(candidate, 0);
			return true;
		} catch {
			return false;
		}
	});
	return {
		file,
		pid,
		port,
		url: `http://127.0.0.1:${port}`,
		version: text(parsed.version),
		appPath: text(parsed.appPath),
		startedAt: text(parsed.startedAt),
		running: isAlive(pid)
	};
}
