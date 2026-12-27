		// Browser-local preferences. Do not copy host payloads, account names,
		// source URLs, credential references or upstream errors into storage.
		const viewKey = PACKAGE_NAME + ":view:v1";
		const historyKey = PACKAGE_NAME + ":daily:v1";
		const modes = ["compact", "standard", "pro"];
		function readLocal(key) {
			try { return JSON.parse(window.localStorage.getItem(key)); }
			catch { return null; }
		}

		function readView() {
			const stored = readLocal(viewKey);
			return {
				mode: modes.includes(stored?.mode) ? stored.mode : "standard",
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
		function readHistory(now = Date.now()) {
			const stored = readLocal(historyKey);
			const start = utcDay(now - 29 * dayMs);
			const end = utcDay(now);
			if (!Array.isArray(stored)) return [];
			// Project even saved values onto the export schema. In particular a
			// modified localStorage value cannot introduce formulas in CSV.
			return stored.slice(-3000).filter(row => historyId(row?.id)
				&& typeof row.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.day)
				&& row.day >= start && row.day <= end
				&& (row.used === null || Number.isFinite(row.used))
				&& ((row.amount === null && row.currency === null)
					|| (Number.isFinite(row.amount) && validCurrency(row.currency))))
				.map(({ day, id, used, amount, currency }) => ({ day, id, used, amount, currency }));
		}

		function updateHistory(providers) {
			const now = Date.now();
			const day = utcDay(now);
			const rows = readHistory(now);
			for (const provider of providers) {
				const id = provider.id;
				if (!historyId(id)) continue;
				const used = primaryPercent(provider);
				const balance = provider.balance;
				const hasBalance = Number.isFinite(balance?.amount) && validCurrency(balance.currency);
				if (!hasBalance && used === null) continue;
				const point = { day, id, used, amount: hasBalance ? balance.amount : null, currency: hasBalance ? balance.currency : null };
				const index = rows.findIndex(row => row.id === id && row.day === day);
				if (index === -1) rows.push(point);
				else rows[index] = point;
			}
			const encoded = JSON.stringify(rows.slice(-3000));
			if (encoded !== window.localStorage.getItem(historyKey)) window.localStorage.setItem(historyKey, encoded);
		}

		function exportHistory(format) {
			const rows = readHistory();
			const csv = format === "csv";
			const text = csv
				? ["day_utc,provider,used_percent,balance,currency", ...rows.map(row => Object.values(row).join(","))].join("\r\n")
				: JSON.stringify(rows, null, 2);
			const url = URL.createObjectURL(new Blob([text], { type: csv ? "text/csv;charset=utf-8" : "application/json" }));
			const link = document.createElement("a");
			link.href = url;
			link.download = "dsh-quota-" + utcDay(Date.now()) + "." + format;
			try { link.click(); }
			finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
		}

		function trend(t, provider, history, days) {
			const jsx = react_jsx_runtime.jsx;
			const points = history.filter(row => row.id === provider.id);
			const daily = new Map(points.map(row => [row.day, row]));
			const now = Date.now();
			const dates = Array.from({ length: days }, (_, i) => utcDay(now - (days - i - 1) * dayMs));
			const currency = provider.balance?.currency;
			const charts = [];
			for (const field of ["used", "amount"]) {
				const pct = field === "used";
				const values = dates.map(day => {
					const row = daily.get(day);
					return pct || row?.currency === currency ? row?.[field] : null;
				});
				const observed = values.filter(Number.isFinite);
				if (observed.length === 0) continue;
				const max = Math.max(pct ? 100 : 0.01, ...observed.map(Math.abs));
				const format = n => pct ? formatPercent(n) + "%" : formatMoney({ amount: n, currency });
				const label = (pct ? t("view.used") : t("view.balance")) + " · " + format(observed[0]) + " → " + format(observed.at(-1));
				const bars = dates.map((day, i) => {
					const value = values[i];
					const title = day + " · " + (Number.isFinite(value) ? format(value) : "—");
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
				const cards = provider.id === "glm" ? provider.meta?.resetCards : null;
				if (cards && !cards.auto?.enabled) {
					const expiry = [cards.week, cards.fiveHour].filter(Array.isArray).flat()
						.filter(card => typeof card?.expireTime === "string" && /^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/.test(card.expireTime))
						.map(card => Date.parse(card.expireTime.replace(" ", "T") + "+08:00"))
						.filter(ms => ms > Date.now() && ms <= Date.now() + dayMs)
						.sort((a, b) => a - b)[0];
					if (expiry && previous.get("glm-expiry") !== expiry) {
						new api("DSH Quota · GLM", { body: t("view.expiry"), tag: "dsh-quota-glm-expiry" });
						previous.set("glm-expiry", expiry);
					}
				}
				const used = primaryPercent(provider);
				const before = previous.get(id);
				// A temporary loss of one metric cannot announce a recovery.
				const low = Number.isFinite(provider.balance?.amount)
					? balanceTone(provider.balance) !== "" : Boolean(before?.low);
				const high = used === null ? Boolean(before?.high) : used >= 90;
				const warning = low || high;
				previous.set(id, { warning, low, high });
				if (before?.warning === warning || (!before && !warning)) continue;
				const name = id.split(":")[0];
				new api("DSH Quota · " + name, {
					body: t(!warning ? "view.recovered" : low ? "view.low" : "view.high"),
					tag: "dsh-quota-" + name
				});
			}
		}

		function useWidgetOptions(data, stale, t, lastFreshAt) {
			// A valid 304 can be the first fresh observation on a new UTC day
			// (or after quiet hours). No extra timer or network poll is needed.
			const hourBucket = Math.floor(lastFreshAt / 3600000);
			const [view, setView] = react.useState(readView);
			const [days, setDays] = react.useState(7);
			const [message, setMessage] = react.useState("");
			const [history, setHistory] = react.useState(readHistory);
			const currentView = react.useRef(view);
			react.useEffect(() => {
				if (typeof window.addEventListener !== "function") return;
				// Stop writes in other tabs when a user clears or disables history.
				const sync = event => {
					if (!event.key || event.key === viewKey) {
						currentView.current = readView();
						setView(currentView.current);
					}
					if (!event.key || event.key === historyKey) setHistory(readHistory());
				};
				window.addEventListener("storage", sync);
				return () => window.removeEventListener("storage", sync);
			}, []);
			const alerts = react.useRef(new Map());
			const change = patch => {
				const next = { ...currentView.current, ...patch };
				currentView.current = next;
				setView(next);
				try {
					window.localStorage.setItem(viewKey, JSON.stringify(next));
					setMessage("");
				} catch { setMessage("view.storageError"); }
			};
			react.useEffect(() => {
				if (!view.alerts) alerts.current.clear();
				if (!data || stale || (!view.history && !view.alerts)) return;
				const fresh = freshRows(data);
				if (view.history) {
					try {
						updateHistory(fresh);
						setHistory(readHistory());
					} catch { setMessage("view.storageError"); }
				}
				if (view.alerts) {
					try { checkAlerts(t, fresh, alerts.current, view.quiet); }
					catch { setMessage("view.blocked"); }
				}
			}, [data, stale, view.history, view.alerts, view.quiet, hourBucket]);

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
					window.localStorage.removeItem(historyKey);
					setHistory([]);
					change({ history: false });
				} catch { setMessage("view.storageError"); }
			};
			const jsx = react_jsx_runtime.jsx;
			const action = (name, onClick) => jsx("button", { className: "dpu-refresh", type: "button", children: name, onClick }, name);
			const toggle = (key, onChange) => jsx("label", {
				children: [jsx("input", { type: "checkbox", checked: view[key], onChange }), t("view." + key)]
			}, key);
			const download = format => {
				try { exportHistory(format); }
				catch { setMessage("view.exportError"); }
			};
			const controls = jsx("details", {
				className: "dpu-options",
				children: [
					jsx("summary", { children: t("view.label") + " · " + t("view." + view.mode) }),
					jsx("div", { className: "dpu-mode", children: modes.map(mode => jsx("button", {
						type: "button", "aria-pressed": view.mode === mode, onClick: () => change({ mode }), children: t("view." + mode)
					}, mode)) }),
					toggle("priority", () => change({ priority: !view.priority })),
					toggle("alerts", toggleAlerts),
					view.alerts ? toggle("quiet", () => change({ quiet: !view.quiet })) : null,
					toggle("history", () => change(view.history ? { history: false } : { history: true, mode: "pro" })),
					jsx("div", { children: t("view.hint") }),
					!view.history && !history.length ? null : jsx("div", { className: "dpu-actions", children: [
						view.mode === "pro" && view.history ? action(t("view.days", { n: days }), () => setDays(days === 7 ? 30 : 7)) : null,
						action("CSV", () => download("csv")), action("JSON", () => download("json")),
						action(t("view.clear"), clear)
					] }),
					message && jsx("div", { role: "status", children: t(message) })
				]
			}, "options");
			return { view, controls, history, days };
		}
