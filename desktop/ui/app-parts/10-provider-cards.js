	// A billing total without a reported limit has no percentage or reset
	// estimate. Preserve zero and fractional usage in the collapsed header.
	function usageOnlySummary(provider) {
		const meta = provider.meta;
		if (provider.status !== "ok" || !meta?.usageOnly || !Number.isFinite(meta.used) || meta.used < 0
			|| !["credits", "requests"].includes(meta.unit) || !/^\d{4}-(0[1-9]|1[0-2])$/.test(meta.period)) return null;
		const used = panelFormatter("usageOnly", () => new Intl.NumberFormat(locale, { maximumFractionDigits: 12 })).format(meta.used);
		const unit = lang === "en" && meta.used === 1 ? meta.unit.slice(0, -1) : meta.unit;
		return { amount: t("usageOnly." + unit, { used }), period: t("usageOnly.period", { period: meta.period }) };
	}

	function createProviderCard(provider, deltas) {
		const info = PROVIDER_INDEX[provider.id] || { name: provider.name || provider.id, short: provider.short || String(provider.id).slice(0, 3).toUpperCase(), order: 99 };
		const alias = state.config?.accountAliases?.[provider.id];
		const name = alias ? info.name + " · " + alias : info.name;
		const card = el("article", "provider provider-" + provider.id);
		const collapsed = collapsedProviders().has(provider.id);
		if (collapsed) card.classList.add("is-collapsed");

		// The logo, header and balance controls are siblings: a link or a
		// role="button" tooltip must never nest inside the header button. The
		// logo keeps its own collapse listener so it stays part of the click
		// target while sitting in the grid column beside both text lines.
		const top = el("div", "provider-top");
		// A provider that is not usable right now (error, disabled, unknown) is
		// greyed out while keeping the same shape; partial failures still read ok.
		// A real button, so the collapse control is reachable and operable from
		// the keyboard as well as the pointer.
		const badge = el("button", "provider-badge", info.short);
		badge.type = "button";
		badge.setAttribute("aria-label", String(name || provider.id || ""));
		if (provider.status !== "ok") badge.classList.add("is-muted");
		top.appendChild(badge);

		const head = el("div", "provider-head");
		head.setAttribute("role", "button");
		head.setAttribute("tabindex", "0");
		head.setAttribute("aria-expanded", collapsed ? "false" : "true");

		const title = el("div", "provider-title");
		title.appendChild(el("h2", null, name));
		head.appendChild(title);

		const chip = providerChip(provider);
		if (chip) head.appendChild(chip);

		const windows = Array.isArray(provider.windows) ? provider.windows : [];
		const percent = primaryPercent(provider);
		const usage = !windows.length && !provider.balance ? usageOnlySummary(provider) : null;
		if (usage) {
			head.appendChild(el("span", "provider-usage", usage.amount));
		} else if (percent !== null || windows.length > 0 || !provider.balance) {
			head.appendChild(el("span", "provider-pct", percent === null ? "—" : formatPercent(percent)));
		}
		top.appendChild(head);

		card.appendChild(top);

		// Plan/account/region and the balance badge share the second line, so
		// the header percentage and every window percentage end on the same
		// right edge. They stay visible when the card is folded, and their
		// tooltips are outside the collapse control.
		const sub = el("div", "provider-sub");
		const metaLine = providerMetaLine(provider);
		if (metaLine) sub.appendChild(metaLine);
		const side = createProviderSide(provider, deltas);
		if (side) sub.appendChild(side);
		if (sub.children.length > 0) top.appendChild(sub);

		const body = el("div", "provider-body");
		if (windows.length) {
			body.appendChild(renderWindows(windows, provider));
			const quota = windows.find(w => w.key?.startsWith("copilot-") && Number.isFinite(w.remaining));
			if (quota) body.appendChild(el("p", "provider-meta", t("window.credits.left", { remaining: formatCreditValue(quota.remaining) })));
		} else if (usage) {
			body.appendChild(el("p", "provider-meta provider-period", usage.period));
		} else if (provider.status !== "error") {
			const note = providerBalanceNote(provider);
			body.appendChild(note || el("p", "provider-meta", t("provider.noData")));
		}

		const stats = renderTokenStats(provider);
		if (stats) body.appendChild(stats);

		const resets = renderResetCards(provider);
		if (resets) body.appendChild(resets);

		const peak = renderPeak(provider);
		if (peak) body.appendChild(peak);

		if (provider.status === "error" || provider.error) {
			body.appendChild(createErrorBlock(provider));
		}
		card.appendChild(body);

		head.addEventListener("click", (event) => {
			const target = event && event.target;
			// Tooltips, links and buttons inside the header own their clicks.
			if (target && typeof target.closest === "function" && target.closest(".has-tip, button, a")) return;
			toggleProviderCard(card, head, provider.id);
		});
		head.addEventListener("keydown", (event) => {
			if (!event) return;
			if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
				if (typeof event.preventDefault === "function") event.preventDefault();
				toggleProviderCard(card, head, provider.id);
			}
		});
		// The logo sits outside the header button so it can span both text
		// lines; clicking it collapses the card exactly like the header.
		badge.addEventListener("click", () => toggleProviderCard(card, head, provider.id));
		return card;
	}

	function toggleProviderCard(card, head, providerId) {
		const collapsed = toggleProviderCollapsed(providerId);
		card.classList.toggle("is-collapsed", collapsed);
		head.setAttribute("aria-expanded", collapsed ? "false" : "true");
		nativePostHeight();
	}

	function rankProvider(id) {
		const order = providerOrder();
		const index = order.indexOf(id);
		if (index >= 0) return index;
		const meta = PROVIDER_INDEX[id];
		return 100 + (meta ? meta.order : 99);
	}

	function renderEmptyState() {
		hideTip();
		const box = el("div", "empty-state");
		box.appendChild(el("h2", null, t("empty.title")));
		box.appendChild(el("p", null, t("empty.body")));
		const button = el("button", "button button-primary", t("empty.action"));
		button.type = "button";
		button.addEventListener("click", openSettings);
		box.appendChild(button);
		PROVIDERS_EL.replaceChildren(box);
		nativePostHeight();
	}

	function renderErrorState(error) {
		hideTip();
		const box = el("div", "empty-state");
		box.appendChild(el("h2", null, t("status.failed")));
		box.appendChild(el("p", null, error && error.message ? error.message : t("status.offline")));
		// After a rejected token a retry cannot succeed until the page is
		// reopened from the app, so do not offer the button.
		if (!state.unauthorized) {
			const button = el("button", "button button-primary", t("provider.retry"));
			button.type = "button";
			button.addEventListener("click", () => {
				refreshUsage({ force: true, manual: true });
			});
			box.appendChild(button);
		}
		PROVIDERS_EL.replaceChildren(box);
		nativePostHeight();
	}
