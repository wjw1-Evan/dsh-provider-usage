			const messageStyle = message === null
				? PS.info
				: message.kind === "ok" ? PS.ok : message.kind === "warn" ? PS.warn : message.kind === "err" ? PS.err : PS.info;

			const extras = extraSettings({ t, form, server, detected, usage, disabled, update, errors: accountErrors, discovery: detection.extras, newVendor, setNewVendor, canLink, link, drafts, matches });
			const jsx = react_jsx_runtime.jsx;
			const online = [
				...visibleDefinitions.map(def => form[def.enabledKey]),
				...(form.extraAccounts?.accounts || []).map(row => row.enabled)
			];
			const nav = (display, label) => jsx("button", {
				type: "button", "aria-pressed": showDisplay === display,
				className: "dpu-cfg-button", onClick: () => setShowDisplay(display),
				children: [t(label), !display && dirty ? jsx("span", { title: t("cfg.unsaved"), children: " •" }) : null]
			}, label);
			const invalid = credentialInvalid || extraInvalid;
			const stack = { display: "flex", flexDirection: "column", gap: 8 };
			return react_jsx_runtime.jsx("div", {
				className: "dpu-cfg",
				style: PS.wrap,
				children: [
					jsx("div", { className: "dpu-settings-nav", role: "group", "aria-label": t("cfg.title"),
						children: [nav(false, "cfg.providers"), nav(true, "view.label")] }),
					react_jsx_runtime.jsx("section", {
						style: { ...PS.card, display: showDisplay ? "none" : "flex" },
						children: [
							react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.lead") }),
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									jsx("div", { style: PS.title, children: t("cfg.accountCount", { enabled: online.filter(Boolean).length, total: online.length }) }),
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
							form.extraAccounts ? jsx("div", { style: PS.row, children: [
								jsx("input", {
									type: "search", className: "dpu-cfg-input", style: { ...PS.input, flex: "1 1 140px" },
									placeholder: t("cfg.search"), "aria-label": t("cfg.search"), value: search,
									onChange: event => setSearch(event.target.value) }),
								jsx("button", {
									className: "dpu-cfg-button", type: "button", style: PS.button,
									onClick: openMore, children: "＋ " + t("cfg.manage") })
							] }) : null,
							// A new release is explained here — release notes, skip this
							// version — while the update itself still starts from the widget's
							// badge, which owns the two-click confirmation.
							react_jsx_runtime.jsx(UpdateRow, {
								t: t,
								update: usage.data !== null && typeof usage.data.update === "object" ? usage.data.update : null,
								onChanged: () => usageRefreshStore.publish()
							}, "update-row"),
							react_jsx_runtime.jsx("div", {
								className: "dpu-provider-list", ref: accountList, style: stack,
								children: [
									react_jsx_runtime.jsx("div", {
										className: "dpu-listed-accounts", style: stack,
										children: listed.length || extras.listed.length ? [...listed, ...extras.listed]
											: query ? jsx("div", { style: PS.row, children: [
												jsx("span", { style: PS.hint, children: t("cfg.noResults") }),
												jsx("button", {
													type: "button", className: "dpu-cfg-button", style: PS.button,
													onClick: () => setSearch(""), children: t("cfg.clearSearch") })
											] }) : jsx("p", { style: PS.hint, children: t("extra.empty") })
									}),
									react_jsx_runtime.jsx("details", {
										className: "dpu-extra-accounts",
										ref: element => {
											if (element && !element.dataset.initialized) {
												element.dataset.initialized = "true";
												if (!online.length && !extras.listed.length && !query) element.open = true;
											}
											moreSection.current = element;
										},
										children: [
											react_jsx_runtime.jsx("summary", {
												style: { ...PS.title, display: "list-item", cursor: "pointer", padding: "6px 0" },
												children: t("extra.title")
											}),
											react_jsx_runtime.jsx("div", { style: { ...stack, marginTop: PS_GAP.row }, children: extras.more })
										]
									})
								]
							})
						]
					}),
					react_jsx_runtime.jsx("section", {
						className: "dpu-save-bar", "data-pending": dirty || invalid,
						style: { ...PS.card, display: showDisplay ? "none" : "flex", padding: "10px 12px",
							gap: message ? PS_GAP.row : 0, position: dirty || invalid ? "sticky" : "static", bottom: 0, zIndex: 2 },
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
									invalid ? jsx("button", {
										type: "button", style: { ...PS.button, ...PS.buttonSmall },
										className: "dpu-cfg-button", onClick: findError, children: t("cfg.findError") }) : null
								]
							}),
					// Always in the DOM, empty when idle: a live region that exists before
					// its text changes is announced reliably by every screen reader.
					react_jsx_runtime.jsx("p", { style: messageStyle, role: "status", children: message === null ? "" : message.text }, "message")
						]
					}),
					jsx("div", { hidden: !showDisplay, children: controls })
				]
			});
		}
