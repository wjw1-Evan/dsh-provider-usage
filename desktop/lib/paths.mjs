// @ts-check
/**
 * File-system locations used by the macOS desktop companion.
 *
 * All paths are derived from an explicit `home` (and `env`) so tests can use
 * a temporary directory instead of the real profile, and so the installer and
 * the server agree on one location.
 */

import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

export const DESKTOP_HOME_NAME = ".dsh-provider-usage";
// Stable on-disk name. The visible name is localized from InfoPlist.strings
// ("DSH Quota" / "DSH 额度"), while this path keeps the login item and the
// updater pointed at the same copy across releases.
export const APP_BUNDLE_NAME = "DSH Provider Usage.app";
export const APP_EXECUTABLE_NAME = "DSHProviderUsage";
export const LAUNCH_AGENT_LABEL = "com.dsh.provider-usage.desktop";

/** Read a non-empty string from an environment-like object. */
function envString(env, key) {
	const value = env?.[key];
	return typeof value === "string" ? value.trim() : "";
}

/** The user's home directory, with an override for tests. */
export function homeDirectory(home = homedir()) {
	return home;
}

/**
 * Root for desktop state (desktop.json, runtime.json, desktop.log).
 * `DSH_PROVIDER_USAGE_HOME` may point somewhere else, which is useful for a
 * portable install; a relative override is resolved against `home`.
 */
export function desktopHome({ home = homedir(), env = process.env } = {}) {
	const override = envString(env, "DSH_PROVIDER_USAGE_HOME");
	if (override !== "") {
		// The Swift shell expands a leading "~/" before using the value, so Node
		// must do the same or the two halves of the app would use different
		// directories for runtime.json and desktop.json.
		const expanded = override === "~"
			? home
			: override.startsWith("~/") ? join(home, override.slice(2)) : override;
		if (isAbsolute(expanded)) return expanded;
		// A relative override is appended to the home directory, but never with a
		// traversal segment (the Swift shell refuses those and falls back too).
		if (expanded.split("/").includes("..") || expanded.includes("\\")) return join(home, DESKTOP_HOME_NAME);
		return resolve(home, expanded);
	}
	return join(home, DESKTOP_HOME_NAME);
}

export function desktopConfigPath(options = {}) {
	return join(desktopHome(options), "desktop.json");
}

export function desktopRuntimePath(options = {}) {
	return join(desktopHome(options), "runtime.json");
}

/**
 * The running server's own record (pid, port, version, start time; never
 * the token). Written at startup and removed on a clean stop, it lets the
 * CLI and the update runner tell whether the app's server is up.
 */
export function serverStatePath(options = {}) {
	return join(desktopHome(options), "server.json");
}

export function desktopLogPath(options = {}) {
	return join(desktopHome(options), "desktop.log");
}

/** Where the reset-card schedule records the cards it used (0600). */
export function glmAutoRedeemJournalPath(options = {}) {
	return join(desktopHome(options), "glm-auto-redeem.json");
}

/** Login item plist under the real (or injected) home. */
export function launchAgentPath({ home = homedir() } = {}) {
	return join(home, "Library", "LaunchAgents", `${LAUNCH_AGENT_LABEL}.plist`);
}

/** Where install.mjs copies the built app. */
export function appInstallPath({ home = homedir() } = {}) {
	return join(home, "Applications", APP_BUNDLE_NAME);
}

/** The executable inside an app bundle. */
export function appExecutablePath(appPath) {
	return join(appPath, "Contents", "MacOS", APP_EXECUTABLE_NAME);
}
