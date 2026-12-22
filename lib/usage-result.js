// @ts-check
// Shared by the host and desktop collectors. Cache lifetimes remain local.
import { ProviderError, isTransientProviderError, providerInfo } from "./providers.js";

export const PROVIDER_READ_TIMEOUT_MS = 20_000;
export const USAGE_ERROR_TEXT_MAX = 500;

/**
 * Bound the error text echoed to the widget: a provider body or a long
 * stack can otherwise be reflected verbatim into the JSON response.
 * @param {string} text
 * @returns {string}
 */
export function truncateErrorText(text) {
	return text.length > USAGE_ERROR_TEXT_MAX ? `${text.slice(0, USAGE_ERROR_TEXT_MAX)}…` : text;
}

export function errorResult(id, error) {
	const info = providerInfo(id);
	return {
		...info,
		status: "error",
		// The route echoes this text: keep one provider body or stack from
		// flooding the widget (the outer catch is not the only entry point).
		error: truncateErrorText(error instanceof Error ? error.message : String(error)),
		code: error instanceof ProviderError ? error.code : "read-failed",
		...(isTransientProviderError(error) ? { transient: true } : {}),
		account: error?.account ?? null,
		plan: error?.plan ?? null,
		source: null,
		requested: null,
		fallback: error?.fallback ?? null,
		balance: error?.balance ?? null,
		windows: [],
		meta: error?.meta ?? null
	};
}

/** Drop the `servedStale` marker: what is kept as the last good read is the data itself. */
export function settledValue(value) {
	if (value === null || typeof value !== "object") return value;
	const { servedStale: _servedStale, staleSince: _staleSince, ...rest } = value;
	return rest;
}

/**
 * A successful read whose only gap is a balance request that failed on the
 * wire (`meta.balanceTransient`) keeps the previously known balance: the
 * OpenCode console call is auxiliary, and its blip must not blank the balance
 * slot or print "fetch failed" next to the quota that did arrive.
 */
export function carryBalance(value, lastGood) {
	if (value === null || typeof value !== "object" || value.status === "error") return value;
	if (lastGood === null || lastGood === undefined || typeof lastGood !== "object") return value;
	if (value.balance !== null && value.balance !== undefined) return value;
	if (lastGood.balance === null || lastGood.balance === undefined) return value;
	if (value.meta?.balanceTransient !== true) return value;
	return { ...value, balance: lastGood.balance };
}

/**
 * A successful read whose OpenCode console token summary failed on the wire
 * (`meta.opencodeUsage.transient`) keeps the previous summary: the console
 * call is auxiliary, and a slow network must not make the `Token:` line
 * disappear on every poll. The quota windows stay the current read's; only the
 * summary fields (the monthly token total, totals, model list) are carried,
 * and only while the billing period is the same one they were read for.
 */
export function carryOpencodeUsage(value, lastGood) {
	if (value === null || typeof value !== "object" || value.status === "error") return value;
	if (lastGood === null || lastGood === undefined || typeof lastGood !== "object") return value;
	const current = value.meta?.opencodeUsage;
	const previous = lastGood.meta?.opencodeUsage;
	if (current?.transient !== true || previous?.ok !== true) return value;
	const monthlyOf = (result) => (Array.isArray(result.windows) ? result.windows.find((window) => window.key === "monthly") : undefined);
	const currentMonthly = monthlyOf(value);
	const previousMonthly = monthlyOf(lastGood);
	const reset = currentMonthly?.resetsAt;
	if (typeof reset !== "string" || reset !== previousMonthly?.resetsAt || !Number.isFinite(Date.parse(reset))) return value;
	const tokens = previousMonthly?.tokensUsed;
	const meta = { ...value.meta, opencodeUsage: { ...previous, transient: true } };
	if (lastGood.meta.totals !== undefined) meta.totals = lastGood.meta.totals;
	if (lastGood.meta.models !== undefined) meta.models = lastGood.meta.models;
	return {
		...value,
		windows: typeof tokens === "number" && Array.isArray(value.windows)
			? value.windows.map((window) => (window.key === "monthly" ? { ...window, tokensUsed: tokens } : window))
			: value.windows,
		meta
	};
}
