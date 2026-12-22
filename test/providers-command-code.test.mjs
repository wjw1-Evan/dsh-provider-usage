// Provider adapters: the Command Code billing read and its failure classes.

// Every test uses the hermetic wire from support/harness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
	commandCodeFixture,
	jsonResponse,
	installWire,
	loadProviders
} from "./support/harness.mjs";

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

/** Write an OpenCode-shaped credential database for the balance tests. */
function writeOpencodeDb(path, grants) {
	const db = new DatabaseSync(path);
	try {
		db.exec("CREATE TABLE credential (id TEXT PRIMARY KEY, integration_id TEXT, value TEXT, active INTEGER, time_created INTEGER)");
		const insert = db.prepare("INSERT INTO credential (id, integration_id, value, active, time_created) VALUES (?, ?, ?, ?, ?)");
		grants.forEach((entry, index) => {
			const grant = entry.grant ?? entry;
			insert.run(`cred-${index}`, "opencode", JSON.stringify(grant), entry.active ?? 1, Date.now() + index);
		});
	} finally {
		db.close();
	}
}

/** Provider config for an OpenCode GO balance test. */
function opencodeGoConfig(consoleConfig) {
	return {
		source: "builtin",
		apiKeyEnv: "OPENCODE_GO_API_KEY",
		baseUrl: "https://opencode.ai/inference/go",
		console: { enabled: true, apiKeyEnv: "MISSING_CONSOLE_REF", ...consoleConfig }
	};
}

test("readCommandCode derives the monthly, 5-hour and weekly windows", async () => {
	installWire({ commandCode: commandCodeFixture() });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY", baseUrl: "https://api.commandcode.ai" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});

	assert.equal(result.id, "command-code");
	assert.equal(result.account.name, "Evan");
	assert.equal(result.plan.name, "GOAT");
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly", "monthly"]);
	const monthly = result.windows.find((window) => window.key === "monthly");
	// 35.0602549663 plan credits of a 70-credit GOAT plan: purchased/free
	// credits are excluded from the plan bar even though totalCost (37.616)
	// includes them.
	assert.equal(Math.round(monthly.percent * 100) / 100, 50.09);
	assert.equal(result.meta.monthly.planUsed, 35.0602549663);
	assert.equal(result.meta.monthly.cap, 70);
	assert.equal(result.meta.monthly.used, 37.6160132923, "meta.used keeps the whole billing-period spend");
	assert.equal(monthly.resetsAt, "2026-11-30T16:48:56.000Z");
	assert.equal(monthly.tokensUsed, 1977073179, "the billing-period token count rides on the monthly window");
	const fiveHour = result.windows.find((window) => window.key === "five-hour");
	assert.equal("tokensUsed" in fiveHour, false, "no vendor reports 5h tokens; the field stays absent");
	assert.equal(fiveHour.used, 0, "the 5h window carries its absolute credit usage");
	assert.equal(fiveHour.cap, 14, "and its credit cap");
	assert.equal(fiveHour.unit, "credits", "the pair is labeled as credits, not tokens");
	const weekly = result.windows.find((window) => window.key === "weekly");
	assert.equal(weekly.percent, 100);
	assert.equal(weekly.status, "exceeded");
	assert.equal(weekly.used, 35.0812761796);
	assert.equal(weekly.cap, 35);
	assert.equal(weekly.unit, "credits");
	assert.equal(weekly.resetsAt, new Date(1794070179518).toISOString());
	assert.deepEqual(result.meta.period, {
		start: "2026-10-31T16:48:56.000Z",
		end: "2026-11-30T16:48:56.000Z"
	});
	assert.equal(result.meta.monthly.purchased, 7.444241674);
	assert.equal(result.balance.labelKey, "balance.extra");
	assert.equal(result.balance.amount, 7.444241674);
	assert.equal(result.balance.currency, "USD");
	assert.deepEqual(result.balance.details, { purchased: 7.444241674, free: 0 });
});

test("an unscoped usage summary does not feed the monthly bar or its token count", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			summary: { ...fixture.summary, periodStart: undefined, periodBasis: "last-7-days", totalCost: 3, totalTokens: 12345 }
		},
		commandCodeFail: "/v1/billing/subscriptions"
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY", baseUrl: "https://api.commandcode.ai" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly"], "no monthly window from an unscoped summary");
	assert.equal(result.meta.monthly.percent, null);
	assert.equal(result.meta.monthly.periodBasis, "last-7-days");
	assert.equal(result.meta.projection.runsOutInDays, null, "the projection does not use unscoped spend either");
});

test("readCommandCode falls back to tokensIn + tokensOut when the summary omits totalTokens", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			summary: { ...fixture.summary, totalTokens: undefined, totalTokensIn: 1000, totalTokensOut: 2000 }
		}
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	const monthly = result.windows.find((body) => body.key === "monthly");
	assert.equal(monthly.tokensUsed, 3000, "in + out fills in for a missing combined field");
});

test("readCommandCode fails loudly without a credential or auth file", async () => {
	installWire({});
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY", baseUrl: "https://api.commandcode.ai", authFile: "/nonexistent/auth.json" },
			resolveCredential: resolver({})
		}),
		(error) => error.code === "no-credential"
	);
});

test("a Command Code 200 success:false envelope is reported as the vendor's error", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			credits: { success: false, error: { message: "rate limited, retry later" } }
		}
	});
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.match(error.message, /rate limited, retry later/, "the interface-level reason is not swallowed");
			return true;
		}
	);
});

test("a failed subscription still scopes the month to the summary's own period", async () => {
	installWire({ commandCodeFail: "/v1/billing/subscriptions" });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	const monthly = result.windows.find((window) => window.key === "monthly");
	// No plan id (the subscription is the only source), so the plan-scoped
	// spend + remaining pair drives the bar: 35.0603 / (35.0603 + 34.9187).
	assert.equal(Math.round(monthly.percent * 100) / 100, 50.1);
	assert.equal(result.meta.monthly.planUsed, 35.0602549663);
	assert.equal(result.meta.monthly.cap, 69.9789787867);
});

test("a Command Code read that only failed on the wire is marked transient", async () => {
	installWire({ commandCodeFail: "/v1/", commandCodeFailError: new Error("fetch failed") });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "read-failed");
			assert.equal(error.transient, true, "the host may fall back to the last good read");
			assert.match(error.message, /fetch failed/);
			return true;
		}
	);
});

test("a rejected Command Code key is not transient", async () => {
	installWire({ commandCodeFail: "/v1/", commandCodeFailStatus: 401 });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.notEqual(error.transient, true, "a setup failure must reach the user");
			assert.match(error.message, /401/);
			return true;
		}
	);
});

test("a transient partial Command Code failure stays out of meta.errors", async () => {
	// whoami failing on the wire leaves the quota windows intact: the read is
	// still usable, so no amber dot, no "fetch failed" in the tooltip.
	installWire({ commandCodeFail: "/v1/whoami", commandCodeFailError: new Error("fetch failed") });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.ok(result.windows.length > 0);
	assert.deepEqual(result.meta.errors, []);
});

test("a rejected partial Command Code call is still reported", async () => {
	installWire({ commandCodeFail: "/v1/whoami", commandCodeFailStatus: 403 });
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.errors.length, 1);
	assert.match(result.meta.errors[0], /v1\/whoami/);
});

test("a credits response that is empty is not transient", async () => {
	// The call answered, it just had nothing usable: an error card is right.
	installWire({ commandCode: { ...commandCodeFixture(), credits: { credits: {} } } });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.notEqual(error.transient, true);
			return true;
		}
	);
});

test("a Command Code credits failure names the cause instead of a generic empty response", async () => {
	installWire({ commandCodeFail: "/v1/billing/credits" });
	await assert.rejects(
		providers.readCommandCode({
			config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
			resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
		}),
		(error) => {
			assert.equal(error.code, "invalid-response");
			assert.match(error.message, /no usable quota windows/);
			assert.match(error.message, /v1\/billing\/credits 500/, "the underlying 500 is part of the message");
			assert.match(error.meta.balanceError, /^Command Code balance: .*credits/, "the header badge can explain the missing balance");
			return true;
		}
	);
});

test("a Command Code credits response without top-up pools reports no balance", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			credits: { credits: { monthlyCredits: 34.9 }, windowLimits: fixture.credits.windowLimits }
		}
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.ok(result.windows.length > 0, "the quota windows still render");
	assert.equal(result.balance, null);
	assert.equal(result.meta.balanceMissing, true);
	assert.equal(result.meta.balanceError, undefined);
});

// ── Security audit regressions (audits/2026-12-04-security-audit.md, "providers") ──

test("P-M1 one unusable Command Code rolling window costs only that window", async () => {
	const fixture = commandCodeFixture();
	installWire({
		commandCode: {
			...fixture,
			credits: {
				...fixture.credits,
				windowLimits: {
					...fixture.credits.windowLimits,
					// A reset time beyond the Date range used to throw inside the loop:
					// the whole read failed as a non-transient read-failed and lost the
					// account, the plan and the balance with it.
					fiveHour: { used: 3, cap: 14, exceeded: false, resetAt: 1e20 }
				}
			}
		}
	});
	const result = await providers.readCommandCode({
		config: { apiKeyEnv: "COMMANDCODE_API_KEY" },
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" })
	});
	assert.equal(result.status, "ok");
	assert.deepEqual(result.windows.map((window) => window.key), ["five-hour", "weekly", "monthly"]);
	assert.equal(result.windows[0].resetsAt, null, "the unusable reset time is omitted");
	assert.equal(result.windows[0].percent, (3 / 14) * 100);
	assert.equal(result.windows[1].resetsAt, new Date(1794070179518).toISOString(), "the other rolling window is intact");
	assert.equal(result.account.name, "Evan");
	assert.equal(result.plan.name, "GOAT");
	assert.equal(result.balance.amount, 7.444241674);
});

async function readBillingRoutes(status, orgId) {
	const fixture = commandCodeFixture();
	fixture.whoami.org = { id: orgId };
	const calls = [];
	const result = await providers.readCommandCode({
		config: {},
		resolveCredential: resolver({ COMMANDCODE_API_KEY: "sk-cc" }),
		fetchImpl: async (url) => {
			const { pathname, search } = new URL(url);
			calls.push(pathname + search);
			if (pathname === "/v1/whoami" && status !== 200) return jsonResponse({}, status);
			if (pathname.endsWith("/whoami")) return jsonResponse(fixture.whoami);
			if (pathname.endsWith("/subscriptions")) return jsonResponse(fixture.subscription);
			if (pathname.endsWith("/credits")) return jsonResponse(fixture.credits);
			return jsonResponse(fixture.summary);
		}
	});
	assert.equal(result.windows.length, 3);
	return calls;
}

test("Command Code scopes all v1 billing reads to the same organization and retains since", async () => {
	assert.deepEqual(await readBillingRoutes(200, "a&b"), [
		"/v1/whoami?limits=1",
		"/v1/billing/subscriptions?orgId=a%26b",
		"/v1/billing/credits?orgId=a%26b",
		"/v1/usage/summary?orgId=a%26b&since=2026-10-31T16%3A48%3A56.000Z"
	]);
});

test("Command Code switches the entire read to alpha only for missing v1 routes", async () => {
	for (const status of [404, 410]) {
		assert.deepEqual(await readBillingRoutes(status, null), [
			"/v1/whoami?limits=1",
			"/alpha/whoami?limits=1",
			"/alpha/billing/subscriptions",
			"/alpha/billing/credits",
			"/alpha/usage/summary?since=2026-10-31T16%3A48%3A56.000Z"
		]);
	}
	for (const status of [200, 401, 403, 429, 500]) {
		const calls = await readBillingRoutes(status, null);
		assert.equal(calls.length, 4);
		assert.ok(calls.every(path => path.startsWith("/v1/") && !path.includes("orgId")));
	}
});
