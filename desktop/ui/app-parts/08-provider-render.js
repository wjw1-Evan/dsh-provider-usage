	function renderStatus() {
		const usage = state.usage;
		const summary = summarize();
		let dot = "";
		let line = t("status.loading");

		if (state.unauthorized) {
			dot = "is-err";
			line = t("status.unauthorized");
		} else if (state.refreshing) {
			dot = "is-load";
			line = usage ? t("status.refreshing") : t("status.loading");
		} else if (state.fetchError) {
			dot = usage ? "is-warn" : "is-err";
			line = usage ? t("status.offline") : t("status.failed");
		} else if (usage) {
			if (!summary.enabled.length) {
				line = t("status.noProviders");
			} else if (summary.missing && !summary.providers.length) {
				line = t("setup.start");
			} else if (!summary.providers.length || summary.failed >= summary.providers.length) {
				dot = "is-err";
				line = t("status.failed");
			} else if (summary.failed > 0) {
				dot = "is-warn";
				line = t("status.partial", { ok: summary.providers.length - summary.failed, total: summary.providers.length });
			} else if (summary.stale) {
				dot = "is-warn";
				line = t("status.cached");
			} else {
				dot = "is-ok";
				line = t("status.allGood", { count: summary.enabled.length - summary.missing });
			}
		}

		setDot(dot);
		STATUS_LINE.textContent = line;
		STATUS_LINE.title = line;
		// fetchedAt is stamped on every poll; dataFetchedAt is when the numbers
		// on screen were actually read, so a cached answer keeps its own age.
		const renderedAt = usage ? (usage.dataFetchedAt || usage.fetchedAt) : null;
		UPDATED_EL.textContent = renderedAt ? t("status.updated", { time: formatUpdated(renderedAt) }) : "—";
		STALE_BADGE.hidden = !(usage && (summary.stale || state.fetchError));
		if (EXPECTED_LEGEND) EXPECTED_LEGEND.hidden = !summary.providers.some((provider) => {
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			return windows.some((window) => numberOf(window.percent) !== null && expectedRemainingFraction(window) !== null);
		});
		REFRESH_BUTTON.classList.toggle("spinning", state.refreshing);
		REFRESH_BUTTON.setAttribute("aria-busy", state.refreshing ? "true" : "false");
		nativePostHeight();
	}

	function providerChip(provider) {
		const stale = Boolean(provider.servedStale);
		const failed = provider.status === "error";
		const exceeded = (Array.isArray(provider.windows) ? provider.windows : []).some((window) => {
			return window.status === "exceeded" || numberOf(window.percent) >= 100;
		});
		if (stale) return el("span", "provider-chip is-stale", t("chip.cached"));
		if (failed) return el("span", "provider-chip is-error", t("chip.error"));
		if (exceeded) return el("span", "provider-chip is-error", t("chip.exceeded"));
		return null;
	}

	/**
	 * The second header line: plan name, account and, for a vendor that sells
	 * one plan on two hosts (GLM, Kimi Code, MiniMax), the version that
	 * answered. Each part carries its own instant tooltip (subscription
	 * product/cycle/renewal, active account, host URL).
	 *
	 * The first part stands alone and the rest sit in one group: the stylesheet
	 * lets a line too long for the card give way at the plan first and only
	 * then at the account, so the version at the end is never cut off.
	 */
	function providerMetaLine(provider) {
		const parts = [];
		const plan = planNameOf(provider);
		if (plan !== "") parts.push({ text: plan, tip: planTooltip(provider, plan) });
		const account = accountNameOf(provider);
		if (account !== "") parts.push({ text: account, tip: t("widget.account.title", { name: account }) });
		const region = providerRegionKind(provider);
		if (region !== "") parts.push({ text: t("region." + region), tip: providerRegionLabel(provider) });
		if (parts.length === 0) return null;
		const line = el("p", "provider-meta");
		line.appendChild(attachTip(el("span", "provider-meta-part", parts[0].text), parts[0].tip));
		if (parts.length === 1) return line;
		const rest = el("span", "provider-meta-rest");
		for (let index = 1; index < parts.length; index += 1) {
			rest.appendChild(el("span", "provider-meta-sep", " · "));
			rest.appendChild(attachTip(el("span", "provider-meta-part", parts[index].text), parts[index].tip));
		}
		line.appendChild(rest);
		return line;
	}

	function windowLabel(window) {
		const key = window.labelKey || (window.key ? "window." + window.key : "window.other");
		const label = t(key);
		const base = label === key ? t("window.other") : label;
		return typeof window.note === "string" && window.note.length > 0 ? base + " · " + window.note : base;
	}

	/**
	 * The metric beside a window label: the absolute used/cap pair, with the
	 * plan-credit remainder and per-tool MCP calls in its tooltip. Token totals
	 * are a summary line at the bottom of the card (like GLM's seven-day total),
	 * not a per-row metric.
	 */
	function windowMetric(window) {
		const pair = formatUsagePair(window);
		if (pair !== "") {
			return attachTip(el("span", "window-metric", pair), usageMetricTitle(window, pair));
		}
		return null;
	}

	function renderWindows(windows, provider) {
		const meta = provider && provider.meta && typeof provider.meta === "object" ? provider.meta : null;
		const wrap = el("div", "provider-windows");
		for (const window of windows) {
			const percent = numberOf(window.percent);
			const row = el("div", "window-row");
			const label = el("span", "window-label");
			label.appendChild(el("span", "window-label-name", windowLabel(window)));
			const metric = windowMetric(window);
			if (metric) label.appendChild(metric);
			const projection = windowProjectionText(window, meta);
			if (projection !== "") {
				label.appendChild(attachTip(
					el("span", "window-projection", projection),
					t("window.projection.title")
				));
			}
			row.appendChild(label);

			// The countdown and percentage share one right-aligned line, time
			// first. Keeping them on the label line saves the extra line the
			// standalone countdown row used to take.
			const reset = resetLabel(window.resetsAt);
			let slotText = reset;
			if (slotText === "" && typeof window.hintKey === "string" && window.hintKey !== "") {
				const hint = t(window.hintKey);
				if (hint !== window.hintKey) slotText = hint;
			}
			const value = el("span", "window-value");
			const resetNode = el("span", "window-reset", slotText);
			if (reset !== "") resetNode.title = resetTitle(window.resetsAt);
			value.appendChild(resetNode);
			value.appendChild(el("b", null, formatPercent(percent)));
			if (percent !== null && window.status && window.status !== "ok") {
				const status = statusText(window.status);
				if (status !== "") {
					value.appendChild(el("span", "window-status" + (window.status === "rate-limited" ? " is-rate-limited" : ""), status));
				}
			}
			row.appendChild(value);

			// Bars span both columns; they are never shortened by the time text.
			const bars = el("div", "window-bars");
			const progress = document.createElement("progress");
			progress.max = 100;
			progress.value = percent === null ? 0 : Math.max(0, Math.min(100, percent));
			if (percent !== null && percent > 0) progress.classList.add("has-usage");
			const actualTitle = t("window.actual.title", { actual: formatPercent(percent) });
			progress.title = actualTitle;
			progress.setAttribute("aria-label", actualTitle);
			if (percent === null) {
				row.classList.add("is-empty");
			} else if (window.status === "exceeded" || percent >= 90) {
				row.classList.add("is-danger");
			} else if (percent >= 70) {
				row.classList.add("is-warn");
			}
			const track = el("div", "window-track");
			track.appendChild(progress);
			bars.appendChild(track);
			const expectedRemaining = percent === null ? null : expectedRemainingFraction(window);
			if (expectedRemaining !== null) {
				const title = expectedTitle(expectedRemaining);
				const expectedTrack = el("div", "window-track is-expected");
				expectedTrack.title = title;
				expectedTrack.setAttribute("role", "progressbar");
				expectedTrack.setAttribute("aria-label", title);
				expectedTrack.setAttribute("aria-valuemin", "0");
				expectedTrack.setAttribute("aria-valuemax", "100");
				expectedTrack.setAttribute("aria-valuenow", String(Math.round(expectedRemaining * 100)));
				const elapsedPart = el("span", "window-track-elapsed");
				elapsedPart.style.width = ((1 - expectedRemaining) * 100) + "%";
				const remainingPart = el("span", "window-track-remaining");
				remainingPart.style.width = (expectedRemaining * 100) + "%";
				expectedTrack.appendChild(elapsedPart);
				expectedTrack.appendChild(remainingPart);
				bars.appendChild(expectedTrack);
			}
			row.appendChild(bars);
			wrap.appendChild(row);
		}
		return wrap;
	}

