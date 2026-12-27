// Offline discovery for the Windows settings dialog. Inputs from Credential
// Manager are vendor codes and enable flags. Return no keys, refs or paths.
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT_VENDORS, EXTRA_KEY_REFS, acceptsAccountKey, accountFamily, detectLocalAccounts, environmentExtras } from "../lib/providers/accounts.js";

const alternate = {
	OPENCODE_GO: ["OPENCODE_API_KEY", "OPENCODE_CONSOLE_TOKEN"],
	GLM_CN: ["ZAI_CODING_CN_API_KEY", "ZHIPU_API_KEY", "BIGMODEL_API_KEY", "GLM_API_KEY"],
	MINIMAX_CN: ["MINIMAX_CN_API_KEY"],
	MINIMAX_INTL: ["MINIMAX_API_TOKEN"],
	...EXTRA_KEY_REFS
};
async function filePresent(path) {
	const info = await lstat(path).catch(() => null);
	return Boolean(info?.isFile() && info.size > 0);
}

// Credential Manager stores removal preferences as uppercase family codes.
const familyOf = vendor => accountFamily(vendor).toUpperCase().replaceAll("-", "_");

export async function providerGroups(input, env = process.env) {
	const groups = { providers: [], more: [] };
	if (input.smoke) env = {};
	const home = env.USERPROFILE || env.HOME || homedir();
	const opencode = join(env.XDG_DATA_HOME || join(home, ".local", "share"), "opencode");
	const local = input.smoke ? {} : await detectLocalAccounts(env, home);
	const detected = new Set(environmentExtras(env).accounts.filter(a => acceptsAccountKey(a.vendor, env[a.ref])).map(a => a.vendor));
	for (const [vendor, names] of Object.entries(alternate)) {
		if (names.some(key => acceptsAccountKey(vendor, env[key]))) detected.add(vendor);
	}
	if (!input.smoke) {
		if (await filePresent(join(opencode, "auth.json")) || await filePresent(join(opencode, "opencode.db"))) detected.add("OPENCODE_GO");
		if (await filePresent(join(home, ".commandcode", "auth.json"))) detected.add("COMMAND_CODE");
	}
	const accounts = input.accounts ?? [];
	if (accounts.some(row => !ACCOUNT_VENDORS.includes(row?.vendor))) throw new Error("Unknown account");
	// A provider owns all of its accounts, including environment-backed and
	// pre-multi-account slots. Region is selected inside the account editor.
	for (const family of new Set(ACCOUNT_VENDORS.map(familyOf))) {
		const vendors = ACCOUNT_VENDORS.filter(vendor => familyOf(vendor) === family);
		const rows = accounts.filter(row => vendors.includes(row.vendor));
		const hint = input.removed?.includes(family) ? undefined : vendors.find(vendor => detected.has(vendor));
		const vendor = rows[0]?.vendor ?? hint ?? vendors[0];
		const state = rows.length ? (rows.some(row => row.enabled) ? "saved" : "off") : hint ? "detected" : "setup";
		groups[state === "setup" ? "more" : "providers"].push({
			kind: "provider", vendor, state, count: rows.length, active: rows.filter(row => row.enabled).length
		});
	}
	for (const [index, key] of ["codex", "claude"].entries()) {
		const state = input[key] === true ? "enabled" : local[key] ? "detected" : "setup";
		groups[state === "setup" ? "more" : "providers"].push({ kind: "snapshot", index, state });
	}
	return groups;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		let data = "";
		for await (const chunk of process.stdin.setEncoding("utf8")) {
			data += chunk;
			if (data.length > 16384) throw new Error();
		}
		process.stdout.write(JSON.stringify(await providerGroups(JSON.parse(data.trim()))));
	} catch { process.exitCode = 1; }
}
