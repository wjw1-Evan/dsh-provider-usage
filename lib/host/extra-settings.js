import { withTimeout } from "../providers/common.js";
import { modelRoutes } from "./probe.js";
import { environmentExtras, detectLocalAccounts, EXTRA_KEY_REFS, matchesAccountReference } from "../providers/accounts.js";
import { normalizeExtraAccounts } from "../providers/extra-usage.js";

// Only route credential names belonging to the selected vendor. In particular
// a UI edit must never turn an arbitrary environment variable into a bearer token.
const prefixes = {
	DEEPSEEK: ["DEEPSEEK_"], OPENROUTER: ["OPENROUTER_"], VERCEL: ["VERCEL_", "AI_GATEWAY_"],
	COMMAND_CODE: ["COMMANDCODE_"], OPENCODE_GO: ["OPENCODE_GO_"],
	GLM: ["GLM_", "BIGMODEL_", "ZAI_"], KIMI: ["KIMI_"], MINIMAX: ["MINIMAX_"]
};

export function hostExtras(value) {
	const normalized = normalizeExtraAccounts(value);
	for (const { vendor, ref } of normalized.accounts) {
		const family = vendor.replace(/_(CN|INTL)$/, "");
		if (!matchesAccountReference(vendor, ref) && !prefixes[family].some(prefix => ref.startsWith(prefix))) {
			throw new Error("Credential name must match the selected provider");
		}
	}
	return normalized;
}

// Before startup migration, retain the legacy environment fallback only for an absent list.
export function effectiveExtras(value) {
	if (value == null) return environmentExtras();
	try { return hostExtras(value); }
	catch { return normalizeExtraAccounts(); }
}

// Limit the wait for each independent source. A late discovery result
// must never hold the form or the startup patch open indefinitely.
export const discoveryTimeout = task => withTimeout(task, 3000, "Discovery timed out");

// Opening settings only reports suggestions. Startup handles linking separately.
export async function detectExtras(ctx, env = process.env) {
	const local = discoveryTimeout(detectLocalAccounts(env)).catch(() => ({ codex: false, claude: false }));
	const routes = modelRoutes(ctx);
	const suggest = async ([vendor, refs]) => {
		const suggestions = [];
		const candidates = new Set([...refs, "DSH_QUOTA_" + vendor + "_KEY"]);
		for (const { apiKeyEnv } of routes) {
			if (/^[A-Z][A-Z0-9_]{0,127}$/.test(apiKeyEnv) && prefixes[vendor].some(prefix => apiKeyEnv.startsWith(prefix))) {
				candidates.add(apiKeyEnv);
			}
		}
		for (const ref of candidates) {
			let present = !!env[ref]?.trim();
			try {
				if (!present) present = typeof ctx.credentials.describe === "function"
					? (await ctx.credentials.describe(ref))?.configured === true
					: !!(await ctx.credentials.resolve(ref))?.value?.trim();
			} catch { /* An unavailable provider should not suppress the others. */ }
			if (present) suggestions.push({ vendor, ref });
		}
		return suggestions;
	};
	const groups = await Promise.all(Object.entries(EXTRA_KEY_REFS).map(entry =>
		discoveryTimeout(suggest(entry)).catch(() => [])));
	return { ...await local, suggestions: groups.flat() };
}
