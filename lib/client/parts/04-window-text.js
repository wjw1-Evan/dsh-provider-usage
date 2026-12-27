		// ── data helpers ──────────────────────────────────────────────────

		/** Fraction of the window ALREADY elapsed, derived from its reset time. */
		function timeElapsedFraction(resetsAt, windowMs) {
			if (!resetsAt) return null;
			const span = Number(windowMs);
			if (!Number.isFinite(span) || span <= 0) return null;
			const reset = new Date(resetsAt).getTime();
			if (!Number.isFinite(reset)) return null;
			const elapsed = (span - (reset - Date.now())) / span;
			if (!Number.isFinite(elapsed)) return null;
			return Math.max(0, Math.min(1, elapsed));
		}

		/** Span text of a duration: minutes, then hours + minutes, then days + hours. */
		function spanText(ms, t) {
			const mins = Math.floor(ms / 60000);
			if (mins < 60) return t("time.minutes", { n: mins });
			const hours = Math.floor(mins / 60);
			if (hours < 24) return t("time.hours", { n: hours, m: mins % 60 });
			return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
		}

		/** Short human relative time until `iso`, localized. */
		function timeUntil(iso, t) {
			const target = new Date(iso).getTime();
			if (!Number.isFinite(target)) return "";
			const diff = target - Date.now();
			// A minute or less (including an already-past reset) reads as "resets
			// soon": "0m" would look like a broken countdown.
			if (diff < 60_000) return t("time.soon");
			return spanText(diff, t);
		}

		/**
		 * Countdown until a reset card is spent automatically. It never borrows
		 * the windows' "resets soon": a card inside its last minute is still a
		 * card about to be spent, so it reads as one minute.
		 */
		function cardCountdown(expireAt, t) {
			if (typeof expireAt !== "number" || !Number.isFinite(expireAt)) return "";
			return spanText(Math.max(60_000, expireAt - Date.now()), t);
		}

		/**
		 * Right-hand text of one quota row. A window that ran out still has a
		 * countdown worth showing, so the remaining time wins over the status
		 * label; that label moves into the hover title (`timeSlotTitle`)
		 * instead. The label only fills the slot when the vendor sent no reset
		 * time.
		 */
		function timeSlotText(t, window) {
			const countdown = window.resetsAt ? timeUntil(window.resetsAt, t) : "";
			if (countdown !== "") return countdown;
			if (typeof window.status === "string" && window.status !== "" && window.status !== "ok") {
				return statusText(t, window.status);
			}
			return typeof window.hintKey === "string" && WINDOW_KEY.test(window.hintKey) ? t(window.hintKey) : "";
		}

		/** Hover title: the absolute reset time plus the state the slot no longer shows. */
		function timeSlotTitle(t, window) {
			const parts = [];
			if (window.resetsAt) {
				const at = new Date(window.resetsAt).getTime();
				if (Number.isFinite(at)) parts.push(t("time.resetsAt", { time: localStamp(at, unitLocaleOf(t), "full") }));
			}
			if (typeof window.status === "string" && window.status !== "" && window.status !== "ok") {
				parts.push(statusText(t, window.status));
			}
			return parts.length === 0 ? undefined : parts.join(" · ");
		}

		/**
		 * The projected exhaustion date for a window ("" when there is none).
		 * OpenCode GO ships per-window projections (`meta.projections`);
		 * Command Code's legacy single monthly projection is still honored.
		 */
		function windowProjectionText(t, window, meta) {
			if (!meta || typeof meta !== "object") return "";
			const perWindow = meta.projections && typeof meta.projections === "object"
				? meta.projections[window.key]
				: null;
			const legacy = window.key === "monthly" && meta.projection && typeof meta.projection === "object"
				? meta.projection
				: null;
			const projection = perWindow ?? legacy;
			const days = projection && typeof projection.runsOutInDays === "number" && Number.isFinite(projection.runsOutInDays)
				? projection.runsOutInDays
				: null;
			if (days === null || days <= 0) return "";
			const when = new Date(Date.now() + days * 864e5);
			return t("window.projection.short", { date: localStamp(when, unitLocaleOf(t), "date") });
		}

		/** UTC date (`YYYY-MM-DD`) from an ISO timestamp; "" when invalid. */
		function periodDay(value) {
			if (typeof value !== "string") return "";
			const at = Date.parse(value);
			return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : "";
		}

		/**
		 * Credit amount with enough precision for small fractional usage
		 * (Command Code's 5-hour window can sit at 0.012 credits, which the
		 * token formatter would round to "0").
		 */
		function formatCreditValue(value) {
			if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
			if (value === 0) return "0";
			if (value >= 1000) return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
			if (value >= 10) return String(Math.round(value * 10) / 10);
			if (value >= 1) return String(Math.round(value * 100) / 100);
			return String(Math.round(value * 1000) / 1000);
		}

		/**
		 * Top two models as "model share%" entries. The label goes on the first
		 * line and further models get their own line, so a narrow popover never
		 * splits "GLM-5.3-Flash 33.5%" across two lines.
		 */
		function modelsSummaryText(t, models) {
			const list = Array.isArray(models) ? models : [];
			const parts = [];
			for (const entry of list.slice(0, 2)) {
				if (!entry || typeof entry.model !== "string" || entry.model === "") continue;
				const share = Number.isFinite(entry.share) ? formatPercent(entry.share) + "%" : "";
				parts.push(share === "" ? entry.model : entry.model + " " + share);
			}
			if (parts.length === 0) return "";
			return t("window.models.text", { models: parts[0] })
				+ (parts.length > 1 ? "\n" + parts.slice(1).join("\n") : "");
		}

		/**
		 * The token span's hover title: metric name plus the full count, and on
		 * the monthly row the billing period, source workspace, in/out/cache
		 * split, cache hit rate, top models, remaining plan credits and request
		 * totals — each only when its provider reports it.
		 */
		function monthlyTokensTitle(t, window, meta, tokensText) {
			let title = t("window.tokens.title") + ": " + tokensText;
			if (window.key !== "monthly" || !meta || typeof meta !== "object") return title;
			const units = unitLocaleOf(t);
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
				if (Number.isFinite(totals.tokensIn) && Number.isFinite(totals.tokensOut)) {
					const cached = Number.isFinite(totals.tokensCached) && totals.tokensCached > 0
						? formatCompact(totals.tokensCached, units)
						: "";
					title += "\n" + t(cached === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
						in: formatCompact(totals.tokensIn, units),
						out: formatCompact(totals.tokensOut, units),
						...(cached === "" ? {} : { cached })
					});
				}
				if (Number.isFinite(totals.cacheHitRate)) {
					title += "\n" + t("window.tokens.cacheHit", { rate: formatPercent(totals.cacheHitRate) });
				}
				const models = modelsSummaryText(t, meta.models);
				if (models !== "") title += "\n" + models;
				const monthly = meta.monthly && typeof meta.monthly === "object" ? meta.monthly : null;
				const remaining = monthly !== null && Number.isFinite(monthly.remaining) ? formatCreditValue(monthly.remaining) : "";
				const cap = monthly !== null && Number.isFinite(monthly.cap) ? formatCreditValue(monthly.cap) : "";
				if (remaining !== "" && cap !== "") {
					title += "\n" + t("window.credits.remaining", { remaining, cap });
				}
				if (Number.isFinite(totals.requests)) {
					if (Number.isFinite(totals.successRate)) {
						title += "\n" + t("window.totals.text", { requests: formatCompact(totals.requests, units), rate: formatPercent(totals.successRate) });
					} else {
						title += "\n" + t("window.tokens.requests", { requests: formatCompact(totals.requests, units) });
					}
				}
			}
			return title;
		}

		/**
		 * The non-token metric's hover title: the used/cap pair, plus the
		 * absolute remainder for credit windows and GLM's per-tool MCP split.
		 */
		function usageMetricTitle(t, window, usageText) {
			if (usageText === "") return "";
			const base = t(window.key === "copilot-budget" ? "window.copilot-budget" : window.unit === "credits" ? "window.credits.title" : window.unit === "requests" ? "window.requests.title" : window.key === "mcp" ? "window.calls.title" : "window.usage.title") + ": " + usageText;
			const extras = [];
			if (["credits", "requests"].includes(window.unit) && Number.isFinite(window.remaining)) {
				extras.push(t("window.credits.left", { remaining: formatCreditValue(window.remaining) }));
			}
			if (Array.isArray(window.details)) {
				for (const entry of window.details.slice(0, 4)) {
					if (!entry || typeof entry.name !== "string" || entry.name === "") continue;
					extras.push(t("window.mcp.detail", {
						name: entry.name,
						usage: formatCompact(entry.usage, unitLocaleOf(t))
					}));
				}
			}
			return extras.length === 0 ? base : base + "\n" + extras.join("\n");
		}

		/**
		 * GLM's usage summary: the visible line is only the total token count,
		 * worded like the monthly token rows of the other cards. The instant
		 * popover carries the subscription-period range, the input/output/cache
		 * split, the cache hit rate, the off-peak share and the top models.
		 */
