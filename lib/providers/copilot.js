// GitHub's user billing APIs report personal consumption, not the plan cap.
// Organization/enterprise seats do not appear in these reports.
// https://docs.github.com/en/rest/billing/usage#get-billing-ai-credit-usage-report-for-a-user
import { fetchJson, isTransientProviderError, makeWindow, ProviderError } from "./common.js";

const invalid = () => { throw new ProviderError("invalid-response", "Invalid GitHub billing report."); };

// A budget is a local display preference, never a GitHub plan entitlement.
// Parse before building any headers. A malformed suffix must never travel to GitHub.
function parseCredential(value) {
	if (typeof value !== "string") return null;
	const match = /^(github_pat_[A-Za-z0-9_-]+)(?:\|(credits|requests)=([1-9]\d*))?$/.exec(value.trim());
	if (!match) return null;
	const [, token, unit, raw] = match;
	if (!raw) return { token, budget: null };
	const cap = Number(raw);
	return Number.isSafeInteger(cap) ? { token, budget: { unit, cap } } : null;
}

export const acceptsCopilotKey = value => parseCredential(value) !== null;

function usageResult(used, unit, now, budget) {
	const period = now.toISOString().slice(0, 7);
	const result = {
		status: "ok", source: "github-billing", account: null, plan: null, balance: null, windows: [],
		meta: { usageOnly: true, used, unit, period }
	};
	// Credits and premium requests cannot be converted into one another.
	if (budget?.unit !== unit) return result;
	const { cap } = budget;
	const remaining = Math.max(0, cap - used);
	const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
	const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
	result.windows.push(makeWindow("copilot-budget", used / cap * 100, {
		labelKey: "window.copilot-budget", resetsAt: end, windowMs: end - start,
		used, cap, remaining, unit
	}));
	result.meta = { ...result.meta, usageOnly: false, customBudget: true, cap, remaining };
	return result;
}

function total(report, login, year, month, credits) {
	if (!Array.isArray(report?.usageItems)) invalid();
	if (report.user !== undefined && (typeof report.user !== "string"
		|| report.user.toLowerCase() !== login.toLowerCase())) invalid();
	const period = report.timePeriod;
	if (period && ((period.year !== undefined && Number(period.year) !== year)
		|| (period.month !== undefined && Number(period.month) !== month))) invalid();

	// Sum consumption across models. Net quantities exclude included usage,
	// and monetary amounts, token counters and request counts are different units.
	let used = null;
	for (const item of report.usageItems) {
		if (typeof item?.product !== "string") invalid();
		const product = item.product.trim().toLowerCase();
		if (product !== "copilot" && product !== "copilot ai credits" && product !== "github copilot") continue;
		const unit = typeof item.unitType === "string" ? item.unitType.toLowerCase() : "";
		if (credits ? unit !== "ai-credits" : unit !== "requests") continue;
		const value = item.grossQuantity;
		if (!Number.isFinite(value) || value < 0) invalid();
		used = (used ?? 0) + value;
		if (!Number.isFinite(used)) invalid();
	}
	return used;
}

/** Dedicated fine-grained personal access token with user Plan: read.
 * No Git credentials, GitHub CLI state or general-purpose tokens are read.
 */
export async function readCopilot(key, fetchImpl = globalThis.fetch) {
	const credentials = parseCredential(key);
	if (!credentials) {
		throw new ProviderError("invalid-credential", "Set a dedicated GitHub billing token, optionally followed by |credits=1000 or |requests=300.");
	}
	const signal = AbortSignal.timeout(18_000);
	const headers = {
		Authorization: "Bearer " + credentials.token,
		Accept: "application/vnd.github+json",
		"X-GitHub-Api-Version": "2026-03-10",
		"User-Agent": "dsh-multi-provider-usage"
	};
	async function get(path) {
		try {
			return await fetchJson(fetchImpl, "https://api.github.com" + path, { headers, signal }, "GitHub billing");
		} catch (error) {
			// Never surface vendor bodies, URLs, profile data or transport messages.
			const httpStatus = error.httpStatus;
			const reason = httpStatus === 401 || httpStatus === 403
				? "Check the dedicated GitHub token and its read-only Plan permission."
				: httpStatus ? "GitHub billing HTTP " + httpStatus
					: error.code === "network-error" ? "GitHub billing network error." : "Invalid GitHub response.";
			throw new ProviderError(error.code ?? "read-failed", reason, {
				httpStatus, transient: isTransientProviderError(error), retryAfterMs: error.retryAfterMs
			});
		}
	}
	const login = (await get("/user"))?.login;
	if (typeof login !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,99}$/.test(login)) invalid();
	const now = new Date();
	const year = now.getUTCFullYear();
	const month = now.getUTCMonth() + 1;
	const path = "/users/" + login + "/settings/billing/";
	const query = "/usage?year=" + year + "&month=" + month;
	// Annual subscribers can still use the legacy premium request model.
	// Only try that separate unit if no Copilot credit reading is available.
	for (const credits of [true, false]) {
		let report;
		try {
			report = await get(path + (credits ? "ai_credit" : "premium_request") + query);
		} catch (error) {
			if (error.httpStatus !== 404) throw error;
			continue;
		}
		const used = total(report, login, year, month, credits);
		if (used === null) continue;
		return usageResult(used, credits ? "credits" : "requests", now, credentials.budget);
	}
	throw new ProviderError("no-usage", "No personal Copilot usage reported this month. Organization-billed seats are excluded.");
}
