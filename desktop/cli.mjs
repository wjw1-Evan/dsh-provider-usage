#!/usr/bin/env node
// @ts-check
/**
 * dsh-provider-usage-desktop — install and manage the macOS companion.
 *
 *   install [--no-login] [--no-open] [--json]
 *   uninstall [--purge] [--json]
 *   build [--output path] [--json]
 *   run
 *   status [--json]
 *   login on|off [--json]
 *   open
 *   stop
 *
 * Exit codes: 0 success, 1 failure, 2 a usage error (unknown command, a
 * missing argument). The message is on stderr; with --json it is a JSON
 * object.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { APP_DISPLAY_NAME, buildDesktopApp, PACKAGE_DIR } from "./build.mjs";
import { installDesktop, uninstallDesktop, installStatus, stopRunningApp } from "./install.mjs";
import { disableLaunchAgent, enableLaunchAgent } from "./lib/launch-agent.mjs";
import { appExecutablePath, appInstallPath, desktopLogPath } from "./lib/paths.mjs";

const HELP = [
	"dsh-provider-usage-desktop",
	"",
	"Usage:",
	"  dsh-provider-usage-desktop install [--no-login] [--no-open] [--json]",
	"  dsh-provider-usage-desktop uninstall [--purge] [--json]",
	"  dsh-provider-usage-desktop build [--output <path>] [--json]",
	"  dsh-provider-usage-desktop run",
	"  dsh-provider-usage-desktop status [--json]",
	"  dsh-provider-usage-desktop login on|off [--json]",
	"  dsh-provider-usage-desktop open",
	"  dsh-provider-usage-desktop stop",
	"  dsh-provider-usage-desktop help",
	"  dsh-provider-usage-desktop --version",
	"",
	"The app lives in ~/Applications, floats above the desktop (or normal windows),",
	"and starts at login through a per-user LaunchAgent. Provider credentials are",
	"read from macOS Keychain, legacy desktop.json or the environment; this CLI never prints them."
].join("\n");

/** Flags that may take their value from the following argument. */
const VALUE_FLAGS = new Set(["--output"]);

/** "-x", "--x" and "--x=y" are flags; a bare "-" stays positional. */
function isFlagToken(argument) {
	return typeof argument === "string" && argument.startsWith("-") && argument !== "-";
}

function parseFlags(args) {
	const flags = new Set();
	const values = new Map();
	for (let index = 0; index < args.length; index += 1) {
		const argument = args[index];
		if (!isFlagToken(argument)) continue;
		const equals = argument.indexOf("=");
		if (equals !== -1) {
			values.set(argument.slice(0, equals), argument.slice(equals + 1));
		} else if (index + 1 < args.length && !isFlagToken(args[index + 1]) && VALUE_FLAGS.has(argument)) {
			values.set(argument, args[++index]);
		} else {
			flags.add(argument);
		}
	}
	return { flags, values };
}

/**
 * Split argv into the command word, boolean flags and flag values.
 *
 * Flags may precede the command: `--json status` must run status, not fall
 * back to a silent install. The command is therefore the first argument that
 * is neither a flag nor a consumed flag value, and `-h` is a flag, not an
 * unknown command word.
 */
export function parseArgv(argv) {
	const commandIndex = commandIndexIn(argv);
	const command = commandIndex === -1 ? "install" : argv[commandIndex];
	const rest = commandIndex === -1
		? argv.slice()
		: [...argv.slice(0, commandIndex), ...argv.slice(commandIndex + 1)];
	const { flags, values } = parseFlags(rest);
	return { command, rest, flags, values };
}

function commandIndexIn(argv) {
	for (let index = 0; index < argv.length; index += 1) {
		const argument = argv[index];
		if (!isFlagToken(argument)) return index;
		// `--output <path>` consumes the next token as its value, so a command
		// name after it must not be mistaken for that value's flag.
		if (!argument.includes("=") && VALUE_FLAGS.has(argument)) index += 1;
	}
	return -1;
}

function printStatus(status) {
	const lines = [];
	lines.push(APP_DISPLAY_NAME + (status.version ? " " + status.version : ""));
	lines.push("App:        " + status.appPath + (status.appInstalled ? "" : " (not installed)"));
	if (status.runtime) {
		lines.push("Server:     " + status.runtime.serverPath + " (entry point)");
		lines.push("Node:       " + status.runtime.nodePath + (status.runtime.nodeKind === "electron" ? " (Electron as Node)" : ""));
	} else {
		lines.push("Runtime:    not configured");
	}
	if (status.server && status.server.running) {
		const since = status.server.startedAt ? ", since " + status.server.startedAt : "";
		lines.push("Running:    " + status.server.url + " (pid " + status.server.pid + since + ")");
	} else {
		lines.push("Running:    not running");
	}
	lines.push("Login item: " + (status.launchAtLogin.enabled ? "enabled" : "disabled"));
	lines.push("Settings:   " + status.configPath);
	lines.push("Log:        " + status.logPath);
	console.log(lines.join("\n"));
}

/** A command line the CLI cannot act on; exits with status 2. */
class UsageError extends Error {
	constructor(message) {
		super(message);
		this.name = "UsageError";
	}
}

export async function main(argv) {
	const { command, rest, flags, values } = parseArgv(argv);
	const json = flags.has("--json");

	if (flags.has("--version") || flags.has("-v")) {
		console.log(readPackageVersion());
		return;
	}

	if (flags.has("--help") || flags.has("-h") || command === "help") {
		console.log(HELP);
		return;
	}

	if (command === "install") {
		const result = installDesktop({
			home: homedir(),
			login: !flags.has("--no-login"),
			open: !flags.has("--no-open"),
			quiet: json
		});
		if (json) console.log(JSON.stringify(result, null, 2));
		else {
			console.log("Installed " + result.appPath);
			console.log("Login item: " + (result.launchAtLogin.enabled ? "enabled" : "disabled"));
			console.log("Node: " + result.nodePath);
			console.log("The panel should appear on the desktop; use the menu bar icon to show or hide it.");
		}
		return;
	}

	if (command === "uninstall") {
		const result = uninstallDesktop({ home: homedir(), purge: flags.has("--purge"), quiet: json });
		if (json) console.log(JSON.stringify(result, null, 2));
		else if (result.removed) console.log("Removed " + result.appPath + (result.purged ? " and its settings" : ""));
		else console.log(result.appPath + " was not installed; removed the login item" + (result.purged ? " and the settings" : ""));
		return;
	}

	if (command === "build") {
		const result = buildDesktopApp({ output: values.get("--output"), quiet: json });
		if (json) console.log(JSON.stringify(result, null, 2));
		else console.log("Built " + result.appPath);
		return;
	}

	if (command === "status") {
		const status = installStatus({ home: homedir() });
		if (json) console.log(JSON.stringify(status, null, 2));
		else printStatus(status);
		return;
	}

	if (command === "login") {
		const mode = rest.find((argument) => argument === "on" || argument === "off");
		if (mode === undefined) throw new UsageError("usage: dsh-provider-usage-desktop login on|off");
		const home = homedir();
		const appPath = appInstallPath({ home });
		if (mode === "on") {
			if (!existsSync(appExecutablePath(appPath))) {
				throw new Error("the app is not installed; run dsh-provider-usage-desktop install first");
			}
			enableLaunchAgent({ home, appPath, logPath: desktopLogPath({ home }) });
		} else {
			disableLaunchAgent({ home });
		}
		const status = installStatus({ home });
		if (json) console.log(JSON.stringify({ enabled: status.launchAtLogin.enabled, path: status.launchAtLogin.path }, null, 2));
		else console.log("Login item " + (status.launchAtLogin.enabled ? "enabled" : "disabled") + ": " + status.launchAtLogin.path);
		return;
	}

	if (command === "open") {
		const appPath = appInstallPath({ home: homedir() });
		if (!existsSync(appPath)) throw new Error("the app is not installed; run dsh-provider-usage-desktop install first");
		spawn("open", [appPath], { stdio: "ignore", detached: true }).unref();
		return;
	}

	if (command === "run") {
		if (process.platform !== "darwin") throw new Error("the desktop companion only runs on macOS");
		const built = buildDesktopApp({ quiet: false });
		const runHome = join(built.appPath, "..", ".run-home");
		const child = spawn(built.executablePath, [], {
			stdio: "ignore",
			detached: true,
			env: {
				...process.env,
				DSH_PROVIDER_USAGE_HOME: runHome,
				DSH_PROVIDER_USAGE_DESKTOP: "1"
			}
		});
		child.unref();
		console.log("Running " + built.appPath + " (pid " + child.pid + ")");
		return;
	}

	if (command === "stop") {
		const stopped = stopRunningApp({ quiet: false });
		console.log(stopped ? "Stopped " + APP_DISPLAY_NAME : APP_DISPLAY_NAME + " is not running");
		return;
	}

	throw new UsageError("unknown command: " + command + "\n\n" + HELP);
}

/** The package version, for --version. */
function readPackageVersion() {
	try {
		return JSON.parse(readFileSync(join(PACKAGE_DIR, "package.json"), "utf8")).version ?? "0.0.0";
	} catch {
		return "0.0.0";
	}
}

// Only execute when this file IS the process entry point. A bare import (the
// test suite reads parseArgv from here) used to run main() with the host's
// argv: an empty argv silently ran "install", and on non-macOS that failure
// set process.exitCode = 1 and failed the whole test step with 0 failing
// tests.
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
const invokedDirectly = (() => {
	try {
		const entry = process.argv[1];
		return typeof entry === "string" && entry.length > 0 && realpathSync(entry) === fileURLToPath(import.meta.url);
	} catch {
		return false;
	}
})();
if (invokedDirectly) {
	try {
		await main(process.argv.slice(2));
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		// A script that asked for JSON gets a JSON error too.
		if (process.argv.slice(2).includes("--json")) console.error(JSON.stringify({ error: "command-failed", command: process.argv.slice(2)[0] ?? "install", message }));
		else console.error((error instanceof UsageError ? "" : "[desktop] ") + message);
		// 2 is the conventional status for a usage error (as in git, curl).
		process.exitCode = error instanceof UsageError ? 2 : 1;
	}
}
