// One read per Windows refresh. Only send display data to the local UI.
import { createUsageCollector } from "../desktop/lib/usage.mjs";
import { pathToFileURL } from "node:url";


const keys = {
	deepseek: "DEEPSEEK_API_KEY",
	opencodeGo: "OPENCODE_GO_API_KEY",
	commandCode: "COMMANDCODE_API_KEY",
	glm: "ZAI_API_KEY",
	kimi: "KIMI_API_KEY",
	minimax: "MINIMAX_API_KEY"
};

export function panelConfig(env) {
	const enabled = Object.fromEntries(Object.entries(keys).map(([id, name]) =>
		[id + "Enabled", Boolean(env[name]?.trim())]));
	return { ...enabled, glmRegion: "zai", opencodeConsoleEnabled: false, glmResetAutoUse: false };
}

export function panelKeys(env, saved = {}) {
	const result = {};
	for (const name of Object.values(keys)) {
		const value = saved[name] ?? env[name];
		if (typeof value === "string" && value.trim()) result[name] = value.trim();
	}
	return result;
}

const labels = { rolling: "5 小时", "five-hour": "5 小时", weekly: "每周", monthly: "每月", other: "其他" };

export function displayLines({ providers }, zh = false) {
	const time = new Intl.DateTimeFormat(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
	return providers.map(p => {
		const lines = [p.name || p.id];
		if (p.status === "error") lines.push(zh ? "请检查密钥或网络连接" : "Check credentials or connection");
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
	}).join("\n\n") || (zh ? "点击「密钥」添加服务商，或设置环境变量后重新启动。" : "Choose Keys to add a provider, or set a provider environment variable and reopen.") + "\n\n" + Object.values(keys).join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	try {
		let input = {};
		if (process.argv.includes("--pipe")) {
			// A Windows redirected pipe may not be ready for synchronous reads.
			let data = "";
			for await (const chunk of process.stdin.setEncoding("utf8")) {
				data += chunk;
				if (data.length > 65536) throw new Error("Oversized input");
			}
			input = JSON.parse(data.trim());
		}
		const env = panelKeys(input.smoke ? {} : process.env, input.saved);
		const config = panelConfig(env);
		const collector = createUsageCollector({ getConfig: () => config, env });
		process.stdout.write(displayLines(await collector.collect(false), input.zh === true));
	} catch {
		// Parser and provider errors can quote sensitive input.
		process.exitCode = 1;
	}
}
