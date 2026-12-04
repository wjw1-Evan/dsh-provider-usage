// @ts-check
/**
 * Read the credentials DSH already stores, so the desktop companion works
 * without asking for the keys a second time.
 *
 * DSH's store is a YAML file whose top-level `refs:` mapping holds the values
 * (mode 0600). We only implement the tiny subset needed for that file: plain
 * scalars, single/double quoted scalars, comments, and a top-level refs map.
 * A JSON object is accepted as well, which keeps tests and hand-written
 * overrides simple.
 *
 * This module never logs or returns the store as a whole: callers get one
 * resolved value by reference, and the API only ever sees "configured: true".
 */

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isCredentialRefName } from "../../lib/util.js";
import { dshCredentialsPath } from "./paths.mjs";

function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function indentation(line) {
	return line.length - line.trimStart().length;
}

/** Parse one YAML scalar (the only shapes DSH writes). */
export function parseYamlScalar(rawValue) {
	let raw = String(rawValue ?? "").trim();
	if (raw === "" || raw === "~" || raw === "null" || raw === "Null" || raw === "NULL") return "";
	if (raw.startsWith('"')) {
		let escaped = false;
		let end = -1;
		for (let index = 1; index < raw.length; index += 1) {
			const char = raw[index];
			if (escaped) {
				escaped = false;
				continue;
			}
			if (char === "\\") {
				escaped = true;
				continue;
			}
			if (char === '"') {
				end = index;
				break;
			}
		}
		const quoted = end === -1 ? raw : raw.slice(0, end + 1);
		try {
			return JSON.parse(quoted);
		} catch {
			return quoted.slice(1, quoted.endsWith('"') ? -1 : undefined);
		}
	}
	if (raw.startsWith("'")) {
		let end = -1;
		for (let index = 1; index < raw.length; index += 1) {
			if (raw[index] !== "'") continue;
			if (raw[index + 1] === "'") {
				index += 1;
				continue;
			}
			end = index;
			break;
		}
		const quoted = end === -1 ? raw : raw.slice(0, end + 1);
		return quoted.slice(1, quoted.endsWith("'") ? -1 : undefined).replace(/''/g, "'");
	}
	// YAML comments require whitespace before #, so an API key containing #
	// survives. Values that are all comment become empty.
	raw = raw.replace(/\s+#.*$/, "").trim();
	if (raw === "~" || raw === "null" || raw === "Null" || raw === "NULL") return "";
	return raw;
}

/**
 * Extract the top-level refs: map. Returns an empty object for anything that
 * does not look like the DSH store rather than throwing.
 * @param {string} text
 */
export function parseCredentialRefs(text) {
	const source = String(text ?? "");
	const trimmed = source.trim();
	if (trimmed === "") return {};

	if (trimmed.startsWith("{")) {
		try {
			const parsed = JSON.parse(trimmed);
			const map = isRecord(parsed) && isRecord(parsed.refs) ? parsed.refs : parsed;
			/** @type {Record<string, string>} */
			const fromJson = {};
			if (isRecord(map)) {
				for (const [key, value] of Object.entries(map)) {
					if (!isCredentialRefName(key)) continue;
					if (typeof value === "string" && value !== "") fromJson[key] = value;
					else if (typeof value === "number" && Number.isFinite(value)) fromJson[key] = String(value);
				}
			}
			return fromJson;
		} catch {
			return {};
		}
	}

	const lines = source.split(/\r?\n/);
	/** @type {Record<string, string>} */
	const refs = {};
	let inside = false;
	/** Indentation of the first key under `refs:`; deeper lines are nested children, not refs. */
	let refsIndent = null;
	for (const line of lines) {
		const trimmedLine = line.trim();
		if (trimmedLine === "" || trimmedLine.startsWith("#")) continue;
		if (!inside) {
			if (/^refs\s*:/.test(line)) inside = true;
			continue;
		}
		// A non-indented line starts the next top-level key.
		const indent = indentation(line);
		if (indent === 0) break;
		if (refsIndent === null) refsIndent = indent;
		// Shallower: the refs mapping ended. Deeper: a nested value (a list or a
		// child mapping), never a credential of its own.
		if (indent < refsIndent) break;
		if (indent > refsIndent) continue;
		const match = line.match(/^\s+(?:"([^"]+)"|'([^']+)'|([A-Za-z_][A-Za-z0-9_-]*))\s*:\s*(.*)$/);
		if (match === null) continue;
		const key = match[1] ?? match[2] ?? match[3] ?? "";
		if (!isCredentialRefName(key)) continue;
		const value = parseYamlScalar(match[4] ?? "");
		if (value !== "") refs[key] = value;
	}
	return refs;
}

/**
 * Read the DSH credential store. An absent file is not an error; an unreadable
 * or malformed file returns no refs plus a message that never contains a
 * secret.
 * @param {{ home?: string, env?: NodeJS.ProcessEnv }} [options]
 */
export function readDshCredentials(options = {}) {
	const file = dshCredentialsPath(options);
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (error) {
		if (error?.code === "ENOENT") return { file, refs: {}, exists: false, error: null };
		return { file, refs: {}, exists: true, error: `cannot read DSH credentials: ${error?.message ?? error}` };
	}
	try {
		return { file, refs: parseCredentialRefs(text), exists: true, error: null };
	} catch (error) {
		return { file, refs: {}, exists: true, error: `cannot parse DSH credentials: ${error?.message ?? error}` };
	}
}

/**
 * Build the resolver passed to the provider adapters.
 *
 * Precedence: desktop.json overrides, then the process environment, then the
 * DSH store. The DSH file is read once per resolver (i.e. once per collection),
 * so keys added in DSH show up on the next refresh without a restart.
 *
 * @param {{ home?: string, env?: NodeJS.ProcessEnv, overrides?: Record<string, string> }} [options]
 */
export function createCredentialResolver({ home = homedir(), env = process.env, overrides = {} } = {}) {
	/** @type {{ file: string, refs: Record<string, string>, exists: boolean, error: string | null } | null} */
	let store = null;
	const load = () => {
		if (store === null) store = readDshCredentials({ home, env });
		return store;
	};
	const safeOverrides = isRecord(overrides) ? overrides : {};

	const lookup = (ref) => {
		if (!isCredentialRefName(ref)) return null;
		if (Object.prototype.hasOwnProperty.call(safeOverrides, ref)) {
			const value = safeOverrides[ref];
			if (typeof value === "string" && value !== "") return { ref, value, source: "override" };
		}
		const fromEnv = env?.[ref];
		if (typeof fromEnv === "string" && fromEnv !== "") return { ref, value: fromEnv, source: "env" };
		const fromStore = load().refs[ref];
		if (typeof fromStore === "string" && fromStore !== "") return { ref, value: fromStore, source: "dsh" };
		return null;
	};

	/**
	 * @param {string[]} refs
	 * @returns {Promise<{ ref: string, value: string, source: string } | null>}
	 */
	const resolve = async (refs) => {
		for (const ref of Array.isArray(refs) ? refs : []) {
			const hit = lookup(ref);
			if (hit !== null) return hit;
		}
		return null;
	};

	/** Report presence without exposing the value. */
	resolve.describe = (refs) => {
		for (const ref of Array.isArray(refs) ? refs : []) {
			const hit = lookup(ref);
			if (hit !== null) return { configured: true, ref: hit.ref, source: hit.source };
		}
		return { configured: false, ref: null, source: null };
	};

	/** Path of the DSH store (not its contents). */
	resolve.storeFile = () => load().file;
	resolve.storeError = () => load().error;

	return resolve;
}
