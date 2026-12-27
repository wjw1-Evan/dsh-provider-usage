
		/** Snapshot the current balances keyed by provider id. */
		function balancesFromProviders(providers) {
			const out = {};
			for (const provider of providers ?? []) {
				const balance = provider?.balance;
				if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) continue;
				out[provider.id] = {
					identity: accountIdentity(provider),
					amount: balance.amount,
					currency: typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD"
				};
			}
			return out;
		}

		/** Compare two balance snapshots and return only providers whose balance changed. */
		function balanceDeltasBetween(previous, providers) {
			const out = {};
			for (const provider of providers ?? []) {
				const balance = provider?.balance;
				const before = previous?.[provider?.id];
				if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) continue;
				if (!before || typeof before.amount !== "number" || !Number.isFinite(before.amount)) continue;
				const currency = typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD";
				if (before.identity && before.identity !== accountIdentity(provider)) continue;
				const beforeCurrency = typeof before.currency === "string" && before.currency.length > 0 ? before.currency : "USD";
				if (currency !== beforeCurrency) continue;
				const raw = balance.amount - before.amount;
				if (!Number.isFinite(raw)) continue;
				// Money is displayed in cents; rounding here keeps 5.14 - 4.88 from
				// surfacing as -0.2600000000000006.
				const amount = Math.round(raw * 100) / 100;
				if (Math.abs(amount) < 0.005) continue;
				out[provider.id] = { amount, currency, from: before.amount, to: balance.amount };
			}
			return out;
		}

		/** Signed money for the per-turn balance delta. */
		function formatSignedMoney(change) {
			if (!change || typeof change.amount !== "number" || !Number.isFinite(change.amount)) return "";
			const amount = Math.abs(change.amount) < 0.005 ? 0 : change.amount;
			const absolute = Math.abs(amount).toFixed(2);
			const sign = amount < 0 ? "-" : amount > 0 ? "+" : "";
			return change.currency === "USD" || !change.currency ? sign + "$" + absolute : sign + absolute + " " + change.currency;
		}

		/**
		 * The window whose percentage is shown on the header and collapsed rail:
		 * the most constrained one (highest percentage), so an exhausted weekly
		 * window is not hidden behind a just-reset 5-hour window. Ties prefer
		 * the plan's main window (monthly, then 5-hour) for a stable label.
		 */
		function primaryWindow(provider) {
			if (!provider || !Array.isArray(provider.windows)) return null;
			const candidates = provider.windows.filter((window) => {
				return window && typeof window.percent === "number" && Number.isFinite(window.percent);
			});
			if (candidates.length === 0) return null;
			const rank = (window) => window.key === "monthly" ? 0 : (window.key === "rolling" || window.key === "five-hour") ? 1 : 2;
			return candidates.reduce((best, window) => {
				const delta = window.percent - best.percent;
				if (delta > 0) return window;
				if (delta < 0) return best;
				return rank(window) < rank(best) ? window : best;
			});
		}

		function primaryPercent(provider) {
			const window = primaryWindow(provider);
			return window && typeof window.percent === "number" && Number.isFinite(window.percent) ? window.percent : null;
		}

		function statusText(t, status) {
			const key = "status." + (typeof status === "string" && status !== "" ? status : "unknown");
			const label = t(key);
			if (label !== key) return label;
			return typeof status === "string" && status !== "" ? status : t("status.unknown");
		}

		function sourceLabel(t, source) {
			if (source === "opencode-go") return t("source.opencode-go");
			if (source === "builtin") return t("source.builtin");
			return asText(source);
		}

		/**
		 * The vendors that sell one plan on two hosts: the short name their
		 * version tooltip starts with, and the settings key that names the
		 * version in a card's status line.
		 */
		const REGION_PROVIDER_LABELS = { glm: "GLM", kimi: "Kimi", minimax: "MiniMax" };
		const REGION_STATUS_KEYS = { glm: "cfg.status.region", kimi: "cfg.kimi.region", minimax: "cfg.minimax.region" };
		/** The version kinds each vendor's adapter may report in `meta.regionKind`. */
		const REGION_PROVIDER_KINDS = {
			glm: new Set(["zai", "bigmodel", "custom"]),
			kimi: new Set(["intl", "cn", "custom"]),
			minimax: new Set(["intl", "cn", "custom"])
		};

		/** Plan version the card answered from ("zai" | "bigmodel" | "cn" | "intl" | "custom" | ""), "" for a single-host provider. */
		function providerRegionKind(provider) {
			if (!provider || !Object.hasOwn(REGION_PROVIDER_LABELS, provider.id)) return "";
			const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
			// Only this vendor's own kinds: another vendor's version never reaches the card.
			if (typeof meta.regionKind === "string" && REGION_PROVIDER_KINDS[provider.id].has(meta.regionKind)) return meta.regionKind;
			if (provider.id !== "glm") return "";
			// Older host payloads only carry the base URL.
			const base = typeof meta.region === "string" ? meta.region.replace(/\/+$/, "") : "";
			if (base === "https://api.z.ai") return "zai";
			if (base === "https://open.bigmodel.cn") return "bigmodel";
			return base === "" ? "" : "custom";
		}

		/** Base URL behind a two-host provider's card, "" when the host did not say. */
		function providerRegionBase(provider) {
			const meta = provider && provider.meta && typeof provider.meta === "object" ? provider.meta : {};
			return typeof meta.region === "string" ? meta.region : "";
		}

		/** Localized "国际版（https://api.z.ai）" naming for a two-host provider's card, "" for the others. */
		function providerRegionLabel(t, provider) {
			const kind = providerRegionKind(provider);
			if (kind === "") return "";
			const region = t("region." + kind);
			const base = providerRegionBase(provider);
			if (base === "") return region;
			return t("widget.region.title", { provider: REGION_PROVIDER_LABELS[provider.id], region: region, base: base });
		}

		function reasonLabel(t, reason) {
			const key = "reason." + (typeof reason === "string" && reason !== "" ? reason : "unknown");
			const label = t(key);
			return label === key ? t("reason.unknown") : label;
		}

		function fallbackTitle(t, fallback, source) {
			const requested = fallback && (fallback.from === "builtin" || fallback.from === "opencode-go") ? fallback.from : source;
			const raw = asText(fallback && fallback.message);
			return t("widget.fallback.title", {
				source: sourceLabel(t, source),
				requested: sourceLabel(t, requested),
				reason: reasonLabel(t, fallback && fallback.reason),
				message: raw === "" ? "" : " · " + raw
			});
		}

		/** Detect zh vs en for the tests and for hosts without a locale seat. */
		function detectLang() {
			try {
				const lang = (typeof document !== "undefined" && document.documentElement && document.documentElement.lang)
					|| (typeof navigator !== "undefined" && navigator.language)
					|| "";
				return String(lang).toLowerCase();
			} catch (_error) {
				return "";
			}
		}

		function fallbackT(key, params) {
			const table = detectLang().indexOf("zh") === 0 ? zh : en;
			let raw = Object.hasOwn(table, key) ? table[key] : Object.hasOwn(zh, key) ? zh[key] : key;
			if (params === null || params === undefined) return raw;
			return String(raw).replace(/\{(\w+)\}/g, (match, name) => (params[name] === null || params[name] === undefined ? "" : String(params[name])));
		}

		function translateFor(props) {
			return props && typeof props.t === "function" ? props.t : fallbackT;
		}

		/** Applicable windows for a provider, skipping malformed rows. */
		function providerWindows(provider) {
			return Array.isArray(provider?.windows)
				? provider.windows.filter((window) => window && typeof window.percent === "number")
				: [];
		}

		// One optional `.hint` segment: window definitions carry `window.<key>.hint`
		// for the time slot, while labels stay `window.<key>` / `balance.<key>`.
		const WINDOW_KEY = /^(window|balance)\.[a-z0-9-]+(\.hint)?$/;

		function windowLabel(t, window) {
			// Only plugin-shaped keys reach the translator: a host-supplied label must
			// never make the fallback print an arbitrary object key as its label.
			const explicit = typeof window.labelKey === "string" && WINDOW_KEY.test(window.labelKey) ? window.labelKey : "";
			const key = explicit !== "" ? explicit : "window." + asText(window.key);
			const label = t(key);
			const base = label === key ? asText(window.key) : label;
			return typeof window.note === "string" && window.note.length > 0 ? base + " · " + window.note : base;
		}

		const PROVIDER_LOGOS = {
			"qwen-token-plan-individual": { short: "Q", className: "dpu-logo-qwen" },
			"qwen-token-plan-team": { short: "Q", className: "dpu-logo-qwen" },
			"github-copilot": { short: "GH", className: "dpu-logo-github" },
			xiaomi: { short: "Mi", className: "dpu-logo-xiaomi" },
			"xiaomi-token-plan": { short: "TP", className: "dpu-logo-xiaomi" },
			moonshot: { short: "MS", className: "dpu-logo-moonshot" },
			vercel: { short: "VC", className: "dpu-logo-vercel" },
			openrouter: { short: "OR", className: "dpu-logo-openrouter" },
			"claude-local": { short: "CL", className: "dpu-logo-claude" },
			"codex-local": { short: "CX", className: "dpu-logo-codex" },
			deepseek: { short: "DS", className: "dpu-logo-deepseek" },
			"opencode-go": { short: "GO", className: "dpu-logo-opencode-go" },
			"command-code": { short: "CC", className: "dpu-logo-command-code" },
			glm: { short: "GLM", className: "dpu-logo-glm" },
			kimi: { short: "K", className: "dpu-logo-kimi" },
			minimax: { short: "MM", className: "dpu-logo-minimax" }
		};

		/** Small colored provider mark shared by the widget and settings cards. */
		function providerLogo(provider) {
			const id = provider && typeof provider.id === "string" ? provider.id.split(":")[0] : "";
			const base = EXTRA_VENDORS[id.toUpperCase()]?.[1] ?? id;
			const logo = Object.hasOwn(PROVIDER_LOGOS, base) ? PROVIDER_LOGOS[base] : {
				short: id === "" ? "?" : id.slice(0, 2).toUpperCase(),
				className: ""
			};
			// A provider that is not ok (error, disabled, unknown) is not usable right
			// now: grey its mark while keeping the same shape. Partial endpoint failures
			// still leave the provider ok and keep the brand colour.
			const muted = !provider || provider.status !== "ok";
			return react_jsx_runtime.jsx("span", {
				className: "dpu-provider-logo" + (logo.className === "" ? "" : " " + logo.className) + (muted ? " dpu-logo-muted" : ""),
				"aria-hidden": "true",
				children: logo.short
			});
		}

		function usageSummary(t, provider) {
			const meta = provider?.meta;
			if (provider?.status !== "ok" || !meta?.usageOnly || !Number.isFinite(meta.used) || meta.used < 0
				|| !["credits", "requests"].includes(meta.unit)) return "";
			return t("usageOnly." + meta.unit, { used: meta.used.toLocaleString(undefined, { maximumFractionDigits: 12 }) });
		}

		function providerPctText(provider) {
			const pct = primaryPercent(provider);
			// A balance-only provider (DeepSeek) shows its money chip instead of
			// a meaningless "—%".
			if (pct === null && providerWindows(provider).length === 0 && provider?.balance) return "";
			return pct === null ? "—" : formatPercent(pct) + "%";
		}

		function balanceBreakdown(t, balance) {
			const details = balance?.details;
			if (!details) return "";
			const money = amount => formatMoney({ amount, currency: balance.currency });
			const parts = [];
			if (Number.isFinite(details.purchased)) {
				parts.push(t("balance.details.extra", { purchased: money(details.purchased), free: money(details.free ?? 0) }));
			}
			if (Number.isFinite(details.toppedUp) && Number.isFinite(details.granted)) {
				parts.push(t("balance.deepseek.split", { toppedUp: money(details.toppedUp), granted: money(details.granted) }));
			} else if (Number.isFinite(details.toppedUp)) {
				parts.push(t("balance.toppedUp", { amount: money(details.toppedUp) }));
			} else if (Number.isFinite(details.granted)) {
				parts.push(t("balance.granted", { amount: money(details.granted) }));
			}
			for (const field of ["creditAvailable", "creditLimit", "frozen"]) {
				if (Number.isFinite(details[field]) && details[field] > 0) parts.push(t("balance." + field, { amount: money(details[field]) }));
			}
			return parts.join(" · ");
		}

		function providerBalanceNote(t, provider) {
			const usage = usageSummary(t, provider);
			if (usage) return react_jsx_runtime.jsx("div", {
				className: "dpu-provider-note", children: t("usageOnly.period", { period: provider.meta.period })
			}, "usage-note");
			const balance = provider?.balance;
			if (!balance || typeof balance !== "object") return null;
			const breakdown = balanceBreakdown(t, balance);
			if (balance.details?.available === false) {
				const warning = t(provider.id.split(":")[0] === "deepseek" ? "balance.deepseek.unavailable" : "balance.unavailable");
				return react_jsx_runtime.jsx("div", { className: "dpu-provider-note dpu-warn", children: warning }, "balance-note");
			}
			if (breakdown) {
				return react_jsx_runtime.jsx("div", { className: "dpu-provider-note", children: breakdown }, "balance-note");
			}
			if (provider.meta?.balanceOnly && Number.isFinite(balance.amount)) {
				return react_jsx_runtime.jsx("div", {
					className: "dpu-provider-note",
					children: t("view.balance") + " · " + formatMoney(balance)
				}, "balance-note");
			}
			return null;
		}

		function providerTitle(t, provider) {
			const parts = [provider.name || t("provider." + provider.id), usageSummary(t, provider) || providerPctText(provider)];
			const account = provider.account && typeof provider.account.name === "string" ? provider.account.name.trim() : "";
			if (account !== "") parts.push(account);
			const plan = provider.plan && typeof provider.plan.name === "string" ? provider.plan.name.trim() : "";
			if (plan !== "") parts.push(plan);
			const region = providerRegionLabel(t, provider);
			if (region !== "") parts.push(region);
			const money = formatMoney(provider.balance);
			if (money !== "") parts.push(money);
			const partial = provider?.meta && Array.isArray(provider.meta.errors)
				? provider.meta.errors.filter((message) => typeof message === "string" && message !== "")
				: [];
			if (provider.status !== "error" && partial.length > 0) parts.push(t("widget.partial.title", { error: partial.join("; ") }));
			if (provider.status === "error" && typeof provider.error === "string") parts.push(provider.error);
			return parts.filter((part) => typeof part === "string" && part !== "").join(" · ");
		}
