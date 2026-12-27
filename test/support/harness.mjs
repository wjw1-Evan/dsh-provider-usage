// Shared, hermetic harness for the host-half tests.
//
// Everything here is dependency-free Node: the real `lib/index.js` is imported
// through `support/loader.mjs` (which points the schemastery import at a local
// copy), and it runs against a stub cordis context and a fake
// `globalThis.fetch`, so no test touches the network or a real credential.
import { register } from "node:module";
import { Readable } from "node:stream";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

register("./loader.mjs", import.meta.url);

// Explicit extra accounts and local Codex snapshots must never be picked up
// from the developer's shell by the simulated DSH host.
for (const name of Object.keys(process.env)) {
	if (/^(DSH_QUOTA_|XIAOMI_|MOONSHOT_|QWEN_TOKEN_PLAN_|GITHUB_COPILOT_BILLING_)/.test(name)) delete process.env[name];
}

// The host prefers DSH_PROFILE_DIR over the context profile for durable state.
// A developer shell may point that at the real profile, so redirect it to a
// throwaway directory: the suite must never write into the user's profile.
const TEST_PROFILE_DIR = mkdtempSync(path.join(tmpdir(), "dsh-test-profile-"));
process.env.DSH_PROFILE_DIR = TEST_PROFILE_DIR;
// The host and the macOS panel share one journal/lock directory
// (DSH_PROVIDER_USAGE_HOME, default ~/.dsh-provider-usage). Redirect it as
// well: a test must never write into the user's real panel state.
const TEST_USAGE_HOME = mkdtempSync(path.join(tmpdir(), "dsh-test-usage-home-"));
process.env.DSH_PROVIDER_USAGE_HOME = TEST_USAGE_HOME;
process.on("exit", () => {
	try {
		rmSync(TEST_PROFILE_DIR, { recursive: true, force: true });
	} catch {
		// best-effort cleanup
	}
	try {
		rmSync(TEST_USAGE_HOME, { recursive: true, force: true });
	} catch {
		// best-effort cleanup
	}
});

const HARNESS_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Absolute path of the plugin repository root. */
export const REPO_ROOT = path.resolve(HARNESS_DIR, "..", "..");

/** Import the plugin's real host half (cached by the ESM loader). */
export async function loadHost() {
	return import(pathToFileURL(path.join(REPO_ROOT, "lib", "index.js")).href);
}

/** Import the provider adapters directly. */
export async function loadProviders() {
	return import(pathToFileURL(path.join(REPO_ROOT, "lib", "providers.js")).href);
}

/** Read the real client bundle text. */
export async function readClientText() {
	const { readFileSync } = await import("node:fs");
	return readFileSync(path.join(REPO_ROOT, "lib", "client.js"), "utf8");
}

// ── fake wire ───────────────────────────────────────────────────────────────

/** JSON `Response` with the gateway's content type. */
export function jsonResponse(body, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" }
	});
}

/** The canonical OpenCode GO usage payload (`{ usage: { rolling, weekly, monthly } }`). */
export function usagePayload(overrides = {}) {
	return {
		usage: {
			rolling: { status: "ok", percent: 12, resetsAt: "2026-08-14T07:51:13Z" },
			weekly: { status: "ok", percent: 34, resetsAt: "2026-08-17T00:00:00Z" },
			monthly: { status: "ok", percent: 56, resetsAt: "2026-08-21T13:05:13Z" },
			...overrides
		}
	};
}

/** A realistic Command Code billing fixture (the live API's field names). */
export function commandCodeFixture() {
	return {
		whoami: {
			success: true,
			user: { id: "user-1", name: "Evan", email: "evan@example.com", userName: "fsy-008" },
			org: null
		},
		subscription: {
			success: true,
			data: {
				id: "sub_1",
				status: "active",
				planId: "individual-goat",
				currentPeriodStart: "2026-10-31T16:48:56.000Z",
				currentPeriodEnd: "2026-11-30T16:48:56.000Z",
				cancelAtPeriodEnd: false
			}
		},
		credits: {
			credits: { belowThreshold: false, creditThreshold: 0, monthlyCredits: 34.9187238204, purchasedCredits: 7.444241674, freeCredits: 0 },
			windowLimits: {
				limited: true,
				exceeded: "weekly",
				fiveHour: { used: 0, cap: 14, exceeded: false, resetAt: 0 },
				weekly: { used: 35.0812761796, cap: 35, exceeded: true, resetAt: 1794070179518 }
			},
			sandboxAccess: true
		},
		summary: {
			totalCount: 9918,
			totalCost: 37.6160132923,
			averageCost: 0.0037927014813772942,
			successRate: 100,
			completedCount: 9918,
			failedCount: 0,
			totalTokensIn: 1969606152,
			totalTokensOut: 7467027,
			totalTokens: 1977073179,
			totalCredits: 37.6160132923,
			totalFreeCredits: 0,
			totalMonthlyCredits: 35.0602549663,
			totalPurchasedCredits: 2.5557583260000003,
			periodBasis: "billing-period",
			periodStart: "2026-10-31T16:48:56.000Z",
			daily: []
		}
	};
}

/** A realistic GLM quota fixture using the documented `limits` shape. */
export function glmFixture(overrides = {}) {
	return {
		limits: [
			{ type: "TOKENS_LIMIT", unit: 3, number: 5, percentage: 40.5, nextResetTime: 1793371200000 },
			{ type: "TOKENS_LIMIT", unit: 6, number: 1, percentage: 52.0, nextResetTime: 1793727600000 },
			{ type: "TIME_LIMIT", percentage: 12.3, currentValue: 123, usage: 1000 }
		],
		...overrides
	};
}

/** A GLM credit-plan quota payload (absolute credits + MCP details). */
export function glmCreditFixture(overrides = {}) {
	return {
		level: "pro",
		limits: [
			{ type: "CREDIT_LIMIT", unit: 3, number: 5, usage: 12000, currentValue: 0, remaining: 12000, percentage: 0 },
			{ type: "CREDIT_LIMIT", unit: 6, number: 1, usage: 60000, currentValue: 60001, remaining: 0, percentage: 100, nextResetTime: 1796194439979 }
		],
		...overrides
	};
}

/** A GLM credit-usage/usage-detail payload (last seven days). */
export function glmUsageDetailFixture() {
	return {
		code: 200,
		success: true,
		data: {
			granularity: "DAY",
			timezone: "Asia/Shanghai",
			summary: {
				cacheHitRate: { value: "0.985" },
				offPeakUsageRate: { value: "0.75" },
				totalCredits: { value: "12000" },
				averageDailyCredits: { value: "1714.2857" }
			},
			modelUsage: {
				totalUsage: { totalTokens: 300000, totalCredits: "12000" },
				modelDataList: [
					{
						modelName: "GLM-5.4",
						sortOrder: 1,
						uncachedInputTokensUsage: [120000, 40000],
						cachedInputTokensUsage: [15000, 5000],
						inputTokensUsage: [135000, 45000],
						outputTokensUsage: [10000, 10000],
						totalTokensUsage: [145000, 55000],
						totalCreditsUsage: ["4000", "4000"]
					},
					{
						modelName: "GLM-5.3-Flash",
						sortOrder: 2,
						uncachedInputTokensUsage: [70000],
						cachedInputTokensUsage: [10000],
						inputTokensUsage: [80000],
						outputTokensUsage: [20000],
						totalTokensUsage: [100000],
						totalCreditsUsage: ["4000"]
					}
				]
			}
		}
	};
}

/** A GLM legacy model-usage payload (token plans). */
export function glmModelUsageFixture() {
	return {
		code: 200,
		success: true,
		data: {
			x_time: ["2026-11-30"],
			granularity: "daily",
			totalUsage: {
				totalModelCallCount: 42,
				totalTokensUsage: 300000,
				modelSummaryList: [
					{ modelName: "GLM-5.4", totalTokens: 200000, sortOrder: 1 },
					{ modelName: "GLM-5.3-Flash", totalTokens: 100000, sortOrder: 2 }
				]
			},
			modelSummaryList: [
				{ modelName: "GLM-5.4", totalTokens: 200000, sortOrder: 1 },
				{ modelName: "GLM-5.3-Flash", totalTokens: 100000, sortOrder: 2 }
			]
		}
	};
}

/** A GLM reset-card inventory payload: one expired five-hour card and one available weekly card. */
export function glmResetFixture(overrides = {}) {
	return {
		code: 200,
		success: true,
		data: {
			customerId: 1681781574835384,
			targetType: "PERSONAL",
			organizationId: null,
			projectId: null,
			lastFiveHourResetTime: "2026-12-05 17:49:41",
			lastWeekResetTime: "2026-10-16 14:27:53",
			fiveHourResets: [
				{ recordId: 3080107, grantType: "DIRECT", expireTime: "2026-12-02 20:07:30", available: false }
			],
			weekResets: [
				{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-01-03 23:59:59", available: true }
			],
			...overrides
		}
	};
}

/** A GLM subscription list payload. */
export function glmSubscriptionFixture() {
	return {
		code: 200,
		success: true,
		data: [{
			productName: "GLM Coding Pro",
			status: "VALID",
			inCurrentPeriod: true,
			billingCycle: "monthly",
			currentRenewTime: "2026-11-25",
			nextRenewTime: "2026-12-25",
			autoRenew: 0
		}]
	};
}

/**
 * A realistic Kimi Code quota payload: the ratio pools beside the legacy
 * counters (numbers as strings), a 300-minute session window, and the
 * membership level the plan badge is built from. The counters agree with the
 * pools (87.5% of 1000 left), so either reading yields the same share.
 */
export function kimiFixture(overrides = {}) {
	return {
		usage: { limit: "1000", remaining: "740", resetTime: "2099-02-11T17:32:50.757941Z" },
		usages: {
			limit_5h: { used_ratio: 0.125, reset_time: "2099-02-07T12:32:50Z" },
			limit_7d: { used_ratio: 0.26, reset_time: "2099-02-11T17:32:50Z" },
			limit_month_total: { used_ratio: 0.5, reset_time: "2099-03-01T00:00:00Z" },
			limit_month_code: { used_ratio: 0.2, reset_time: "2099-03-01T00:00:00Z" }
		},
		limits: [
			{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "1000", remaining: "875", resetTime: "2099-02-07T12:32:50Z" } }
		],
		user: { membership: { level: "LEVEL_INTERMEDIATE" } },
		version: "GOODS_VERSION_V1",
		...overrides
	};
}

/** 2099-01-01T00:00:00Z in epoch milliseconds: far enough ahead that a fixture window never lapses. */
const MINIMAX_EPOCH = 4070908800000;

/**
 * A realistic MiniMax token-plan payload: the text lane (`general`) reports
 * each window as a remaining percentage — sent as strings — while the video
 * lane still carries prompt counts. `current_*_usage_count` is what is left.
 */
export function minimaxFixture(overrides = {}) {
	return {
		base_resp: { status_code: "0" },
		current_subscribe_title: "Token Plan · TokenPlanPlus-年度会员",
		current_subscribe_end_time_ts: 4102444800000,
		model_remains: [
			{
				model_name: "video",
				current_interval_total_count: 100,
				current_interval_usage_count: 70,
				current_interval_remaining_percent: 30,
				start_time: MINIMAX_EPOCH,
				end_time: MINIMAX_EPOCH + 18_000_000
			},
			{
				model_name: "general",
				current_interval_total_count: 0,
				current_interval_usage_count: 0,
				current_interval_remaining_percent: "96",
				start_time: MINIMAX_EPOCH,
				end_time: MINIMAX_EPOCH + 18_000_000,
				current_interval_status: 1,
				current_weekly_total_count: 0,
				current_weekly_usage_count: 0,
				current_weekly_remaining_percent: "99",
				weekly_start_time: MINIMAX_EPOCH,
				weekly_end_time: MINIMAX_EPOCH + 604_800_000,
				current_weekly_status: 1
			}
		],
		...overrides
	};
}

/** A realistic OpenCode Console v2 usage export (two GO rows, one Zen row). */
export function consoleUsageFixture() {
	return [
		"day,user_type,user_id,user_name,provider,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_micro_cents,cost_usd",
		"2026-08-01,service_account,svcacct_test,CI,opencode-go,deepseek-v4.1-flash,70,600000,150000,5400000,60000,0,0,0.00",
		"2026-08-02,service_account,svcacct_test,CI,opencode-go,deepseek-v4.1-flash,50,400000,100000,3600000,40000,0,0,0.00",
		"2026-08-02,member,user_test,ada@example.com,opencode,gpt-6-luna,7,500000,50000,1000000,0,0,0,0.00"
	].join("\r\n");
}

/**
 * Install a hermetic `globalThis.fetch`.
 *
 * Answers the npm update check with an old version, each provider's endpoints
 * with the configured fixtures, and throws for unknown URLs: a test that
 * reaches the network fails loudly.
 *
 * @param {{
 *   registry?: object,
 *   opencode?: object,
 *   opencodeStatus?: number,
 *   opencodeError?: Error | null,
 *   console?: object | null,
 *   consoleError?: Error | null,
 *   consoleStatus?: number,
 *   consoleUsage?: string | null,
 *   consoleUsageError?: Error | null,
 *   commandCode?: ReturnType<typeof commandCodeFixture>,
 *   commandCodeFail?: string | null,
 *   commandCodeFailStatus?: number,
 *   commandCodeFailError?: Error | null,
 *   glm?: { zai?: object | null, bigmodel?: object | null },
 *   glmMonitor?: { usageDetail?: object | null, modelUsage?: object | null, subscription?: object | null } | null,
 *   glmReset?: object | null,
 *   glmResetUse?: object | null | Error,
 *   kimi?: { cn?: object | null, intl?: object | null },
 *   kimiError?: Error | null,
 *   minimax?: { intl?: object | null, cn?: object | null },
 *   minimaxError?: Error | null,
 * }} [options]
 */
export function installWire(options = {}) {
	const commandCode = options.commandCode ?? commandCodeFixture();
	const state = {
		registry: options.registry ?? { version: "0.0.1" },
		opencode: options.opencode ?? usagePayload(),
		opencodeStatus: options.opencodeStatus ?? 200,
		opencodeError: options.opencodeError ?? null,
		console: options.console === undefined
			? { availableMicroCents: "501495352", balanceMicroCents: "501495352", billingMode: "prepaid", mode: "pay-as-you-go", canPurchaseCredits: true }
			: options.console,
		// `consoleError` makes the balance call fail on the wire (the undici
		// "fetch failed" a network blip produces); `consoleStatus` answers it
		// with another HTTP status. Tests can flip both on `wire.state`.
		consoleError: options.consoleError ?? null,
		consoleStatus: options.consoleStatus ?? 200,
		// The usage export read is independent of the balance: a logged-out
		// console (`console: null`) also answers it 403, while a wire blip only
		// aimed at the balance leaves it intact.
		consoleUsage: options.consoleUsage !== undefined
			? options.consoleUsage
			: options.console === null ? null : consoleUsageFixture(),
		consoleUsageError: options.consoleUsageError ?? null,
		commandCode,
		// Failing a Command Code path answers `commandCodeFailStatus` (500 by
		// default); `commandCodeFailError` makes the request fail on the wire
		// instead (the undici "fetch failed" a real network blip produces).
		// Tests can flip these on `wire.state` between polls.
		commandCodeFail: options.commandCodeFail ?? null,
		commandCodeFailStatus: options.commandCodeFailStatus ?? 500,
		commandCodeFailError: options.commandCodeFailError ?? null,
		glm: options.glm ?? { zai: glmFixture(), bigmodel: null },
		// GLM's optional monitor/subscription data plane (best-effort in the
		// adapter). `null` makes every optional call fail.
		glmMonitor: options.glmMonitor === undefined
			? { usageDetail: glmUsageDetailFixture(), modelUsage: glmModelUsageFixture(), subscription: glmSubscriptionFixture() }
			: options.glmMonitor,
		// The reset-card inventory is a separate best-effort read; no cards by
		// default (the endpoint answers 500 when it is absent on a base).
		glmReset: options.glmReset ?? null,
		// Using a reset card is the one POST to a vendor. An object is the
		// envelope the endpoint answers (HTTP 200 either way); null answers the
		// vendor's business failure; an Error makes the request fail on the wire.
		glmResetUse: options.glmResetUse ?? null,
		// Kimi Code per host: `null` is the host refusing the key (401), the
		// only answer that sends the key on to the other host.
		kimi: options.kimi ?? { cn: kimiFixture(), intl: null },
		// MiniMax per host, the same answer on both quota paths; `null` refuses
		// the key.
		minimax: options.minimax ?? { intl: minimaxFixture(), cn: null },
		// `kimiError` / `minimaxError` make the vendor's request fail on the wire
		// instead (the undici "fetch failed" a network blip produces). Tests can
		// flip both on `wire.state`.
		kimiError: options.kimiError ?? null,
		minimaxError: options.minimaxError ?? null,
		// DeepSeek balance: one wallet row, no plan windows. `null` answers 401
		// (a refused key); `deepseekError` makes the request fail on the wire.
		deepseek: options.deepseek ?? {
			is_available: true,
			balance_infos: [{ currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }]
		},
		deepseekError: options.deepseekError ?? null
	};
	/** @type {Array<{ url: string, method: string, headers: Headers, body: string | null }>} */
	const requests = [];
	globalThis.fetch = async function testWire(input, init) {
		const url = String(input);
		const record = { url, method: init?.method ?? "GET", headers: new Headers(init?.headers), body: init?.body === undefined ? null : String(init.body) };
		requests.push(record);
		if (url.includes("registry.npmjs.org")) return jsonResponse(state.registry);
		if (url.includes("/console/api/billing/status")) {
			if (state.consoleError !== null) throw state.consoleError;
			if (state.console === null) return jsonResponse({ _tag: "Forbidden" }, 403);
			return jsonResponse(state.console, state.consoleStatus);
		}
		if (url.includes("/console/api/v2/usage/export")) {
			if (state.consoleUsageError !== null) throw state.consoleUsageError;
			if (state.consoleUsage === null) return jsonResponse({ _tag: "Forbidden" }, 403);
			return new Response(state.consoleUsage, {
				status: 200,
				headers: { "content-type": "text/csv; charset=utf-8" }
			});
		}
		// Anchored at the end of the path: Kimi Code's `/coding/v1/usages` also
		// contains `/v1/usage` and must fall through to its own branch.
		if (/\/v1\/usage(?:[?#]|$)/.test(url)) {
			if (state.opencodeError !== null) throw state.opencodeError;
			return jsonResponse(state.opencode, state.opencodeStatus);
		}
		if (url.includes("api.commandcode.ai/v1/")) {
			if (state.commandCodeFail !== null && url.includes(state.commandCodeFail)) {
				if (state.commandCodeFailError !== null) throw state.commandCodeFailError;
				return jsonResponse({ error: { message: "fixture failure" } }, state.commandCodeFailStatus);
			}
			if (url.includes("/v1/whoami")) return jsonResponse(commandCode.whoami);
			if (url.includes("/v1/billing/subscriptions")) return jsonResponse(commandCode.subscription);
			if (url.includes("/v1/billing/credits")) return jsonResponse(commandCode.credits);
			if (url.includes("/v1/usage/summary")) return jsonResponse(commandCode.summary);
		}
		if (url.includes("api.z.ai/api/monitor/usage/quota/limit")) {
			if (state.glm.zai === null) return jsonResponse({ code: 500, success: false, msg: "no plan" }, 500);
			return jsonResponse(state.glm.zai);
		}
		if (url.includes("open.bigmodel.cn/api/monitor/usage/quota/limit")) {
			if (state.glm.bigmodel === null) return jsonResponse({ code: 500, success: false, msg: "no plan" }, 500);
			return jsonResponse(state.glm.bigmodel);
		}
		if (url.includes("/api/monitor/credit-usage/usage-detail")) {
			const fixture = state.glmMonitor?.usageDetail ?? null;
			if (fixture === null) return jsonResponse({ code: 500, success: false, msg: "no usage" }, 500);
			return jsonResponse(fixture);
		}
		if (url.includes("/api/monitor/usage/model-usage")) {
			const fixture = state.glmMonitor?.modelUsage ?? null;
			if (fixture === null) return jsonResponse({ code: 500, success: false, msg: "no usage" }, 500);
			return jsonResponse(fixture);
		}
		if (url.includes("/api/biz/subscription/list")) {
			const fixture = state.glmMonitor?.subscription ?? null;
			if (fixture === null) return jsonResponse({ code: 500, success: false, msg: "no plan" }, 500);
			return jsonResponse(fixture);
		}
		if (url.includes("/api/biz/customer-package-reset/list")) {
			const fixture = state.glmReset ?? null;
			if (fixture === null) return jsonResponse({ code: 500, success: false, msg: "no reset data" }, 500);
			return jsonResponse(fixture);
		}
		if (url.includes("/api/biz/customer-package-reset/use")) {
			if (state.glmResetUse instanceof Error) throw state.glmResetUse;
			return state.glmResetUse === null
				? jsonResponse({ code: 500, success: false, msg: "reset record not found" })
				: jsonResponse(state.glmResetUse);
		}
		if (/api\.kimi\.(com|ai)\/.*coding\/v1\/usages/.test(url)) {
			if (state.kimiError !== null) throw state.kimiError;
			const fixture = state.kimi[url.includes("api.kimi.com/") ? "cn" : "intl"];
			return fixture === null ? jsonResponse({ error: "unauthorized" }, 401) : jsonResponse(fixture);
		}
		if (/api\.minimax(i)?\.(io|com|cn)\//.test(url)) {
			if (state.minimaxError !== null) throw state.minimaxError;
			const fixture = state.minimax[url.includes("api.minimaxi.com/") || url.includes("api.minimax.cn/") ? "cn" : "intl"];
			if (fixture === null) return jsonResponse({ base_resp: { status_code: 1004, status_msg: "invalid api key" } }, 401);
			if (url.includes("/backend/account/token_plan/remains_percent")) return jsonResponse(fixture);
		}
		if (url.includes("api.deepseek.com/user/balance")) {
			if (state.deepseekError !== null) throw state.deepseekError;
			if (state.deepseek === null) return jsonResponse({ error: { message: "Authentication Fails" } }, 401);
			return jsonResponse(state.deepseek);
		}
		throw new Error(`unexpected fetch in hermetic test: ${url}`);
	};
	return { requests, state };
}

// ── stub cordis context ─────────────────────────────────────────────────────

/**
 * A dsh-opencode-go loader entry shaped like the real profile entry.
 * `fiber.config` holds plain values here; the host half also accepts live refs.
 */
export function goEntry(config = {}) {
	return {
		id: "opencode-go",
		options: { id: "opencode-go", name: "dsh-opencode-go" },
		disabled: false,
		fiber: {
			uid: 42,
			config: {
				enabled: true,
				apiKeyEnv: "OPENCODE_API_KEY",
				baseURL: "https://opencode.ai/inference/go",
				accounts: [
					{ id: "legacy:OPENCODE_API_KEY", name: "mekki", apiKeyEnv: "OPENCODE_API_KEY" },
					{ id: "legacy:SECOND_KEY", name: "backup", apiKeyEnv: "SECOND_KEY" }
				],
				...config
			}
		}
	};
}

/** A dsh-opencode-go usage service stub (`ctx.get("opencodeGoUsage")`). */
export function usageService(read) {
	const service = {
		calls: 0,
		async read() {
			service.calls += 1;
			return typeof read === "function" ? read(service.calls) : read;
		}
	};
	return service;
}

/** Credentials service stub backed by a `{ ref: value }` map. */
export function credentials(map = {}) {
	return {
		resolved: [],
		async resolve(ref) {
			if (!Object.prototype.hasOwnProperty.call(map, ref)) return undefined;
			return { value: map[ref] };
		}
	};
}

/** A settings-service stub with the descriptor/revision contract. */
export function makeSettings({ value = {}, revision = 1, ns = "dsh-multi-provider-usage", onUpdate } = {}) {
	let current = { ...value };
	let currentRevision = revision;
	const updates = [];
	const settings = {
		updates,
		describe() {
			return [{
				ns,
				revision: currentRevision,
				value: { ...current },
				base: { ...current },
				user: { ...current },
				autoGenerate: true,
				applies: "live"
			}];
		},
		async update(gotNs, patch, expectedRevision) {
			if (gotNs !== ns) throw new Error(`unexpected namespace ${gotNs}`);
			if (expectedRevision !== undefined && expectedRevision !== currentRevision) {
				const error = new Error("revision conflict");
				error.code = "SETTINGS_CONFLICT";
				error.name = "SettingsConflictError";
				error.actual = currentRevision;
				throw error;
			}
			updates.push({ ns: gotNs, patch: { ...patch }, expectedRevision });
			current = { ...current, ...patch };
			currentRevision += 1;
			if (typeof onUpdate === "function") onUpdate(patch, current);
		}
	};
	return settings;
}

/** Port of the most recently created stub context; the default route Host. */
let lastPort = 1234;

/**
 * Stub context with the surfaces `apply()` touches: web routes, commands,
 * credentials, event listeners, loader entries, `ctx.get()` services and the
 * fiber's own entry id.
 */
export function makeCtx(options = {}) {
	if (typeof options.port === "number") lastPort = options.port;
	const routes = [];
	const commands = [];
	const listeners = [];
	const effects = [];
	const warns = [];
	const exact = new Map();
	const prefixes = new Map();
	const commandMap = new Map();
	const services = { ...(options.services ?? {}) };
	const entries = options.entries ?? [];
	const credentialsService = credentials(options.credentialMap);
	const ctx = {
		webServer: {
			port: options.port,
			host: options.host ?? "127.0.0.1",
			exact,
			prefixes,
			register(route) {
				const table = route.kind === "exact" ? exact : prefixes;
				if (table.has(route.path)) {
					throw new Error(`webserver: duplicate ${route.kind} route "${route.path}"`);
				}
				table.set(route.path, route);
				routes.push(route);
				return () => {
					if (table.get(route.path) === route) table.delete(route.path);
					const index = routes.indexOf(route);
					if (index !== -1) routes.splice(index, 1);
				};
			}
		},
		commands: {
			register(command) {
				if (commandMap.has(command.name)) {
					throw new Error(`command "${command.name}" is already registered in this scope`);
				}
				commandMap.set(command.name, command);
				commands.push(command);
				return () => {
					if (commandMap.get(command.name) === command) commandMap.delete(command.name);
					const index = commands.indexOf(command);
					if (index !== -1) commands.splice(index, 1);
				};
			}
		},
		credentials: credentialsService,
		logger: {
			warn(message) {
				warns.push(String(message));
			}
		},
		effect(fn) {
			const dispose = fn();
			effects.push(dispose);
			return dispose;
		},
		on(name, callback) {
			listeners.push({ name, callback });
			return () => {
				const index = listeners.findIndex((listener) => listener.callback === callback);
				if (index !== -1) listeners.splice(index, 1);
			};
		},
		loader: { entries: () => entries },
		get(name) {
			return services[name];
		},
		fiber: {
			entry: {
				options: {
					id: options.entryId ?? "dsh-multi-provider-usage",
					...(options.entryConfig === undefined ? {} : { config: options.entryConfig })
				}
			}
		},
		root: {}
	};
	const disposeAll = () => {
		for (const dispose of effects.splice(0)) {
			if (typeof dispose === "function") dispose();
		}
	};
	return {
		ctx,
		routes,
		commands,
		listeners,
		services,
		entries,
		effects,
		warns,
		exact,
		prefixes,
		commandMap,
		credentials: credentialsService,
		disposeAll
	};
}

/** Read-only response stub compatible with the plugin's `res.end()` usage. */
function responseStub() {
	return {
		statusCode: 200,
		headers: {},
		setHeader(key, value) {
			this.headers[String(key).toLowerCase()] = value;
		},
		end(chunk) {
			this.body = chunk === undefined ? "" : String(chunk);
		}
	};
}

/**
 * Invoke one registered route with a synthetic request.
 *
 * The manifest of a same-origin browser request is supplied by default: a
 * loopback `Host` (the stub context's port). `host` overrides it, and `origin` /
 * `secFetchSite` model the browser markers the Host/Origin fence inspects.
 * @param {Array<{ path: string, handler: Function }>} routes
 * @param {string} routePath
 * @param {{
 *   method?: string,
 *   url?: string,
 *   host?: string,
 *   origin?: string,
 *   secFetchSite?: string,
 *   headers?: Record<string, string>,
 *   body?: string,
 *   chunks?: Buffer[],
 * }} [request]
 */
export async function callRoute(routes, routePath, request = {}) {
	const route = routes.find((candidate) => candidate.path === routePath);
	if (route === undefined) {
		throw new Error(`route not registered: ${routePath} (have: ${routes.map((entry) => entry.path).join(", ")})`);
	}
	// `chunks` sends the body as several stream chunks (a split multi-byte
	// character, an over-limit body); `body` stays the one-chunk convenience.
	const req = Readable.from(
		request.chunks ?? (request.body === undefined ? [] : [Buffer.from(request.body, "utf8")])
	);
	req.method = request.method ?? "GET";
	req.url = request.url ?? routePath;
	const headers = { host: `127.0.0.1:${lastPort}`, ...(request.headers ?? {}) };
	if (typeof request.host === "string") headers.host = request.host;
	if (typeof request.origin === "string") headers.origin = request.origin;
	if (typeof request.secFetchSite === "string") headers["sec-fetch-site"] = request.secFetchSite;
	req.headers = headers;
	const res = responseStub();
	await route.handler(req, res);
	return {
		status: res.statusCode,
		headers: res.headers,
		text: res.body ?? "",
		body: res.body ? JSON.parse(res.body) : null
	};
}

/** Convenience: boot the plugin with a stub context and hermetic wire. */
export async function boot(options = {}) {
	const host = await loadHost();
	const wire = installWire(options.wire ?? {});
	const { ctx, routes, commands, listeners, effects, warns, disposeAll, credentials: credentialsService } = makeCtx({
		entries: options.entries ?? [],
		services: options.services ?? {},
		credentialMap: options.credentialMap ?? {},
		port: options.port,
		entryId: options.entryId
	});
	const config = {
		cacheMs: 0,
		updateCheck: false,
		commandCodeAuthFile: "/nonexistent/commandcode-auth.json",
		// Kimi Code and MiniMax stay off unless a test opts in: the three older
		// providers' fixtures and counts are what most tests assert.
		kimiEnabled: false,
		minimaxEnabled: false,
		...options.config
	};
	host.apply(ctx, config);
	return { host, wire, ctx, routes, commands, listeners, effects, warns, disposeAll, credentials: credentialsService, config };
}
