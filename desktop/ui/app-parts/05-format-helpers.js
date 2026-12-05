	function timeFormatter() {
		return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
	}

	function formatUpdated(iso) {
		if (!iso) return "—";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "—";
		return timeFormatter().format(date);
	}

	function resetLabel(iso) {
		if (!iso) return "";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "";
		const diff = date.getTime() - Date.now();
		if (diff <= 0) return t("window.resetsSoon");
		if (diff < 3600000) {
			return t("window.resetsIn", { time: t("time.minutes", { n: Math.max(1, Math.ceil(diff / 60000)) }) });
		}
		const sameDay = date.toDateString() === new Date().toDateString();
		const options = sameDay
			? { hour: "2-digit", minute: "2-digit" }
			: { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };
		return t("window.resetsAt", { time: new Intl.DateTimeFormat(locale, options).format(date) });
	}

	// Fraction of a quota window still left if the quota were spent evenly.
	// At the start of a window this is 1; at reset it is 0, so the expected bar
	// shows the remaining share rather than the consumed share.
	function expectedRemainingFraction(window) {
		const resetsAt = window && window.resetsAt ? new Date(window.resetsAt).getTime() : NaN;
		const windowMs = numberOf(window && window.windowMs);
		if (!Number.isFinite(resetsAt) || windowMs === null || windowMs <= 0) return null;
		const elapsed = (windowMs - (resetsAt - Date.now())) / windowMs;
		return Number.isFinite(elapsed) ? Math.max(0, Math.min(1, 1 - elapsed)) : null;
	}

	function expectedTitle(remaining) {
		const remainingPct = Math.round(remaining * 100);
		return t("window.expected.title", {
			elapsed: 100 - remainingPct,
			remaining: remainingPct
		});
	}

	function numberOf(value) {
		if (value === null || value === undefined || value === "") return null;
		const number = Number(value);
		return Number.isFinite(number) ? number : null;
	}

	function formatPercent(percent) {
		const value = numberOf(percent);
		if (value === null) return t("window.noData");
		if (value > 0 && value < 1) return "<1%";
		return Math.round(value) + "%";
	}

	function formatMoney(amount, currency) {
		const value = numberOf(amount);
		if (value === null) return "—";
		const code = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
		try {
			return new Intl.NumberFormat(locale, {
				style: "currency",
				currency: code,
				currencyDisplay: "narrowSymbol",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2
			}).format(value);
		} catch (error) {
			return value.toFixed(2) + " " + code;
		}
	}

	function formatDuration(ms) {
		const seconds = Math.round(Number(ms) / 1000);
		if (!Number.isFinite(seconds) || seconds <= 0) return t("cache.off");
		if (seconds < 60) return t("duration.seconds", { n: seconds });
		return t("duration.minutes", { n: Math.round(seconds / 60) });
	}

	function refreshInterval() {
		const value = Number(state.config && state.config.refreshMs);
		if (!Number.isFinite(value)) return DEFAULT_REFRESH_MS;
		return Math.min(1800000, Math.max(15000, value));
	}

