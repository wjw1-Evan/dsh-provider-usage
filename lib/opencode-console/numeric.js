// @ts-check
/**
 * The one numeric helper the console readers share: the first finite number
 * out of a vendor payload (numeric strings accepted).
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

/** Pick the first finite number from `values` (numeric strings accepted). */
export function finite(values) {
	for (const value of values) {
		const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
		if (Number.isFinite(number)) return number;
	}
	return null;
}
