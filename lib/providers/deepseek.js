// @ts-check
/**
 * dsh-multi-provider-usage — DeepSeek balance adapter.
 *
 * DeepSeek is a pay-as-you-go API: it has no 5-hour / weekly / monthly plan
 * windows, only the account's remaining balance. The adapter reads
 * `GET {host}/user/balance` (`Authorization: Bearer <API key>`) and turns it
 * into the canonical provider shape with an empty `windows` list:
 *
 *   {
 *     is_available: true,
 *     balance_infos: [{
 *       currency: "CNY",
 *       total_balance: "110.00",
 *       granted_balance: "10.00",
 *       topped_up_balance: "100.00"
 *     }]
 *   }
 *
 * The amounts are strings and `balance_infos` may carry one row per currency;
 * the first row with a usable total is shown (currencies cannot be summed).
 * `is_available: false` means the balance is too low for API calls, so it is
 * kept as a flag on the balance details instead of being hidden. An account
 * at zero has no row to send: with `is_available: false` that reads as 0.00
 * (unavailable) rather than as a broken provider.
 */

import { readFileSync } from "node:fs";
import { isCredentialRefName, uniqueStrings } from "../util.js";
import { providerInfo } from "./catalog.js";
import { ProviderError, fetchJson, finiteNumber, pickBaseUrl, warnSink } from "./common.js";

// ── DeepSeek (api.deepseek.com) ────────────────────────────────────────────

/** Default credential ref: the name DSH's `deepseek` model route reads. */
export const DEFAULT_DEEPSEEK_API_KEY_ENV = "DEEPSEEK_API_KEY";
/** Credential refs that hold a DeepSeek API key, in fallback order. */
export const DEEPSEEK_KNOWN_REFS = ["DEEPSEEK_API_KEY"];
/** The official API host. */
export const DEFAULT_DEEPSEEK_BASE_URL = "https://api.deepseek.com";
/** The documented balance endpoint (under the API host, not `/v1`). */
export const DEEPSEEK_BALANCE_PATH = "/user/balance";

/**
 * This plugin's own version, read once: it is the client identity the DSH
 * account service reports to the Platform (`version` in the client metadata).
 * An explicit `input.version` still wins.
 */
const PLUGIN_VERSION = (() => {
	try {
		const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
		return typeof pkg?.version === "string" && pkg.version !== "" ? pkg.version : "0.0.0";
	} catch {
		return "0.0.0";
	}
})();

/**
 * Build the balance URL for a base that stops at the host, includes the chat
 * API's `/v1`, or even names the chat endpoint itself (a base pasted from a
 * model route); one that already names the balance path is used as it is.
 * @param {unknown} baseUrl
 * @returns {string}
 */
export function deepseekBalanceUrl(baseUrl) {
	let base = String(baseUrl ?? "").trim().replace(/\/+$/, "");
	if (base === "") base = DEFAULT_DEEPSEEK_BASE_URL;
	if (base.endsWith(DEEPSEEK_BALANCE_PATH)) return base;
	base = base.replace(/\/chat\/completions$/, "");
	if (/\/v1$/.test(base)) base = base.slice(0, -3);
	return base + DEEPSEEK_BALANCE_PATH;
}

/**
 * The balance row to show: the first `balance_infos[]` entry with a finite
 * total. Amounts are numeric strings; the currency defaults to CNY (the
 * vendor's own default) only when the row omits it.
 *
 * A response without any usable row is an error — except when the vendor
 * says so itself: `is_available: false` means the balance cannot pay for API
 * calls, and an account at zero has no currency row to send. That is the
 * moment the user most needs the number, so it reads as 0.00 (unavailable),
 * not as a broken provider.
 *
 * @param {unknown} payload
 * @returns {{ amount: number, currency: string, granted: number | null, toppedUp: number | null, available: boolean }}
 */
export function normalizeDeepseekBalance(payload) {
	const root = payload !== null && typeof payload === "object" ? /** @type {Record<string, any>} */ (payload) : {};
	const infos = Array.isArray(root.balance_infos) ? root.balance_infos : [];
	for (const raw of infos) {
		if (raw === null || typeof raw !== "object") continue;
		const amount = finiteNumber(raw.total_balance);
		if (amount === null) continue;
		const currency = typeof raw.currency === "string" && raw.currency.trim() !== ""
			? raw.currency.trim().toUpperCase()
			: "CNY";
		return {
			amount,
			currency,
			granted: finiteNumber(raw.granted_balance),
			toppedUp: finiteNumber(raw.topped_up_balance),
			// The vendor only sends `is_available: false` when the account cannot
			// pay for API calls right now; an absent flag is "usable".
			available: root.is_available !== false
		};
	}
	if (root.is_available === false) {
		return { amount: 0, currency: "CNY", granted: null, toppedUp: null, available: false };
	}
	throw new ProviderError("invalid-response", "DeepSeek: response contained no balance");
}

/**
 * Sum `{ currency, balance }` wallet rows (amounts are numeric strings) into
 * one total per currency.
 * @param {unknown} rows
 * @returns {Map<string, number>}
 */
function sumWallets(rows) {
	const totals = new Map();
	for (const row of Array.isArray(rows) ? rows : []) {
		if (row === null || typeof row !== "object") continue;
		const amount = finiteNumber(row.balance);
		if (amount === null) continue;
		const currency = typeof row.currency === "string" && row.currency.trim() !== "" ? row.currency.trim().toUpperCase() : "CNY";
		totals.set(currency, (totals.get(currency) ?? 0) + amount);
	}
	return totals;
}

/**
 * The DSH account service's wallet lists → the canonical balance reading.
 * `wallets` is the recharge balance, `bonusWallets` the granted one; they are
 * added per currency (the first currency with data is shown, since different
 * currencies cannot be summed).
 * @param {unknown} wallets
 * @param {unknown} [bonusWallets]
 * @returns {{ amount: number, currency: string, granted: number, toppedUp: number, available: boolean }}
 */
export function normalizeDeepseekAccountBalance(wallets, bonusWallets = []) {
	const normal = sumWallets(wallets);
	const bonus = sumWallets(bonusWallets);
	const currencies = [...new Set([...normal.keys(), ...bonus.keys()])];
	const currency = currencies[0] ?? "CNY";
	const toppedUp = normal.get(currency) ?? 0;
	const granted = bonus.get(currency) ?? 0;
	return { amount: toppedUp + granted, currency, granted, toppedUp, available: true };
}

/**
 * Read the DeepSeek account balance.
 *
 * Unlike the auxiliary balances of OpenCode GO / Command Code, this IS the
 * provider's only metric: a failed read is a provider error, not a tolerated
 * detail. `config.baseUrl` is validated before the key is sent (https, or
 * http on a loopback host; no user info, query or fragment).
 *
 * When the host runs DSH's own `deepseekAccount` service, its signed-in
 * Platform grant is read first: that is the same account and balance the
 * harness's settings show, and its token is not an API key (the public
 * `/user/balance` endpoint rejects it). The API-key path remains for hosts
 * without that service (the standalone desktop panel) and for a signed-out
 * account that still has a key configured.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   refs?: string[],
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 *   service?: { getBalance: (client: { version: string, locale: string, timezoneOffsetSeconds: number }) => Promise<unknown> } | null,
 *   locale?: string,
 *   version?: string,
 * }} input
 */
export async function readDeepSeek(input) {
	const { config, resolveCredential, fetchImpl = fetch } = input;
	const warn = warnSink(input.warn);
	const service = input.service ?? null;
	if (service !== null && typeof service.getBalance === "function") {
		let outcome = null;
		try {
			outcome = await service.getBalance({
				version: typeof input.version === "string" && input.version !== "" ? input.version : PLUGIN_VERSION,
				locale: typeof input.locale === "string" && input.locale !== "" ? input.locale : "en",
				timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
			});
		} catch {
			// A broken account service only loses this source; the key path below
			// still answers, and an empty result reports a normal setup error.
			outcome = null;
		}
		if (outcome !== null && typeof outcome === "object" && outcome.status === "ready" && Array.isArray(outcome.value)) {
			const reading = normalizeDeepseekAccountBalance(outcome.value, outcome.bonusWallets);
			return {
				...providerInfo("deepseek"),
				status: "ok",
				account: { ref: "deepseekAccount", id: null, name: "" },
				plan: null,
				source: "account:deepseek",
				requested: null,
				fallback: null,
				balance: {
					amount: reading.amount,
					currency: reading.currency,
					labelKey: "balance.deepseek",
					source: "dsh-account",
					details: { granted: reading.granted, toppedUp: reading.toppedUp }
				},
				windows: [],
				meta: { account: true }
			};
		}
		if (outcome !== null && typeof outcome === "object" && outcome.status === "failed") {
			// The account is signed in but the Platform query failed: say so
			// instead of trying a key that is a different credential anyway.
			// The service answers `failed` for every non-auth failure (network,
			// timeout, 5xx, a changed response schema) and DSH's own account
			// page keeps its last numbers through one, so the read is transient
			// for the host too: the last good balance stays on screen and the
			// next poll retries. A rejected grant never lands here — the
			// service expires it and answers null, which falls to the key path.
			throw new ProviderError("api-error", "DeepSeek account: balance query failed", { transient: true });
		}
	}
	const refs = uniqueStrings(Array.isArray(input.refs) ? input.refs : [config.apiKeyEnv, ...DEEPSEEK_KNOWN_REFS]).filter(isCredentialRefName);
	const credential = await resolveCredential(refs);
	if (credential === null) {
		const primary = refs[0] ?? DEFAULT_DEEPSEEK_API_KEY_ENV;
		throw new ProviderError(
			"no-credential",
			service === null
				? `DeepSeek: no API key (set ${primary})`
				: `DeepSeek: not signed in to the DSH account, and no API key (sign in to DeepSeek in DSH, or set ${primary})`,
			{
				account: { ref: primary, id: null, name: "" },
				meta: { balanceSetup: "no-credential" }
			}
		);
	}

	const baseUrl = pickBaseUrl([["deepseekBaseUrl", config.baseUrl]], DEFAULT_DEEPSEEK_BASE_URL, warn);
	const payload = await fetchJson(fetchImpl, deepseekBalanceUrl(baseUrl), {
		headers: {
			Authorization: `Bearer ${credential.value}`,
			Accept: "application/json",
			"User-Agent": "dsh-multi-provider-usage"
		}
	}, "DeepSeek");
	const reading = normalizeDeepseekBalance(payload);
	return {
		...providerInfo("deepseek"),
		status: "ok",
		account: { ref: credential.ref, id: null, name: "" },
		plan: null,
		source: `credential:${credential.ref}`,
		requested: null,
		fallback: null,
		balance: {
			amount: reading.amount,
			currency: reading.currency,
			labelKey: "balance.deepseek",
			source: "api:user/balance",
			details: {
				...(reading.granted === null ? {} : { granted: reading.granted }),
				...(reading.toppedUp === null ? {} : { toppedUp: reading.toppedUp }),
				...(reading.available ? {} : { available: false })
			}
		},
		windows: [],
		meta: { baseUrl }
	};
}
