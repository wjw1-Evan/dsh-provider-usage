/**
 * DeepSeek account wallet balance gating for automatic failover.
 *
 * The `deepseek-account` provider is pay-as-you-go: unlike a subscription it
 * reports no usage window, so a spent wallet only surfaces as a failed request.
 * The host's account service already knows the Platform wallet balances; this
 * module keeps the latest read and lets failover consult it synchronously while
 * refreshing in the background. Unknown, failed, and stale reads never block a
 * route — the gate only excludes an account that is known to be empty.
 */

/**
 * Provider ids whose wallet gates automatic failover. `deepseek-official` is
 * the route the installed DeepSeek LLM adapter registers; `deepseek-account`
 * is the account-shaped id used by the host account surface. Both bill the
 * same Platform wallet.
 */
export const DEEPSEEK_ACCOUNT_PROVIDERS = Object.freeze(["deepseek-account", "deepseek-official"]);
/** The account label used by diagnostics and the snapshot. */
export const DEEPSEEK_ACCOUNT_PROVIDER = DEEPSEEK_ACCOUNT_PROVIDERS[0];
const DEEPSEEK_ACCOUNT_PROVIDER_SET = new Set(DEEPSEEK_ACCOUNT_PROVIDERS);
/** Re-read the wallet balance at most this often while failover is active. */
export const ACCOUNT_BALANCE_REFRESH_MS = 60_000;
/** A result older than this is unknown again, so a blocked route gets retried. */
export const ACCOUNT_BALANCE_MAX_AGE_MS = 10 * 60_000;

/** Parse one wallet's decimal string; null when the value is not usable. */
function walletAmount(wallet) {
	if (wallet === null || typeof wallet !== "object") return null;
	if (typeof wallet.balance !== "string" || wallet.balance.trim().length === 0) return null;
	const amount = Number(wallet.balance);
	return Number.isFinite(amount) ? amount : null;
}

/**
 * Whether a Platform balance result leaves the account able to pay.
 *
 * @param {any} balance - `getBalance` result: ready wallets, failed, or null.
 * @returns {boolean | null} true when any recharge or bonus wallet holds a
 *   positive amount, false when every wallet is zero or negative, and null
 *   when the result is missing, failed, empty, or not parseable (unknown —
 *   the caller must not block on it).
 */
export function accountBalanceUsable(balance) {
	if (balance === null || typeof balance !== "object" || balance.status !== "ready") return null;
	const wallets = [
		...(Array.isArray(balance.value) ? balance.value : []),
		...(Array.isArray(balance.bonusWallets) ? balance.bonusWallets : [])
	];
	let observed = false;
	let unknown = false;
	for (const wallet of wallets) {
		const amount = walletAmount(wallet);
		if (amount === null) {
			unknown = true;
			continue;
		}
		observed = true;
		// Either wallet kind can pay, in either currency: one positive balance
		// is enough to keep the account usable.
		if (amount > 0) return true;
	}
	if (!observed || unknown) return null;
	return false;
}

/** A positive finite duration, or the fallback. */
function duration(value, fallback) {
	return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Cache one account's wallet balance for failover.
 *
 * @param {{
 *   readBalance?: () => Promise<any>,
 *   logger?: any,
 *   now?: () => number,
 *   refreshMs?: number,
 *   maxAgeMs?: number
 * }} [options]
 * @returns {{
 *   blocked: (providerId: any) => boolean,
 *   refresh: (options?: { force?: boolean }) => Promise<any>,
 *   snapshot: () => { provider: string, usable: boolean | null, at: number | null },
 *   clear: () => void
 * }}
 */
export function createDeepseekAccountGate(options = {}) {
	const readBalance = typeof options.readBalance === "function" ? options.readBalance : null;
	const logger = options.logger ?? null;
	const now = typeof options.now === "function" ? options.now : Date.now;
	const refreshMs = duration(options.refreshMs, ACCOUNT_BALANCE_REFRESH_MS);
	const maxAgeMs = duration(options.maxAgeMs, ACCOUNT_BALANCE_MAX_AGE_MS);
	/** @type {{ at: number, usable: boolean | null } | null} */
	let state = null;
	let attemptedAt = 0;
	/** @type {Promise<any> | null} */
	let inFlight = null;
	// Bumped by clear(): a read that started before a sign-out must not publish
	// the previous account's balance afterwards.
	let generation = 0;

	const note = (message) => {
		try {
			if (typeof logger?.warn === "function") {
				logger.warn(`dsh-multi-provider-usage: failover: ${message}`);
			}
		} catch {
			// logging is best-effort
		}
	};

	const publish = (usable) => {
		const previous = state === null ? null : state.usable;
		state = { at: now(), usable };
		if (usable === false && previous !== false) {
			note("deepseek-account wallet is empty; excluding it from automatic candidates");
		} else if (usable === true && previous === false) {
			note("deepseek-account wallet is funded again; candidates may use it");
		}
	};

	const run = async (token) => {
		if (readBalance === null) return null;
		let balance;
		try {
			balance = await readBalance();
		} catch (error) {
			// A failed read is not a zero balance: keep the previous result (it
			// ages out on its own) and try again on a later refresh.
			note(`deepseek-account balance read failed: ${error instanceof Error ? error.message : String(error)}`);
			return null;
		}
		if (token !== generation) return null;
		// null means signed out or the grant changed: forget the cached wallet,
		// since it describes an account that is no longer active.
		if (balance === null) {
			state = { at: now(), usable: null };
			return state;
		}
		const usable = accountBalanceUsable(balance);
		if (usable === null) return null;
		publish(usable);
		return state;
	};

	const refresh = (refreshOptions = {}) => {
		if (readBalance === null) return Promise.resolve(null);
		// A forced refresh joins an in-flight read instead of stacking one.
		if (inFlight !== null) return inFlight;
		const time = now();
		if (refreshOptions.force !== true && time - attemptedAt < refreshMs) return Promise.resolve(null);
		attemptedAt = time;
		const token = generation;
		const promise = run(token);
		const wrapped = promise.finally(() => {
			if (inFlight === wrapped) inFlight = null;
		});
		inFlight = wrapped;
		return wrapped;
	};

	return {
		/** Whether this provider must be skipped right now (synchronous cache read). */
		blocked(providerId) {
			if (!DEEPSEEK_ACCOUNT_PROVIDER_SET.has(providerId)) return false;
			if (state === null || state.usable !== false) return false;
			return now() - state.at <= maxAgeMs;
		},
		refresh,
		/** Public, JSON-safe view for diagnostics and tests. */
		snapshot() {
			return {
				provider: DEEPSEEK_ACCOUNT_PROVIDER,
				usable: state === null ? null : state.usable,
				at: state === null ? null : state.at
			};
		},
		/** Forget the cached balance (sign-out, account switch, dispose). */
		clear() {
			generation += 1;
			state = null;
			attemptedAt = 0;
		}
	};
}
