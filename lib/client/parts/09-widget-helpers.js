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
				const metric = pct === null ? money : formatPercent(pct) + "%" + (money === "" ? "" : " · " + money);
				return name + " " + (metric === "" ? "—" : metric);
			}).join(" · ");
		}

	/**
	 * Tooltip of the 「缓存」 badge. The host flags the whole document as soon
	 * as one provider is answered from its last good read, so the badge names
	 * the cards that are really behind — each with the time it last answered
	 * fresh — and says the rest are current. A host that flags only the
	 * document (an older payload) or a document with every card stale gets the
	 * single-stamp wording.
	 */
	function staleBadgeTitle(t, data, freshAt, lastFreshAt) {
		const locale = unitLocaleOf(t);
		const stamp = (ms) => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? formatClock(ms, locale) : "—");
		const providers = orderedProviders(data);
		const stale = providers.filter((provider) => provider.servedStale === true);
		if (stale.length === 0 || stale.length === providers.length) {
			return t("widget.stale.title", { time: stamp(lastFreshAt) });
		}
		const nameOf = (provider) => asText(provider.name) || t("provider." + provider.id);
		if (stale.length === 1) {
			return t("widget.stale.one.title", { provider: nameOf(stale[0]), time: stamp(freshAt.get(stale[0].id)) });
		}
		const times = stale.map((provider) => nameOf(provider) + " " + stamp(freshAt.get(provider.id))).join(" · ");
		return t("widget.stale.some.title", { providers: stale.map(nameOf).join(" · "), times });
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
