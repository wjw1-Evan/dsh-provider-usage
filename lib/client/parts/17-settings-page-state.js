		/**
		 * The configuration page itself. Mounted only for `view: "page"`.
		 *
		 * Mount → GET /provider-usage/settings → `phase: "ready"` with the
		 * redacted `value` and the non-network `detection` report. Save POSTs
		 * only the changed fields; 409 shows a reload hint, 503 explains the
		 * missing settings descriptor.
		 */
		function SettingsPage(props) {
			const t = translateFor(props);
			const [state, setState] = react.useState({ phase: "loading", revision: 0, value: {}, detection: null, error: null });
			const [form, setForm] = react.useState(emptyForm);
			const [busy, setBusy] = react.useState({ save: false, reload: false });
			const [message, setMessage] = react.useState(null);
			const [draggingId, setDraggingId] = react.useState(null);
			// Live usage snapshot for the per-card 实时用量 sections. `phase`
			// gates the placeholders; on a failed refresh the previous data
			// stays visible and only the error line appears. `at` stamps when
			// the numbers were read, shown as 「更新于 HH:MM」.
			const [usage, setUsage] = react.useState({ phase: "idle", data: null, error: null, at: 0 });
			// A servedStale answer means the host is still refreshing upstream:
			// follow up once shortly so the page shows fresh numbers fast.
			const usageFollowUpRef = react.useRef(null);
			const usageFollowUpCountRef = react.useRef(0);
			// Overlapping reads (follow-up timer vs manual refresh) must not
			// settle last-wins; a monotonic sequence lets a stale answer be
			// discarded instead of clobbering newer numbers.
			const usageSeqRef = react.useRef(0);
			const usagePendingRef = react.useRef(null);
			const tRef = react.useRef(t);
			tRef.current = t;
			// Id of the provider card currently being dragged (drag reordering).
			const dragProviderRef = react.useRef(null);
			// When each provider's numbers were last read fresh (ms): a stale card names
			// its own time in the 「缓存」 tooltip, exactly like the widget.
			const usageFreshAtRef = react.useRef(new Map());
			// Bumped on every edit. The reload that follows a save keeps whatever the
			// user typed while that save was in flight instead of dropping it.
			const editSeqRef = react.useRef(0);
			const keepEditsRef = react.useRef(null);
			const [newVendor, setNewVendor] = react.useState("");
			const [showDisplay, setShowDisplay] = react.useState(false);
			const [search, setSearch] = react.useState("");
			const accountList = react.useRef(null);
			const moreSection = react.useRef(null);
			const query = search.trim().toLowerCase();
			const matches = (...parts) => !query || parts.join(" ").toLowerCase().includes(query);
			const openMore = () => {
				const more = moreSection.current;
				if (!more) return;
				more.open = true;
				const picker = more.querySelector("select");
				picker?.focus({ preventScroll: true });
				more.scrollIntoView({ block: "start" });
			};
			const findError = () => {
				const field = accountList.current?.querySelector('[aria-invalid="true"]');
				if (!field) return;
				for (let node = field.parentElement; node; node = node.parentElement) {
					if (node.tagName === "DETAILS") node.open = true;
				}
				field.focus({ preventScroll: true });
				field.scrollIntoView({ block: "center" });
			};

			const reload = react.useCallback(async (announce, quiet = false) => {
				const tt = tRef.current;
				try {
					const res = await callApi("GET", SETTINGS_PATH);
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						const value = payload.value && typeof payload.value === "object" ? { ...payload.value } : {};
						const extra = extraValue(payload.extraAccounts);
						if (extra) value.extraAccounts = extra;
						setState({
							phase: "ready",
							revision: typeof payload.revision === "number" ? payload.revision : 0,
							value: value,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : null,
							error: null
						});
						const nextForm = formFromValue(value);
						// Right after a save the form follows the reloaded value, except
						// for fields edited while that save was in flight: those are the
						// user's newest input and must not be silently reverted.
						const since = keepEditsRef.current;
						keepEditsRef.current = null;
						setForm((prev) => {
							if (since === null || editSeqRef.current === since) return nextForm;
							const merged = { ...nextForm };
							for (const key of Object.keys(merged)) {
								if (!fieldEquals(prev[key], nextForm[key])) merged[key] = prev[key];
							}
							return merged;
						});
						setMessage(announce === true ? { kind: "ok", text: tt("cfg.reloaded") } : null);
						return true;
					}
					const detail = (payload && (payload.error || payload.hint)) || "";
					if (!quiet) {
						setState((prev) => ({
							...prev,
							phase: "error",
							error: (res.status === 503 ? tt("cfg.unsupported") : tt("cfg.loadFailed", { error: "HTTP " + res.status })) + (detail === "" ? "" : " [" + detail + "]")
						}));
					}
					return false;
				} catch (error) {
					if (!quiet) {
						setState((prev) => ({ ...prev, phase: "error", error: tt("cfg.loadFailed", { error: (error && error.message) || String(error) }) }));
					}
					return false;
				}
			}, []);

			/**
			 * Fetch the canonical usage snapshot; `force` appends `?refresh=1`
			 * so the host re-reads upstream and the numbers reflect a just-
			 * saved credential change immediately.
			 */
			const loadUsage = react.useCallback(async (force) => {
				// A timer or visibility event must not supersede a manual read.
				// Allow a later poll to recover if the browser request hangs.
				const pending = usagePendingRef.current;
				if (!force && pending && Date.now() - pending.at < 60_000) return;
				const seq = ++usageSeqRef.current;
				usagePendingRef.current = { seq, at: Date.now() };
				// Only a read the user asked for (or the first one) reads as "refreshing":
				// the minute tick runs behind the numbers already on screen.
				setUsage((prev) => ({ ...prev, phase: force || prev.data === null ? "loading" : prev.phase }));
				try {
					const res = await callApi("GET", USAGE_PATH + (force ? "?refresh=1" : ""));
					if (usageSeqRef.current !== seq) return; // a newer read superseded this one
					const payload = res.payload;
					// A 502 with provider cards means every adapter failed. The
					// per-card reason is more useful than repeating the aggregate.
					if (payload !== null && Array.isArray(payload.providers)
						&& (res.status === 200 || (res.status === 502 && payload.providers.length > 0))) {
						setBalanceThresholds(payload.thresholds);
						setUsage((prev) => {
							const readAt = Date.now();
							const flagged = payload.providers.some((provider) => provider && provider.servedStale === true);
							let anyFresh = payload.servedStale !== true;
							for (const provider of payload.providers) {
								if (!provider || (payload.servedStale === true && (provider.servedStale === true || !flagged))) continue;
								usageFreshAtRef.current.set(provider.id, readAt);
								anyFresh = true;
							}
							// 「更新于」 names the last time a card on screen was read fresh: a
							// stale answer restamps nothing, and a first, stale answer carries no
							// stamp at all — the 「缓存」 chip says why.
							return { phase: "ready", data: payload, error: null, at: anyFresh ? readAt : prev.at };
						});
						// A servedStale answer means the host served last-known data
						// while it refreshes upstream behind the response: follow up
						// shortly so the live numbers stop being a view of the old
						// cache. The cap stops the chase if upstream stays slow; any
						// fresh document resets the counter and cancels the timer.
						const canTimer = typeof window !== "undefined" && typeof window.setTimeout === "function";
						if (payload.servedStale === true) {
							if (canTimer && usageFollowUpCountRef.current < STALE_FOLLOW_UPS_MAX) {
								usageFollowUpCountRef.current += 1;
								if (usageFollowUpRef.current !== null) window.clearTimeout(usageFollowUpRef.current);
								usageFollowUpRef.current = window.setTimeout(() => {
									usageFollowUpRef.current = null;
									void loadUsage(false);
								}, 4000);
							}
						} else {
							usageFollowUpCountRef.current = 0;
							if (canTimer && usageFollowUpRef.current !== null) {
								window.clearTimeout(usageFollowUpRef.current);
								usageFollowUpRef.current = null;
							}
						}
					} else {
						const detail = (payload && payload.error) || "HTTP " + res.status;
						// `...prev` keeps the previous snapshot AND its `at` stamp: the
						// 「更新于 HH:MM」 chip must survive a failed refresh together
						// with the data it describes.
						setUsage((prev) => ({ ...prev, phase: "error", error: detail }));
					}
				} catch (error) {
					if (usageSeqRef.current !== seq) return;
					setUsage((prev) => ({ ...prev, phase: "error", error: (error && error.message) || String(error) }));
				} finally {
					if (usagePendingRef.current?.seq === seq) usagePendingRef.current = null;
				}
			}, []);

			react.useEffect(() => {
				reload(false);
				void loadUsage(false);
			}, [reload, loadUsage]);

			// While the settings page is open it tracks the widget: poll every
			// 60 s (cheap — the host cache collapses reads) and catch up the
			// moment the tab becomes visible again. The page is a deliberate
			// visit, not a background surface, so it does not need the widget's
			// faster idle rhythm — one read per minute keeps the numbers honest
			// without waking the renderer twice as often.
			react.useEffect(() => {
				if (typeof window === "undefined" || typeof window.setInterval !== "function") return undefined;
				const hidden = () => typeof document !== "undefined" && document.hidden === true;
				const timer = window.setInterval(() => {
					if (hidden()) return;
					void loadUsage(false);
				}, 60_000);
				const onVisible = () => {
					if (typeof document !== "undefined" && !document.hidden) {
						void loadUsage(false);
					}
				};
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisible);
				}
				return () => {
					window.clearInterval(timer);
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisible);
					}
				};
			}, [loadUsage]);

			// A pending servedStale follow-up must not outlive the page.
			react.useEffect(() => () => {
				// Invalidate any in-flight read: its response must not schedule
				// another follow-up after unmount.
				usageSeqRef.current += 1;
				usagePendingRef.current = null;
				if (typeof window !== "undefined" && usageFollowUpRef.current !== null) {
					window.clearTimeout(usageFollowUpRef.current);
					usageFollowUpRef.current = null;
				}
			}, []);

			const changeFields = fields => {
				editSeqRef.current += 1;
				setForm((prev) => ({ ...prev, ...fields }));
				setMessage(null);
			};

			const update = (key, value) => changeFields({ [key]: value });

			const save = async () => {
				if (busy.save) return;
				// The Save button is disabled while a credential ref is invalid; a
				// handler reached anyway (assistive technology, a script) explains
				// instead of posting a patch the host would silently cut down.
				if (extraInvalid) {
					setMessage({ kind: "err", text: tRef.current("extra.blocked") });
					return;
				}
				if (credentialInvalid) {
					setMessage({ kind: "err", text: tRef.current("cfg.credential.blocked", { n: Object.keys(credentialErrors).length }) });
					return;
				}
				const tt = tRef.current;
				const server = formFromValue(state.value || {});
				const patch = {};
				for (const key of Object.keys(form)) {
					if (!fieldEquals(form[key], server[key])) patch[key] = form[key];
				}
				if (Object.keys(patch).length === 0) {
					setMessage({ kind: "info", text: tt("cfg.noChanges") });
					return;
				}
				// The host trims string fields before writing; do the same here so the
				// value merged into the loaded state below is exactly what was saved.
				const submitted = { ...patch };
				for (const definition of PROVIDER_FORMS) {
					const regionKey = definition.region?.key;
					const baseKey = definition.id + "BaseUrl";
					if (regionKey && Object.hasOwn(submitted, regionKey) && submitted[regionKey] !== "custom"
						&& asText(state.value?.[baseKey]).trim()) submitted[baseKey] = "";
					const key = definition.credentialKey;
					if (Object.hasOwn(submitted, key) && typeof submitted[key] === "string") submitted[key] = submitted[key].trim();
				}
				// Edits made from here on (during the write and its re-read) are the
				// user's newest input and survive the reload that follows.
				const editsBeforeSave = editSeqRef.current;
				setBusy((b) => ({ ...b, save: true }));
				setMessage(null);
				try {
					const res = await callApi("POST", SETTINGS_PATH, { patch: submitted, expectedRevision: state.revision });
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						// Do not label the previous account's figures as the new
						// account while waiting for the post-save reload.
						for (const row of submitted.primaryAccounts || []) pendingRows.delete(row);
						for (const row of submitted.extraAccounts?.accounts || []) pendingRows.delete(row);
						if (Object.keys(submitted).some(key => /Accounts$|ApiKeyEnv$|Region$|BaseUrl$|Source$|AuthFile$|OrgId$|DbFile$/.test(key))) {
							usageSeqRef.current += 1;
							usageFreshAtRef.current.clear();
							setUsage({ phase: "loading", data: null, error: null, at: 0 });
						}
						// The write succeeded: merge what was submitted into the loaded
						// value FIRST, so a failing follow-up read still leaves the form and
						// the loaded state in agreement — no "Saved" beside "unsaved", and
						// no second save of the same fields. Keep the revision the host
						// returned so the next save is still valid.
						setState((prev) => ({
							...prev,
							revision: typeof payload.revision === "number" ? payload.revision : prev.revision,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : prev.detection,
							value: { ...(prev.value && typeof prev.value === "object" ? prev.value : {}), ...submitted }
						}));
						// The re-read must keep what the user types while it is in flight.
						setSearch("");
						keepEditsRef.current = editsBeforeSave;
						await reload(false, true);
						usageRefreshStore.publish();
						// A saved credential change (apiKeyEnv) must show its own
						// numbers right away: force one upstream re-read instead
						// of waiting for the next TTL.
						void loadUsage(true);
						setMessage({ kind: "ok", text: tt("cfg.saved") });
					} else if (res.status === 409) {
						setMessage({ kind: "warn", text: tt("cfg.conflict") });
					} else {
						setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (payload && payload.error) || ("HTTP " + res.status) }) });
					}
				} catch (error) {
					setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (error && error.message) || String(error) }) });
				} finally {
					setBusy((b) => ({ ...b, save: false }));
				}
			};

			const onReload = async () => {
				if (busy.reload || busy.save) return;
				if (state.phase === "ready" && dirty && !window.confirm(t("cfg.discard"))) return;
				setBusy((b) => ({ ...b, reload: true }));
				try {
					await reload(true);
					void loadUsage(false);
				} finally {
					setBusy((b) => ({ ...b, reload: false }));
				}
			};

			const { controls } = useWidgetOptions(usage.data, usage.phase !== "ready", t, usage.at, true);
			if (state.phase === "loading") {
				return react_jsx_runtime.jsx("div", { className: "dpu-cfg", style: PS.wrap, children: react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.loading") }) });
			}
			if (state.phase === "error") {
				return react_jsx_runtime.jsx("div", {
					className: "dpu-cfg",
					style: PS.wrap,
					children: [
						react_jsx_runtime.jsx("p", { style: PS.err, children: state.error }),
						react_jsx_runtime.jsx("div", {
							style: PS.row,
							children: react_jsx_runtime.jsx("button", {
								className: "dpu-cfg-button",
								style: busy.reload ? { ...PS.button, ...PS.buttonDisabled } : PS.button,
								disabled: busy.reload,
								onClick: onReload,
								children: t("cfg.retry")
							})
						}),
						controls
					]
				});
			}

			const detection = state.detection && typeof state.detection === "object" ? state.detection : {};
			const detected = detection.providers && typeof detection.providers === "object" ? detection.providers : {};
			const disabled = busy.save || busy.reload;
			const server = formFromValue(state.value || {});
			const dirty = Object.keys(form).some((key) => !fieldEquals(form[key], server[key]));
			// An invalid credential ref blocks the save (the host would drop it
			// silently) and is named under its own field; nothing else is held back.
			const credentialErrors = {};
			for (const definition of PROVIDER_FORMS) {
				const errorKey = credentialRefError(form[definition.credentialKey]);
				if (errorKey !== "") credentialErrors[definition.id] = errorKey;
			}
			const credentialInvalid = Object.keys(credentialErrors).length > 0;
			const accountErrors = extraErrors(form.extraAccounts);
			const primaryErrors = {};
			for (const row of form.primaryAccounts || []) {
				if (row.removed) continue;
				const region = PROVIDER_FORMS.find(def => def.id === row.id)?.region;
				if (!validAlias(row.alias)) primaryErrors[row.id] = "extra.invalidAlias";
				else if (form.extraAccounts.accounts.some(other => EXTRA_VENDORS[other.vendor]?.[1] === row.id
					&& other.alias === row.alias && (!region || form[region.key] === accountRegion(other.vendor)))) {
					primaryErrors[row.id] = "extra.duplicate";
				}
			}
			const extraInvalid = accountErrors.length > EXTRA_LIMIT || accountErrors.some(Boolean) || Object.keys(primaryErrors).length > 0;
