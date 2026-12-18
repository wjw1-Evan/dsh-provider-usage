// @ts-check
/**
 * dsh-multi-provider-usage - host half: the reset-card schedule bound to this
 * plugin's config, provider cache, credential chain and profile directory.
 *
 * The schedule itself (lib/glm-auto-redeem.js) is shared with the macOS panel;
 * this file only supplies what is specific to the DSH host, so both surfaces
 * spend cards by the same rules — and through the same journal and lock file,
 * which is what keeps one card from being spent twice (see
 * `glmAutoRedeemSharedDir`).
 */

import { join } from "node:path";
import {
	GLM_AUTO_REDEEM_JOURNAL_FILE,
	createGlmAutoRedeem,
	createGlmAutoRedeemJournal,
	glmAutoRedeemBeforeMs,
	glmAutoRedeemSharedDir
} from "../glm-auto-redeem.js";
import { glmCredentialRefs, makeCredentialResolver } from "./probe.js";
import { providerEnabled } from "./registry.js";
import { readProvider } from "./usage.js";

/**
 * Build the schedule for one apply() call.
 *
 * The inventory is read through the ordinary provider cache (a forced read
 * never serves stale numbers), and the card is spent with the same credential
 * chain the quota read uses. The journal lives in the directory both surfaces
 * share (`~/.dsh-provider-usage/` by default), next to the cross-process lock;
 * the lock is derived from it, so the host and the panel serialize on one file
 * and the "used in the last day" count is the same on both.
 *
 * @param {{
 *   ctx: any,
 *   readConfig: () => Record<string, any>,
 *   providerCache: Map<string, any>,
 *   profileDir: string,
 *   now?: () => number,
 *   sharedDir?: string | null
 * }} deps
 */
export function createHostAutoRedeem({ ctx, readConfig, providerCache, profileDir, now, sharedDir }) {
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
	// `sharedDir: null` keeps the journal in the profile directory (no
	// sharing with the panel, the layout before the lock existed).
	const dir = sharedDir === null
		? (typeof profileDir === "string" && profileDir.trim() !== "" ? profileDir.trim() : null)
		: typeof sharedDir === "string" && sharedDir.trim() !== ""
			? sharedDir.trim()
			: glmAutoRedeemSharedDir();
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
		journal: createGlmAutoRedeemJournal(dir === null ? null : join(dir, GLM_AUTO_REDEEM_JOURNAL_FILE), warn),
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
