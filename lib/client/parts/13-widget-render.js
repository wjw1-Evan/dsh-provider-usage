				const compact = view.mode === "compact";
				const rows = [];
				if (provider.status === "ok") {
					for (const win of providerWindows(provider)) {
						const track = react_jsx_runtime.jsx("div", {
							className: "dpu-track",
							children: react_jsx_runtime.jsx("div", {
								className: "dpu-fill",
								style: {
									width: Math.max(0, Math.min(100, Number.isFinite(win.percent) ? win.percent : 0)) + "%",
									// A non-zero share below one pixel of track used to
									// vanish entirely; keep a sliver so "a little usage"
									// never reads as "no usage".
									...(win.percent > 0 ? { minWidth: "2px" } : {}),
									background: fillColor(win.percent)
								}
							})
						});
						const statusChip = windowStatusText(t, win);
						const usageText = formatUsagePair(t, win);
						// Token totals are a bottom summary (providerTokenLine);
						// the row only carries a used/cap metric when one exists.
						const metricText = usageText;
						const metricTitle = usageMetricTitle(t, win, usageText);
						if (compact) {
							const label = windowLabel(t, win);
							const period = win.key === "rolling" ? "five-hour" : win.key;
							const short = ["five-hour", "weekly", "monthly", "mcp"].includes(period)
								&& (!win.labelKey || win.labelKey === "window." + win.key || win.labelKey === "window." + period)
								? t("compact." + period) : label;
							const reset = timeSlotText(t, win);
							const percent = formatPercent(win.percent) + "%";
							const detail = [label, percent, metricTitle, timeSlotTitle(t, win) || reset].filter(Boolean).join(" · ");
							const jsx = react_jsx_runtime.jsx;
							rows.push(jsx("div", {
								className: "dpu-compact-row", title: detail, role: "group", "aria-label": detail,
								children: [
									jsx("span", { children: short }),
									track,
									jsx("b", { children: percent }),
									jsx("span", { className: statusChip ? windowStatusClass(win.status) : "dpu-compact-reset",
										children: statusChip || reset })
								]
							}, win.key));
							continue;
						}
						const elapsed = timeElapsedFraction(win.resetsAt, win.windowMs);
						// The projected exhaustion date follows the window's metric
						// (OpenCode GO reports it for weekly and monthly; Command
						// Code's monthly projection is the legacy single one).
						const projectionText = windowProjectionText(t, win, provider.meta);
						rows.push(react_jsx_runtime.jsx("div", {
							className: "dpu-row",
							children: [
								react_jsx_runtime.jsx("div", {
									className: "dpu-row-label",
									children: [
										react_jsx_runtime.jsx("b", { children: windowLabel(t, win) }),
										...(metricText === "" ? [] : [react_jsx_runtime.jsx(MetricTip, {
											className: "dpu-row-tokens" + (projectionText === "" ? "" : " dpu-inline"),
											text: metricTitle,
											children: metricText
										})]),
										...(projectionText === "" ? [] : [react_jsx_runtime.jsx("span", {
											className: "dpu-row-projection",
											title: t("window.projection.title"),
											children: projectionText
										})]),
										react_jsx_runtime.jsx("span", {
											className: "dpu-row-time",
											title: timeSlotTitle(t, win),
											children: timeSlotText(t, win)
										}),
										react_jsx_runtime.jsx("span", {
											className: "dpu-row-value",
											children: [
												react_jsx_runtime.jsx("b", { children: formatPercent(win.percent) + "%" }),
												statusChip === "" ? null : react_jsx_runtime.jsx("span", {
													className: windowStatusClass(win.status),
													children: statusChip
												})
											]
										})
									]
								}),
								react_jsx_runtime.jsx("div", {
									className: "dpu-meta",
									children: [
										react_jsx_runtime.jsx("div", {
											className: "dpu-bars",
											children: [
												track,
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
								})
							]
						}, win.key));
					}
				}

				const body = [];
				if (provider.status === "error") {
					const message = asText(provider.error) || t("status.error");
					// An account that simply lacks the OpenCode GO subscription
					// gets an actionable, localized line; the raw vendor answer
					// stays in the tooltip for diagnostics.
					const text = provider.code === "no-subscription" ? t("error.no-subscription") : message;
					body.push(react_jsx_runtime.jsx("div", {
						className: "dpu-provider-error dpu-retry",
						role: "button",
						tabIndex: 0,
						title: message + " · " + t("error.retry"),
						onClick: forceRefresh,
						onKeyDown: retryKeyDown,
						children: text
					}, "error"));
				} else if (rows.length === 0) {
					// A balance-only provider (DeepSeek) has no windows by design:
					// its split line replaces the "no data" note.
					const note = providerBalanceNote(t, provider);
					body.push(note !== null ? note : react_jsx_runtime.jsx("div", { className: "dpu-provider-error", children: t("widget.noData") }, "empty"));
				} else {
					body.push(react_jsx_runtime.jsx(react.Fragment, { children: rows }, "rows"));
					const quota = !compact && providerWindows(provider).find(w => w.key?.startsWith("copilot-") && Number.isFinite(w.remaining));
					if (quota) body.push(react_jsx_runtime.jsx("div", {
						className: "dpu-provider-meta", children: t("window.credits.left", { remaining: formatCreditValue(quota.remaining) })
					}, "remaining"));
				}
				// OpenCode GO / Command Code move their monthly token total here,
				// under the windows, matching GLM's seven-day summary line.
				const tokenSummary = compact ? null : providerTokenLine(t, provider);
				if (tokenSummary !== null) body.push(tokenSummary);
				// GLM, Command Code (DeepSeek models) and OpenCode GO (its DeepSeek
				// models only) name their peak window in a footer, plus whether
				// "now" falls inside it: off-peak reads as a neutral chip, peak as
				// an amber one.
				// GLM's seven-day cache/off-peak summary and its available reset
				// cards sit between the quota rows and the peak-hours footer. They
				// share one wrapping row so the card stays a single line while
				// there is room and falls back to two lines on narrow widths.
				const stats = compact ? null : glmStatsLine(t, provider.meta);
				const resets = glmResetLine(t, provider.meta);
				if (stats !== null && resets !== null) {
					body.push(react_jsx_runtime.jsx("div", {
						className: "dpu-glm-meta",
						children: [stats, resets]
					}, "glm-meta"));
				} else if (stats !== null) {
					body.push(stats);
				} else if (resets !== null) {
					body.push(resets);
				}
				const peak = compact ? null : peakHintFor(provider, t, nowMs);
				if (peak !== null) body.push(peak);
				if (view.mode === "pro" && view.history && provider.status === "ok" && !isLocalSnapshot(provider)) {
					body.push(...trend(t, provider, history, dates));
				}

				const balanceBadge = balance !== null || showDelta
					? canRecharge
						? react_jsx_runtime.jsx("a", {
							className: balanceClass + " dpu-recharge",
							title: t("balance.recharge.title"),
							href: OPENCODE_CONSOLE_URL,
							target: "_blank",
							rel: "noreferrer",
							onClick: rechargeClick,
							children: showDelta && balance !== null
								? react_jsx_runtime.jsx(AnimatedBalance, {
									value: balance.amount,
									currency: balance.currency,
									delta
								})
								: showDelta ? formatSignedMoney(delta) : balanceText
						}, "balance")
						: react_jsx_runtime.jsx("span", {
							className: balanceClass,
							title: balanceTitle,
							children: showDelta && balance !== null
								? react_jsx_runtime.jsx(AnimatedBalance, {
									value: balance.amount,
									currency: balance.currency,
									delta
								})
								: showDelta ? formatSignedMoney(delta) : balanceText
						}, "balance")
					: balanceError !== ""
						? react_jsx_runtime.jsx("span", {
							className: "dpu-provider-balance dpu-muted",
							title: t("balance.none.title", { error: balanceError }),
							children: t("balance.none")
						}, "balance-error")
						: balanceSetup
							? react_jsx_runtime.jsx("span", {
								className: "dpu-balance-setup",
								role: "button",
								tabIndex: 0,
								title: balanceSetupTitle,
								onClick: activateBalanceSetup,
								onKeyDown: balanceSetupKeyDown,
								children: t("balance.setup")
							}, "balance-setup")
							: balanceMissing
								? react_jsx_runtime.jsx("span", {
									className: "dpu-provider-balance dpu-muted",
									title: t("balance.missing.title"),
									children: t("balance.missing")
								}, "balance-missing")
								: null;
				const deltaChip = showDelta
					? react_jsx_runtime.jsx("span", {
						// Decorative: the badge's tooltip carries the same delta.
						"aria-hidden": "true",
						className: "dpu-balance-float " + (delta.amount < 0 ? "dpu-down-text" : "dpu-up-text"),
						title: balanceTitle,
						children: formatDeltaShort(delta)
					}, "delta")
					: null;

				return react_jsx_runtime.jsx("div", {
					className: "dpu-provider",
					children: [
						// The header is a row: the collapse button and, beside it, the balance
						// controls. A link or a role="button" control must never sit inside a
						// <button> (invalid HTML, and its click toggled the card as well).
						react_jsx_runtime.jsx("div", {
							className: "dpu-provider-row",
							children: [
								react_jsx_runtime.jsx("button", {
									type: "button",
									className: "dpu-provider-head",
									onClick: () => toggleProvider(provider.id),
									title: providerTitle(t, provider),
									"aria-expanded": !isCollapsed,
									children: [
								providerLogo(provider),
								react_jsx_runtime.jsx("span", {
									className: "dpu-provider-name",
									children: asText(provider.name) || t("provider." + provider.id)
								}),
								accountBadge,
								compact ? null : planBadge,
								fallbackBadge,
								regionBadge,
								pctText === "" || (compact && !isCollapsed && rows.length) ? null : react_jsx_runtime.jsx("span", {
									className: "dpu-provider-pct",
									children: pctText
								})
							]
						}, "head"),
						balanceBadge === null && deltaChip === null ? null : react_jsx_runtime.jsx("div", {
							className: "dpu-provider-side",
							children: [balanceBadge, deltaChip]
						}, "side")
							]
						}, "row"),
						isCollapsed ? null : react_jsx_runtime.jsx("div", { className: "dpu-provider-body", children: body }, "body")
					]
				}, provider.id);
			});

			// DSH owns the update: the badge only drives its plugin manager. A
			// version this browser already applied stays hidden until the Host
			// restarts and reports it as the current version. Only a copy the host
			// explicitly reports as manager-owned (`managed: true`) gets the button:
			// a linked checkout, and any copy whose install source the host cannot
			// name, gets the restart/manual hint instead of an update that must fail.
			const updateMeta = data && typeof data.update === "object" ? data.update : null;
			const updateLatest = updateMeta !== null && updateMeta.available === true
				&& typeof updateMeta.latest === "string" && updateMeta.latest !== ""
				? updateMeta.latest
				: "";
			const updateManaged = updateMeta !== null && updateMeta.managed === true;
			// A version the user skipped stays quiet until a newer release
			// appears; the restart reminder of a linked checkout is a fact, not
			// an offer, so it is never skipped.
			const updateSkipped = updateLatest !== "" && readSkippedUpdateVersion() === updateLatest;
			const appliedUpdate = updateMeta !== null ? readAppliedUpdate() : null;
			const localUpdate = updateMeta !== null
				&& (updateMeta.restartRequired === true || (!updateSkipped && !updateManaged && updateLatest !== ""))
				? localUpdateBadge(t, updateMeta)
				: null;
			const updateInfo = localUpdate === null && updateLatest !== "" && updateManaged && !updateSkipped
				&& (updateRun === null || updateRun.phase !== "restart")
				&& (updateRun !== null || appliedUpdate === null || appliedUpdate.version !== updateLatest)
				? { latest: updateLatest }
				: null;
			const updateText = updateBadge(t, updateInfo, updateRun);
			// The chip forms of the badge. A restart that is still pending —
			// right after the install, or after a page reload (the applied marker
			// says so) — is a reminder with a tooltip, not a button that does
			// nothing; it reads like the linked checkout's own restart chip.
			const updateChip = localUpdate !== null
				? localUpdate
				: updateRun !== null && updateRun.phase === "restart"
					? { text: t("update.restart"), title: updateText.title }
					: updateRun === null && appliedUpdate !== null && appliedUpdate.restartRequired === true
						&& appliedUpdate.version === updateLatest && updateMeta.restartRequired !== true
						? { text: t("update.restartChip"), title: t("update.restart.title", { v: updateLatest }) }
						: null;
			/** What a screen reader is told when the state changes (polite live region). */
			const announce = visibleError !== null
				? visibleError + " · " + t("error.retry")
				: updateRun !== null ? updateText.text + ". " + updateText.title : "";

			/** Badge click: confirm once, then let DSH's plugin manager update. */
			const updateAction = async () => {
				if (updateInfo === null) return;
				if (updateRun && updateRun.phase === "done") {
					// The update is installed: the reload is what makes the new
					// client bundle active, so the badge's click does it instead
					// of doing nothing.
					try {
						if (typeof window !== "undefined" && window.location) window.location.reload();
					} catch (_error) {
						// an embedding host without a reloadable location: no-op
					}
					return;
				}
								// A running installation owns the badge: a click must not make the
				// UI look cancelled while the request is still in flight.
				if (updateRun && updateRun.phase === "running") return;
				if (updateRun && updateRun.phase === "failed") {
					openPluginUpdateTarget();
					return;
				}
				const version = updateInfo.latest;
				if (!updateRun || updateRun.phase !== "confirm") {
					setUpdateRun({ phase: "confirm", version });
					return;
				}
				if (updateBusyRef.current) return;
				updateBusyRef.current = true;
				setUpdateRun({ phase: "running", version, step: "checking" });
				try {
					const outcome = await requestDshUpdate(pluginContext, version, (progress) => {
						const step = progress && typeof progress.step === "string" ? progress.step : "checking";
						setUpdateRun({ phase: "running", version, step });
					});
					if (outcome.ok) markUpdateApplied(version, outcome.restartRequired);
					if (outcome.ok && outcome.restartRequired) {
						setUpdateRun({ phase: "restart", version });
						return;
					}
					if (outcome.ok) {
						setUpdateRun({ phase: "done", version });
						return;
					}
					if (outcome.reason === "unavailable" && openPluginUpdateTarget()) {
						setUpdateRun(null);
						return;
					}
					const message = outcome.reason === "unavailable"
						? t("update.failed.unavailable")
						: (outcome.message || "");
					setUpdateRun({ phase: "failed", version, message, reason: outcome.reason });
				} finally {
					updateBusyRef.current = false;
				}
			};

			return react_jsx_runtime.jsx("div", {
				className: "dpu-widget",
				"data-mode": view.mode,
				children: [
					react_jsx_runtime.jsx("div", {
						className: "dpu-head",
						children: [
							react_jsx_runtime.jsx("div", {
								className: "dpu-headleft",
								children: [
									react_jsx_runtime.jsx("span", { className: "dpu-brand", children: t("widget.brand") })
								]
							}),
							react_jsx_runtime.jsx("div", {
								className: "dpu-headright",
								children: [
									(updateChip === null
										? null
										: react_jsx_runtime.jsx(InstantTip, {
											className: "dpu-update",
											text: updateChip.title,
											maxWidth: 300,
											children: updateChip.text
										})),
									(updateInfo === null
										? null
										: react_jsx_runtime.jsx("button", {
											type: "button",
											className: "dpu-update",
											"data-phase": updateRun ? updateRun.phase : undefined,
											onClick: updateAction,
											title: updateText.title,
											"aria-label": updateText.title,
											children: updateText.text
										})),
									// `staleShown` is kept in step with the document's own flag and also covers
									// a document kept through a failed read.
									(data && (data.servedStale === true || staleShown)
										? react_jsx_runtime.jsx("span", {
											className: "dpu-stale",
											title: staleBadgeTitle(t, data, freshAtRef.current, lastFreshAt),
											children: t("widget.stale")
										})
										: null),
									react_jsx_runtime.jsx("button", {
										type: "button",
										className: "dpu-refresh",
										// A refresh the user asked for shows progress and cannot be
										// stacked; the poll behind the numbers leaves the button alone.
										disabled: refreshing,
										"aria-busy": refreshing ? true : undefined,
										onClick: () => { if (!refreshing) setStamp((n) => n + 1); },
										title: lastFreshAt > 0
											? t("refresh.last", { time: formatClock(lastFreshAt, unitLocaleOf(t)) })
											: undefined,
										children: t("refresh")
									}),
									react_jsx_runtime.jsx("button", {
										className: "dpu-settings",
										onClick: openPluginSettings,
										title: t("settings.title"),
										children: t("settings")
									})
								]
							})
						]
					}),
					// Screen readers hear state changes here (a failed read, the update
					// flow) without ever reading the rolling balance frame by frame.
					react_jsx_runtime.jsx("span", { className: "dpu-sr-only", role: "status", "aria-live": "polite", children: announce }, "announce"),
					sections.length > 0 ? react_jsx_runtime.jsx("div", { className: "dpu-providers", children: sections }) : null,
					visibleError ? react_jsx_runtime.jsx("div", {
						className: "dpu-err dpu-retry",
						role: "button",
						tabIndex: 0,
						title: t("error.retry"),
						onClick: forceRefresh,
						onKeyDown: retryKeyDown,
						children: visibleError
					}) : null,
					!error && data === null ? react_jsx_runtime.jsx("div", { className: "dpu-ok", children: t("loading") }) : null,
					data !== null && allRows.length === 0
						? react_jsx_runtime.jsx("div", { className: "dpu-err", children: t("noProviders") })
						: null,
					hiddenCount > 0 || (data && allRows.length === 0 && !visibleError)
						? react_jsx_runtime.jsx("button", {
							className: "dpu-add", type: "button", onClick: openPluginSettings,
							title: allRows.filter(needsSetup).map(row => asText(row.name)).join(" · "),
							children: providers.length ? t("view.add", { n: hiddenCount }) : t("view.start")
						}) : null
				]
			});
		}
