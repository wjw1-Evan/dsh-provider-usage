	function renderUsage() {
		if (!state.usage) return;
		// A re-render replaces the tooltip triggers; drop any popover attached to
		// a node that is about to be discarded instead of leaving stale text.
		hideTip();
		const usage = state.usage;
		const enabled = Array.isArray(usage.enabled) ? usage.enabled : [];
		const providers = Array.isArray(usage.providers) ? usage.providers.slice() : [];
		// Balance deltas are a one-shot flourish computed by the refresh loop;
		// consume them here so a settings edit or language switch cannot replay.
		const deltas = state.pendingDeltas;
		state.pendingDeltas = {};

		PROVIDERS_EL.replaceChildren();
		if (!enabled.length) {
			renderEmptyState();
			renderStatus();
			return;
		}

		providers.sort((a, b) => rankProvider(a.id) - rankProvider(b.id));
		if (!providers.length) {
			renderEmptyState();
			renderStatus();
			return;
		}

		const missing = providers.filter(needsCredential);
		for (const provider of providers) {
			if (!state.showUnconfigured && needsCredential(provider)) continue;
			PROVIDERS_EL.appendChild(createProviderCard(provider, deltas));
		}
		if (missing.length) {
			const controls = el("div", "setup-actions");
			const add = el("button", "button button-primary", t("setup.add"));
			add.type = "button";
			add.addEventListener("click", openSettings);
			const toggle = el("button", "button setup-toggle", state.showUnconfigured
				? t("setup.hide") : t("setup.show", { count: missing.length }));
			toggle.type = "button";
			toggle.setAttribute("aria-expanded", String(state.showUnconfigured));
			toggle.addEventListener("click", () => {
				state.showUnconfigured = !state.showUnconfigured;
				renderUsage();
				PROVIDERS_EL.querySelector?.(".setup-toggle")?.focus();
			});
			controls.appendChild(add);
			controls.appendChild(toggle);
			PROVIDERS_EL.appendChild(controls);
		}
		renderStatus();
	}

	function scheduleNext() {
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		if (document.hidden || state.unauthorized) return;
		state.timer = setTimeout(() => {
			// Respect "Reuse results for": an unforced read is answered from the
			// collector cache while it is fresh and re-reads upstream once it
			// expires. The manual refresh button stays forced.
			refreshUsage({ force: false });
		}, refreshInterval());
	}
