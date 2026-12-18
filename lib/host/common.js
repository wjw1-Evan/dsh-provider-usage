// @ts-check
/**
 * dsh-multi-provider-usage - host half: shared identity, constants and the
 * live config helpers. Split out of lib/index.js; behaviour is unchanged.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { performance } from "node:perf_hooks";

export const name = "dsh-multi-provider-usage";

/** Required services: web routes, chat commands, credentials, LLM dispatch, agents. */
export const inject = ["webServer", "commands", "credentials", "llm", "agents"];

/** Settings namespace owned by this plugin. */
export const namespace = "dsh-multi-provider-usage";

export const DEFAULT_CACHE_MS = 30_000;
/** npm package name this plugin is published under (update checks). */
export const NPM_PACKAGE = "dsh-multi-provider-usage";
/** How often the update check may hit the npm registry (ms). */
export const UPDATE_CHECK_INTERVAL_MS = 24 * 3600_000;
/** A failed update check (offline, registry down) is retried after this long. */
export const UPDATE_RETRY_MS = 3600_000;
/** Ceiling on one provider read; a hung adapter must not pin the usage promise. */
export const PROVIDER_READ_TIMEOUT_MS = 20_000;
/** Longest error message echoed by the usage route. */
export const USAGE_ERROR_TEXT_MAX = 500;
/**
 * How long a provider's last good read keeps answering while every refresh
 * fails on the wire. A network blip must not wipe the widget, but numbers a
 * day old describe windows that have since reset: past this age the transient
 * error card replaces them (and names how old the last good read was).
 */
export const STALE_SERVE_MAX_MS = 24 * 3600_000;
/** Longest wait between two attempts at a provider that keeps failing on the wire. */
export const RETRY_BACKOFF_MAX_MS = 5 * 60_000;
/** Same-origin route the sidebar widget polls. */
export const USAGE_ROUTE_PATH = "/provider-usage/usage";
/** Same-origin route the Plugins-panel settings page uses. */
export const SETTINGS_ROUTE_PATH = "/provider-usage/settings";
/** Chat command name this plugin owns. */
export const COMMAND_NAME = "provider-usage";
/** Profile entry ids / package names probed for the dsh-opencode-go config. */
export const OPENCODE_GO_ENTRY_SOURCES = ["opencode-go", "dsh-opencode-go"];
/** npm package whose live usage service is read in `opencode-go` mode. */
export const OPENCODE_GO_PACKAGE = "dsh-opencode-go";
/** Cordis service dsh-opencode-go registers for host-side usage reads. */
export const OPENCODE_GO_USAGE_SERVICE = "opencodeGoUsage";
/** Fallback account reference when dsh-opencode-go omits `apiKeyEnv`. */
export const OPENCODE_GO_DEFAULT_ACCOUNT_REF = "OPENCODE_API_KEY";
/** Entry ids / package names probed when reading another plugin's live config. */
export const LOCALE_ENTRY_SOURCES = ["locale", "@deepseek-ai/dsh-client-locale"];
export const PI_AI_ENTRY_SOURCES = ["llm-pi-ai", "@deepseek-ai/dsh-llm-pi-ai"];


/** Resolves packages relative to this file (the profile's node_modules). */
export const pluginRequire = createRequire(import.meta.url);

/** The version this running copy was installed as (read once at load). */
export const CURRENT_VERSION = readPackageVersion();

/** Read `version` from the installed package.json next to this file. */
function readPackageVersion() {
	try {
		const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
		if (typeof pkg?.version === "string") return pkg.version;
	} catch {
		// fall through
	}
	return "0.0.0";
}

/**
 * Mark one field live-editable when the resolved schemastery supports it.
 * `.volatile()` only exists in schemastery >= 3.18.4; an older hoisted copy
 * must not make activation throw, it only loses the settings page/hot-edit.
 * @template T
 * @param {T} field
 * @returns {T}
 */
export function live(field) {
	return typeof field?.volatile === "function" ? field.volatile() : field;
}

/** Unwrap a cosmokit volatile reference. */
export function unwrap(value) {
	return value !== null && typeof value === "object" && typeof value.get === "function" ? value.get() : value;
}

/** A live string field, or its fallback when absent/empty. */
export function stringOr(value, fallback) {
	const text = unwrap(value);
	return typeof text === "string" && text.trim().length > 0 ? text.trim() : fallback;
}

/** A live boolean field (false only when explicitly false). */
export function boolOr(value, fallback) {
	const flag = unwrap(value);
	return typeof flag === "boolean" ? flag : fallback;
}

/** A live finite number field. */
export function numberOr(value, fallback) {
	const number = unwrap(value);
	return typeof number === "number" && Number.isFinite(number) ? number : fallback;
}

/**
 * Monotonic milliseconds for cache TTLs and retry deadlines. Unlike
 * `Date.now()` this never jumps when the system clock is corrected or rolled
 * back, so a clock change cannot freeze a cache or postpone a retry; absolute
 * times that are shown or persisted still come from the wall clock.
 */
export function monotonicNow() {
	return performance.now();
}

/**
 * Whether a locale preference names English. The preference is a BCP 47-style
 * tag (`en`, `en-US`, `en-GB`, or a language-pack id), so an exact `=== "en"`
 * test would mix languages on every regional English tag.
 */
export function isEnglishLocale(locale) {
	return /^en\b/i.test(String(locale ?? "").trim());
}
