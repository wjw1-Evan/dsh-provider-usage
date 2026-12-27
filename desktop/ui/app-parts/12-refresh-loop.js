	// In-memory baseline only. A first observation, a cached response or a
	// missing window must never produce an alert. Native owns consent and copy.
	const alertBaselines = new Map();
	function noteQuotaTransitions(providers) {
		if (!NATIVE) return;
		for (const provider of providers) {
			if (!provider || provider.meta?.snapshotAt || provider.servedStale || provider.status !== "ok") continue;
			const id = provider.id;
			const account = JSON.stringify([provider.account?.ref, provider.account?.id, provider.plan]);
			function observe(metric, identity, low) {
				const key = id + "/" + metric;
				const previous = alertBaselines.get(key);
				alertBaselines.set(key, { account, identity, low });
				if (previous && previous.account === account && previous.identity === identity && previous.low !== low) {
					nativePost({ type: "quota-alert", provider: id, kind: metric + (low ? "-low" : "-ok") });
				}
			}
			const balance = provider.balance;
			if (!provider.meta?.balanceTransient && numberOf(balance?.amount) !== null) {
				observe("balance", balance.currency, balanceTone(balance) !== "");
			}
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			if (windows.length && windows.every((entry) => numberOf(entry?.percent) !== null)) {
				observe("quota", JSON.stringify(windows.map((entry) => entry.key).sort()),
					windows.some((entry) => entry.status === "exceeded" || numberOf(entry.percent) >= 90));
			}
		}
	}

	function refreshUsage(options) {
		const settings = options || {};
		const force = Boolean(settings.force);
		const manual = Boolean(settings.manual);
		// Without a valid token the server rejects every request: stop the retry
		// loop and let only an explicit user action try again.
		if (state.unauthorized && !manual) return Promise.resolve();

		if (state.inflight) {
			if (force && !state.inflightForce) {
				// A user-triggered refresh must not be swallowed by a background
				// request that is already on the wire: queue a forced refresh that
				// starts as soon as the current one settles, and hand the caller
				// its promise.
				if (state.rerun) return state.rerun.promise;
				let start;
				const promise = new Promise((resolve) => {
					start = resolve;
				});
				state.rerun = { force: true, manual, promise, start };
				state.refreshing = true;
				if (state.timer) clearTimeout(state.timer);
				state.timer = null;
				renderStatus();
				return promise;
			}
			return state.inflight;
		}

		state.inflightForce = force;
		state.refreshing = true;
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		renderStatus();

		state.inflight = (async () => {
			try {
				const usage = await api(force ? "/api/usage?refresh=1" : "/api/usage");
				const providers = usage && Array.isArray(usage.providers) ? usage.providers : [];
				// Compare before replacing the snapshot: the renderer consumes the
				// deltas once and clears them, so they never replay on a re-render.
				state.pendingDeltas = balanceDeltasBetween(state.balances, providers);
				state.balances = balancesFromProviders(providers);
				state.usage = usage;
				state.fetchError = null;
				state.unauthorized = false;
				state.lastFetch = Date.now();
				noteAutoRedeemUse(usage);
				noteQuotaTransitions(providers);
				renderUsage();
			} catch (error) {
				state.fetchError = error;
				if (error && error.status === 401) {
					// Polling cannot recover from a rejected token; drop the
					// pending timer so no further automatic requests go out.
					state.unauthorized = true;
					if (state.timer) clearTimeout(state.timer);
					state.timer = null;
				}
				if (state.usage) {
					renderUsage();
					if (manual) showToast(state.unauthorized ? t("status.unauthorized") : t("status.offline"));
				} else {
					renderErrorState(error);
				}
			} finally {
				const rerun = state.rerun;
				state.rerun = null;
				state.refreshing = false;
				state.inflight = null;
				state.inflightForce = false;
				renderStatus();
				if (rerun) {
					const next = refreshUsage({ force: rerun.force, manual: rerun.manual });
					rerun.start(next);
				} else {
					scheduleNext();
				}
			}
		})();

		return state.inflight;
	}

	/**
	 * Keep the peak / off-peak chips honest between provider polls: the state
	 * changes on the Beijing clock, which a five-minute refresh interval could
	 * miss. The refresh loop re-renders the cards, but this only rewrites two
	 * text nodes, so it never disturbs a pinned tooltip or the scroll position.
	 */
	function startPeakTicker() {
		if (state.peakTimer !== null || typeof setInterval !== "function") return;
		state.peakTimer = setInterval(() => {
			if (!document.hidden) updatePeakHints();
		}, 30000);
	}

