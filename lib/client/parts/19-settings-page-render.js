			const messageStyle = message === null
				? PS.info
				: message.kind === "ok" ? PS.ok : message.kind === "warn" ? PS.warn : message.kind === "err" ? PS.err : PS.info;

			const extras = extraSettings({ t, form, server, detected, usage, disabled, update, errors: accountErrors, discovery: detection.extras });
			const listed = providerCards.filter((_, i) => inList(orderedDefinitions[i].id));
			const other = providerCards.filter((_, i) => !inList(orderedDefinitions[i].id));
			const stack = { display: "flex", flexDirection: "column", gap: 8 };
			return react_jsx_runtime.jsx("div", {
				className: "dpu-cfg",
				style: PS.wrap,
				children: [
					react_jsx_runtime.jsx("section", {
						style: PS.card,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.title") }),
							react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.lead") }),
							react_jsx_runtime.jsx("button", {
								type: "button", className: "dpu-cfg-button", style: { ...PS.button, alignSelf: "flex-start" },
								onClick: event => {
									const section = event.currentTarget.closest(".dpu-cfg")?.querySelector(".dpu-extra-accounts");
									if (section) section.open = true;
									section?.focus();
									section?.scrollIntoView({ block: "start" });
								},
								children: t("extra.jump")
							}),
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.providers") }),
									typeof usage.at === "number" && usage.at > 0
										? react_jsx_runtime.jsx("span", {
											style: { ...PS.hint, marginLeft: "auto" },
											children: t("cfg.usage.updatedAt", { time: formatClock(usage.at, unitLocaleOf(t)) })
										}, "usage-updated")
										: react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" } }, "usage-updated"),
									// The numbers on screen are the host's last good read: say so here
									// too (the widget's chip and tooltip) instead of letting 「更新于」
									// vouch for them.
									usage.data !== null && usage.data.servedStale === true
										? react_jsx_runtime.jsx("span", {
											className: "dpu-stale",
											title: staleBadgeTitle(t, usage.data, usageFreshAtRef.current, usage.at),
											children: t("widget.stale")
										}, "usage-stale")
										: null,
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
							// A new release is explained here — release notes, skip this
							// version — while the update itself still starts from the widget's
							// badge, which owns the two-click confirmation.
							react_jsx_runtime.jsx(UpdateRow, {
								t: t,
								update: usage.data !== null && typeof usage.data.update === "object" ? usage.data.update : null,
								onChanged: () => usageRefreshStore.publish()
							}, "update-row"),
							react_jsx_runtime.jsx("div", {
								className: "dpu-provider-list", style: stack,
								children: listed.length || extras.listed.length ? [...listed, ...extras.listed]
									: react_jsx_runtime.jsx("p", { style: PS.hint, children: t("extra.empty") })
							})
						]
					}),
					react_jsx_runtime.jsx("details", {
						className: "dpu-extra-accounts", tabIndex: -1, style: { ...PS.card, display: "block" },
						children: [
							react_jsx_runtime.jsx("summary", { style: { ...PS.title, display: "list-item", cursor: "pointer" }, children: t("extra.title") }),
							react_jsx_runtime.jsx("div", { style: { ...stack, marginTop: 12 }, children: [...extras.more, ...other] })
						]
					}),
					react_jsx_runtime.jsx("section", {
						style: PS.card,
						children: [
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("button", {
										className: "dpu-cfg-button dpu-cfg-primary",
										style: disabled || credentialInvalid || extraInvalid ? { ...PS.buttonPrimary, ...PS.buttonDisabled } : PS.buttonPrimary,
										disabled: disabled || credentialInvalid || extraInvalid,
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
									extraInvalid ? react_jsx_runtime.jsx("span", { style: PS.err, children: t("extra.blocked") }, "extra-blocked") : null,
									// An invalid credential ref also blocks the save. The
									// reason is spelled out under the field and counted here.
									credentialInvalid
										? react_jsx_runtime.jsx("span", { style: PS.err, children: t("cfg.credential.blocked", { n: Object.keys(credentialErrors).length }) }, "credential-blocked")
										: null,
									react_jsx_runtime.jsx("span", {
										style: { ...PS.hint, marginLeft: "auto" },
										children: t("cfg.revision", { n: state.revision })
									})
								]
							}),
					// Always in the DOM, empty when idle: a live region that exists before
					// its text changes is announced reliably by every screen reader.
					react_jsx_runtime.jsx("p", { style: messageStyle, role: "status", children: message === null ? "" : message.text }, "message")
						]
					})
				]
			});
		}
