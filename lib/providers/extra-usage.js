// Canonical, credential-free settings shared by DSH and both standalone panels.
// Secret resolution always happens in the owning process, never in the browser.
import { ACCOUNT_VENDORS, accountDescriptor, addLocalSnapshots } from "./accounts.js";
import { ProviderError, withTimeout } from "./common.js";

function exact(value, fields) {
	return value && typeof value === "object" && !Array.isArray(value)
		&& Object.keys(value).every(key => fields.includes(key))
		&& fields.every(key => Object.hasOwn(value, key));
}

export function normalizeExtraAccounts(value = { codex: false, claude: false, accounts: [] }) {
	if (!exact(value, ["codex", "claude", "accounts"])
		|| typeof value.codex !== "boolean" || typeof value.claude !== "boolean"
		|| !Array.isArray(value.accounts) || value.accounts.length > 16) {
		throw new Error("Expected two snapshot switches and up to 16 accounts");
	}
	const seen = new Set();
	const accounts = value.accounts.map(row => {
		if (!exact(row, ["vendor", "alias", "ref", "enabled"]) || !ACCOUNT_VENDORS.includes(row.vendor)
			|| typeof row.enabled !== "boolean" || typeof row.ref !== "string" || !/^[A-Z][A-Z0-9_]{0,127}$/.test(row.ref)
			|| typeof row.alias !== "string" || !/^(?:[A-Z0-9][A-Z0-9_]{0,31})?$/.test(row.alias)) {
			throw new Error("Invalid provider, account alias or credential reference");
		}
		const id = row.vendor + ":" + row.alias;
		if (seen.has(id)) throw new Error("Duplicate provider and account alias");
		seen.add(id);
		return { vendor: row.vendor, alias: row.alias, ref: row.ref, enabled: row.enabled };
	});
	return { codex: value.codex, claude: value.claude, accounts };
}

export async function extraDescriptors(value, resolveKey, { env = process.env, fetchImpl = globalThis.fetch } = {}) {
	const normalized = normalizeExtraAccounts(value);
	const enabled = normalized.accounts.filter(row => row.enabled);
	const rows = await Promise.all(enabled.map(async (row, index) => {
		let key = "";
		try {
			const resolved = await withTimeout(resolveKey(row.ref), 5000, "Credential lookup timed out");
			if (typeof resolved === "string") key = resolved.trim();
		} catch { /* Do not reflect credential service errors or try another account. */ }
		const descriptor = accountDescriptor(row, key, index, fetchImpl);
		return [descriptor.info.id, descriptor];
	}));
	return addLocalSnapshots(new Map(rows), normalized, env);
}

export async function readExtraUsage(value, resolveKey, options) {
	const entries = await extraDescriptors(value, resolveKey, options);
	return Promise.all(Array.from(entries.values(), async entry => {
		try {
			const reading = await withTimeout(entry.read(), 20000, "Account read timed out");
			return { ...entry.info, ...reading };
		} catch (error) {
			const known = error instanceof ProviderError;
			return {
				...entry.info, status: "error", windows: [], balance: null, account: null, plan: null, meta: null,
				code: known ? error.code : "read-failed",
				error: known ? error.message : "Account unavailable. Check settings."
			};
		}
	}));
}
