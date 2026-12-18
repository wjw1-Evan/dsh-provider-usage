// @ts-check
/**
 * The prepaid balance reader: one credential at a time, tries every usable
 * grant and reports the first answer that is not a 401/403.
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

import { ConsoleError } from "./constants.js";
import { readErrorSummary, readJsonWithLimit, ResponseTooLargeError, retryAfterMs } from "./http.js";
import { finite } from "./numeric.js";
import { consoleBaseUrl, requestSignal } from "./url.js";
import { resolveOpencodeConsoleCredentials } from "./credentials.js";

/** Fetch and normalize the billing status for one credential. */
export async function fetchOpencodeBalance(config, credential, fetchImpl, signal = null, warn = null) {
	const baseUrl = consoleBaseUrl(config, credential, warn);
	const headers = {
		Accept: "application/json",
		Authorization: `Bearer ${credential.token}`
	};
	if (typeof credential.orgId === "string" && credential.orgId.length > 0) {
		headers["x-org-id"] = credential.orgId;
	}
	let res;
	try {
		res = await fetchImpl(`${baseUrl}/console/api/billing/status`, {
			headers,
			// Never follow a redirect: it could forward the bearer token to
			// another origin. A 3xx is reported as an error instead.
			redirect: "manual",
			signal: requestSignal(signal)
		});
	} catch (error) {
		throw new ConsoleError("network-error", `OpenCode balance: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!res.ok) {
		if (res.status >= 300 && res.status < 400) {
			await res.body?.cancel?.().catch(() => {});
			throw new ConsoleError("http-error", `OpenCode balance ${res.status}: unexpected redirect — opencodeConsoleBaseUrl must point at the console origin itself`, res.status);
		}
		if (res.status === 401 || res.status === 403) {
			throw new ConsoleError(
				"console-unauthorized",
				`OpenCode balance ${res.status}: the saved OpenCode Console session is expired or not a Console login — run \`opencode auth login\` again (or set OPENCODE_CONSOLE_TOKEN) [source: ${credential.source}]`,
				res.status
			);
		}
		// The token that was sent is removed from the excerpt exactly: a console
		// that echoes the bearer back in an unusual shape must not leak it. A
		// throttle also records the wait it asked for, for the caller's cadence.
		throw new ConsoleError(
			"http-error",
			`OpenCode balance ${res.status}: ${await readErrorSummary(res, [credential.token])}`,
			res.status,
			res.status === 429 ? retryAfterMs(res.headers?.get?.("retry-after")) : null
		);
	}
	let payload;
	try {
		payload = await readJsonWithLimit(res);
	} catch (error) {
		// Same split as the provider fetch: a capped or unparsable body is the
		// answer, a body that failed mid-transfer is a transient network error.
		if (error instanceof ResponseTooLargeError) throw new ConsoleError("invalid-response", `OpenCode balance: ${error.message}`);
		if (error instanceof SyntaxError) throw new ConsoleError("invalid-response", "OpenCode balance: response is not JSON");
		throw new ConsoleError("network-error", `OpenCode balance: ${error instanceof Error ? error.message : String(error)}`);
	}
	const microCents = finite([payload?.availableMicroCents, payload?.balanceMicroCents]);
	const cents = finite([payload?.availableCents, payload?.balanceCents]);
	const direct = finite([payload?.balance, payload?.available]);
	const amount = microCents !== null ? microCents / 100_000_000 : cents !== null ? cents / 100 : direct;
	if (amount === null) {
		throw new ConsoleError("invalid-response", "OpenCode balance: response has no numeric balance");
	}
	return {
		amount,
		currency: typeof payload?.currency === "string" && payload.currency.length > 0 ? payload.currency : "USD",
		labelKey: "balance.zen",
		source: credential.source,
		details: {
			billingMode: typeof payload?.billingMode === "string" ? payload.billingMode : null,
			mode: typeof payload?.mode === "string" ? payload.mode : null,
			canPurchaseCredits: payload?.canPurchaseCredits === true,
			canEnableAutoRecharge: payload?.canEnableAutoRecharge === true,
			microCents: microCents
		}
	};
}

/**
 * Fetch the OpenCode console billing status and normalize the prepaid balance.
 *
 * `balanceMicroCents` and `availableMicroCents` are 1/100,000,000 USD.
 *
 * Every discovered OAuth session is tried (newest storage first); a stale
 * legacy `auth.json` token therefore cannot hide a live database grant. At
 * most four candidates are tried before the first authentication failure is
 * reported. When only an API-key login exists, the error says so instead of
 * forwarding the key to an endpoint that rejects it.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, orgId?: string, authFile?: string, dbFile?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   fetchImpl?: typeof fetch,
 *   signal?: AbortSignal,
 *   warn?: (message: string) => void,
 * }} input
 */
export async function readOpencodeBalance(input) {
	const { config, resolveCredential, fetchImpl = fetch, signal = null, warn = null } = input;
	const { credentials, apiKey } = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
	if (credentials.length === 0) {
		if (apiKey !== null) {
			throw new ConsoleError(
				"console-api-key",
				"OpenCode balance: the local OpenCode login is an API key, not an OpenCode Console session — run `opencode auth login` and choose the OpenCode Console account (or set OPENCODE_CONSOLE_TOKEN)"
			);
		}
		throw new ConsoleError(
			"no-console-credential",
			"OpenCode balance: no console credential (set OPENCODE_CONSOLE_TOKEN, or sign in with OpenCode)"
		);
	}
	const failures = [];
	for (const credential of credentials.slice(0, 4)) {
		try {
			return await fetchOpencodeBalance(config, credential, fetchImpl, signal, warn);
		} catch (error) {
			const failure = error instanceof Error ? error : new Error(String(error));
			failures.push(failure);
			const status = failure instanceof ConsoleError ? failure.status : null;
			// Only an authentication failure is worth retrying on the next
			// candidate. A network or schema failure is shared by all sources
			// (and a retry would only multiply the wait).
			if (status !== 401 && status !== 403) break;
		}
	}
	const unauthorized = failures.find((failure) => failure instanceof ConsoleError && (failure.status === 401 || failure.status === 403));
	throw unauthorized ?? failures[0];
}
