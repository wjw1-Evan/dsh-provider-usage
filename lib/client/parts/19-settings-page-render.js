			const failoverSection = react_jsx_runtime.jsx("section", {
				style: PS.card,
				children: [
					react_jsx_runtime.jsx("div", {
						style: PS.row,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.failover.title") }),
							react_jsx_runtime.jsx("span", {
								style: { ...PS.hint, marginLeft: "auto", padding: "1px 8px", border: "1px solid currentColor", borderRadius: 999 },
								children: t(failoverOn ? "cfg.failover.autoBadge" : "cfg.failover.offBadge")
							}),
						react_jsx_runtime.jsx("button", {
							type: "button",
							className: "dpu-cfg-button",
							style: { ...PS.button, ...PS.buttonSmall, marginLeft: 8, ...(busy.save || busy.reload || busy.reset || busy.failover ? PS.buttonDisabled : {}) },
								disabled: busy.save || busy.reload || busy.reset || busy.failover,
								onClick: () => toggleFailover(),
								children: busy.failover ? t("cfg.failover.toggling") : t(failoverOn ? "cfg.failover.turnOff" : "cfg.failover.turnOn")
							})
						]
					}),
					react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.lead") }),
					// Show the notice on every failed status read: the previous live
					// status keeps rendering below, but it is stale and would silently
					// hide a dead endpoint. The reduced snapshot embedded in the usage
					// answer is different — an older host half ANSWERS through it — so
					// it suppresses the notice (the partial hint covers that case).
					failover.phase === "error" && usageFailover === null
						? react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.failover.statusUnavailable") })
						: null,
					!failoverOn
						? react_jsx_runtime.jsx("p", { style: PS.warn, children: t("cfg.failover.disabledHint") })
						: null,
					failoverOn && failoverComplete && failoverStatus.enabled === false
						? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.runtimeOff") })
						: null,
					// A reduced snapshot cannot prove the runtime is off; the switch may
					// simply be talking to an older host half. Ask for a restart instead.
					failoverOn && failoverStatus !== null && !failoverComplete
						? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.partial") })
						: null,
					failoverCurrents.length > 1
						? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.currentManyNow", {
							n: failoverCurrents.reduce((total, route) => total + route.count, 0),
							routes: failoverCurrents.map((route) => route.provider + "/" + route.model).join(", ")
						}) })
						: failoverCurrents.length === 1
							? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.currentNow", { to: failoverCurrents[0].provider + "/" + failoverCurrents[0].model }) })
							: failoverCurrent
								? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.currentNow", { to: failoverCurrent.provider + "/" + failoverCurrent.model }) })
								: null,
					failoverActives.length === 1
						? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.activeNow", { to: failoverActives[0].active.provider + "/" + failoverActives[0].active.model }) })
						: failoverActives.length > 1
							? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.activeManyNow", {
								n: failoverActives.length,
								routes: failoverActives.map((entry) => entry.active.provider + "/" + entry.active.model).join(", ")
							}) })
							: null,
					failoverComplete ? react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.failover.chain") }) : null,
					failoverComplete
						? failoverChain.length === 0
							? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.chainEmpty") })
							: react_jsx_runtime.jsx("div", {
								style: { display: "flex", flexDirection: "column", gap: 4 },
								children: failoverChain.map((route, index) => react_jsx_runtime.jsx("div", {
									style: PS.row,
									children: [
										react_jsx_runtime.jsx("span", { style: PS.mono, children: (index + 1) + ". " + route.provider + "/" + route.model }),
										route.usage ? react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" }, children: route.usage }) : null
									]
								}, route.provider + "::" + route.model))
							})
						: null,
					failoverComplete ? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.chainHint") }) : null,
					failoverComplete ? react_jsx_runtime.jsx("div", {
						style: PS.row,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.failover.health") }),
							typeof failover.at === "number" && failover.at > 0
								? react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" }, children: t("cfg.failover.updatedAt", { time: formatClock(failover.at) }) })
								: null,
							react_jsx_runtime.jsx("button", {
								type: "button",
								className: "dpu-cfg-button dpu-cfg-danger",
								style: { ...PS.dangerButton, marginLeft: typeof failover.at === "number" && failover.at > 0 ? "8px" : "auto", ...(busy.reset || failoverStatus === null ? PS.buttonDisabled : {}) },
								disabled: busy.reset || failoverStatus === null,
								onClick: () => { void resetFailover(); },
								children: busy.reset ? t("cfg.failover.resetting") : t("cfg.failover.reset")
							})
						]
					}) : null,
					failoverComplete
						? failoverHealth.length === 0
							? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.healthy") })
							: failoverHealth.map((record) => {
								const expiry = record.blocked === true
									? t("cfg.failover.blockedUntil", { time: formatDateTime(record.blockedUntil) })
									: record.halfOpen === true
										? t("cfg.failover.halfOpen")
										: t("cfg.failover.recovered");
								return react_jsx_runtime.jsx("div", {
									style: { ...PS.row, alignItems: "baseline" },
									children: [
										react_jsx_runtime.jsx("span", { style: PS.mono, children: record.provider }),
										react_jsx_runtime.jsx("span", { style: PS.warn, children: record.code || "?" }),
										react_jsx_runtime.jsx("span", { style: PS.hint, children: expiry }),
										record.strikes > 0
											? react_jsx_runtime.jsx("span", { style: PS.hint, children: t("cfg.failover.strikes", { n: record.strikes }) })
											: null
									]
								}, record.provider);
							})
						: null,
					failoverComplete
						? failoverLast === null
							? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.noDecision") })
							: react_jsx_runtime.jsx("p", {
								style: PS.hint,
								children: failoverLast.from && failoverLast.to
									? t("cfg.failover.lastDecision", {
										from: failoverLast.from.provider + "/" + failoverLast.from.model,
										to: failoverLast.to.provider + "/" + failoverLast.to.model,
										reason: failoverReasonLabel(t, failoverLast.reason)
									})
									: t("cfg.failover.lastRecovered", { to: failoverLast.to ? failoverLast.to.provider + "/" + failoverLast.to.model : "?" })
							})
						: null,
					failoverStatus && failoverStatus.lastError && failoverStatus.lastError.message
						? react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.failover.lastError", { error: failoverStatus.lastError.message }) })
						: null
				]
			});

			const messageStyle = message === null
				? PS.info
				: message.kind === "ok" ? PS.ok : message.kind === "warn" ? PS.warn : message.kind === "err" ? PS.err : PS.info;

			return react_jsx_runtime.jsx("div", {
				className: "dpu-cfg",
				style: PS.wrap,
				children: [
					react_jsx_runtime.jsx("section", {
						style: PS.card,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.title") }),
							react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.lead") }),
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.providers") }),
									typeof usage.at === "number" && usage.at > 0
										? react_jsx_runtime.jsx("span", {
											style: { ...PS.hint, marginLeft: "auto" },
											children: t("cfg.usage.updatedAt", { time: formatClock(usage.at) })
										}, "usage-updated")
										: react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" } }, "usage-updated"),
									react_jsx_runtime.jsx("button", {
										type: "button",
										className: "dpu-cfg-button",
										style: usage.phase === "loading"
											? { ...PS.button, ...PS.buttonSmall, ...PS.buttonDisabled }
											: { ...PS.button, ...PS.buttonSmall },
										disabled: usage.phase === "loading",
										onClick: () => { void loadUsage(true); },
										children: usage.phase === "loading" ? t("cfg.usage.refreshing") : t("cfg.usage.refresh")
									}, "usage-refresh")
								]
							}),
							react_jsx_runtime.jsx("div", {
								style: { display: "flex", flexDirection: "column", gap: 8 },
								children: providerCards
							})
						]
					}),
					failoverSection,
					react_jsx_runtime.jsx("section", {
						style: PS.card,
						children: [
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("button", {
										className: "dpu-cfg-button dpu-cfg-primary",
										style: disabled ? { ...PS.buttonPrimary, ...PS.buttonDisabled } : PS.buttonPrimary,
										disabled: disabled,
										onClick: save,
										children: busy.save ? t("cfg.saving") : t("cfg.save")
									}),
									react_jsx_runtime.jsx("button", {
										className: "dpu-cfg-button",
										style: disabled ? { ...PS.button, ...PS.buttonDisabled } : PS.button,
										disabled: disabled,
										onClick: onReload,
										children: busy.reload ? t("cfg.reloading") : t("cfg.reload")
									}),
									dirty ? react_jsx_runtime.jsx("span", { style: PS.warn, children: t("cfg.unsaved") }) : null,
									react_jsx_runtime.jsx("span", {
										style: { ...PS.hint, marginLeft: "auto" },
										children: t("cfg.revision", { n: state.revision })
									})
								]
							}),
							message === null ? null : react_jsx_runtime.jsx("p", { style: messageStyle, children: message.text })
						]
					})
				]
			});
		}

