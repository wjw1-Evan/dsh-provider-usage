// Offline discovery for the Windows settings dialog. Inputs from Credential
// Manager are presence flags and row indices. Return no keys, refs or paths.
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ACCOUNT_VENDORS, EXTRA_KEY_REFS, detectLocalAccounts, environmentExtras } from "../lib/providers/accounts.js";

const primary = ["DEEPSEEK_API_KEY", "OPENCODE_GO_API_KEY", "COMMANDCODE_API_KEY", "ZAI_API_KEY", "KIMI_API_KEY", "MINIMAX_API_KEY"];
const alternate = {
	OPENCODE_GO: ["OPENCODE_API_KEY", "OPENCODE_CONSOLE_TOKEN"],
	GLM_CN: ["ZAI_CODING_CN_API_KEY", "ZHIPU_API_KEY", "BIGMODEL_API_KEY", "GLM_API_KEY"],
	MINIMAX_CN: ["MINIMAX_CN_API_KEY"],
	MINIMAX_INTL: ["MINIMAX_API_TOKEN"],
	...EXTRA_KEY_REFS
};
const hasValue = value => typeof value === "string" && value.trim() !== "";
async function filePresent(path) {
	const info = await lstat(path).catch(() => null);
	return Boolean(info?.isFile() && info.size > 0);
}

export async function providerGroups(input, env = process.env) {
	const groups = { providers: [], more: [] };
	const append = (kind, index, state) => {
		const row = kind === "new" ? { kind, index: -1, vendor: ACCOUNT_VENDORS[index], state } : { kind, index, state };
		groups[state === "setup" ? "more" : "providers"].push(row);
	};
	const home = env.USERPROFILE || env.HOME || homedir();
	const opencode = join(env.XDG_DATA_HOME || join(home, ".local", "share"), "opencode");
	const cli = input.smoke ? {} : {
		OPENCODE_GO_API_KEY: await filePresent(join(opencode, "auth.json")) || await filePresent(join(opencode, "opencode.db")),
		COMMANDCODE_API_KEY: await filePresent(join(home, ".commandcode", "auth.json"))
	};
	if (input.smoke) env = {};
	const local = input.smoke ? {} : await detectLocalAccounts(env, home);
	const detected = new Set(environmentExtras(env).accounts.map(a => a.vendor));
	for (const [vendor, names] of Object.entries(alternate)) {
		if (names.some(key => hasValue(env[key]))) detected.add(vendor);
	}
	const vendorForKey = ["DEEPSEEK", "OPENCODE_GO", "COMMAND_CODE", "GLM_INTL", "KIMI_INTL", "MINIMAX_INTL"];
	const covered = new Set();
	primary.forEach((key, index) => {
		const state = input.saved?.[index] === true ? "saved" : hasValue(env[key]) ? "env"
			: cli[key] || detected.has(vendorForKey[index]) ? "detected" : "setup";
		append("key", index, state);
		if (state !== "setup") covered.add(vendorForKey[index]);
	});
	for (const [index, row] of (input.accounts ?? []).entries()) {
		if (!ACCOUNT_VENDORS.includes(row.vendor)) throw new Error("Unknown account");
		append("account", index, row.enabled === true ? "saved" : "off");
		covered.add(row.vendor);
	}
	// Group missing regional vendors under Add account. OpenRouter and
	// Vercel have no main credential control, so give each a direct entry.
	for (const vendor of ACCOUNT_VENDORS) {
		if (covered.has(vendor) || (input.accounts ?? []).length >= 16) continue;
		if (detected.has(vendor)) append("new", ACCOUNT_VENDORS.indexOf(vendor), "detected");
		else if (Object.hasOwn(EXTRA_KEY_REFS, vendor)) append("new", ACCOUNT_VENDORS.indexOf(vendor), "setup");
	}
	for (const [index, key] of ["codex", "claude"].entries()) {
		append("snapshot", index, input[key] === true ? "enabled" : local[key] ? "detected" : "setup");
	}
	if ((input.accounts ?? []).length < 16) append("add", 0, "setup");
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
