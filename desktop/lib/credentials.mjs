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

export function environmentCredential(env, ref) {
	const value = typeof env?.[ref] === "string" ? env[ref].trim() : "";
	return value.length <= 16384 && !/[\x00-\x1f\x7f]/.test(value) ? value : "";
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

	// A newly exported, higher-ranked variable must never take precedence
	// over a saved key under a different documented name for the same vendor.
	const find = refs => {
		const valid = Array.isArray(refs) ? refs.filter(isCredentialRefName) : [];
		for (const ref of valid) {
			if (!Object.hasOwn(safeOverrides, ref)) continue;
			const value = safeOverrides[ref];
			if (typeof value === "string" && value !== "") return { ref, value, source: "override" };
		}
		for (const ref of valid) {
			const value = environmentCredential(env, ref);
			if (value) return { ref, value, source: "env" };
		}
		return null;
	};
	const resolve = async refs => find(refs);

	/** Report presence without exposing the value. */
	resolve.describe = (refs) => {
		const hit = find(refs);
		if (hit) return { configured: true, ref: hit.ref, source: hit.source };
		return { configured: false, ref: null, source: null };
	};
	return resolve;
}
