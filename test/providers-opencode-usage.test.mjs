// Provider adapters: the OpenCode GO quota, the console balance and the shared transport guards.

// Every test uses the hermetic wire from support/harness.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
	installWire,
	jsonResponse,
	loadProviders,
	usagePayload,
	usageService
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
		baseUrl: "https://opencode.ai/zen/go",
		console: { enabled: true, apiKeyEnv: "MISSING_CONSOLE_REF", ...consoleConfig }
	};
}

test("a revoked OpenCode GO key stays actionable (the wrapper keeps its status)", async () => {
	installWire({ opencodeStatus: 401 });
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.code, "http-error");
			assert.equal(error.httpStatus, 401, "opencodeGoFailure must not drop the vendor's status");
			assert.notEqual(error.transient, true, "a revoked key must not hide behind stale numbers");
			return true;
		}
	);
});

test("an account without the OpenCode GO subscription is its own setup state, without fallback noise", async () => {
	installWire({
		opencode: {
			type: "error",
			error: { type: "EntitlementError", message: "OpenCode Go subscription required." }
		},
		opencodeStatus: 403
	});
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.code, "no-subscription", "the entitlement refusal is not a generic HTTP error");
			assert.equal(error.httpStatus, 403, "the vendor's status still travels for diagnostics");
			assert.match(error.message, /subscription/i);
			assert.doesNotMatch(error.message, /EntitlementError|"type":"error"/, "the raw JSON envelope stays out of the user-facing line");
			assert.notEqual(error.transient, true, "a missing subscription cannot be papered over with stale numbers");
			return true;
		}
	);
});

test("a rejected OpenCode GO key keeps its status even when the integration is also missing", async () => {
	installWire({ opencodeStatus: 401 });
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "opencode-go", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.code, "http-error");
			assert.match(error.message, /dsh-opencode-go: not-installed/, "the fallback note still explains a plain HTTP failure");
			assert.equal(error.fallback.reason, "not-installed");
			return true;
		}
	);
});

test("readOpencodeGo uses the built-in endpoint with a resolved credential", async () => {
	const wire = installWire({ opencode: usagePayload({ monthly: { status: "ok", percent: 42, resetsAt: null } }) });
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	assert.equal(result.source, "builtin");
	assert.equal(result.requested, "builtin");
	assert.equal(result.fallback, null);
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 42);
	const call = wire.requests.find((request) => request.url.includes("/v1/usage"));
	assert.equal(call.headers.get("authorization"), "Bearer sk-go");
});

test("the documented gateway falls back to the legacy path when it is missing", async () => {
	const calls = [];
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: providers.DEFAULT_OPENCODE_BASE_URL, console: { enabled: false } },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null,
		fetchImpl: async (url) => {
			calls.push(String(url));
			if (String(url).startsWith(`${providers.DEFAULT_OPENCODE_BASE_URL}/`)) return jsonResponse({ error: "not found" }, 404);
			return jsonResponse(usagePayload());
		}
	});

	assert.deepEqual(calls, [
		"https://opencode.ai/inference/go/v1/usage",
		"https://opencode.ai/zen/go/v1/usage"
	]);
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 56);
});

test("a rejected key is not retried on the legacy gateway", async () => {
	const wire = installWire({ opencodeStatus: 401 });
	await assert.rejects(
		providers.readOpencodeGo({
			config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: providers.DEFAULT_OPENCODE_BASE_URL, console: { enabled: false } },
			resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
			entry: null
		}),
		(error) => {
			assert.equal(error.httpStatus, 401);
			return true;
		}
	);
	assert.deepEqual(wire.requests.filter((request) => request.url.includes("/v1/usage")).map((request) => request.url), [
		"https://opencode.ai/inference/go/v1/usage"
	]);
});

test("readOpencodeGo prefers the dsh-opencode-go service and skips the gateway", async () => {
	const wire = installWire({});
	const service = usageService(() => usagePayload({ monthly: { status: "ok", percent: 73, resetsAt: null } }));
	const result = await providers.readOpencodeGo({
		config: { source: "opencode-go", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		service,
		entry: {
			found: true,
			enabled: true,
			account: { ref: "OPENCODE_API_KEY", id: "legacy:OPENCODE_API_KEY", name: "mekki" },
			ref: "OPENCODE_API_KEY"
		}
	});

	assert.equal(result.source, "opencode-go");
	assert.equal(result.account.name, "mekki");
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 73);
	assert.equal(wire.requests.filter((request) => request.url.includes("/v1/usage")).length, 0);
});

test("the dsh-opencode-go service path also labels the monthly window with tokens", async () => {
	installWire({});
	const service = usageService(() => usagePayload());
	const result = await providers.readOpencodeGo({
		config: {
			source: "opencode-go",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: { enabled: true, apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		service,
		entry: { found: true, enabled: true, account: { ref: "OPENCODE_API_KEY", name: "mekki" }, ref: "OPENCODE_API_KEY" }
	});

	assert.equal(result.source, "opencode-go");
	assert.equal(result.windows.find((window) => window.key === "monthly").tokensUsed, 10_350_000);
	assert.deepEqual(result.meta.totals, {
		tokensIn: 1_000_000,
		tokensOut: 250_000,
		tokensCached: 9_100_000,
		cacheHitRate: 90.0990099009901,
		requests: 120
	});
	assert.deepEqual(result.meta.period, {
		start: "2026-07-22T13:05:13.000Z",
		end: "2026-08-21T13:05:13.000Z"
	});
});

test("readOpencodeGo falls back to builtin when the service read throws", async () => {
	const wire = installWire({ opencode: usagePayload({ monthly: { status: "ok", percent: 61, resetsAt: null } }) });
	const service = usageService(() => { throw new Error("boom"); });
	const result = await providers.readOpencodeGo({
		config: { source: "opencode-go", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		service,
		entry: { found: true, enabled: true, account: { ref: "OPENCODE_API_KEY", name: "mekki" }, ref: "OPENCODE_API_KEY" }
	});

	assert.equal(result.source, "builtin");
	assert.equal(result.requested, "opencode-go");
	assert.equal(result.fallback.reason, "read-failed");
	assert.match(result.fallback.message, /boom/);
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 61);
	assert.equal(wire.requests.filter((request) => request.url.includes("/v1/usage")).length, 1);
});

test("readOpencodeGo attaches the console token total to the monthly window", async () => {
	const wire = installWire();
	const result = await providers.readOpencodeGo({
		config: {
			source: "builtin",
			apiKeyEnv: "OPENCODE_GO_API_KEY",
			baseUrl: "https://opencode.ai/zen/go",
			console: {
				enabled: true,
				apiKeyEnv: "OPENCODE_CONSOLE_TOKEN",
				orgId: "org-1",
				authFile: "/nonexistent/auth.json",
				dbFile: "/nonexistent/opencode.db",
				baseUrl: "https://opencode.ai"
			}
		},
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	const monthly = result.windows.find((window) => window.key === "monthly");
	// Only the opencode-go row counts: 1,000,000 in + 250,000 out +
	// 9,000,000 cache read + 100,000 cache write. The opencode row is Zen
	// pay-as-you-go usage and must not inflate the GO total.
	assert.equal(monthly.tokensUsed, 10_350_000);
	assert.deepEqual(result.meta.totals, {
		tokensIn: 1_000_000,
		tokensOut: 250_000,
		tokensCached: 9_100_000,
		cacheHitRate: 90.0990099009901,
		requests: 120
	});
	assert.deepEqual(result.meta.models, [{
		model: "deepseek-v4.1-flash",
		tokensUsed: 10_350_000,
		requests: 120,
		share: 100
	}]);
	assert.deepEqual(result.meta.period, {
		start: "2026-07-22T13:05:13.000Z",
		end: "2026-08-21T13:05:13.000Z"
	});
	assert.equal(result.meta.opencodeUsage.ok, true);
	assert.equal("tokensUsed" in result.windows.find((window) => window.key === "weekly"), false, "only the monthly row carries tokens");

	// The fixture's monthly window resets at 2026-08-21T13:05:13Z, so the
	// console query spans its 30-day length through the following midnight.
	const usageCall = wire.requests.find((request) => request.url.includes("/console/api/usage/models"));
	assert.equal(
		usageCall.url,
		"https://opencode.ai/console/api/usage/models?from=2026-07-22&to=2026-08-22&page=1&pageSize=100"
	);
	assert.equal(usageCall.headers.get("authorization"), "Bearer sk-console");
	assert.equal(usageCall.headers.get("x-org-id"), "org-1");
});

test("a failed console token read leaves the quota and balance intact", async () => {
	installWire({ consoleUsage: null });
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ apiKeyEnv: "OPENCODE_CONSOLE_TOKEN", authFile: "/nonexistent/auth.json", dbFile: "/nonexistent/opencode.db" }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go", OPENCODE_CONSOLE_TOKEN: "sk-console" }),
		entry: null
	});

	assert.equal(result.status, "ok");
	assert.equal(result.windows.find((window) => window.key === "monthly").percent, 56);
	assert.equal("tokensUsed" in result.windows.find((window) => window.key === "monthly"), false, "no token label without a usable read");
	assert.equal(result.meta.opencodeUsage.ok, false);
	assert.equal(result.meta.opencodeUsage.reason, "console-unauthorized");
	assert.equal(result.balance.amount, 5.01495352, "the balance read is independent");
});

test("a disabled console read does not request token usage", async () => {
	const wire = installWire();
	const result = await providers.readOpencodeGo({
		config: opencodeGoConfig({ enabled: false }),
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	assert.equal(result.balance, null);
	assert.equal("tokensUsed" in result.windows.find((window) => window.key === "monthly"), false);
	assert.equal(wire.requests.filter((request) => request.url.includes("/console/api/usage/models")).length, 0);
});

test("readOpencodeGo projects weekly and monthly run-out dates", async () => {
	const now = Date.now();
	const iso = (days) => new Date(now + days * 864e5).toISOString();
	installWire({
		opencode: usagePayload({
			// 70% of the weekly cap in 4 elapsed days → runs out in ~1.7 days,
			// before the 3-day reset; 50% of the monthly cap in 10 elapsed days
			// → runs out in 10 days, before the 20-day reset.
			weekly: { status: "ok", percent: 70, resetsAt: iso(3) },
			monthly: { status: "ok", percent: 50, resetsAt: iso(20) }
		})
	});
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	const projections = result.meta.projections;
	assert.ok(projections.weekly, "the weekly window gets a projection");
	assert.ok(projections.weekly.runsOutInDays > 0 && projections.weekly.runsOutInDays < 3, "weekly run-out lands before its reset");
	assert.ok(projections.monthly, "the monthly window gets a projection");
	assert.ok(projections.monthly.runsOutInDays > 0 && projections.monthly.runsOutInDays < 20, "monthly run-out lands before its reset");
	assert.equal(result.windows.find((window) => window.key === "monthly").tokensUsed, undefined, "a missing console read leaves tokens alone");
});

test("a window on pace to outlast its reset gets no run-out projection", async () => {
	const now = Date.now();
	const iso = (days) => new Date(now + days * 864e5).toISOString();
	installWire({
		opencode: usagePayload({
			// Slow usage: both windows reset well before the linear run-out.
			weekly: { status: "ok", percent: 5, resetsAt: iso(3) },
			monthly: { status: "ok", percent: 5, resetsAt: iso(20) }
		})
	});
	const result = await providers.readOpencodeGo({
		config: { source: "builtin", apiKeyEnv: "OPENCODE_GO_API_KEY", baseUrl: "https://opencode.ai/zen/go" },
		resolveCredential: resolver({ OPENCODE_GO_API_KEY: "sk-go" }),
		entry: null
	});

	assert.equal(result.meta.projections, undefined, "no misleading date after the reset");
});
