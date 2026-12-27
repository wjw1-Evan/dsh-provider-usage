// Explicit host-only account aliases. Never discover unrelated model keys or
// send a key to a user-configured endpoint. The in-memory fingerprint only
// invalidates cached results and is never part of a public provider ID.
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { fetchJson, finiteNumber, ProviderError } from "./common.js";
import { normalizeDeepseekBalance } from "./deepseek.js";
import { claudePath, readClaudeSnapshot } from "./claude-snapshot.js";
import { readCodexSnapshot } from "./codex-snapshot.js";

const ACCOUNT = /^DSH_QUOTA_(DEEPSEEK|OPENROUTER)_KEY(?:_([A-Z0-9][A-Z0-9_]{0,31}))?$/;
const vendors = {
	DEEPSEEK: { name: "DeepSeek", short: "DS", url: "https://api.deepseek.com/user/balance" },
	OPENROUTER: { name: "OpenRouter", short: "OR", url: "https://openrouter.ai/api/v1/credits" }
};

function balanceFor(vendor, payload) {
	if (vendor === "DEEPSEEK") {
		const { amount, currency, ...details } = normalizeDeepseekBalance(payload);
		if (/^[A-Z]{3}$/.test(currency)) return { amount, currency, details };
	} else {
		const credits = finiteNumber(payload?.data?.total_credits);
		const usage = finiteNumber(payload?.data?.total_usage);
		if (credits !== null && usage !== null && Number.isFinite(credits - usage)) {
			return { amount: credits - usage, currency: "USD" };
		}
	}
	throw new ProviderError("invalid-response", "Missing balance");
}

async function readBalance(vendor, key) {
	const { name, url } = vendors[vendor];
	try {
		const payload = await fetchJson(globalThis.fetch, url, {
			headers: { Authorization: "Bearer " + key, Accept: "application/json" }
		}, name);
		return {
			status: "ok", balance: balanceFor(vendor, payload), windows: [],
			source: "environment", account: null, plan: null, meta: { balanceOnly: true }
		};
	} catch (error) {
		// Vendor bodies can contain the submitted credential or account data.
		const httpStatus = error.httpStatus;
		const reason = httpStatus === 401 || httpStatus === 403 ? "Check API key and billing permissions"
			: httpStatus ? "HTTP " + httpStatus
				: error.code === "network-error" ? "Network error" : "Invalid balance response";
		throw new ProviderError(error.code ?? "read-failed", reason, { httpStatus, retryAfterMs: error.retryAfterMs });
	}
}

export function quotaAccounts(env = process.env) {
	const accounts = new Map();
	for (const ref of Object.keys(env).filter(key => ACCOUNT.test(key)).sort()) {
		const key = env[ref]?.trim();
		if (!key) continue;
		const [, vendor, alias] = ACCOUNT.exec(ref);
		const { name, short } = vendors[vendor];
		const id = vendor.toLowerCase() + (alias ? ":" + alias : vendor === "DEEPSEEK" ? ":default" : "");
		accounts.set(id, {
			info: { id, name: name + (alias ? " · " + alias : vendor === "DEEPSEEK" ? " · API" : ""), short, order: 10 + accounts.size },
			key: createHash("sha256").update(key).digest("hex"),
			read: () => readBalance(vendor, key)
		});
		if (accounts.size === 16) break;
	}
	if (env.DSH_QUOTA_CODEX_LOCAL === "1") {
		const home = env.CODEX_HOME || join(homedir(), ".codex");
		const id = "codex-local";
		accounts.set(id, {
			info: { id, name: "Codex · Local", short: "CX", order: 30 },
			key: home,
			localSnapshot: true,
			read: () => readCodexSnapshot(home)
		});
	}
	if (env.DSH_QUOTA_CLAUDE_LOCAL === "1") {
		const file = claudePath(env);
		const id = "claude-local";
		accounts.set(id, {
			info: { id, name: "Claude Code · Local", short: "CL", order: 31 },
			key: file,
			localSnapshot: true,
			read: () => readClaudeSnapshot(file)
		});
	}
	return accounts;
}
