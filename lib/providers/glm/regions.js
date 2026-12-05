// @ts-check
/**
 * GLM route/credential hints: which Code Plan version a credential ref or a
 * harness model route belongs to, the region hint and its human label.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { glmRouteKind } from "./bases.js";

/**
 * The Code Plan version a credential reference name implies. Only names that
 * unambiguously belong to one version count: the China plan's refs carry
 * `CN` / `BIGMODEL` / `ZHIPU`, the international one is plain `ZAI`.
 * `GLM_API_KEY` is accepted by both plans and stays ambiguous.
 * @param {unknown} ref
 * @returns {"zai" | "bigmodel" | null}
 */
export function glmCredentialKind(ref) {
	const text = String(ref ?? "").trim().toUpperCase();
	if (text === "") return null;
	if (/BIGMODEL|ZHIPU/.test(text)) return "bigmodel";
	if (!text.includes("ZAI")) return null;
	return /(^|[_-])CN($|[_-])/.test(text) || text.includes("CHINA") ? "bigmodel" : "zai";
}

/**
 * The Code Plan version implied by the harness's configured model-provider
 * routes. Only a route that authenticates with the same credential the quota
 * read uses counts, so a second plan, a proxy or a custom route cannot mislabel
 * the card; the credential name is the fallback signal when no route matches.
 * @param {{ id?: string, apiKeyEnv?: string, baseURL?: string }[]} routes
 * @param {string} ref credential ref used for the quota read
 * @returns {{ kind: "zai" | "bigmodel", source: string } | null}
 */
export function glmRegionHint(routes, ref) {
	/** @type {{ id: string, ref: string, kind: "zai" | "bigmodel" }[]} */
	const classified = [];
	if (Array.isArray(routes)) {
		for (const route of routes) {
			if (route === null || typeof route !== "object") continue;
			const kind = glmRouteKind(route.id, route.baseURL);
			if (kind === null) continue;
			classified.push({
				id: typeof route.id === "string" ? route.id : "",
				ref: typeof route.apiKeyEnv === "string" ? route.apiKeyEnv : "",
				kind
			});
		}
	}
	const used = typeof ref === "string" ? ref : "";
	const matching = used === "" ? [] : classified.filter((route) => route.ref === used);
	if (matching.length > 0) {
		const kinds = [...new Set(matching.map((route) => route.kind))];
		if (kinds.length === 1) return { kind: kinds[0], source: `route:${matching[0].id || "?"}` };
		return null;
	}
	const kind = glmCredentialKind(used);
	return kind === null ? null : { kind, source: "credential" };
}

/** Stable identity for the routes a region hint depends on (cache-key part). */
export function glmRouteSignature(routes) {
	if (!Array.isArray(routes)) return "";
	return routes
		.map((route) => {
			if (route === null || typeof route !== "object") return "";
			const id = String(route.id ?? "");
			const ref = String(route.apiKeyEnv ?? "");
			const base = String(route.baseURL ?? "");
			return [id, ref, base, glmRouteKind(id, base) ?? ""].join(":");
		})
		.filter((part) => part !== "")
		.join("|");
}

/** Host without the scheme, for compact "国际版（api.z.ai）" labels. */
export function glmHostLabel(baseUrl) {
	return String(baseUrl ?? "").replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

/** Localized names for the two GLM Code Plan versions (plus a custom host). */
export function glmVersionLabels(locale) {
	const zh = !(typeof locale === "string" && /^en\b/i.test(locale.trim()));
	return zh
		? { zai: "国际版", bigmodel: "国内版", custom: "自定义" }
		: { zai: "international", bigmodel: "China", custom: "custom" };
}
