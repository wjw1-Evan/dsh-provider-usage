// @ts-check
/**
 * dsh-multi-provider-usage - host half: chat-command output (usage text).
 * Split out of lib/index.js; behaviour is unchanged.
 */

import { isEnglishLocale } from "./common.js";

/** A wall-clock time in the host's own zone, or "" when it is not a real date. */
function formatClock(value, locale) {
	const date = new Date(value);
	return Number.isFinite(date.getTime()) ? date.toLocaleString(locale) : "";
}

/**
 * A remaining time a person reads at a glance, like ccusage's "until next
 * reset": `3d 4h`, `2h 13m`, `5m`, or `<1m` just before it elapses.
 * @param {number} ms
 * @param {boolean} zh
 */
export function formatRemaining(ms, zh) {
	if (!Number.isFinite(ms)) return "";
	if (ms <= 0) return zh ? "已过期" : "overdue";
	if (ms < 60_000) return zh ? "不到 1 分钟" : "under 1m";
	const minutes = Math.floor(ms / 60_000);
	if (minutes < 60) return zh ? `${minutes} 分钟` : `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		const rest = minutes % 60;
		return zh ? `${hours} 小时${rest === 0 ? "" : ` ${rest} 分钟`}` : `${hours}h${rest === 0 ? "" : ` ${rest}m`}`;
	}
	const days = Math.floor(hours / 24);
	const dayRest = hours % 24;
	return zh ? `${days} 天${dayRest === 0 ? "" : ` ${dayRest} 小时`}` : `${days}d${dayRest === 0 ? "" : ` ${dayRest}h`}`;
}

/**
 * GLM's reset cards: how many five-hour and weekly cards are left, the next
 * one to be spent automatically, and what the schedule did in the last day.
 * Mirrors the widget's reset-card line (lib/client/parts/05-usage-text.js).
 * @param {any} meta
 * @param {boolean} zh
 * @param {number} now
 */
export function renderResetCards(meta, zh, now) {
	const cards = meta !== null && typeof meta === "object" && meta.resetCards !== null && typeof meta.resetCards === "object"
		? meta.resetCards
		: null;
	if (cards === null) return [];
	const rows = (list) => (Array.isArray(list) ? list : [])
		.filter((card) => card !== null && typeof card === "object" && typeof card.expireTime === "string" && card.expireTime.length >= 10)
		.map((card) => card.expireTime)
		.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
	const fiveHour = rows(cards.fiveHour);
	const week = rows(cards.week);
	const auto = cards.auto !== null && typeof cards.auto === "object" ? cards.auto : null;
	const used = auto !== null && auto.used !== null && typeof auto.used === "object" && Number.isFinite(auto.used.count) ? auto.used : null;
	const failure = auto !== null && auto.error !== null && typeof auto.error === "object" && typeof auto.error.message === "string" ? auto.error : null;
	if (fiveHour.length === 0 && week.length === 0 && used === null && failure === null) return [];
	const parts = [];
	const group = (label, list) => {
		if (list.length === 0) return;
		parts.push(zh
			? `${label} ${list.length} 张（最早 ${list[0]} 到期，北京时间）`
			: `${label}: ${list.length} (earliest expires ${list[0]}, UTC+8)`);
	};
	group(zh ? "5 小时卡" : "5-hour cards", fiveHour);
	group(zh ? "周卡" : "weekly cards", week);
	const next = auto !== null && auto.enabled === true && auto.next !== null && typeof auto.next === "object"
		&& Number.isFinite(auto.next.expireAt)
		? auto.next
		: null;
	if (next !== null) {
		const kind = next.kind === "week" ? (zh ? "周卡" : "weekly card") : (zh ? "5 小时卡" : "5-hour card");
		parts.push(zh
			? `${formatRemaining(next.expireAt - now, zh)}后自动使用一张${kind}`
			: `one ${kind} is used automatically in ${formatRemaining(next.expireAt - now, zh)}`);
	}
	if (used !== null) {
		parts.push(zh ? `最近 24 小时自动用掉 ${used.count} 张` : `${used.count} used automatically in the last 24 h`);
	}
	if (failure !== null) {
		parts.push(zh ? `最近一次用卡失败: ${failure.message}` : `last attempt failed: ${failure.message}`);
	}
	return [zh ? `    重置卡: ${parts.join("；")}` : `    Reset cards: ${parts.join("; ")}`];
}

/** Human-friendly chat output, localized (zh | en). */
export function renderUsageText(data, lang) {
	const zh = !isEnglishLocale(lang);
	const now = Date.now();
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
				// The last good read aged out while the vendor stayed
				// unreachable: say how old it was instead of leaving the user
				// to wonder why numbers vanished.
				if (typeof provider.lastGoodAt === "number" && Number.isFinite(provider.lastGoodAt)) {
					lines.push(zh
						? `    （最后一次成功读取: ${formatClock(provider.lastGoodAt, "zh-CN")}，已停止显示过期数据）`
						: `    (last good read ${formatClock(provider.lastGoodAt, "en-US")}; older data is no longer shown)`);
				}
			}
			continue;
		}
		const account = typeof provider.account?.name === "string" && provider.account.name.length > 0
			? provider.account.name
			: "";
		const plan = typeof provider.plan?.name === "string" && provider.plan.name.length > 0 ? provider.plan.name : "";
		const suffix = [account, plan].filter(Boolean).join(" / ");
		// The「缓存」label of the widget: the numbers are the last good read,
		// not a fresh one, and the host is retrying in the background.
		const staleNote = provider.servedStale === true
			? (typeof provider.staleSince === "number" && Number.isFinite(provider.staleSince)
				? (zh ? `（缓存，${formatClock(provider.staleSince, "zh-CN")} 的数据）` : ` (cached, read ${formatClock(provider.staleSince, "en-US")})`)
				: (zh ? "（缓存）" : " (cached)"))
			: "";
		lines.push(`  ${provider.name}${suffix === "" ? "" : ` (${suffix})`}${staleNote}`);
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
			// A relative countdown first (what the user actually wants to know),
			// then the absolute moment; a vendor timestamp that is not a date
			// prints nothing rather than "Invalid Date".
			const resetsAt = new Date(window.resetsAt).getTime();
			let resets = "";
			if (window.resetsAt && Number.isFinite(resetsAt)) {
				const absolute = formatClock(resetsAt, zh ? "zh-CN" : "en-US");
				const remaining = formatRemaining(resetsAt - now, zh);
				resets = zh
					? `, 重置于 ${absolute}（${resetsAt <= now ? "已到重置时间" : `${remaining}后`}）`
					: `, resets at ${absolute} (${resetsAt <= now ? "overdue" : `in ${remaining}`})`;
			}
			lines.push(`    ${label}: ${percent}% (${statusLabel(window.status)})${resets}`);
		}
		if (provider.balance && typeof provider.balance.amount === "number") {
			const symbols = { USD: "$", CNY: "¥", EUR: "€", GBP: "£", JPY: "¥" };
			const currency = provider.balance.currency || "USD";
			const symbol = Object.hasOwn(symbols, currency) ? symbols[currency] : "";
			const money = (value) => symbol === "" ? `${value.toFixed(2)} ${currency}` : `${symbol}${value.toFixed(2)}`;
			let amount = money(provider.balance.amount);
			const parts = provider.balance.details;
			if (parts && typeof parts === "object" && typeof parts.purchased === "number") {
				const free = money(typeof parts.free === "number" ? parts.free : 0);
				amount += zh
					? ` (购买 ${money(parts.purchased)} + 免费 ${free})`
					: ` (purchased ${money(parts.purchased)} + free ${free})`;
			} else if (parts && typeof parts === "object" && (typeof parts.toppedUp === "number" || typeof parts.granted === "number")) {
				const toppedUp = money(typeof parts.toppedUp === "number" ? parts.toppedUp : 0);
				const granted = money(typeof parts.granted === "number" ? parts.granted : 0);
				amount += zh
					? `（充值 ${toppedUp} + 赠送 ${granted}）`
					: ` (topped up ${toppedUp} + granted ${granted})`;
			}
			if (parts && typeof parts === "object" && parts.available === false) {
				amount += zh ? " · 余额不足，接口可能不可用" : " · balance too low, the API may reject calls";
			}
			// DeepSeek has no plan windows: its balance IS the provider's metric,
			// so it is labelled plainly instead of as a top-up beside a plan.
			const label = provider.id === "deepseek" || provider.meta?.balanceOnly === true
				? (zh ? "余额" : "Balance")
				: (zh ? "订阅外充值余额" : "Top-up balance");
			lines.push(`    ${label}: ${amount}`);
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
		if (provider.id === "glm") lines.push(...renderResetCards(provider.meta, zh, now));
	}
	if (providers.length === 0) lines.push(zh ? "  未启用任何服务商。" : "  No providers are enabled.");
	return lines.join("\n");
}
