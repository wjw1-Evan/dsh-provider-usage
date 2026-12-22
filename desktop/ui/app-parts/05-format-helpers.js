	// Keep the cached formatters local to the current panel language.
	let formatLocale;
	const formats = new Map();
	function panelFormatter(key, create) {
		if (formatLocale !== locale) {
			formats.clear();
			formatLocale = locale;
		}
		if (!formats.has(key)) {
			// Currency codes come from the upstream account.
			if (formats.size >= 16) formats.clear();
			formats.set(key, create());
		}
		return formats.get(key);
	}

	function formatUpdated(iso) {
		if (!iso) return "—";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "—";
		return panelFormatter("clock", () => new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" })).format(date);
	}

	/**
	 * Countdown to a window reset, worded like the DSH widget: minutes under an
	 * hour, then hours + minutes, then days + hours. The absolute reset time
	 * stays in the hover title so the shorter text loses no information.
	 */
	function resetLabel(iso) {
		if (!iso) return "";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "";
		const diff = date.getTime() - Date.now();
		if (diff < 60000) return t("time.soon");
		return durationLabel(Math.floor(diff / 60000));
	}

	function durationLabel(minutes) {
		if (minutes < 60) return t("time.minutes", { n: minutes });
		const hours = Math.floor(minutes / 60);
		if (hours < 24) return t("time.hours", { n: hours, m: minutes % 60 });
		return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
	}

	/**
	 * Countdown until a reset card is spent automatically. Unlike `resetLabel`
	 * it never falls back to 「即将重置」: a card inside its last minute is
	 * still a card about to be used, so it reads as one minute. "" when the
	 * moment is unknown.
	 */
	function cardCountdown(expireAt) {
		const at = numberOf(expireAt);
		if (at === null) return "";
		return durationLabel(Math.floor(Math.max(60000, at - Date.now()) / 60000));
	}

	function resetTitle(iso) {
		if (!iso) return "";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "";
		try {
			return t("time.resetsAt", { time: date.toLocaleString(locale) });
		} catch (error) {
			return date.toISOString();
		}
	}

	/** Local date+time for the reset-card journal stamps; "" when invalid. */
	function formatDateTime(value) {
		const at = numberOf(value);
		if (at === null) return "";
		try {
			return new Date(at).toLocaleString(locale, { hour12: false });
		} catch (error) {
			return new Date(at).toISOString();
		}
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
		if (value > 0 && value < 0.05) return "<0.1%";
		// One decimal, with a trailing ".0" stripped: 39.6% like the DSH widget,
		// not a rounded 40% that hides a small change.
		return String(Math.round(value * 10) / 10) + "%";
	}

	/** Rate text without the "%" sign (the calling template appends it). */
	function formatRate(rate) {
		const value = numberOf(rate);
		if (value === null) return "";
		if (value > 0 && value < 0.05) return "<0.1";
		return String(Math.round(value * 10) / 10);
	}

	/** zh counts in 万/亿; en counts in K/M/B. */
	function unitLocale() {
		return lang === "zh" ? "zh" : "en";
	}

	/** Full count with thousands separators. */
	function formatTokens(value) {
		const number = numberOf(value);
		if (number === null || number < 0) return "";
		return String(Math.round(number)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
	}

	function compactText(value, scale) {
		return (Math.round(value / scale * 10) / 10).toFixed(1).replace(/\.0$/, "");
	}

	/** Compact number with a unit ("19.8亿" / "2B"); "" for invalid input. */
	function formatCompact(value) {
		const number = numberOf(value);
		if (number === null || number < 0) return "";
		if (unitLocale() === "zh") {
			if (number >= 999.5e9) return compactText(number, 1e12) + "万亿";
			if (number >= 9999.5e4) return compactText(number, 1e8) + "亿";
			if (number >= 9999.5) return compactText(number, 1e4) + "万";
		} else {
			if (number >= 999.5e9) return compactText(number, 1e12) + "T";
			if (number >= 999.5e6) return compactText(number, 1e9) + "B";
			if (number >= 999.5e3) return compactText(number, 1e6) + "M";
			if (number >= 999.5) return compactText(number, 1e3) + "K";
		}
		return formatTokens(number);
	}

	/** Credit amount with enough precision for small fractional usage. */
	function formatCreditValue(value) {
		const number = numberOf(value);
		if (number === null || number < 0) return "";
		if (number === 0) return "0";
		if (number >= 1000) return formatTokens(number);
		if (number >= 10) return String(Math.round(number * 10) / 10);
		if (number >= 1) return String(Math.round(number * 100) / 100);
		return String(Math.round(number * 1000) / 1000);
	}

	/** Compact "used / cap" pair for credit and tool-call windows. */
	function formatUsagePair(window) {
		const used = numberOf(window && window.used);
		const cap = numberOf(window && window.cap);
		if (used === null || used < 0 || cap === null || cap <= 0) return "";
		if (window.unit === "credits") return formatCreditValue(used) + " / " + formatCreditValue(cap);
		return formatCompact(used) + " / " + formatCompact(cap);
	}

	/** Compact signed delta without a currency symbol, e.g. -0.1. */
	function formatDeltaShort(change) {
		if (!change || numberOf(change.amount) === null) return "";
		const amount = Math.abs(change.amount) < 0.005 ? 0 : change.amount;
		const text = Math.abs(amount).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
		return (amount < 0 ? "-" : "+") + text;
	}

	/**
	 * Balance tone: at or below the critical threshold reads as critical (red),
	 * at or below the warn threshold as low (amber), otherwise the normal green.
	 * The thresholds are settings (desktop.json), in the currency unit; the
	 * defaults are the historic fixed 5 / 1.
	 */
	function balanceTone(balance) {
		const amount = balance ? numberOf(balance.amount) : null;
		if (amount === null) return "";
		const config = state.config && typeof state.config === "object" ? state.config : {};
		const warn = numberOf(config.lowBalanceWarn) ?? 5;
		const critical = Math.min(numberOf(config.lowBalanceCritical) ?? 1, warn);
		if (amount <= critical) return "is-critical";
		if (amount <= warn) return "is-low";
		return "";
	}

	function formatMoney(amount, currency) {
		const value = numberOf(amount);
		if (value === null) return "—";
		const code = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
		try {
			return panelFormatter(code, () => new Intl.NumberFormat(locale, {
				style: "currency",
				currency: code,
				currencyDisplay: "narrowSymbol",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2
			})).format(value);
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

