// @ts-check
/**
 * Semver helpers for the read-only update hint.
 *
 * The plugin no longer installs its own updates: DSH's plugin manager and the
 * plugin market own the profile's package.json and pnpm-lock.yaml, so writing
 * those files from inside the plugin only caused conflicts (version ping-pong,
 * `unexpected-package` rollbacks, stale module graphs). The host side now only
 * compares the npm registry version against the running one and lets the
 * widget and the command point at a newer release.
 *
 * The precedence rules are semver 2.0.0's, the same ones DSH's plugin manager
 * applies with the `semver` package before it agrees to `updateBundle`: a
 * prerelease sorts below its own release (`1.0.0-rc.1 < 1.0.0`), numeric
 * prerelease identifiers sort below alphanumeric ones and compare numerically,
 * and build metadata (`+…`) carries no precedence. The parser stays a little
 * more forgiving than `semver.valid` about the core (`1.2` and a leading `v`
 * are accepted) because the running version comes from a package.json the
 * user may have edited by hand.
 */

/** One prerelease or build identifier: digits, letters and hyphens only. */
const IDENTIFIER = /^[0-9A-Za-z-]+$/;
/** A numeric core part; leading zeros are tolerated (npm never emits them). */
const NUMERIC = /^\d+$/;

/**
 * Parse `v1.2.3` / `1.2.3-rc.1+build.5` into comparable parts.
 *
 * The result is `[major, minor, patch]` followed by the dot-separated
 * prerelease identifiers, numeric ones as numbers (`1.2.3-rc.1` parses to
 * `[1, 2, 3, "rc", 1]`), so a plain release keeps the three-number shape the
 * widget and the desktop updater always consumed. Build metadata is validated
 * and then dropped: `1.2.3+build.5` parses to `[1, 2, 3]`.
 *
 * @param {unknown} value
 * @returns {Array<number | string> | null} null when the text is not a version.
 */
export function parseVersion(value) {
	if (value === null || value === undefined) return null;
	const text = String(value).trim().replace(/^v/i, "");
	if (text === "") return null;
	// Build metadata first: everything after the first "+" belongs to it.
	const plus = text.indexOf("+");
	const core = plus === -1 ? text : text.slice(0, plus);
	if (plus !== -1 && !text.slice(plus + 1).split(".").every((identifier) => IDENTIFIER.test(identifier))) return null;
	// The prerelease is everything after the first hyphen of what is left.
	const hyphen = core.indexOf("-");
	const head = hyphen === -1 ? core : core.slice(0, hyphen);
	const prerelease = hyphen === -1 ? "" : core.slice(hyphen + 1);
	if (hyphen !== -1 && prerelease === "") return null;
	const parts = [];
	for (const part of head.split(".")) {
		if (!NUMERIC.test(part)) return null;
		const number = Number(part);
		if (!Number.isSafeInteger(number)) return null;
		parts.push(number);
	}
	while (parts.length < 3) parts.push(0);
	const parsed = parts.slice(0, 3);
	if (hyphen === -1) return parsed;
	for (const identifier of prerelease.split(".")) {
		if (!IDENTIFIER.test(identifier)) return null;
		parsed.push(NUMERIC.test(identifier) ? Number(identifier) : identifier);
	}
	return parsed;
}

/**
 * Semver precedence of two versions.
 * @param {unknown} latest
 * @param {unknown} current
 * @returns {number | null} negative, zero or positive when both parse; null otherwise.
 */
export function compareVersions(latest, current) {
	const a = parseVersion(latest);
	const b = parseVersion(current);
	if (a === null || b === null) return null;
	for (let index = 0; index < 3; index += 1) {
		if (a[index] !== b[index]) return /** @type {number} */ (a[index]) - /** @type {number} */ (b[index]);
	}
	const preA = a.length > 3;
	const preB = b.length > 3;
	// A release ranks above its own prereleases.
	if (!preA || !preB) return preA === preB ? 0 : preA ? -1 : 1;
	for (let index = 3; ; index += 1) {
		const left = a[index];
		const right = b[index];
		if (left === undefined && right === undefined) return 0;
		// A larger set of fields ranks higher when every earlier one is equal.
		if (left === undefined) return -1;
		if (right === undefined) return 1;
		if (left === right) continue;
		// Numeric identifiers always rank below alphanumeric ones.
		if (typeof left === "number" && typeof right === "number") return left - right;
		if (typeof left === "number") return -1;
		if (typeof right === "number") return 1;
		return left < right ? -1 : 1;
	}
}

/** True when `latest` is a strictly higher semver than `current`. */
export function isNewerVersion(latest, current) {
	return compareVersions(latest, current) > 0;
}

/** True when the text is a version carrying a prerelease segment (`1.2.3-rc.1`). */
export function isPrereleaseVersion(value) {
	const parsed = parseVersion(value);
	return parsed !== null && parsed.length > 3;
}

/**
 * Whether `latest` and `current` name the same release: equal major, minor
 * and patch, whatever their prerelease or build segments are.
 * @param {unknown} latest
 * @param {unknown} current
 */
export function isSameRelease(latest, current) {
	const a = parseVersion(latest);
	const b = parseVersion(current);
	if (a === null || b === null) return false;
	return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}
