// @ts-check
/**
 * GLM quota payload parsing: the limits envelope, the per-tool details and
 * the window normalizer that turns a quota answer into usage windows.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { ProviderError, finiteNumber, makeWindow } from "../common.js";

/** Extract the `limits` array from the several envelope shapes the API uses. */
export function glmLimits(payload) {
	if (Array.isArray(payload?.limits)) return payload.limits;
	if (Array.isArray(payload?.data?.limits)) return payload.data.limits;
	if (Array.isArray(payload?.data?.data?.limits)) return payload.data.data.limits;
	return null;
}

/** Normalize a TIME_LIMIT's per-tool usage breakdown. */
function glmToolDetails(raw) {
	if (!Array.isArray(raw)) return null;
	const out = [];
	for (const item of raw) {
		if (item === null || typeof item !== "object") continue;
		const name = [item.displayName, item.modelCode].find((value) => typeof value === "string" && value.length > 0);
		const usage = finiteNumber(item.usage);
		if (name === undefined || usage === null) continue;
		out.push({ name, usage });
	}
	return out.length === 0 ? null : out;
}

/** A percentage the vendor sends as a number, a numeric string, or `"40.5%"` (dropping a window because of the sign would be silent). */
function percentNumber(value) {
	if (typeof value === "string" && /^\s*-?[\d.]+\s*%\s*$/.test(value)) value = value.trim().slice(0, -1);
	return finiteNumber(value);
}

/**
 * Turn the GLM quota payload into canonical windows.
 *
 * `TOKENS_LIMIT` and `CREDIT_LIMIT` select a window with `unit`: 3 is the
 * 5-hour window and 6 is the weekly one. Credit-based plans report
 * `CREDIT_LIMIT`, which may leave `number` out, so the unit decides (the
 * same encoding the plan page uses). `TIME_LIMIT` is the monthly MCP tool
 * limit. Unknown limits are still surfaced, labeled by their raw type.
 * @param {unknown} payload
 */
export function normalizeGlmUsage(payload) {
	const limits = glmLimits(payload);
	if (limits === null || limits.length === 0) {
		throw new ProviderError("invalid-response", "GLM Code Plan: response has no limits array");
	}
	const windows = [];
	const seen = new Map();
	for (let index = 0; index < limits.length; index++) {
		const raw = limits[index];
		if (raw === null || typeof raw !== "object") continue;
		const type = typeof raw.type === "string" ? raw.type : "UNKNOWN";
		// The MCP counter is the one limit that may arrive without a percentage;
		// its used/cap pair is the same relation, so use it as the fallback.
		const mcpUsed = type === "TIME_LIMIT" ? finiteNumber(raw.currentValue) : null;
		const mcpCap = type === "TIME_LIMIT" ? finiteNumber(raw.usage) : null;
		const percent = percentNumber(raw.percentage)
			?? (mcpUsed !== null && mcpCap !== null && mcpCap > 0 ? (mcpUsed / mcpCap) * 100 : null);
		if (percent === null) continue;
		let key;
		let labelKey;
		let hintKey = null;
		let note;
		let used = null;
		let cap = null;
		let remaining = null;
		let unitLabel = null;
		let details = null;
		if (type === "TOKENS_LIMIT" || type === "CREDIT_LIMIT") {
			// `unit` selects the window: 3 = 5 hours, 6 = 1 week. Credit-based
			// plans send `CREDIT_LIMIT` for the same two windows and may omit
			// `number`, so the unit decides instead of the unit/number pair.
			const unit = finiteNumber(raw.unit);
			const number = finiteNumber(raw.number);
			if (unit === 3) {
				key = "five-hour";
			} else if (unit === 6) {
				key = "weekly";
			} else {
				key = "token";
				note = unit !== null && number !== null ? `${unit}/${number}` : undefined;
			}
			if (type === "CREDIT_LIMIT") {
				// Credit plans expose the absolute pool: `usage` is the cap,
				// `currentValue` the used amount (it may exceed the cap by one),
				// and `remaining` the rest.
				used = finiteNumber(raw.currentValue);
				cap = finiteNumber(raw.usage);
				remaining = finiteNumber(raw.remaining);
				unitLabel = "credits";
			}
		} else if (type === "TIME_LIMIT") {
			key = "mcp";
			labelKey = "window.mcp";
			hintKey = "window.mcp.hint";
			// The monthly MCP tool limit counts tool calls: `currentValue` is
			// the used count and `usage` the cap (123/1000 renders as 12.3%).
			used = mcpUsed;
			cap = mcpCap;
			details = glmToolDetails(raw.usageDetails);
		} else {
			key = "other";
			labelKey = "window.other";
			note = type;
		}
		const occurrence = seen.get(key) ?? 0;
		seen.set(key, occurrence + 1);
		if (occurrence > 0) key = `${key}-${occurrence + 1}`;
		windows.push(makeWindow(key, percent, {
			...(labelKey === undefined ? {} : { labelKey }),
			hintKey,
			status: percent >= 100 ? "exceeded" : "ok",
			resetsAt: raw.nextResetTime,
			...(used !== null ? { used, cap } : {}),
			...(remaining === null ? {} : { remaining }),
			...(unitLabel === null ? {} : { unit: unitLabel }),
			...(details === null ? {} : { details }),
			note
		}));
	}
	if (windows.length === 0) {
		throw new ProviderError("invalid-response", "GLM Code Plan: limits contained no percentage values");
	}
	const order = { "five-hour": 0, weekly: 1, mcp: 2, token: 3, other: 4 };
	const baseKey = (key) => String(key).replace(/-\d+$/, "");
	windows.sort((a, b) => (order[/** @type {keyof typeof order} */ (baseKey(a.key))] ?? 9) - (order[/** @type {keyof typeof order} */ (baseKey(b.key))] ?? 9));
	return windows;
}
