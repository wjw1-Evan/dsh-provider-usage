		// ── defensive display helpers ─────────────────────────────────────
		function asText(value) {
			if (typeof value === "string") return value;
			if (value === null || value === undefined) return "";
			return String(value);
		}

		/**
		 * One-decimal display percentage; null/NaN renders as an em dash. A
		 * tiny but non-zero share (< 0.05%) would round to "0" and read as "no
		 * usage at all", so it renders as "<0.1" — the fill bar itself is
		 * sub-pixel at that size and would otherwise look absent.
		 */
		function formatPercent(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "—";
			const rounded = Math.round(value * 10) / 10;
			if (rounded === 0 && value > 0) return "<0.1";
			return String(rounded);
		}

		/** Full token count with thousands separators (locale independent); invalid renders "". */
		function formatTokens(value) {
			if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
			return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		}

		/**
		 * The number unit style follows the active dictionary: zh counts in
		 * 万/亿, en in K/M/B, and values below the smallest unit keep their
		 * full grouped digits.
		 */
		function unitLocaleOf(t) {
			return t("unit.locale") === "zh" ? "zh" : "en";
		}

		/** One-decimal scaled text with the trailing ".0" stripped. */
		function compactText(value, scale) {
			return (Math.round(value / scale * 10) / 10).toFixed(1).replace(/\.0$/, "");
		}

		/**
		 * Compact number with a unit ("19.8亿" / "2B"); "" for invalid input.
		 *
		 * The unit is picked from the ROUNDED value: 999,999 must read "1M",
		 * not "1000K". Each threshold is 0.9995 of the next unit, so a number
		 * that rounds up to 1000 of one unit is promoted instead of overflowing
		 * its scale.
		 */
		function formatCompact(value, unitLocale) {
			if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
			if (unitLocale === "zh") {
				if (value >= 999.5e9) return compactText(value, 1e12) + "万亿";
				if (value >= 9999.5e4) return compactText(value, 1e8) + "亿";
				if (value >= 9999.5) return compactText(value, 1e4) + "万";
			} else {
				if (value >= 999.5e9) return compactText(value, 1e12) + "T";
				if (value >= 999.5e6) return compactText(value, 1e9) + "B";
				if (value >= 999.5e3) return compactText(value, 1e6) + "M";
				if (value >= 999.5) return compactText(value, 1e3) + "K";
			}
			return formatTokens(value);
		}

		/**
		 * Compact "used / cap" pair for vendor-counted windows (GLM's monthly
		 * MCP tool limit); "" when either side is missing.
		 */
		function formatUsagePair(t, window) {
			const used = typeof window.used === "number" && Number.isFinite(window.used) && window.used >= 0 ? window.used : null;
			const cap = typeof window.cap === "number" && Number.isFinite(window.cap) && window.cap > 0 ? window.cap : null;
			if (used === null || cap === null) return "";
			if (window.unit === "credits") return formatCreditValue(used) + " / " + formatCreditValue(cap);
			const locale = unitLocaleOf(t);
			return formatCompact(used, locale) + " / " + formatCompact(cap, locale);
		}

		/** Symbols for the currencies the vendors report; other codes keep their ISO text. */
		const CURRENCY_SYMBOLS = { USD: "$", CNY: "¥", EUR: "€", GBP: "£", JPY: "¥" };

		/** Format a provider balance for the badge. */
		function formatMoney(balance) {
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			const amount = balance.amount.toFixed(2);
			// A malformed currency (object, number) must not render as "[object Object]".
			const currency = typeof balance.currency === "string" && balance.currency !== "" ? balance.currency : "USD";
			const symbol = Object.hasOwn(CURRENCY_SYMBOLS, currency) ? CURRENCY_SYMBOLS[currency] : "";
			return symbol === "" ? amount + " " + currency : symbol + amount;
		}

		/** Compact signed delta without the currency symbol, e.g. -0.1. */
		function formatDeltaShort(change) {
			if (!change || typeof change.amount !== "number" || !Number.isFinite(change.amount)) return "";
			const text = Math.abs(change.amount).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
			return (change.amount < 0 ? "-" : "+") + text;
		}

		/**
		 * Balance tone class (leading space included): at or below the critical
		 * threshold the chip turns red, at or below the low threshold amber,
		 * otherwise the usual green. Thresholds are in the currency unit and
		 * apply to USD and CNY plans alike — single-digit balances are exactly
		 * when "how much is left" starts to matter.
		 */
		// The host's low-balance thresholds (plugin settings). The defaults are
		// the host schema's own, so an older payload still paints.
		let balanceThresholds = { warn: 5, critical: 1 };

		/**
		 * Adopt the thresholds of a usage document: finite and non-negative,
		 * critical never above warn, anything malformed back to the default.
		 * @param {{ warn?: unknown, critical?: unknown } | null | undefined} thresholds
		 */
		function setBalanceThresholds(thresholds) {
			const read = (value, fallback) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);
			const warn = read(thresholds?.warn, 5);
			balanceThresholds = { warn, critical: Math.min(read(thresholds?.critical, 1), warn) };
		}

		function balanceTone(balance) {
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			if (balance.amount <= balanceThresholds.critical) return " dpu-critical";
			if (balance.amount <= balanceThresholds.warn) return " dpu-low";
			return "";
		}

		/** Animate a balance from its previous value to the refreshed value. */
	/** True when the user asked for reduced motion (the stylesheet's kill switch covers the CSS side). */
	function prefersReducedMotion() {
		try {
			return typeof window !== "undefined" && typeof window.matchMedia === "function"
				&& window.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
		} catch (_error) {
			return false;
		}
	}

	/**
	 * Animate a balance from its previous value to the refreshed value.
	 *
	 * The rolling digits are sight-only: they are hidden from assistive
	 * technology and a static copy of the final value is announced instead, so
	 * a screen reader never reads forty intermediate numbers. With reduced
	 * motion requested the value simply changes.
	 */
	function AnimatedBalance({ value, currency, delta }) {
		const from = delta && typeof delta.from === "number" ? delta.from : value;
		const [shown, setShown] = react.useState(from);
		const target = typeof value === "number" ? value : from;
		const animating = delta !== null && delta !== undefined && typeof delta.from === "number" && from !== target;
		const finalText = formatMoney({ amount: target, currency });
		// Hooks run unconditionally; the branches below only decide what to show.
		react.useEffect(() => {
			if (!animating) {
				setShown(target);
				return undefined;
			}
			if (prefersReducedMotion() || typeof window.requestAnimationFrame !== "function") {
				setShown(target);
				return undefined;
			}
			let raf = null;
			const started = typeof window.performance?.now === "function" ? window.performance.now() : Date.now();
			const duration = 650;
			const step = (now) => {
				const progress = Math.min(1, Math.max(0, (now - started) / duration));
				const eased = 1 - Math.pow(1 - progress, 3);
				setShown(from + (target - from) * eased);
				if (progress < 1) raf = window.requestAnimationFrame(step);
				else setShown(target);
			};
			raf = window.requestAnimationFrame(step);
			return () => { if (raf !== null) window.cancelAnimationFrame(raf); };
		}, [delta?.seq, value, currency, from]);
		if (!animating) return finalText;
		return react_jsx_runtime.jsx("span", { className: "dpu-balance-value", children: [
			react_jsx_runtime.jsx("span", { "aria-hidden": "true", children: formatMoney({ amount: shown, currency }) }, "roll"),
			react_jsx_runtime.jsx("span", { className: "dpu-sr-only", children: finalText }, "final")
		] }, "value");
	}

	/** Running id for tooltip elements, so a trigger can describe its popover. */
	let tipSeq = 0;

	/** How long a left popover stays, so the pointer can move into it. */
	const TIP_HOVER_CLOSE_MS = 150;

	/**
	 * Instant, click-pinnable tooltip shared by metric rows.
		 *
		 * The native `title` attribute waits about a second before it appears and
		 * cannot be pinned, which made the details feel unresponsive. This span
		 * opens its own popover immediately on hover/focus; clicking (or
		 * Enter/Space) pins it so touch and keyboard users can read the detail too.
		 * Escape or a click outside closes a pinned popover. The popover is
		 * fixed-position and clamped to the viewport, so the sidebar's scroll
		 * container cannot clip it.
		 */
	function InstantTip({ className, text, children, textClassName, maxWidth }) {
		const [hovered, setHovered] = react.useState(false);
		const [pinned, setPinned] = react.useState(false);
		const [place, setPlace] = react.useState(null);
		const triggerRef = react.useRef(null);
		const tipRef = react.useRef(null);
		const closeTimerRef = react.useRef(null);
		// Leaving the trigger does not close the popover at once: the pointer may
		// be on its way into it, where the detail can be selected and copied
		// (workspace and model names live there). Entering the popover cancels
		// the close; leaving it schedules another.
		const cancelClose = () => {
			if (closeTimerRef.current !== null) {
				window.clearTimeout(closeTimerRef.current);
				closeTimerRef.current = null;
			}
		};
		const scheduleClose = () => {
			cancelClose();
			closeTimerRef.current = window.setTimeout(() => {
				closeTimerRef.current = null;
				setHovered(false);
			}, TIP_HOVER_CLOSE_MS);
		};
		react.useEffect(() => cancelClose, []);
		// The open popover is described by its trigger (WAI-ARIA tooltip
		// pattern), so a screen reader reads the detail after the label.
		const tipIdRef = react.useRef(null);
		if (tipIdRef.current === null) tipIdRef.current = "dpu-tip-" + (++tipSeq);
		const open = (hovered || pinned) && typeof text === "string" && text.length > 0;
			const limit = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : 250;

			// Position the popover once it opens, preferring the space above the
			// trigger (the widget sits at the sidebar bottom) and following it on
			// scroll/resize.
			react.useEffect(() => {
				if (!open) return undefined;
				const placeTip = () => {
					const trigger = triggerRef.current;
					if (!trigger || typeof trigger.getBoundingClientRect !== "function") return;
					const rect = trigger.getBoundingClientRect();
					const viewportWidth = Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
					const viewportHeight = Number.isFinite(window.innerHeight) ? window.innerHeight : 768;
					const width = Math.max(0, Math.min(limit, viewportWidth - 16));
					const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
					const measured = tipRef.current && typeof tipRef.current.offsetHeight === "number"
						? tipRef.current.offsetHeight
						: 0;
					const height = measured > 0 ? measured : 72;
					const next = rect.top >= height + 16
						? { left, width, bottom: viewportHeight - rect.top + 6 }
						: { left, width, top: Math.max(8, Math.min(rect.bottom + 6, viewportHeight - height - 8)) };
					setPlace(previous => previous && previous.left === left && previous.width === width
						&& previous.top === next.top && previous.bottom === next.bottom ? previous : next);
				};
				placeTip();
				window.addEventListener("resize", placeTip);
				window.addEventListener("scroll", placeTip, true);
				return () => {
					window.removeEventListener("resize", placeTip);
					window.removeEventListener("scroll", placeTip, true);
				};
			}, [open, limit, text]);

			// A pinned popover survives mouse-out; Escape and an outside click
			// close it. Clicks inside the trigger toggle the pin itself.
			react.useEffect(() => {
				if (!pinned) return undefined;
				const onPointerDown = (event) => {
					const target = event.target;
					const trigger = triggerRef.current;
					const tip = tipRef.current;
					if (target && typeof target === "object") {
						if (trigger && typeof trigger.contains === "function" && trigger.contains(target)) return;
						if (tip && typeof tip.contains === "function" && tip.contains(target)) return;
					}
					setPinned(false);
				};
				const onKeyDown = (event) => {
					if (event.key === "Escape") {
						setPinned(false);
						setHovered(false);
					}
				};
				document.addEventListener("mousedown", onPointerDown);
				document.addEventListener("keydown", onKeyDown);
				return () => {
					document.removeEventListener("mousedown", onPointerDown);
					document.removeEventListener("keydown", onKeyDown);
				};
			}, [pinned]);

			return react_jsx_runtime.jsx("span", {
				ref: triggerRef,
				className,
				role: "button",
				tabIndex: 0,
				"aria-expanded": open,
				"aria-describedby": open ? tipIdRef.current : undefined,
				onMouseEnter: () => { cancelClose(); setHovered(true); },
				onMouseLeave: scheduleClose,
				onFocus: () => { cancelClose(); setHovered(true); },
				onBlur: () => { cancelClose(); setHovered(false); },
				onClick: () => setPinned((value) => !value),
				onKeyDown: (event) => {
					// Escape dismisses a hover/focus-opened popover too: the
					// document listener below only exists while it is pinned.
					if (event.key === "Escape" && open) {
						event.preventDefault();
						setPinned(false);
						setHovered(false);
						return;
					}
					if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
						event.preventDefault();
						setPinned((value) => !value);
					}
				},
				children: [
					react_jsx_runtime.jsx("span", { className: textClassName, children }),
				open ? react_jsx_runtime.jsx("span", {
					ref: tipRef,
					id: tipIdRef.current,
					className: "dpu-tip",
						role: "tooltip",
						style: place === null ? { visibility: "hidden" } : place,
						onMouseEnter: cancelClose,
						onMouseLeave: scheduleClose,
						children: text
					}) : null
				]
			});
		}

		/** Token/credit metric with an instant breakdown tooltip. */
		function MetricTip({ className, text, children }) {
			return InstantTip({ className, text, children, textClassName: "dpu-row-tokens-text", maxWidth: 250 });
		}
