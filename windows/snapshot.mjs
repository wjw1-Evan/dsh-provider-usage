// One read per Windows refresh. Only send display data to the local UI.
import { createUsageCollector } from "../desktop/lib/usage.mjs";
import { ACCOUNT_VENDORS, accountFamily } from "../lib/providers/accounts.js";
import { normalizeExtraAccounts, readExtraUsage } from "../lib/providers/extra-usage.js";
import { pathToFileURL } from "node:url";


const keys = {
	deepseek: "DEEPSEEK_API_KEY",
	opencodeGo: "OPENCODE_GO_API_KEY",
	commandCode: "COMMANDCODE_API_KEY",
	glm: "ZAI_API_KEY",
	kimi: "KIMI_API_KEY",
	minimax: "MINIMAX_API_KEY"
};

// Region preferences only select the built-in routes. Keep the environment
// reference constant so edits never change which credential a reader sees.
export function panelConfig(env, profiles = {}) {
	const enabled = Object.fromEntries(Object.entries(keys).map(([id, name]) =>
		[id + "Enabled", Boolean(env[name]?.trim())]));
	const config = { ...enabled, glmRegion: "zai", opencodeConsoleEnabled: false, glmResetAutoUse: false };
	for (const [id, ref] of Object.entries(keys)) {
		const profile = profiles[ref];
		if (!profile) continue;
		const family = id.replace(/[A-Z]/g, c => "_" + c).toUpperCase();
		const region = ["glm", "kimi", "minimax"].includes(id);
		const allowed = region ? [family + "_INTL", family + "_CN"] : [family];
		if (!allowed.includes(profile.vendor) || typeof profile.alias !== "string"
			|| !/^(?:[A-Z0-9][A-Z0-9_]{0,31})?$/.test(profile.alias) || typeof profile.automatic !== "boolean"
			|| (profile.automatic && !["KIMI_INTL", "MINIMAX_INTL"].includes(profile.vendor))) {
			throw new Error("Invalid account profile");
		}
		const cn = profile.vendor.endsWith("_CN");
		if (id === "glm") config.glmRegion = cn ? "bigmodel" : "zai";
		else if (region) config[id + "Region"] = profile.automatic ? "auto" : cn ? "cn" : "intl";
	}
	return config;
}

export function primaryLabels(providers, profiles = {}) {
	return providers.map(row => {
		const id = row.id.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
		const profile = profiles[keys[id]];
		if (!profile) return row;
		const region = profile.automatic ? "" : profile.vendor.match(/_(CN|INTL)$/)?.[1];
		const name = (row.name || row.id) + (region ? " " + region : "") + (profile.alias ? " · " + profile.alias : "");
		return { ...row, name };
	});
}

export function panelKeys(env, saved = {}) {
	const result = {};
	for (const name of Object.values(keys)) {
		const value = saved[name] ?? env[name];
		if (typeof value === "string" && value.trim()) result[name] = value.trim();
	}
	return result;
}

// The slot stays fixed after a region edit. Its profile selects one of the
// supported hosts for that family, never a different product's endpoint.
const defaultSlots = {
	OPENROUTER_API_KEY: "openrouter",
	AI_GATEWAY_API_KEY: "vercel",
	XIAOMI_API_KEY: "xiaomi",
	XIAOMI_TOKEN_PLAN_CN_API_KEY: "xiaomi-token-plan",
	XIAOMI_TOKEN_PLAN_SGP_API_KEY: "xiaomi-token-plan",
	XIAOMI_TOKEN_PLAN_AMS_API_KEY: "xiaomi-token-plan",
	MOONSHOT_CN_API_KEY: "moonshot",
	MOONSHOT_INTL_API_KEY: "moonshot",
	QWEN_TOKEN_PLAN_TEAM_CN_BILLING: "qwen-token-plan-team",
	QWEN_TOKEN_PLAN_TEAM_INTL_BILLING: "qwen-token-plan-team",
	QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING: "qwen-token-plan-individual",
	QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING: "qwen-token-plan-individual",
	GITHUB_COPILOT_BILLING_TOKEN: "github-copilot"
};

export async function windowsExtraUsage(extra = {}, options) {
	const { codex = false, claude = false, accounts = [], credentials = {} } = extra;
	const settings = normalizeExtraAccounts({ codex, claude, accounts });
	for (const { vendor, alias, ref } of settings.accounts) {
		const expected = "DSH_QUOTA_" + vendor + "_KEY" + (alias ? "_" + alias : "");
		if (ref !== expected) throw new Error("Account reference mismatch");
	}
	// Imported defaults do not consume the user's 16 named-account slots.
	const defaults = [];
	const values = new Map();
	for (const [ref, family] of Object.entries(defaultSlots)) {
		const profile = extra.profiles?.[ref];
		if (!profile) continue;
		const { vendor, alias } = profile;
		if (!ACCOUNT_VENDORS.includes(vendor) || accountFamily(vendor) !== family || profile.automatic !== false) {
			throw new Error("Invalid default provider");
		}
		if (settings.accounts.some(row => row.vendor === vendor && row.alias === alias)) throw new Error("Duplicate account");
		defaults.push({ vendor, alias, ref, enabled: true });
		values.set(ref, extra.legacy?.[ref]);
	}
	const [primary, named] = await Promise.all([
		defaults.length ? readExtraUsage({ codex: false, claude: false, accounts: defaults }, async ref => values.get(ref), options) : [],
		readExtraUsage(settings, async ref => Object.hasOwn(credentials, ref) ? credentials[ref] : null, options)
	]);
	return [...primary, ...named];
}

const labels = { rolling: "5 小时", "five-hour": "5 小时", daily: "每日", weekly: "每周", monthly: "每月", "billing-period": "计费周期", other: "其他" };

const copilotLabels = {
	"copilot-premium": ["高级请求", "Premium requests"],
	"copilot-budget": ["自定义月预算", "Custom monthly budget"]
};

const walletFields = {
	toppedUp: ["充值", "Paid balance"], granted: ["赠送", "Promotional balance"], frozen: ["冻结", "Frozen"],
	creditAvailable: ["可用授信", "Available credit"], creditLimit: ["授信总额", "Credit limit"]
};

export function displayLines({ providers }, zh = false) {
	const time = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
	return providers.map(p => {
		const stamp = Date.parse(p.meta?.snapshotAt);
		const snapshot = p.source === "local-snapshot" && Number.isFinite(stamp);
		const name = p.name || p.id;
		const lines = [snapshot ? name.replace(/ · Snapshot .+ UTC$/, "") + (zh ? " · 快照 " : " · Snapshot ") + time.format(stamp) : name];
		if (p.code === "no-snapshot") lines.push(zh ? "暂无近期本地快照" : "No recent local snapshot");
		else if (p.code === "no-usage") lines.push(zh ? "本月暂无个人用量，不含组织账单。" : "No personal usage reported this month. Organization billing is excluded.");
		else if (p.status === "error") lines.push(zh ? "请检查密钥或网络连接" : "Check credentials or connection");
		else if (p.meta?.usageOnly === true) {
			// A billing total does not imply a plan limit or a percentage.
			const { used, unit, period } = p.meta;
			const label = unit === "credits" ? (zh ? "积分" : "credits") : unit === "requests" ? (zh ? "次请求" : "requests") : "";
			if (Number.isFinite(used) && used >= 0 && label) {
				const month = typeof period === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(period) ? period + "  " : "";
				lines.push(month + (zh ? "已用 " : "Used ") + used + " " + label);
			} else lines.push(zh ? "暂无数据" : "No reading available");
		} else {
			if (Number.isFinite(p.balance?.amount)) {
				const { amount, currency, details } = p.balance;
				lines.push(currency + "  " + amount.toFixed(2));
				if (details?.available === false) lines.push(zh ? "账户不可用" : "Account unavailable");
				for (const [field, names] of Object.entries(walletFields)) {
					if (Number.isFinite(details?.[field])) {
						lines.push("  " + names[zh ? 0 : 1] + "  " + currency + " " + details[field].toFixed(2));
					}
				}
			}
			for (const w of p.windows ?? []) {
				if (!Number.isFinite(w.percent)) continue;
				const used = Math.round(w.percent * 10) / 10;
				const title = copilotLabels[w.key]?.[zh ? 0 : 1]
					?? (zh ? labels[w.key] || w.key : w.key === "billing-period" ? "Billing period" : w.key);
				lines.push(zh ? title + "   已用 " + used + "%" : title + "   " + used + "% used");
				if (["credits", "requests"].includes(w.unit) && Number.isFinite(w.used) && Number.isFinite(w.cap)) {
					const unit = w.unit === "requests" ? (zh ? " 次请求" : " requests") : (zh ? " 积分" : " credits");
					lines.push("  " + w.used + " / " + w.cap + unit);
					if (Number.isFinite(w.remaining)) lines.push((zh ? "  剩余 " : "  Remaining ") + w.remaining + unit);
				}
				const reset = Date.parse(w.resetsAt);
				if (Number.isFinite(reset)) lines.push((zh ? "  重置时间  " : "  Resets  ") + time.format(reset));
			}
			if (lines.length === 1) lines.push(zh ? "暂无数据" : "No reading available");
		}
		return lines.join("\n");
	}).join("\n\n") || (zh ? "打开「设置」查看服务商列表，添加密钥或启用本地快照。" : "Open Settings to configure provider keys, accounts and local snapshots.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		let input = {};
		if (process.argv.includes("--pipe")) {
			// A Windows redirected pipe may not be ready for synchronous reads.
			let data = "";
			for await (const chunk of process.stdin.setEncoding("utf8")) {
				data += chunk;
				if (data.length > 524288) throw new Error("Oversized input");
			}
			input = JSON.parse(data.trim());
		}
		// Managed accounts have already resolved the selected slot. A
		// disabled environment-backed row must not be re-enabled here.
		const env = input.smoke ? {} : input.extra?.legacy
			? panelKeys({}, input.extra.legacy) : panelKeys(process.env, input.saved);
		const profiles = input.smoke ? {} : input.extra?.profiles;
		const config = panelConfig(env, profiles);
		const collector = createUsageCollector({ getConfig: () => config, env });
		const [primary, extra] = await Promise.all([
			collector.collect(false),
			windowsExtraUsage(input.smoke ? {} : input.extra)
		]);
		process.stdout.write(displayLines({ providers: [...primaryLabels(primary.providers, profiles), ...extra] }, input.zh === true));
	} catch {
		// Parser and provider errors can quote sensitive input.
		process.exitCode = 1;
	}
}
