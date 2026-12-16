// @ts-check
/**
 * dsh-multi-provider-usage - host half: chat-command output (usage text and
 * failover summaries). Split out of lib/index.js; behaviour is unchanged.
 */

import { isEnglishLocale } from "./common.js";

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

/**
 * The one route automatic switching would use next. New host halves publish
 * `next` directly; a reduced snapshot from an older half only carries the
 * ordered chain, whose first entry is the same answer.
 */
export function nextFailoverRoute(failover) {
	if (!failover || typeof failover !== "object") return null;
	if (failover.next && typeof failover.next.provider === "string" && typeof failover.next.model === "string") {
		return failover.next;
	}
	const chain = Array.isArray(failover.chain) ? failover.chain : [];
	const first = chain.find((route) => route && typeof route.provider === "string" && typeof route.model === "string");
	return first ?? null;
}

/**
 * Distinct routes in use right now: every live conversation route, or the
 * last foreground route when no conversation is live. Empty before the first
 * request.
 */
export function currentFailoverRoutes(failover) {
	if (!failover || typeof failover !== "object") return [];
	const routes = [];
	const add = (route) => {
		if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return;
		if (route.provider.length === 0 || route.model.length === 0) return;
		const existing = routes.find((entry) => entry.provider === route.provider && entry.model === route.model);
		if (existing !== undefined) {
			existing.count += 1;
			return;
		}
		routes.push({ provider: route.provider, model: route.model, count: 1 });
	};
	if (Array.isArray(failover.currentSessions)) {
		for (const session of failover.currentSessions) add(session);
	}
	if (routes.length === 0) add(failover.current);
	return routes;
}

/** One localized line naming the model(s) in use, or an empty string. */
function currentFailoverText(failover, lang) {
	const zh = !isEnglishLocale(lang);
	const routes = currentFailoverRoutes(failover);
	if (routes.length === 0) return "";
	if (routes.length === 1) {
		return zh ? `当前: ${routeLabel(routes[0])}` : `current: ${routeLabel(routes[0])}`;
	}
	const total = routes.reduce((sum, route) => sum + route.count, 0);
	const labels = routes.map((route) => routeLabel(route)).join(", ");
	return zh ? `当前 ${total} 个会话: ${labels}` : `current (${total} conversations): ${labels}`;
}

/** One-line failover summary for the widget and the /provider-usage output. */
export function renderFailoverSummary(failover, lang) {
	if (!failover || failover.enabled !== true) return "";
	const zh = !isEnglishLocale(lang);
	const next = nextFailoverRoute(failover);
	const target = next === null
		? (zh ? "暂无可用线路" : "no route available")
		: routeLabel(next);
	const current = currentFailoverText(failover, lang);
	return zh
		? `  自动切换: 已启用 · ${current === "" ? "" : current + " · "}下一个: ${target}`
		: `  Failover: on · ${current === "" ? "" : current + " · "}next: ${target}`;
}

/** Multi-line failover status used by `/provider-usage failover`. */
export function renderFailoverDetails(failover, lang) {
	const zh = !isEnglishLocale(lang);
	if (!failover) return zh ? "自动切换: 尚未初始化" : "Failover: not initialized";
	const lines = [];
	lines.push(zh
		? `自动切换: ${failover.enabled ? "已启用" : "未启用"}`
		: `Failover: ${failover.enabled ? "on" : "off"}`);
	const currentRoutes = currentFailoverRoutes(failover);
	if (currentRoutes.length > 0) {
		lines.push(zh
			? `当前使用: ${currentRoutes.map((route) => routeLabel(route)).join(", ")}`
			: `Current: ${currentRoutes.map((route) => routeLabel(route)).join(", ")}`);
	}
	lines.push(zh
		? `余额策略: ${failover.balancePolicy === "when-all-blocked" ? "仅在无可用线路时使用余额" : "从不使用余额"}`
		: `Balance policy: ${failover.balancePolicy === "when-all-blocked" ? "balance only when no route is available" : "never use balance"}`);
	const next = nextFailoverRoute(failover);
	lines.push(zh
		? `下一个切换目标: ${next === null ? "暂无可用线路（首次请求后确定）" : routeLabel(next)}`
		: `Next switch target: ${next === null ? "no route available (resolved on the first request)" : routeLabel(next)}`);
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
