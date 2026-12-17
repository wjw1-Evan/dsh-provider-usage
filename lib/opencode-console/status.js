// @ts-check
/**
 * The non-network detection report behind the settings page: whether a
 * console grant was found, where it came from and whether it expired.
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

import { resolveOpencodeConsoleCredentials } from "./credentials.js";
import { expiryMs } from "./store.js";

/**
 * Non-network detection report for the settings page.
 * @returns {Promise<{ enabled: boolean, configured: boolean, source: string | null, orgId: string | null, error: string | null, reason: string | null, expired: boolean }>}
 */
export async function opencodeConsoleStatus(input) {
	const { config, resolveCredential } = input;
	const enabled = config.enabled !== false;
	if (!enabled) return { enabled: false, configured: false, source: null, orgId: null, error: null, reason: null, expired: false };
	try {
		const resolved = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
		const credential = resolved.credentials[0] ?? null;
		if (credential === null) {
			return {
				enabled: true,
				configured: false,
				source: null,
				orgId: typeof config.orgId === "string" && config.orgId.trim() !== "" ? config.orgId.trim() : null,
				error: null,
				reason: resolved.apiKey === null ? null : "api-key",
				expired: false
			};
		}
		// The usage and balance reads try every discovered credential in turn,
		// so the report only says "expired" when none of them can still work.
		const now = Date.now();
		const expired = resolved.credentials.every((candidate) => {
			const at = expiryMs(candidate.expires);
			return at !== null && at <= now;
		});
		return {
			enabled: true,
			configured: true,
			source: credential.source,
			orgId: credential.orgId || (typeof config.orgId === "string" && config.orgId.trim() !== "" ? config.orgId.trim() : null),
			error: null,
			reason: expired ? "expired" : null,
			expired
		};
	} catch (error) {
		return {
			enabled: true,
			configured: false,
			source: null,
			orgId: null,
			error: error instanceof Error ? error.message : String(error),
			reason: null,
			expired: false
		};
	}
}
