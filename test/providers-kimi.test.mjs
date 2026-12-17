// Provider adapter: the Kimi Code read. Its quota shape (ratio pools beside
// legacy counters), the plan badge from the membership level, and the two-host
// contract it shares with MiniMax (lib/providers/dual-host.js).

// Every test uses the hermetic wire from support/harness.mjs, or a fetch stub
// of its own for hosts the wire does not know.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
	installWire,
	jsonResponse,
	kimiFixture,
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

const kimiCalls = (wire) => wire.requests.filter((request) => /api\.kimi\.(com|ai)\//.test(request.url));

test("the Kimi Code hosts, regions and credential names are the documented ones", () => {
	assert.equal(providers.DEFAULT_KIMI_API_KEY_ENV, "KIMI_API_KEY");
	assert.deepEqual([...providers.KIMI_KNOWN_REFS], ["KIMI_API_KEY"]);
	assert.deepEqual([...providers.KIMI_REGIONS], ["auto", "intl", "cn", "custom"]);
	assert.deepEqual({ ...providers.KIMI_HOSTS }, { intl: "https://api.kimi.ai", cn: "https://api.kimi.com" });
});

test("the quota URL accepts a base that stops at the host, at /coding or at /coding/v1", () => {
	const usageUrl = providers.kimiUsageUrl;
	assert.equal(usageUrl("https://api.kimi.com"), "https://api.kimi.com/coding/v1/usages");
	assert.equal(usageUrl("https://api.kimi.ai/"), "https://api.kimi.ai/coding/v1/usages");
	assert.equal(usageUrl("https://api.kimi.com/coding"), "https://api.kimi.com/coding/v1/usages");
	assert.equal(usageUrl("https://api.kimi.com/coding/v1/"), "https://api.kimi.com/coding/v1/usages");
	assert.equal(usageUrl("https://proxy.example/kimi/coding/v1"), "https://proxy.example/kimi/coding/v1/usages");
});

test("Kimi endpoints, routes and credential names sort into the two plan versions", () => {
	// Base URLs: exactly the vendor's hosts, or a custom one.
	assert.equal(providers.kimiBaseKind("https://api.kimi.com"), "cn");
	assert.equal(providers.kimiBaseKind("https://api.kimi.ai/"), "intl");
	assert.equal(providers.kimiBaseKind("https://proxy.example"), "custom");

	// Endpoints a model route may name; a path prefix still counts.
	assert.equal(providers.kimiEndpointKind("https://api.kimi.com/coding/v1"), "cn");
	assert.equal(providers.kimiEndpointKind("https://api.kimi.ai"), "intl");
	assert.equal(providers.kimiEndpointKind("http://127.0.0.1:8080/coding/v1"), null);
	assert.equal(providers.kimiEndpointKind(""), null);

	// DSH's catalog names one route, `kimi-coding`, on the China host.
	assert.equal(providers.kimiRouteKind("kimi-coding", ""), "cn");
	assert.equal(providers.kimiRouteKind("kimi", ""), "cn");
	assert.equal(providers.kimiRouteKind("kimi-coding-intl", ""), "intl");
	assert.equal(providers.kimiRouteKind("kimi-coding", "https://api.kimi.ai/coding/v1"), "intl", "the base URL outranks the id");
	assert.equal(providers.kimiRouteKind("openai", "https://api.openai.com/v1"), null);
	assert.equal(providers.kimiRouteKind("my-proxy", ""), null, "a route without a Kimi id or host is not Kimi's");

	// A plain KIMI_API_KEY is the China plan's default; a host-specific name says which.
	assert.equal(providers.kimiCredentialKind("KIMI_API_KEY"), "cn");
	assert.equal(providers.kimiCredentialKind("kimi_intl_key"), "intl");
	assert.equal(providers.kimiCredentialKind("KIMI_CODE_GLOBAL"), "intl");
	assert.equal(providers.kimiCredentialKind("KIMI_CN_API_KEY"), "cn");
	assert.equal(providers.kimiCredentialKind("KIMI_CHINA_KEY"), "cn");
	assert.equal(providers.kimiCredentialKind("ZAI_API_KEY"), null);
	assert.equal(providers.kimiCredentialKind(""), null);
});

test("the region hint prefers the route that authenticates with the reading's credential", () => {
	const routes = [
		{ id: "openai", apiKeyEnv: "OPENAI_API_KEY", baseURL: "https://api.openai.com/v1" },
		{ id: "kimi-coding", apiKeyEnv: "KIMI_API_KEY", baseURL: "" }
	];
	assert.deepEqual(providers.kimiRegionHint(routes, "KIMI_API_KEY"), { kind: "cn", source: "route:kimi-coding" });
	// The route names another key: the credential's own name is the only signal left.
	assert.deepEqual(providers.kimiRegionHint(routes, "KIMI_INTL_API_KEY"), { kind: "intl", source: "credential" });
	assert.equal(providers.kimiRegionHint(routes, "SOME_OTHER_KEY"), null);
	// Two Kimi routes for one key on two hosts say nothing.
	assert.equal(providers.kimiRegionHint([
		{ id: "kimi-coding", apiKeyEnv: "KIMI_API_KEY", baseURL: "https://api.kimi.com/coding/v1" },
		{ id: "kimi-coding-intl", apiKeyEnv: "KIMI_API_KEY", baseURL: "https://api.kimi.ai/coding/v1" }
	], "KIMI_API_KEY"), null);
	assert.deepEqual(providers.kimiRegionHint(null, "KIMI_API_KEY"), { kind: "cn", source: "credential" }, "a missing route list only loses the route hint");

	// The signature changes with anything the hint depends on.
	const signature = providers.kimiRouteSignature(routes);
	assert.equal(signature, providers.kimiRouteSignature(routes.map((route) => ({ ...route }))));
	assert.notEqual(signature, providers.kimiRouteSignature([
		{ id: "kimi-coding", apiKeyEnv: "KIMI_API_KEY", baseURL: "https://api.kimi.ai/coding/v1" },
		routes[0]
	]));
});

test("the plan badge is the vendor's own plan name for a known level", () => {
	const planName = providers.kimiPlanName;
	// The first membership catalogue: the levels map to the plans it sold.
	assert.equal(planName("LEVEL_INTERMEDIATE"), "Allegretto");
	assert.equal(planName("LEVEL_INTERMEDIATE", "GOODS_VERSION_V1"), "Allegretto");
	assert.equal(planName("LEVEL_BASIC"), "Moderato");
	assert.equal(planName("LEVEL_ADVANCED"), "Allegro");
	assert.equal(planName(" LEVEL_INTERMEDIATE "), "Allegretto");
	// Under another catalogue the same enum may be another plan: show its word.
	assert.equal(planName("LEVEL_INTERMEDIATE", "GOODS_VERSION_V2"), "Intermediate");
	assert.equal(planName("LEVEL_PLUS", "GOODS_VERSION_V2"), "Plus");
	assert.equal(planName("level_pro"), "Pro");
	assert.equal(planName("LEVEL_SOMETHING_NEW"), "Something New");
	// Nothing to name.
	assert.equal(planName("LEVEL_UNSPECIFIED"), null);
	assert.equal(planName("LEVEL_"), null);
	assert.equal(planName(""), null);
	assert.equal(planName(undefined), null);
	assert.equal(planName(7), null);
});

test("the quota payload's ratio pools are the three windows", () => {
	const windows = providers.normalizeKimiUsage(kimiFixture());
	assert.deepEqual(windows.map((window) => [window.key, window.labelKey, window.percent, window.status]), [
		["five-hour", "window.five-hour", 12.5, "ok"],
		["weekly", "window.weekly", 26, "ok"],
		["monthly", "window.monthly", 50, "ok"]
	]);
	assert.equal(windows[0].resetsAt, "2099-02-07T12:32:50.000Z");
	assert.equal(windows[0].windowMs, 5 * 3600e3, "the five-hour window carries the time bar's length");
	assert.equal("used" in windows[0], false, "a ratio pool has no absolute counts to show");
	// Kimi Code's share of the monthly pool (`limit_month_code`) is not a fourth window.
	assert.equal(windows.length, 3);
});

test("legacy counters fill the windows a payload has no ratio pool for", () => {
	const windows = providers.normalizeKimiUsage({
		usage: { limit: "1000", remaining: "740", resetTime: "2099-02-11T17:32:50Z" },
		limits: [
			{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", used: "60", resetTime: "2099-02-07T12:32:50Z" } }
		]
	});
	assert.deepEqual(windows.map((window) => [window.key, window.percent, window.used, window.cap]), [
		["five-hour", 60, 60, 100],
		["weekly", 26, 260, 1000]
	]);
	assert.equal(windows[0].windowMs, 300 * 60_000);
	assert.equal(windows[1].windowMs, 7 * 86400e3, "the weekly counters carry no length; the canonical one applies");

	// Flat rows and snake_case window keys are the same counters.
	const flat = providers.normalizeKimiUsage({
		limits: [{ limit: "200", remaining: "150", reset_time: "2099-02-07T12:32:50Z", window: { duration: 5, time_unit: "TIME_UNIT_HOUR" } }]
	});
	assert.deepEqual(flat.map((window) => [window.key, window.percent]), [["five-hour", 25]]);
});

test("an exhausted pool is an exceeded window and a share above one is capped", () => {
	const windows = providers.normalizeKimiUsage({
		usages: {
			limit_5h: { used_ratio: 1, reset_time: "2099-02-07T12:32:50Z" },
			limit_7d: { used_ratio: 1.4, reset_time: "2099-02-11T17:32:50Z" }
		}
	});
	assert.deepEqual(windows.map((window) => [window.key, window.percent, window.status]), [
		["five-hour", 100, "exceeded"],
		["weekly", 100, "exceeded"]
	]);
});

test("the newer plans report no weekly pool: the card then has no weekly window", () => {
	const windows = providers.normalizeKimiUsage({
		usages: {
			limit_5h: { used_ratio: 0.125, reset_time: "2099-02-07T12:32:50Z" },
			limit_month_total: { used_ratio: 0.5, reset_time: "2099-03-01T00:00:00Z" }
		},
		limits: [
			{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "1000", remaining: "875", resetTime: "2099-02-07T12:32:50Z" } }
		]
	});
	assert.deepEqual(windows.map((window) => window.key), ["five-hour", "monthly"]);
});

test("when a pool and its own counters disagree, the more exhausted reading is shown", () => {
	const base = kimiFixture();
	// Same five-hour window, same reset: the counters show 60% used against the
	// pool's 12.5%. Under-reporting spent quota is the worse mistake.
	const countersHigher = {
		...base,
		limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "40", resetTime: "2099-02-07T12:32:50Z" } }]
	};
	const [fiveHour] = providers.normalizeKimiUsage(countersHigher);
	assert.equal(fiveHour.percent, 60);
	assert.equal(fiveHour.used, 60, "the counters that won are the ones shown");
	assert.equal(fiveHour.cap, 100);

	// A counter window of another length is not this window's second reading.
	const otherLength = providers.normalizeKimiUsage({
		...base,
		limits: [{ window: { duration: 60, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "40", resetTime: "2099-02-07T12:32:50Z" } }]
	});
	assert.equal(otherLength[0].percent, 12.5);

	// Reset clocks more than a couple of seconds apart are different windows.
	const otherClock = providers.normalizeKimiUsage({
		...base,
		limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "40", resetTime: "2099-02-07T12:40:00Z" } }]
	});
	assert.equal(otherClock[0].percent, 12.5);

	// The legacy clocks differ by about 1.45 seconds: still the same window.
	const skewedClock = providers.normalizeKimiUsage({
		...base,
		limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", remaining: "40", resetTime: "2099-02-07T12:32:51.450Z" } }]
	});
	assert.equal(skewedClock[0].percent, 60);

	// Counters that show less usage leave the pool's reading in place.
	const countersLower = providers.normalizeKimiUsage({
		...base,
		limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "1000", remaining: "990", resetTime: "2099-02-07T12:32:50Z" } }]
	});
	assert.equal(countersLower[0].percent, 12.5);

	// The weekly `usage` counters are that window's own reading.
	const weekly = providers.normalizeKimiUsage({
		...base,
		usage: { limit: "1000", remaining: "500", resetTime: "2099-02-11T17:32:50Z" }
	});
	assert.equal(weekly[1].percent, 50);
});

test("an answer without any quota is an error, not three empty windows", () => {
	assert.throws(() => providers.normalizeKimiUsage({ usages: {}, limits: [] }), /Kimi Code: response contained no quota windows/);
	assert.throws(() => providers.normalizeKimiUsage(null), /Kimi Code: response contained no quota windows/);
	assert.throws(() => providers.normalizeKimiUsage({ usages: { limit_5h: { used_ratio: "not a number" } } }), /no quota windows/);
	// An unusable counter (no limit) is not a window either.
	assert.throws(() => providers.normalizeKimiUsage({ limits: [{ limit: "0", used: "5" }] }), /no quota windows/);
	assert.throws(() => providers.normalizeKimiUsage({}), (thrown) => thrown.code === "invalid-response");
});

test("a numeric reset timestamp in a counter window is kept", () => {
	const at = Date.parse("2099-02-07T12:32:50Z");
	const [fiveHour] = providers.normalizeKimiUsage({
		limits: [{ window: { duration: 300, timeUnit: "TIME_UNIT_MINUTE" }, detail: { limit: "100", used: "60", resetTime: at } }]
	});
	assert.equal(fiveHour.resetsAt, new Date(at).toISOString());
});

test("a lone weekly counter is the weekly window, never a five-hour one", () => {
	const windows = providers.normalizeKimiUsage({
		limits: [
			{ window: { duration: 7, timeUnit: "TIME_UNIT_DAY" }, detail: { limit: "1000", used: "250" } }
		]
	});
	assert.deepEqual(windows.map((window) => [window.key, window.percent]), [["weekly", 25]]);
});

test("readKimi asks the China host first for the plain key and returns the canonical shape", async () => {
	const wire = installWire({ kimi: { cn: kimiFixture(), intl: null } });
	const result = await providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
	});

	assert.equal(result.id, "kimi");
	assert.equal(result.name, "Kimi Code");
	assert.equal(result.short, "K");
	assert.equal(result.status, "ok");
	assert.deepEqual(result.account, { ref: "KIMI_API_KEY", id: null, name: "" });
	assert.equal(result.plan.id, "LEVEL_INTERMEDIATE");
	assert.equal(result.plan.name, "Allegretto");
	assert.equal(result.source, "credential:KIMI_API_KEY");
	assert.equal(result.requested, null);
	assert.equal(result.fallback, null);
	assert.equal(result.balance, null, "the plan has no top-up balance to read");
	assert.equal(result.meta.region, "https://api.kimi.com");
	assert.equal(result.meta.regionKind, "cn");
	assert.equal(result.meta.regionHint, "cn", "auto mode asked the China plan first because the key is the plain one");
	assert.equal(result.meta.regionHintFrom, "credential");

	assert.deepEqual(kimiCalls(wire).map((request) => request.url), ["https://api.kimi.com/coding/v1/usages"]);
	const [request] = kimiCalls(wire);
	assert.equal(request.method, "GET");
	assert.equal(request.headers.get("authorization"), "Bearer sk-kimi");
	assert.equal(request.headers.get("accept"), "application/json");
	assert.equal(request.body, null, "reading quota never sends a body");
});

test("a route hint picks the plan asked first and is reported with its origin", async () => {
	const wire = installWire({ kimi: { cn: kimiFixture(), intl: kimiFixture() } });
	const result = await providers.readKimi({
		config: { region: "auto" },
		refs: ["KIMI_INTL_API_KEY", "KIMI_API_KEY"],
		resolveCredential: resolver({ KIMI_INTL_API_KEY: "sk-intl", KIMI_API_KEY: "sk-cn" }),
		regionHint: async (ref) => ({ kind: "intl", source: "route:kimi-coding" })
	});
	assert.equal(result.account.ref, "KIMI_INTL_API_KEY", "the host-ordered refs decide which key is read");
	assert.equal(result.meta.regionKind, "intl");
	assert.equal(result.meta.regionHintFrom, "route:kimi-coding");
	assert.equal(kimiCalls(wire)[0].url, "https://api.kimi.ai/coding/v1/usages");

	// A broken hint only loses the hint: the key's own name still orders the hosts.
	const fallback = await providers.readKimi({
		config: { region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		regionHint: async () => { throw new Error("loader unavailable"); }
	});
	assert.equal(fallback.status, "ok");
	assert.equal(fallback.meta.regionHintFrom, "credential");
});

test("a pinned region asks that host alone", async () => {
	const wire = installWire({ kimi: { cn: null, intl: kimiFixture() } });
	let asked = false;
	const result = await providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "intl" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		regionHint: async () => {
			asked = true;
			return { kind: "cn", source: "route:kimi-coding" };
		}
	});
	assert.equal(asked, false, "a pinned region never consults the routes");
	assert.equal(result.meta.regionKind, "intl");
	assert.equal("regionHint" in result.meta, false);
	assert.deepEqual(kimiCalls(wire).map((request) => request.url), ["https://api.kimi.ai/coding/v1/usages"]);

	// Pinning the China region must not send the key to the international host
	// even when China refuses it: the user said which plan they own.
	const pinned = installWire({ kimi: { cn: null, intl: kimiFixture() } });
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "cn" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
	}), /Kimi Code \(api\.kimi\.com\): 401/);
	assert.equal(kimiCalls(pinned).length, 1);
});

test("only a refused key is sent on to the other host", async () => {
	const refused = installWire({ kimi: { cn: null, intl: kimiFixture() } });
	const result = await providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
	});
	assert.equal(result.status, "ok");
	assert.equal(result.meta.regionKind, "intl", "the badge names the host that answered");
	assert.deepEqual(kimiCalls(refused).map((request) => request.url), [
		"https://api.kimi.com/coding/v1/usages",
		"https://api.kimi.ai/coding/v1/usages"
	]);

	// A wire failure ends the read at once: the key is not forwarded.
	const offline = installWire({ kimi: { cn: null, intl: kimiFixture() }, kimiError: new TypeError("fetch failed") });
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
	}), (error) => {
		assert.equal(error.code, "network-error");
		assert.equal(error.transient, true);
		assert.equal(error.message, "Kimi Code (api.kimi.com): fetch failed");
		return true;
	});
	assert.equal(kimiCalls(offline).length, 1);
});

test("a key both hosts refuse is an actionable error that names both", async () => {
	const wire = installWire({ kimi: { cn: null, intl: null } });
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
	}), (error) => {
		assert.equal(error.code, "http-error");
		assert.equal(error.transient, false, "a wrong key is never covered by stale numbers");
		assert.equal(error.message, 'Kimi Code: both api.kimi.com and api.kimi.ai answered "401: unauthorized"');
		assert.deepEqual(error.account, { ref: "KIMI_API_KEY", id: null, name: "" });
		assert.deepEqual(error.meta.attempts.map((attempt) => attempt.base), ["https://api.kimi.com", "https://api.kimi.ai"]);
		return true;
	});
	assert.equal(kimiCalls(wire).length, 2);
});

test("a refused key is not hidden by a wire failure on the second host", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(String(url));
		if (String(url).includes("api.kimi.com")) return jsonResponse({ error: "unauthorized" }, 401);
		throw new TypeError("fetch failed");
	};
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl
	}), (error) => {
		assert.equal(error.transient, false, "one refusal makes the read final, whatever the last probe returned");
		assert.match(error.message, /api\.kimi\.com/);
		assert.match(error.message, /api\.kimi\.ai/);
		return true;
	});
	assert.deepEqual(urls, [
		"https://api.kimi.com/coding/v1/usages",
		"https://api.kimi.ai/coding/v1/usages"
	]);
});

test("an answer without quota on the hinted host is final, not a reason to try the other", async () => {
	const wire = installWire({ kimi: { cn: { usages: {}, limits: [] }, intl: kimiFixture() } });
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
	}), (error) => {
		assert.equal(error.code, "invalid-response");
		assert.equal(error.transient, false);
		return true;
	});
	assert.equal(kimiCalls(wire).length, 1, "the host accepted the key; the other plan is not this key's");
});

test("a throttling answer on the hinted host is transient and not forwarded", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(String(url));
		return jsonResponse({ error: "rate limited" }, 429);
	};
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl
	}), (error) => {
		assert.equal(error.code, "http-error");
		assert.equal(error.httpStatus, 429);
		assert.equal(error.transient, true);
		assert.match(error.message, /Kimi Code \(api\.kimi\.com\): 429/);
		return true;
	});
	assert.deepEqual(urls, ["https://api.kimi.com/coding/v1/usages"]);
});

test("without a key nothing is sent and the message names the variable", async () => {
	const wire = installWire();
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
		resolveCredential: resolver({})
	}), (error) => {
		assert.equal(error.code, "no-credential");
		assert.equal(error.message, "Kimi Code: no API key (set KIMI_API_KEY)");
		assert.deepEqual(error.account, { ref: "KIMI_API_KEY", id: null, name: "" });
		return true;
	});
	// A pinned ref that has no value is the one the message names.
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "MY_KIMI_KEY", region: "auto" },
		resolveCredential: resolver({})
	}), /Kimi Code: no API key \(set MY_KIMI_KEY, or KIMI_API_KEY\)/);
	assert.equal(wire.requests.length, 0);
});

test("an explicit base URL replaces both hosts", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(String(url));
		return jsonResponse(kimiFixture());
	};
	const result = await providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", baseUrl: "https://proxy.example/kimi/coding/v1", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl
	});
	assert.deepEqual(urls, ["https://proxy.example/kimi/coding/v1/usages"]);
	assert.equal(result.meta.region, "https://proxy.example/kimi/coding/v1");
	assert.equal(result.meta.regionKind, "custom");
	assert.equal("regionHint" in result.meta, false, "an explicit endpoint needs no hint");
});

test("an invalid base URL never receives the key", async () => {
	const seen = [];
	const warns = [];
	const fetchImpl = async (url) => {
		seen.push(String(url));
		return jsonResponse(kimiFixture());
	};
	const result = await providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", baseUrl: "http://kimi.evil.example", region: "auto" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl,
		warn: (message) => warns.push(message)
	});
	assert.deepEqual(seen, ["https://api.kimi.com/coding/v1/usages"], "the probe order falls back to the region setting");
	assert.equal(result.status, "ok");
	assert.equal(warns.length, 1);
	assert.match(warns[0], /kimiBaseUrl .* is not a valid base URL/);
	assert.equal(warns[0].includes("sk-kimi"), false, "a warning never carries the credential");

	// The custom region without an endpoint says so instead of guessing a host.
	await assert.rejects(providers.readKimi({
		config: { apiKeyEnv: "KIMI_API_KEY", baseUrl: "http://kimi.evil.example", region: "custom" },
		resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" }),
		fetchImpl
	}), (error) => {
		assert.equal(error.code, "no-endpoint");
		assert.equal(error.message, "Kimi Code: custom region needs kimiBaseUrl");
		return true;
	});
	assert.equal(seen.length, 1);
});

test("a payload without a membership level yields no plan badge", async () => {
	const read = (fixture) => {
		installWire({ kimi: { cn: fixture, intl: null } });
		return providers.readKimi({
			config: { apiKeyEnv: "KIMI_API_KEY", region: "auto" },
			resolveCredential: resolver({ KIMI_API_KEY: "sk-kimi" })
		});
	};
	const unspecified = await read(kimiFixture({ user: { membership: { level: "LEVEL_UNSPECIFIED" } } }));
	assert.equal(unspecified.plan, null);
	assert.equal(unspecified.status, "ok", "the quota itself is unaffected");

	const { user: _user, ...withoutUser } = kimiFixture();
	const silent = await read(withoutUser);
	assert.equal(silent.plan, null);
	assert.deepEqual(silent.windows.map((window) => window.key), ["five-hour", "weekly", "monthly"]);
});
