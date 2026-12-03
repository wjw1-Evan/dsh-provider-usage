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
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildDesktopApp } from "./build.mjs";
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
	"",
	"The app lives in ~/Applications, floats above the desktop (or normal windows),",
	"and starts at login through a per-user LaunchAgent. Provider credentials are",
	"read from the DSH credential store; this CLI never prints them."
].join("\n");

function parseFlags(args) {
	const flags = new Set();
	const values = new Map();
	for (let index = 0; index < args.length; index += 1) {
		const argument = args[index];
		if (!argument.startsWith("--")) continue;
		const equals = argument.indexOf("=");
		if (equals !== -1) {
			values.set(argument.slice(0, equals), argument.slice(equals + 1));
		} else if (index + 1 < args.length && !args[index + 1].startsWith("--") && ["--output"].includes(argument)) {
			values.set(argument, args[++index]);
		} else {
			flags.add(argument);
		}
	}
	return { flags, values };
}

function printStatus(status) {
	const lines = [];
	lines.push("DSH Provider Usage" + (status.version ? " " + status.version : ""));
	lines.push("App:        " + status.appPath + (status.appInstalled ? "" : " (not installed)"));
	if (status.runtime) {
		lines.push("Server:     " + status.runtime.serverPath);
		lines.push("Node:       " + status.runtime.nodePath + (status.runtime.nodeKind === "electron" ? " (Electron as Node)" : ""));
	} else {
		lines.push("Runtime:    not configured");
	}
	lines.push("Login item: " + (status.launchAtLogin.enabled ? "enabled" : "disabled"));
	lines.push("Settings:   " + status.configPath);
	lines.push("Log:        " + status.logPath);
	console.log(lines.join("\n"));
}

async function main(argv) {
	const command = argv[0] && !argv[0].startsWith("--") ? argv[0] : "install";
	const rest = command === argv[0] ? argv.slice(1) : argv;
	const { flags, values } = parseFlags(rest);
	const json = flags.has("--json");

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
		else console.log("Removed " + result.appPath + (result.purged ? " and its settings" : ""));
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
		if (mode === undefined) throw new Error("usage: dsh-provider-usage-desktop login on|off");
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
		console.log(stopped ? "Stopped DSH Provider Usage" : "DSH Provider Usage is not running");
		return;
	}

	throw new Error("unknown command: " + command + "\n\n" + HELP);
}

try {
	await main(process.argv.slice(2));
} catch (error) {
	console.error("[desktop] " + (error instanceof Error ? error.message : String(error)));
	process.exitCode = 1;
}
