// @ts-check
/**
 * The GLM seven-day usage detail: series summing, the UTC+8 monitor day
 * window and the `readGlmUsageStats` page reader.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { fetchJson, finiteNumber } from "../common.js";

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

/**
 * `YYYY-MM-DD HH:mm:ss` stamp the GLM monitor endpoints expect, on the vendor's
 * fixed UTC+8 wall clock: the host's time zone never enters the string, so the
 * seven-day window ends at the same moment wherever the plugin runs.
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
 * Optional GLM monitor statistics for the last seven days on the vendor's
 * UTC+8 calendar.
 *
 * Credit plans use the `credit-usage/usage-detail` data plane, which reports
 * the cache hit rate, the off-peak usage share and per-model token/credit
 * series. Token plans fall back to the legacy `model-usage` summary, which has
 * top models and total tokens but no cache/off-peak rates. This is auxiliary:
 * any failure returns null and leaves the quota card untouched.
 */
export async function readGlmUsageStats(fetchImpl, base, token, options = {}) {
	const days = 7;
	// The window spans the seven UTC+8 calendar days ending today: 00:00:00 six
	// days ago through 23:59:59 today, independent of the host's time zone.
	const today = glmMonitorDayStart(Date.now());
	const end = new Date(today + DAY_MS - 1000);
	const start = new Date(today - (days - 1) * DAY_MS);
	const headers = {
		Authorization: String(token).replace(/^Bearer\s+/i, ""),
		"Content-Type": "application/json",
		Accept: "application/json"
	};
	const startTime = encodeURIComponent(glmMonitorStamp(start));
	const endTime = encodeURIComponent(glmMonitorStamp(end));
	if (options.creditPlan === true) {
		try {
			const payload = await fetchJson(
				fetchImpl,
				`${base}/api/monitor/credit-usage/usage-detail?usageType=MODEL&startTime=${startTime}&endTime=${endTime}`,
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
			if (summary !== undefined || models.length > 0) {
				const totalTokens = models.reduce((acc, model) => acc + model.tokensUsed, 0);
				return {
					rangeDays: days,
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
			`${base}/api/monitor/usage/model-usage?startTime=${startTime}&endTime=${endTime}&granularity=day`,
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
