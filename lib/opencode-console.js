// @ts-check
/**
 * dsh-multi-provider-usage — OpenCode console helper (balance and token usage).
 *
 * OpenCode GO quota, OpenCode Zen's prepaid balance and the account's token
 * usage are served by different APIs:
 *
 *   - `GET {gateway}/v1/usage`          — GO plan windows (already used above);
 *   - `GET https://opencode.ai/console/api/billing/status` — the account's
 *     prepaid / top-up balance (`balanceMicroCents` / `availableMicroCents`);
 *   - `GET https://opencode.ai/console/api/usage/models` — absolute token
 *     counts per model and provider for a date range, which supply the GO
 *     card's monthly token total.
 *
 * The console endpoint needs the OpenCode **console** OAuth token, not the GO
 * API key. This module resolves that token, in priority order:
 *
 *   1. a DSH credential ref (`opencodeConsoleApiKeyEnv`);
 *   2. OpenCode's local database (`opencode.db`, `credential` table), which is
 *      where current OpenCode releases keep the OAuth grant;
 *   3. OpenCode's legacy `auth.json` (`~/.local/share/opencode/auth.json`, or
 *      `$XDG_DATA_HOME/opencode/auth.json`).
 *
 * Older releases wrote `auth.json`; current releases migrated the grant into
 * the database but often leave the old file behind. The database is therefore
 * preferred, and every usable candidate is tried in turn: a stale
 * `auth.json` token must not shadow the live database grant. API-key logins
 * (`oc_sk_…`, method "API key (service account)") are reported as "not a
 * console session" instead of being sent to the billing endpoint, which only
 * answers 403 for them.
 *
 * Reading the local OpenCode store is optional and can be disabled with
 * `opencodeConsoleEnabled: false`. Values never leave the host process; the
 * settings/detection payload reports only the source, org id and whether a
 * credential was found. `node:sqlite` is used opportunistically (Node 22.5+)
 * and a runtime without it simply falls through to the auth file.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { isCredentialRefName, uniqueStrings } from "./util.js";

/** Default credential ref for a manually supplied console token. */
export const DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV = "OPENCODE_CONSOLE_TOKEN";
/** Default OpenCode console origin. */
export const DEFAULT_OPENCODE_CONSOLE_BASE_URL = "https://opencode.ai";

/**
 * A balance read failure with a stable code (no token in the message).
 * `status` carries the console HTTP status when there was one.
 */
export class ConsoleError extends Error {
	constructor(code, message, status = null) {
		super(message);
		this.name = "ConsoleError";
		this.code = code;
		this.status = status;
	}
}

// ─── Shared upstream-HTTP helpers ─────────────────────────────────────────────
// providers.js imports this module, so the generic helpers both modules need
// live here (util.js stays dependency-free and the import graph stays acyclic);
// providers.js re-exports them for its callers.

/** Default cap for one upstream response body (quota payloads are a few KiB). */
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/** Cap for the excerpt of an upstream error body that reaches a message. */
export const MAX_ERROR_SUMMARY_CHARS = 200;

/** An upstream response body exceeded the byte cap (see `readTextWithLimit`). */
export class ResponseTooLargeError extends Error {
	constructor(limit) {
		super(`response body exceeds ${limit} bytes`);
		this.name = "ResponseTooLargeError";
		this.limit = limit;
	}
}

/**
 * Read a `Response` body as text while refusing bodies larger than `maxBytes`.
 *
 * The body is streamed chunk by chunk, the download is cancelled as soon as the
 * cap is exceeded and a `ResponseTooLargeError` is thrown; a declared
 * `Content-Length` above the cap is rejected before any byte is read.
 *
 * @param {Response} res
 * @param {number} maxBytes
 * @returns {Promise<string>}
 */
export async function readTextWithLimit(res, maxBytes = MAX_RESPONSE_BYTES) {
	if (!Number.isFinite(maxBytes) || maxBytes < 0) throw new TypeError("maxBytes must be a non-negative finite number");
	const declared = Number(res.headers?.get?.("content-length") ?? NaN);
	if (Number.isFinite(declared) && declared > maxBytes) {
		await res.body?.cancel?.().catch(() => {});
		throw new ResponseTooLargeError(maxBytes);
	}
	const body = res.body;
	if (!body || typeof body.getReader !== "function") return "";
	const reader = body.getReader();
	const chunks = [];
	let received = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!(value instanceof Uint8Array)) continue;
			received += value.byteLength;
			if (received > maxBytes) {
				await reader.cancel().catch(() => {});
				throw new ResponseTooLargeError(maxBytes);
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const bytes = new Uint8Array(received);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Read a JSON `Response` body under the byte cap. Rejects with a
 * `ResponseTooLargeError` when the body is too large and with a `SyntaxError`
 * when it is not JSON.
 *
 * @param {Response} res
 * @param {number} maxBytes
 * @returns {Promise<any>}
 */
export async function readJsonWithLimit(res, maxBytes = MAX_RESPONSE_BYTES) {
	return JSON.parse(await readTextWithLimit(res, maxBytes));
}

/**
 * Read the excerpt of an error body that may appear in a message. Falls back to
 * the HTTP reason phrase when the body has no message-shaped field, and to
 * `""` when nothing could be read.
 * @param {Response} res
 * @returns {Promise<string>}
 */
async function readErrorSummary(res) {
	return summarizeErrorBody(await readTextWithLimit(res).catch(() => "")) || res.statusText || "";
}

/** Secret-shaped fragments that must never reach a message. */
const REDACTIONS = [
	[/\bBearer\s+[^\s"'<>,;)]+/gi, "Bearer [redacted]"],
	[/\b(?:oc_)?sk-[A-Za-z0-9_-]{4,}/g, "[redacted-key]"],
	[/\b(key|token|api_key|apikey|access_token|secret)=([^\s&"'<>,;)]+)/gi, "$1=[redacted]"]
];

function pickErrorField(value, withType) {
	if (typeof value === "string") return value.trim();
	if (value === null || typeof value !== "object" || Array.isArray(value)) return "";
	// A nested `error` object is the message; the envelope around it is noise.
	if (!withType && value.error !== undefined) {
		const nested = pickErrorField(value.error, true);
		if (nested !== "") return nested;
	}
	const parts = [];
	for (const key of withType ? ["type", "error_type", "message", "msg", "detail"] : ["message", "msg", "detail"]) {
		const field = value[key];
		if (typeof field === "string" && field.trim() !== "") parts.push(field);
	}
	return parts.join(": ");
}

/**
 * Reduce an upstream error body to a short, credential-free excerpt: a JSON
 * body contributes only its `error`/`message`/`msg`/`detail` fields, any other
 * body contributes a tag-stripped line; secrets are redacted, whitespace is
 * collapsed and the result is truncated to `maxChars`.
 *
 * @param {string} text
 * @param {number} maxChars
 * @returns {string}
 */
export function summarizeErrorBody(text, maxChars = MAX_ERROR_SUMMARY_CHARS) {
	let summary = "";
	if (typeof text === "string" && text.trim() !== "") {
		try {
			const payload = JSON.parse(text);
			summary = pickErrorField(payload, false);
		} catch {
			summary = text.replace(/<[^>]*>/g, " ");
		}
	}
	summary = summary.replace(/\s+/g, " ").trim();
	for (const [pattern, replacement] of REDACTIONS) summary = summary.replace(pattern, replacement);
	if (summary.length > maxChars) summary = `${summary.slice(0, Math.max(0, maxChars - 1))}…`;
	return summary;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Whether `hostname` (a WHATWG `URL#hostname`, IPv6 kept in brackets) is loopback. */
export function isLoopbackHost(hostname) {
	return LOOPBACK_HOSTS.has(hostname);
}

/**
 * Whether `value` is a base URL credentials may be sent to: it must parse, use
 * `https:` (`http:` only for a loopback host), and carry no user info, query or
 * fragment. The empty string is not a valid URL — callers that treat empty as
 * "use the default" must check for it first.
 *
 * @param {unknown} value
 * @returns {value is string}
 */
export function isValidBaseUrl(value) {
	if (typeof value !== "string") return false;
	const text = value.trim();
	// Whitespace or control characters inside the URL would be silently
	// stripped or percent-encoded by the parser; refuse them instead.
	if (text === "" || /[\u0000-\u0020\u007f]/.test(text)) return false;
	let url;
	try {
		url = new URL(text);
	} catch {
		return false;
	}
	if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackHost(url.hostname))) return false;
	if (url.username !== "" || url.password !== "") return false;
	if (url.search !== "" || url.hash !== "") return false;
	return true;
}

/** A credential-free label for an untrusted base URL (origin only, never user info). */
export function baseUrlLabel(value) {
	try {
		const url = new URL(String(value));
		return `${url.protocol}//${url.host}`;
	} catch {
		return "(unparseable URL)";
	}
}

/** The per-request timeout signal, honouring an outer cancel signal when given. */
function requestSignal(signal) {
	const timeout = AbortSignal.timeout(8_000);
	return signal instanceof AbortSignal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** The OpenCode data directory, honouring XDG_DATA_HOME. */
export function opencodeDataDir(env = process.env) {
	const xdg = typeof env.XDG_DATA_HOME === "string" ? env.XDG_DATA_HOME.trim() : "";
	return xdg.length > 0 ? join(xdg, "opencode") : join(homedir(), ".local", "share", "opencode");
}

/** Default OpenCode `auth.json` location. */
export function defaultOpencodeAuthFile(env = process.env) {
	return join(opencodeDataDir(env), "auth.json");
}

/** Default OpenCode `opencode.db` location. */
export function defaultOpencodeDbFile(env = process.env) {
	return join(opencodeDataDir(env), "opencode.db");
}

/** Expand `~` in a user-supplied path. */
function expandHome(pathValue) {
	const raw = String(pathValue ?? "").trim();
	if (raw === "") return "";
	if (raw === "~") return homedir();
	if (raw.startsWith("~/")) return join(homedir(), raw.slice(2));
	return raw;
}

/**
 * Normalize an `expires` value (OpenCode stores epoch milliseconds) to ms.
 * Values below 10^10 are treated as seconds, defensively.
 */
function expiryMs(value) {
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
	return value < 10_000_000_000 ? value * 1000 : value;
}

/**
 * Classify a stored token. Console OAuth access tokens are `st_…`; OpenCode
 * service-account keys (the GO API-key login) are `oc_sk_…`. An explicit
 * `type` wins; unknown shapes are treated as OAuth so a manually pasted
 * console token still works.
 */
function tokenKind(token, type) {
	const normalized = String(type ?? "").toLowerCase();
	if (normalized === "key" || normalized === "api" || normalized === "api-key") return "api-key";
	if (normalized === "oauth") return "oauth";
	if (/^st_/.test(token)) return "oauth";
	// Service-account keys (`oc_sk_…`) authenticate the API, not the console.
	if (/^oc_sk_/.test(token)) return "api-key";
	return "oauth";
}

/** Console metadata carried by an OpenCode credential grant. */
function grantMetadata(entry) {
	return {
		orgId: typeof entry?.metadata?.orgID === "string" ? entry.metadata.orgID : "",
		orgName: typeof entry?.metadata?.orgName === "string" ? entry.metadata.orgName : "",
		server: typeof entry?.metadata?.server === "string" ? entry.metadata.server : ""
	};
}

/**
 * Read the console OAuth token from OpenCode's auth.json.
 * Only the `opencode` integration is a console grant; `opencode-go` is the GO
 * API key and returns 403 on the console billing endpoint.
 *
 * Returns a candidate (with `kind`) or null. API-key entries are returned too,
 * so the caller can explain that no console session exists instead of sending
 * the key to an endpoint that only rejects it.
 */
export function readOpencodeAuthJson(pathValue = "") {
	const path = expandHome(pathValue) || defaultOpencodeAuthFile();
	let parsed;
	try {
		parsed = JSON.parse(readFileSync(path, "utf8"));
	} catch {
		return null;
	}
	const entry = parsed?.opencode;
	if (entry === null || entry === undefined) return null;
	let token = null;
	let type = null;
	if (typeof entry === "string") {
		token = entry.trim();
	} else {
		type = typeof entry.type === "string" ? entry.type : null;
		if (typeof entry.access === "string" && entry.access.trim() !== "") {
			token = entry.access.trim();
		} else if (typeof entry.key === "string" && entry.key.trim() !== "") {
			token = entry.key.trim();
		}
	}
	if (token === null || token === "") return null;
	const metadata = grantMetadata(entry);
	return {
		token,
		kind: tokenKind(token, type),
		orgId: metadata.orgId,
		orgName: metadata.orgName,
		server: metadata.server,
		expires: expiryMs(entry?.expires),
		source: "opencode-auth-file",
		path
	};
}

/** Process-wide `node:sqlite` probe, resolved once per process. */
let sqliteDatabasePromise = null;

/** Resolve `node:sqlite`'s DatabaseSync, or null when it is unavailable. */
function sqliteDatabase() {
	if (sqliteDatabasePromise === null) {
		sqliteDatabasePromise = import("node:sqlite")
			.then((module) => (typeof module.DatabaseSync === "function" ? module.DatabaseSync : null))
			.catch(() => null);
	}
	return sqliteDatabasePromise;
}

/**
 * The database file OpenCode uses.
 *
 * Explicit configuration wins; then `$OPENCODE_DB`; then the data directory's
 * `opencode.db`, then a channel build (`opencode-beta.db`, `opencode-dev.db`,
 * …). Current channels use the plain name, but a beta install stores a
 * suffixed one and would otherwise look unauthenticated. A relative
 * `$OPENCODE_DB` resolves against the search directory — the auth file's
 * directory when `opencodeConsoleAuthFile` is set, else the data directory.
 *
 * @param {string} [pathValue] - explicit path (`opencodeConsoleDbFile`)
 * @param {string} [fallbackDir] - directory to search when no path is set
 */
export function resolveOpencodeDbFile(pathValue = "", fallbackDir = "") {
	const explicit = expandHome(pathValue);
	if (explicit !== "") return explicit;
	const dir = fallbackDir !== "" ? fallbackDir : opencodeDataDir();
	const fromEnv = typeof process.env.OPENCODE_DB === "string" ? process.env.OPENCODE_DB.trim() : "";
	if (fromEnv !== "" && fromEnv !== ":memory:") return isAbsolute(fromEnv) ? fromEnv : join(dir, fromEnv);
	const preferred = join(dir, "opencode.db");
	try {
		statSync(preferred);
		return preferred;
	} catch {
		// fall through to a channel build
	}
	try {
		const found = readdirSync(dir)
			.filter((name) => /^opencode(?:-[A-Za-z0-9._-]+)?\.db$/.test(name))
			.map((name) => {
				const path = join(dir, name);
				return { path, at: statSync(path).mtimeMs };
			})
			.sort((a, b) => b.at - a.at);
		if (found.length > 0) return found[0].path;
	} catch {
		// no data directory: the read below fails and falls through to auth.json
	}
	return preferred;
}

/**
 * Read every console grant from OpenCode's local SQLite database.
 * Returns [] when node:sqlite is unavailable, the database is absent/locked,
 * or the schema does not contain an `opencode` credential.
 *
 * @returns {Promise<Array<{ token: string, kind: string, orgId: string, server: string, expires: number | null, source: string, path: string }>>}
 */
export async function readOpencodeDbCredentials(pathValue = "") {
	const path = resolveOpencodeDbFile(pathValue);
	const DatabaseSync = await sqliteDatabase();
	if (DatabaseSync === null) return [];
	let db;
	try {
		db = new DatabaseSync(path, { readOnly: true });
		try {
			db.exec("PRAGMA busy_timeout=1500");
		} catch {
			// a busy timeout is best-effort; the query still gets one try
		}
		// `active` and `time_created` were added over time; fall back to the
		// plain table for very old databases. A query that runs is
		// authoritative even when it returns no rows: an empty `active=1`
		// result means logged out, not an old schema — the later queries
		// drop the `active` filter and would resurrect a revoked grant.
		const queries = [
			"SELECT integration_id, value FROM credential WHERE active=1 AND integration_id='opencode' ORDER BY time_created DESC",
			"SELECT integration_id, value FROM credential WHERE integration_id='opencode' ORDER BY time_created DESC",
			"SELECT integration_id, value FROM credential WHERE integration_id='opencode'"
		];
		let rows = null;
		for (const query of queries) {
			try {
				rows = db.prepare(query).all();
				// the schema works; an empty result is the real answer
				break;
			} catch {
				// try the next, older schema
			}
		}
		if (rows === null) return [];
		const credentials = [];
		for (const row of rows) {
			if (row?.integration_id !== "opencode" || typeof row.value !== "string") continue;
			let grant;
			try {
				grant = JSON.parse(row.value);
			} catch {
				continue;
			}
			const type = typeof grant?.type === "string" ? grant.type : null;
			let token = null;
			if (typeof grant?.access === "string" && grant.access.trim() !== "") {
				token = grant.access.trim();
			} else if (typeof grant?.key === "string" && grant.key.trim() !== "") {
				token = grant.key.trim();
			}
			if (token === null) continue;
			const metadata = grantMetadata(grant);
			credentials.push({
				token,
				kind: tokenKind(token, type),
				orgId: metadata.orgId,
				orgName: metadata.orgName,
				server: metadata.server,
				expires: expiryMs(grant?.expires),
				source: "opencode-db",
				path
			});
		}
		return credentials;
	} catch {
		return [];
	} finally {
		try {
			db?.close();
		} catch {
			// closing an already-closed handle is harmless
		}
	}
}

/** First console grant from OpenCode's database (kept for compatibility). */
export async function readOpencodeDbCredential(pathValue = "") {
	const credentials = await readOpencodeDbCredentials(pathValue);
	return credentials.find((credential) => credential.kind === "oauth") ?? credentials[0] ?? null;
}

/**
 * Every usable console credential for a provider config.
 *
 * The database comes before the legacy auth file on purpose: OpenCode writes
 * rotated grants to the database, and an old auth.json token would otherwise
 * produce a 401 and hide the live balance. Duplicate tokens are collapsed and
 * OAuth sessions are returned separately from API-key logins.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, orgId?: string, authFile?: string, dbFile?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 * }} input
 * @returns {Promise<{
 *   credentials: Array<{ token: string, kind: string, orgId: string, server: string, expires: number | null, source: string, path: string | null }>,
 *   apiKey: { token: string, kind: string, orgId: string, server: string, expires: number | null, source: string, path: string | null } | null,
 * }>}
 */
export async function resolveOpencodeConsoleCredentials(input) {
	const { config, resolveCredential } = input;
	const explicitOrg = typeof config.orgId === "string" ? config.orgId.trim() : "";
	const withOrg = (credential) => ({
		...credential,
		orgId: explicitOrg !== "" ? explicitOrg : credential.orgId
	});

	const candidates = [];
	const refs = uniqueStrings([config.apiKeyEnv, DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV]).filter(isCredentialRefName);
	const credential = await resolveCredential(refs);
	if (credential !== null && typeof credential.value === "string" && credential.value.trim() !== "") {
		const token = credential.value.trim();
		candidates.push(withOrg({
			token,
			kind: tokenKind(token, null),
			orgId: "",
			orgName: "",
			server: "",
			expires: null,
			source: `credential:${credential.ref}`,
			path: null
		}));
	}

	const authDir = typeof config.authFile === "string" && config.authFile.trim() !== ""
		? dirname(expandHome(config.authFile))
		: "";
	const dbFile = resolveOpencodeDbFile(config.dbFile, authDir);
	for (const stored of await readOpencodeDbCredentials(dbFile)) candidates.push(withOrg(stored));

	const authFile = readOpencodeAuthJson(config.authFile);
	if (authFile !== null) candidates.push(withOrg(authFile));

	const seen = new Set();
	const unique = [];
	for (const candidate of candidates) {
		if (seen.has(candidate.token)) continue;
		seen.add(candidate.token);
		unique.push(candidate);
	}
	const credentials = unique.filter((candidate) => candidate.kind === "oauth");
	const apiKey = unique.find((candidate) => candidate.kind !== "oauth") ?? null;
	return { credentials, apiKey };
}

/**
 * Resolve the preferred console credential for a provider config.
 * @param {{
 *   config: { apiKeyEnv?: string, orgId?: string, authFile?: string, dbFile?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 * }} input
 */
export async function resolveOpencodeConsoleCredential(input) {
	const { credentials } = await resolveOpencodeConsoleCredentials(input);
	return credentials[0] ?? null;
}

/**
 * Non-network detection report for the settings page.
 * @returns {Promise<{ enabled: boolean, configured: boolean, source: string | null, orgId: string | null, error: string | null, reason: string | null, expired: boolean }>}
 */
export async function opencodeConsoleStatus(input) {
	const { config, resolveCredential } = input;
	const enabled = config.enabled !== false;
	if (!enabled) return { enabled: false, configured: false, source: null, orgId: null, error: null, reason: null, expired: false };
	try {
		const resolved = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
		const credential = resolved.credentials[0] ?? null;
		if (credential === null) {
			return {
				enabled: true,
				configured: false,
				source: null,
				orgId: typeof config.orgId === "string" && config.orgId.trim() !== "" ? config.orgId.trim() : null,
				error: null,
				reason: resolved.apiKey === null ? null : "api-key",
				expired: false
			};
		}
		const expired = typeof credential.expires === "number" && credential.expires <= Date.now();
		return {
			enabled: true,
			configured: true,
			source: credential.source,
			orgId: credential.orgId || (typeof config.orgId === "string" && config.orgId.trim() !== "" ? config.orgId.trim() : null),
			error: null,
			reason: expired ? "expired" : null,
			expired
		};
	} catch (error) {
		return {
			enabled: true,
			configured: false,
			source: null,
			orgId: null,
			error: error instanceof Error ? error.message : String(error),
			reason: null,
			expired: false
		};
	}
}

/** Pick the first finite number from `values` (numeric strings accepted). */
function finite(values) {
	for (const value of values) {
		const number = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
		if (Number.isFinite(number)) return number;
	}
	return null;
}

/**
 * The console origin for a credential: an explicit override wins, then the
 * server recorded in the grant (`https://opencode.ai/console` or a
 * self-hosted console), then the public default.
 *
 * Both the override and the grant-recorded server are file/settings
 * controlled, so both must pass `isValidBaseUrl` before a bearer token is sent
 * there; an invalid value is reported through `warn` and ignored.
 *
 * @param {{ baseUrl?: string }} config
 * @param {{ server?: string, source: string }} credential
 * @param {((message: string) => void) | null} warn
 */
function consoleBaseUrl(config, credential, warn = null) {
	const configured = typeof config.baseUrl === "string" ? config.baseUrl.trim().replace(/\/+$/, "") : "";
	// The config carries the public default even when the user never touched it,
	// so an explicit non-default override wins while the default still lets a
	// self-hosted `metadata.server` grant pick its own origin.
	if (configured !== "" && configured !== DEFAULT_OPENCODE_CONSOLE_BASE_URL) {
		if (isValidBaseUrl(configured)) return configured;
		warn?.(`opencodeConsoleBaseUrl ${baseUrlLabel(configured)} is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — using the console origin recorded in the OpenCode grant instead`);
	}
	const server = typeof credential.server === "string" && credential.server.trim() !== ""
		? credential.server.trim()
		: DEFAULT_OPENCODE_CONSOLE_BASE_URL;
	if (!isValidBaseUrl(server)) {
		warn?.(`ignoring the console server recorded by ${credential.source} (${baseUrlLabel(server)} is not a valid https base URL) — using ${DEFAULT_OPENCODE_CONSOLE_BASE_URL}`);
		return DEFAULT_OPENCODE_CONSOLE_BASE_URL;
	}
	return new URL(server).origin;
}

/** Fetch and normalize the billing status for one credential. */
async function fetchOpencodeBalance(config, credential, fetchImpl, signal = null, warn = null) {
	const baseUrl = consoleBaseUrl(config, credential, warn);
	const headers = {
		Accept: "application/json",
		Authorization: `Bearer ${credential.token}`
	};
	if (typeof credential.orgId === "string" && credential.orgId.length > 0) {
		headers["x-org-id"] = credential.orgId;
	}
	let res;
	try {
		res = await fetchImpl(`${baseUrl}/console/api/billing/status`, {
			headers,
			// Never follow a redirect: it could forward the bearer token to
			// another origin. A 3xx is reported as an error instead.
			redirect: "manual",
			signal: requestSignal(signal)
		});
	} catch (error) {
		throw new ConsoleError("network-error", `OpenCode balance: ${error instanceof Error ? error.message : String(error)}`);
	}
	if (!res.ok) {
		if (res.status >= 300 && res.status < 400) {
			await res.body?.cancel?.().catch(() => {});
			throw new ConsoleError("http-error", `OpenCode balance ${res.status}: unexpected redirect — opencodeConsoleBaseUrl must point at the console origin itself`, res.status);
		}
		if (res.status === 401 || res.status === 403) {
			throw new ConsoleError(
				"console-unauthorized",
				`OpenCode balance ${res.status}: the saved OpenCode Console session is expired or not a Console login — run \`opencode auth login\` again (or set OPENCODE_CONSOLE_TOKEN) [source: ${credential.source}]`,
				res.status
			);
		}
		throw new ConsoleError("http-error", `OpenCode balance ${res.status}: ${await readErrorSummary(res)}`, res.status);
	}
	let payload;
	try {
		payload = await readJsonWithLimit(res);
	} catch (error) {
		throw new ConsoleError("invalid-response", error instanceof ResponseTooLargeError ? `OpenCode balance: ${error.message}` : "OpenCode balance: response is not JSON");
	}
	const microCents = finite([payload?.availableMicroCents, payload?.balanceMicroCents]);
	const cents = finite([payload?.availableCents, payload?.balanceCents]);
	const direct = finite([payload?.balance, payload?.available]);
	const amount = microCents !== null ? microCents / 100_000_000 : cents !== null ? cents / 100 : direct;
	if (amount === null) {
		throw new ConsoleError("invalid-response", "OpenCode balance: response has no numeric balance");
	}
	return {
		amount,
		currency: typeof payload?.currency === "string" && payload.currency.length > 0 ? payload.currency : "USD",
		labelKey: "balance.zen",
		source: credential.source,
		details: {
			billingMode: typeof payload?.billingMode === "string" ? payload.billingMode : null,
			mode: typeof payload?.mode === "string" ? payload.mode : null,
			canPurchaseCredits: payload?.canPurchaseCredits === true,
			canEnableAutoRecharge: payload?.canEnableAutoRecharge === true,
			microCents: microCents
		}
	};
}

/**
 * Fetch the OpenCode console billing status and normalize the prepaid balance.
 *
 * `balanceMicroCents` and `availableMicroCents` are 1/100,000,000 USD.
 *
 * Every discovered OAuth session is tried (newest storage first); a stale
 * legacy `auth.json` token therefore cannot hide a live database grant. At
 * most four candidates are tried before the first authentication failure is
 * reported. When only an API-key login exists, the error says so instead of
 * forwarding the key to an endpoint that rejects it.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, orgId?: string, authFile?: string, dbFile?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   fetchImpl?: typeof fetch,
 *   signal?: AbortSignal,
 *   warn?: (message: string) => void,
 * }} input
 */
export async function readOpencodeBalance(input) {
	const { config, resolveCredential, fetchImpl = fetch, signal = null, warn = null } = input;
	const { credentials, apiKey } = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
	if (credentials.length === 0) {
		if (apiKey !== null) {
			throw new ConsoleError(
				"console-api-key",
				"OpenCode balance: the local OpenCode login is an API key, not an OpenCode Console session — run `opencode auth login` and choose the OpenCode Console account (or set OPENCODE_CONSOLE_TOKEN)"
			);
		}
		throw new ConsoleError(
			"no-console-credential",
			"OpenCode balance: no console credential (set OPENCODE_CONSOLE_TOKEN, or sign in with OpenCode)"
		);
	}
	const failures = [];
	for (const credential of credentials.slice(0, 4)) {
		try {
			return await fetchOpencodeBalance(config, credential, fetchImpl, signal, warn);
		} catch (error) {
			const failure = error instanceof Error ? error : new Error(String(error));
			failures.push(failure);
			const status = failure instanceof ConsoleError ? failure.status : null;
			// Only an authentication failure is worth retrying on the next
			// candidate. A network or schema failure is shared by all sources
			// (and a retry would only multiply the wait).
			if (status !== 401 && status !== 403) break;
		}
	}
	const unauthorized = failures.find((failure) => failure instanceof ConsoleError && (failure.status === 401 || failure.status === 403));
	throw unauthorized ?? failures[0];
}

/**
 * Fetch every usage page for one credential and sum the GO rows.
 *
 * `GET /console/api/usage/models` answers one row per model and provider with
 * absolute token counts. Only `provider === "opencode-go"` rows belong to the
 * GO plan: the same console account can also spend on Zen pay-as-you-go
 * models, and those rows must not inflate the GO number.
 *
 * The endpoint filters by UTC dates (`from`/`to`, both `YYYY-MM-DD`); an ISO
 * timestamp is rejected with 400. It pages with `page`/`pageSize` and reports
 * `pageInfo.pageCount`.
 */
async function fetchOpencodeUsage(config, credential, fetchImpl, from, to, signal = null, warn = null) {
	const baseUrl = consoleBaseUrl(config, credential, warn);
	const headers = {
		Accept: "application/json",
		Authorization: `Bearer ${credential.token}`
	};
	if (typeof credential.orgId === "string" && credential.orgId.length > 0) {
		headers["x-org-id"] = credential.orgId;
	}
	const totals = { tokensIn: 0, tokensOut: 0, tokensCached: 0, requests: 0 };
	const models = new Map();
	let page = 1;
	let pageCount = 1;
	while (page <= pageCount) {
		const url = `${baseUrl}/console/api/usage/models?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&page=${page}&pageSize=100`;
		let res;
		try {
			res = await fetchImpl(url, {
				headers,
				// Never follow a redirect with the bearer token (see the balance read).
				redirect: "manual",
				signal: requestSignal(signal)
			});
		} catch (error) {
			throw new ConsoleError("network-error", `OpenCode usage: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (!res.ok) {
			if (res.status >= 300 && res.status < 400) {
				await res.body?.cancel?.().catch(() => {});
				throw new ConsoleError("http-error", `OpenCode usage ${res.status}: unexpected redirect — opencodeConsoleBaseUrl must point at the console origin itself`, res.status);
			}
			if (res.status === 401 || res.status === 403) {
				throw new ConsoleError(
					"console-unauthorized",
					`OpenCode usage ${res.status}: the saved OpenCode Console session is expired or not a Console login — run \`opencode auth login\` again (or set OPENCODE_CONSOLE_TOKEN) [source: ${credential.source}]`,
					res.status
				);
			}
			throw new ConsoleError("http-error", `OpenCode usage ${res.status}: ${await readErrorSummary(res)}`, res.status);
		}
		let payload;
		try {
			payload = await readJsonWithLimit(res);
		} catch (error) {
			throw new ConsoleError("invalid-response", error instanceof ResponseTooLargeError ? `OpenCode usage: ${error.message}` : "OpenCode usage: response is not JSON");
		}
		if (!Array.isArray(payload?.items)) {
			throw new ConsoleError("invalid-response", "OpenCode usage: response has no items array");
		}
		for (const item of payload.items) {
			if (item === null || typeof item !== "object" || item.provider !== "opencode-go") continue;
			const tokensIn = finite([item.totalInputTokens]) ?? 0;
			const tokensOut = finite([item.totalOutputTokens]) ?? 0;
			const tokensCached = (finite([item.totalCacheReadTokens]) ?? 0)
				+ (finite([item.totalCacheWrite5mTokens]) ?? 0)
				+ (finite([item.totalCacheWrite1hTokens]) ?? 0);
			const requests = finite([item.totalRequests]) ?? 0;
			totals.tokensIn += tokensIn;
			totals.tokensOut += tokensOut;
			totals.tokensCached += tokensCached;
			totals.requests += requests;
			const model = typeof item.model === "string" ? item.model : "";
			if (model !== "") {
				const entry = models.get(model) ?? { model, tokensUsed: 0, requests: 0 };
				entry.tokensUsed += tokensIn + tokensOut + tokensCached;
				entry.requests += requests;
				models.set(model, entry);
			}
		}
		// `pageCount` is authoritative when present. A response without pageInfo
		// stops after this page instead of guessing more pages. Cap the walk so a
		// bad pageCount cannot keep the quota read waiting.
		const reported = finite([payload?.pageInfo?.pageCount]);
		pageCount = reported === null ? page : Math.min(10, Math.max(page, reported));
		page += 1;
	}
	const tokensUsed = totals.tokensIn + totals.tokensOut + totals.tokensCached;
	const modelList = [...models.values()]
		.map((entry) => ({
			model: entry.model,
			tokensUsed: entry.tokensUsed,
			requests: entry.requests,
			share: tokensUsed > 0 ? (entry.tokensUsed / tokensUsed) * 100 : 0
		}))
		.sort((a, b) => b.tokensUsed - a.tokensUsed)
		.slice(0, 5);
	const cacheDenominator = totals.tokensCached + totals.tokensIn;
	return {
		...totals,
		// The card shows the vendor's own monthly token number, not a metric
		// normalized across providers: OpenCode counts cache reads/writes as
		// consumption, so the headline is input + output + cache. Command Code
		// reports its own `totalTokens` (input + output) and has no cache
		// fields; each card therefore renders exactly what its vendor reports.
		tokensUsed,
		// Cached tokens dominate agent traffic; the hit rate says whether the
		// cache is doing its job (cached / (cached + non-cached input)).
		cacheHitRate: cacheDenominator > 0 ? (totals.tokensCached / cacheDenominator) * 100 : null,
		models: modelList,
		orgName: typeof credential.orgName === "string" ? credential.orgName : "",
		from,
		to,
		source: credential.source
	};
}

/**
 * Read the GO plan's absolute token usage from the OpenCode console.
 *
 * The range is expressed as UTC dates because the console endpoint rejects
 * timestamps. Token counts are auxiliary to the quota percentages, so callers
 * treat a failure as "no token label" rather than a provider error.
 *
 * `tokensUsed` is the vendor's own monthly total: input + output + cache
 * reads/writes, exactly as the console reports those columns. It is not
 * redefined to match Command Code's `totalTokens` (which has no cache fields);
 * each card keeps its vendor's raw number.
 *
 * Every discovered OAuth session is tried (newest storage first), matching the
 * balance read; only an authentication failure moves on to the next candidate.
 *
 * @param {{
 *   config: { apiKeyEnv?: string, orgId?: string, authFile?: string, dbFile?: string, baseUrl?: string },
 *   resolveCredential: (refs: string[]) => Promise<{ ref: string, value: string } | null>,
 *   fetchImpl?: typeof fetch,
 *   from: string,
 *   to: string,
 *   signal?: AbortSignal,
 *   warn?: (message: string) => void,
 * }} input
 * @returns {Promise<{ tokensIn: number, tokensOut: number, tokensCached: number, tokensUsed: number, cacheHitRate: number | null, models: Array<{ model: string, tokensUsed: number, requests: number, share: number }>, requests: number, orgName: string, from: string, to: string, source: string }>}
 */
export async function readOpencodeUsage(input) {
	const { config, resolveCredential, fetchImpl = fetch, from, to, signal = null, warn = null } = input;
	const isDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
	if (!isDate(from) || !isDate(to)) {
		throw new ConsoleError("invalid-range", "OpenCode usage: from/to must be YYYY-MM-DD dates");
	}
	const { credentials, apiKey } = await resolveOpencodeConsoleCredentials({ config, resolveCredential });
	if (credentials.length === 0) {
		if (apiKey !== null) {
			throw new ConsoleError(
				"console-api-key",
				"OpenCode usage: the local OpenCode login is an API key, not an OpenCode Console session — run `opencode auth login` and choose the OpenCode Console account (or set OPENCODE_CONSOLE_TOKEN)"
			);
		}
		throw new ConsoleError(
			"no-console-credential",
			"OpenCode usage: no console credential (set OPENCODE_CONSOLE_TOKEN, or sign in with OpenCode)"
		);
	}
	const failures = [];
	for (const credential of credentials.slice(0, 4)) {
		try {
			return await fetchOpencodeUsage(config, credential, fetchImpl, from, to, signal, warn);
		} catch (error) {
			const failure = error instanceof Error ? error : new Error(String(error));
			failures.push(failure);
			const status = failure instanceof ConsoleError ? failure.status : null;
			if (status !== 401 && status !== 403) break;
		}
	}
	const unauthorized = failures.find((failure) => failure instanceof ConsoleError && (failure.status === 401 || failure.status === 403));
	throw unauthorized ?? failures[0];
}
