// @ts-check
/**
 * dsh-multi-provider-usage - host half: the reset-card schedule bound to this
 * plugin's config, provider cache, credential chain and profile directory.
 *
 * The schedule itself (lib/glm-auto-redeem.js) is shared with the macOS panel;
 * this file only supplies what is specific to the DSH host, so both surfaces
 * spend cards by the same rules.
 */

import { join } from "node:path";
import { createGlmAutoRedeem, createGlmAutoRedeemJournal, GLM_AUTO_REDEEM_JOURNAL_FILE, glmAutoRedeemBeforeMs } from "../glm-auto-redeem.js";
import { glmCredentialRefs, makeCredentialResolver } from "./probe.js";
import { providerEnabled } from "./registry.js";
import { readProvider } from "./usage.js";

/**
 * Build the schedule for one apply() call.
 *
 * The inventory is read through the ordinary provider cache (a forced read
 * never serves stale numbers), and the card is spent with the same credential
 * chain the quota read uses. The journal lives next to the profile's
 * failover-health file; without a profile directory it is kept in memory only.
 *
 * @param {{
 *   ctx: any,
 *   readConfig: () => Record<string, any>,
 *   providerCache: Map<string, any>,
 *   profileDir: string,
 *   now?: () => number
 * }} deps
 */
export function createHostAutoRedeem({ ctx, readConfig, providerCache, profileDir, now }) {
	const warn = (message) => {
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: reset-card auto-use: ${message}`);
		} catch {
			// logging is best-effort
		}
	};
	const settings = () => {
		const config = readConfig();
		const lead = glmAutoRedeemBeforeMs(config.glmResetAutoUseBefore);
		return {
			enabled: config.glmResetAutoUse === true,
			glmEnabled: providerEnabled("glm", config),
			beforeMs: lead.ms,
			beforeKey: lead.key
		};
	};
	return createGlmAutoRedeem({
		getConfig: settings,
		readSnapshot: async (force) => {
			const config = readConfig();
			if (!providerEnabled("glm", config)) return null;
			return readProvider("glm", readConfig, ctx, force === true, providerCache, config);
		},
		// What the widget's own polling left in the cache; it costs no request.
		peek: () => providerCache.get("glm")?.value ?? null,
		resolveToken: async () => {
			const credential = await makeCredentialResolver(ctx)(glmCredentialRefs(ctx, readConfig()));
			return credential === null ? null : credential;
		},
		journal: createGlmAutoRedeemJournal(
			typeof profileDir === "string" && profileDir.trim() !== "" ? join(profileDir.trim(), GLM_AUTO_REDEEM_JOURNAL_FILE) : null,
			warn
		),
		logger: {
			info: (message) => {
				try {
					ctx.logger?.info?.(`dsh-multi-provider-usage: ${message}`);
				} catch {
					// logging is best-effort
				}
			},
			warn
		},
		now
	});
}
