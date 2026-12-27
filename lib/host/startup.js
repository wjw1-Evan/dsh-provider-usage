import { PROVIDER_IDS } from "../providers.js";
import { accountFamily, environmentExtras, EXTRA_KEY_REFS } from "../providers/accounts.js";
import { hostExtras } from "./extra-settings.js";
import { normalizePrimaryAccounts } from "./normalize.js";
import { makeConfigReader, makeCredentialResolver, modelRoutes } from "./probe.js";

const fields = { "command-code": "commandCode", "opencode-go": "opencodeGo" };
const models = {
	deepseek: ["api.deepseek.com", /^deepseek(?:-|$)/, /^DEEPSEEK_/],
	"opencode-go": ["opencode.ai", /^opencode-go(?:-|$)/, /^OPENCODE_GO_/],
	"command-code": ["api.commandcode.ai", /^command-?code(?:-|$)/, /^COMMANDCODE_/],
	openrouter: ["openrouter.ai", /^openrouter(?:-|$)/, /^OPENROUTER_/],
	vercel: ["ai-gateway.vercel.sh", /^(?:vercel|ai-gateway)(?:-|$)/, /^(?:AI_GATEWAY|VERCEL_AI_GATEWAY)_/]
};

// Only use a vendor-specific reference on a matching model route. Never
// import a custom model endpoint or read a literal model key.
function modelRefs(routes, family) {
	const [host, idPattern, prefix] = models[family];
	return routes.filter(({ id, baseURL, apiKeyEnv }) => {
		if (!/^[A-Z][A-Z0-9_]{0,127}$/.test(apiKeyEnv) || !prefix.test(apiKeyEnv)) return false;
		if (!baseURL) return idPattern.test(id.toLowerCase());
		try {
			const url = new URL(baseURL);
			return url.origin === "https://" + host && (family !== "opencode-go" || /^\/inference\/go(?:\/|$)/.test(url.pathname));
		} catch { return false; }
	}).map(route => route.apiKeyEnv);
}

// Build a single append-only patch from the same revision we will commit.
// A disabled row, detached login or explicitly configured reader owns its
// entire family, including both regions.
export async function startupPatch(ctx, descriptor, config, detectProvider, env = process.env) {
	const value = descriptor.value ?? {};
	const primary = normalizePrimaryAccounts(value.primaryAccounts ?? config.primaryAccounts);
	const saved = value.extraAccounts ?? config.extraAccounts;
	const legacy = environmentExtras(env);
	const extra = hostExtras(saved ?? { ...legacy, accounts: [] });
	const seen = new Set([...(value.ignoredProviders ?? []), ...primary.map(row => row.id), ...extra.accounts.map(row => accountFamily(row.vendor))]);
	const defaults = makeConfigReader(ctx, {})();
	const routes = modelRoutes(ctx);
	const resolve = makeCredentialResolver(ctx);
	const patch = {};
	for (const id of PROVIDER_IDS) {
		const field = fields[id] ?? id;
		if (seen.has(id)) continue;
		if (["Enabled", "ApiKeyEnv", "Region", "BaseUrl", "Source", "AuthFile"].some(suffix => {
			const key = field + suffix;
			return config[key] !== defaults[key] || Object.hasOwn(descriptor.user ?? {}, key);
		}) || (id === "glm" && config.glmResetAutoUse)) {
			seen.add(id);
			continue;
		}
		const info = await detectProvider(id, config).catch(() => null);
		if (!info) continue;
		if (!info.configured && !info.console?.configured) {
			if (!models[id]) continue;
			const credential = await resolve(modelRefs(routes, id));
			if (!credential) continue;
			patch[field + "ApiKeyEnv"] = credential.ref;
		}
		primary.push({ id, alias: "", removed: false });
		patch.primaryAccounts = primary;
		seen.add(id);
	}
	const add = row => {
		const id = accountFamily(row.vendor);
		if (seen.has(id) || extra.accounts.length >= 16) return;
		extra.accounts.push(row);
		patch.extraAccounts = extra;
		seen.add(id);
	};
	for (const [vendor, refs] of Object.entries(EXTRA_KEY_REFS)) {
		const id = accountFamily(vendor);
		if (seen.has(id)) continue;
		for (const ref of [...refs, ...modelRefs(routes, id), "DSH_QUOTA_" + vendor + "_KEY"]) {
			if (!env[ref]?.trim() && !await resolve([ref])) continue;
			add({ vendor, alias: "", ref, enabled: true });
			break;
		}
	}
	for (const row of legacy.accounts) add(row);
	// A missing list falls back to all legacy keys in the old reader. Avoid
	// resurrecting a disabled primary via that path.
	if (saved == null && legacy.accounts.length && !patch.extraAccounts) patch.extraAccounts = extra;
	return patch;
}
