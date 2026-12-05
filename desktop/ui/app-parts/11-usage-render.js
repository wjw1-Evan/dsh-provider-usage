	function renderUsage() {
		if (!state.usage) return;
		const usage = state.usage;
		const enabled = Array.isArray(usage.enabled) ? usage.enabled : [];
		const providers = Array.isArray(usage.providers) ? usage.providers.slice() : [];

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

		for (const provider of providers) PROVIDERS_EL.appendChild(createProviderCard(provider));
		renderStatus();
	}

	function scheduleNext() {
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		if (document.hidden || state.unauthorized) return;
		state.timer = setTimeout(() => {
			// The scheduled poll must stay authoritative: an unforced read lands
			// inside the collector's cache window (cacheMs 30 s is shorter than
			// every refresh interval) and would answer with last-known data
			// forever, pinning the "Cached" state. The server throttles forced
			// reads to one per 5 s, which no poll interval can hit.
			refreshUsage({ force: true });
		}, refreshInterval());
	}

