// Provider adapter: the MiniMax Coding Plan read. Both quota endpoints (the
// token plan's percentages and the older coding plan's counts), the text lane
// of a `model_remains` list, and the two-host contract it shares with Kimi Code
// (lib/providers/dual-host.js).

// Every test uses the hermetic wire from support/harness.mjs, or a fetch stub
// of its own for hosts the wire does not know.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	installWire,
	jsonResponse,
	loadProviders,
	minimaxFixture
} from "./support/harness.mjs";

const providers = await loadProviders();
const MINIMAX_EPOCH = 4070908800000;

/** A resolver over one credential map. */
function resolver(map = {}) {
	return async (refs) => {
		for (const ref of refs) {
			if (Object.hasOwn(map, ref)) return { ref, value: map[ref] };
		}
		return null;
	};
}

const minimaxCalls = (wire) => wire.requests.filter((request) => /api\.minimax(i\.com|\.io)\//.test(request.url));

/** The older coding-plan shape: one text model lane, counts per window, no percentages. */
function codingPlanFixture(overrides = {}) {
	return {
		base_resp: { status_code: 0 },
		plan_name: "MiniMax Coding Plan Plus",
		model_remains: [{
			model_name: "MiniMax-M2",
			current_interval_total_count: 1000,
			current_interval_usage_count: 250,
			start_time: MINIMAX_EPOCH,
			end_time: MINIMAX_EPOCH + 18_000_000,
			remains_time: 3600,
			current_weekly_total_count: 5000,
			current_weekly_usage_count: 4400,
			weekly_start_time: MINIMAX_EPOCH,
			weekly_end_time: MINIMAX_EPOCH + 604_800_000,
			current_weekly_remains_time: 86400,
			...overrides
		}]
	};
}

/** A fixed "now" well inside the fixture windows. */
const NOW = () => MINIMAX_EPOCH + 1_000_000;

test("the MiniMax hosts, regions, endpoints and credential names are the documented ones", () => {
	assert.equal(providers.DEFAULT_MINIMAX_API_KEY_ENV, "MINIMAX_API_KEY");
	assert.deepEqual([...providers.MINIMAX_KNOWN_REFS], ["MINIMAX_API_KEY", "MINIMAX_CN_API_KEY", "MINIMAX_API_TOKEN"]);
	assert.deepEqual([...providers.MINIMAX_REGIONS], ["auto", "intl", "cn", "custom"]);
	assert.deepEqual({ ...providers.MINIMAX_HOSTS }, { intl: "https://api.minimax.io", cn: "https://api.minimaxi.com" });
	assert.deepEqual([...providers.MINIMAX_QUOTA_PATHS], [
		"/backend/account/token_plan/remains_percent",
		"/v1/token_plan/remains",
		"/v1/api/openplatform/coding_plan/remains"
	]);
});

test("the quota URLs try the documented percentage endpoint, then the two older paths", () => {
	const urls = providers.minimaxQuotaUrls;
	assert.deepEqual(urls("https://api.minimax.io"), [
		"https://api.minimax.io/backend/account/token_plan/remains_percent",
		"https://api.minimax.io/v1/token_plan/remains",
		"https://api.minimax.io/v1/api/openplatform/coding_plan/remains"
	]);
	// A base that carries the chat API's `/v1` must not grow a second `/v1`.
	assert.deepEqual(urls("https://api.minimaxi.com/v1/"), [
		"https://api.minimaxi.com/backend/account/token_plan/remains_percent",
		"https://api.minimaxi.com/v1/token_plan/remains",
		"https://api.minimaxi.com/v1/api/openplatform/coding_plan/remains"
	]);
	// A base that already names a quota endpoint is used as it is.
	assert.deepEqual(urls("https://proxy.example/v1/api/openplatform/coding_plan/remains"), [
		"https://proxy.example/v1/api/openplatform/coding_plan/remains"
	]);
});

test("MiniMax endpoints, routes and credential names sort into the two plan versions", () => {
	assert.equal(providers.minimaxBaseKind("https://api.minimax.io"), "intl");
	assert.equal(providers.minimaxBaseKind("https://api.minimaxi.com/"), "cn");
	assert.equal(providers.minimaxBaseKind("https://proxy.example"), "custom");

	// Model routes point at `/anthropic` or `/v1` rather than the bare host.
	assert.equal(providers.minimaxEndpointKind("https://api.minimaxi.com/anthropic"), "cn");
	assert.equal(providers.minimaxEndpointKind("https://api.minimax.io/v1"), "intl");
	assert.equal(providers.minimaxEndpointKind("https://api.minimaxi.com.evil.example"), null, "a look-alike host is not the vendor's");
	assert.equal(providers.minimaxEndpointKind(""), null);

	// DSH's catalog names `minimax` (international) and `minimax-cn`.
	assert.equal(providers.minimaxRouteKind("minimax", ""), "intl");
	assert.equal(providers.minimaxRouteKind("minimax-cn", ""), "cn");
	assert.equal(providers.minimaxRouteKind("MINIMAX_CHINA", ""), "cn");
	assert.equal(providers.minimaxRouteKind("minimax", "https://api.minimaxi.com/anthropic"), "cn", "the base URL outranks the id");
	assert.equal(providers.minimaxRouteKind("openai", "https://api.openai.com/v1"), null);

	// The plain key is the international plan's; a `…_CN_…` name the China one's.
	assert.equal(providers.minimaxCredentialKind("MINIMAX_API_KEY"), "intl");
	assert.equal(providers.minimaxCredentialKind("MINIMAX_API_TOKEN"), "intl");
	assert.equal(providers.minimaxCredentialKind("MINIMAX_CN_API_KEY"), "cn");
	assert.equal(providers.minimaxCredentialKind("minimax_china_key"), "cn");
	assert.equal(providers.minimaxCredentialKind("KIMI_API_KEY"), null);
	assert.equal(providers.minimaxCredentialKind(""), null);
});

test("the region hint prefers the route that authenticates with the reading's credential", () => {
	const routes = [
		{ id: "minimax-cn", apiKeyEnv: "MINIMAX_CN_API_KEY", baseURL: "https://api.minimaxi.com/anthropic" },
		{ id: "kimi-coding", apiKeyEnv: "KIMI_API_KEY", baseURL: "" }
	];
	assert.deepEqual(providers.minimaxRegionHint(routes, "MINIMAX_CN_API_KEY"), { kind: "cn", source: "route:minimax-cn" });
	assert.deepEqual(providers.minimaxRegionHint(routes, "MINIMAX_API_KEY"), { kind: "intl", source: "credential" });
	assert.equal(providers.minimaxRegionHint(routes, "SOME_OTHER_KEY"), null);

	// The signature changes with anything the hint depends on.
	const signature = providers.minimaxRouteSignature(routes);
	assert.equal(signature, providers.minimaxRouteSignature(routes.map((route) => ({ ...route }))));
	assert.notEqual(signature, providers.minimaxRouteSignature([
		{ id: "minimax", apiKeyEnv: "MINIMAX_CN_API_KEY", baseURL: "" },
		routes[1]
	]));
});

test("the token plan reports each window as the share that is left", () => {
	const { windows, planName, planEnd } = providers.normalizeMinimaxUsage(minimaxFixture(), NOW());

	// The video lane comes first and carries counts; the text lane is the one shown.
	assert.deepEqual(windows.map((window) => [window.key, window.labelKey, window.percent, window.status]), [
		["five-hour", "window.five-hour", 4, "ok"],
		["weekly", "window.weekly", 1, "ok"]
	]);
	assert.equal("used" in windows[0], false, "a percentage window shows no counts it was not computed from");
	assert.equal(windows[0].resetsAt, new Date(MINIMAX_EPOCH + 18_000_000).toISOString());
	assert.equal(windows[0].windowMs, 18_000_000, "the five-hour window is as long as the vendor says");
	assert.equal(windows[1].resetsAt, new Date(MINIMAX_EPOCH + 604_800_000).toISOString());
	assert.equal(planName, "Token Plan · TokenPlanPlus-年度会员");
	assert.equal(planEnd, "2100-01-01T00:00:00.000Z");
});

test("the older coding plan reports counts, and what is left is not what was used", () => {
	const { windows, planName } = providers.normalizeMinimaxUsage(codingPlanFixture(), NOW());

	// 250 of 1000 prompts are left, so 750 are used; 4400 of the weekly 5000.
	assert.deepEqual(windows.map((window) => [window.key, window.percent, window.used, window.cap]), [
		["five-hour", 75, 750, 1000],
		["weekly", 12, 600, 5000]
	]);
	assert.equal(planName, "MiniMax Coding Plan Plus");
	// The reset time is the window's end while it is ahead, not now plus the remainder.
	assert.equal(windows[0].resetsAt, new Date(MINIMAX_EPOCH + 18_000_000).toISOString());
});

test("a window without start and end times resets at now plus what remains of it", () => {
	const now = MINIMAX_EPOCH + 1_000_000;
	const { windows } = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "MiniMax-M2", current_interval_total_count: 100, current_interval_usage_count: 40, remains_time: 3600 }]
	}, now);
	// The remainder arrives in seconds, or in milliseconds past a million.
	assert.equal(windows[0].resetsAt, new Date(now + 3_600_000).toISOString());
	assert.equal(windows[0].windowMs, 5 * 3600e3, "an unknown length falls back to the canonical window");
	const late = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "MiniMax-M2", current_interval_total_count: 100, current_interval_usage_count: 40, remains_time: 3_600_000 }]
	}, now);
	assert.equal(late.windows[0].resetsAt, new Date(now + 3_600_000).toISOString());
	// The weekly remainder is spelled with the lane prefix in real payloads.
	const weekly = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{
			model_name: "MiniMax-M2",
			current_interval_remaining_percent: 50,
			current_weekly_remaining_percent: 20,
			current_weekly_remains_time: 7200
		}]
	}, now);
	assert.equal(weekly.windows[1].resetsAt, new Date(now + 7_200_000).toISOString());
});

test("the remainder's other spellings, an explicit used count and camelCase fields are all read", () => {
	// `…_remaining_count` names the remainder outright.
	const named = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "MiniMax-M2", current_interval_total_count: 300, current_interval_remaining_count: 120 }]
	}, NOW());
	assert.deepEqual(named.windows.map((window) => [window.percent, window.used, window.cap]), [[60, 180, 300]]);

	// An explicit used count outranks what the remainder implies, within the window.
	const used = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		modelRemains: [null, { currentIntervalTotalCount: "500", currentIntervalUsedCount: "123", remainsTime: 7200000 }]
	}, NOW());
	assert.deepEqual(used.windows.map((window) => [window.percent, window.used, window.cap]), [[24.6, 123, 500]]);

	// The whole payload may sit in `data`, and numbers may travel as strings or "96%".
	const nested = providers.normalizeMinimaxUsage({
		data: {
			base_resp: { status_code: "0" },
			current_subscribe_title: "Token Plan · Max",
			model_remains: [{ model_name: "general", current_interval_remaining_percent: "96%", current_weekly_remaining_percent: 88 }]
		}
	}, NOW());
	assert.deepEqual(nested.windows.map((window) => [window.key, window.percent]), [["five-hour", 4], ["weekly", 12]]);
	assert.equal(nested.planName, "Token Plan · Max");
});

test("a share the vendor sends as a used percentage is read like a remaining one", () => {
	const { windows } = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{
			model_name: "general",
			current_interval_used_percent: 25,
			current_interval_total_percent: 100,
			current_weekly_used_percent: 30,
			current_weekly_total_percent: 150
		}]
	}, NOW());
	// A boosted weekly window (150% of the plan) is scaled back to the plain share.
	assert.deepEqual(windows.map((window) => [window.key, window.percent]), [["five-hour", 25], ["weekly", 20]]);
});

test("a window the vendor marks status 3 on an empty quota is not shown", () => {
	// A plan without a weekly limit: the weekly lane says "3, nothing counted, 100% left".
	const { windows } = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{
			model_name: "general",
			current_interval_remaining_percent: 40,
			current_weekly_total_count: 0,
			current_weekly_usage_count: 0,
			current_weekly_remaining_percent: 100,
			current_weekly_status: 3
		}]
	}, NOW());
	assert.deepEqual(windows.map((window) => window.key), ["five-hour"]);

	// Status 3 on a window that does carry quota is an ordinary window.
	const real = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "general", current_interval_remaining_percent: 40, current_interval_status: 3 }]
	}, NOW());
	assert.equal(real.windows[0].percent, 60);
});

test("the lane coding requests drain is found whatever the plan names it", () => {
	// One row is the plan's lane whatever it is called.
	const single = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [{ model_name: "some-internal-lane-name", current_interval_remaining_percent: 50 }]
	}, NOW());
	assert.equal(single.windows[0].percent, 50);

	// A text lane this adapter does not know by name: the first row that is not
	// plainly a media lane stands in, rather than failing the whole read.
	const unknown = providers.normalizeMinimaxUsage({
		base_resp: { status_code: 0 },
		model_remains: [
			{ model_name: "hailuo-2.3", current_interval_remaining_percent: 10 },
			{ model_name: "speech-02-hd", current_interval_remaining_percent: 20 },
			{ model_name: "abab6.5s-chat", current_interval_remaining_percent: 70 }
		]
	}, NOW());
	assert.equal(unknown.windows[0].percent, 30);
});

test("an answer without a text quota lane is an error the caller can fall back from", () => {
	for (const payload of [
		{ base_resp: { status_code: 0 }, model_remains: [] },
		{ base_resp: { status_code: 0 }, model_remains: [{ model_name: "video", current_interval_remaining_percent: 10 }] },
		{ base_resp: { status_code: 0 }, model_remains: [null, { current_interval_total_count: 0, current_interval_usage_count: 1 }] },
		{ base_resp: { status_code: 0 } },
		null
	]) {
		assert.throws(() => providers.normalizeMinimaxUsage(payload, NOW()), (error) => {
			assert.equal(error.code, "invalid-response");
			assert.equal(error.missing, true, "the caller may still ask the plan's older endpoint");
			return true;
		});
	}
});

test("the vendor's status envelope refuses, throttles or fails a read", () => {
	// HTTP 200 carries business failures: 1004 means this host does not know the key.
	assert.throws(() => providers.normalizeMinimaxUsage({ base_resp: { status_code: 1004, status_msg: "invalid api key" } }), (error) => {
		assert.equal(error.rejected, true);
		assert.equal(error.transient, undefined);
		assert.match(error.message, /MiniMax Coding Plan: invalid api key/);
		return true;
	});
	// A message that names the login means the same, whatever the status says.
	assert.throws(() => providers.normalizeMinimaxUsage({ base_resp: { status_code: 2048, status_msg: "cookie is missing, log in again" } }), (error) => {
		assert.equal(error.rejected, true);
		return true;
	});
	// A throttle is transient: the last good numbers may cover it.
	assert.throws(() => providers.normalizeMinimaxUsage({ base_resp: { status_code: 1002 } }), (error) => error.transient === true);
	// The message names a throttle whatever status carries it.
	assert.throws(() => providers.normalizeMinimaxUsage({ base_resp: { status_code: 2048, status_msg: "too many requests" } }), (error) => error.transient === true);
	// Anything else is a state the user has to see.
	assert.throws(() => providers.normalizeMinimaxUsage({ base_resp: { status_code: 2048, status_msg: "insufficient balance" } }), (error) => {
		assert.equal(error.code, "api-error");
		assert.equal(error.transient, undefined);
		assert.equal(error.rejected, undefined);
		assert.match(error.message, /insufficient balance \(status 2048\)/);
		return true;
	});
	// An envelope without text is described by its status alone.
	assert.throws(() => providers.normalizeMinimaxUsage({ base_resp: { status_code: 2048 } }), /MiniMax Coding Plan: status 2048$/);
});

test("readMinimax asks the international host first for the plain key", async () => {
	const wire = installWire();
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		now: NOW
	});

	assert.equal(result.id, "minimax");
	assert.equal(result.name, "MiniMax Coding Plan");
	assert.equal(result.short, "MM");
	assert.equal(result.status, "ok");
	assert.deepEqual(result.account, { ref: "MINIMAX_API_KEY", id: null, name: "" });
	assert.deepEqual(result.plan, {
		id: null,
		name: "Token Plan · TokenPlanPlus-年度会员",
		status: null,
		periodStart: null,
		periodEnd: "2100-01-01T00:00:00.000Z",
		totalCredits: null
	});
	assert.equal(result.source, "credential:MINIMAX_API_KEY");
	assert.equal(result.balance, null);
	assert.equal(result.meta.region, "https://api.minimax.io");
	assert.equal(result.meta.regionKind, "intl");
	assert.equal(result.meta.quotaEndpoint, "token-plan-percent");
	assert.equal(result.meta.regionHint, "intl", "DSH's minimax route defaults to the international host");
	assert.equal(result.meta.regionHintFrom, "credential");
	assert.deepEqual(result.windows.map((window) => [window.key, window.percent]), [["five-hour", 4], ["weekly", 1]]);

	assert.deepEqual(minimaxCalls(wire).map((request) => request.url), ["https://api.minimax.io/backend/account/token_plan/remains_percent"]);
	const [request] = minimaxCalls(wire);
	assert.equal(request.method, "GET");
	assert.equal(request.headers.get("authorization"), "Bearer sk-minimax");
	assert.equal(request.headers.get("accept"), "application/json");
	assert.equal(request.body, null);
});

test("a China-named key or a minimax-cn route asks the China host first", async () => {
	const named = installWire({ minimax: { intl: minimaxFixture(), cn: minimaxFixture() } });
	// Only the China key is on the machine: nothing but its name says which plan.
	const byName = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_CN_API_KEY: "sk-cn" })
	});
	assert.equal(byName.account.ref, "MINIMAX_CN_API_KEY");
	assert.equal(byName.meta.regionHintFrom, "credential");
	assert.equal(minimaxCalls(named)[0].url, "https://api.minimaxi.com/backend/account/token_plan/remains_percent");

	const routed = installWire({ minimax: { intl: minimaxFixture(), cn: minimaxFixture() } });
	const byRoute = await providers.readMinimax({
		config: { region: "auto" },
		refs: ["MINIMAX_CN_API_KEY", "MINIMAX_API_KEY"],
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-intl", MINIMAX_CN_API_KEY: "sk-cn" }),
		regionHint: async (ref) => ({ kind: ref === "MINIMAX_CN_API_KEY" ? "cn" : "intl", source: "route:minimax-cn" })
	});
	assert.equal(byRoute.meta.regionKind, "cn");
	assert.equal(byRoute.meta.regionHintFrom, "route:minimax-cn");
	assert.equal(minimaxCalls(routed)[0].url, "https://api.minimaxi.com/backend/account/token_plan/remains_percent");
});

test("the older coding-plan endpoint is asked only when the token plan is absent", async () => {
	const wire = installWire({ minimax: { intl: codingPlanFixture(), cn: null }, minimaxTokenPlanAbsent: true });
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		now: NOW
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.quotaEndpoint, "coding-plan");
	assert.equal(result.plan.name, "MiniMax Coding Plan Plus");
	assert.deepEqual(result.windows.map((window) => [window.key, window.percent, window.used, window.cap]), [
		["five-hour", 75, 750, 1000],
		["weekly", 12, 600, 5000]
	]);
	assert.deepEqual(minimaxCalls(wire).map((request) => request.url), [
		"https://api.minimax.io/backend/account/token_plan/remains_percent",
		"https://api.minimax.io/v1/token_plan/remains",
		"https://api.minimax.io/v1/api/openplatform/coding_plan/remains"
	]);
});

test("a token plan that answers without quota also falls back to the older endpoint", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(String(url));
		// The newer path knows the account but reports no lanes yet.
		return jsonResponse(/\/token_plan\/remains(_percent)?$/.test(String(url)) ? { base_resp: { status_code: 0 }, model_remains: [] } : codingPlanFixture());
	};
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		fetchImpl,
		now: NOW
	});
	assert.equal(result.meta.quotaEndpoint, "coding-plan");
	assert.equal(urls.length, 3);
});

test("the documented percentage endpoint reads used/total percentages and end times", async () => {
	installWire({
		minimax: {
			intl: {
				base_resp: { status_code: 0 },
				model_remains: [{
					model_name: "general",
					current_interval_used_percent: "8%",
					current_interval_total_percent: "100%",
					current_interval_status: 1,
					end_time: MINIMAX_EPOCH,
					remains_time: 1_500_000,
					current_weekly_used_percent: "19%",
					current_weekly_total_percent: "100%",
					current_weekly_status: 1,
					weekly_end_time: MINIMAX_EPOCH + 604_800_000,
					weekly_remains_time: 544_690_664
				}]
			},
			cn: null
		}
	});
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		now: NOW
	});

	assert.equal(result.meta.quotaEndpoint, "token-plan-percent");
	assert.deepEqual(result.windows.map((window) => [window.key, window.percent]), [["five-hour", 8], ["weekly", 19]]);
	assert.equal(result.windows.find((window) => window.key === "weekly").resetsAt, new Date(MINIMAX_EPOCH + 604_800_000).toISOString());
});

test("a 1016 refusal from the newest path still lets the legacy token plan answer", async () => {
	const urls = [];
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "intl" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		now: NOW,
		fetchImpl: async (url) => {
			urls.push(String(url));
			if (String(url).includes("/backend/account/")) return jsonResponse({ base_resp: { status_code: 1016, status_msg: "invalid api key" } });
			return jsonResponse(minimaxFixture());
		}
	});

	assert.equal(result.meta.quotaEndpoint, "token-plan");
	assert.deepEqual(urls, [
		"https://api.minimax.io/backend/account/token_plan/remains_percent",
		"https://api.minimax.io/v1/token_plan/remains"
	]);
});

test("a refused key on the newest path still asks the legacy token plan, but not the coding plan", async () => {
	// Each host answers the percentage path and the legacy token-plan path with
	// 401. The coding-plan path of the same host is not tried: the key was
	// refused, not the endpoint found missing.
	const wire = installWire({ minimax: { intl: null, cn: null } });
	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" })
	}), (error) => {
		assert.equal(error.code, "http-error");
		assert.equal(error.httpStatus, 401);
		assert.equal(error.transient, false);
		assert.match(error.message, /both api\.minimax\.io and api\.minimaxi\.com answered/);
		return true;
	});
	assert.deepEqual(minimaxCalls(wire).map((request) => request.url), [
		"https://api.minimax.io/backend/account/token_plan/remains_percent",
		"https://api.minimax.io/v1/token_plan/remains",
		"https://api.minimaxi.com/backend/account/token_plan/remains_percent",
		"https://api.minimaxi.com/v1/token_plan/remains"
	]);
});

test("only a refused key moves on to the other host; a wire failure does not", async () => {
	const refused = installWire({ minimax: { intl: null, cn: minimaxFixture() } });
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		now: NOW
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.regionKind, "cn", "the badge names the host that answered");
	assert.deepEqual(minimaxCalls(refused).map((request) => request.url), [
		"https://api.minimax.io/backend/account/token_plan/remains_percent",
		"https://api.minimax.io/v1/token_plan/remains",
		"https://api.minimaxi.com/backend/account/token_plan/remains_percent"
	]);

	const offline = installWire({ minimaxError: new TypeError("fetch failed") });
	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" })
	}), (error) => {
		assert.equal(error.code, "network-error");
		assert.equal(error.transient, true);
		assert.equal(error.message, "MiniMax Coding Plan (api.minimax.io): fetch failed");
		return true;
	});
	assert.equal(minimaxCalls(offline).length, 1);
});

test("a throttled host is transient, and a business failure in its envelope is final", async () => {
	const throttled = [];
	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		fetchImpl: async (url) => {
			throttled.push(String(url));
			return jsonResponse({ base_resp: { status_code: 1002, status_msg: "rate limited" } });
		}
	}), (error) => {
		assert.equal(error.code, "api-error");
		assert.equal(error.transient, true);
		assert.match(error.message, /MiniMax Coding Plan \(api\.minimax\.io\): rate limited/);
		return true;
	});
	assert.equal(throttled.length, 1, "a throttle is not a missing endpoint either");

	const failed = [];
	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		fetchImpl: async (url) => {
			failed.push(String(url));
			return jsonResponse({ base_resp: { status_code: 2048, status_msg: "insufficient balance" } });
		}
	}), (error) => {
		assert.equal(error.code, "api-error");
		assert.equal(error.transient, false);
		return true;
	});
	assert.equal(failed.length, 1);
});

test("without a key nothing is sent, and every documented name is looked at", async () => {
	const wire = installWire();
	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		resolveCredential: resolver({})
	}), (error) => {
		assert.equal(error.code, "no-credential");
		assert.equal(error.message, "MiniMax Coding Plan: no API key (set MINIMAX_API_KEY, or MINIMAX_CN_API_KEY / MINIMAX_API_TOKEN)");
		return true;
	});
	assert.equal(wire.requests.length, 0);

	// A machine that only has the CLI's name still reads, through the host-ordered refs.
	const token = installWire();
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "auto" },
		refs: ["MINIMAX_API_KEY", "MINIMAX_CN_API_KEY", "MINIMAX_API_TOKEN"],
		resolveCredential: resolver({ MINIMAX_API_TOKEN: "sk-token" }),
		now: NOW
	});
	assert.equal(result.account.ref, "MINIMAX_API_TOKEN");
	assert.equal(result.meta.regionKind, "intl");
});

test("a pinned region asks that host alone and never reads the routes", async () => {
	const wire = installWire({ minimax: { intl: minimaxFixture(), cn: minimaxFixture() } });
	let asked = false;
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", region: "cn" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		now: NOW,
		regionHint: async () => {
			asked = true;
			return { kind: "intl", source: "route:minimax" };
		}
	});
	assert.equal(asked, false);
	assert.equal(result.meta.regionKind, "cn");
	assert.equal("regionHint" in result.meta, false);
	assert.deepEqual(minimaxCalls(wire).map((request) => request.url), ["https://api.minimaxi.com/backend/account/token_plan/remains_percent"]);
});

test("an invalid base URL never receives the key", async () => {
	const seen = [];
	const warns = [];
	const fetchImpl = async (url) => {
		seen.push(String(url));
		return jsonResponse(minimaxFixture());
	};
	const result = await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", baseUrl: "https://user:pass@minimax.evil.example", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		fetchImpl,
		warn: (message) => warns.push(message)
	});
	assert.deepEqual(seen, ["https://api.minimax.io/backend/account/token_plan/remains_percent"], "the probe order falls back to the region setting");
	assert.equal(result.status, "ok");
	assert.equal(warns.length, 1);
	assert.match(warns[0], /minimaxBaseUrl .* is not a valid base URL/);
	assert.equal(warns[0].includes("sk-minimax"), false, "a warning never carries the credential");

	// An explicit endpoint replaces both hosts and both default paths.
	const proxy = [];
	await providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", baseUrl: "https://proxy.example/minimax", region: "auto" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		fetchImpl: async (url) => {
			proxy.push(String(url));
			return jsonResponse(minimaxFixture());
		}
	});
	assert.deepEqual(proxy, ["https://proxy.example/minimax/backend/account/token_plan/remains_percent"]);

	await assert.rejects(providers.readMinimax({
		config: { apiKeyEnv: "MINIMAX_API_KEY", baseUrl: "https://user:pass@minimax.evil.example", region: "custom" },
		resolveCredential: resolver({ MINIMAX_API_KEY: "sk-minimax" }),
		fetchImpl
	}), (error) => {
		assert.equal(error.code, "no-endpoint");
		assert.equal(error.message, "MiniMax Coding Plan: custom region needs minimaxBaseUrl");
		return true;
	});
});
