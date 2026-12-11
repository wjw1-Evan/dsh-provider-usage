			react.useEffect(() => () => {
				for (const timer of deltaTimersRef.current.values()) window.clearTimeout(timer);
				deltaTimersRef.current.clear();
			}, []);

			react.useEffect(() => usageRefreshStore.subscribe(() => setStamp((n) => n + 1)), []);

			// Peak state changes only on a minute boundary (:00), so one
			// minute-aligned timeout is enough. A plain interval would keep a timer
			// alive for every host with a peak-hours card; this one exists only
			// while such a card does, and a returned tab catches up immediately.
			react.useEffect(() => {
				if (!peakShown || typeof window === "undefined" || typeof window.setTimeout !== "function") return undefined;
				let alive = true;
				let timer = null;
				const tick = () => {
					if (!alive) return;
					if (timer !== null) {
						window.clearTimeout(timer);
						timer = null;
					}
					const now = Date.now();
					setNowMs(now);
					timer = window.setTimeout(tick, 60_000 - (now % 60_000) + 25);
				};
				const onVisible = () => {
					if (typeof document === "undefined" || document.hidden !== true) tick();
				};
				tick();
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisible);
				}
				return () => {
					alive = false;
					if (timer !== null) window.clearTimeout(timer);
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisible);
					}
				};
			}, [peakShown]);

			// The quota document polls slowly (30 s, backing off when unchanged),
			// but the current-provider marker must follow an automatic failover.
			// A tiny same-origin status read keeps that marker fresh without
			// forcing the providers upstream again.
			const failoverLive = data !== null && data.failover !== null
				&& typeof data.failover === "object"
				&& data.failover.enabled === true;
			react.useEffect(() => {
				if (!props.wide || !failoverLive) return undefined;
				if (typeof window === "undefined" || typeof window.setTimeout !== "function") return undefined;
				let alive = true;
				let timer = null;
				let generation = 0;
				// An unchanged status must not keep polling at 5 s forever, but a
				// conversation that is streaming must stay fresh: reset the
				// backoff while any session reports `running`.
				let step = 0;
				const hidden = () => typeof document !== "undefined" && document.hidden === true;
				const mergeStatus = (status) => {
					const next = status && status.current;
					const hasCurrent = next && typeof next.provider === "string" && typeof next.model === "string";
					const sessions = Array.isArray(status?.currentSessions) ? status.currentSessions : null;
					if (!hasCurrent && sessions === null) return;
					if (sessions !== null && sessions.some((entry) => entry && entry.running === true)) step = 0;
					setData((prev) => {
						if (prev === null || typeof prev !== "object") return prev;
						const old = prev.failover && typeof prev.failover === "object" ? prev.failover : {};
						const merged = { ...old };
						let changed = false;
						if (hasCurrent) {
							const previous = old.current;
							const sameRoute = previous && previous.provider === next.provider && previous.model === next.model;
							const oldAt = previous && typeof previous.at === "string" ? Date.parse(previous.at) : Number.NaN;
							const nextAt = typeof next.at === "string" ? Date.parse(next.at) : Number.NaN;
							const older = Number.isFinite(oldAt) && Number.isFinite(nextAt) && nextAt < oldAt;
							if (!sameRoute && !older) {
								merged.current = next;
								changed = true;
							}
						}
						if (sessions !== null) {
							// The status route is authoritative for which conversations are
							// in use; replace the whole list so a finished conversation
							// disappears instead of lingering until the quota poll.
							const before = JSON.stringify(old.currentSessions ?? null);
							const after = JSON.stringify(sessions);
							if (before !== after) {
								merged.currentSessions = sessions;
								changed = true;
							}
						}
						return changed ? { ...prev, failover: merged } : prev;
					});
				};
				const readCurrent = async () => {
					if (hidden()) return;
					const mine = ++generation;
					try {
						const res = await fetch("/provider-usage/failover", { cache: "no-store" });
						if (!alive || !res || res.ok === false) return;
						const json = await res.json().catch(() => null);
						if (!alive || mine !== generation || json === null || typeof json !== "object") return;
						mergeStatus(json.status);
					} catch {
						// The marker is best-effort: the normal quota poll still renders.
					}
				};
				const nextDelay = () => FAILOVER_POLL_STEPS_MS[Math.min(step, FAILOVER_POLL_STEPS_MS.length - 1)];
				const schedule = () => {
					if (!alive) return;
					timer = window.setTimeout(() => {
						timer = null;
						void readCurrent().finally(() => {
							step += 1;
							schedule();
						});
					}, nextDelay());
				};
				const onVisible = () => {
					if (hidden()) return;
					// Coming back to the tab is exactly when a switch may have
					// happened unnoticed: read now and drop a pending slow step
					// instead of waiting out the backed-off delay.
					step = 0;
					if (timer !== null) {
						window.clearTimeout(timer);
						timer = null;
					}
					void readCurrent();
					schedule();
				};
				void readCurrent();
				schedule();
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisible);
				}
				return () => {
					alive = false;
					if (timer !== null) window.clearTimeout(timer);
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisible);
					}
				};
			}, [props.wide, failoverLive]);

			const providers = orderedProviders(data);
			const currentRoute = data && data.failover && data.failover.current
				&& typeof data.failover.current.provider === "string"
				&& typeof data.failover.current.model === "string"
				? data.failover.current
				: null;
			// Several conversations may use different models at once. Mark every
			// route that is actually in use; the single global `current` marker is
			// only a fallback for an idle widget or an older host half.
			const liveRoutes = currentRoutes(data && data.failover);
			const badgeRoutes = liveRoutes.length > 0
				? liveRoutes
				: currentRoute === null
					? []
					: [{
						provider: currentRoute.provider,
						model: currentRoute.model,
						usage: typeof currentRoute.usage === "string" ? currentRoute.usage : "",
						count: 1,
						running: false
					}];
			const multiCurrent = badgeRoutes.length > 1;

			// The next set is computed from the rendered state and persisted outside
			// the updater: React may invoke updaters twice (StrictMode), and a side
			// effect there would write stale or duplicate values.
			const toggleProvider = (id) => {
				const next = new Set(collapsed);
				if (next.has(id)) next.delete(id);
				else next.add(id);
				setCollapsed(next);
				storeCollapsedProviders(next);
			};

			/** Click/keyboard retry: force one fresh upstream read for all cards. */
			const forceRefresh = () => setStamp((n) => n + 1);
			const retryKeyDown = (event) => {
				if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) {
					if (typeof event.preventDefault === "function") event.preventDefault();
					forceRefresh();
				}
			};

			// Collapsed rail: a single compact badge summarising all providers.
			if (!props.wide) {
				const maxPct = providers.reduce((max, provider) => {
					const pct = primaryPercent(provider);
					return pct !== null && (max === null || pct > max) ? pct : max;
				}, null);
				const title = error !== null
					? error
					: providers.length === 0 ? t("rail.plain") : t("rail.all", { summary: railSummary(t, providers) });
				return react_jsx_runtime.jsx("div", {
					className: "dpu-rail",
					title: title,
					children: maxPct === null ? (providers.length === 0 ? "—" : t("rail.plain")) : formatPercent(maxPct) + "%"
				});
			}

			const sections = providers.map((provider) => {
				const isCollapsed = collapsed.has(provider.id);
				const pctText = providerPctText(provider);
				const balanceText = formatBalanceShort(t, provider);
				const balance = provider.balance && typeof provider.balance.amount === "number" ? provider.balance : null;
				const delta = balanceDeltas[provider.id] && typeof balanceDeltas[provider.id].amount === "number" ? balanceDeltas[provider.id] : null;
				const showDelta = delta !== null && Math.abs(delta.amount) >= 0.005;
				const balanceClass = "dpu-provider-balance" + (showDelta ? " dpu-hit" : "") + balanceTone(balance);
				// Command Code's balance is purchased + free credits; name the
				// composition in the tooltip so the single number stays honest.
				const balanceDetails = balance && balance.details && typeof balance.details === "object" && typeof balance.details.purchased === "number"
					? t("balance.details.extra", {
						purchased: formatMoney({ amount: balance.details.purchased, currency: balance.currency }),
						free: formatMoney({ amount: typeof balance.details.free === "number" ? balance.details.free : 0, currency: balance.currency })
					})
					: "";
				const balanceTitle = showDelta
					? t("balance.delta.title", {
						from: formatMoney({ amount: delta.from, currency: delta.currency }),
						to: formatMoney({ amount: delta.to, currency: delta.currency })
					})
					: t("balance.title", { amount: balanceText, source: balance ? asText(balance.source) : "" }) + (balanceDetails === "" ? "" : " · " + balanceDetails);
				const rawBalanceError = provider.meta && typeof provider.meta.balanceError === "string" ? provider.meta.balanceError : "";
				// No console credential (or an API-key-only / expired login) is
				// actionable, not a failure: the header shows a "set up balance"
				// chip that opens the plugin settings. Its tooltip carries the
				// precise host reason when one exists.
				const balanceSetup = isBalanceSetupError(provider);
				const balanceSetupTitle = rawBalanceError === "" ? t("balance.setup.title") : t("balance.setup.title") + " · " + rawBalanceError;
				const balanceError = rawBalanceError !== "" && !balanceSetup ? rawBalanceError : "";
				// Command Code: credits answered without either credit pool, so
				// there is no top-up balance to show (it is not a config problem).
				const balanceMissing = provider.meta && provider.meta.balanceMissing === true;
				// A low OpenCode prepaid balance that the console says can be
				// topped up becomes a direct console link instead of a dead number.
				const canRecharge = balance !== null
					&& balanceTone(balance) !== ""
					&& balance.details !== null && typeof balance.details === "object"
					&& (balance.details.canPurchaseCredits === true || balance.details.canEnableAutoRecharge === true);

				const accountName = provider.account && typeof provider.account.name === "string" ? provider.account.name.trim() : "";
				const planName = provider.plan && typeof provider.plan.name === "string" ? provider.plan.name.trim() : "";
				const fallback = provider.fallback && typeof provider.fallback === "object" ? provider.fallback : null;
				const regionKind = providerRegionKind(provider);
				const matchedRoutes = badgeRoutes.filter((route) => route.usage === provider.id || route.provider === provider.id);
				const isCurrent = matchedRoutes.length > 0;
				const currentBadge = isCurrent ? react_jsx_runtime.jsx("span", {
					className: "dpu-badge dpu-current",
					title: multiCurrent
						? t("widget.inuse.title", {
							n: matchedRoutes.reduce((total, route) => total + route.count, 0),
							routes: matchedRoutes.map((route) => route.provider + "/" + route.model).join(", ")
						})
						: t("widget.current.title", { provider: matchedRoutes[0].provider, model: matchedRoutes[0].model }),
					children: t(multiCurrent ? "widget.inuse" : "widget.current")
				}, "current") : null;

				const accountBadge = accountName === "" ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-account",
					title: t("widget.account.title", { name: accountName }),
					children: accountName
				}, "account");
				const planBadge = planName === "" || planName.length > 12 ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-plan",
					title: planBadgeTitle(t, provider, planName),
					children: planName
				}, "plan");
				const fallbackBadge = fallback === null ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-badge",
					title: fallbackTitle(t, fallback, provider.source),
					children: t("widget.fallback")
				}, "fallback");
				// GLM, Kimi Code and MiniMax each ship as an international and a
				// China plan; say which one answered so auto mode is never a guess.
				const regionBadge = regionKind === "" ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-badge",
					title: providerRegionLabel(t, provider),
					children: t("region." + regionKind)
				}, "region");

