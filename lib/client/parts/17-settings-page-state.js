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
			const [busy, setBusy] = react.useState({ save: false, reload: false, failover: false });
			const [message, setMessage] = react.useState(null);
			const [draggingId, setDraggingId] = react.useState(null);
			// Live usage snapshot for the per-card 实时用量 sections. `phase`
			// gates the placeholders; on a failed refresh the previous data
			// stays visible and only the error line appears. `at` stamps when
			// the numbers were read, shown as 「更新于 HH:MM」.
			const [usage, setUsage] = react.useState({ phase: "idle", data: null, error: null, at: 0 });
			// Live failover status is runtime state, read separately from settings.
			const [failover, setFailover] = react.useState({ phase: "idle", data: null, error: null, at: 0 });
			// A servedStale answer means the host is still refreshing upstream:
			// follow up once shortly so the page shows fresh numbers fast.
			const usageFollowUpRef = react.useRef(null);
			const usageFollowUpCountRef = react.useRef(0);
			// Overlapping reads (follow-up timer vs manual refresh) must not
			// settle last-wins; a monotonic sequence lets a stale answer be
			// discarded instead of clobbering newer numbers.
			const usageSeqRef = react.useRef(0);
			const tRef = react.useRef(t);
			tRef.current = t;
			// Id of the provider card currently being dragged (drag reordering).
			const dragProviderRef = react.useRef(null);

			const reload = react.useCallback(async (announce, quiet = false) => {
				const tt = tRef.current;
				try {
					const res = await callApi("GET", SETTINGS_PATH);
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						const value = payload.value && typeof payload.value === "object" ? payload.value : {};
						setState({
							phase: "ready",
							revision: typeof payload.revision === "number" ? payload.revision : 0,
							value: value,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : null,
							error: null
						});
						const nextForm = formFromValue(value);
						setForm(nextForm);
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
				const seq = ++usageSeqRef.current;
				setUsage((prev) => ({ ...prev, phase: "loading" }));
				try {
					const res = await callApi("GET", USAGE_PATH + (force ? "?refresh=1" : ""));
					if (usageSeqRef.current !== seq) return; // a newer read superseded this one
					const payload = res.payload;
					if (res.status === 200 && payload !== null && Array.isArray(payload.providers)) {
						setUsage({ phase: "ready", data: payload, error: null, at: Date.now() });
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
				}
			}, []);

			/** Read the live failover status. */
			const loadFailover = react.useCallback(async () => {
				setFailover((prev) => ({ ...prev, phase: "loading" }));
				try {
					const res = await callApi("GET", FAILOVER_PATH);
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						setFailover({
							phase: "ready",
							data: payload.status && typeof payload.status === "object" ? payload.status : null,
							error: null,
							at: Date.now()
						});
					} else {
						setFailover((prev) => ({ ...prev, phase: "error", error: (payload && payload.error) || "HTTP " + res.status }));
					}
				} catch (error) {
					setFailover((prev) => ({ ...prev, phase: "error", error: (error && error.message) || String(error) }));
				}
			}, []);

			react.useEffect(() => {
				reload(false);
				void loadUsage(false);
				void loadFailover();
			}, [reload, loadUsage, loadFailover]);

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
					void loadFailover();
				}, 60_000);
				const onVisible = () => {
					if (typeof document !== "undefined" && !document.hidden) {
						void loadUsage(false);
						void loadFailover();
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
			}, [loadUsage, loadFailover]);

			// A pending servedStale follow-up must not outlive the page.
			react.useEffect(() => () => {
				if (typeof window !== "undefined" && usageFollowUpRef.current !== null) {
					window.clearTimeout(usageFollowUpRef.current);
					usageFollowUpRef.current = null;
				}
			}, []);

			const update = (key, value) => {
				setForm((prev) => ({ ...prev, [key]: value }));
				setMessage(null);
			};

			const save = async () => {
				if (busy.save) return;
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
				setBusy((b) => ({ ...b, save: true }));
				setMessage(null);
				try {
					const res = await callApi("POST", SETTINGS_PATH, { patch: patch, expectedRevision: state.revision });
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						// The write already succeeded: a failing follow-up read must
						// not replace the page (and the "Saved" note) with a load
						// error. Keep the revision the host returned so the next
						// save is still valid.
						setState((prev) => ({
							...prev,
							revision: typeof payload.revision === "number" ? payload.revision : prev.revision,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : prev.detection
						}));
						await reload(false, true);
						usageRefreshStore.publish();
						// A saved credential change (apiKeyEnv) must show its own
						// numbers right away: force one upstream re-read instead
						// of waiting for the next TTL.
						void loadUsage(true);
						void loadFailover();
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
				if (busy.reload) return;
				setBusy((b) => ({ ...b, reload: true }));
				try {
					await reload(true);
					void loadUsage(false);
					void loadFailover();
				} finally {
					setBusy((b) => ({ ...b, reload: false }));
				}
			};

			/**
			 * Persist the one user-facing failover switch immediately. It does not
			 * touch the provider form, so an unsaved credential edit survives a
			 * toggle; the revision returned by the write keeps the next save valid.
			 */
			const toggleFailover = async () => {
				if (busy.save || busy.reload || busy.reset || busy.failover) return;
				const tt = tRef.current;
				const next = !failoverOn;
				setBusy((b) => ({ ...b, failover: true }));
				setMessage(null);
				try {
					const res = await callApi("POST", SETTINGS_PATH, {
						patch: { failoverEnabled: next },
						expectedRevision: state.revision
					});
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						setState((prev) => ({
							...prev,
							revision: typeof payload.revision === "number" ? payload.revision : prev.revision,
							value: { ...prev.value, failoverEnabled: next }
						}));
						await loadFailover();
						// The widget header mirrors the switch; nudge it instead of waiting
						// for its next poll.
						usageRefreshStore.publish();
						setMessage({ kind: "ok", text: tt(next ? "cfg.failover.enabledDone" : "cfg.failover.disabledDone") });
					} else if (res.status === 409) {
						setMessage({ kind: "warn", text: tt("cfg.conflict") });
					} else {
						setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (payload && payload.error) || ("HTTP " + res.status) }) });
					}
				} catch (error) {
					setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (error && error.message) || String(error) }) });
				} finally {
					setBusy((b) => ({ ...b, failover: false }));
				}
			};

			/** Clear every stored provider block, then show the empty health list. */
			const resetFailover = async () => {
				if (busy.reset) return;
				setBusy((b) => ({ ...b, reset: true }));
				try {
					const res = await callApi("POST", FAILOVER_PATH, { action: "reset" });
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						setFailover((prev) => ({ ...prev, phase: "ready", data: payload.status && typeof payload.status === "object" ? payload.status : prev.data, error: null, at: Date.now() }));
						setMessage({ kind: "ok", text: t("cfg.failover.resetDone") });
					} else {
						setMessage({ kind: "err", text: (payload && payload.error) || ("HTTP " + res.status) });
					}
				} catch (error) {
					setMessage({ kind: "err", text: (error && error.message) || String(error) });
				} finally {
					setBusy((b) => ({ ...b, reset: false }));
				}
			};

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
						})
					]
				});
			}

			const detection = state.detection && typeof state.detection === "object" ? state.detection : {};
			const detected = detection.providers && typeof detection.providers === "object" ? detection.providers : {};
			const disabled = busy.save || busy.reload || busy.reset || busy.failover;
			const failoverOn = state.value && state.value.failoverEnabled === false ? false : true;
			const server = formFromValue(state.value || {});
			const dirty = Object.keys(form).some((key) => !fieldEquals(form[key], server[key]));

