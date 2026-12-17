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
