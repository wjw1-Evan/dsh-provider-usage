/**
 * Tiny scalar helpers shared by the failover submodules.
 *
 * Deliberately dependency-free (no Node built-ins, no DSH imports) so any
 * sibling can use them without creating an import cycle.
 */

export function finiteNumber(value, fallback, min, max) {
	const number = typeof value === "number" && Number.isFinite(value) ? value : fallback;
	return Math.min(max, Math.max(min, number));
}

export function booleanOr(value, fallback) {
	return typeof value === "boolean" ? value : fallback;
}
