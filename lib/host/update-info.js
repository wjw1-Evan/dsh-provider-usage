// @ts-check
/**
 * Where this copy was installed from, and what the widget may offer.
 *
 * DSH's plugin manager can replace a dependency it saved as a registry spec
 * under the package's own name, or as a Git spec pinned to a full commit. A
 * `link:` / `file:` checkout (this repo's development setup) is owned by the
 * checkout instead: `updateBundle` refuses it, so offering that button only
 * produces a failure the user cannot resolve inside DSH. The widget reports
 * the checkout and the restart instead.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isNewerVersion, isPrereleaseVersion, isSameRelease } from "../version.js";

/** The installed package.json; for a link this is the live checkout. */
const PACKAGE_JSON_URL = new URL("../../package.json", import.meta.url);

/** @typedef {"registry" | "git" | "git-unpinned" | "local" | "unknown"} InstallKind */

const LOCAL_PREFIXES = ["link:", "file:", "workspace:", "portal:"];
const GIT_ADDRESS = /^(?:git\+|git:|github:|gitlab:|bitbucket:|gist:|ssh:)/i;
/** An scp-like `git@host:owner/repo` address, which pnpm also treats as Git. */
const SCP_LIKE = /^[^@/:\s]+@[^:/\s]+:/;
const FULL_COMMIT = /^[0-9a-f]{40}$/i;

/** True when the Git spec pins a full commit, optionally with `path:` params. */
function pinnedCommit(spec) {
	const hash = spec.indexOf("#");
	if (hash === -1) return false;
	const parameters = spec.slice(hash + 1).split("&");
	const others = parameters.filter((part) => !part.startsWith("path:"));
	return others.length === 1 && FULL_COMMIT.test(others[0].trim());
}

/**
 * Classify one saved dependency spec the way DSH's manager treats it.
 * @param {unknown} spec
 * @returns {InstallKind}
 */
export function classifyInstallSpec(spec) {
	if (typeof spec !== "string") return "unknown";
	const value = spec.trim();
	if (value === "") return "unknown";
	if (LOCAL_PREFIXES.some((prefix) => value.toLowerCase().startsWith(prefix))) return "local";
	// pnpm also accepts a bare path; a relative or absolute one is local.
	if (/^\.{0,2}\//.test(value) || value.startsWith("~")) return "local";
	if (GIT_ADDRESS.test(value) || SCP_LIKE.test(value)) return pinnedCommit(value) ? "git" : "git-unpinned";
	// A registry spec is a semver range or a dist tag under the package's own
	// name; DSH refuses aliases and other protocols (any ":" in the spec).
	return value.includes(":") ? "unknown" : "registry";
}

/**
 * Read `version` from a package.json URL; "" when unreadable.
 * @param {URL | string} [url]
 */
export function readPackageVersion(url = PACKAGE_JSON_URL) {
	try {
		const pkg = JSON.parse(readFileSync(url, "utf8"));
		return typeof pkg?.version === "string" ? pkg.version : "";
	} catch {
		return "";
	}
}

/**
 * The dependency spec the profile saved for `packageName`, or null.
 * @param {unknown} profileDir
 * @param {string} packageName
 */
export function readProfileInstallSpec(profileDir, packageName) {
	if (typeof profileDir !== "string" || profileDir.trim() === "") return null;
	try {
		const pkg = JSON.parse(readFileSync(join(profileDir.trim(), "package.json"), "utf8"));
		const spec = pkg?.dependencies?.[packageName];
		return typeof spec === "string" ? spec : null;
	} catch {
		return null;
	}
}

/**
 * The canonical update payload for the usage route and the chat command.
 *
 * `current` is the version this running host loaded; `installed` is what the
 * installed package.json says right now (the checkout, for a link install).
 * `managed` is false when DSH's plugin manager cannot replace the copy and
 * null when the install source could not be read (an older host keeps the
 * old flow). `restartRequired` means the checkout already moved ahead of the
 * running host: restarting DSH is the whole fix, not a plugin-manager update.
 *
 * A prerelease `latest` follows the rule every semver range (`^x.y.z`) applies:
 * a release never moves to a prerelease, and a prerelease only moves to a
 * newer prerelease of the same `x.y.z` (or to a release). A `next` tag that
 * was accidentally published as `latest` therefore never offers a release
 * candidate to somebody running a release.
 *
 * @param {{
 *   current?: unknown,
 *   installed?: unknown,
 *   latest?: unknown,
 *   kind?: InstallKind,
 *   enabled?: boolean
 * }} [input]
 */
export function buildUpdateInfo({ current, installed, latest, kind = "unknown", enabled = true } = {}) {
	const loaded = typeof current === "string" && current !== "" ? current : "0.0.0";
	const onDisk = typeof installed === "string" && installed !== "" ? installed : loaded;
	const local = kind === "local";
	const managed = kind === "registry" || kind === "git"
		? true
		: kind === "local" || kind === "git-unpinned"
			? false
			: null;
	const restartRequired = local && isNewerVersion(onDisk, loaded);
	const target = enabled && typeof latest === "string" && latest !== "" ? latest : null;
	const offered = target !== null
		&& (!isPrereleaseVersion(target) || (isPrereleaseVersion(loaded) && isSameRelease(target, loaded)));
	// For a link, a release the checkout already contains is not an update —
	// restarting DSH is the whole fix.
	const available = offered
		&& isNewerVersion(target, loaded)
		&& (!local || isNewerVersion(target, onDisk));
	return {
		current: loaded,
		installed: onDisk,
		available,
		latest: available ? target : null,
		managed,
		restartRequired
	};
}
