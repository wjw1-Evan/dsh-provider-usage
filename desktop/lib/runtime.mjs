// @ts-check
/**
 * runtime.json links the installed app to the plugin checkout it was built
 * from: the Node executable to spawn, the server entry point, and the package
 * directory. The installer writes it; the Swift shell reads it.
 */

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { desktopRuntimePath } from "./paths.mjs";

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
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
	chmodSync(file, 0o600);
	return value;
}
