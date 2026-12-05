	function createProviderCard(provider) {
		const meta = PROVIDER_INDEX[provider.id] || { name: provider.id, short: String(provider.id).slice(0, 3).toUpperCase(), order: 99 };
		const card = el("article", "provider provider-" + provider.id);
		const head = el("div", "provider-head");
		head.appendChild(el("div", "provider-badge", meta.short));
		const title = el("div", "provider-title");
		title.appendChild(el("h2", null, meta.name));
		const parts = providerMetaParts(provider);
		if (parts.length) title.appendChild(el("p", "provider-meta", parts.join(" · ")));
		head.appendChild(title);
		const chip = providerChip(provider);
		if (chip) head.appendChild(chip);
		card.appendChild(head);

		const windows = Array.isArray(provider.windows) ? provider.windows : [];
		if (windows.length) {
			card.appendChild(renderWindows(windows));
		} else if (provider.status !== "error") {
			card.appendChild(el("p", "provider-meta", t("provider.noData")));
		}

		const resets = renderResetCards(provider);
		if (resets) card.appendChild(resets);

		if (!state.config || state.config.showBalances !== false) {
			const balance = createBalanceRow(provider.balance);
			if (balance) card.appendChild(balance);
		}

		if (provider.status === "error" || provider.error) {
			card.appendChild(createErrorBlock(provider));
		}
		return card;
	}

	function rankProvider(id) {
		const order = providerOrder();
		const index = order.indexOf(id);
		if (index >= 0) return index;
		const meta = PROVIDER_INDEX[id];
		return 100 + (meta ? meta.order : 99);
	}

	function renderEmptyState() {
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

