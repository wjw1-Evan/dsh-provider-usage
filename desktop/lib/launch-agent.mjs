// @ts-check
/**
 * Login-item management.
 *
 * The app is not signed with a Developer ID yet, so SMAppService's
 * "register at login" path is not reliable. A per-user LaunchAgent with
 * RunAtLoad is the smallest thing that works for an ad-hoc-signed app:
 * launchd starts the app executable at login, and the app itself stays in the
 * menu bar.
 */

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { writePrivateFileSync } from "./atomic-write.mjs";
import { APP_EXECUTABLE_NAME, appExecutablePath, appInstallPath, desktopLogPath, launchAgentPath, LAUNCH_AGENT_LABEL } from "./paths.mjs";

/** Escape text for an XML text node / attribute. */
export function escapeXml(value) {
	return String(value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

/**
 * Build the LaunchAgent plist. Keeping this a pure function makes it easy to
 * test without touching launchd.
 * @param {{ appPath: string, logPath: string, label?: string, env?: Record<string, string | undefined> }} input
 */
export function buildLaunchAgentPlist({ appPath, logPath, label = LAUNCH_AGENT_LABEL, env = {} }) {
	const executable = appExecutablePath(appPath);
	// launchd's own stdio must not share the app's rotating desktop.log: the
	// shell writes every line there itself, so sharing duplicates each line,
	// and a rotation leaves launchd writing to the renamed inode.
	const launchLogPath = join(dirname(logPath), "desktop-launchd.log");
	// launchd does not inherit the shell environment, so a relocated settings
	// directory (or a pinned Node) must be written into the plist itself.
	const environment = {
		PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
		DSH_PROVIDER_USAGE_DESKTOP: "1",
		...(typeof env.DSH_PROVIDER_USAGE_HOME === "string" && env.DSH_PROVIDER_USAGE_HOME !== ""
			? { DSH_PROVIDER_USAGE_HOME: env.DSH_PROVIDER_USAGE_HOME }
			: {}),
		...(typeof env.DSH_PROVIDER_USAGE_NODE === "string" && env.DSH_PROVIDER_USAGE_NODE !== ""
			? { DSH_PROVIDER_USAGE_NODE: env.DSH_PROVIDER_USAGE_NODE }
			: {})
	};
	const environmentXml = Object.entries(environment)
		.map(([key, value]) => `\t\t<key>${escapeXml(key)}</key>\n\t\t<string>${escapeXml(value)}</string>`)
		.join("\n");
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>${escapeXml(label)}</string>
	<key>ProgramArguments</key>
	<array>
		<string>${escapeXml(executable)}</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<false/>
	<key>LimitLoadToSessionType</key>
	<string>Aqua</string>
	<key>StandardOutPath</key>
	<string>${escapeXml(launchLogPath)}</string>
	<key>StandardErrorPath</key>
	<string>${escapeXml(launchLogPath)}</string>
	<key>WorkingDirectory</key>
	<string>${escapeXml(join(appPath, "Contents", "MacOS"))}</string>
	<key>EnvironmentVariables</key>
	<dict>
${environmentXml}
	</dict>
</dict>
</plist>
`;
}

function statusFor({ home = process.env.HOME } = {}) {
	const path = launchAgentPath({ home });
	const appPath = appInstallPath({ home });
	const executable = appExecutablePath(appPath);
	return {
		enabled: existsSync(path),
		path,
		appPath,
		appInstalled: existsSync(appPath),
		executable,
		executableExists: existsSync(executable)
	};
}

/**
 * Best-effort launchctl call. Only the installed app's own server talks to
 * launchd (the shell marks it with DSH_PROVIDER_USAGE_DESKTOP=1); tests, the
 * CLI and a plain `node server.mjs` only ever write the plist, which takes
 * effect at the next login.
 * @param {string[]} args
 * @returns {boolean} whether launchctl accepted the request
 */
function launchctl(args) {
	if (process.platform !== "darwin" || process.env.DSH_PROVIDER_USAGE_DESKTOP !== "1") return false;
	try {
		execFileSync("launchctl", args, { stdio: "pipe" });
		return true;
	} catch {
		return false;
	}
}

/** Enable the login item: write the plist and, from the app, load it now. */
export function enableLaunchAgent({ home = process.env.HOME, appPath = appInstallPath({ home }), logPath = desktopLogPath({ home, env: process.env }), env = process.env } = {}) {
	const path = launchAgentPath({ home });
	mkdirSync(dirname(logPath), { recursive: true, mode: 0o700 });
	const plist = buildLaunchAgentPlist({ appPath, logPath, env });
	// Atomic and 0600: launchd never reads a half-written plist, and a symlink
	// at the plist path is replaced rather than written through.
	writePrivateFileSync(path, plist);
	// Already loaded (the plist merely changed) fails with "Bootstrap failed";
	// the next login still picks up the new file, so the error is ignored.
	launchctl(["bootstrap", `gui/${process.getuid()}`, path]);
	return statusFor({ home });
}

/** Disable the login item: unload it now (from the app), then remove its plist. */
export function disableLaunchAgent({ home = process.env.HOME } = {}) {
	const path = launchAgentPath({ home });
	// Never boot out the job that is running us: when the panel was started by
	// the login item, `bootout` terminates the app (and the request that asked
	// for the change may never answer). Removing the plist is enough to stop it
	// at the next login; the loaded job simply ends with this session.
	if (process.env.DSH_PROVIDER_USAGE_DESKTOP !== "1") {
		launchctl(["bootout", `gui/${process.getuid()}`, path]);
	}
	rmSync(path, { force: true });
	return statusFor({ home });
}

/** Read the current login-item state (no launchctl side effects). */
export function launchAgentStatus({ home = process.env.HOME, appPath = appInstallPath({ home }) } = {}) {
	const status = statusFor({ home });
	return { ...status, appPath, appInstalled: existsSync(appPath), executable: appExecutablePath(appPath), executableExists: existsSync(appExecutablePath(appPath)) };
}

/** Expose the generated plist for diagnostics/tests. */
export function readLaunchAgent({ home = process.env.HOME } = {}) {
	const path = launchAgentPath({ home });
	try {
		return { path, text: readFileSync(path, "utf8") };
	} catch {
		return { path, text: null };
	}
}

export { APP_EXECUTABLE_NAME };
