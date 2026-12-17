// @ts-check
/**
 * The local OpenCode store: data/auth/db paths, the opportunistic
 * `node:sqlite` handle, the legacy `auth.json` reader and the database
 * grant reader. Everything here is filesystem-only — no network.
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

import { closeSync, constants, fstatSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

/**
 * Read a configured file only when it is a regular file of at most `maxBytes`.
 *
 * The path comes from settings or a vendor CLI file, so it can name a FIFO
 * (a blocking open/read would freeze the host's event loop) or a device like
 * `/dev/zero` (an endless read). `O_NONBLOCK` makes the open itself
 * non-blocking; the descriptor is checked before any byte is read. Returns
 * null for anything that is not a readable regular file.
 * @param {string} file
 * @param {number} [maxBytes]
 * @returns {string | null}
 */
export function readRegularFileSync(file, maxBytes = 1024 * 1024) {
	let fd = null;
	try {
		fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
		const info = fstatSync(fd);
		if (!info.isFile() || info.size > maxBytes) return null;
		const buffer = Buffer.alloc(info.size);
		let offset = 0;
		while (offset < buffer.length) {
			const read = readSync(fd, buffer, offset, buffer.length - offset, offset);
			if (read === 0) break;
			offset += read;
		}
		return buffer.subarray(0, offset).toString("utf8");
	} catch {
		return null;
	} finally {
		if (fd !== null) closeSync(fd);
	}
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
export function expandHome(pathValue) {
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
export function expiryMs(value) {
	// The console stores epoch milliseconds as a number, but a hand-edited
	// auth.json or a JSON string field can carry the same value as text.
	const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
	if (typeof number !== "number" || !Number.isFinite(number) || number <= 0) return null;
	return number < 10_000_000_000 ? number * 1000 : number;
}

/**
 * Classify a stored token. Console OAuth access tokens are `st_…`; OpenCode
 * service-account keys (the GO API-key login) are `oc_sk_…`. An explicit
 * `type` wins; unknown shapes are treated as OAuth so a manually pasted
 * console token still works.
 */
export function tokenKind(token, type) {
	const normalized = String(type ?? "").toLowerCase();
	if (normalized === "key" || normalized === "api" || normalized === "api-key") return "api-key";
	if (normalized === "oauth") return "oauth";
	if (/^st_/.test(token)) return "oauth";
	// Service-account keys (`oc_sk_…`) authenticate the API, not the console.
	if (/^oc_sk_/.test(token)) return "api-key";
	return "oauth";
}

/** Console metadata carried by an OpenCode credential grant. */
export function grantMetadata(entry) {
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
	const text = readRegularFileSync(path);
	if (text === null) return null;
	let parsed;
	try {
		parsed = JSON.parse(text);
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
export function sqliteDatabase() {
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
