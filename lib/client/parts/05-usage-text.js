		function glmStatsLine(t, meta) {
			const usage = meta && typeof meta === "object" && meta.usage && typeof meta.usage === "object" ? meta.usage : null;
			if (usage === null) return null;
			const days = Number.isFinite(usage.rangeDays) ? usage.rangeDays : 7;
			const units = unitLocaleOf(t);
			// The rate text carries the digits only: every GLM stats string below
			// appends its own "%" (a value with "%" produced "98.5%%").
			const cache = Number.isFinite(usage.cacheHitRate) ? formatPercent(usage.cacheHitRate) : "";
			const offPeak = Number.isFinite(usage.offPeakUsageRate) ? formatPercent(usage.offPeakUsageRate) : "";
			const tokenText = Number.isFinite(usage.totalTokens) && usage.totalTokens > 0
				? formatCompact(usage.totalTokens, units)
				: "";
			// The card's first layer carries the token total alone, worded exactly
			// like the monthly token metric on the other cards ("Token: 1.2B").
			// The statistics range and the cache / off-peak rates stay in the
			// popover: they are context, not the headline.
			if (tokenText === "") return null;
			// The stats cover the running subscription period; the seven-day
			// wording only survives when the subscription could not be read.
			const rangeStart = typeof usage.rangeStart === "string" ? usage.rangeStart : "";
			const rangeEnd = typeof usage.rangeEnd === "string" ? usage.rangeEnd : "";
			const partial = usage.periodPartial === true;
			const rangeText = rangeStart !== "" && rangeEnd !== ""
				? t(partial ? "glm.stats.periodPartial" : "glm.stats.period", partial ? { days } : { start: rangeStart, end: rangeEnd })
				: t("glm.stats.range", { days });
			const lines = [rangeText];
			lines.push(t("window.tokens.title") + ": " + tokenText);
			const totals = usage.totals && typeof usage.totals === "object" ? usage.totals : null;
			if (totals !== null && Number.isFinite(totals.tokensIn) && Number.isFinite(totals.tokensOut)) {
				const cached = Number.isFinite(totals.tokensCached) && totals.tokensCached > 0
					? formatCompact(totals.tokensCached, units)
					: "";
				lines.push(t(cached === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
					in: formatCompact(totals.tokensIn, units),
					out: formatCompact(totals.tokensOut, units),
					...(cached === "" ? {} : { cached })
				}));
			}
			if (cache !== "") lines.push(t("window.tokens.cacheHit", { rate: cache }));
			if (offPeak !== "") lines.push(t("glm.stats.offPeakDetail", { rate: offPeak }));
			const models = modelsSummaryText(t, usage.models);
			if (models !== "") lines.push(models);
			return react_jsx_runtime.jsx(MetricTip, {
				className: "dpu-glm-stats",
				text: lines.join("\n"),
				children: t("widget.tokens.metric", { v: tokenText })
			}, "glm-stats");
		}

		/**
		 * Bottom token summary for OpenCode GO and Command Code. GLM keeps its
		 * usage summary (glmStatsLine); the others move their monthly token
		 * total here so the window rows only carry used/cap metrics.
		 */
		function providerTokenLine(t, provider) {
			if (!provider || provider.status !== "ok" || provider.id === "glm") return null;
			const windows = Array.isArray(provider.windows) ? provider.windows.filter((window) => {
				return window && Number.isFinite(window.tokensUsed);
			}) : [];
			if (windows.length === 0) return null;
			const window = windows.find((entry) => entry.key === "monthly") ?? windows[0];
			const tokensValue = formatCompact(window.tokensUsed, unitLocaleOf(t));
			if (tokensValue === "") return null;
			return react_jsx_runtime.jsx(MetricTip, {
				className: "dpu-glm-stats",
				text: monthlyTokensTitle(t, window, provider.meta, tokensValue),
				children: t("widget.tokens.metric", { v: tokensValue })
			}, "token-stats");
		}

		/**
		 * GLM's reset-card line: how many five-hour and weekly quota resets are
		 * still available on the account, with each card's expiry in the
		 * popover. The adapter already drops spent/expired cards and sorts them
		 * by expiry, so this only groups them; a team plan has no personal card
		 * inventory and therefore no line.
		 */
		function glmResetLine(t, meta) {
			const cards = meta && typeof meta === "object" && meta.resetCards && typeof meta.resetCards === "object"
				? meta.resetCards
				: null;
			if (cards === null) return null;
			const read = (list) => (Array.isArray(list) ? list : []).filter((card) => card !== null
				&& typeof card === "object"
				&& typeof card.expireTime === "string" && card.expireTime.length >= 10);
			const groups = [];
			const fiveHour = read(cards.fiveHour);
			if (fiveHour.length > 0) groups.push({ label: t("glm.reset.fiveHour"), cards: fiveHour });
			const week = read(cards.week);
			if (week.length > 0) groups.push({ label: t("glm.reset.week"), cards: week });
			if (groups.length === 0) return null;
			// Keep the per-card lines in the same five-hour-then-weekly order as
			// the visible segments, and derive the earliest expiry across both.
			const all = [];
			for (const group of groups) {
				for (const card of group.cards) all.push({ label: group.label, card });
			}
			let earliest = null;
			for (const entry of all) {
				if (earliest === null || entry.card.expireTime < earliest) earliest = entry.card.expireTime;
			}
			const visible = groups.map((group) => t("glm.reset.count", { type: group.label, count: group.cards.length }));
			visible.push(t("glm.reset.expires", { date: earliest.slice(0, 10) }));
			const lines = [t("glm.reset.title")];
			for (const entry of all) {
				const grantType = typeof entry.card.grantType === "string" ? entry.card.grantType.trim() : "";
				lines.push(grantType === ""
					? t("glm.reset.cardPlain", { type: entry.label, expireTime: entry.card.expireTime })
					: t("glm.reset.card", { type: entry.label, grantType, expireTime: entry.card.expireTime }));
			}
			lines.push(t("glm.reset.note"));
			return react_jsx_runtime.jsx(MetricTip, {
				className: "dpu-glm-stats",
				text: lines.join("\n"),
				children: t("glm.reset.label") + " " + visible.join(" · ")
			}, "glm-resets");
		}

		/**
		 * Plan badge tooltip: the vendor's raw plan name, enriched with the
		 * subscription product, billing cycle and next renewal when the host
		 * carries them (GLM's `/api/biz/subscription/list`).
		 */
		function planBadgeTitle(t, provider, planName) {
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
			return parts.length === 0 ? planName : parts.join(" · ");
		}

		/**
		 * The status chip that follows a window's percentage, or "" for a healthy
		 * window. Keeping it next to the percentage leaves the remaining-time
		 * slot free for the countdown.
		 */
		function windowStatusText(t, window) {
			if (typeof window.status !== "string" || window.status === "" || window.status === "ok") return "";
			return statusText(t, window.status);
		}

		/** Tone class for the status chip (exceeded reads as an error, rate-limited as a warning). */
		function windowStatusClass(status) {
			if (status === "exceeded") return "dpu-window-status dpu-status-exceeded";
			if (status === "rate-limited") return "dpu-window-status dpu-status-rate-limited";
			return "dpu-window-status";
		}

		/** Local date+time for health expiry stamps; "" when invalid. */
		function formatDateTime(value) {
			const date = new Date(value);
			if (Number.isNaN(date.getTime())) return "";
			try {
				return date.toLocaleString([], { hour12: false });
			} catch (_error) {
				return date.toISOString();
			}
		}

		/** Compact local clock "HH:MM" for the 「更新于」 stamp; "" when invalid. */
		function formatClock(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
			try {
				return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			} catch (_error) {
				return "";
			}
		}

