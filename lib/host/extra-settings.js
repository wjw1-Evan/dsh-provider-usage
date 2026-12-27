import { environmentExtras } from "../providers/accounts.js";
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
		const canonical = "DSH_QUOTA_" + vendor + "_KEY";
		const family = vendor.replace(/_(CN|INTL)$/, "");
		const extraRef = ref === canonical || (ref.startsWith(canonical + "_")
			&& /^[A-Z0-9][A-Z0-9_]{0,31}$/.test(ref.slice(canonical.length + 1)));
		if (!extraRef && !prefixes[family].some(prefix => ref.startsWith(prefix))) {
			throw new Error("Credential name must match the selected provider");
		}
	}
	return normalized;
}

// Missing means a pre-1.1 configuration. Saving an explicit empty account list
// must suppress legacy environment discovery even after restarting the host.
export function effectiveExtras(value) {
	if (value == null) return environmentExtras();
	try { return hostExtras(value); }
	catch { return normalizeExtraAccounts(); }
}
