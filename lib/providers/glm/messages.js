// @ts-check
/**
 * The GLM failure message: names every probed version instead of only the
 * last one, collapsing identical answers into one sentence.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { glmHostLabel, glmVersionLabels } from "./regions.js";

/**
 * One attempt's own text. The attempt's message already names the provider
 * and, for a transport failure, the host (`fetchJson`'s label); the summary
 * names both itself for every version, so the prefix is dropped here instead
 * of reading "GLM Code Plan（api.z.ai）: GLM Code Plan (api.z.ai) 401: …".
 */
function reason(error) {
	return String(error ?? "")
		.replace(/^GLM Code Plan \([^)]*\)[:\s]*/, "")
		.replace(/^GLM Code Plan[:\s]+/, "");
}

/**
 * Human failure message for GLM: name every version that was probed, not just
 * the last one. Identical answers (the common "this account has no Coding
 * Plan" case) collapse into one sentence instead of repeating themselves.
 * @param {{ kind: string, base: string, error: string }[]} failures
 * @param {string} [locale]
 */
export function glmFailureMessage(failures, locale) {
	const zh = !(typeof locale === "string" && /^en\b/i.test(locale.trim()));
	const labels = glmVersionLabels(locale);
	if (failures.length === 0) return "GLM Code Plan: no endpoint answered";
	if (failures.length === 1) {
		const only = failures[0];
		return `GLM Code Plan (${only.base}): ${reason(only.error)}`;
	}
	const open = zh ? "（" : " (";
	const close = zh ? "）" : ")";
	const named = (failure) => `${labels[failure.kind]}${open}${glmHostLabel(failure.base)}${close}`;
	const unique = [...new Set(failures.map((failure) => reason(failure.error)))];
	if (unique.length === 1) {
		// Both versions speaking with one voice is the "this account has no
		// Coding Plan" case; keep that line short enough for the sidebar.
		const versions = failures.map((failure) => labels[failure.kind]).join(zh ? "和" : " and ");
		return zh
			? `GLM Code Plan：${versions}都返回「${unique[0]}」`
			: `GLM Code Plan: both the ${versions} versions returned "${unique[0]}"`;
	}
	const detail = failures.map((failure) => `${named(failure)}: ${reason(failure.error)}`).join(zh ? "；" : "; ");
	return zh ? `GLM Code Plan：${detail}` : `GLM Code Plan: ${detail}`;
}
