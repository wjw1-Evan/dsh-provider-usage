		// ── peak hours (GLM, Command Code/DeepSeek, OpenCode GO/DeepSeek) ─
		//
		// These vendors schedule their weekdays in Beijing time, so the clock is a
		// fixed +8h shift rather than the host's local zone or Intl data: the same
		// card then agrees with the vendor's page on every machine. GLM counts one
		// peak window per workday; Command Code passes DeepSeek's two windows on
		// (half price outside them, including the whole weekend), and OpenCode GO
		// takes the same two windows for its DeepSeek models (off-peak price is the
		// listed one, peak doubles it). The quota APIs report single percentages
		// with no peak split, so these hints never alter the numbers — they only
		// say which hours the vendor treats as peak.
		const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
		const GLM_PEAK_WINDOWS = [[14 * 60, 18 * 60]];
		const COMMAND_CODE_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
		// OpenCode GO only prices DeepSeek on this schedule (V4.1 Flash and V4 Pro
		// carry the catalog's ×2 multiplier); every other Go model is flat.
		const OPENCODE_GO_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];

		/** True when a weekday index (Sunday = 0, may exceed 6) is Monday–Friday. */
		function isWorkday(index) {
			const day = ((index % 7) + 7) % 7;
			return day >= 1 && day <= 5;
		}

		/**
		 * The peak state at `nowMs` plus how long until the next state change.
		 * `windows` are [start, end) minute ranges of the Beijing day; every
		 * schedule starts and ends on a weekday, so the UTC and Beijing weekdays
		 * agree for all peak instants.
		 * @param {number} nowMs
		 * @param {number[][]} windows
		 * @returns {{ peak: boolean, untilNextChangeMs: number }}
		 */
		function peakState(nowMs, windows) {
			const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
			const beijing = new Date(at + BEIJING_OFFSET_MS);
			const weekday = beijing.getUTCDay(); // 0 = Sunday
			const minuteOfDay = beijing.getUTCHours() * 60 + beijing.getUTCMinutes() + beijing.getUTCSeconds() / 60;
			if (isWorkday(weekday)) {
				for (const [start, end] of windows) {
					if (minuteOfDay >= start && minuteOfDay < end) {
						return { peak: true, untilNextChangeMs: Math.max(0, (end - minuteOfDay) * 60000) };
					}
				}
			}
			// The nearest window start: later today, or on the next workday.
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

		/** The GLM Code Plan peak state (workdays 14:00–18:00 Beijing). */
		function glmPeakInfo(nowMs) {
			return peakState(nowMs, GLM_PEAK_WINDOWS);
		}

		/** The Command Code DeepSeek peak state (workdays 09:00–12:00 and 14:00–18:00 Beijing). */
		function commandCodePeakInfo(nowMs) {
			return peakState(nowMs, COMMAND_CODE_PEAK_WINDOWS);
		}

		/** The OpenCode GO DeepSeek peak state (workdays 09:00–12:00 and 14:00–18:00 Beijing). */
		function opencodeGoPeakInfo(nowMs) {
			return peakState(nowMs, OPENCODE_GO_PEAK_WINDOWS);
		}

		/** "HH:MM" on the Beijing clock, whatever the host's local zone is. */
		function beijingClock(nowMs) {
			const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
			const beijing = new Date(at + BEIJING_OFFSET_MS);
			const pad = (value) => String(value).padStart(2, "0");
			return pad(beijing.getUTCHours()) + ":" + pad(beijing.getUTCMinutes());
		}

		/**
		 * Relative time for the peak tooltip, reusing the quota rows' countdown
		 * wording ("2小时30分" / "3d4h"). Rounds up, so an imminent change never
		 * reads as "0m".
		 */
		function peakSpan(t, ms) {
			const minutes = Math.max(1, Math.ceil((Number.isFinite(ms) ? ms : 0) / 60000));
			if (minutes < 60) return t("time.minutes", { n: minutes });
			const hours = Math.floor(minutes / 60);
			if (hours < 24) return t("time.hours", { n: hours, m: minutes % 60 });
			return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
		}

		/** Where each provider's peak hint comes from. */
		const PEAK_HINTS = {
			glm: { windows: GLM_PEAK_WINDOWS, windowKey: "peak.glm.window", titleKey: "peak.glm.title" },
			"command-code": { windows: COMMAND_CODE_PEAK_WINDOWS, windowKey: "peak.cc.window", titleKey: "peak.cc.title" },
			"opencode-go": { windows: OPENCODE_GO_PEAK_WINDOWS, windowKey: "peak.go.window", titleKey: "peak.go.title" }
		};

		/**
		 * One provider's peak-hours footer: the window in plain words, a chip for
		 * the live state, and a tooltip carrying the Beijing clock plus the time
		 * until the next switch. Shared by the widget and the settings page's
		 * live-usage inset so both tell the same story.
		 */
		function peakHint(t, nowMs, spec) {
			const info = peakState(nowMs, spec.windows);
			const state = t(info.peak ? "peak.ends" : "peak.starts", { time: peakSpan(t, info.untilNextChangeMs) });
			const title = t(spec.titleKey, {
				window: t(spec.windowKey),
				clock: beijingClock(nowMs),
				state
			});
			return react_jsx_runtime.jsx("div", {
				className: "dpu-peak",
				title,
				children: [
					react_jsx_runtime.jsx("span", {
						className: "dpu-peak-chip" + (info.peak ? " dpu-peak-now" : ""),
						children: t(info.peak ? "peak.now" : "peak.off")
					}),
					react_jsx_runtime.jsx("span", { className: "dpu-peak-window", children: t(spec.windowKey) })
				]
			});
		}

		/**
		 * True when the console's model summary names a DeepSeek model, or when
		 * no model information arrived at all: OpenCode GO only prices DeepSeek
		 * on the peak schedule, so an account that provably never touched it is
		 * not told about a schedule that cannot affect it.
		 * @param {unknown} models `meta.models` of the OpenCode GO result
		 */
		function opencodeGoPricesDeepSeek(models) {
			if (!Array.isArray(models) || models.length === 0) return true;
			return models.some((entry) => typeof entry?.model === "string" && /deepseek/i.test(entry.model));
		}

		/**
		 * The peak hint for one provider, or null when its schedule is unknown.
		 * @param {{ id?: string, meta?: { models?: unknown } }} provider
		 */
		function peakHintFor(provider, t, nowMs) {
			const id = provider?.id;
			// Own properties only: an id like `__proto__` must not resolve to
			// Object.prototype and crash the schedule destructuring.
			const spec = Object.hasOwn(PEAK_HINTS, id) ? PEAK_HINTS[id] : undefined;
			if (spec === undefined) return null;
			if (id === "opencode-go" && !opencodeGoPricesDeepSeek(provider?.meta?.models)) return null;
			return peakHint(t, nowMs, spec);
		}

		/** Fill color by usage percent — themed alias tokens (light/dark safe). */
		function fillColor(percent) {
			if (percent >= 90) return "var(--dsw-alias-state-error-primary)";
			if (percent >= 70) return "var(--dsw-alias-state-warn-primary)";
			return "var(--dsw-alias-state-success-primary)";
		}
