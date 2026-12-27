// Fixed endpoints for separately billed API accounts and personal Token Plans.
// No model URL, proxy, fallback region or account discovery is used here.
import { finiteNumber, makeWindow, ProviderError, toIso } from "./common.js";

const invalid = () => { throw new ProviderError("invalid-response", "Invalid account response"); };

// https://mimo.mi.com/docs/zh-CN/api/asset/balance-get
function mimoBalance(payload) {
	if (payload?.error || (payload?.object !== undefined && payload.object !== "balance")) invalid();
	const row = Array.isArray(payload?.balance_infos) ? payload.balance_infos[0] : null;
	const amount = finiteNumber(row?.total_available);
	const currency = row?.currency;
	if (amount === null || typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) invalid();
	// The API's total already includes available credit and the frozen
	// portion. Keep both separate for display rather than summing twice.
	const frozen = finiteNumber(row.frozen_balance);
	return {
		amount, currency,
		details: {
			toppedUp: finiteNumber(row.cash_balance),
			granted: finiteNumber(row.gift_balance),
			frozen,
			creditLimit: finiteNumber(row.credit_limit),
			creditAvailable: finiteNumber(row.credit_available),
			available: typeof payload.is_available === "boolean" ? payload.is_available : amount > (frozen ?? 0)
		}
	};
}

// https://mimo.mi.com/docs/zh-CN/api/asset/credits-get
function tokenPlan(payload) {
	if (payload?.error || (payload?.object !== undefined && payload.object !== "token_plan")) invalid();
	const cap = finiteNumber(payload?.quota?.total_credits);
	const used = finiteNumber(payload?.quota?.used_credits);
	const remaining = finiteNumber(payload?.quota?.remaining_credits);
	if (!Number.isSafeInteger(cap) || cap <= 0 || !Number.isSafeInteger(used) || used < 0) invalid();
	const start = toIso(payload?.period?.start_at);
	const end = toIso(payload?.period?.end_at);
	// The billing period may span a year. MiMo's zone-less timestamps are UTC.
	const length = Date.parse(end) - Date.parse(start);
	return [makeWindow("billing-period", used / cap * 100, {
		labelKey: "window.billing-period", windowMs: length > 0 ? length : null,
		resetsAt: end, used, cap, unit: "credits",
		remaining: Number.isSafeInteger(remaining) && remaining >= 0 ? remaining : Math.max(0, cap - used)
	})];
}

// https://platform.kimi.com/docs/api/balance and https://platform.kimi.ai/docs/api/balance
function moonshotBalance(payload, currency) {
	const amount = finiteNumber(payload?.data?.available_balance);
	if (amount === null || payload.error || payload.status === false
		|| (payload.code !== undefined && finiteNumber(payload.code) !== 0)) invalid();
	// A negative cash balance does not reduce a valid voucher. The account
	// service is authoritative for the available total.
	return {
		amount, currency,
		details: {
			toppedUp: finiteNumber(payload.data.cash_balance),
			granted: finiteNumber(payload.data.voucher_balance),
			available: amount > 0
		}
	};
}

export const mimoMoonshotVendors = {
	XIAOMI: {
		name: "Xiaomi MiMo", short: "Mi", url: "https://api.xiaomimimo.com/v1/platform/balance",
		balance: mimoBalance
	},
	...Object.fromEntries(["CN", "SGP", "AMS"].map(region => ["XIAOMI_TOKEN_PLAN_" + region, {
		name: "MiMo Token Plan " + region, short: "TP",
		url: "https://token-plan-" + region.toLowerCase() + ".xiaomimimo.com/v1/platform/token_plan",
		windows: tokenPlan
	}])),
	MOONSHOT_CN: {
		name: "Moonshot CN", short: "MS", url: "https://api.moonshot.cn/v1/users/me/balance",
		balance: payload => moonshotBalance(payload, "CNY")
	},
	MOONSHOT_INTL: {
		name: "Moonshot INTL", short: "MS", url: "https://api.moonshot.ai/v1/users/me/balance",
		balance: payload => moonshotBalance(payload, "USD")
	}
};
