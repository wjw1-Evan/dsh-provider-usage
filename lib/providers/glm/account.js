// @ts-check
/**
 * GLM account extras: the subscription summary (product, cycle, renewal date)
 * and the reset cards shown on the quota card — plus the one call in this
 * adapter that changes the account, using a reset card.
 * Split out of lib/providers/glm.js; behaviour is unchanged.
 */

import { isValidBaseUrl, summarizeErrorBody } from "../../opencode-console.js";
import { ProviderError, fetchJson, finiteNumber, redactSecrets } from "../common.js";
import { GLM_BIGMODEL_BASE_URL, GLM_ZAI_BASE_URL } from "./constants.js";
import { glmApiUrl } from "./bases.js";
import { glmAuxBudget, glmAuxRequest, glmWallClockMs } from "./monitor.js";

/**
 * Optional GLM subscription summary: product name, billing cycle and the next
 * renewal date. Best-effort; a custom/self-hosted base without the endpoint
 * simply leaves the plan badge as it was. `options.timeoutMs` is the call's
 * share of the reader's auxiliary budget; nothing is asked without one.
 */
export async function readGlmSubscription(fetchImpl, base, token, options = {}) {
	try {
		const payload = await glmAuxRequest(
			glmAuxBudget(options.timeoutMs),
			(signal) => fetchJson(
				fetchImpl,
				glmApiUrl(base, "biz/subscription/list"),
				{
					headers: {
						Authorization: String(token).replace(/^Bearer\s+/i, ""),
						Accept: "application/json"
					},
					signal
				},
				`GLM subscription (${base})`
			),
			`GLM subscription (${base})`
		);
		if (payload === null) return null;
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
 * `options.timeoutMs` is the call's share of the reader's auxiliary budget.
 *
 * @param {typeof fetch} fetchImpl
 * @param {string} base
 * @param {string} token
 * @param {{ timeoutMs?: number }} [options]
 * @returns {Promise<{ fiveHour: Array<{ recordId: number | null, grantType: string, expireTime: string }>, week: Array<{ recordId: number | null, grantType: string, expireTime: string }> } | null>}
 */
export async function readGlmResetCards(fetchImpl, base, token, options = {}) {
	try {
		const payload = await glmAuxRequest(
			glmAuxBudget(options.timeoutMs),
			(signal) => fetchJson(
				fetchImpl,
				glmApiUrl(base, "biz/customer-package-reset/list?targetType=PERSONAL"),
				{
					headers: {
						Authorization: String(token).replace(/^Bearer\s+/i, ""),
						Accept: "application/json"
					},
					signal
				},
				`GLM reset cards (${base})`
			),
			`GLM reset cards (${base})`
		);
		if (payload === null) return null;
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

/** The two card lists and the kind the use endpoint names each one by. */
const GLM_RESET_KINDS = [
	{ list: "week", kind: "week", resetType: "WEEK" },
	{ list: "fiveHour", kind: "five-hour", resetType: "FIVE_HOUR" }
];

/** A record id the use endpoint can be given: a positive integer, nothing else. */
function usableRecordId(value) {
	const recordId = finiteNumber(value);
	return recordId !== null && Number.isInteger(recordId) && recordId > 0 ? recordId : null;
}

/**
 * The reset card to use now, or null when none is due.
 *
 * A card is due once no more than `beforeMs` remain before it expires. One the
 * vendor still lists as available after its expiry time stays due as well: the
 * list, not the local clock, says whether a card can still be used. The card
 * that expires first goes first, and a weekly card wins a tie because it
 * restores the five-hour window too.
 *
 * A card is only ever addressed by its record id. The vendor's use endpoint
 * spends "the first available card" when it is given no id, so a card whose id
 * did not arrive as a positive integer is never a candidate.
 *
 * @param {{ fiveHour?: Array<{ recordId: number | null, grantType: string, expireTime: string }>, week?: Array<{ recordId: number | null, grantType: string, expireTime: string }> } | null | undefined} resetCards
 * @param {number} beforeMs
 * @param {number} [now]
 * @returns {{ kind: "week" | "five-hour", resetType: "WEEK" | "FIVE_HOUR", recordId: number, grantType: string, expireTime: string, expireAt: number } | null}
 */
export function pickGlmExpiringResetCard(resetCards, beforeMs, now = Date.now()) {
	if (resetCards === null || typeof resetCards !== "object") return null;
	if (!Number.isFinite(beforeMs) || beforeMs < 0) return null;
	const candidates = [];
	for (const spec of GLM_RESET_KINDS) {
		for (const row of Array.isArray(resetCards[spec.list]) ? resetCards[spec.list] : []) {
			if (row === null || typeof row !== "object") continue;
			const recordId = usableRecordId(row.recordId);
			if (recordId === null) continue;
			const expireAt = glmWallClockMs(row.expireTime);
			if (expireAt === null || expireAt - now > beforeMs) continue;
			candidates.push({
				kind: spec.kind,
				resetType: spec.resetType,
				recordId,
				grantType: typeof row.grantType === "string" ? row.grantType.trim() : "",
				expireTime: row.expireTime,
				expireAt
			});
		}
	}
	return candidates.sort((left, right) => left.expireAt - right.expireAt
		|| (left.kind === right.kind ? 0 : left.kind === "week" ? -1 : 1))[0] ?? null;
}

/**
 * Whether the use endpoint's envelope reports a spent card. It answers HTTP
 * 200 for business failures too, so the result is only in the body: `success`
 * must be true and `code`, when present, 200 or 0.
 * @param {unknown} payload
 */
function resetUseSucceeded(payload) {
	if (payload === null || typeof payload !== "object") return false;
	if (/** @type {{ success?: unknown }} */ (payload).success !== true) return false;
	const code = /** @type {{ code?: unknown }} */ (payload).code;
	return code === undefined || code === 200 || code === 0;
}

/**
 * Use one reset card. This is the only call in the adapter that changes the
 * vendor account, and it cannot be undone.
 *
 * `card` is what `pickGlmExpiringResetCard` returned (or carries the same
 * fields): the record id is what names the card, and it is checked again here
 * so no caller can reach the endpoint without one. `requestId` is a fresh id
 * per attempt, as the console sends.
 *
 * Only an explicit success envelope counts as done. Anything else — a business
 * error, an unreadable body — is thrown, because a use call that merely
 * "probably worked" must never be reported as one that did; the caller re-reads
 * the inventory to find out.
 *
 * @param {typeof fetch} fetchImpl
 * @param {string} base
 * @param {string} token
 * @param {{ recordId: number, resetType: "WEEK" | "FIVE_HOUR", grantType?: string }} card
 * @param {string} requestId
 */
export async function useGlmResetCard(fetchImpl, base, token, card, requestId) {
	const host = typeof base === "string" ? base.trim().replace(/\/+$/, "") : "";
	if (!isValidBaseUrl(host)) {
		throw new ProviderError("api-error", "GLM reset card use: the answering host is not a valid base URL");
	}
	const recordId = usableRecordId(card?.recordId);
	const resetType = card?.resetType;
	if (recordId === null || (resetType !== "WEEK" && resetType !== "FIVE_HOUR")) {
		throw new ProviderError("api-error", "GLM reset card use: a card needs its record id and kind");
	}
	if (typeof requestId !== "string" || requestId === "") {
		throw new ProviderError("api-error", "GLM reset card use: missing request id");
	}
	const grantType = typeof card.grantType === "string" ? card.grantType.trim() : "";
	const payload = await fetchJson(
		fetchImpl,
		glmApiUrl(host, "biz/customer-package-reset/use"),
		{
			method: "POST",
			headers: {
				Authorization: String(token).replace(/^Bearer\s+/i, ""),
				"Content-Type": "application/json",
				Accept: "application/json"
			},
			body: JSON.stringify({
				targetType: "PERSONAL",
				resetType,
				recordId,
				...(grantType === "" ? {} : { grantType }),
				requestId
			}),
			signal: AbortSignal.timeout(15_000)
		},
		`GLM reset card use (${host})`
	);
	if (resetUseSucceeded(payload)) return payload?.data ?? null;
	// Only the envelope's own message, redacted and bounded like every other
	// upstream error text.
	const raw = typeof payload?.msg === "string" && payload.msg.length > 0
		? payload.msg
		: typeof payload?.message === "string" && payload.message.length > 0 ? payload.message : "";
	// The vendor may echo the token it was given; it never reaches the message.
	const message = redactSecrets(summarizeErrorBody(JSON.stringify({ message: raw })), [token]) || "request unsuccessful";
	throw new ProviderError("api-error", `GLM reset card use: ${message}`);
}

// These are the only two origins that can receive an account-report request.
// Do not derive a billing endpoint from a user-configured inference URL.
export async function readGlmBalance(fetchImpl, base, token, timeoutMs) {
	const cn = base === GLM_BIGMODEL_BASE_URL;
	if (!cn && base !== GLM_ZAI_BASE_URL) return null;
	try {
		const report = await glmAuxRequest(glmAuxBudget(timeoutMs), signal => fetchJson(fetchImpl,
			glmApiUrl(base, "biz/account/query-customer-account-report"), {
				headers: { Authorization: String(token).replace(/^Bearer\s+/i, ""), Accept: "application/json" }, signal
			}, "GLM balance"), "GLM balance");
		if (report?.success !== true || finiteNumber(report.code) !== 200) return null;
		const data = report.data;
		const amount = finiteNumber(data?.availableBalance) ?? finiteNumber(data?.balance);
		if (amount === null) return null;
		// Recharge and gift totals may be historical, not remaining balances.
		const currency = data.currency ?? data.currencyCode ?? (cn ? "CNY" : "USD");
		if (!["CNY", "USD"].includes(currency)) return null;
		const frozen = finiteNumber(data.frozenBalance);
		return { amount, currency, ...(frozen !== null && frozen > 0 ? { details: { frozen } } : {}) };
	} catch { return null; }
}
