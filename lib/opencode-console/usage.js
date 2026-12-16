// @ts-check
/**
 * The token-usage reader: pages `/console/api/usage/models` over a date range
 * and sums the OpenCode GO rows only (Zen pay-as-you-go rows excluded).
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

import { ConsoleError } from "./constants.js";
import { readErrorSummary, readJsonWithLimit, ResponseTooLargeError } from "./http.js";
import { finite } from "./numeric.js";
import { consoleBaseUrl, requestSignal } from "./url.js";
import { resolveOpencodeConsoleCredentials } from "./credentials.js";

/**
 * Fetch every usage page for one credential and sum the GO rows.
 *
 * `GET /console/api/usage/models` answers one row per model and provider with
 * absolute token counts. Only `provider === "opencode-go"` rows belong to the
 * GO plan: the same console account can also spend on Zen pay-as-you-go
 * models, and those rows must not inflate the GO number.
 *
 * The endpoint filters by UTC dates (`from`/`to`, both `YYYY-MM-DD`); an ISO
 * timestamp is rejected with 400. It pages with `page`/`pageSize` and reports
 * `pageInfo.pageCount`.
 */
export async function fetchOpencodeUsage(config, credential, fetchImpl, from, to, signal = null, warn = null) {
	const baseUrl = consoleBaseUrl(config, credential, warn);
	const headers = {
		Accept: "application/json",
		Authorization: `Bearer ${credential.token}`
	};
	if (typeof credential.orgId === "string" && credential.orgId.length > 0) {
		headers["x-org-id"] = credential.orgId;
	}
	const totals = { tokensIn: 0, tokensOut: 0, tokensCached: 0, requests: 0 };
	const models = new Map();
	let page = 1;
	let pageCount = 1;
	while (page <= pageCount) {
		const url = `${baseUrl}/console/api/usage/models?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&page=${page}&pageSize=100`;
		let res;
		try {
			res = await fetchImpl(url, {
				headers,
				// Never follow a redirect with the bearer token (see the balance read).
				redirect: "manual",
				signal: requestSignal(signal)
			});
		} catch (error) {
			throw new ConsoleError("network-error", `OpenCode usage: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (!res.ok) {
			if (res.status >= 300 && res.status < 400) {
				await res.body?.cancel?.().catch(() => {});
				throw new ConsoleError("http-error", `OpenCode usage ${res.status}: unexpected redirect — opencodeConsoleBaseUrl must point at the console origin itself`, res.status);
			}
			if (res.status === 401 || res.status === 403) {
				throw new ConsoleError(
					"console-unauthorized",
					`OpenCode usage ${res.status}: the saved OpenCode Console session is expired or not a Console login — run \`opencode auth login\` again (or set OPENCODE_CONSOLE_TOKEN) [source: ${credential.source}]`,
					res.status
				);
			}
			throw new ConsoleError("http-error", `OpenCode usage ${res.status}: ${await readErrorSummary(res)}`, res.status);
		}
		let payload;
		try {
			payload = await readJsonWithLimit(res);
		} catch (error) {
			// Same split as the provider fetch: a capped or unparsable body is
			// the answer, a body that failed mid-transfer is transient.
			if (error instanceof ResponseTooLargeError) throw new ConsoleError("invalid-response", `OpenCode usage: ${error.message}`);
			if (error instanceof SyntaxError) throw new ConsoleError("invalid-response", "OpenCode usage: response is not JSON");
			throw new ConsoleError("network-error", `OpenCode usage: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (!Array.isArray(payload?.items)) {
			throw new ConsoleError("invalid-response", "OpenCode usage: response has no items array");
		}
		for (const item of payload.items) {
			if (item === null || typeof item !== "object" || item.provider !== "opencode-go") continue;
			const tokensIn = finite([item.totalInputTokens]) ?? 0;
			const tokensOut = finite([item.totalOutputTokens]) ?? 0;
			const tokensCached = (finite([item.totalCacheReadTokens]) ?? 0)
				+ (finite([item.totalCacheWrite5mTokens]) ?? 0)
				+ (finite([item.totalCacheWrite1hTokens]) ?? 0);
			const requests = finite([item.totalRequests]) ?? 0;
			totals.tokensIn += tokensIn;
			totals.tokensOut += tokensOut;
			totals.tokensCached += tokensCached;
			totals.requests += requests;
			const model = typeof item.model === "string" ? item.model : "";
			if (model !== "") {
				const entry = models.get(model) ?? { model, tokensUsed: 0, requests: 0 };
				entry.tokensUsed += tokensIn + tokensOut + tokensCached;
				entry.requests += requests;
				models.set(model, entry);
			}
		}
		// `pageCount` is authoritative when present. A response without pageInfo
		// stops after this page instead of guessing more pages. Cap the walk so a
		// bad pageCount cannot keep the quota read waiting.
		const reported = finite([payload?.pageInfo?.pageCount]);
		pageCount = reported === null ? page : Math.min(10, Math.max(page, reported));
		page += 1;
	}
	const tokensUsed = totals.tokensIn + totals.tokensOut + totals.tokensCached;
	const modelList = [...models.values()]
		.map((entry) => ({
			model: entry.model,
			tokensUsed: entry.tokensUsed,
			requests: entry.requests,
			share: tokensUsed > 0 ? (entry.tokensUsed / tokensUsed) * 100 : 0
		}))
		.sort((a, b) => b.tokensUsed - a.tokensUsed)
		.slice(0, 5);
	const cacheDenominator = totals.tokensCached + totals.tokensIn;
	return {
		...totals,
		// The card shows the vendor's own monthly token number, not a metric
		// normalized across providers: OpenCode counts cache reads/writes as
		// consumption, so the headline is input + output + cache. Command Code
		// reports its own `totalTokens` (input + output) and has no cache
		// fields; each card therefore renders exactly what its vendor reports.
		tokensUsed,
		// Cached tokens dominate agent traffic; the hit rate says whether the
		// cache is doing its job (cached / (cached + non-cached input)).
		cacheHitRate: cacheDenominator > 0 ? (totals.tokensCached / cacheDenominator) * 100 : null,
		models: modelList,
		orgName: typeof credential.orgName === "string" ? credential.orgName : "",
		from,
		to,
		source: credential.source
	};
}

/**
 * Read the GO plan's absolute token usage from the OpenCode console.
 *
 * The range is expressed as UTC dates because the console endpoint rejects
 * timestamps. Token counts are auxiliary to the quota percentages, so callers
 * treat a failure as "no token label" rather than a provider error.
 *
 * `tokensUsed` is the vendor's own monthly total: input + output + cache
 * reads/writes, exactly as the console reports those columns. It is not
 * redefined to match Command Code's `totalTokens` (which has no cache fields);
 * each card keeps its vendor's raw number.
 *
 * Every discovered OAuth session is tried (newest storage first), matching the
 * balance read; only an authentication failure moves on to the next candidate.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, orgId?: string, authFile?: string, dbFile?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   fetchImpl?: typeof fetch,
 *   from: string,
 *   to: string,
 *   signal?: AbortSignal,
 *   warn?: (message: string) => void,
 * }} input
 * @returns {Promise<{ tokensIn: number, tokensOut: number, tokensCached: number, tokensUsed: number, cacheHitRate: number | null, models: Array<{ model: string, tokensUsed: number, requests: number, share: number }>, requests: number, orgName: string, from: string, to: string, source: string }>}
 */
export async function readOpencodeUsage(input) {
	const { config, resolveCredential, fetchImpl = fetch, from, to, signal = null, warn = null } = input;
	const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
	if (!isDate(from) || !isDate(to)) {
		throw new ConsoleError("invalid-range", "OpenCode usage: from/to must be YYYY-MM-DD dates");
	}
	const { credentials, apiKey } = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
	if (credentials.length === 0) {
		if (apiKey !== null) {
			throw new ConsoleError(
				"console-api-key",
				"OpenCode usage: the local OpenCode login is an API key, not an OpenCode Console session — run `opencode auth login` and choose the OpenCode Console account (or set OPENCODE_CONSOLE_TOKEN)"
			);
		}
		throw new ConsoleError(
			"no-console-credential",
			"OpenCode usage: no console credential (set OPENCODE_CONSOLE_TOKEN, or sign in with OpenCode)"
		);
	}
	const failures = [];
	for (const credential of credentials.slice(0, 4)) {
		try {
			return await fetchOpencodeUsage(config, credential, fetchImpl, from, to, signal, warn);
		} catch (error) {
			const failure = error instanceof Error ? error : new Error(String(error));
			failures.push(failure);
			const status = failure instanceof ConsoleError ? failure.status : null;
			if (status !== 401 && status !== 403) break;
		}
	}
	const unauthorized = failures.find((failure) => failure instanceof ConsoleError && (failure.status === 401 || failure.status === 403));
	throw unauthorized ?? failures[0];
}
