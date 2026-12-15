// @ts-check
/**
 * dsh-multi-provider-usage - host half: chat-command output (usage text and
 * failover summaries). Split out of lib/index.js; behaviour is unchanged.
 */

import { isEnglishLocale } from "./common.js";

/** Human labels for the engine's machine reason codes (zh | en). */
const FAILOVER_REASONS = {
	quota: ["配额用尽", "quota exhausted"],
	auth: ["凭据失效", "invalid credentials"],
	balance: ["余额策略", "balance policy"],
	proactive: ["用量达到阈值", "usage threshold"],
	recovered: ["已恢复", "recovered"],
	exhausted: ["所有候选均不可用", "every candidate blocked"],
	"rate-limit": ["限流", "rate limited"],
	server: ["服务端错误", "server error"],
	"model-backend-error": ["模型后端暂不可用", "model backend unavailable"],
	timeout: ["超时", "timeout"],
	transport: ["网络中断", "transport error"],
	"empty-response": ["空响应", "empty response"],
	"context-window-exceeded": ["上下文超限", "context overflow"],
	"no-adapter": ["无可用适配器", "no adapter"],
	"unknown-model": ["未知模型", "unknown model"],
	"invalid-request": ["请求无效", "invalid request"],
	"unsupported-content": ["内容不支持", "unsupported content"],
	user: ["用户更换模型", "user changed model"]
};

/** Localize a failover reason, keeping an unknown code readable. */
export function failoverReasonText(reason, lang) {
	if (typeof reason !== "string" || reason === "") return "?";
	const entry = FAILOVER_REASONS[reason];
	if (entry === undefined) return reason;
	return isEnglishLocale(lang) ? entry[1] : entry[0];
}

/** Human-friendly chat output, localized (zh | en). */
export function renderUsageText(data, lang) {
	const zh = !isEnglishLocale(lang);
	const lines = [zh ? "服务商用量:" : "Provider usage:"];
	const labels = zh
		? { rolling: "5 小时窗口", "five-hour": "5 小时窗口", weekly: "周窗口", monthly: "月窗口", mcp: "MCP 工具 (月)", token: "Token 窗口", other: "其他窗口" }
		: { rolling: "5-hour window", "five-hour": "5-hour window", weekly: "Weekly", monthly: "Monthly", mcp: "MCP tools (monthly)", token: "Token window", other: "Other window" };
	const statusLabel = (status) => {
		if (status === "ok" || status === undefined || status === null) return zh ? "正常" : "ok";
		if (status === "exceeded") return zh ? "已超限" : "exceeded";
		return String(status);
	};
	// Follow the configured display order — the same rule the widget applies in
	// `orderedProviders`: known ids sort by the saved order, unknown ones keep
	// the host order, so a partial order cannot hide or reshuffle a card.
	const order = Array.isArray(data?.providerOrder) ? data.providerOrder : [];
	const rank = new Map();
	order.forEach((id, index) => {
		if (typeof id === "string" && !rank.has(id)) rank.set(id, index);
	});
	const providers = (data.providers ?? [])
		.map((provider, index) => ({ provider, index }))
		.sort((a, b) => ((rank.get(a.provider?.id) ?? Infinity) - (rank.get(b.provider?.id) ?? Infinity)) || (a.index - b.index))
		.map((entry) => entry.provider);
	for (const provider of providers) {
		if (provider.status === "error") {
			if (provider.code === "no-subscription") {
				// A valid key on an account without the subscription: name the
				// fix instead of echoing the gateway's raw JSON envelope.
				lines.push(zh
					? `  ${provider.name}: 当前账号没有 OpenCode GO 订阅 — 开通后会自动恢复，或在插件设置中关闭该服务商`
					: `  ${provider.name}: this account has no OpenCode GO subscription — it returns once the subscription is active, or disable this provider`);
			} else {
				lines.push(zh
					? `  ${provider.name}: 不可用 — ${provider.error}`
					: `  ${provider.name}: unavailable — ${provider.error}`);
			}
			continue;
		}
		const account = typeof provider.account?.name === "string" && provider.account.name.length > 0
			? provider.account.name
			: "";
		const plan = typeof provider.plan?.name === "string" && provider.plan.name.length > 0 ? provider.plan.name : "";
		const suffix = [account, plan].filter(Boolean).join(" / ");
		lines.push(`  ${provider.name}${suffix === "" ? "" : ` (${suffix})`}`);
		for (const window of provider.windows ?? []) {
			// Duplicate vendor limits are suffixed (`five-hour-2`); they still
			// read as the base window's label.
			const label = labels[String(window.key ?? "").replace(/-\d+$/, "")] ?? labels[window.key] ?? window.key;
			// Same rule as the widget's formatPercent: a tiny but non-zero share
			// rounds to "0" and reads as "no usage at all", so it prints as
			// "<0.1" instead.
			let percent = "—";
			if (typeof window.percent === "number" && Number.isFinite(window.percent)) {
				const rounded = Math.round(window.percent * 10) / 10;
				percent = rounded === 0 && window.percent > 0 ? "<0.1" : String(rounded);
			}
			const resets = window.resetsAt
				? (zh
					? `, 重置于 ${new Date(window.resetsAt).toLocaleString("zh-CN")}`
					: `, resets at ${new Date(window.resetsAt).toLocaleString("en-US")}`)
				: "";
			lines.push(`    ${label}: ${percent}% (${statusLabel(window.status)})${resets}`);
		}
		if (provider.balance && typeof provider.balance.amount === "number") {
			const money = (value) => provider.balance.currency === "USD" || !provider.balance.currency
				? `$${value.toFixed(2)}`
				: `${value.toFixed(2)} ${provider.balance.currency}`;
			let amount = money(provider.balance.amount);
			const parts = provider.balance.details;
			if (parts && typeof parts === "object" && typeof parts.purchased === "number") {
				const free = money(typeof parts.free === "number" ? parts.free : 0);
				amount += zh
					? ` (购买 ${money(parts.purchased)} + 免费 ${free})`
					: ` (purchased ${money(parts.purchased)} + free ${free})`;
			}
			lines.push(zh ? `    订阅外充值余额: ${amount}` : `    Top-up balance: ${amount}`);
		} else if (provider.meta?.balanceMissing === true) {
			lines.push(zh ? "    订阅外充值余额: 无充值额度" : "    Top-up balance: no top-up credits");
		} else if (typeof provider.meta?.balanceError === "string" && provider.meta.balanceError !== "") {
			// Each fixable setup state names its fix explicitly; the regex
			// fallback keeps older host payloads (which carry only the message)
			// working.
			const setup = typeof provider.meta.balanceSetup === "string" ? provider.meta.balanceSetup : "";
			if (setup === "api-key") {
				lines.push(zh
					? "    订阅外充值余额: 本机是 API Key 登录，不含余额 — 运行 opencode auth login 并选择 OpenCode Console 账号"
					: "    Top-up balance: the local login is an API key and carries no balance — run opencode auth login and choose the OpenCode Console account");
			} else if (setup === "expired") {
				lines.push(zh
					? "    订阅外充值余额: 控制台登录已过期 — 重新运行 opencode auth login 后再刷新"
					: "    Top-up balance: the console sign-in expired — run opencode auth login again and refresh");
			} else if (/no console credential/i.test(provider.meta.balanceError)) {
				lines.push(zh
					? "    订阅外充值余额: 未配置 — 运行 opencode auth login 或设置 OPENCODE_CONSOLE_TOKEN"
					: "    Top-up balance: not configured — run opencode auth login or set OPENCODE_CONSOLE_TOKEN");
			} else {
				lines.push(zh
					? `    订阅外充值余额: 不可用 — ${provider.meta.balanceError}`
					: `    Top-up balance: unavailable — ${provider.meta.balanceError}`);
			}
		}
		const partialErrors = Array.isArray(provider.meta?.errors)
			? provider.meta.errors.filter((message) => typeof message === "string" && message !== "")
			: [];
		if (partialErrors.length > 0) {
			lines.push(zh
				? `    部分接口失败: ${partialErrors.join("; ")}`
				: `    Some endpoints failed: ${partialErrors.join("; ")}`);
		}
		if (provider.fallback) {
			const reason = provider.fallback.message || provider.fallback.reason || "";
			lines.push(zh
				? `    已回退到内置提供商: ${reason}`
				: `    Fell back to the built-in provider: ${reason}`);
		}
	}
	if (providers.length === 0) lines.push(zh ? "  未启用任何服务商。" : "  No providers are enabled.");
	const failoverSummary = renderFailoverSummary(data.failover, lang);
	if (failoverSummary !== "") lines.push(failoverSummary);
	return lines.join("\n");
}

/** One-line failover summary for the widget and the /provider-usage output. */
export function renderFailoverSummary(failover, lang) {
	if (!failover || failover.enabled !== true) return "";
	const zh = !isEnglishLocale(lang);
	const chain = Array.isArray(failover.chain) ? failover.chain : [];
	const health = Array.isArray(failover.health) ? failover.health : [];
	const blocked = health.filter((record) => record.blocked === true).length;
	const halfOpen = health.filter((record) => record.halfOpen === true).length;
	const decision = failover.lastDecision;
	const last = decision && decision.to
		? `${routeLabel(decision.from)} → ${routeLabel(decision.to)}`
		: (zh ? "尚无切换" : "no switch yet");
	return zh
		? `  自动切换: 已启用 · 候选 ${chain.length} 个 · 阻断 ${blocked} / 半开 ${halfOpen} · 最近: ${last}`
		: `  Failover: on · ${chain.length} candidate(s) · blocked ${blocked} / half-open ${halfOpen} · last: ${last}`;
}

/** Multi-line failover status used by `/provider-usage failover`. */
export function renderFailoverDetails(failover, lang) {
	const zh = !isEnglishLocale(lang);
	if (!failover) return zh ? "自动切换: 尚未初始化" : "Failover: not initialized";
	const lines = [];
	lines.push(zh
		? `自动切换: ${failover.enabled ? "已启用" : "未启用"}`
		: `Failover: ${failover.enabled ? "on" : "off"}`);
	lines.push(zh
		? `余额回退策略: ${failover.balancePolicy === "when-all-blocked" ? "仅在全部候选不可用时使用余额" : "从不使用余额"}`
		: `Balance policy: ${failover.balancePolicy === "when-all-blocked" ? "balance only when every candidate is blocked" : "never use balance"}`);
	if (failover.current) {
		lines.push(zh
			? `当前使用: ${routeLabel(failover.current)}`
			: `Current: ${routeLabel(failover.current)}`);
	}
	const chain = Array.isArray(failover.chain) ? failover.chain : [];
	lines.push(zh ? "候选链:" : "Candidates:");
	if (chain.length === 0) lines.push(zh ? "  （首次请求时自动发现）" : "  (discovered on the first request)");
	for (const [index, route] of chain.entries()) {
		lines.push(`  ${index + 1}. ${route.provider}/${route.model}${route.usage ? ` [${route.usage}]` : ""}`);
	}
	const health = Array.isArray(failover.health) ? failover.health : [];
	lines.push(zh ? "健康状态:" : "Health:");
	if (health.length === 0) lines.push(zh ? "  （全部正常）" : "  (all healthy)");
	for (const record of health) {
		const state = record.blocked
			? (zh ? `阻断至 ${formatWhen(record.blockedUntil, lang)}` : `blocked until ${formatWhen(record.blockedUntil, lang)}`)
			: (record.halfOpen ? (zh ? "半开探测中" : "half-open probe") : (zh ? "已恢复" : "recovered"));
		const strikes = Number.isInteger(record.strikes) && record.strikes > 0
			? (zh ? ` · 连击 ${record.strikes}` : ` · strikes ${record.strikes}`)
			: "";
		const message = typeof record.message === "string" && record.message !== "" ? ` · ${record.message}` : "";
		lines.push(`  ${record.provider}: ${record.code ?? "?"} · ${state}${strikes}${message}`);
	}
	const routeHealth = Array.isArray(failover.routeHealth) ? failover.routeHealth : [];
	if (routeHealth.length > 0) {
		lines.push(zh ? "模型级限制:" : "Model limits:");
		for (const record of routeHealth) {
			const state = record.blocked
				? (zh ? `限制至 ${formatWhen(record.blockedUntil, lang)}` : `limited until ${formatWhen(record.blockedUntil, lang)}`)
				: (zh ? "已恢复" : "recovered");
			lines.push(`  ${routeLabel(record)}: ${record.code ?? "?"} · ${state}`);
		}
	}
	const decision = failover.lastDecision;
	if (decision) {
		const when = formatWhen(decision.at, lang);
		lines.push(zh
			? `最近决策: ${routeLabel(decision.from)} → ${routeLabel(decision.to)} · ${failoverReasonText(decision.reason, lang)}${when ? ` · ${when}` : ""}${decision.balance ? " · 余额回退" : ""}`
			: `Last decision: ${routeLabel(decision.from)} → ${routeLabel(decision.to)} · ${failoverReasonText(decision.reason, lang)}${when ? ` · ${when}` : ""}${decision.balance ? " · balance fallback" : ""}`);
	}
	if (failover.lastError?.message) {
		lines.push(zh ? `最近错误: ${failover.lastError.message}` : `Last error: ${failover.lastError.message}`);
	}
	return lines.join("\n");
}

/** Render a route pair without assuming either side exists. */
export function routeLabel(route) {
	if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return "—";
	return `${route.provider}/${route.model}`;
}

/** Locale-stable timestamp for command output. */
export function formatWhen(value, lang) {
	if (typeof value !== "string" || value === "") return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	return date.toLocaleString(isEnglishLocale(lang) ? "en-US" : "zh-CN", { hour12: false });
}
