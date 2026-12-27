	// ── usage metrics shared by the panel cards ───────────────────────
	//
	// The standalone panel renders the same canonical snapshot as the DSH
	// widget, so it can tell the same story: the absolute used/cap pair behind
	// a window, token totals on monthly rows, the projected run-out date, the
	// seven-day GLM summary and the live peak-hours hint.

	/**
	 * The window whose percentage is shown on the provider header: the most
	 * constrained one (highest percentage), so an exhausted weekly window is
	 * not hidden behind a just-reset 5-hour window. Ties prefer the plan's main
	 * window (monthly, then 5-hour) for a stable label.
	 */
	function primaryWindow(provider) {
		if (!provider || !Array.isArray(provider.windows)) return null;
		const candidates = provider.windows.filter((window) => window && numberOf(window.percent) !== null);
		if (candidates.length === 0) return null;
		const rank = (window) => window.key === "monthly" ? 0 : (window.key === "rolling" || window.key === "five-hour") ? 1 : 2;
		return candidates.reduce((best, window) => {
			const delta = numberOf(window.percent) - numberOf(best.percent);
			if (delta > 0) return window;
			if (delta < 0) return best;
			return rank(window) < rank(best) ? window : best;
		});
	}

	function primaryPercent(provider) {
		const window = primaryWindow(provider);
		return window ? numberOf(window.percent) : null;
	}

	function statusText(status) {
		if (typeof status !== "string" || status === "" || status === "ok") return "";
		const key = "status." + status;
		const label = t(key);
		return label === key ? status : label;
	}

	// ── peak hours (GLM, Command Code/DeepSeek, OpenCode GO/DeepSeek) ─
	//
	// These vendors schedule their weekdays on the Beijing clock (UTC+8), so the
	// state is a fixed shift rather than the Mac's local zone. The quota APIs
	// report single percentages with no peak split; the hint only says which
	// hours the vendor treats as peak and never changes the numbers. OpenCode GO
	// prices only its DeepSeek models on the schedule (the catalog's ×2
	// multiplier); every other Go model is flat.
	const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
	const GLM_PEAK_WINDOWS = [[14 * 60, 18 * 60]];
	const COMMAND_CODE_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
	const OPENCODE_GO_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
	const PEAK_HINTS = {
		glm: { windows: GLM_PEAK_WINDOWS, windowKey: "peak.glm.window", titleKey: "peak.glm.title" },
		"command-code": { windows: COMMAND_CODE_PEAK_WINDOWS, windowKey: "peak.cc.window", titleKey: "peak.cc.title" },
		"opencode-go": { windows: OPENCODE_GO_PEAK_WINDOWS, windowKey: "peak.go.window", titleKey: "peak.go.title" }
	};

	function isWorkday(index) {
		const day = ((index % 7) + 7) % 7;
		return day >= 1 && day <= 5;
	}

	/** The peak state at `nowMs` plus the time until the next state change. */
	function peakState(nowMs, windows) {
		const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
		const beijing = new Date(at + BEIJING_OFFSET_MS);
		const weekday = beijing.getUTCDay();
		const minuteOfDay = beijing.getUTCHours() * 60 + beijing.getUTCMinutes() + beijing.getUTCSeconds() / 60;
		if (isWorkday(weekday)) {
			for (const [start, end] of windows) {
				if (minuteOfDay >= start && minuteOfDay < end) {
					return { peak: true, untilNextChangeMs: Math.max(0, (end - minuteOfDay) * 60000) };
				}
			}
		}
		let untilMin = Infinity;
		for (let daysAhead = 0; daysAhead <= 7; daysAhead += 1) {
			if (!isWorkday(weekday + daysAhead)) continue;
			for (const [start] of windows) {
				const delta = daysAhead * 1440 + start - minuteOfDay;
				if (delta > 0 && delta < untilMin) untilMin = delta;
			}
		}
		return { peak: false, untilNextChangeMs: Math.max(0, (Number.isFinite(untilMin) ? untilMin : 0) * 60000) };
	}

	function beijingClock(nowMs) {
		const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
		const beijing = new Date(at + BEIJING_OFFSET_MS);
		const pad = (value) => String(value).padStart(2, "0");
		return pad(beijing.getUTCHours()) + ":" + pad(beijing.getUTCMinutes());
	}

	/** Relative time for peak tooltips, reusing the quota rows' wording. */
	function peakSpanText(ms) {
		const minutes = Math.max(1, Math.ceil((Number.isFinite(ms) ? ms : 0) / 60000));
		if (minutes < 60) return t("time.minutes", { n: minutes });
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return t("time.hours", { n: hours, m: minutes % 60 });
		return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
	}

	function peakTitle(providerId, nowMs) {
		const spec = PEAK_HINTS[providerId];
		if (!spec) return "";
		const info = peakState(nowMs, spec.windows);
		const state = t(info.peak ? "peak.ends" : "peak.starts", { time: peakSpanText(info.untilNextChangeMs) });
		return t(spec.titleKey, {
			window: t(spec.windowKey),
			clock: beijingClock(nowMs),
			state
		});
	}

	function peakChipText(providerId, nowMs) {
		const spec = PEAK_HINTS[providerId];
		if (!spec) return "";
		return t(peakState(nowMs, spec.windows).peak ? "peak.now" : "peak.off");
	}

	function peakIsNow(providerId, nowMs) {
		const spec = PEAK_HINTS[providerId];
		return spec ? peakState(nowMs, spec.windows).peak : false;
	}

	// ── window metric text and tooltips ───────────────────────────────
	function periodDay(value) {
		if (typeof value !== "string") return "";
		const at = Date.parse(value);
		return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : "";
	}

	/** Top two models as "model share%" entries. */
	function modelsSummaryText(models) {
		const list = Array.isArray(models) ? models : [];
		const parts = [];
		for (const entry of list.slice(0, 2)) {
			if (!entry || typeof entry.model !== "string" || entry.model === "") continue;
			const share = formatRate(entry.share);
			parts.push(share === "" ? entry.model : entry.model + " " + share + "%");
		}
		if (parts.length === 0) return "";
		return t("window.models.text", { models: parts[0] })
			+ (parts.length > 1 ? "\n" + parts.slice(1).join("\n") : "");
	}

	/**
	 * The projected exhaustion date for a window ("" when there is none).
	 * OpenCode GO ships per-window projections (`meta.projections`); Command
	 * Code's legacy single monthly projection is still honored.
	 */
	function windowProjectionText(window, meta) {
		if (!window || !meta || typeof meta !== "object") return "";
		const perWindow = meta.projections && typeof meta.projections === "object"
			? meta.projections[window.key]
			: null;
		const legacy = window.key === "monthly" && meta.projection && typeof meta.projection === "object"
			? meta.projection
			: null;
		const projection = perWindow ?? legacy;
		const days = projection ? numberOf(projection.runsOutInDays) : null;
		if (days === null || days <= 0) return "";
		const when = new Date(Date.now() + days * 864e5);
		let date;
		try {
			date = when.toLocaleDateString(locale);
		} catch (error) {
			date = when.toISOString().slice(0, 10);
		}
		return t("window.projection.short", { date });
	}

	/** Tooltip for a token metric: count, period, split, cache, models, totals. */
	function monthlyTokensTitle(window, meta, tokensText) {
		let title = t("window.tokens.title") + ": " + tokensText;
		if (!window || window.key !== "monthly" || !meta || typeof meta !== "object") return title;
		const period = meta.period && typeof meta.period === "object" ? meta.period : null;
		const periodStart = period === null ? "" : periodDay(period.start);
		const periodEnd = period === null ? "" : periodDay(period.end);
		if (periodStart !== "" && periodEnd !== "") {
			title += "\n" + t("window.period.text", { start: periodStart, end: periodEnd });
		}
		const workspace = meta.opencodeUsage && typeof meta.opencodeUsage === "object"
			&& typeof meta.opencodeUsage.orgName === "string"
			? meta.opencodeUsage.orgName.trim()
			: "";
		if (workspace !== "") title += "\n" + t("window.source.workspace", { name: workspace });
		const totals = meta.totals && typeof meta.totals === "object" ? meta.totals : null;
		if (totals !== null) {
			const tokensIn = numberOf(totals.tokensIn);
			const tokensOut = numberOf(totals.tokensOut);
			if (tokensIn !== null && tokensOut !== null) {
				const cached = numberOf(totals.tokensCached);
				const cachedText = cached !== null && cached > 0 ? formatCompact(cached) : "";
				title += "\n" + t(cachedText === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
					in: formatCompact(tokensIn),
					out: formatCompact(tokensOut),
					...(cachedText === "" ? {} : { cached: cachedText })
				});
			}
			const cacheHit = formatRate(totals.cacheHitRate);
			if (cacheHit !== "") title += "\n" + t("window.tokens.cacheHit", { rate: cacheHit });
			const models = modelsSummaryText(meta.models);
			if (models !== "") title += "\n" + models;
			const monthly = meta.monthly && typeof meta.monthly === "object" ? meta.monthly : null;
			const remaining = monthly !== null ? formatCreditValue(monthly.remaining) : "";
			const cap = monthly !== null ? formatCreditValue(monthly.cap) : "";
			if (remaining !== "" && cap !== "") {
				title += "\n" + t("window.credits.remaining", { remaining, cap });
			}
			const requests = numberOf(totals.requests);
			if (requests !== null) {
				const successRate = formatRate(totals.successRate);
				title += "\n" + (successRate === ""
					? t("window.tokens.requests", { requests: formatCompact(requests) })
					: t("window.totals.text", { requests: formatCompact(requests), rate: successRate }));
			}
		}
		return title;
	}

	/** Tooltip for a used/cap metric: absolute remainder and MCP tool split. */
	function usageMetricTitle(window, usageText) {
		if (usageText === "") return "";
		const baseKey = window.key === "copilot-budget" ? "window.copilot-budget" : window.unit === "credits"
			? "window.credits.title"
			: window.unit === "requests" ? "window.requests.title" : window.key === "mcp" ? "window.calls.title" : "window.usage.title";
		const base = t(baseKey) + ": " + usageText;
		const extras = [];
		if (["credits", "requests"].includes(window.unit)) {
			const remaining = formatCreditValue(window.remaining);
			if (remaining !== "") extras.push(t("window.credits.left", { remaining }));
		}
		if (Array.isArray(window.details)) {
			for (const entry of window.details.slice(0, 4)) {
				if (!entry || typeof entry.name !== "string" || entry.name === "") continue;
				extras.push(t("window.mcp.detail", { name: entry.name, usage: formatCompact(entry.usage) }));
			}
		}
		return extras.length === 0 ? base : base + "\n" + extras.join("\n");
	}

	// ── GLM usage stats ───────────────────────────────────────────────
	function glmStatsTokenText(meta) {
		const usage = meta && typeof meta === "object" && meta.usage && typeof meta.usage === "object" ? meta.usage : null;
		if (usage === null) return "";
		const total = numberOf(usage.totalTokens);
		return total !== null && total > 0 ? formatCompact(total) : "";
	}

	function glmStatsTip(meta) {
		const usage = meta && typeof meta === "object" && meta.usage && typeof meta.usage === "object" ? meta.usage : null;
		if (usage === null) return "";
		const tokenText = glmStatsTokenText(meta);
		if (tokenText === "") return "";
		const days = numberOf(usage.rangeDays) ?? 7;
		// The stats cover the running subscription period; the seven-day wording
		// only survives when the subscription could not be read.
		const rangeStart = typeof usage.rangeStart === "string" ? usage.rangeStart : "";
		const rangeEnd = typeof usage.rangeEnd === "string" ? usage.rangeEnd : "";
		const partial = usage.periodPartial === true;
		const rangeText = rangeStart !== "" && rangeEnd !== ""
			? t(partial ? "glm.stats.periodPartial" : "glm.stats.period", partial ? { days } : { start: rangeStart, end: rangeEnd })
			: t("glm.stats.range", { days });
		const lines = [rangeText];
		lines.push(t("window.tokens.title") + ": " + tokenText);
		const totals = usage.totals && typeof usage.totals === "object" ? usage.totals : null;
		const tokensIn = totals ? numberOf(totals.tokensIn) : null;
		const tokensOut = totals ? numberOf(totals.tokensOut) : null;
		if (tokensIn !== null && tokensOut !== null) {
			const cached = numberOf(totals.tokensCached);
			const cachedText = cached !== null && cached > 0 ? formatCompact(cached) : "";
			lines.push(t(cachedText === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
				in: formatCompact(tokensIn),
				out: formatCompact(tokensOut),
				...(cachedText === "" ? {} : { cached: cachedText })
			}));
		}
		const cacheHit = formatRate(usage.cacheHitRate);
		if (cacheHit !== "") lines.push(t("window.tokens.cacheHit", { rate: cacheHit }));
		const offPeak = formatRate(usage.offPeakUsageRate);
		if (offPeak !== "") lines.push(t("glm.stats.offPeakDetail", { rate: offPeak }));
		const models = modelsSummaryText(usage.models);
		if (models !== "") lines.push(models);
		return lines.join("\n");
	}

	// ── plan, account, region and balance labels ──────────────────────
	function accountNameOf(provider) {
		const account = provider && provider.account;
		const name = account && (account.name || account.id || account.ref);
		return typeof name === "string" ? name.trim() : "";
	}

	function planNameOf(provider) {
		const plan = provider && provider.plan;
		if (typeof plan === "string") return plan.trim();
		if (plan && typeof plan === "object") {
			const name = plan.name || plan.label || plan.tier || plan.plan;
			if (typeof name === "string") return name.trim();
		}
		return "";
	}

	/** Plan badge tooltip: raw plan name plus subscription product/cycle/renewal. */
	function planTooltip(provider, planName) {
		const subscription = provider && provider.meta && typeof provider.meta === "object"
			&& provider.meta.subscription && typeof provider.meta.subscription === "object"
			? provider.meta.subscription
			: null;
		if (subscription === null) return planName;
		const parts = [];
		if (typeof subscription.productName === "string" && subscription.productName.trim() !== "") {
			parts.push(subscription.productName.trim());
		}
		const cycle = typeof subscription.billingCycle === "string" ? subscription.billingCycle.trim().toLowerCase() : "";
		if (cycle === "monthly") parts.push(t("plan.monthly"));
		else if (cycle === "yearly" || cycle === "annual") parts.push(t("plan.yearly"));
		else if (cycle !== "") parts.push(cycle);
		if (typeof subscription.nextRenewTime === "string" && subscription.nextRenewTime.length >= 10) {
			parts.push(t("plan.renews", { date: subscription.nextRenewTime.slice(0, 10) }));
		}
		return parts.length === 0 ? planName : planName + " · " + parts.join(" · ");
	}

	/**
	 * The vendors that sell one plan on two hosts and the short name their
	 * version tooltip starts with.
	 */
	const REGION_PROVIDER_LABELS = { glm: "GLM", kimi: "Kimi", minimax: "MiniMax" };
	/** The version kinds each vendor's adapter may report in `meta.regionKind`. */
	const REGION_PROVIDER_KINDS = {
		glm: ["zai", "bigmodel", "custom"],
		kimi: ["intl", "cn", "custom"],
		minimax: ["intl", "cn", "custom"]
	};

	/** Plan version the card answered from ("zai" | "bigmodel" | "cn" | "intl" | "custom" | ""), "" for a single-host provider. */
	function providerRegionKind(provider) {
		if (!provider || !Object.prototype.hasOwnProperty.call(REGION_PROVIDER_LABELS, provider.id)) return "";
		const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
		// Only this vendor's own kinds: another vendor's version never reaches the card.
		if (REGION_PROVIDER_KINDS[provider.id].indexOf(meta.regionKind) >= 0) return meta.regionKind;
		if (provider.id !== "glm") return "";
		const base = typeof meta.region === "string" ? meta.region.replace(/\/+$/, "") : "";
		if (base === "https://api.z.ai") return "zai";
		if (base === "https://open.bigmodel.cn") return "bigmodel";
		return base === "" ? "" : "custom";
	}

	function providerRegionBase(provider) {
		const meta = provider && provider.meta && typeof provider.meta === "object" ? provider.meta : {};
		return typeof meta.region === "string" ? meta.region : "";
	}

	function providerRegionLabel(provider) {
		const kind = providerRegionKind(provider);
		if (kind === "") return "";
		const region = t("region." + kind);
		const base = providerRegionBase(provider);
		if (base === "") return region;
		return t("widget.region.title", { provider: REGION_PROVIDER_LABELS[provider.id], region, base });
	}

	function balanceTextOf(balance) {
		return balance && numberOf(balance.amount) !== null ? formatMoney(balance.amount, balance.currency) : "";
	}

	// Wallet APIs may omit individual components. Do not invent a zero for
	// an unavailable field, or count credit and frozen funds as cash.
	function walletBreakdown(balance) {
		const details = balance.details || {};
		return ["toppedUp", "granted", "frozen", "creditAvailable", "creditLimit"]
			.filter(name => Number.isFinite(details[name]))
			.map(name => t("balance.wallet." + name, { amount: formatMoney(details[name], balance.currency) }))
			.join(" · ");
	}

	function balanceTitleOf(provider, balance, delta) {
		const text = balanceTextOf(balance);
		if (delta) {
			return t("balance.delta.title", {
				from: formatMoney(delta.from, delta.currency),
				to: formatMoney(delta.to, delta.currency)
			});
		}
		const parts = balance && balance.details && typeof balance.details === "object" ? balance.details : null;
		const details = /^(xiaomi|moonshot|minimax|glm)(?:_|:|$)/.test(provider?.id) ? walletBreakdown(balance)
			: parts !== null && numberOf(parts.purchased) !== null
			? t("balance.details.extra", {
				purchased: formatMoney(parts.purchased, balance.currency),
				free: formatMoney(numberOf(parts.free) ?? 0, balance.currency)
			})
			: parts !== null && (numberOf(parts.toppedUp) !== null || numberOf(parts.granted) !== null)
				? t("balance.deepseek.split", {
					toppedUp: formatMoney(numberOf(parts.toppedUp) ?? 0, balance.currency),
					granted: formatMoney(numberOf(parts.granted) ?? 0, balance.currency)
				})
				: "";
		const source = balance && typeof balance.source === "string" ? balance.source : "";
		const titleKey = provider && (provider.id === "deepseek" || provider.meta?.balanceOnly) ? "balance.deepseek.title" : "balance.title";
		return t(titleKey, { amount: text, source }) + (details === "" ? "" : " · " + details);
	}

	/** Snapshot the current balances keyed by provider id. */
	function balancesFromProviders(providers) {
		const out = {};
		for (const provider of providers || []) {
			const balance = provider && provider.balance;
			if (!balance || numberOf(balance.amount) === null) continue;
			out[provider.id] = {
				amount: balance.amount,
				currency: typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD"
			};
		}
		return out;
	}

	/** Compare two balance snapshots and return only providers whose balance changed. */
	function balanceDeltasBetween(previous, providers) {
		const out = {};
		for (const provider of providers || []) {
			const balance = provider && provider.balance;
			const before = previous && previous[provider.id];
			if (!balance || numberOf(balance.amount) === null) continue;
			if (!before || numberOf(before.amount) === null) continue;
			const currency = typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD";
			if (currency !== before.currency) continue;
			const amount = Math.round((balance.amount - before.amount) * 100) / 100;
			if (Math.abs(amount) < 0.005) continue;
			out[provider.id] = { amount, currency, from: before.amount, to: balance.amount };
		}
		return out;
	}

	// ── collapse state ────────────────────────────────────────────────
	const COLLAPSED_KEY = "dsh-provider-usage.desktop.collapsed";

	function collapsedProviders() {
		if (state.collapsed !== null) return state.collapsed;
		const set = new Set();
		try {
			if (typeof localStorage !== "undefined" && localStorage !== null) {
				const raw = localStorage.getItem(COLLAPSED_KEY);
				const list = raw ? JSON.parse(raw) : [];
				if (Array.isArray(list)) {
					for (const id of list) {
						if (typeof id === "string" && Object.prototype.hasOwnProperty.call(PROVIDER_INDEX, id)) set.add(id);
					}
				}
			}
		} catch (error) {
			// A disabled or full storage loses only the remembered state.
		}
		state.collapsed = set;
		return set;
	}

	function storeCollapsedProviders(set) {
		state.collapsed = set;
		try {
			if (typeof localStorage !== "undefined" && localStorage !== null) {
				localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...set]));
			}
		} catch (error) {
			// Remembering the fold is a convenience, not a requirement.
		}
	}

	function toggleProviderCollapsed(id) {
		const next = new Set(collapsedProviders());
		if (next.has(id)) next.delete(id);
		else next.add(id);
		storeCollapsedProviders(next);
		return next.has(id);
	}
