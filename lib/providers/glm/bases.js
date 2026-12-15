// @ts-check
/**
 * GLM base-URL helpers: the quota URL shape, the base list for a region
 * setting, the region a base belongs to, the endpoint label and the route
 * classification used by the status payload.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { GLM_BIGMODEL_BASE_URL, GLM_ZAI_BASE_URL } from "./constants.js";

/**
 * Build one GLM API URL for a base that may or may not include `/api`.
 * Every endpoint goes through here: a base ending in `/api` must not produce
 * `/api/api/...` for the auxiliary calls (subscription, reset cards, usage).
 * @param {string} baseUrl
 * @param {string} path - endpoint below `/api`, without the leading slash
 */
export function glmApiUrl(baseUrl, path) {
	const base = String(baseUrl ?? "").replace(/\/+$/, "");
	const root = base.endsWith("/api") ? base.slice(0, -4) : base;
	const suffix = String(path ?? "").replace(/^\/+/, "");
	return `${root}/api/${suffix}`;
}

/** Build the quota URL for a base that may or may not include `/api`. */
export function glmQuotaUrl(baseUrl) {
	return glmApiUrl(baseUrl, "monitor/usage/quota/limit");
}

/**
 * Candidate base URLs for the configured region, in probe order.
 *
 * In auto mode `regionHint` (the Code Plan version implied by the harness's
 * own GLM model route) decides which host is asked first. That order also
 * decides the version badge: one key can be answered by both hosts with the
 * same quota, so a plain "first host that answers" probe cannot tell the two
 * plans apart, while the configured model route can.
 */
export function glmBases(config = {}) {
	const explicit = typeof config.baseUrl === "string" ? config.baseUrl.trim() : "";
	if (config.region === "custom") return explicit.length === 0 ? [] : [explicit.replace(/\/+$/, "")];
	if (explicit.length > 0) return [explicit.replace(/\/+$/, "")];
	const region = config.region === "bigmodel" || config.region === "zai" ? config.region : "auto";
	if (region === "zai") return [GLM_ZAI_BASE_URL];
	if (region === "bigmodel") return [GLM_BIGMODEL_BASE_URL];
	if (config.regionHint === "bigmodel") return [GLM_BIGMODEL_BASE_URL, GLM_ZAI_BASE_URL];
	return [GLM_ZAI_BASE_URL, GLM_BIGMODEL_BASE_URL];
}

/** Which GLM Code Plan version a base URL belongs to (`zai` | `bigmodel` | `custom`). */
export function glmBaseKind(baseUrl) {
	// The host decides, not the exact string: a base with `'/api'` or a gateway
	// path is still the same plan version.
	return glmEndpointKind(baseUrl) ?? "custom";
}

/**
 * Which Code Plan version a GLM API URL (or bare host) belongs to, or null for
 * an unrelated endpoint. Unlike `glmBaseKind`, a host with a path prefix still
 * counts — provider routes usually point at `/api/anthropic` or
 * `/api/coding/paas/v4` rather than the bare API host.
 * @param {unknown} value
 * @returns {"zai" | "bigmodel" | null}
 */
export function glmEndpointKind(value) {
	const text = String(value ?? "").trim();
	if (text === "") return null;
	const host = text
		.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
		.replace(/^[^/]*@/, "")
		.split("/")[0]
		.replace(/:\d+$/, "")
		.toLowerCase();
	if (host === "z.ai" || host.endsWith(".z.ai")) return "zai";
	if (host === "bigmodel.cn" || host.endsWith(".bigmodel.cn")) return "bigmodel";
	return null;
}

/**
 * The Code Plan version a model-provider route targets. An explicit base URL is
 * authoritative — a custom route can point either way — and the route id is the
 * next signal: pi-ai's catalog names the two versions `zai` (api.z.ai) and
 * `zai-coding-cn` (open.bigmodel.cn).
 * @param {unknown} routeId
 * @param {unknown} baseUrl
 * @returns {"zai" | "bigmodel" | null}
 */
export function glmRouteKind(routeId, baseUrl) {
	const fromBase = glmEndpointKind(baseUrl);
	if (fromBase !== null) return fromBase;
	const id = String(routeId ?? "").trim().toLowerCase();
	if (id === "") return null;
	if (id.includes("bigmodel")) return "bigmodel";
	if (id === "zai" || id === "z-ai") return "zai";
	if (id.startsWith("zai-") || id.startsWith("z-ai-")) {
		return id.includes("cn") || id.includes("china") ? "bigmodel" : "zai";
	}
	return null;
}
