// @ts-check
/**
 * Best-effort GLM account extras: the subscription summary (product, cycle,
 * renewal date) and the reset cards shown on the quota card.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { fetchJson, finiteNumber } from "../common.js";

/**
 * Optional GLM subscription summary: product name, billing cycle and the next
 * renewal date. Best-effort; a custom/self-hosted base without the endpoint
 * simply leaves the plan badge as it was.
 */
export async function readGlmSubscription(fetchImpl, base, token) {
	try {
		const payload = await fetchJson(
			fetchImpl,
			`${base}/api/biz/subscription/list`,
			{
				headers: {
					Authorization: String(token).replace(/^Bearer\s+/i, ""),
					Accept: "application/json"
				},
				signal: AbortSignal.timeout(5_000)
			},
			`GLM subscription (${base})`
		);
		const list = Array.isArray(payload?.data) ? payload.data : [];
		const item = list.find((row) => row !== null && typeof row === "object" && row.inCurrentPeriod === true)
			?? list.find((row) => row !== null && typeof row === "object" && String(row.status).toUpperCase() === "VALID")
			?? list[0];
		if (item === null || typeof item !== "object") return null;
		const productName = typeof item.productName === "string" ? item.productName : "";
		const billingCycle = typeof item.billingCycle === "string" ? item.billingCycle : "";
		// currentRenewTime opens the running period (usage statistics follow it);
		// nextRenewTime closes it.
		const currentRenewTime = typeof item.currentRenewTime === "string" ? item.currentRenewTime : "";
		const nextRenewTime = typeof item.nextRenewTime === "string" ? item.nextRenewTime : "";
		const autoRenew = item.autoRenew === true || item.autoRenew === 1;
		if (productName === "" && billingCycle === "" && nextRenewTime === "") return null;
		return {
			productName,
			billingCycle,
			currentRenewTime,
			nextRenewTime,
			autoRenew,
			status: typeof item.status === "string" ? item.status : ""
		};
	} catch {
		return null;
	}
}

/**
 * Optional GLM reset-card inventory: Coding Plan accounts can hold quota reset
 * cards that restore one window (five-hour or weekly) to its full allowance and
 * restart its period. The console shows them on the usage page; this reads the
 * same internal endpoint. Best-effort like the subscription read, and scoped to
 * personal accounts: a team lookup needs organization/project identifiers this
 * adapter does not track, so it is skipped rather than guessed at.
 *
 * Only cards the server still marks available are returned (the endpoint also
 * lists cards that already expired), earliest expiry first so the UI can show
 * the one that runs out next.
 *
 * @param {typeof fetch} fetchImpl
 * @param {string} base
 * @param {string} token
 * @returns {Promise<{ fiveHour: Array<{ recordId: number | null, grantType: string, expireTime: string }>, week: Array<{ recordId: number | null, grantType: string, expireTime: string }> } | null>}
 */
export async function readGlmResetCards(fetchImpl, base, token) {
	try {
		const payload = await fetchJson(
			fetchImpl,
			`${base}/api/biz/customer-package-reset/list?targetType=PERSONAL`,
			{
				headers: {
					Authorization: String(token).replace(/^Bearer\s+/i, ""),
					Accept: "application/json"
				},
				signal: AbortSignal.timeout(5_000)
			},
			`GLM reset cards (${base})`
		);
		const data = payload?.data;
		if (data === null || typeof data !== "object") return null;
		// expireTime is the console's unzoned "YYYY-MM-DD HH:mm:ss" (UTC+8), so
		// the string order is chronological and sorting by it needs no parsing.
		const collect = (rows) => (Array.isArray(rows) ? rows : [])
			.filter((row) => row !== null && typeof row === "object" && row.available === true
				&& typeof row.expireTime === "string" && row.expireTime.length > 0)
			.map((row) => ({
				recordId: finiteNumber(row.recordId),
				grantType: typeof row.grantType === "string" ? row.grantType : "",
				expireTime: row.expireTime
			}))
			.sort((left, right) => left.expireTime.localeCompare(right.expireTime));
		const fiveHour = collect(data.fiveHourResets);
		const week = collect(data.weekResets);
		if (fiveHour.length === 0 && week.length === 0) return null;
		return { fiveHour, week };
	} catch {
		return null;
	}
}
