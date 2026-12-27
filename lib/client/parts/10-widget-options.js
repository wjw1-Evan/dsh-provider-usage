		// Browser-local preferences. Do not copy host payloads, account names,
		// source URLs, credential references or upstream errors into storage.
		const viewKey = PACKAGE_NAME + ":view:v1";
		const legacyKey = PACKAGE_NAME + ":daily:v1";
		const historyKey = PACKAGE_NAME + ":daily:v2";
		const saltKey = PACKAGE_NAME + ":local-salt:v2";
		const alertsKey = PACKAGE_NAME + ":alerts:v2";
		// Native storage events only reach other tabs. Settings and the
		// sidebar can be mounted simultaneously in the same DSH window.
		const localListeners = new Set();
		function changedLocal(key, value) {
			for (const listener of localListeners) listener({ key }, value);
		}
		const modes = ["compact", "standard", "pro"];
		function readLocal(key) {
			try { return JSON.parse(window.localStorage.getItem(key)); }
			catch { return null; }
		}

		function readView() {
			const stored = readLocal(viewKey);
			return {
				mode: modes.includes(stored?.mode) ? stored.mode : "standard",
				days: [1, 7, 30].includes(stored?.days) ? stored.days : 7,
				range: validDay(stored?.range?.start) && validDay(stored.range.end)
					&& stored.range.start >= utcDay(Date.now() - 29 * dayMs) && stored.range.end <= utcDay(Date.now())
					&& stored.range.start <= stored.range.end ? { start: stored.range.start, end: stored.range.end } : null,
				priority: stored?.priority === true,
				quiet: stored?.quiet === true,
				history: stored?.history === true,
				alerts: stored?.alerts === true && window.Notification?.permission === "granted"
			};
		}

		function needsSetup(provider) {
			return provider.status === "error" && provider.code === "no-credential"
				&& !provider.balance && !provider.lastGoodAt
				&& !["read-failed", "invalid-response", "service-unavailable"].includes(provider.fallback?.reason);
		}

		function isLocalSnapshot(row) {
			return Boolean(row.meta?.snapshotAt) || row.source === "local-snapshot"
				|| row.id === "codex-local" || row.id === "claude-local";
		}

		function freshRows(data) {
			const rows = orderedProviders(data);
			if (data?.servedStale && !rows.some(row => row.servedStale)) return [];
			return rows.filter(row => row.status === "ok" && !row.servedStale && !isLocalSnapshot(row))
				.map(row => row.meta?.balanceTransient ? { ...row, balance: null } : row);
		}

		// Daily UTC snapshots. Keep the highest used percentage, never sum
		// overlapping windows or infer spending from balance changes.
		const dayMs = 86400000;
		const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
		const historyId = id => typeof id === "string" && /^[a-z][a-z0-9_-]{0,30}(:[a-z0-9_-]{1,48})?$/i.test(id);
		const validCurrency = code => typeof code === "string" && /^[A-Z]{3}$/.test(code);
		const validDay = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
			&& Number.isFinite(Date.parse(day)) && utcDay(Date.parse(day)) === day;
		const validScope = scope => typeof scope === "string" && /^[a-f0-9]{64}$/.test(scope);
		const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

		// Never infer a different account from a plan renewal or the balance.
		// If a host exposes only a reference, a key replacement behind the same
		// reference is not observable. Users can clear local history explicitly.
		function accountIdentity(provider) {
			const account = provider.account;
			return JSON.stringify([
				provider.id, provider.accountScope, account?.id, account?.ref,
				account?.name, provider.source, provider.meta?.regionKind,
				provider.meta?.opencodeUsage?.orgName
			]);
		}

		async function scopeRows(rows) {
			if (!globalThis.crypto?.subtle) throw new Error("Web Crypto unavailable");
			let salt = readLocal(saltKey);
			if (!validScope(salt)) {
				salt = hex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
				window.localStorage.setItem(saltKey, JSON.stringify(salt));
			}
			const encoder = new TextEncoder();
			return Promise.all(rows.filter(row => historyId(row.id)).map(async row => {
				const bytes = encoder.encode(salt + accountIdentity(row));
				const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
				return { ...row, scope: hex(new Uint8Array(digest)) };
			}));
		}

		const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
		const periodType = key => ["monthly", "weekly", "five-hour", "rolling", "subscription", "partial", "usage", "other"].includes(key) ? key : "other";
		// One reported window per day. Weekly, five-hour and monthly totals
		// overlap, and summing consecutive snapshots would double count too.
		function tokenSnapshot(provider) {
			const meta = provider.meta;
			if (meta?.opencodeUsage?.transient) return {};
			const usage = provider.id === "glm" ? meta?.usage : null;
			const windows = Array.isArray(provider.windows)
				? provider.windows.filter(w => count(w?.tokensUsed) !== null) : [];
			const preferred = windows.find(w => w.key === "monthly") ?? windows[0];
			const tokens = count(usage?.totalTokens ?? preferred?.tokensUsed);
			if (tokens === null) return {};
			const totals = usage ? usage.totals : preferred?.key === "monthly" ? meta?.totals : null;
			const range = preferred?.key === "monthly" ? meta?.period : null;
			return {
				tokens,
				tokenPeriod: usage
					? (usage.periodPartial ? "partial" : usage.rangeStart ? "subscription" : "usage")
					: periodType(preferred?.key),
				tokenStart: usage?.rangeStart ?? periodDay(range?.start),
				tokenEnd: usage?.rangeEnd ?? periodDay(range?.end),
				tokensIn: totals?.tokensIn, tokensOut: totals?.tokensOut, tokensCached: totals?.tokensCached
			};
		}

		// Whitelist the fields even when reading our own storage. A modified
		// local record cannot inject formulas or arbitrary fields into CSV.
		function metrics(row) {
			const hasBalance = Number.isFinite(row.amount) && validCurrency(row.currency);
			const tokens = count(row.tokens);
			return {
				day: row.day, used: Number.isFinite(row.used) ? row.used : null,
				amount: hasBalance ? row.amount : null, currency: hasBalance ? row.currency : null,
				tokens, tokenPeriod: tokens === null ? null : periodType(row.tokenPeriod),
				tokenStart: validDay(row.tokenStart) ? row.tokenStart : null,
				tokenEnd: validDay(row.tokenEnd) ? row.tokenEnd : null,
				tokensIn: count(row.tokensIn), tokensOut: count(row.tokensOut), tokensCached: count(row.tokensCached)
			};
		}

		function readHistory(now = Date.now()) {
			const stored = readLocal(historyKey);
			const start = utcDay(now - 29 * dayMs);
			const end = utcDay(now);
			if (!Array.isArray(stored)) return [];
			return stored.slice(-3000).filter(row => validScope(row?.scope)
				&& validDay(row.day) && row.day >= start && row.day <= end)
				.map(row => ({ scope: row.scope, ...metrics(row) }));
		}

		function updateHistory(providers) {
			const now = Date.now();
			const day = utcDay(now);
			if (!providers.length) return;
			const rows = readHistory(now);
			const today = new Map();
			for (const [index, row] of rows.entries()) {
				if (row.day === day) today.set(row.scope, index);
			}
			for (const provider of providers) {
				const scope = provider.scope;
				const point = { scope, ...metrics({
					day, used: primaryPercent(provider), amount: provider.balance?.amount,
					currency: provider.balance?.currency, ...tokenSnapshot(provider)
				}) };
				if (point.amount === null && point.used === null && point.tokens === null) continue;
				const index = today.get(scope);
				if (index === undefined) {
					today.set(scope, rows.length);
					rows.push(point);
				} else rows[index] = point;
			}
			const latest = rows.slice(-3000);
			const encoded = JSON.stringify(latest);
			if (encoded === window.localStorage.getItem(historyKey)) return;
			window.localStorage.setItem(historyKey, encoded);
			changedLocal(historyKey, latest);
		}

		function selectedHistory(history, scopes, start, end) {
			// Resolve aliases only in the current view or an explicit export.
			// Never persist the ID, which can include a user's personal alias.
			return history.filter(row => scopes.has(row.scope) && row.day >= start && row.day <= end)
				.map(row => ({ id: scopes.get(row.scope), ...metrics(row) }))
				.sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
		}

		function exportHistory(format, rows, start, end) {
			const csv = format === "csv";
			const text = csv
				? ["provider,day_utc,used_percent,balance,currency,reported_tokens,period,period_start,period_end,tokens_in,tokens_out,tokens_cached",
					...rows.map(row => Object.values(row).join(","))].join("\r\n")
				: JSON.stringify(rows, null, 2);
			const url = URL.createObjectURL(new Blob([text], { type: csv ? "text/csv;charset=utf-8" : "application/json" }));
			const link = document.createElement("a");
			link.href = url;
			link.download = "dsh-quota-" + start + "-" + end + "." + format;
			try { link.click(); }
			finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
		}

		function trend(t, provider, history, dates) {
			const jsx = react_jsx_runtime.jsx;
			const points = history.filter(row => row.id === provider.id);
			const daily = new Map(points.map(row => [row.day, row]));
			const currency = provider.balance?.currency;
			const charts = [];
			for (const field of ["used", "amount", "tokens"]) {
				const pct = field === "used";
				const values = dates.map(day => {
					const row = daily.get(day);
					return field !== "amount" || row?.currency === currency ? row?.[field] : null;
				});
				const observed = values.filter(Number.isFinite);
				if (observed.length === 0) continue;
				const max = Math.max(pct ? 100 : 0.01, ...observed.map(Math.abs));
				const format = n => pct ? formatPercent(n) + "%"
					: field === "tokens" ? formatCompact(n, unitLocaleOf(t)) : formatMoney({ amount: n, currency });
				const label = t(field === "amount" ? "view.balance" : "view." + field) + " · " + format(observed[0]) + " → " + format(observed.at(-1));
				const bars = dates.map((day, i) => {
					const value = values[i];
					const title = day + " · " + (Number.isFinite(value) ? (field === "tokens" ? formatTokens(value) : format(value)) : "—");
					return jsx("span", { title, role: "img", "aria-label": title, style: {
						flex: 1, height: Number.isFinite(value) ? Math.max(5, 100 * Math.abs(value) / max) + "%" : "5%",
						opacity: Number.isFinite(value) ? 1 : .16, borderRadius: "2px",
						background: value < 0 ? "var(--dsw-alias-state-error-primary, #c24141)" : "currentColor"
					} }, day);
				});
				charts.push(jsx("div", {
					className: "dpu-trend",
					children: [label, jsx("div", { className: "dpu-spark", children: bars })]
				}, field));
			}
			return charts;
		}

		// Keep notification content generic so the lock screen never shows a
		// credential, account label, specific balance or detailed plan.
		function checkAlerts(t, providers, previous, quiet) {
			const hour = new Date().getHours();
			if (quiet && (hour >= 22 || hour < 8)) return;
			const api = window.Notification;
			if (api?.permission !== "granted") return;
			for (const provider of providers) {
				const id = provider.id;
				if (!historyId(id)) continue;
				const scope = provider.scope;
				const before = previous.get(scope);
				let reminded = before?.expiry;
				const cards = provider.id === "glm" ? provider.meta?.resetCards : null;
				if (cards && !cards.auto?.enabled) {
					const expiry = [cards.week, cards.fiveHour].filter(Array.isArray).flat()
						.filter(card => typeof card?.expireTime === "string" && /^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/.test(card.expireTime))
						.map(card => Date.parse(card.expireTime.replace(" ", "T") + "+08:00"))
						.filter(ms => ms > Date.now() && ms <= Date.now() + dayMs)
						.sort((a, b) => a - b)[0];
					if (expiry && reminded !== expiry) {
						new api("DSH Quota · GLM", { body: t("view.expiry"), tag: "dsh-quota-glm-expiry" });
						reminded = expiry;
					}
				}
				const used = primaryPercent(provider);

				// A temporary loss of one metric cannot announce a recovery.
				const low = Number.isFinite(provider.balance?.amount)
					? balanceTone(provider.balance) !== "" : Boolean(before?.low);
				const high = used === null ? Boolean(before?.high) : used >= 90;
				const warning = low || high;
				previous.set(scope, { warning, low, high, at: Date.now(), expiry: reminded });
				if (before?.warning === warning || (!before && !warning)) continue;
				const name = id.split(":")[0];
				new api("DSH Quota · " + name, {
					body: t(!warning ? "view.recovered" : low ? "view.low" : "view.high"),
					tag: "dsh-quota-" + (validScope(scope) ? scope : name)
				});
			}
		}

		// Dedupe across tabs and reloads. Only alert state and its keyed scope
		// survive a reload; no amounts, vendor IDs, or user-facing text.
		function notify(t, providers, previous, quiet) {
			const stored = readLocal(alertsKey);
			if (Array.isArray(stored)) {
				const now = Date.now();
				for (const item of stored.slice(-100)) {
					if (!validScope(item?.scope) || !(item.at > now - dayMs && item.at <= now)) continue;
					previous.set(item.scope, {
						at: item.at, low: item.low === true, high: item.high === true,
						warning: item.low === true || item.high === true,
						expiry: Number.isFinite(item.expiry) ? item.expiry : null
					});
				}
			}
			checkAlerts(t, providers, previous, quiet);
			const records = [...previous].filter(([scope, entry]) => validScope(scope) && entry.at > Date.now() - dayMs)
				.map(([scope, entry]) => ({ scope, ...entry })).sort((a, b) => a.at - b.at).slice(-100);
			try { window.localStorage.setItem(alertsKey, JSON.stringify(records)); }
			catch { /* session-only deduplication */ }
		}

		function useWidgetOptions(data, stale, t, lastFreshAt, settings = false) {
			// A valid 304 can be the first fresh observation on a new UTC day
			// (or after quiet hours). No extra timer or network poll is needed.
			const hourBucket = Math.floor(lastFreshAt / 3600000);
			const [view, setView] = react.useState(readView);
			const { days, range } = view;
			const [draft, setDraft] = react.useState(null);
			const [message, setMessage] = react.useState("");
			const [history, setHistory] = react.useState(readHistory);
			const [legacy, setLegacy] = react.useState(() => Array.isArray(readLocal(legacyKey)));
			const [resolved, setResolved] = react.useState(null);
			const currentView = react.useRef(view);
			react.useEffect(() => {
				// Stop writes in other tabs when a user clears or disables history.
				const sync = (event, value) => {
					if (!event.key || event.key === viewKey) {
						currentView.current = value ?? readView();
						setView(currentView.current);
					}
					if (!event.key || event.key === historyKey) setHistory(value ?? readHistory());
					if (!event.key || event.key === legacyKey) setLegacy(Array.isArray(readLocal(legacyKey)));
				};
				localListeners.add(sync);
				window.addEventListener?.("storage", sync);
				return () => {
					localListeners.delete(sync);
					window.removeEventListener?.("storage", sync);
				};
			}, []);
			const alerts = react.useRef(new Map());
			const change = patch => {
				const next = { ...currentView.current, ...patch };
				// Keep both surfaces in sync even when storage is unavailable.
				changedLocal(viewKey, next);
				try {
					window.localStorage.setItem(viewKey, JSON.stringify(next));
					if (patch.alerts === false) window.localStorage.removeItem(alertsKey);
					setMessage("");
				} catch { setMessage("view.storageError"); }
			};
			react.useEffect(() => {
				if (!view.alerts) alerts.current.clear();
				if (!data || stale || (!view.history && !view.alerts && !history.length)) return;
				const fresh = freshRows(data);
				let cancelled = false;
				const processRows = async () => {
					let scoped;
					try {
						scoped = await scopeRows(fresh);
					} catch {
						if (cancelled) return;
						if (view.history || history.length) setMessage("view.secure");
						if (!settings && view.alerts) {
							try {
								checkAlerts(t, fresh.filter(row => historyId(row.id)).map(row => ({
									...row, scope: accountIdentity(row)
								})), alerts.current, view.quiet);
							} catch { setMessage("view.blocked"); }
						}
						return;
					}
					if (cancelled) return;
					setResolved({ data, scopes: new Map(scoped.map(row => [row.scope, row.id])) });
					// Only the sidebar records readings and sends notifications.
					// Settings resolves the active accounts for safe exports.
					if (settings) return;
					if (view.history && currentView.current.history) {
						try {
							updateHistory(scoped);
						} catch { setMessage("view.storageError"); }
					}
					if (view.alerts && currentView.current.alerts) {
						try { notify(t, scoped, alerts.current, view.quiet); }
						catch { setMessage("view.blocked"); }
					}
				};
				void processRows();
				return () => { cancelled = true; };
			}, [data, stale, view.history, view.alerts, view.quiet, hourBucket, history.length > 0]);

			const toggleAlerts = async () => {
				if (view.alerts) return change({ alerts: false });
				try {
					const api = window.Notification;
					if (api && (api.permission === "granted" || await api.requestPermission() === "granted")) {
						return change({ alerts: true });
					}
				} catch { /* browser denied permission */ }
				setMessage("view.blocked");
			};
			const clear = () => {
				if (!window.confirm(t("view.confirm"))) return;
				try {
					// A full store can reject preference writes. Free the
					// history space first, then persist the opt-out.
					window.localStorage.removeItem(historyKey);
					changedLocal(historyKey, []);
					window.localStorage.removeItem(legacyKey);
					changedLocal(legacyKey);
					change({ history: false });
				} catch { setMessage("view.storageError"); }
			};
			const now = Date.now();
			const today = utcDay(now);
			const oldest = utcDay(now - 29 * dayMs);
			const custom = draft ?? (range?.start >= oldest ? range : null);
			const start = custom ? custom.start : utcDay(now - (days - 1) * dayMs);
			const end = custom ? custom.end : today;
			const valid = validDay(start) && validDay(end) && start >= oldest && start <= end && end <= today;
			const dates = valid ? Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / dayMs },
				(_, i) => utcDay(Date.parse(start) + i * dayMs)) : [];
			// Hide a previous account immediately on a new document, even before
			// the new asynchronous scope resolution succeeds.
			const selected = (settings || (view.history && view.mode === "pro")) && valid && resolved?.data === data && data && !stale
				? selectedHistory(history, resolved.scopes, start, end) : [];
			if (!settings) return { view, history: selected, dates };
			const setRange = next => {
				if (next && (!validDay(next.start) || !validDay(next.end) || next.start < oldest || next.end > today || next.start > next.end)) {
					setDraft(next);
					return;
				}
				setDraft(null);
				change({ range: next });
			};
			const setDays = days => {
				setDraft(null);
				change({ days, range: null });
			};
			const jsx = react_jsx_runtime.jsx;
			const action = (name, onClick, disabled = false, pressed) => jsx("button", {
				"aria-pressed": pressed,
				className: "dpu-refresh", type: "button", children: name, onClick, disabled
			}, name);
			const toggle = (key, onChange) => jsx("label", {
				children: [jsx("input", { type: "checkbox", checked: view[key], onChange }), t("view." + key)]
			}, key);
			const download = format => {
				try { exportHistory(format, selected, start, end); }
				catch { setMessage("view.exportError"); }
			};
			const downloadLegacy = () => {
				// Never silently merge pre-1.0 rows with an active account.
				try {
					const stored = readLocal(legacyKey);
					if (Array.isArray(stored) && window.confirm(t("view.legacyConfirm"))) {
						const rows = stored.filter(row => historyId(row?.id) && validDay(row.day))
							.map(row => ({ id: row.id, ...metrics(row) }));
						exportHistory("json", rows, "legacy", today);
					}
				} catch { setMessage("view.exportError"); }
			};
			const dayInput = (field, value) => jsx("label", {
				children: [t(field === "start" ? "view.from" : "view.end"), jsx("input", {
					type: "date", min: oldest, max: today, value, required: true,
					onChange: event => setRange({ start, end, [field]: event.target.value })
				})]
			}, field);
			const controls = jsx("section", {
				style: PS.card,
				className: "dpu-options",
				children: [
					jsx("div", { style: PS.title, children: t("view.label") }),
					jsx("p", { style: PS.hint, children: t("view.local") }),
					jsx("div", { className: "dpu-mode", children: modes.map(mode => jsx("button", {
						type: "button", "aria-pressed": view.mode === mode, onClick: () => change({ mode }), children: t("view." + mode)
					}, mode)) }),
					jsx("p", { style: PS.hint, "aria-live": "polite", children: t("view." + view.mode + "Hint") }),
					toggle("priority", () => change({ priority: !view.priority })),
					toggle("alerts", toggleAlerts),
					view.alerts ? toggle("quiet", () => change({ quiet: !view.quiet })) : null,
					toggle("history", () => change(view.history ? { history: false } : { history: true, mode: "pro" })),
					jsx("p", { style: PS.hint, children: t("view.hint") }),
					!view.history && !history.length ? null : jsx("div", { className: "dpu-range", children: [
						jsx("div", { className: "dpu-actions", children: [
							action(t("view.today"), () => setDays(1), false, !custom && days === 1),
							action(t("view.days", { n: 7 }), () => setDays(7), false, !custom && days === 7),
							action(t("view.days", { n: 30 }), () => setDays(30), false, !custom && days === 30),
							action(t("view.custom"), () => setRange(custom ? null : { start, end }), false, !!custom)
						] }),
						custom ? dayInput("start", start) : null,
						custom ? dayInput("end", end) : null,
						jsx("div", { role: "status", children: valid ? t("view.range", { start, end, n: selected.length }) : t("view.invalid") }),
					] }),
					jsx("div", { className: "dpu-actions", children: [
						view.history || history.length ? action("CSV", () => download("csv"), !selected.length) : null,
						view.history || history.length ? action("JSON", () => download("json"), !selected.length) : null,
						legacy ? action(t("view.legacy"), downloadLegacy) : null,
						view.history || history.length || legacy ? action(t("view.clear"), clear) : null
					] }),
					message && jsx("div", { role: "status", children: t(message) })
				]
			}, "options");
			return { controls };
		}
