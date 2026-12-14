// The DeepSeek account is pay-as-you-go: it reports no usage window, so the
// wallet balance is the only way to know a fallback would fail. The gate caches
// the host account service read and must never treat an unknown balance as zero.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	ACCOUNT_BALANCE_MAX_AGE_MS,
	ACCOUNT_BALANCE_REFRESH_MS,
	accountBalanceUsable,
	createDeepseekAccountGate
} from "../lib/deepseek-account.js";

const T0 = 1_000_000;

const zero = () => ({ status: "ready", value: [{ currency: "CNY", balance: "0E-16" }], bonusWallets: [] });
const funded = () => ({
	status: "ready",
	value: [{ currency: "CNY", balance: "12.50" }],
	bonusWallets: [{ currency: "CNY", balance: "0.00" }]
});

function deferred() {
	let resolve;
	let reject;
	const promise = new Promise((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

test("wallet usability treats only a known empty balance as empty", () => {
	assert.equal(accountBalanceUsable(null), null);
	assert.equal(accountBalanceUsable(undefined), null);
	assert.equal(accountBalanceUsable({ status: "failed" }), null);
	assert.equal(accountBalanceUsable({ status: "ready", value: [], bonusWallets: [] }), null);
	assert.equal(accountBalanceUsable({ status: "ready", value: [{ currency: "CNY", balance: "0.00" }] }), false);
	assert.equal(accountBalanceUsable(zero()), false);
	assert.equal(accountBalanceUsable(funded()), true);
	assert.equal(accountBalanceUsable({
		status: "ready",
		value: [{ currency: "CNY", balance: "0" }],
		bonusWallets: [{ currency: "CNY", balance: "0.01" }]
	}), true, "a bonus wallet can pay too");
	assert.equal(accountBalanceUsable({
		status: "ready",
		value: [{ currency: "CNY", balance: "not-a-number" }]
	}), null, "an unparseable wallet is unknown, not empty");
	assert.equal(accountBalanceUsable({
		status: "ready",
		value: [{ currency: "CNY", balance: "1" }, { currency: "USD" }]
	}), true, "one positive wallet is enough");
});

test("an empty wallet blocks only the DeepSeek account, and only while the read is fresh", async () => {
	let clock = T0;
	const gate = createDeepseekAccountGate({
		readBalance: async () => zero(),
		now: () => clock,
		logger: { warn() {} }
	});
	assert.equal(gate.blocked("deepseek-account"), false, "unknown before the first read");
	await gate.refresh();
	assert.equal(gate.blocked("deepseek-account"), true);
	assert.equal(gate.blocked("deepseek-official"), true, "the installed DeepSeek route bills the same wallet");
	assert.equal(gate.blocked("opencode-go"), false);
	assert.deepEqual(gate.snapshot(), { provider: "deepseek-account", usable: false, at: T0 });

	clock += ACCOUNT_BALANCE_MAX_AGE_MS + 1;
	assert.equal(gate.blocked("deepseek-account"), false, "a stale read is unknown again");
	assert.equal(gate.blocked("deepseek-official"), false);
});

test("refreshes are throttled, can be forced, and share one in-flight read", async () => {
	let clock = T0;
	let reads = 0;
	const pending = deferred();
	const gate = createDeepseekAccountGate({
		readBalance: () => {
			reads += 1;
			return pending.promise;
		},
		now: () => clock,
		logger: { warn() {} }
	});
	const first = gate.refresh();
	const second = gate.refresh();
	assert.equal(reads, 1, "concurrent refreshes share one read");
	assert.equal(second, first, "concurrent refreshes share one promise");
	pending.resolve(zero());
	assert.deepEqual(await second, { at: T0, usable: false }, "a shared refresh returns the published state");
	await first;
	assert.equal(reads, 1);

	clock += 1_000;
	assert.equal(await gate.refresh(), null, "a refresh inside the interval is skipped");
	assert.equal(reads, 1);
	await gate.refresh({ force: true });
	assert.equal(reads, 2);
	assert.equal(gate.blocked("deepseek-account"), true);

	clock += ACCOUNT_BALANCE_REFRESH_MS - 1;
	assert.equal(await gate.refresh(), null);
	assert.equal(reads, 2, "without force the interval still applies");
	clock += 1;
	await gate.refresh();
	assert.equal(reads, 3, "the interval is measured from the last read");
});

test("a failed read keeps the last known result instead of unblocking", async () => {
	let clock = T0;
	let mode = "empty";
	const gate = createDeepseekAccountGate({
		readBalance: async () => {
			if (mode === "error") throw new Error("network down");
			if (mode === "funded") return funded();
			return zero();
		},
		now: () => clock,
		logger: { warn() {} }
	});
	await gate.refresh();
	assert.equal(gate.blocked("deepseek-account"), true);
	clock += ACCOUNT_BALANCE_REFRESH_MS;
	mode = "error";
	await gate.refresh();
	assert.equal(gate.blocked("deepseek-account"), true, "the cached empty wallet still blocks");
	clock += ACCOUNT_BALANCE_REFRESH_MS;
	mode = "funded";
	await gate.refresh();
	assert.equal(gate.blocked("deepseek-account"), false, "a funded read unblocks");
});

test("signed out clears the cached wallet and clear() drops an in-flight read", async () => {
	let clock = T0;
	let balance = zero();
	const gate = createDeepseekAccountGate({
		readBalance: async () => balance,
		now: () => clock,
		logger: { warn() {} }
	});
	await gate.refresh();
	assert.equal(gate.blocked("deepseek-account"), true);
	balance = null;
	clock += ACCOUNT_BALANCE_REFRESH_MS;
	await gate.refresh();
	assert.equal(gate.blocked("deepseek-account"), false);
	assert.equal(gate.snapshot().usable, null);

	const pending = deferred();
	const stale = createDeepseekAccountGate({
		readBalance: () => pending.promise,
		now: () => clock,
		logger: { warn() {} }
	});
	const read = stale.refresh();
	stale.clear();
	pending.resolve(zero());
	await read;
	assert.equal(stale.blocked("deepseek-account"), false, "a read started before clear must not publish");
	assert.equal(stale.snapshot().usable, null);
});
