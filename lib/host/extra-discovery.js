// The same credential name (MOONSHOT_API_KEY) is used by both DSH regions.
// An explicit route takes priority over inference from the name. Never probe
// multiple regions with one key or send it to the URL from a custom route.
import { EXTRA_KEY_REFS, isXiaomiRef } from "../providers/accounts.js";

const routesByVendor = {
	XIAOMI: ["xiaomi", "api.xiaomimimo.com"],
	MOONSHOT_CN: ["moonshotai-cn", "api.moonshot.cn"],
	MOONSHOT_INTL: ["moonshotai", "api.moonshot.ai"]
};
for (const region of ["cn", "sgp", "ams"]) {
	routesByVendor["XIAOMI_TOKEN_PLAN_" + region.toUpperCase()] =
		["xiaomi-token-plan-" + region, "token-plan-" + region + ".xiaomimimo.com"];
}

function matchesRoute({ id, baseURL }, [model, host]) {
	if (!baseURL) return id.toLowerCase() === model;
	try {
		const url = new URL(baseURL);
		return url.origin === "https://" + host && !url.username && !url.password;
	} catch { return false; }
}

export function regionalCandidates(vendor, routes) {
	// Model authentication does not confer billing access. Only the dedicated
	// billing slots and explicitly named accounts can authorize these readers.
	if (vendor.startsWith("QWEN_TOKEN_PLAN_") || vendor === "GITHUB_COPILOT") {
		return [...EXTRA_KEY_REFS[vendor], "DSH_QUOTA_" + vendor + "_KEY"];
	}
	const spec = routesByVendor[vendor];
	if (!spec) return null;
	const refs = new Set([...EXTRA_KEY_REFS[vendor], "DSH_QUOTA_" + vendor + "_KEY"]);
	const assigned = new Map();
	for (const route of routes) {
		const ref = route.apiKeyEnv || (route.id === "moonshotai" || route.id === "moonshotai-cn" ? "MOONSHOT_API_KEY" : "");
		if (!/^[A-Z][A-Z0-9_]{0,127}$/.test(ref)) continue;
		if (!refs.has(ref) && !(vendor.startsWith("MOONSHOT_") ? ref.startsWith("MOONSHOT_") : isXiaomiRef(vendor, ref))) continue;
		assigned.set(ref, assigned.get(ref) !== false && matchesRoute(route, spec));
	}
	for (const [ref, matches] of assigned) {
		if (matches) refs.add(ref);
		else refs.delete(ref);
	}
	return [...refs];
}
