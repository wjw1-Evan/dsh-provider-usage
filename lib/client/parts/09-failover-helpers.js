		/**
	 * Sanitize a failover snapshot before it reaches the widget or the settings
	 * card. Every element is rebuilt from typed fields, so a malformed entry
	 * (a route without a model) cannot throw while rendering; a snapshot
	 * without the next target or the chain behind it stays marked incomplete
	 * so a reduced snapshot from an older host half is still reported as partial.
	 */
	function normalizeFailover(state) {
		if (state === null || typeof state !== "object" || Array.isArray(state)) return null;
		const text = (value) => (typeof value === "string" ? value : "");
		const stamp = (value) => (typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? value : "");
		const route = (value) => (value !== null && typeof value === "object"
			&& typeof value.provider === "string" && typeof value.model === "string"
			? { provider: value.provider, model: value.model, ...(typeof value.usage === "string" ? { usage: value.usage } : {}) }
			: null);
		const out = { enabled: state.enabled === true };
		// The one route the switch would use next. A host half that predates
		// `next` still publishes the ordered chain, whose first entry is the
		// same answer; the rest of the chain is never shown.
		const chain = Array.isArray(state.chain) ? state.chain.map(route).filter((entry) => entry !== null) : null;
		const next = route(state.next);
		out.next = next === null && chain !== null && chain.length > 0 ? chain[0] : next;
		// A snapshot without either field comes from an older host half: the UI
		// must not claim that there is no fallback when it simply cannot tell.
		// Re-normalizing an already normalized snapshot keeps its verdict.
		out.complete = typeof state.complete === "boolean" ? state.complete : chain !== null || state.next !== undefined;
		const current = route(state.current);
		out.current = current === null ? null : { ...current, at: stamp(state.current.at) };
		// Per-session routes currently in use (foreground streams, or recently
		// used). An older host half omits this and the UI falls back to the
		// single `current` marker.
		if (Array.isArray(state.currentSessions)) {
			out.currentSessions = state.currentSessions
				.filter((entry) => entry !== null && typeof entry === "object")
				.map((entry) => ({
					sessionId: text(entry.sessionId),
					provider: text(entry.provider),
					model: text(entry.model),
					usage: text(entry.usage),
					running: entry.running === true,
					at: stamp(entry.at)
				}))
				.filter((entry) => entry.provider.length > 0 && entry.model.length > 0);
		}
		const error = state.lastError;
		out.lastError = error !== null && typeof error === "object"
			? { provider: text(error.provider), code: text(error.code), message: text(error.message), at: stamp(error.at) }
			: null;
		return out;
	}
	/**
	 * Distinct routes used by live conversations, with how many sessions sit on
	 * each. Empty when the host half predates `currentSessions`; callers then
	 * fall back to the single global `current` marker.
	 */
	function currentRoutes(input) {
		const state = normalizeFailover(input);
		if (!state || state.enabled !== true || !Array.isArray(state.currentSessions)) return [];
		const routes = [];
		for (const session of state.currentSessions) {
			const existing = routes.find((route) => route.provider === session.provider && route.model === session.model);
			if (existing !== undefined) {
				existing.count += 1;
				existing.running = existing.running || session.running;
				continue;
			}
			routes.push({
				provider: session.provider,
				model: session.model,
				usage: session.usage,
				count: 1,
				running: session.running
			});
		}
		return routes;
	}

	/**
	 * One line naming the model(s) in use right now: every live conversation
	 * route, or the last foreground route when no conversation is live. Empty
	 * before the first request.
	 */
	function currentRouteLabel(t, state) {
		const routes = currentRoutes(state);
		if (routes.length === 0 && state.current !== null) {
			routes.push({ provider: state.current.provider, model: state.current.model, count: 1 });
		}
		if (routes.length === 0) return "";
		if (routes.length === 1) {
			return t("widget.failover.current", { to: routes[0].provider + "/" + routes[0].model });
		}
		return t("widget.failover.currentMany", {
			n: routes.reduce((total, route) => total + route.count, 0),
			routes: routes.map((route) => route.provider + "/" + route.model).join(", ")
		});
	}

		/** One-line failover state for the widget header (empty when disabled). */
		function failoverNotice(t, input) {
		const state = normalizeFailover(input);
			if (!state || state.enabled !== true) return "";
			const next = state.next !== null
				? t("widget.failover.next", { to: state.next.provider + "/" + state.next.model })
				: state.complete ? t("widget.failover.none") : t("widget.failover.pending");
			const current = currentRouteLabel(t, state);
			return current === "" ? next : current + " · " + next;
		}

		/** Multi-line detail for the header popover (empty when failover is off). */
		function failoverDetail(t, input) {
			const state = normalizeFailover(input);
			if (!state || state.enabled !== true) return "";
			const lines = [];
			const current = currentRouteLabel(t, state);
			if (current !== "") lines.push(current);
			if (state.next === null) {
				lines.push(state.complete ? t("widget.failover.detail.none") : t("widget.failover.detail.pending"));
				return lines.join("\n");
			}
			const to = state.next.provider + "/" + state.next.model;
			const usage = typeof state.next.usage === "string" ? state.next.usage : "";
			// The usage id is only worth naming when it maps this route onto
			// another subscription; repeating the provider id adds no information.
			const sharedUsage = usage !== "" && usage.toLowerCase() !== String(state.next.provider).toLowerCase();
			lines.push(t("widget.failover.nextDetail", { to }) + (sharedUsage ? t("widget.failover.detail.usage", { usage }) : ""));
			return lines.join("\n");
		}

		/** Compact balance label for a provider header (empty when unavailable). */
		function formatBalanceShort(_t, provider) {
			const balance = provider?.balance;
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			// The header is tight; the amount alone is enough, the tooltip carries
			// the "balance" label and source.
			return formatMoney(balance);
		}

		function collapseStorageKey() {
			return PACKAGE_NAME + ":collapsed";
		}

		function readCollapsedProviders() {
			try {
				const raw = window.localStorage.getItem(collapseStorageKey());
				const parsed = raw === null ? [] : JSON.parse(raw);
				return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []);
			} catch (_error) {
				return new Set();
			}
		}

		function storeCollapsedProviders(value) {
			try {
				window.localStorage.setItem(collapseStorageKey(), JSON.stringify([...value]));
			} catch (_error) {
				// private mode / storage disabled: collapse state is session-only
			}
		}

		/** Apply the saved provider order to the displayed sections. */
		function orderedProviders(data) {
			// A null row (malformed host payload) must not crash the sort or the
			// render below; drop it here once for rail and sections alike.
			const providers = data && Array.isArray(data.providers)
				? data.providers.filter((provider) => provider && typeof provider === "object")
				: [];
			const order = data && Array.isArray(data.providerOrder) ? data.providerOrder : [];
			if (order.length === 0) return providers;
			const rank = new Map();
			order.forEach((id, index) => {
				if (typeof id === "string" && !rank.has(id)) rank.set(id, index);
			});
			// Stable sort: providers missing from the order keep the host order.
			return providers
				.map((provider, index) => ({ provider, index }))
				.sort((a, b) => ((rank.get(a.provider.id) ?? Infinity) - (rank.get(b.provider.id) ?? Infinity)) || (a.index - b.index))
				.map((entry) => entry.provider);
		}

		function railSummary(t, providers) {
			return providers.map((provider) => {
				const name = provider.name || t("provider." + provider.id);
				const pct = primaryPercent(provider);
				const money = formatMoney(provider.balance);
				return name + " " + (pct === null ? "—" : formatPercent(pct) + "%") + (money === "" ? "" : " · " + money);
			}).join(" · ");
		}

		let pluginContext = null;

		/** Open this bundle's page in the Plugins panel (its configuration page). */
		function openPluginSettings() {
			const ctx = pluginContext;
			if (!ctx || typeof ctx.get !== "function") return;
			try {
				const navigation = ctx.get("pluginNavigation");
				if (navigation && typeof navigation.openBundle === "function") {
					navigation.openBundle(PACKAGE_NAME);
					return;
				}
				const layout = ctx.get("layout");
				if (layout && typeof layout.selectPanel === "function") layout.selectPanel("plugins");
			} catch (_error) {
				// a host without the Plugins panel simply has no settings shortcut
			}
		}
