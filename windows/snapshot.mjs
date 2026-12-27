// One read per Windows refresh. Only send display data to the local UI.
import { createUsageCollector } from "../desktop/lib/usage.mjs";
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

export async function windowsExtraUsage(extra = {}, options) {
	const { codex = false, claude = false, accounts = [], credentials = {} } = extra;
	const settings = normalizeExtraAccounts({ codex, claude, accounts });
	for (const { vendor, alias, ref } of settings.accounts) {
		const expected = "DSH_QUOTA_" + vendor + "_KEY" + (alias ? "_" + alias : "");
		if (ref !== expected) throw new Error("Account reference mismatch");
	}
	// OpenRouter and Vercel have no primary desktop reader. Keep these
	// defaults separate from the user's 16 named-account slots.
	const defaults = [];
	const values = new Map();
	for (const [vendor, ref] of [["OPENROUTER", "OPENROUTER_API_KEY"], ["VERCEL", "AI_GATEWAY_API_KEY"]]) {
		const profile = extra.profiles?.[ref];
		if (!profile) continue;
		if (profile.vendor !== vendor || profile.automatic !== false) throw new Error("Invalid default provider");
		const { alias } = profile;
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

const labels = { rolling: "5 小时", "five-hour": "5 小时", weekly: "每周", monthly: "每月", other: "其他" };

export function displayLines({ providers }, zh = false) {
	const time = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
	return providers.map(p => {
		const lines = [p.name || p.id];
		if (p.code === "no-snapshot") lines.push(zh ? "暂无近期本地快照" : "No recent local snapshot");
		else if (p.status === "error") lines.push(zh ? "请检查密钥或网络连接" : "Check credentials or connection");
		else {
			if (Number.isFinite(p.balance?.amount)) lines.push(p.balance.currency + "  " + p.balance.amount.toFixed(2));
			for (const w of p.windows ?? []) {
				if (!Number.isFinite(w.percent)) continue;
				const used = Math.round(w.percent * 10) / 10;
				lines.push(zh ? (labels[w.key] || w.key) + "   已用 " + used + "%" : w.key + "   " + used + "% used");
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
