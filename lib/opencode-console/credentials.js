// @ts-check
/**
 * Console credential resolution: the explicit DSH credential ref first, then
 * the OpenCode database grant, then the legacy auth file; duplicates are
 * collapsed and OAuth sessions returned separately from API-key logins.
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

import { dirname } from "node:path";
import { isCredentialRefName, uniqueStrings } from "../util.js";
import { DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV } from "./constants.js";
import {
	expandHome,
	readOpencodeAuthJson,
	readOpencodeDbCredentials,
	resolveOpencodeDbFile,
	tokenKind
} from "./store.js";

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
