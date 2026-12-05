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
				line = t("status.allGood", { count: summary.enabled.length });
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

	function providerMetaParts(provider) {
		const parts = [];
		const plan = provider.plan;
		if (typeof plan === "string" && plan) {
			parts.push(plan);
		} else if (plan && typeof plan === "object") {
			const name = plan.name || plan.label || plan.tier || plan.plan;
			if (typeof name === "string" && name) parts.push(name);
		}
		const account = provider.account;
		const accountName = account && (account.name || account.id || account.ref);
		if (typeof accountName === "string" && accountName) parts.push(accountName);
		return parts;
	}

	function windowLabel(window) {
		const key = window.labelKey || (window.key ? "window." + window.key : "window.other");
		const label = t(key);
		return label === key ? t("window.other") : label;
	}

	function renderWindows(windows) {
		const wrap = el("div", "provider-windows");
		for (const window of windows) {
			const percent = numberOf(window.percent);
			const row = el("div", "window-row");
			row.appendChild(el("span", "window-label", windowLabel(window)));
			const reset = resetLabel(window.resetsAt);
			if (reset) {
				const resetNode = el("span", "window-reset", reset);
				resetNode.title = reset;
				row.appendChild(resetNode);
			}
			row.appendChild(el("span", "window-value", formatPercent(percent)));
			const bars = el("div", "window-bars");
			const progress = document.createElement("progress");
			progress.max = 100;
			progress.value = percent === null ? 0 : Math.max(0, Math.min(100, percent));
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
				expectedTrack.append(elapsedPart, remainingPart);
				bars.appendChild(expectedTrack);
			}
			row.appendChild(bars);
			wrap.appendChild(row);
		}
		return wrap;
	}

