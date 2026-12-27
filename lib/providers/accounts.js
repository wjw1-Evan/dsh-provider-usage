// Explicit account aliases. Never discover unrelated model keys or
// send a key to a user-configured endpoint. The in-memory fingerprint only
// invalidates cached results and is never part of a public provider ID.
import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { fetchJson, finiteNumber, isTransientProviderError, makeWindow, ProviderError } from "./common.js";
import { readCommandCode } from "./command-code.js";
import { GLM_BIGMODEL_BASE_URL, GLM_ZAI_BASE_URL } from "./glm/constants.js";
import { glmQuotaUrl } from "./glm/bases.js";
import { readGlmBalance } from "./glm/account.js";
import { glmEnvelopeFailure, glmMayHaveWallet } from "./glm/read.js";
import { normalizeGlmUsage } from "./glm/limits.js";
import { KIMI_HOSTS, kimiUsageUrl, normalizeKimiUsage } from "./kimi.js";
import { isMinimaxWalletKey, readMinimaxWallet, MINIMAX_HOSTS, minimaxQuotaUrls, normalizeMinimaxUsage } from "./minimax.js";
import { DEFAULT_OPENCODE_BASE_URL, normalizeOpencodeUsage } from "./opencode-go.js";
import { acceptsCopilotKey, readCopilot } from "./copilot.js";
import { acceptsQwenKey, readPersonal } from "./qwen.js";
import { readTeam } from "./qwen-team.js";
import { mimoMoonshotVendors } from "./mimo-moonshot.js";
import { normalizeDeepseekBalance } from "./deepseek.js";
import { claudePath, readClaudeSnapshot } from "./claude-snapshot.js";
import { hasRecentSession, readCodexSnapshot } from "./codex-snapshot.js";

export const accountFamily = vendor => vendor.replace(/_(CN|INTL|SGP|AMS)$/, "").toLowerCase().replaceAll("_", "-");

// Both Xiaomi products have the same provider prefix, but use distinct keys.
export function isXiaomiRef(vendor, ref) {
	if (typeof ref !== "string" || !/^XIAOMI_[A-Z0-9_]{1,121}$/.test(ref)) return false;
	const plan = ref.startsWith("XIAOMI_TOKEN_PLAN_");
	return vendor === "XIAOMI" ? !plan : plan && /^XIAOMI_TOKEN_PLAN_(CN|SGP|AMS)$/.test(vendor);
}

export function acceptsAccountKey(vendor, key) {
	if (typeof key !== "string" || !key.trim()) return false;
	if (vendor === "GITHUB_COPILOT") return key.trim() === "copilot-cli" || acceptsCopilotKey(key.trim());
	if (vendor.startsWith("QWEN_TOKEN_PLAN_")) return acceptsQwenKey(vendor, key.trim());
	if (vendor === "XIAOMI") return /^sk-\S+$/.test(key.trim());
	if (vendor.startsWith("XIAOMI_TOKEN_PLAN_")) return /^tp-\S+$/.test(key.trim());
	return true;
}

const billingVendors = { GITHUB_COPILOT: { name: "GitHub Copilot", short: "GH" } };
for (const region of ["CN", "INTL"]) {
	billingVendors["QWEN_TOKEN_PLAN_INDIVIDUAL_" + region] = { name: "Qwen Individual " + region, short: "Q" };
	billingVendors["QWEN_TOKEN_PLAN_TEAM_" + region] = { name: "Qwen Team " + region, short: "Q" };
}
export const EXTRA_KEY_REFS = {
	...Object.fromEntries(Object.keys(billingVendors).map(id => [id, [id === "GITHUB_COPILOT" ? "GITHUB_COPILOT_BILLING_TOKEN" : id + "_BILLING"]])),
	XIAOMI: ["XIAOMI_API_KEY"],
	XIAOMI_TOKEN_PLAN_CN: ["XIAOMI_TOKEN_PLAN_CN_API_KEY"],
	XIAOMI_TOKEN_PLAN_SGP: ["XIAOMI_TOKEN_PLAN_SGP_API_KEY"],
	XIAOMI_TOKEN_PLAN_AMS: ["XIAOMI_TOKEN_PLAN_AMS_API_KEY"],
	MOONSHOT_CN: ["MOONSHOT_CN_API_KEY", "MOONSHOT_API_KEY"],
	MOONSHOT_INTL: ["MOONSHOT_INTL_API_KEY"],
	OPENROUTER: ["OPENROUTER_API_KEY"],
	VERCEL: ["AI_GATEWAY_API_KEY", "VERCEL_AI_GATEWAY_API_KEY"]
};

// Presence is a hint, never permission to read login tokens or enable snapshots.
export async function detectLocalAccounts(env = process.env, home = env.HOME || env.USERPROFILE || homedir()) {
	const present = async file => {
		const info = await lstat(file).catch(() => null);
		return !!info?.isFile() && info.size > 0;
	};
	const codex = env.CODEX_HOME || join(home, ".codex");
	const claude = env.CLAUDE_CONFIG_DIR || join(home, ".claude");
	return {
		codex: await present(join(codex, "auth.json")) || await hasRecentSession(codex),
		claude: await present(join(claude, ".credentials.json")) || await present(claudePath(env, home))
	};
}

// Keep additional accounts read-only and region-pinned. Share parsing and URL
// construction with the main adapters, without their registry, model routes,
// console, reset-card handling or automatic region probing.
const vendors = {
	...mimoMoonshotVendors,
	...billingVendors,
	DEEPSEEK: { name: "DeepSeek", short: "DS", url: "https://api.deepseek.com/user/balance" },
	OPENROUTER: { name: "OpenRouter", short: "OR", url: "https://openrouter.ai/api/v1/credits" },
	VERCEL: { name: "Vercel AI Gateway", short: "VC", url: "https://ai-gateway.vercel.sh/v1/credits" },
	COMMAND_CODE: { name: "Command Code", short: "CC" },
	OPENCODE_GO: { name: "OpenCode GO", short: "GO", url: DEFAULT_OPENCODE_BASE_URL + "/v1/usage", windows: normalizeOpencodeUsage }
};

function glmWindows(payload) {
	const failure = glmEnvelopeFailure(payload);
	if (failure) throw new ProviderError("api-error", "Quota unavailable", { transient: failure.transient });
	return normalizeGlmUsage(payload);
}

for (const region of ["cn", "intl"]) {
	const tag = region.toUpperCase();
	vendors["GLM_" + tag] = {
		name: "GLM " + tag, short: "GLM", rawToken: true,
		url: glmQuotaUrl(region === "cn" ? GLM_BIGMODEL_BASE_URL : GLM_ZAI_BASE_URL),
		windows: glmWindows
	};
	vendors["KIMI_" + tag] = {
		name: "Kimi Code " + tag, short: "K", url: kimiUsageUrl(KIMI_HOSTS[region]), windows: normalizeKimiUsage
	};
	vendors["MINIMAX_" + tag] = {
		name: "MiniMax " + tag, short: "MM", url: minimaxQuotaUrls(MINIMAX_HOSTS[region])[0],
		windows: payload => normalizeMinimaxUsage(payload).windows
	};
}
const ACCOUNT = new RegExp("^DSH_QUOTA_(" + Object.keys(vendors).join("|") + ")_KEY(?:_([A-Z0-9][A-Z0-9_]{0,31}))?$");

function balanceFor(vendor, payload) {
	if (vendors[vendor].balance) return vendors[vendor].balance(payload);
	if (vendor === "DEEPSEEK") {
		const { amount, currency, ...details } = normalizeDeepseekBalance(payload);
		if (/^[A-Z]{3}$/.test(currency)) return { amount, currency, details };
	} else if (vendor === "VERCEL") {
		const amount = finiteNumber(payload?.balance);
		if (amount !== null) return { amount, currency: "USD" };
	} else if (vendor === "OPENROUTER") {
		const credits = finiteNumber(payload?.data?.total_credits);
		const usage = finiteNumber(payload?.data?.total_usage);
		if (credits !== null && usage !== null && Number.isFinite(credits - usage)) {
			return { amount: credits - usage, currency: "USD" };
		}
	}
	throw new ProviderError("invalid-response", "Missing balance");
}

function vercelWindows(payload) {
	const window = payload?.token_pass?.window;
	const used = finiteNumber(window?.used);
	const cap = finiteNumber(window?.limit);
	if (used === null || used < 0 || !(cap > 0) || typeof window.resets_at !== "string"
		|| !(Date.parse(window.resets_at) > Date.now())) return [];
	return [makeWindow("five-hour", used / cap * 100, { resetsAt: window.resets_at, used, cap, unit: "credits" })];
}

async function readAccount(vendor, key, ref, fetchImpl = globalThis.fetch) {
	if (vendor.startsWith("MINIMAX_") && isMinimaxWalletKey(key)) {
		return readMinimaxWallet(key, vendor === "MINIMAX_CN" ? "cn" : "intl", fetchImpl);
	}
	if (vendor === "GITHUB_COPILOT") {
		if (key.trim() === "copilot-cli") {
			const { readCopilotCli } = await import("./copilot-cli.js");
			return readCopilotCli();
		}
		return readCopilot(key, fetchImpl);
	}
	if (vendor.startsWith("QWEN_TOKEN_PLAN_")) {
		const reader = vendor.startsWith("QWEN_TOKEN_PLAN_TEAM_") ? readTeam : readPersonal;
		return reader(key.trim(), vendor.endsWith("_INTL"), fetchImpl);
	}
	const { name, url, rawToken, windows } = vendors[vendor];
	const base = { status: "ok", source: "environment", account: null, plan: null, meta: null, balance: null };
	try {
		if (vendor === "COMMAND_CODE") {
			// Supplying the exact credential bypasses the CLI fallback. Discard
			// identifying account fields and partial raw billing diagnostics.
			const result = await readCommandCode({
				config: { apiKeyEnv: ref }, fetchImpl,
				resolveCredential: async () => ({ ref, value: key })
			});
			return { ...base, windows: result.windows, balance: result.balance };
		}
		const payload = await fetchJson(fetchImpl, url, {
			headers: {
				Authorization: rawToken ? key.replace(/^Bearer\s+/i, "") : "Bearer " + key,
				Accept: "application/json", "Content-Type": "application/json", "User-Agent": "dsh-multi-provider-usage"
			}
		}, name);
		if (windows) {
			const glm = vendor.startsWith("GLM_");
			const balance = glm && (!glmEnvelopeFailure(payload) || glmMayHaveWallet(payload))
				? await readGlmBalance(fetchImpl, new URL(url).origin, key) : null;
			let limits;
			try { limits = windows(payload); }
			catch (error) {
				if (balance) return { ...base, balance, windows: [], meta: { balanceOnly: true } };
				throw error;
			}
			// Retain numeric quota data only, not untrusted vendor-supplied
			// descriptions, tool names or status text.
			const rows = limits.map(row => makeWindow(row.key, row.percent, {
				resetsAt: row.resetsAt, windowMs: row.windowMs,
				labelKey: row.key === "billing-period" ? "window.billing-period" : undefined,
				used: row.used, cap: row.cap, remaining: row.remaining, unit: row.unit,
				status: row.status === "exceeded" ? "exceeded" : undefined
			}));
			if (!rows.length) throw new ProviderError("invalid-response", "Missing quota");
			return { ...base, balance, windows: rows };
		}
		const pass = vendor === "VERCEL" ? vercelWindows(payload) : [];
		return {
			...base, balance: balanceFor(vendor, payload), windows: pass,
			meta: { balanceOnly: pass.length === 0 }
		};
	} catch (error) {
		// Vendor bodies can contain the submitted credential or account data.
		const httpStatus = error.httpStatus;
		const reason = httpStatus === 401 || httpStatus === 403 ? "Check API key and billing permissions"
			: httpStatus ? "HTTP " + httpStatus
				: error.code === "network-error" ? "Network error"
					: windows || vendor === "COMMAND_CODE" ? "Quota unavailable. Check plan, key and region." : "Invalid balance response";
		throw new ProviderError(error.code ?? "read-failed", reason, {
			httpStatus, retryAfterMs: error.retryAfterMs, transient: isTransientProviderError(error)
		});
	}
}

export const ACCOUNT_VENDORS = Object.freeze(Object.keys(vendors));

// A saved reference is a locator, not a routing instruction. A region
// change may keep the old name, but never borrow another provider's key.
export function matchesAccountReference(vendor, ref) {
	const match = ACCOUNT.exec(ref);
	return Boolean(match && accountFamily(match[1]) === accountFamily(vendor));
}

export function environmentExtras(env = process.env) {
	const accounts = [];
	for (const ref of Object.keys(env).filter(key => ACCOUNT.test(key)).sort()) {
		if (!env[ref]?.trim()) continue;
		const [, vendor, alias = ""] = ACCOUNT.exec(ref);
		accounts.push({ vendor, alias, ref, enabled: true });
		if (accounts.length === 16) break;
	}
	return { codex: env.DSH_QUOTA_CODEX_LOCAL === "1", claude: env.DSH_QUOTA_CLAUDE_LOCAL === "1", accounts };
}

export function accountDescriptor({ vendor, alias, ref }, key, order, fetchImpl) {
	const { name, short } = vendors[vendor];
	const id = vendor.toLowerCase() + (alias ? ":" + alias : vendor === "DEEPSEEK" ? ":default" : "");
	return {
		info: { id, name: name + (alias ? " · " + alias : vendor === "DEEPSEEK" ? " · API" : ""), short, order: 10 + order },
		key: createHash("sha256").update(key).digest("hex"),
		read: async () => {
			if (!key) throw new ProviderError("credential-unavailable", "Credential unavailable. Check this account in Settings.");
			if (!acceptsAccountKey(vendor, key)) {
				if (Object.hasOwn(billingVendors, vendor)) throw new ProviderError("invalid-credential",
					vendor === "GITHUB_COPILOT" ? "Use a fine-grained PAT with Plan read access." : "Use a Qwen billing credential, not a model API key.");
				throw new ProviderError("invalid-credential", vendor === "XIAOMI"
					? "MiMo balance requires a standard sk- key."
					: "MiMo personal Token Plan requires a tp- key.");
			}
			return readAccount(vendor, key, ref, fetchImpl);
		}
	};
}

export function quotaAccounts(env = process.env) {
	const accounts = new Map();
	const config = environmentExtras(env);
	for (const account of config.accounts) {
		const descriptor = accountDescriptor(account, env[account.ref].trim(), accounts.size);
		accounts.set(descriptor.info.id, descriptor);
	}
	return addLocalSnapshots(accounts, config, env);
}

export function addLocalSnapshots(accounts, config, env) {
	if (config.codex) {
		const home = env.CODEX_HOME || join(homedir(), ".codex");
		const id = "codex-local";
		accounts.set(id, {
			info: { id, name: "Codex · Local", short: "CX", order: 30 },
			key: home,
			localSnapshot: true,
			read: () => readCodexSnapshot(home)
		});
	}
	if (config.claude) {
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
