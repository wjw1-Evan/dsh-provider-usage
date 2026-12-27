import { test } from "node:test";
import assert from "node:assert/strict";
import { readCopilot } from "../lib/providers/copilot.js";

const token = "private-test-token";
const profile = { login: "test-user", email: "private-profile" };
const credits = { product: "Copilot AI Credits", unitType: "ai-credits", grossQuantity: 47.5, netQuantity: 0 };
const legacy = { product: "Copilot", sku: "Copilot Premium Request", unitType: "requests", grossQuantity: 10 };
function wire(...fixtures) {
	const calls = [];
	async function fetchImpl(url, options) {
		calls.push({ url, options });
		const item = fixtures.shift();
		if (item instanceof Error) throw item;
		if (item instanceof Response) return item;
		return Response.json(item);
	}
	return { calls, fetchImpl };
}

test("Copilot sums only personal gross credit usage, with no arbitrary cap, money or user data", async () => {
	const now = new Date();
	const period = now.toISOString().slice(0, 7);
	const { calls, fetchImpl } = wire(profile, {
		user: "Test-User", timePeriod: { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 },
		usageItems: [credits, { ...credits, grossQuantity: 2.25, model: "private-model" },
			{ ...credits, product: "GitHub Models", grossQuantity: 900 }, legacy]
	});
	const result = await readCopilot(token, fetchImpl);
	assert.equal(result.status, "ok");
	assert.deepEqual(result.windows, []);
	assert.equal(result.balance, null);
	assert.deepEqual(result.meta, { usageOnly: true, unit: "credits", used: 49.75, period });
	assert.doesNotMatch(JSON.stringify(result), /test-user|private-/i);
	assert.deepEqual(calls.map(call => call.url), [
		"https://api.github.com/user",
		"https://api.github.com/users/test-user/settings/billing/ai_credit/usage?year=" + now.getUTCFullYear() + "&month=" + (now.getUTCMonth() + 1)
	]);
	for (const { options } of calls) {
		assert.equal(options.redirect, "manual");
		assert.equal(options.headers.Authorization, "Bearer " + token);
		assert.equal(options.headers.Accept, "application/vnd.github+json");
		assert.equal(options.headers["X-GitHub-Api-Version"], "2026-03-10");
	}
});

test("Copilot uses premium requests only when the personal credits report is empty or unavailable", async () => {
	for (const report of [{ usageItems: [] }, Response.json({}, { status: 404 })]) {
		const { calls, fetchImpl } = wire(profile, report, { usageItems: [legacy, credits, { ...legacy, product: "Spark" }] });
		const result = await readCopilot(token, fetchImpl);
		assert.equal(calls.length, 3);
		assert.match(calls[2].url, /\/premium_request\/usage\?year=/);
		assert.equal(result.meta.used, 10);
		assert.equal(result.meta.unit, "requests");
	}
	const zero = wire(profile, { usageItems: [{ ...credits, grossQuantity: 0 }] });
	assert.equal((await readCopilot(token, zero.fetchImpl)).meta.used, 0);
	assert.equal(zero.calls.length, 2);
	const empty = wire(profile, { usageItems: [] }, { usageItems: [] });
	await assert.rejects(readCopilot(token, empty.fetchImpl), { code: "no-usage" });
});

test("Copilot rejects invalid identities and malformed or mismatched reports", async () => {
	const invalid = wire({ login: "../other-user" });
	await assert.rejects(readCopilot(token, invalid.fetchImpl), { code: "invalid-response" });
	assert.equal(invalid.calls.length, 1);
	for (const report of [
		{}, { usageItems: [{ ...credits, grossQuantity: -1 }] },
		{ usageItems: [{ ...credits, grossQuantity: null }] },
		{ usageItems: [credits], timePeriod: { year: 2000 } },
		{ usageItems: [credits], user: "other-user" }
	]) {
		const { calls, fetchImpl } = wire(profile, report);
		await assert.rejects(readCopilot(token, fetchImpl), { code: "invalid-response" });
		assert.equal(calls.length, 2);
	}
});

test("Copilot never follows redirects, reuses unrelated tokens or reflects private error text", async () => {
	const missing = wire();
	await assert.rejects(readCopilot("", missing.fetchImpl), { code: "invalid-credential" });
	assert.equal(missing.calls.length, 0);
	for (const status of [301, 401, 403, 429, 500, null]) {
		const failure = status === null ? new Error(token) : Response.json({ message: token }, { status });
		const { calls, fetchImpl } = wire(profile, failure);
		await assert.rejects(readCopilot(token, fetchImpl), error => {
			assert.doesNotMatch(String(error) + JSON.stringify(error), /private-|test-user/);
			assert.equal(error.transient, status === 429 || status === 500 || status === null);
			return true;
		});
		assert.equal(calls.length, 2);
	}
});
