// @ts-check
/**
 * The GLM subscription-period usage detail: series summing, the UTC+8 monitor
 * day window and the `readGlmUsageStats` page reader.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { fetchJson, finiteNumber } from "../common.js";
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
 * UTC+8 day through the second before the renewal. A monthly cycle always
 * fits the vendor's 31-day cap; a longer cycle (a yearly plan) is clamped to
 * its last 31 days and flagged `partial` so the label does not claim the
 * whole period. Without a usable period the reader keeps the seven-day
 * fallback, which is also what an unreadable subscription leaves.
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
	const end = periodEnd - 1000;
	// Keep the inclusive day count within the vendor's limit.
	const earliest = end - GLM_MAX_RANGE_DAYS * DAY_MS + 1000;
	const start = Math.max(periodStart, earliest);
	return {
		start: new Date(start),
		end: new Date(end),
		rangeDays: Math.round((end - start + 1000) / DAY_MS),
		rangeStart: glmMonitorDay(start),
		// Name the renewal date, matching how the subscription itself is shown.
		rangeEnd: glmMonitorDay(periodEnd),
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
 * @param {{ creditPlan?: boolean, subscription?: { currentRenewTime?: string, nextRenewTime?: string } | null }} [options]
 */
export async function readGlmUsageStats(fetchImpl, base, token, options = {}) {
	const range = glmUsageRange(options.subscription);
	const days = range.rangeDays;
	const headers = {
		Authorization: String(token).replace(/^Bearer\s+/i, ""),
		"Content-Type": "application/json",
		Accept: "application/json"
	};
	const startTime = encodeURIComponent(glmMonitorStamp(range.start));
	const endTime = encodeURIComponent(glmMonitorStamp(range.end));
	const window = range.rangeStart === null || range.rangeEnd === null ? {} : {
		rangeStart: range.rangeStart,
		rangeEnd: range.rangeEnd,
		...(range.partial ? { periodPartial: true } : {})
	};
	if (options.creditPlan === true) {
		try {
			const payload = await fetchJson(
				fetchImpl,
				glmApiUrl(base, `monitor/credit-usage/usage-detail?usageType=MODEL&startTime=${startTime}&endTime=${endTime}`),
				{ headers, signal: AbortSignal.timeout(5_000) },
				`GLM usage (${base})`
			);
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
				const totalTokens = models.reduce((acc, model) => acc + model.tokensUsed, 0);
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
		const payload = await fetchJson(
			fetchImpl,
			glmApiUrl(base, `monitor/usage/model-usage?startTime=${startTime}&endTime=${endTime}&granularity=day`),
			{ headers, signal: AbortSignal.timeout(5_000) },
			`GLM model usage (${base})`
		);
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
