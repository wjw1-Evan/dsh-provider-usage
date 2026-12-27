import { regionalCandidates } from "./extra-discovery.js";
import { PROVIDER_IDS } from "../providers.js";
import { acceptsAccountKey, accountFamily, environmentExtras, EXTRA_KEY_REFS } from "../providers/accounts.js";
import { discoveryTimeout, hostExtras } from "./extra-settings.js";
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
	// Run independent lookups concurrently, but merge only finished results
	// in registry order. A late lookup can never mutate the submitted patch.
	const primaryCandidate = async id => {
		const field = fields[id] ?? id;
		if (seen.has(id)) return null;
		if (["Enabled", "ApiKeyEnv", "Region", "BaseUrl", "Source", "AuthFile"].some(suffix => {
			const key = field + suffix;
			return config[key] !== defaults[key] || Object.hasOwn(descriptor.user ?? {}, key);
		}) || (id === "glm" && config.glmResetAutoUse)) return { id, reserved: true };
		const info = await detectProvider(id, config);
		if (info.configured || info.console?.configured) return { id };
		if (!models[id]) return null;
		const credential = await resolve(modelRefs(routes, id));
		return credential ? { id, ref: credential.ref } : null;
	};
	const extraCandidate = async ([vendor, refs]) => {
		const id = accountFamily(vendor);
		if (seen.has(id) || extra.accounts.length >= 16) return null;
		const candidates = regionalCandidates(vendor, routes) ?? [...refs, ...modelRefs(routes, id), "DSH_QUOTA_" + vendor + "_KEY"];
		for (const ref of new Set(candidates)) {
			const key = (await resolve([ref]))?.value ?? env[ref];
			if (acceptsAccountKey(vendor, key)) return { vendor, alias: "", ref, enabled: true };
		}
		return null;
	};
	const bounded = task => discoveryTimeout(task).catch(() => null);
	const [builtins, additional] = await Promise.all([
		Promise.all(PROVIDER_IDS.map(id => bounded(primaryCandidate(id)))),
		Promise.all(Object.entries(EXTRA_KEY_REFS).map(entry => bounded(extraCandidate(entry))))
	]);
	const patch = {};
	for (const match of builtins) {
		if (!match) continue;
		const { id, reserved, ref } = match;
		seen.add(id);
		if (reserved) continue;
		if (ref) patch[(fields[id] ?? id) + "ApiKeyEnv"] = ref;
		primary.push({ id, alias: "", removed: false });
		patch.primaryAccounts = primary;
	}
	// A new multi-region family may have one distinct key per region.
	// Families already present before discovery stay untouched.
	const add = row => {
		const id = accountFamily(row.vendor);
		if (seen.has(id) || extra.accounts.length >= 16
			|| extra.accounts.some(item => item.vendor === row.vendor || item.ref === row.ref)) return;
		extra.accounts.push(row);
		patch.extraAccounts = extra;
		if (!Object.hasOwn(EXTRA_KEY_REFS, row.vendor)) seen.add(id);
	};
	for (const row of additional) if (row) add(row);
	for (const row of legacy.accounts) if (acceptsAccountKey(row.vendor, env[row.ref])) add(row);
	// A missing list falls back to all legacy keys in the old reader. Avoid
	// resurrecting a disabled primary via that path.
	if (saved == null && legacy.accounts.length && !patch.extraAccounts) patch.extraAccounts = extra;
	return patch;
}
