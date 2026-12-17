// Provider adapter: the DeepSeek balance read. Unlike the other providers
// DeepSeek has no plan windows at all: `GET /user/balance` is the whole
// metric, so the tests pin the URL builder, the string-amount parsing, the
// credential chain and that a rejected key never leaks into an error.

import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonResponse, loadProviders } from "./support/harness.mjs";

const providers = await loadProviders();

/** A resolver over one credential map. */
function resolver(map = {}) {
	return async (refs) => {
		for (const ref of refs) {
			if (Object.hasOwn(map, ref)) return { ref, value: map[ref] };
		}
		return null;
	};
}

/** The documented payload: amounts are strings, one row per currency. */
function balanceFixture(overrides = {}) {
	return {
		is_available: true,
		balance_infos: [{
			currency: "CNY",
			total_balance: "110.00",
			granted_balance: "10.00",
			topped_up_balance: "100.00",
			...overrides
		}]
	};
}

/** A fetch stub that records the requests and answers the given response. */
function stubFetch(respond) {
	const calls = [];
	const fetchImpl = async (url, init) => {
		calls.push({ url: String(url), init });
		return respond(String(url), init);
	};
	return { calls, fetchImpl };
}

test("the balance URL follows the host, the chat /v1 prefix or an explicit path", () => {
	assert.equal(providers.deepseekBalanceUrl(""), "https://api.deepseek.com/user/balance");
	assert.equal(providers.deepseekBalanceUrl("https://api.deepseek.com/"), "https://api.deepseek.com/user/balance");
	assert.equal(providers.deepseekBalanceUrl("https://api.deepseek.com/v1"), "https://api.deepseek.com/user/balance");
	assert.equal(providers.deepseekBalanceUrl("https://api.deepseek.com/user/balance"), "https://api.deepseek.com/user/balance");
	assert.equal(providers.deepseekBalanceUrl("https://proxy.example/deepseek"), "https://proxy.example/deepseek/user/balance");
});

test("balance_infos rows are parsed from strings and the first usable currency wins", () => {
	const reading = providers.normalizeDeepseekBalance({
		is_available: false,
		balance_infos: [
			{ currency: "", total_balance: "not-a-number" },
			{ currency: "USD", total_balance: "1.25", granted_balance: "0.25", topped_up_balance: "1.00" },
			{ currency: "CNY", total_balance: "9.00" }
		]
	});
	assert.deepEqual(reading, { amount: 1.25, currency: "USD", granted: 0.25, toppedUp: 1, available: false });
	// The vendor's default currency when a row omits it.
	assert.equal(providers.normalizeDeepseekBalance({ balance_infos: [{ total_balance: "7" }] }).currency, "CNY");
	// No usable row is an error, not an empty card.
	assert.throws(() => providers.normalizeDeepseekBalance({ balance_infos: [] }), /no balance/);
	assert.throws(() => providers.normalizeDeepseekBalance(null), /no balance/);
});

test("a successful read returns a balance-only provider: no windows, the currency and the split", async () => {
	const { calls, fetchImpl } = stubFetch(() => jsonResponse(balanceFixture()));
	const result = await providers.readDeepSeek({
		config: { apiKeyEnv: "DEEPSEEK_API_KEY", baseUrl: "" },
		resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-deepseek" }),
		fetchImpl
	});
	assert.equal(calls.length, 1);
	assert.equal(calls[0].url, "https://api.deepseek.com/user/balance");
	assert.equal(calls[0].init.headers.Authorization, "Bearer sk-deepseek");
	assert.equal(result.id, "deepseek");
	assert.equal(result.name, "DeepSeek");
	assert.equal(result.status, "ok");
	assert.deepEqual(result.windows, [], "DeepSeek has no plan windows");
	assert.equal(result.balance.amount, 110);
	assert.equal(result.balance.currency, "CNY");
	assert.equal(result.balance.labelKey, "balance.deepseek");
	assert.deepEqual(result.balance.details, { granted: 10, toppedUp: 100 });
	assert.equal(result.meta.baseUrl, "https://api.deepseek.com");
	assert.equal(calls[0].init.headers.Authorization.includes("sk-deepseek"), true);
});

test("is_available false is kept as a flag instead of hidden", async () => {
	const { fetchImpl } = stubFetch(() => jsonResponse({ ...balanceFixture({ total_balance: "0.42" }), is_available: false }));
	const result = await providers.readDeepSeek({
		config: {},
		resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-deepseek" }),
		fetchImpl
	});
	assert.equal(result.balance.amount, 0.42);
	assert.equal(result.balance.details.available, false);
});

test("a missing key names the ref and marks the balance as a setup problem", async () => {
	await assert.rejects(
		() => providers.readDeepSeek({ config: {}, resolveCredential: resolver({}) }),
		(error) => {
			assert.equal(error.code, "no-credential");
			assert.match(error.message, /DEEPSEEK_API_KEY/);
			assert.deepEqual(error.account, { ref: "DEEPSEEK_API_KEY", id: null, name: "" });
			assert.equal(error.meta.balanceSetup, "no-credential");
			return true;
		}
	);
});

test("a rejected key reports the status without echoing the key", async () => {
	const { fetchImpl } = stubFetch(() => jsonResponse({ error: { message: "Authentication Fails" } }, 401));
	await assert.rejects(
		() => providers.readDeepSeek({
			config: {},
			resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-very-secret" }),
			fetchImpl
		}),
		(error) => {
			assert.equal(error.httpStatus, 401);
			assert.doesNotMatch(error.message, /sk-very-secret/);
			return true;
		}
	);
});

test("an unsafe base URL is ignored with a warning, the official host is used", async () => {
	const warnings = [];
	const { calls, fetchImpl } = stubFetch(() => jsonResponse(balanceFixture()));
	await providers.readDeepSeek({
		config: { baseUrl: "http://plain.example.com" },
		resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-deepseek" }),
		fetchImpl,
		warn: (message) => warnings.push(message)
	});
	assert.equal(calls[0].url, "https://api.deepseek.com/user/balance");
	assert.equal(warnings.length, 1);
	assert.match(warnings[0], /deepseekBaseUrl/);
});

test("a signed-in DSH account answers before any API key", async () => {
	const seen = [];
	const service = {
		getBalance: async (client) => {
			seen.push(client);
			return {
				status: "ready",
				value: [{ currency: "CNY", balance: "50.00" }],
				bonusWallets: [{ currency: "CNY", balance: "5.00" }]
			};
		}
	};
	const result = await providers.readDeepSeek({
		config: {},
		service,
		locale: "zh",
		version: "9.9.9",
		// The account path must not need a key, nor touch the public API.
		resolveCredential: async () => { throw new Error("must not resolve a key"); },
		fetchImpl: async () => { throw new Error("must not hit the API"); }
	});
	assert.equal(result.source, "account:deepseek");
	assert.equal(result.balance.amount, 55);
	assert.equal(result.balance.currency, "CNY");
	assert.equal(result.balance.source, "dsh-account");
	assert.deepEqual(result.balance.details, { granted: 5, toppedUp: 50 });
	assert.deepEqual(result.windows, []);
	assert.equal(seen[0].locale, "zh");
	assert.equal(seen[0].version, "9.9.9");
	assert.equal(typeof seen[0].timezoneOffsetSeconds, "number");
});

test("a signed-out account falls back to the configured key", async () => {
	const service = { getBalance: async () => null };
	const { fetchImpl } = stubFetch(() => jsonResponse(balanceFixture()));
	const result = await providers.readDeepSeek({
		config: {},
		service,
		resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-deepseek" }),
		fetchImpl
	});
	assert.equal(result.source, "credential:DEEPSEEK_API_KEY");
	assert.equal(result.balance.amount, 110);
});

test("a failed account query is reported instead of trying another credential", async () => {
	const service = { getBalance: async () => ({ status: "failed" }) };
	await assert.rejects(
		() => providers.readDeepSeek({ config: {}, service, resolveCredential: resolver({ DEEPSEEK_API_KEY: "sk-deepseek" }) }),
		/balance query failed/
	);
});

test("account wallets add recharge and bonus per currency", () => {
	assert.deepEqual(
		providers.normalizeDeepseekAccountBalance(
			[{ currency: "USD", balance: "1.50" }, { currency: "USD", balance: "0.50" }, { currency: "CNY", balance: "9" }],
			[{ currency: "USD", balance: "0.25" }]
		),
		{ amount: 2.25, currency: "USD", granted: 0.25, toppedUp: 2, available: true }
	);
	// No wallet at all is still a valid zero reading, not a crash.
	assert.deepEqual(
		providers.normalizeDeepseekAccountBalance([], []),
		{ amount: 0, currency: "CNY", granted: 0, toppedUp: 0, available: true }
	);
});
