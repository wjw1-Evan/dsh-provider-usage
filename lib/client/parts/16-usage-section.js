		/**
		 * The live-usage inset of one provider card. `SettingsPage` fetches the
		 * canonical usage snapshot (the same payload the widget renders) and
		 * passes each provider's slice in; no hooks here, so it is safe to call
		 * from any render path. `provider === null` covers not-loaded-yet and a
		 * disabled-in-payload provider; a failed refresh keeps the previous
		 * snapshot visible with the error line above it.
		 */
		function UsageSection(props) {
			const t = props.t;
			if (props.enabled === false) {
				return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.disabled") });
			}
			const provider = props.provider === undefined ? null : props.provider;
			if (provider === null) {
				if (props.phase === "loading" || props.phase === "idle") {
					return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.loading") });
				}
				if (props.phase === "error") {
					return react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.usage.loadFailed", { error: asText(props.error) || "?" }) });
				}
				return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.noData") });
			}
			if (provider.status === "error") {
				if (provider.code === "no-snapshot" || provider.code === "credential-unavailable") {
					return react_jsx_runtime.jsx("p", { style: PS.hint, children: t(provider.code === "no-snapshot" ? "extra.emptySnapshot" : "extra.noKey") });
				}
				const text = provider.code === "no-subscription"
					? t("cfg.usage.no-subscription")
					: t("cfg.usage.error", { error: asText(provider.error) || "?" });
				return react_jsx_runtime.jsx("p", { style: PS.err, children: text });
			}
			const usage = usageSummary(t, provider);
			if (usage) return react_jsx_runtime.jsx("p", {
				style: PS.status, children: usage + " · " + t("usageOnly.period", { period: provider.meta.period })
			});
			const rows = [];
			for (const win of providerWindows(provider)) {
				const pct = typeof win.percent === "number" && Number.isFinite(win.percent) ? win.percent : null;
				const pair = formatUsagePair(t, win);
				const reset = win.resetsAt ? timeUntil(win.resetsAt, t) : "";
				// The widget's expected track is derived from the same reset
				// instant and window length; leave it out when the vendor sent
				// no reset time, exactly like the widget does.
				const elapsed = timeElapsedFraction(win.resetsAt, win.windowMs);
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.usageRow,
					children: [
						react_jsx_runtime.jsx("div", {
							style: PS.usageRowLabel,
							children: [
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, title: windowLabel(t, win), children: windowLabel(t, win) }),
								react_jsx_runtime.jsx("span", {
									style: PS.usageRowValue,
									children: (pct === null ? "—" : formatPercent(pct) + "%") + (reset === "" ? "" : " · " + reset)
								})
							]
						}),
						react_jsx_runtime.jsx("div", {
							className: "dpu-bars",
							style: PS.usageBars,
							children: [
								react_jsx_runtime.jsx("div", {
									className: "dpu-track",
									children: react_jsx_runtime.jsx("div", {
										className: "dpu-fill",
										style: {
											width: Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0)) + "%",
											...(pct !== null && pct > 0 ? { minWidth: "2px" } : {}),
											background: fillColor(pct ?? 0)
										}
									})
								}),
								elapsed === null ? null : react_jsx_runtime.jsx("div", {
									className: "dpu-timetrack",
									title: t("time.elapsed.title", { pct: Math.round(elapsed * 100), rest: Math.round((1 - elapsed) * 100) }),
									children: [
										react_jsx_runtime.jsx("div", {
											className: "dpu-timeelapsed",
											style: { width: (elapsed * 100) + "%" }
										}),
										react_jsx_runtime.jsx("div", {
											className: "dpu-timeremain",
											style: { width: ((1 - elapsed) * 100) + "%" }
										})
									]
								})
							]
						})
					]
				}, win.key));
				if (pair && win.key?.startsWith("copilot-")) rows.push(react_jsx_runtime.jsx("span", {
					style: PS.usageHint, children: usageMetricTitle(t, win, pair)
				}, win.key + "-amount"));
			}
			// A two-host vendor's card (GLM, Kimi Code, MiniMax) names the plan
			// version its numbers came from, so the settings page never leaves
			// auto detection ambiguous either.
			const regionKind = providerRegionKind(provider);
			if (regionKind !== "") {
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.usageRow,
					children: [
						react_jsx_runtime.jsx("div", {
							style: PS.usageRowLabel,
							children: [
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, children: t(REGION_STATUS_KEYS[provider.id]) }),
								react_jsx_runtime.jsx("span", { style: PS.usageRowValue, children: t("region." + regionKind) })
							]
						}),
						providerRegionBase(provider) === ""
							? null
							: react_jsx_runtime.jsx("span", { style: PS.usageHint, children: providerRegionBase(provider) })
					]
				}, "region"));
			}
			// GLM, Command Code and OpenCode GO carry a fixed peak window; naming
			// it beside the detected version keeps the settings card in step with
			// the widget.
			const peakSpec = Object.hasOwn(PEAK_HINTS, provider.id) ? PEAK_HINTS[provider.id] : undefined;
			if (peakSpec !== undefined) {
				const now = Date.now();
				const info = peakState(now, peakSpec.windows);
				const state = t(info.peak ? "peak.ends" : "peak.starts", { time: peakSpan(t, info.untilNextChangeMs) });
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.peakRow,
					title: t(peakSpec.titleKey, { window: t(peakSpec.windowKey), clock: beijingClock(now), state }),
					children: [
						react_jsx_runtime.jsx("span", {
							style: info.peak ? { ...PS.peakChip, ...PS.peakChipNow } : PS.peakChip,
							children: t(info.peak ? "peak.now" : "peak.off")
						}),
						react_jsx_runtime.jsx("span", { style: PS.peakWindow, children: t(peakSpec.windowKey) })
					]
				}, "peak"));
			}
			// The top-up balance row mirrors the widget's chip: value when one
			// exists, otherwise the reason it does not (setup needed, no pools,
			// or a failed read). A provider with no balance concept at all (GLM)
			// carries no flags, so the row is skipped entirely.
			const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
			const balance = provider.balance && typeof provider.balance.amount === "number" ? provider.balance : null;
			const balanceValue = formatMoney(balance);
			// Same low/critical tone as the sidebar chip (README promises both).
			const balanceToneName = balance === null ? "" : balanceTone(balance).trim();
			const balanceColor = balanceToneName === "dpu-critical"
				? "var(--dsw-alias-state-error-primary, #e5484d)"
				: balanceToneName === "dpu-low" ? "var(--dsw-alias-state-warn-primary, #d19a00)" : "";
			const balanceDetails = balanceBreakdown(t, balance);
			const balanceMissing = meta.balanceMissing === true;
			const balanceSetup = meta.balanceSetup === "no-credential" || meta.balanceSetup === "api-key" || meta.balanceSetup === "expired";
			const balanceError = balanceValue === "" && !balanceMissing && !balanceSetup && typeof meta.balanceError === "string" && meta.balanceError !== ""
				? meta.balanceError
				: "";
			if (balanceValue !== "" || balanceMissing || balanceSetup || balanceError !== "") {
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.usageRow,
					children: [
						react_jsx_runtime.jsx("div", {
							style: PS.usageRowLabel,
							children: [
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, children: t(meta.balanceOnly || provider.id === "deepseek" ? "view.balance" : "cfg.usage.balance") }),
								react_jsx_runtime.jsx("span", {
									style: { ...PS.usageRowValue, color: balanceValue === "" ? "var(--dsw-alias-label-tertiary, #8a8f98)" : balanceColor !== "" ? balanceColor : PS.usageRowValue.color },
									children: balanceValue !== ""
										? balanceValue
										: balanceMissing ? t("balance.missing") : t("cfg.usage.noBalance")
								})
							]
						}),
						balanceValue !== "" && balanceDetails !== ""
							? react_jsx_runtime.jsx("span", { style: PS.usageHint, children: balanceDetails })
							: null,
						balanceError !== ""
							? react_jsx_runtime.jsx("span", { style: PS.usageHint, children: balanceError })
							: null
					]
				}, "balance"));
			}
			if (rows.length === 0) {
				// A failed refresh over stale-but-unusable data: the error is the
				// only useful thing left to show.
				if (props.phase === "error") {
					return react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.usage.loadFailed", { error: asText(props.error) || "?" }) });
				}
				return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.noData") });
			}
			return react_jsx_runtime.jsx("div", {
				style: PS.usageBox,
				children: [
					react_jsx_runtime.jsx("div", {
						style: PS.usageHead,
						children: react_jsx_runtime.jsx("span", { style: PS.usageLabel, children: t("cfg.usage") })
					}, "usage-head"),
					// The design keeps the previous snapshot visible on a failed
					// refresh ("only the error line appears"): the error goes above
					// the stale rows so a later failure stays visible after any
					// successful load.
					props.phase === "error"
						? react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.usage.loadFailed", { error: asText(props.error) || "?" }) })
						: null,
					...rows
				]
			});
		}
