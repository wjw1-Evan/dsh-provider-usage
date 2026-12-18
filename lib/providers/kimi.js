// @ts-check
/**
 * dsh-multi-provider-usage — Kimi Code adapter.
 *
 * Reads the Kimi Code plan quota from `GET {host}/coding/v1/usages` (the
 * `Authorization: Bearer <API key>` endpoint the plan's own clients use) and
 * turns its fields into the canonical windows:
 *
 *   - `usages.limit_5h` / `limit_7d` / `limit_month_total` are ratio pools
 *     (`used_ratio` is the share of the allowance already spent) and are
 *     authoritative when present;
 *   - `limits[]` are counter windows (`limit` / `used` / `remaining`, numbers
 *     sent as strings) whose shortest one is the five-hour window;
 *   - `usage` is the weekly window in the same counter shape.
 *
 * Where a window has both, the ratio pool stands unless the counters of that
 * same window show more usage (the two clocks differ by a second or two).
 *
 * `user.membership.level` names the plan (`plan.name` is the vendor's own plan
 * name for it). The plans sold since the membership was renamed report a new
 * catalogue in `version` and no weekly pool at all, so the weekly window is
 * simply absent for them.
 *
 * `limit_month_code` is Kimi Code's share of the shared monthly pool, not an
 * independent limit, so the card shows the pool (`limit_month_total`) alone.
 *
 * The plan is sold on a China (`api.kimi.com`) and an international
 * (`api.kimi.ai`) host; lib/providers/dual-host.js owns the probe order and the
 * credential handling shared with MiniMax.
 */

import { providerInfo, WINDOW_DEFS } from "./catalog.js";
import { ProviderError, fetchJson, finiteNumber, makeWindow, routeRegionHint, routeSignature, toIso } from "./common.js";
import { readDualHost } from "./dual-host.js";

// ── Kimi Code (kimi.com / kimi.ai) ──────────────────────────────────────────

/** Default credential ref: the name DSH's `kimi-coding` model route and the Kimi CLI read. */
export const DEFAULT_KIMI_API_KEY_ENV = "KIMI_API_KEY";
/** Credential refs that hold a Kimi Code plan key, in fallback order. */
export const KIMI_KNOWN_REFS = ["KIMI_API_KEY"];
/** Allowed values for the Kimi region field. */
export const KIMI_REGIONS = ["auto", "intl", "cn", "custom"];
/** The international (`kimi.ai`) and China (`kimi.com`) API hosts. */
export const KIMI_HOSTS = Object.freeze({ intl: "https://api.kimi.ai", cn: "https://api.kimi.com" });

/** `window.timeUnit` values, as milliseconds. */
const KIMI_TIME_UNITS = Object.freeze({
	TIME_UNIT_SECOND: 1_000,
	TIME_UNIT_MINUTE: 60_000,
	TIME_UNIT_HOUR: 3_600_000,
	TIME_UNIT_DAY: 86_400_000,
	// Not seen in a payload yet; named so a week- or month-long counter is
	// never mistaken for the session window for lack of a known unit.
	TIME_UNIT_WEEK: 7 * 86_400_000,
	TIME_UNIT_MONTH: 30 * 86_400_000
});

/**
 * Which Kimi Code version a base URL belongs to (`intl` | `cn` | `custom`).
 * The host decides, like the GLM adapter's: a base that stops at `/coding`
 * or `/coding/v1` on a Kimi host still names the version that answered.
 */
export function kimiBaseKind(baseUrl) {
	return kimiEndpointKind(baseUrl) ?? "custom";
}

/**
 * Which Kimi Code version an API URL (or bare host) belongs to, or null for an
 * unrelated endpoint. A path prefix still counts: model routes point at
 * `/coding/v1` rather than the bare API host.
 * @param {unknown} value
 * @returns {"intl" | "cn" | null}
 */
export function kimiEndpointKind(value) {
	const text = String(value ?? "").trim();
	if (text === "") return null;
	const host = text
		.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
		.replace(/^[^/]*@/, "")
		.split("/")[0]
		.replace(/:\d+$/, "")
		.toLowerCase();
	if (host === "kimi.ai" || host.endsWith(".kimi.ai")) return "intl";
	if (host === "kimi.com" || host.endsWith(".kimi.com")) return "cn";
	return null;
}

/**
 * The Kimi Code version a model-provider route targets. An explicit base URL
 * is authoritative; the route id is the next signal: DSH's catalog names one
 * route, `kimi-coding`, whose default host is the China one.
 * @param {unknown} routeId
 * @param {unknown} baseUrl
 * @returns {"intl" | "cn" | null}
 */
export function kimiRouteKind(routeId, baseUrl) {
	const fromBase = kimiEndpointKind(baseUrl);
	if (fromBase !== null) return fromBase;
	const id = String(routeId ?? "").trim().toLowerCase();
	if (id === "" || !id.includes("kimi")) return null;
	return /intl|international|global/.test(id) ? "intl" : "cn";
}

/**
 * The Kimi Code version a credential reference name implies, or null for a
 * name that does not belong to Kimi: a plain `KIMI_API_KEY` is the China
 * plan's default, an `…_INTL_…` one the international plan's.
 * @param {unknown} ref
 * @returns {"intl" | "cn" | null}
 */
export function kimiCredentialKind(ref) {
	const text = String(ref ?? "").trim().toUpperCase();
	if (text === "" || !text.includes("KIMI")) return null;
	if (/(^|[_-])(CN|CHINA)($|[_-])/.test(text)) return "cn";
	return /INTL|INTERNATIONAL|GLOBAL|OVERSEA/.test(text) ? "intl" : "cn";
}

/** Which plan version the configured model routes imply for a credential (see routeRegionHint). */
export function kimiRegionHint(routes, ref) {
	return routeRegionHint(routes, ref, kimiRouteKind, kimiCredentialKind);
}

/** Stable identity for the routes a Kimi region hint depends on (see routeSignature). */
export function kimiRouteSignature(routes) {
	return routeSignature(routes, kimiRouteKind);
}

/** Build the quota URL for a base that stops at the host, at `/coding` or at `/coding/v1`. */
export function kimiUsageUrl(baseUrl) {
	const base = String(baseUrl ?? "").replace(/\/+$/, "");
	if (/\/coding\/v1$/.test(base)) return `${base}/usages`;
	if (/\/coding$/.test(base)) return `${base}/v1/usages`;
	return `${base}/coding/v1/usages`;
}

/**
 * Names of the plans the first membership catalogue sold, keyed by the
 * `user.membership.level` enum that reports them. Subscribers keep these names
 * after the catalogue changed, so the enum is the only place they still appear.
 */
const KIMI_GOODS_V1 = Object.freeze({
	LEVEL_FREE: "Adagio",
	LEVEL_TRIAL: "Andante",
	LEVEL_BASIC: "Moderato",
	LEVEL_INTERMEDIATE: "Allegretto",
	LEVEL_ADVANCED: "Allegro"
});
/** The `version` that says a payload reports levels of that first catalogue. */
const KIMI_GOODS_V1_VERSION = "GOODS_VERSION_V1";

/**
 * The plan badge for a membership level: the vendor's own plan name when the
 * payload says the level belongs to the first catalogue (a newer one may reuse
 * an enum for a different plan), and otherwise the enum's own word.
 * @param {unknown} level
 * @param {unknown} [version] - the payload's goods catalogue
 * @returns {string | null}
 */
export function kimiPlanName(level, version = undefined) {
	const text = typeof level === "string" ? level.trim() : "";
	if (text === "" || text === "LEVEL_UNSPECIFIED") return null;
	const catalogue = version === undefined || version === null ? KIMI_GOODS_V1_VERSION : version;
	if (catalogue === KIMI_GOODS_V1_VERSION && Object.hasOwn(KIMI_GOODS_V1, text)) return /** @type {Record<string, string>} */ (KIMI_GOODS_V1)[text];
	const bare = text.replace(/^level_/i, "");
	if (bare === "") return null;
	return bare.toLowerCase().replace(/_/g, " ").replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/** The first non-empty string among a row's spellings of one value. */
function firstText(raw, keys) {
	for (const key of keys) {
		if (typeof raw?.[key] === "string" && raw[key].length > 0) return raw[key];
	}
	return null;
}

/** The first reset stamp among a row's spellings, as ISO; numbers are epoch values too. */
function firstResetAt(raw, keys) {
	for (const key of keys) {
		const iso = toIso(raw?.[key]);
		if (iso !== null) return iso;
	}
	return null;
}

/** `{ used_ratio, reset_time }` → the share of the allowance already spent, in percent. */
function ratioPool(raw) {
	if (raw === null || typeof raw !== "object") return null;
	const ratio = finiteNumber(raw.used_ratio);
	return ratio !== null && ratio >= 0 ? { percent: ratio * 100, resetsAt: raw.reset_time ?? null } : null;
}

/**
 * A counter window (`{ limit, used, remaining }`). The vendor sends numbers as
 * strings; `used` is authoritative when present, otherwise it is what the
 * remainder leaves of the limit.
 */
function countUsage(raw) {
	if (raw === null || typeof raw !== "object") return null;
	const cap = finiteNumber(raw.limit);
	const used = finiteNumber(raw.used);
	const remaining = finiteNumber(raw.remaining);
	const resetsAt = firstResetAt(raw, ["resetTime", "resetAt", "reset_time", "reset_at"]);
	if (cap !== null && cap > 0 && used !== null && used >= 0) {
		return { used, cap, resetsAt };
	}
	if (cap !== null && cap > 0 && remaining !== null && remaining >= 0 && remaining <= cap) {
		return { used: cap - remaining, cap, resetsAt };
	}
	return null;
}

/** Length of a `limits[]` window, or null when the vendor did not say. */
function limitWindowMs(raw) {
	const duration = finiteNumber(raw?.duration);
	const unit = String(raw?.timeUnit ?? raw?.time_unit ?? "").toUpperCase();
	const unitMs = /** @type {Record<string, number>} */ (KIMI_TIME_UNITS)[unit];
	return duration !== null && duration > 0 && unitMs !== undefined ? duration * unitMs : null;
}

/**
 * The ratio pool of one window — or null when the counters of that same window
 * show that more was used. The two are readings of one quota whose clocks
 * differ by a second or two, so the more exhausted one is the one to show: a
 * card must never under-report what is already spent.
 * @param {{ percent: number, resetsAt: unknown } | null} ratio
 * @param {{ usage: { used: number, cap: number, resetsAt: string | null }, windowMs: number | null } | null} entry
 * @param {number | null} windowMs - the pool's length; null when the counters stand in for the window itself
 */
function poolReading(ratio, entry, windowMs) {
	if (ratio === null || entry === null) return ratio;
	// Counters that name another length describe a different window.
	if (windowMs !== null && entry.windowMs !== null && entry.windowMs !== windowMs) return ratio;
	const poolReset = Date.parse(String(ratio.resetsAt ?? ""));
	const countReset = Date.parse(String(entry.usage.resetsAt ?? ""));
	// Without both reset clocks the two readings cannot be tied to one window.
	if (!Number.isFinite(poolReset) || !Number.isFinite(countReset) || Math.abs(poolReset - countReset) > 2000) return ratio;
	return Math.min(100, (entry.usage.used / entry.usage.cap) * 100) > ratio.percent ? null : ratio;
}

/**
 * Turn the Kimi Code quota payload into canonical windows: five-hour, weekly
 * and (when the plan has one) the monthly pool. Each window comes from its
 * ratio pool when the vendor sends one, and from the counters otherwise — or
 * when the counters of the same window show more usage.
 * Throws instead of turning an answer without quota into empty cards.
 * @param {unknown} payload
 * @returns {Array<ReturnType<typeof makeWindow>>}
 */
export function normalizeKimiUsage(payload) {
	const root = payload !== null && typeof payload === "object" ? /** @type {Record<string, any>} */ (payload) : {};
	const pools = root.usages !== null && typeof root.usages === "object" ? root.usages : {};
	// Counter windows, shortest known first. A `limits[]` row carries its
	// window in `window` and its counters in `detail` (or flat).
	const counters = (Array.isArray(root.limits) ? root.limits : [])
		.map((item) => {
			const detail = item !== null && typeof item === "object" && item.detail !== null && typeof item.detail === "object"
				? item.detail
				: item;
			const usage = countUsage(detail);
			return usage === null ? null : { usage, windowMs: limitWindowMs(item?.window) };
		})
		.filter((entry) => entry !== null)
		.sort((left, right) => (left.windowMs ?? Infinity) - (right.windowMs ?? Infinity));
	const WEEKLY_MS = WINDOW_DEFS.weekly.windowMs;
	// The shortest counter that is not already a weekly-or-longer window is the
	// session one; a lone weekly counter must not be shown as the five-hour
	// window just because it is the only row.
	const session = counters.find((entry) => entry.windowMs === null || entry.windowMs < WEEKLY_MS) ?? null;
	// Without the weekly `usage` object the counter closest to a week stands in
	// for it (a 30-day row is still a better weekly reading than nothing).
	const weeklyCounters = countUsage(root.usage);
	const weekly = weeklyCounters !== null
		? { usage: weeklyCounters, windowMs: null }
		: counters
			.filter((entry) => entry !== session && (entry.windowMs ?? 0) >= WEEKLY_MS)
			.reduce((best, entry) => best === null
				|| Math.abs(entry.windowMs - WEEKLY_MS) < Math.abs(best.windowMs - WEEKLY_MS) ? entry : best, null);

	const windows = [];
	/** One window from the reading that shows the quota: the ratio pool, else the counters. */
	const add = (key, pool, entry, windowMs) => {
		const ratio = poolReading(ratioPool(pool), entry, windowMs);
		if (ratio !== null) {
			windows.push(makeWindow(key, ratio.percent, {
				status: ratio.percent >= 100 ? "exceeded" : "ok",
				resetsAt: ratio.resetsAt
			}));
			return;
		}
		if (entry === null) return;
		const percent = (entry.usage.used / entry.usage.cap) * 100;
		windows.push(makeWindow(key, percent, {
			status: percent >= 100 ? "exceeded" : "ok",
			resetsAt: entry.usage.resetsAt,
			windowMs: entry.windowMs ?? undefined,
			used: entry.usage.used,
			cap: entry.usage.cap
		}));
	};
	// The session counters count only when they are the five-hour window; the
	// weekly counters (the `usage` object, or the widest counter standing in)
	// are that window's own reading whatever length the vendor gave them.
	add("five-hour", pools.limit_5h, session, WINDOW_DEFS["five-hour"].windowMs);
	add("weekly", pools.limit_7d, weekly, null);
	add("monthly", pools.limit_month_total, null, null);

	if (windows.length === 0) {
		throw new ProviderError("invalid-response", "Kimi Code: response contained no quota windows");
	}
	return windows;
}

/** The membership level the quota payload names, or null when it names none. */
function kimiPlanLevel(payload) {
	const level = payload?.user?.membership?.level;
	return typeof level === "string" && level.trim() !== "" ? level.trim() : null;
}

/** Whether a failed Kimi read is the host refusing the key. @param {unknown} error */
function kimiKeyRejected(error) {
	return error instanceof ProviderError
		&& error.code === "http-error"
		&& (error.httpStatus === 401 || error.httpStatus === 403);
}

/**
 * Read Kimi Code quota.
 *
 * The credential ref chain, the region setting and the probe order are the
 * shared two-host contract (see lib/providers/dual-host.js). Only a host that
 * refused the key (HTTP 401/403) sends it on to the other host; a host that
 * failed on the wire, or answered a payload without quota, ends the read.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, baseUrl?: string, region?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   regionHint?: (ref: string) => Promise<{ kind: "intl" | "cn", source?: string } | null> | { kind: "intl" | "cn", source?: string } | null,
 *   refs?: string[],
 *   fetchImpl?: typeof fetch,
 *   warn?: (message: string) => void,
 * }} input
 */
export async function readKimi(input) {
	const { config, fetchImpl = fetch } = input;
	const read = await readDualHost({
		name: "Kimi Code",
		config,
		resolveCredential: input.resolveCredential,
		refs: input.refs,
		knownRefs: KIMI_KNOWN_REFS,
		defaultRef: DEFAULT_KIMI_API_KEY_ENV,
		baseUrlKey: "kimiBaseUrl",
		// DSH's `kimi-coding` route and the Kimi CLI default to the China host.
		hosts: KIMI_HOSTS,
		defaultKind: "cn",
		kindOf: kimiBaseKind,
		credentialKind: kimiCredentialKind,
		regionHint: input.regionHint,
		rejected: kimiKeyRejected,
		warn: input.warn,
		probe: async (base, credential) => {
			// The label carries no host: the shared failure message adds it.
			const payload = await fetchJson(fetchImpl, kimiUsageUrl(base), {
				headers: {
					Authorization: `Bearer ${credential.value}`,
					"Content-Type": "application/json",
					Accept: "application/json",
					"User-Agent": "dsh-multi-provider-usage"
				}
			}, "Kimi Code");
			return { windows: normalizeKimiUsage(payload), level: kimiPlanLevel(payload), catalogue: payload?.version };
		}
	});
	const { base, kind, hint, credential } = read;
	const level = read.value.level;
	// The badge is the plan's own name; the enum stays as the id. A level that
	// names no plan (`LEVEL_UNSPECIFIED`) gets no badge at all.
	const planName = kimiPlanName(level, read.value.catalogue);
	return {
		...providerInfo("kimi"),
		status: "ok",
		account: { ref: credential.ref, id: null, name: "" },
		plan: planName === null ? null : {
			id: level,
			name: planName,
			status: null,
			periodStart: null,
			periodEnd: null,
			totalCredits: null
		},
		source: `credential:${credential.ref}`,
		requested: null,
		fallback: null,
		balance: null,
		windows: read.value.windows,
		meta: {
			region: base,
			regionKind: kind,
			// Only present when auto mode was told which plan to ask first;
			// the badge still names the host that answered.
			...(hint === null ? {} : {
				regionHint: hint.kind,
				...(hint.source === "" ? {} : { regionHintFrom: hint.source })
			})
		}
	};
}
