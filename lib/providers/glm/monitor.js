// @ts-check
/**
 * The GLM subscription-period usage detail: series summing, the UTC+8 monitor
 * day window and the `readGlmUsageStats` page reader.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { ProviderError, fetchJson, finiteNumber, withTimeout } from "../common.js";
import { glmApiUrl } from "./bases.js";

/** Sum a GLM series of numbers or numeric strings. */
function sumGlmSeries(value) {
	if (!Array.isArray(value)) return 0;
	let total = 0;
	for (const item of value) {
		const number = finiteNumber(item);
		if (number !== null) total += number;
	}
	return total;
}

/** The GLM monitor endpoints keep time on a fixed UTC+8 wall clock. */
const GLM_MONITOR_UTC_OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;
/** The vendor rejects a usage-detail window longer than 31 calendar days. */
const GLM_MAX_RANGE_DAYS = 31;
/** One auxiliary GLM endpoint's own timeout cap. */
export const GLM_AUX_TIMEOUT_MS = 5_000;

/**
 * The time one auxiliary call (subscription, reset cards, usage statistics)
 * may take: the caller's remaining budget, capped at the endpoint's own
 * timeout. Zero or less means the budget is spent and the call is skipped.
 * @param {unknown} timeoutMs
 * @returns {number}
 */
export function glmAuxBudget(timeoutMs) {
	if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs)) return GLM_AUX_TIMEOUT_MS;
	return Math.min(GLM_AUX_TIMEOUT_MS, Math.max(0, timeoutMs));
}

/**
 * Run one auxiliary request under its budget: the fetch gets an abort signal
 * for the whole budget, and a transport that ignores the signal (a test
 * double, a stalled runtime) is still abandoned when the budget is spent.
 * Resolves to null when there was no budget left to ask in; any other failure
 * is thrown for the caller, which knows what the endpoint's absence means
 * (the credit-usage detail falls back to the legacy summary, for one).
 * @template T
 * @param {number} budget
 * @param {(signal: AbortSignal) => Promise<T>} request
 * @param {string} label
 * @returns {Promise<T | null>}
 */
export async function glmAuxRequest(budget, request, label) {
	if (!(budget > 0)) return null;
	try {
		return await withTimeout(request(AbortSignal.timeout(budget)), budget, `${label}: timed out`);
	} catch (error) {
		// The budget running out is not the endpoint's answer.
		if (error instanceof ProviderError && error.code === "read-failed") return null;
		throw error;
	}
}

/**
 * `YYYY-MM-DD HH:mm:ss` stamp the GLM monitor endpoints expect, on the vendor's
 * fixed UTC+8 wall clock: the host's time zone never enters the string, so the
 * usage window ends at the same moment wherever the plugin runs.
 *
 * @param {Date} date
 */
export function glmMonitorStamp(date) {
	const wall = new Date(date.getTime() + GLM_MONITOR_UTC_OFFSET_MS);
	const pad = (value) => String(value).padStart(2, "0");
	return `${wall.getUTCFullYear()}-${pad(wall.getUTCMonth() + 1)}-${pad(wall.getUTCDate())} ${pad(wall.getUTCHours())}:${pad(wall.getUTCMinutes())}:${pad(wall.getUTCSeconds())}`;
}

/** Start (epoch ms) of the UTC+8 day that contains `now`. */
function glmMonitorDayStart(now = Date.now()) {
	return Math.floor((now + GLM_MONITOR_UTC_OFFSET_MS) / DAY_MS) * DAY_MS - GLM_MONITOR_UTC_OFFSET_MS;
}

/**
 * Epoch ms of a GLM wall-clock `YYYY-MM-DD` or `YYYY-MM-DD HH:mm:ss` stamp
 * (always UTC+8, like the monitor endpoints), or null when unparsable. The
 * reset-card expiry times use the same stamp, so the auto-use schedule reads
 * them through here as well.
 *
 * @param {unknown} value
 */
export function glmWallClockMs(value) {
	if (typeof value !== "string") return null;
	const match = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2}))?$/.exec(value.trim());
	if (match === null) return null;
	const [year, month, day, hour = "0", minute = "0", second = "0"] = match.slice(1);
	const parts = [year, month, day, hour, minute, second].map(Number);
	const [y, mo, d, h, mi, s] = parts;
	if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 59) return null;
	const ms = Date.UTC(y, mo - 1, d, h, mi, s);
	// Date.UTC rolls an impossible date over into the next month (Feb 31 →
	// Mar 2), so the parsed fields must round-trip before the stamp is trusted.
	const check = new Date(ms);
	if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d
		|| check.getUTCHours() !== h || check.getUTCMinutes() !== mi || check.getUTCSeconds() !== s) return null;
	return ms - GLM_MONITOR_UTC_OFFSET_MS;
}

/** The UTC+8 calendar date of an epoch ms, as `YYYY-MM-DD`. */
function glmMonitorDay(ms) {
	return new Date(ms + GLM_MONITOR_UTC_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * The usage window for the current subscription period.
 *
 * The subscription's `currentRenewTime` opens the period and `nextRenewTime`
 * is the renewal instant, so the window runs from the start of the opening
 * UTC+8 day through the second before the renewal — but never past today:
 * statistics can only cover what has already happened, so a period still
 * running ends with today. A monthly cycle always fits the vendor's 31-day
 * cap; a longer cycle (a yearly plan) is clamped to the 31 days ending today
 * and flagged `partial` so the label does not claim the whole period (clamped
 * to the period's last 31 days instead, a yearly plan in its third month
 * asked for a window entirely in the future and showed zero usage). Without a
 * usable period the reader keeps the seven-day fallback, which is also what an
 * unreadable subscription leaves.
 *
 * @param {{ currentRenewTime?: string, nextRenewTime?: string } | null} subscription
 * @param {number} [now]
 * @returns {{ start: Date, end: Date, rangeDays: number, rangeStart: string | null, rangeEnd: string | null, partial: boolean }}
 */
export function glmUsageRange(subscription, now = Date.now()) {
	const today = glmMonitorDayStart(now);
	const fallback = {
		start: new Date(today - 6 * DAY_MS),
		end: new Date(today + DAY_MS - 1000),
		rangeDays: 7,
		rangeStart: null,
		rangeEnd: null,
		partial: false
	};
	const periodStart = glmWallClockMs(subscription?.currentRenewTime);
	const periodEnd = glmWallClockMs(subscription?.nextRenewTime);
	if (periodStart === null || periodEnd === null || periodStart >= periodEnd) return fallback;
	const end = Math.min(periodEnd - 1000, today + DAY_MS - 1000);
	// Keep the inclusive day count within the vendor's limit.
	const earliest = end - GLM_MAX_RANGE_DAYS * DAY_MS + 1000;
	const start = Math.max(periodStart, earliest);
	// A period that has not opened yet (the host clock is behind the vendor's)
	// leaves nothing to ask for.
	if (start > end) return fallback;
	return {
		start: new Date(start),
		end: new Date(end),
		rangeDays: Math.round((end - start + 1000) / DAY_MS),
		rangeStart: glmMonitorDay(start),
		// Name the renewal date, matching how the subscription itself is shown.
		rangeEnd: glmMonitorDay(periodEnd),
		// Only the vendor's cap makes the window partial: a running period simply
		// has no tomorrow yet.
		partial: start > periodStart
	};
}

/**
 * Optional GLM monitor statistics for the current subscription period on the
 * vendor's UTC+8 calendar (the last seven days when the subscription is
 * unknown).
 *
 * Credit plans use the `credit-usage/usage-detail` data plane, which reports
 * the cache hit rate, the off-peak usage share and per-model token/credit
 * series. Token plans fall back to the legacy `model-usage` summary, which has
 * top models and total tokens but no cache/off-peak rates. This is auxiliary:
 * any failure returns null and leaves the quota card untouched.
 *
 * @param {typeof fetch} fetchImpl
 * @param {string} base
 * @param {string} token
 * @param {{ creditPlan?: boolean, subscription?: { currentRenewTime?: string, nextRenewTime?: string } | null, timeoutMs?: number, now?: number }} [options]
 *   `timeoutMs` is the whole call's time budget (the two endpoints share it);
 *   `now` fixes "today" for the usage window (tests).
 */
export async function readGlmUsageStats(fetchImpl, base, token, options = {}) {
	const range = glmUsageRange(options.subscription, options.now);
	const days = range.rangeDays;
	const headers = {
		Authorization: String(token).replace(/^Bearer\s+/i, ""),
		"Content-Type": "application/json",
		Accept: "application/json"
	};
	// Both endpoints share the caller's budget; whatever the first one used is
	// gone for the second.
	const deadline = Date.now() + glmAuxBudget(options.timeoutMs);
	const left = () => Math.max(0, deadline - Date.now());
	const startTime = encodeURIComponent(glmMonitorStamp(range.start));
	const endTime = encodeURIComponent(glmMonitorStamp(range.end));
	const window = range.rangeStart === null || range.rangeEnd === null ? {} : {
		rangeStart: range.rangeStart,
		rangeEnd: range.rangeEnd,
		...(range.partial ? { periodPartial: true } : {})
	};
	if (options.creditPlan === true && left() > 0) {
		try {
			const payload = await glmAuxRequest(
				left(),
				(signal) => fetchJson(
					fetchImpl,
					glmApiUrl(base, `monitor/credit-usage/usage-detail?usageType=MODEL&startTime=${startTime}&endTime=${endTime}`),
					{ headers, signal },
					`GLM usage (${base})`
				),
				`GLM usage (${base})`
			);
			if (payload === null) return null;
			const data = payload?.data;
			const summary = data?.summary;
			const list = Array.isArray(data?.modelUsage?.modelDataList) ? data.modelUsage.modelDataList : [];
			const rate = (value) => {
				const number = finiteNumber(value);
				return number === null ? null : number <= 1 ? number * 100 : number;
			};
			const models = [];
			// The usage series carry the in/out/cache split the summary itself omits;
			// sum it across models so the tooltip can mirror the monthly token rows.
			// `inputTokensUsage` already includes the cached part, so uncached input
			// comes from its explicit series (or input - cached when absent): in + out
			// + cached then adds up to the vendor's headline total.
			let tokensIn = 0;
			let tokensOut = 0;
			let tokensCached = 0;
			let hasSplit = false;
			for (const item of list) {
				if (item === null || typeof item !== "object") continue;
				const name = [item.modelName, item.modelCode].find((value) => typeof value === "string" && value.length > 0);
				if (name === undefined) continue;
				const cachedSeries = sumGlmSeries(item.cachedInputTokensUsage);
				const inputSeries = Array.isArray(item.uncachedInputTokensUsage)
					? sumGlmSeries(item.uncachedInputTokensUsage)
					: Math.max(0, sumGlmSeries(item.inputTokensUsage) - cachedSeries);
				const outputSeries = sumGlmSeries(item.outputTokensUsage);
				if (Array.isArray(item.uncachedInputTokensUsage)
					|| Array.isArray(item.cachedInputTokensUsage)
					|| Array.isArray(item.inputTokensUsage)
					|| Array.isArray(item.outputTokensUsage)) {
					hasSplit = true;
					tokensIn += inputSeries;
					tokensOut += outputSeries;
					tokensCached += cachedSeries;
				}
				models.push({
					model: name,
					tokensUsed: finiteNumber(item.totalTokens) ?? sumGlmSeries(item.totalTokensUsage),
					credits: finiteNumber(item.totalCredits) ?? sumGlmSeries(item.totalCreditsUsage)
				});
			}
			if ((summary !== null && summary !== undefined) || models.length > 0) {
				// The vendor's own total stands above the per-model sum: a model
				// list the vendor truncated would otherwise under-report it.
				const totalTokens = finiteNumber(data?.modelUsage?.totalUsage?.totalTokens)
					?? models.reduce((acc, model) => acc + model.tokensUsed, 0);
				return {
					rangeDays: days,
					...window,
					cacheHitRate: rate(summary?.cacheHitRate?.value),
					offPeakUsageRate: rate(summary?.offPeakUsageRate?.value),
					totalTokens,
					totalCredits: finiteNumber(summary?.totalCredits?.value),
					...(hasSplit && tokensIn + tokensOut + tokensCached > 0
						? { totals: { tokensIn, tokensOut, tokensCached } }
						: {}),
					models: models
						.map((model) => ({ ...model, share: totalTokens > 0 ? (model.tokensUsed / totalTokens) * 100 : 0 }))
						.sort((a, b) => b.tokensUsed - a.tokensUsed)
						.slice(0, 5)
				};
			}
		} catch {
			// fall through to the legacy summary
		}
	}
	try {
		const payload = await glmAuxRequest(
			left(),
			(signal) => fetchJson(
				fetchImpl,
				glmApiUrl(base, `monitor/usage/model-usage?startTime=${startTime}&endTime=${endTime}&granularity=day`),
				{ headers, signal },
				`GLM model usage (${base})`
			),
			`GLM model usage (${base})`
		);
		if (payload === null) return null;
		const data = payload?.data;
		const list = Array.isArray(data?.modelSummaryList) ? data.modelSummaryList : [];
		const models = [];
		for (const item of list) {
			if (item === null || typeof item !== "object") continue;
			const name = typeof item.modelName === "string" ? item.modelName : "";
			if (name === "") continue;
			models.push({
				model: name,
				tokensUsed: finiteNumber(item.totalTokens) ?? 0,
				credits: null
			});
		}
		if (models.length === 0) return null;
		const totalTokens = finiteNumber(data?.totalUsage?.totalTokensUsage)
			?? models.reduce((acc, model) => acc + model.tokensUsed, 0);
		return {
			rangeDays: days,
			...window,
			cacheHitRate: null,
			offPeakUsageRate: null,
			totalTokens,
			totalCredits: null,
			models: models
				.map((model) => ({ ...model, share: totalTokens > 0 ? (model.tokensUsed / totalTokens) * 100 : 0 }))
				.sort((a, b) => b.tokensUsed - a.tokensUsed)
				.slice(0, 5)
		};
	} catch {
		return null;
	}
}
