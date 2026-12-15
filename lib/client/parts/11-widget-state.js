	// ── widget component ──────────────────────────────────────────────
		/**
		 * All enabled providers are stacked in one column. Each provider header
		 * collapses/expands its own body; collapse state is persisted locally.
		 * @param {{ wide?: boolean, t?: Function }} props - owner share from the
		 * sidebar (`sidebar.footer.action` is rendered with `{ wide }`) plus the
		 * locale translate seat declared by this registration.
		 */
		function Widget(props) {
			const t = props.t || ((key) => key);
			const [data, setData] = react.useState(null);
			const [error, setError] = react.useState(null);
			const [stamp, setStamp] = react.useState(0);
			const [collapsed, setCollapsed] = react.useState(readCollapsedProviders);
			const [balanceDeltas, setBalanceDeltas] = react.useState({});
			// "Now" for the peak chips (GLM, Command Code and OpenCode GO's DeepSeek
			// models). The quota payload carries no peak state, so it is derived from
			// the clock and re-read on a minute-aligned tick.
			const [nowMs, setNowMs] = react.useState(() => Date.now());
			/** When the last non-stale document arrived (0 until the first read). */
			const [lastFreshAt, setLastFreshAt] = react.useState(0);
			// DSH-managed update flow: null (idle) → "confirm" → "running" →
			// "done" | "restart" | "failed". The plugin never replaces its own
			// files; DSH's plugin manager performs the update on the user's click.
			const [updateRun, setUpdateRun] = react.useState(null);
			const updateBusyRef = react.useRef(false);
			const previousBalancesRef = react.useRef(null);
			const deltaTimersRef = react.useRef(new Map());
			const lastBodyRef = react.useRef("");
			const etagRef = react.useRef(null);
			const followUpRef = react.useRef(null);
			const followUpCountRef = react.useRef(0);
			const pollStepRef = react.useRef(0);
			/** True while a document is on screen (cleared whenever a read fails). */
			const hasDataRef = react.useRef(false);
			/** True while the document on screen is the host's last good (stale) answer. */
			const staleRef = react.useRef(false);
			/** A card with a peak schedule is on screen, so its chip needs a live clock. */
			const peakShown = Array.isArray(data?.providers)
				&& data.providers.some((provider) => provider && (provider.id === "glm" || provider.id === "command-code" || provider.id === "opencode-go"));

			// A pending confirmation reverts on its own, so the badge never sits in
			// a confirmation state the user has forgotten about.
			react.useEffect(() => {
				if (!updateRun || updateRun.phase !== "confirm") return undefined;
				const timer = window.setTimeout(() => {
					setUpdateRun((current) => (current && current.phase === "confirm" ? null : current));
				}, 8000);
				return () => { window.clearTimeout(timer); };
			}, [updateRun && updateRun.phase]);

			react.useEffect(() => {
				let alive = true;
				/** True when the tab is hidden (guarded for hosts without DOM). */
				const isHidden = () => typeof document !== "undefined" && document.hidden === true;
				// One pending poll slot at a time: every tick re-slots before it
				// fires, so extra loads (follow-up, visibility, force) never fork
				// the chain. Extra loads do not reschedule the chain themselves.
				let pollTimer = null;
				const clearPollTimer = () => {
					if (pollTimer !== null) {
						window.clearTimeout(pollTimer);
						pollTimer = null;
					}
				};
				const schedulePoll = () => {
					clearPollTimer();
					if (alive) {
						pollTimer = window.setTimeout(() => {
							pollTimer = null;
							// A hidden tab keeps no poll chain: nobody is looking at
							// the numbers, and waking up only to skip the load is
							// wasted work. Visibility restarts the chain below.
							if (isHidden()) return;
							schedulePoll();
							void load(false);
						}, POLL_STEPS_MS[pollStepRef.current]);
					}
				};
				/** Same document as on screen: keep it and step the backoff. */
				const markUnchanged = () => {
					pollStepRef.current = Math.min(pollStepRef.current + 1, POLL_STEPS_MS.length - 1);
					schedulePoll();
				};
				/** Data changed or errored: drop the backoff, next slot at base. */
				const markChanged = () => {
					pollStepRef.current = 0;
					schedulePoll();
				};
				// Overlapping loads (poll tick + stale follow-up + manual refresh)
				// must not settle last-wins: a slow stale answer would overwrite
				// newer numbers already on screen. A monotonic sequence lets only
				// the most recent start commit.
				let loadSeq = 0;
				const load = async (force) => {
					// A hidden tab has nobody looking at the numbers: skip the poll
					// and catch up the moment it becomes visible again.
					if (isHidden() && !force) return;
					const seq = ++loadSeq;
					try {
						const url = "/provider-usage/usage" + (force ? "?refresh=1" : "");
						// A forced read means "re-read upstream and answer 200": the
						// stale validator must not turn it into a 304 that leaves a
						// failed panel without data.
						const headers = force || etagRef.current === null ? undefined : { "if-none-match": etagRef.current };
						const res = await fetch(url, { cache: "no-store", headers });
						if (!alive || seq !== loadSeq) return;
						if (res.status === 304) {
							// Unchanged per the host ETag: what is on screen is current.
							// Feed the backoff and skip the body entirely — unless the
							// screen holds no document (an earlier read failed), which a
							// 304 cannot prove current: drop the validator and refetch
							// once. A forced read carries no validator, so its 304 can
							// only come from a misbehaving intermediary and is not retried.
							if (!hasDataRef.current && !force) {
								etagRef.current = null;
								void load(true);
								return;
							}
							// A stale document that comes back unchanged means the host
							// is still refreshing upstream: keep the 4 s follow-up and
							// the base poll instead of backing off as if it were fresh.
							if (staleRef.current && !force && followUpCountRef.current < STALE_FOLLOW_UPS_MAX) {
								followUpCountRef.current += 1;
								if (followUpRef.current !== null) window.clearTimeout(followUpRef.current);
								followUpRef.current = window.setTimeout(() => {
									followUpRef.current = null;
									void load(false);
								}, 4000);
								pollStepRef.current = 0;
								schedulePoll();
								return;
							}
							markUnchanged();
							setLastFreshAt(Date.now());
							return;
						}
						const json = await res.json().catch(() => null);
						if (!alive || seq !== loadSeq) return;
						const etag = res.headers && typeof res.headers.get === "function" ? res.headers.get("etag") : null;
						etagRef.current = typeof etag === "string" && etag.length > 0 ? etag : null;
						const jsonProviders = json !== null && typeof json === "object" && Array.isArray(json.providers) ? json.providers : null;
						// Nothing enabled is a configuration state, not a failure. Current
						// hosts answer it as 200 with an empty provider list; older ones
						// answered 502 with the known "no providers enabled" string, which
						// must not surface as an English failure line. A 502 with any other
						// error text (a host exception also sends empty lists) stays an
						// error so its message is not hidden.
						const noProviders = jsonProviders !== null && jsonProviders.length === 0
							&& Array.isArray(json.enabled) && json.enabled.length === 0
							&& (res.status === 200 || json.error === "no providers enabled");
						if (json === null || (typeof json.error === "string" && (jsonProviders === null || jsonProviders.length === 0))) {
								if (noProviders) {
									setData(json);
									staleRef.current = json.servedStale === true;
									// A document can carry providers and a top-level error at once (all
									// providers failed but the host still answered); show both.
									setError(null);
									if (json.servedStale !== true) setLastFreshAt(Date.now());
									lastBodyRef.current = JSON.stringify(json);
									hasDataRef.current = true;
									markChanged();
							} else {
								setError(asText(json?.error) || "HTTP " + res.status);
								setData(null);
								staleRef.current = false;
								hasDataRef.current = false;
								markChanged();
							}
						} else {
							const providers = jsonProviders !== null ? jsonProviders : [];
							if (json.servedStale !== true) setLastFreshAt(Date.now());
							const body = JSON.stringify(json);
							if (body === lastBodyRef.current && hasDataRef.current) {
								// Byte-identical document and it is already on screen: skip
								// the re-render and the balance-delta bookkeeping, and let
								// the poll back off. Without data on screen (a failed read)
								// the identical body is the recovery: render it below.
								markUnchanged();
							} else {
								lastBodyRef.current = body;
								staleRef.current = json.servedStale === true;
								const previous = previousBalancesRef.current;
								previousBalancesRef.current = balancesFromProviders(providers);
								if (previous !== null) {
									const changes = balanceDeltasBetween(previous, providers);
									const ids = Object.keys(changes);
									if (ids.length > 0) {
										const stamped = {};
										for (const id of ids) stamped[id] = { ...changes[id], seq: Date.now() + Math.random() };
										setBalanceDeltas((current) => ({ ...current, ...stamped }));
										for (const id of ids) {
											const existing = deltaTimersRef.current.get(id);
											if (existing !== undefined) window.clearTimeout(existing);
											const seq = stamped[id].seq;
											const timer = window.setTimeout(() => {
												setBalanceDeltas((current) => {
													if (current[id]?.seq !== seq) return current;
													const next = { ...current };
													delete next[id];
													return next;
												});
												deltaTimersRef.current.delete(id);
											}, 6000);
											deltaTimersRef.current.set(id, timer);
										}
									}
								}
								setData(json);
								// A document can carry providers and a top-level error at once (every
								// provider failed but the host still answered); keep the cards and show it.
								setError(typeof json.error === "string" && json.error !== "" ? asText(json.error) : null);
								hasDataRef.current = true;
								markChanged();
							}
							if (json.servedStale === true) {
								// The host answered with last-known data while refreshing
								// upstream behind this response: catch up shortly. The cap
								// stops the chase if upstream stays slow; any fresh
								// document resets the counter.
								pollStepRef.current = 0;
								if (followUpCountRef.current < STALE_FOLLOW_UPS_MAX) {
									followUpCountRef.current += 1;
									if (followUpRef.current !== null) window.clearTimeout(followUpRef.current);
									followUpRef.current = window.setTimeout(() => {
										followUpRef.current = null;
										void load(false);
									}, 4000);
								}
							} else {
								followUpCountRef.current = 0;
							}
						}
				} catch (e) {
					if (!alive || seq !== loadSeq) return;
					setError(asText(e && e.message) || String(e));
					setData(null);
					staleRef.current = false;
					hasDataRef.current = false;
					markChanged();
				}
			};
				// The manual refresh forces one immediate upstream read; the poll
				// chain then rides the host cache, with the idle backoff stepping
				// the gap up to two minutes while nothing changes.
				load(stamp > 0);
				schedulePoll();
				const onVisibility = () => {
					if (!document.hidden) {
						markChanged();
						void load(false);
					}
				};
				document.addEventListener("visibilitychange", onVisibility);
				return () => {
					alive = false;
					clearPollTimer();
					if (followUpRef.current !== null) {
						window.clearTimeout(followUpRef.current);
						followUpRef.current = null;
					}
					document.removeEventListener("visibilitychange", onVisibility);
				};
			}, [stamp]);
