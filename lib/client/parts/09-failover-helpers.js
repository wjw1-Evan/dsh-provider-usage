		/**
	 * Sanitize a failover snapshot before it reaches the widget or the settings
	 * card. Every element is rebuilt from typed fields, so a malformed entry
	 * (null health record, a chain item without a model) cannot throw while
	 * rendering; missing top-level arrays stay missing so a reduced snapshot
	 * from an older host half is still reported as partial.
	 */
	function normalizeFailover(state) {
		if (state === null || typeof state !== "object" || Array.isArray(state)) return null;
		const text = (value) => (typeof value === "string" ? value : "");
		const stamp = (value) => (typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? value : "");
		const count = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
		const route = (value) => (value !== null && typeof value === "object"
			&& typeof value.provider === "string" && typeof value.model === "string"
			? { provider: value.provider, model: value.model, ...(typeof value.usage === "string" ? { usage: value.usage } : {}) }
			: null);
		const out = { enabled: state.enabled === true };
		if (typeof state.auto === "boolean") out.auto = state.auto;
		if (typeof state.balancePolicy === "string") out.balancePolicy = state.balancePolicy;
		if (Array.isArray(state.allowedProviders)) out.allowedProviders = state.allowedProviders.filter((id) => typeof id === "string");
		if (Array.isArray(state.chain)) out.chain = state.chain.map(route).filter((entry) => entry !== null);
		if (Array.isArray(state.health)) {
			out.health = state.health
				.filter((record) => record !== null && typeof record === "object")
				.map((record) => ({
					provider: text(record.provider),
					code: typeof record.code === "string" || typeof record.code === "number" ? String(record.code) : "",
					source: text(record.source),
					strikes: count(record.strikes),
					blockedUntil: stamp(record.blockedUntil),
					probeUntil: stamp(record.probeUntil),
					blocked: record.blocked === true,
					halfOpen: record.halfOpen === true,
					lastFailureAt: stamp(record.lastFailureAt),
					message: text(record.message)
				}));
		}
		const current = route(state.current);
		out.current = current === null ? null : { ...current, at: stamp(state.current.at) };
		if (Array.isArray(state.active)) {
			out.active = state.active
				.filter((entry) => entry !== null && typeof entry === "object")
				.map((entry) => ({
					sessionId: text(entry.sessionId),
					primary: route(entry.primary),
					active: route(entry.active),
					reason: text(entry.reason),
					attempts: count(entry.attempts)
				}));
		}
		const decision = state.lastDecision;
		out.lastDecision = decision !== null && typeof decision === "object"
			? { reason: text(decision.reason), from: route(decision.from), to: route(decision.to), at: stamp(decision.at) }
			: null;
		const error = state.lastError;
		out.lastError = error !== null && typeof error === "object"
			? { provider: text(error.provider), code: text(error.code), message: text(error.message), at: stamp(error.at) }
			: null;
		const persistence = state.persistence;
		if (persistence !== null && typeof persistence === "object") {
			out.persistence = {
				enabled: persistence.enabled === true,
				restored: persistence.restored === true,
				restoredAt: stamp(persistence.restoredAt),
				savedAt: stamp(persistence.savedAt)
			};
		}
		return out;
	}
	/** One-line failover state for the widget header (empty when disabled). */
		function failoverNotice(t, input) {
		const state = normalizeFailover(input);
			if (!state || state.enabled !== true) return "";
			const chain = Array.isArray(state.chain) ? state.chain.length : 0;
			const health = Array.isArray(state.health) ? state.health : [];
			const blocked = health.filter((record) => record.blocked === true).length;
			const halfOpen = health.filter((record) => record.halfOpen === true).length;
			// A live fallback is the most useful footer state; the global last
			// decision is history and must not keep saying "switched" after recovery.
			const active = Array.isArray(state.active)
				? state.active.find((entry) => entry && entry.active && entry.active.provider && entry.active.model)
				: null;
			if (active) {
				return t("widget.failover.active", { to: active.active.provider + "/" + active.active.model });
			}
			if (blocked > 0) return t("widget.failover.blocked", { n: blocked, total: chain });
			const decision = state.lastDecision;
			if (decision && decision.reason === "recovered" && decision.to) {
				return t("widget.failover.recovered", { to: decision.to.provider + "/" + decision.to.model });
			}
			if (halfOpen > 0) return t("widget.failover.probing", { n: chain, halfOpen: halfOpen });
			return t("widget.failover.ready", { n: chain });
		}

		/** Map a machine failover reason to a localized label, keeping unknown reasons readable. */
		function failoverReasonLabel(t, reason) {
			if (typeof reason !== "string" || reason === "") return "?";
			const key = "cfg.failover.reason." + reason;
			const label = t(key);
			return label === key ? reason : label;
		}

		/** Multi-line detail for the header popover (empty when failover is off). */
		function failoverDetail(t, input) {
			const state = normalizeFailover(input);
			if (!state || state.enabled !== true) return "";
			const lines = [];
			if (Array.isArray(state.chain)) {
				if (state.chain.length === 0) {
					lines.push(t("widget.failover.detail.chainEmpty"));
				} else {
					lines.push(t("widget.failover.detail.chain", { n: state.chain.length }));
					state.chain.forEach((route, index) => {
						lines.push((index + 1) + ". " + route.provider + "/" + route.model
							+ (route.usage ? t("widget.failover.detail.usage", { usage: route.usage }) : ""));
					});
				}
			}
			if (Array.isArray(state.health)) {
				if (state.health.length === 0) {
					lines.push(t("widget.failover.detail.healthy"));
				} else {
					lines.push(t("widget.failover.detail.health"));
					state.health.forEach((record) => {
						const status = record.blocked === true
							? t("cfg.failover.blockedUntil", { time: formatDateTime(record.blockedUntil) })
							: record.halfOpen === true ? t("cfg.failover.halfOpen") : t("cfg.failover.recovered");
						lines.push("  " + record.provider + (record.code !== "" ? " · " + record.code : "") + " · " + status
							+ (record.strikes > 0 ? " · " + t("cfg.failover.strikes", { n: record.strikes }) : ""));
					});
				}
			}
			if (state.current && state.current.provider && state.current.model) {
				lines.push(t("cfg.failover.currentNow", { to: state.current.provider + "/" + state.current.model }));
			}
			const active = Array.isArray(state.active)
				? state.active.find((entry) => entry.active && entry.active.provider && entry.active.model)
				: null;
			if (active) {
				lines.push(t("cfg.failover.activeNow", { to: active.active.provider + "/" + active.active.model }));
			}
			const decision = state.lastDecision;
			if (decision && decision.from && decision.to) {
				lines.push(t("cfg.failover.lastDecision", {
					from: decision.from.provider + "/" + decision.from.model,
					to: decision.to.provider + "/" + decision.to.model,
					reason: failoverReasonLabel(t, decision.reason)
				}));
			} else if (decision && decision.to) {
				lines.push(t("cfg.failover.lastRecovered", { to: decision.to.provider + "/" + decision.to.model }));
			}
			if (state.lastError && state.lastError.message) {
				lines.push(t("cfg.failover.lastError", { error: state.lastError.message }));
			}
			if (lines.length === 0) lines.push(t("widget.failover.detail.unavailable"));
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

