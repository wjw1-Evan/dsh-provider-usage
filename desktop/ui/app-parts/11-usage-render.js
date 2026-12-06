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

		for (const provider of providers) PROVIDERS_EL.appendChild(createProviderCard(provider, deltas));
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

