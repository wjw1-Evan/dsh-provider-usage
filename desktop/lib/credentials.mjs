// @ts-check
/**
 * Resolve provider credentials for the standalone desktop companion.
 *
 * This surface targets Macs that do not run DSH, so there is no DSH host and
 * no DSH credential store: a reference resolves from the `credentials`
 * overrides in ~/.dsh-provider-usage/desktop.json first, then from the app
 * process environment.
 *
 * A login item is started by launchd and does not inherit the shell
 * environment, so `credentials` is the reliable source for keys that must be
 * available at login.
 *
 * This module never returns the store as a whole: callers get one resolved
 * value by reference, and the API only ever sees "configured: true".
 */

import { isCredentialRefName } from "../../lib/util.js";

function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Build the resolver passed to the provider adapters.
 *
 * Precedence: desktop.json overrides, then the process environment.
 *
 * @param {{ env?: NodeJS.ProcessEnv, overrides?: Record<string, string> }} [options]
 */
export function createCredentialResolver({ env = process.env, overrides = {} } = {}) {
	const safeOverrides = isRecord(overrides) ? overrides : {};

	const lookup = (ref) => {
		if (!isCredentialRefName(ref)) return null;
		if (Object.prototype.hasOwnProperty.call(safeOverrides, ref)) {
			const value = safeOverrides[ref];
			if (typeof value === "string" && value !== "") return { ref, value, source: "override" };
		}
		const fromEnv = env?.[ref];
		if (typeof fromEnv === "string" && fromEnv !== "") return { ref, value: fromEnv, source: "env" };
		return null;
	};

	/**
	 * @param {string[]} refs
	 * @returns {Promise<{ ref: string, value: string, source: string } | null>}
	 */
	const resolve = async (refs) => {
		for (const ref of Array.isArray(refs) ? refs : []) {
			const hit = lookup(ref);
			if (hit !== null) return hit;
		}
		return null;
	};

	/** Report presence without exposing the value. */
	resolve.describe = (refs) => {
		for (const ref of Array.isArray(refs) ? refs : []) {
			const hit = lookup(ref);
			if (hit !== null) return { configured: true, ref: hit.ref, source: hit.source };
		}
		return { configured: false, ref: null, source: null };
	};

	return resolve;
}
