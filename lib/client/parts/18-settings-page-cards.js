			/**
			 * Re-check the console balance: re-read the detection report
			 * (configured / reason) and force one upstream usage read, so a
			 * sign-in the user just completed shows up without restarting DSH.
			 * The settings reload is skipped while the form is dirty so
			 * unsaved edits are not discarded — the forced usage read alone
			 * still refreshes the balance row.
			 */
			const recheckBalance = async () => {
				if (!dirty) await reload(false);
				await loadUsage(true);
			};

			// Cards render in the saved order. Reordering works three ways, so a
			// shell without HTML5 drag (touch, Firefox proton, embedded webviews)
			// always has a path: drag a card header onto another card, drop it
			// anywhere over a card, or tap the header's ▲/▼ buttons. The order is
			// written into `providerOrder` and saved with the next settings save.
			const orderedDefinitions = providerOrderFromForm(form.providerOrder)
				.map((id) => PROVIDER_FORMS.find((definition) => definition.id === id))
				.filter(Boolean);
			const currentOrder = orderedDefinitions.map((definition) => definition.id);
			const moveProvider = (fromId, toId) => {
				if (fromId === null || fromId === toId) return;
				const order = providerOrderFromForm(form.providerOrder);
				const from = order.indexOf(fromId);
				const to = order.indexOf(toId);
				if (from === -1 || to === -1) return;
				order.splice(to, 0, order.splice(from, 1)[0]);
				update("providerOrder", order);
			};
			const shiftProvider = (id, delta) => {
				const order = providerOrderFromForm(form.providerOrder);
				const from = order.indexOf(id);
				if (from === -1) return;
				const to = Math.max(0, Math.min(order.length - 1, from + delta));
				if (to === from) return;
				order.splice(to, 0, order.splice(from, 1)[0]);
				update("providerOrder", order);
			};
			/** Card-level drop zone: accepts a drop anywhere over the card. */
			const dropProps = (definition) => ({
				onDragOver: (event) => {
					try { event.preventDefault(); } catch (_error) {
						// dragging is best-effort on older shells
					}
				},
				onDrop: (event) => {
					try {
						event.preventDefault();
						// `text/plain` carries the id for engines that need payload.
						const fromId = event.dataTransfer && typeof event.dataTransfer.getData === "function"
							? event.dataTransfer.getData("text/plain")
							: "";
						moveProvider(fromId || dragProviderRef.current, definition.id);
					} catch (_error) {
						moveProvider(dragProviderRef.current, definition.id);
					}
					dragProviderRef.current = null;
					setDraggingId(null);
				}
			});
			/** Header drag handle: initiates the reorder drag. */
			const dragHandleProps = (definition) => ({
				draggable: !disabled,
				onDragStart: (event) => {
					dragProviderRef.current = definition.id;
					setDraggingId(definition.id);
					try {
						// Firefox refuses to start a drag without payload data.
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData("text/plain", definition.id);
					} catch (_error) {
						// engines without dataTransfer still reorder via the drop target
					}
				},
				onDragEnd: () => {
					dragProviderRef.current = null;
					setDraggingId(null);
				}
			});
			/** Small ghost button that shifts one provider up/down. */
			const shiftButton = (definition, delta, glyph, titleKey, blocked) => react_jsx_runtime.jsx("button", {
				type: "button",
				className: "dpu-cfg-ghost",
				"aria-label": t(titleKey),
				title: t(titleKey),
				disabled: disabled || blocked,
				onClick: () => shiftProvider(definition.id, delta),
				style: {
					border: "none",
					background: "transparent",
					padding: "0 3px",
					fontSize: "12px",
					lineHeight: "16px",
					cursor: blocked || disabled ? "default" : "pointer",
					color: blocked || disabled ? "var(--dsw-alias-label-tertiary, #8a8f98)" : "var(--dsw-alias-label-secondary, #a8adb8)"
				},
				children: glyph
			}, titleKey);
			const providerCards = orderedDefinitions.map((definition) => {
				const info = detected[definition.id] && typeof detected[definition.id] === "object" ? detected[definition.id] : {};
				const enabled = form[definition.enabledKey] === true;
				const statusLines = [];
				statusLines.push(info.configured === true ? t("cfg.status.configured") : t("cfg.status.notConfigured"));
				statusLines.push(enabled ? t("cfg.status.enabled") : t("cfg.status.disabled"));
				if (typeof info.credentialRef === "string" && info.credentialRef !== "") {
					// A two-host vendor (GLM, Kimi Code, MiniMax) can answer from
					// one of two plans on one machine; say whether the pinned ref,
					// the model route or the fallback order chose the key that
					// answered.
					const credentialSource = definition.region
						&& (info.credentialSource === "configured" || info.credentialSource === "route" || info.credentialSource === "fallback")
						? info.credentialSource
						: "";
					statusLines.push(credentialSource === "" ? info.credentialRef : info.credentialRef + " · " + t("cfg.credential." + credentialSource));
				}
				if (definition.region) {
					const mode = typeof info.region === "string" && info.region !== "" ? info.region : "auto";
					const detectedBase = typeof info.baseUrl === "string" ? info.baseUrl : "";
					// Auto mode asks the plan version implied by the vendor's model
					// route configured in Models; say which version that is instead
					// of leaving the line at a bare "auto-detect".
					const hinted = mode === "auto" && definition.region.hints.includes(info.regionHint) ? info.regionHint : "";
					const modeText = hinted === "" ? t("region." + mode) : t("region.auto") + " · " + t("region." + hinted);
					statusLines.push(t(REGION_STATUS_KEYS[definition.id]) + ": " + modeText + (mode === "custom" && detectedBase !== "" ? " · " + detectedBase : ""));
				}
				if (info.account && typeof info.account.name === "string" && info.account.name !== "") {
					statusLines.push(t("cfg.status.account") + ": " + info.account.name);
				}
				if (typeof info.error === "string" && info.error !== "") statusLines.push(info.error);

				const orderIndex = currentOrder.indexOf(definition.id);
				const children = [
					react_jsx_runtime.jsx("div", {
						style: { ...PS.providerHead, cursor: disabled ? undefined : "grab" },
						title: disabled ? undefined : t("cfg.order.hint"),
						...dragHandleProps(definition),
						children: [
							providerLogo({ id: definition.id }),
							react_jsx_runtime.jsx("span", { style: PS.providerName, children: t(definition.nameKey) }),
							shiftButton(definition, -1, "▲", "cfg.move.up", orderIndex <= 0),
							shiftButton(definition, 1, "▼", "cfg.move.down", orderIndex >= currentOrder.length - 1),
							react_jsx_runtime.jsx("label", {
								style: { ...PS.checkbox, marginLeft: "auto" },
								children: [
									react_jsx_runtime.jsx("input", {
										type: "checkbox",
										checked: enabled,
										disabled: disabled,
										onChange: (event) => update(definition.enabledKey, event.target.checked)
									}),
									t("cfg.enabled")
								]
							})
						]
					}),
					react_jsx_runtime.jsx(Field, {
						label: t("cfg.credential"),
						children: react_jsx_runtime.jsx("input", {
							className: "dpu-cfg-input",
							style: PS.input,
							type: "text",
							value: asText(form[definition.credentialKey]),
							disabled: disabled || !enabled,
							placeholder: typeof definition.credentialPlaceholderKey === "string" ? t(definition.credentialPlaceholderKey) : definition.credentialDefault,
							onChange: (event) => update(definition.credentialKey, event.target.value)
						})
					})
				];

				if (definition.region) {
					const spec = definition.region;
					// Auto is the host default and probes both versions; the
					// pinned choices skip the other host entirely.
					children.push(react_jsx_runtime.jsx(Field, {
						label: t(spec.labelKey),
						children: react_jsx_runtime.jsx("select", {
							className: "dpu-cfg-input",
							style: PS.input,
							value: asText(form[spec.key]) || "auto",
							disabled: disabled || !enabled,
							onChange: (event) => update(spec.key, event.target.value),
							children: spec.kinds.map((kind) => react_jsx_runtime.jsx("option", {
								value: kind,
								children: t(spec.optionPrefix + kind)
							}, kind))
						})
					}, definition.id + "-region"));
				}

				// Spending a reset card cannot be undone, so the switch sits
				// beside its lead rather than in a generic options block.
				if (definition.resetCards === true) {
					const autoOn = form.glmResetAutoUse === true;
					children.push(react_jsx_runtime.jsx("div", {
						style: PS.row,
						children: [
							react_jsx_runtime.jsx("label", {
								style: PS.checkbox,
								children: [
									react_jsx_runtime.jsx("input", {
										type: "checkbox",
										checked: autoOn,
										disabled: disabled || !enabled,
										onChange: (event) => update("glmResetAutoUse", event.target.checked)
									}),
									t("cfg.glm.autoRedeem")
								]
							}),
							react_jsx_runtime.jsx("select", {
								className: "dpu-cfg-input",
								style: { ...PS.input, ...PS.selectSmall, marginLeft: "auto" },
								value: asText(form.glmResetAutoUseBefore) || "5m",
								disabled: disabled || !enabled || !autoOn,
								onChange: (event) => update("glmResetAutoUseBefore", event.target.value),
								children: GLM_RESET_LEADS.map((lead) => react_jsx_runtime.jsx("option", {
									value: lead,
									children: t("glm.reset.lead." + lead)
								}, lead))
							})
						]
					}, "glm-auto-redeem"));
					children.push(react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.glm.autoRedeemHint") }, "glm-auto-redeem-hint"));
				}

				if (definition.console === true) {
					const consoleInfo = info.console && typeof info.console === "object" ? info.console : null;
					// Reading the top-up balance is always on (the host default);
					// the page only reports whether a credential was found.
					if (consoleInfo !== null) {
						const consoleFixable = consoleInfo.reason === "api-key" || consoleInfo.reason === "expired";
						children.push(react_jsx_runtime.jsx(StatusLine, {
							error: typeof consoleInfo.error === "string" && consoleInfo.error !== "",
							children: t("cfg.console.status") + ": " + (consoleInfo.configured === true ? t("cfg.status.configured") : t("cfg.status.notConfigured")) + (consoleInfo.source ? " · " + consoleInfo.source : "")
						}, "console-status"));
						if (consoleInfo.configured !== true || consoleFixable) {
							children.push(react_jsx_runtime.jsx(ConsoleGuide, {
								t: t,
								// A specific reason (API-key login, expired
								// session) names the fix in the guide's lead-in
								// instead of the generic hint.
								reason: consoleFixable ? consoleInfo.reason : "",
								disabled: disabled,
								onRecheck: recheckBalance
							}, "console-guide"));
						}
					}
				}

				children.push(react_jsx_runtime.jsx(StatusLine, {
					error: typeof info.error === "string" && info.error !== "",
					children: statusLines.join(" · ")
				}));

				// Live usage for this card, matched from the canonical snapshot
				// by provider id (the snapshot only carries enabled providers).
				const usageInfo = usage.data && Array.isArray(usage.data.providers)
					? usage.data.providers.find((candidate) => candidate && candidate.id === definition.id) ?? null
					: null;
				children.push(react_jsx_runtime.jsx(UsageSection, {
					t: t,
					enabled: enabled,
					provider: usageInfo,
					phase: usage.phase,
					error: usage.error
				}, "usage"));

				if (typeof definition.inviteUrl === "string" && definition.inviteUrl !== "") {
					children.push(react_jsx_runtime.jsx(InviteLink, { t: t, url: definition.inviteUrl }, "invite"));
				}

				return react_jsx_runtime.jsx("div", {
					style: {
						...PS.providerRow,
						opacity: draggingId === definition.id ? 0.45 : undefined,
						transition: "opacity .15s ease"
					},
					...dropProps(definition),
					children: children
				}, definition.id);
			});

			// The usage snapshot carries the same failover status. Using it as a
			// fallback keeps the card usable while a freshly updated client talks
			// to an older host half whose dedicated status route still fails.
			const usageFailover = usage.data && typeof usage.data.failover === "object" && usage.data.failover !== null
				? usage.data.failover
				: null;
			const failoverStatus = normalizeFailover(failover.data ?? usageFailover);
			const failoverComplete = failoverStatus !== null
				&& Array.isArray(failoverStatus.chain)
				&& Array.isArray(failoverStatus.health);
			const failoverHealth = failoverStatus && Array.isArray(failoverStatus.health) ? failoverStatus.health : [];
			const failoverChain = failoverStatus && Array.isArray(failoverStatus.chain) ? failoverStatus.chain : [];
			const failoverLast = failoverStatus && failoverStatus.lastDecision ? failoverStatus.lastDecision : null;
			const failoverCurrent = failoverStatus && failoverStatus.current
				&& typeof failoverStatus.current.provider === "string"
				&& typeof failoverStatus.current.model === "string"
				? failoverStatus.current
				: null;
			// Several conversations may use fallbacks at the same time: report the
			// count and every route instead of naming one arbitrary session.
			// Distinct routes the live conversations are on, so "in use" never
			// hides a second conversation on another model.
			const failoverCurrents = currentRoutes(failoverStatus);
			const failoverActives = failoverStatus && Array.isArray(failoverStatus.active)
				? failoverStatus.active.filter((entry) => entry && entry.active
					&& typeof entry.active.provider === "string" && entry.active.provider.length > 0
					&& typeof entry.active.model === "string" && entry.active.model.length > 0)
				: [];

