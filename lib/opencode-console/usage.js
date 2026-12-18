// @ts-check
/**
 * The token-usage reader: fetches the OpenCode Console v2 CSV export and sums
 * the OpenCode GO rows inside the plan period (Zen pay-as-you-go rows
 * excluded). Split out of lib/opencode-console.js.
 */

import { ConsoleError } from "./constants.js";
import { readErrorSummary, readTextWithLimit, ResponseTooLargeError, retryAfterMs } from "./http.js";
import { finite } from "./numeric.js";
import { consoleBaseUrl, requestSignal } from "./url.js";
import { resolveOpencodeConsoleCredentials } from "./credentials.js";

/** The widest export the v2 API offers; the plan period filters its rows. */
const USAGE_EXPORT_RANGE = "90d";

/**
 * Cap for the CSV export. The default response cap is sized for JSON quota
 * payloads ("a few KiB"), but one row per day, member and model adds up: 90
 * days x 20 members x 6 models is already ~2.5 MiB, and a team export just
 * over the JSON cap used to be reported as a malformed answer instead of
 * summed. Eight MiB keeps the memory bound (rows are short strings) while
 * covering exports an individual or a small team produces.
 */
const MAX_USAGE_CSV_BYTES = 8 * 1024 * 1024;

/** Columns the export must carry for the GO totals to be computed. */
const USAGE_COLUMNS = [
	"day",
	"provider",
	"model",
	"requests",
	"input_tokens",
	"output_tokens",
	"cache_read_tokens",
	"cache_write_5m_tokens",
	"cache_write_1h_tokens"
];

/**
 * Split CSV text into rows (RFC 4180 quoting, LF or CRLF line endings).
 * @param {string} text
 * @returns {string[][]}
 */
function parseCsv(text) {
	/** @type {string[][]} */
	const rows = [];
	/** @type {string[]} */
	let row = [];
	let field = "";
	let quoted = false;
	for (let index = 0; index < text.length; index++) {
		const char = text[index];
		if (quoted) {
			if (char !== '"') field += char;
			else if (text[index + 1] === '"') {
				field += '"';
				index++;
			} else quoted = false;
		} else if (char === '"') quoted = true;
		else if (char === ",") {
			row.push(field);
			field = "";
		} else if (char === "\n") {
			row.push(field.endsWith("\r") ? field.slice(0, -1) : field);
			rows.push(row);
			row = [];
			field = "";
		} else field += char;
	}
	if (field !== "" || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

/**
 * Column lookup for one CSV header, or an error naming the missing columns.
 * A UTF-8 BOM in front of the first column name is dropped: `TextDecoder`
 * already strips one at the very start of the body, but a BOM surviving a
 * decode change must not turn `day` into a missing column.
 * @param {string[]} header
 */
function usageColumns(header) {
	const index = new Map(header.map((name, at) => [name.replace(/^\uFEFF/, "").trim(), at]));
	const missing = USAGE_COLUMNS.filter((name) => !index.has(name));
	if (missing.length > 0) throw new ConsoleError("invalid-response", `OpenCode usage: CSV is missing ${missing.join(", ")}`);
	/** @param {string} name */
	return (name) => /** @type {number} */ (index.get(name));
}

/**
 * Fetch the v2 CSV export for one credential and sum the GO rows in [from, to).
 *
 * `GET /console/api/v2/usage/export?range=90d` answers one row per UTC day,
 * member/service account, provider and model. The endpoint only accepts a
 * relative range (7d/30d/90d), so the widest one is requested and the rows are
 * filtered to the plan period; history older than 90 days is not available.
 * Only `provider === "opencode-go"` rows belong to the GO plan: the same
 * console account can also spend on Zen pay-as-you-go models, and those rows
 * must not inflate the GO number.
 */
export async function fetchOpencodeUsage(config, credential, fetchImpl, from, to, signal = null, warn = null) {
	const baseUrl = consoleBaseUrl(config, credential, warn);
	/** @type {Record<string, string>} */
	const headers = {
		Accept: "text/csv, application/json",
		Authorization: `Bearer ${credential.token}`
	};
	if (typeof credential.orgId === "string" && credential.orgId.length > 0) {
		headers["x-org-id"] = credential.orgId;
	}
	let res;
	try {
		res = await fetchImpl(`${baseUrl}/console/api/v2/usage/export?range=${USAGE_EXPORT_RANGE}`, {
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
		// The token that was sent is removed from the excerpt exactly, and a
		// throttle records the wait it asked for (RFC 9110 Retry-After).
		throw new ConsoleError(
			"http-error",
			`OpenCode usage ${res.status}: ${await readErrorSummary(res, [credential.token])}`,
			res.status,
			res.status === 429 ? retryAfterMs(res.headers?.get?.("retry-after")) : null
		);
	}
	let text;
	try {
		text = await readTextWithLimit(res, MAX_USAGE_CSV_BYTES);
	} catch (error) {
		// A capped body is the answer; a body that failed mid-transfer is transient.
		if (error instanceof ResponseTooLargeError) throw new ConsoleError("invalid-response", `OpenCode usage: ${error.message}`);
		throw new ConsoleError("network-error", `OpenCode usage: ${error instanceof Error ? error.message : String(error)}`);
	}
	const rows = parseCsv(text);
	if (rows.length === 0) throw new ConsoleError("invalid-response", "OpenCode usage: CSV export is empty");
	const column = usageColumns(rows[0]);
	const totals = { tokensIn: 0, tokensOut: 0, tokensCached: 0, requests: 0 };
	/** @type {Map<string, { model: string, tokensUsed: number, requests: number }>} */
	const models = new Map();
	for (const row of rows.slice(1)) {
		if (row.length === 1 && row[0] === "") continue;
		const day = row[column("day")] ?? "";
		if (day < from || day >= to) continue;
		if (row[column("provider")] !== "opencode-go") continue;
		const tokensIn = finite([row[column("input_tokens")]]) ?? 0;
		const tokensOut = finite([row[column("output_tokens")]]) ?? 0;
		const tokensCached = (finite([row[column("cache_read_tokens")]]) ?? 0)
			+ (finite([row[column("cache_write_5m_tokens")]]) ?? 0)
			+ (finite([row[column("cache_write_1h_tokens")]]) ?? 0);
		const requests = finite([row[column("requests")]]) ?? 0;
		totals.tokensIn += tokensIn;
		totals.tokensOut += tokensOut;
		totals.tokensCached += tokensCached;
		totals.requests += requests;
		const model = row[column("model")] ?? "";
		if (model !== "") {
			const entry = models.get(model) ?? { model, tokensUsed: 0, requests: 0 };
			entry.tokensUsed += tokensIn + tokensOut + tokensCached;
			entry.requests += requests;
			models.set(model, entry);
		}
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
 * The plan period is expressed as UTC dates. The v2 export only takes a
 * relative range, so the read asks for the widest one and filters its rows to
 * [from, to); token counts older than 90 days are unavailable. Token counts
 * are auxiliary to the quota percentages, so callers treat a failure as
 * "no token label" rather than a provider error.
 *
 * `tokensUsed` is the vendor's own monthly total: input + output + cache
 * reads/writes, exactly as the console reports those columns. It is not
 * redefined to match Command Code's `totalTokens` (which has no cache fields);
 * each card keeps its vendor's raw number.
 *
 * Every discovered console credential is tried (OAuth sessions first, then an
 * API-key login, which v2 accepts for usage even though the balance endpoint
 * does not); only an authentication failure moves on to the next candidate.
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
	// A real UTC calendar date: the rows are filtered by string comparison, so
	// an impossible date such as 2026-02-30 must be refused here, not summed.
	const isDate = (value) => {
		if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
		const parsed = new Date(`${value}T00:00:00Z`);
		return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
	};
	if (!isDate(from) || !isDate(to)) {
		throw new ConsoleError("invalid-range", "OpenCode usage: from/to must be YYYY-MM-DD dates");
	}
	// An empty or inverted range has no rows to sum: answering `0` tokens for
	// it would be read as "nothing used this period" instead of "no range".
	if (from >= to) {
		throw new ConsoleError("invalid-range", `OpenCode usage: from (${from}) must be before to (${to})`);
	}
	const { credentials, apiKey } = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
	const candidates = apiKey === null ? credentials : [...credentials, apiKey];
	if (candidates.length === 0) {
		throw new ConsoleError(
			"no-console-credential",
			"OpenCode usage: no console credential (set OPENCODE_CONSOLE_TOKEN, or sign in with OpenCode)"
		);
	}
	const failures = [];
	for (const credential of candidates.slice(0, 4)) {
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
