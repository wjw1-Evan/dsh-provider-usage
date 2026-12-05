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
 */

/** Parse `v1.2.3` / `1.2.3` into numeric parts; returns null when unusable. */
export function parseVersion(value) {
	const text = String(value ?? "").trim().replace(/^v/i, "").split("-")[0];
	if (text === "") return null;
	const parts = text.split(".").map((part) => Number(part));
	if (parts.length === 0 || parts.some((part) => !Number.isSafeInteger(part) || part < 0)) return null;
	while (parts.length < 3) parts.push(0);
	return parts.slice(0, 3);
}

/** True when `latest` is a strictly higher semver than `current`. */
export function isNewerVersion(latest, current) {
	const a = parseVersion(latest);
	const b = parseVersion(current);
	if (a === null || b === null) return false;
	for (let index = 0; index < 3; index += 1) {
		if (a[index] !== b[index]) return a[index] > b[index];
	}
	return false;
}
