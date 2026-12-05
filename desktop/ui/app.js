// GENERATED FILE - do not edit; edit desktop/ui/app-parts/*.js and run: npm run build:desktop-ui
// (see desktop/ui/app-parts/index.mjs for the ordered part list)
/* Desktop companion for dsh-multi-provider-usage.
   Runs both inside the native panel and in a normal browser. */
(() => {
	"use strict";

	const NATIVE = Boolean(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.dshDesktop);
	const PANEL = document.getElementById("panel");
	const PROVIDERS_EL = document.getElementById("providers");
	const STATUS_LINE = document.getElementById("status-line");
	const STATUS_DOT = document.getElementById("status-dot");
	const UPDATED_EL = document.getElementById("updated");
	const STALE_BADGE = document.getElementById("stale-badge");
	const EXPECTED_LEGEND = document.getElementById("expected-legend");
	const REFRESH_BUTTON = document.getElementById("refresh-button");
	const SETTINGS_BUTTON = document.getElementById("settings-button");
	const HIDE_BUTTON = document.getElementById("hide-button");
	const SETTINGS_EL = document.getElementById("settings");
	const SETTINGS_FORM = document.getElementById("settings-form");
	const SETTINGS_CLOSE = document.getElementById("settings-close");
	const SETTINGS_CANCEL = document.getElementById("settings-cancel");
	const SETTINGS_SAVE = document.getElementById("settings-save");
	const SETTINGS_STATUS = document.getElementById("settings-status");
	const SETTINGS_PATH = document.getElementById("config-path");
	const PROVIDER_NOTE_OPENCODE = document.getElementById("provider-note-opencode-go");
	const PROVIDER_NOTE_COMMAND = document.getElementById("provider-note-command-code");
	const PROVIDER_NOTE_GLM = document.getElementById("provider-note-glm");
	const PROVIDER_OPENCODE = document.getElementById("provider-opencode-go");
	const PROVIDER_COMMAND = document.getElementById("provider-command-code");
	const PROVIDER_GLM = document.getElementById("provider-glm");
	const REFRESH_SELECT = document.getElementById("refresh-select");
	const CACHE_SELECT = document.getElementById("cache-select");
	const SHOW_BALANCES = document.getElementById("show-balances");
	const LOCALE_SELECT = document.getElementById("locale-select");
	const LAUNCH_TOGGLE = document.getElementById("launch-toggle");
	const LAUNCH_NOTE = document.getElementById("launch-note");
	const CREDENTIAL_NOTE = document.getElementById("credential-note");
	const TOAST = document.getElementById("toast");

	const PROVIDER_META = [
		{ id: "opencode-go", name: "OpenCode GO", short: "GO", order: 0 },
		{ id: "command-code", name: "Command Code", short: "CC", order: 1 },
		{ id: "glm", name: "GLM Code Plan", short: "GLM", order: 2 }
	];
	const PROVIDER_INDEX = {};
	for (const item of PROVIDER_META) PROVIDER_INDEX[item.id] = item;

	const REFRESH_VALUES = [15000, 30000, 60000, 120000, 300000];
	const CACHE_VALUES = [0, 15000, 30000, 60000, 300000];
	const DEFAULT_REFRESH_MS = 60000;

	const STRINGS = {
		zh: {
			"app.title": "额度用量",
			"action.refresh": "刷新",
			"action.settings": "设置",
			"action.hide": "隐藏",
			"action.close": "关闭",
			"action.resize": "拖动调整窗口大小",
			"status.loading": "正在读取用量…",
			"status.refreshing": "正在刷新…",
			"status.allGood": "{count} 个供应商均已更新",
			"status.partial": "{ok}/{total} 个供应商可用",
			"status.failed": "暂时无法读取用量",
			"status.cached": "显示缓存数据",
			"status.noProviders": "未启用任何供应商",
			"status.offline": "网络不可用，保留上次结果",
		"status.unauthorized": "未授权：请在 DSH Provider Usage 桌面应用中打开此页面",
			"status.updated": "更新于 {time}",
			"chip.cached": "缓存",
			"chip.error": "错误",
			"chip.exceeded": "已超额",
			"window.five-hour": "5 小时窗口",
			"window.weekly": "每周",
			"window.monthly": "每月",
			"window.mcp": "MCP",
			"window.token": "Token",
			"window.other": "其他",
			"window.noData": "暂无数据",
			"window.resetsSoon": "即将重置",
			"window.resetsIn": "{time}后重置",
			"window.resetsAt": "{time} 重置",
			"window.actual.legend": "实际",
			"window.actual.title": "实际用量 {actual}",
			"window.expected.legend": "预计剩余",
			"window.expected.legendTitle": "上方为实际用量，下方为预计剩余",
			"window.expected.title": "本窗口时间进度：已流逝 {elapsed}%，剩余 {remaining}%",
			"time.minutes": "{n} 分钟",
			"balance.zen": "Zen 余额",
			"balance.extra": "额外余额",
			"balance.generic": "余额",
			"provider.noData": "没有可显示的额度窗口",
			"glm.reset.label": "重置卡",
			"glm.reset.fiveHour": "5 小时卡",
			"glm.reset.week": "周卡",
			"glm.reset.count": "{type} ×{count}",
			"glm.reset.expires": "{date} 到期",
			"glm.reset.title": "GLM 重置卡（可用）",
			"glm.reset.card": "{type} · {grantType} · {expireTime}（UTC+8）",
			"glm.reset.cardPlain": "{type} · {expireTime}（UTC+8）",
			"glm.reset.note": "使用后恢复该额度满额并重新计时；仅列出当前可用的卡。",
			"provider.retry": "重试",
			"provider.error": "读取失败",
			"provider.disabled": "已停用",
			"provider.usesKey": "凭据：{ref}",
			"provider.usesStore": "使用 DSH 密钥库",
			"empty.title": "还没有可显示的用量",
			"empty.body": "在设置中启用至少一个供应商。密钥会从 DSH 的凭据库读取。",
			"empty.action": "打开设置",
			"settings.title": "设置",
			"settings.subtitle": "设置只保存在这台 Mac 上。",
			"settings.providers": "供应商",
			"settings.refresh": "刷新",
			"settings.interval": "刷新间隔",
			"settings.cache": "结果复用",
			"settings.appearance": "外观",
			"settings.panelMode": "面板位置",
			"settings.mode.floating": "悬浮在窗口上方",
			"settings.mode.desktop": "贴在桌面上",
			"settings.showBalances": "显示余额",
			"settings.language": "语言",
			"settings.startup": "启动",
			"settings.launchAtLogin": "登录时打开",
			"settings.credentials": "密钥",
			"settings.credentialsBody": "密钥从 DSH 凭据库或环境变量读取。要单独覆盖，请编辑：",
			"settings.cancel": "取消",
			"settings.save": "保存",
			"settings.saving": "正在保存…",
			"settings.saved": "设置已保存",
			"settings.saveFailed": "保存失败：{error}",
			"settings.loadFailed": "无法读取设置，请确认本地服务正在运行。",
			"settings.launchFailed": "无法更新登录项：{error}",
			"settings.launchUnavailable": "应用尚未安装到 ~/Applications。",
			"settings.launchEnabled": "登录时将自动启动。",
			"settings.launchDisabled": "登录时不会自动启动。",
			"settings.launchUpdating": "正在更新登录项…",
			"settings.credentialOverrides": "已配置 {count} 个密钥覆盖。",
			"settings.credentialStore": "正在使用 DSH 密钥库或环境变量。",
			"settings.browserOnly": "浏览器预览中无法更改面板位置。",
			"locale.auto": "跟随系统",
			"locale.zh": "中文",
			"locale.en": "English",
			"cache.off": "不复用",
			"duration.seconds": "{n} 秒",
			"duration.minutes": "{n} 分钟",
			"toast.hideUnavailable": "隐藏功能仅在桌面应用中可用。"
		},
		en: {
			"app.title": "Provider Usage",
			"action.refresh": "Refresh",
			"action.settings": "Settings",
			"action.hide": "Hide",
			"action.close": "Close",
			"action.resize": "Drag to resize",
			"status.loading": "Loading usage…",
			"status.refreshing": "Refreshing…",
			"status.allGood": "All {count} providers are up to date",
			"status.partial": "{ok} of {total} providers available",
			"status.failed": "Usage is unavailable right now",
			"status.cached": "Showing cached results",
			"status.noProviders": "No providers enabled",
			"status.offline": "Network unavailable — keeping the last results",
		"status.unauthorized": "Unauthorized: open this page inside the desktop app",
			"status.updated": "Updated {time}",
			"chip.cached": "Cached",
			"chip.error": "Error",
			"chip.exceeded": "Exceeded",
			"window.five-hour": "5-hour window",
			"window.weekly": "Weekly",
			"window.monthly": "Monthly",
			"window.mcp": "MCP",
			"window.token": "Token",
			"window.other": "Other",
			"window.noData": "No data",
			"window.resetsSoon": "Resetting now",
			"window.resetsIn": "Resets in {time}",
			"window.resetsAt": "Resets {time}",
			"window.actual.legend": "Actual",
			"window.actual.title": "Actual usage {actual}",
			"window.expected.legend": "Expected remaining",
			"window.expected.legendTitle": "Top bar: actual usage · bottom bar: expected remaining",
			"window.expected.title": "Window time: {elapsed}% elapsed, {remaining}% left",
			"time.minutes": "{n} min",
			"balance.zen": "Zen balance",
			"balance.extra": "Extra balance",
			"balance.generic": "Balance",
			"provider.noData": "No quota windows to show",
			"glm.reset.label": "Reset cards",
			"glm.reset.fiveHour": "5h card",
			"glm.reset.week": "Weekly card",
			"glm.reset.count": "{type} ×{count}",
			"glm.reset.expires": "expires {date}",
			"glm.reset.title": "GLM reset cards (available)",
			"glm.reset.card": "{type} · {grantType} · {expireTime} (UTC+8)",
			"glm.reset.cardPlain": "{type} · {expireTime} (UTC+8)",
			"glm.reset.note": "Using one restores that allowance in full and restarts its period; only cards available now are listed.",
			"provider.retry": "Retry",
			"provider.error": "Read failed",
			"provider.disabled": "Disabled",
			"provider.usesKey": "Key: {ref}",
			"provider.usesStore": "Using the DSH credential store",
			"empty.title": "No usage to show yet",
			"empty.body": "Enable at least one provider in Settings. Keys are read from DSH’s credential store.",
			"empty.action": "Open settings",
			"settings.title": "Settings",
			"settings.subtitle": "Settings stay on this Mac.",
			"settings.providers": "Providers",
			"settings.refresh": "Refresh",
			"settings.interval": "Refresh every",
			"settings.cache": "Reuse results for",
			"settings.appearance": "Appearance",
			"settings.panelMode": "Panel position",
			"settings.mode.floating": "Float above windows",
			"settings.mode.desktop": "On the desktop",
			"settings.showBalances": "Show balances",
			"settings.language": "Language",
			"settings.startup": "Startup",
			"settings.launchAtLogin": "Open at login",
			"settings.credentials": "Credentials",
			"settings.credentialsBody": "Keys come from DSH’s credential store or the environment. To override one, edit:",
			"settings.cancel": "Cancel",
			"settings.save": "Save",
			"settings.saving": "Saving…",
			"settings.saved": "Settings saved",
			"settings.saveFailed": "Could not save: {error}",
			"settings.loadFailed": "Could not read settings. Check that the local service is running.",
			"settings.launchFailed": "Could not update the login item: {error}",
			"settings.launchUnavailable": "The app is not installed in ~/Applications yet.",
			"settings.launchEnabled": "Starts automatically at login.",
			"settings.launchDisabled": "Does not start at login.",
			"settings.launchUpdating": "Updating the login item…",
			"settings.credentialOverrides": "{count} credential override(s) configured.",
			"settings.credentialStore": "Using the DSH credential store or environment variables.",
			"settings.browserOnly": "Panel position can only be changed in the desktop app.",
			"locale.auto": "System",
			"locale.zh": "中文",
			"locale.en": "English",
			"cache.off": "Do not reuse",
			"duration.seconds": "{n} sec",
			"duration.minutes": "{n} min",
			"toast.hideUnavailable": "Hiding the panel only works in the desktop app."
		}
	};

	let lang = "en";
	let locale = "en-US";
	let lastHeight = 0;

	const state = {
		config: null,
		settings: null,
		usage: null,
		fetchError: null,
		refreshing: false,
		inflight: null,
		inflightForce: false,
		rerun: null,
		unauthorized: false,
		lastFetch: 0,
		timer: null,
		toastTimer: null,
		saving: false,
		launchBusy: false
	};

	function t(key, vars) {
		const table = STRINGS[lang] || STRINGS.en;
		let value = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : STRINGS.en[key];
		if (value === undefined || value === null) value = key;
		if (vars) {
			value = String(value).replace(/\{(\w+)\}/g, (match, name) => {
				return vars[name] === undefined || vars[name] === null ? match : String(vars[name]);
			});
		}
		return value;
	}

	function el(tag, className, text) {
		const node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined && text !== null) node.textContent = text;
		return node;
	}

	function nativePost(message) {
		if (!NATIVE) return;
		try {
			window.webkit.messageHandlers.dshDesktop.postMessage(message);
		} catch (error) {
			/* The shell may be tearing the page down. */
		}
	}

	function resolveLang(preference) {
		if (preference === "zh" || preference === "en") return preference;
		const languages = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language || ""];
		for (const value of languages) {
			if (String(value).toLowerCase().indexOf("zh") === 0) return "zh";
		}
		return "en";
	}

	const PANEL_MODES = ["floating", "desktop"];
	const DEFAULT_PANEL_MODE = "floating";
	const LOCALES = ["auto", "zh", "en"];

	// Display preferences come back from the server (which persists whatever the
	// client last sent) and are forwarded to the native shell or echoed back in
	// later PATCHes, so they are clamped to known values on this side as well.
	function normalizePanelMode(value) {
		return PANEL_MODES.indexOf(value) >= 0 ? value : DEFAULT_PANEL_MODE;
	}

	function normalizeLocale(value) {
		return LOCALES.indexOf(value) >= 0 ? value : "auto";
	}

	/** The configured provider order limited to providers this build knows. */
	function providerOrder() {
		const order = state.config && Array.isArray(state.config.providerOrder) ? state.config.providerOrder : [];
		return order.filter((id) => typeof id === "string" && Object.prototype.hasOwnProperty.call(PROVIDER_INDEX, id));
	}

	function setLanguage(next) {
		lang = next === "zh" ? "zh" : "en";
		locale = lang === "zh" ? "zh-CN" : "en-US";
		document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
		applyStaticStrings();
	}

	function applyStaticStrings() {
		document.querySelectorAll("[data-i18n]").forEach((node) => {
			node.textContent = t(node.getAttribute("data-i18n"));
		});
		document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
			const label = t(node.getAttribute("data-i18n-aria"));
			node.setAttribute("aria-label", label);
			node.setAttribute("title", label);
		});
		const panelModeNote = document.getElementById("panel-mode-note");
		if (panelModeNote) panelModeNote.textContent = t("settings.browserOnly");
		if (EXPECTED_LEGEND) EXPECTED_LEGEND.title = t("window.expected.legendTitle");
		document.title = t("app.title");
	}

	function timeFormatter() {
		return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
	}

	function formatUpdated(iso) {
		if (!iso) return "—";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "—";
		return timeFormatter().format(date);
	}

	function resetLabel(iso) {
		if (!iso) return "";
		const date = new Date(iso);
		if (Number.isNaN(date.getTime())) return "";
		const diff = date.getTime() - Date.now();
		if (diff <= 0) return t("window.resetsSoon");
		if (diff < 3600000) {
			return t("window.resetsIn", { time: t("time.minutes", { n: Math.max(1, Math.ceil(diff / 60000)) }) });
		}
		const sameDay = date.toDateString() === new Date().toDateString();
		const options = sameDay
			? { hour: "2-digit", minute: "2-digit" }
			: { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" };
		return t("window.resetsAt", { time: new Intl.DateTimeFormat(locale, options).format(date) });
	}

	// Fraction of a quota window still left if the quota were spent evenly.
	// At the start of a window this is 1; at reset it is 0, so the expected bar
	// shows the remaining share rather than the consumed share.
	function expectedRemainingFraction(window) {
		const resetsAt = window && window.resetsAt ? new Date(window.resetsAt).getTime() : NaN;
		const windowMs = numberOf(window && window.windowMs);
		if (!Number.isFinite(resetsAt) || windowMs === null || windowMs <= 0) return null;
		const elapsed = (windowMs - (resetsAt - Date.now())) / windowMs;
		return Number.isFinite(elapsed) ? Math.max(0, Math.min(1, 1 - elapsed)) : null;
	}

	function expectedTitle(remaining) {
		const remainingPct = Math.round(remaining * 100);
		return t("window.expected.title", {
			elapsed: 100 - remainingPct,
			remaining: remainingPct
		});
	}

	function numberOf(value) {
		if (value === null || value === undefined || value === "") return null;
		const number = Number(value);
		return Number.isFinite(number) ? number : null;
	}

	function formatPercent(percent) {
		const value = numberOf(percent);
		if (value === null) return t("window.noData");
		if (value > 0 && value < 1) return "<1%";
		return Math.round(value) + "%";
	}

	function formatMoney(amount, currency) {
		const value = numberOf(amount);
		if (value === null) return "—";
		const code = typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "USD";
		try {
			return new Intl.NumberFormat(locale, {
				style: "currency",
				currency: code,
				currencyDisplay: "narrowSymbol",
				minimumFractionDigits: 2,
				maximumFractionDigits: 2
			}).format(value);
		} catch (error) {
			return value.toFixed(2) + " " + code;
		}
	}

	function formatDuration(ms) {
		const seconds = Math.round(Number(ms) / 1000);
		if (!Number.isFinite(seconds) || seconds <= 0) return t("cache.off");
		if (seconds < 60) return t("duration.seconds", { n: seconds });
		return t("duration.minutes", { n: Math.round(seconds / 60) });
	}

	function refreshInterval() {
		const value = Number(state.config && state.config.refreshMs);
		if (!Number.isFinite(value)) return DEFAULT_REFRESH_MS;
		return Math.min(1800000, Math.max(15000, value));
	}

	/**
	 * The desktop shell injects the per-launch API token out of band (a
	 * WKUserScript, never through the HTML or any JSON response). Read it lazily
	 * so a value that is not a plain string is simply treated as "no token".
	 * @returns {string}
	 */
	function desktopToken() {
		const value = window.__DSH_DESKTOP_TOKEN__;
		const token = typeof value === "string" ? value.trim() : "";
		// Anything that could fold a header is treated as no token at all; the
		// request still goes out and the server answers 401.
		return token && !/[\x00-\x1f\x7f]/.test(token) ? token : "";
	}

	/** True for the relative API paths this client uses ("/api/…"). */
	function isApiPath(path) {
		return typeof path === "string" && path.startsWith("/api/");
	}

	async function api(path, options) {
		const init = Object.assign({ cache: "no-store" }, options || {});
		const headers = Object.assign({}, init.headers || {});
		const token = desktopToken();
		if (token && isApiPath(path)) headers["Authorization"] = "Bearer " + token;
		if (init.method === "POST") headers["X-DSH-Desktop"] = "1";
		if (init.body && typeof init.body !== "string") {
			headers["Content-Type"] = "application/json";
			init.body = JSON.stringify(init.body);
		}
		init.headers = headers;
		const response = await fetch(path, init);
		let payload = null;
		try {
			payload = await response.json();
		} catch (error) {
			payload = null;
		}
		if (!response.ok) {
			let message = payload && (payload.message || payload.error) ? (payload.message || payload.error) : "HTTP " + response.status;
			// A rejected token is not a transient server error: say so in the
			// user's language instead of echoing the raw payload.
			if (response.status === 401) message = t("status.unauthorized");
			const failure = new Error(message);
			failure.status = response.status;
			failure.payload = payload;
			throw failure;
		}
		return payload;
	}

	function nativePostHeight() {
		if (!NATIVE) return;
		// Once the user has dragged the grip, the window keeps the size they
		// chose; content scrolls inside it instead of resizing the window.
		if (document.documentElement.classList.contains("manual-size")) return;
		// Measure synchronously instead of waiting for requestAnimationFrame.
		// The panel can load while its window is still hidden (login, locked
		// screen, another Space); WebKit throttles rAF there, and a dropped
		// frame would leave the native window stuck at its initial height.
		// The panel is capped at 100vh while it lives in the current window, so
		// lift that cap for one measurement and let real content grow the window.
		PANEL.style.maxHeight = "none";
		const height = Math.ceil(PANEL.getBoundingClientRect().height);
		PANEL.style.maxHeight = "";
		if (!height || Math.abs(height - lastHeight) < 1) return;
		lastHeight = height;
		nativePost({ type: "resize", height: height });
	}

	function setDot(className) {
		STATUS_DOT.className = "status-dot" + (className ? " " + className : "");
	}

	function summarize() {
		const usage = state.usage;
		const enabled = usage && Array.isArray(usage.enabled) ? usage.enabled : [];
		const providers = usage && Array.isArray(usage.providers) ? usage.providers : [];
		const failed = providers.filter((provider) => provider.status === "error").length;
		// provider.fallback marks a source fallback (usage service -> built-in
		// HTTP), not old data: a healthy read can carry it, so only servedStale
		// may light the cached state.
		const stale = Boolean(usage && usage.servedStale) || providers.some((provider) => provider.servedStale);
		return { enabled: enabled, providers: providers, failed: failed, stale: stale };
	}

	function renderStatus() {
		const usage = state.usage;
		const summary = summarize();
		let dot = "";
		let line = t("status.loading");

		if (state.unauthorized) {
			dot = "is-err";
			line = t("status.unauthorized");
		} else if (state.refreshing) {
			dot = "is-load";
			line = usage ? t("status.refreshing") : t("status.loading");
		} else if (state.fetchError) {
			dot = usage ? "is-warn" : "is-err";
			line = usage ? t("status.offline") : t("status.failed");
		} else if (usage) {
			if (!summary.enabled.length) {
				line = t("status.noProviders");
			} else if (!summary.providers.length || summary.failed >= summary.providers.length) {
				dot = "is-err";
				line = t("status.failed");
			} else if (summary.failed > 0) {
				dot = "is-warn";
				line = t("status.partial", { ok: summary.providers.length - summary.failed, total: summary.providers.length });
			} else if (summary.stale) {
				dot = "is-warn";
				line = t("status.cached");
			} else {
				dot = "is-ok";
				line = t("status.allGood", { count: summary.enabled.length });
			}
		}

		setDot(dot);
		STATUS_LINE.textContent = line;
		STATUS_LINE.title = line;
		// fetchedAt is stamped on every poll; dataFetchedAt is when the numbers
		// on screen were actually read, so a cached answer keeps its own age.
		const renderedAt = usage ? (usage.dataFetchedAt || usage.fetchedAt) : null;
		UPDATED_EL.textContent = renderedAt ? t("status.updated", { time: formatUpdated(renderedAt) }) : "—";
		STALE_BADGE.hidden = !(usage && (summary.stale || state.fetchError));
		if (EXPECTED_LEGEND) EXPECTED_LEGEND.hidden = !summary.providers.some((provider) => {
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			return windows.some((window) => numberOf(window.percent) !== null && expectedRemainingFraction(window) !== null);
		});
		REFRESH_BUTTON.classList.toggle("spinning", state.refreshing);
		REFRESH_BUTTON.setAttribute("aria-busy", state.refreshing ? "true" : "false");
		nativePostHeight();
	}

	function providerChip(provider) {
		const stale = Boolean(provider.servedStale);
		const failed = provider.status === "error";
		const exceeded = (Array.isArray(provider.windows) ? provider.windows : []).some((window) => {
			return window.status === "exceeded" || numberOf(window.percent) >= 100;
		});
		if (stale) return el("span", "provider-chip is-stale", t("chip.cached"));
		if (failed) return el("span", "provider-chip is-error", t("chip.error"));
		if (exceeded) return el("span", "provider-chip is-error", t("chip.exceeded"));
		return null;
	}

	function providerMetaParts(provider) {
		const parts = [];
		const plan = provider.plan;
		if (typeof plan === "string" && plan) {
			parts.push(plan);
		} else if (plan && typeof plan === "object") {
			const name = plan.name || plan.label || plan.tier || plan.plan;
			if (typeof name === "string" && name) parts.push(name);
		}
		const account = provider.account;
		const accountName = account && (account.name || account.id || account.ref);
		if (typeof accountName === "string" && accountName) parts.push(accountName);
		return parts;
	}

	function windowLabel(window) {
		const key = window.labelKey || (window.key ? "window." + window.key : "window.other");
		const label = t(key);
		return label === key ? t("window.other") : label;
	}

	function renderWindows(windows) {
		const wrap = el("div", "provider-windows");
		for (const window of windows) {
			const percent = numberOf(window.percent);
			const row = el("div", "window-row");
			row.appendChild(el("span", "window-label", windowLabel(window)));
			const reset = resetLabel(window.resetsAt);
			if (reset) {
				const resetNode = el("span", "window-reset", reset);
				resetNode.title = reset;
				row.appendChild(resetNode);
			}
			row.appendChild(el("span", "window-value", formatPercent(percent)));
			const bars = el("div", "window-bars");
			const progress = document.createElement("progress");
			progress.max = 100;
			progress.value = percent === null ? 0 : Math.max(0, Math.min(100, percent));
			const actualTitle = t("window.actual.title", { actual: formatPercent(percent) });
			progress.title = actualTitle;
			progress.setAttribute("aria-label", actualTitle);
			if (percent === null) {
				row.classList.add("is-empty");
			} else if (window.status === "exceeded" || percent >= 90) {
				row.classList.add("is-danger");
			} else if (percent >= 70) {
				row.classList.add("is-warn");
			}
			const track = el("div", "window-track");
			track.appendChild(progress);
			bars.appendChild(track);
			const expectedRemaining = percent === null ? null : expectedRemainingFraction(window);
			if (expectedRemaining !== null) {
				const title = expectedTitle(expectedRemaining);
				const expectedTrack = el("div", "window-track is-expected");
				expectedTrack.title = title;
				expectedTrack.setAttribute("role", "progressbar");
				expectedTrack.setAttribute("aria-label", title);
				expectedTrack.setAttribute("aria-valuemin", "0");
				expectedTrack.setAttribute("aria-valuemax", "100");
				expectedTrack.setAttribute("aria-valuenow", String(Math.round(expectedRemaining * 100)));
				const elapsedPart = el("span", "window-track-elapsed");
				elapsedPart.style.width = ((1 - expectedRemaining) * 100) + "%";
				const remainingPart = el("span", "window-track-remaining");
				remainingPart.style.width = (expectedRemaining * 100) + "%";
				expectedTrack.append(elapsedPart, remainingPart);
				bars.appendChild(expectedTrack);
			}
			row.appendChild(bars);
			wrap.appendChild(row);
		}
		return wrap;
	}

	function createBalanceRow(balance) {
		if (!balance || numberOf(balance.amount) === null) return null;
		const row = el("div", "balance-row");
		const key = balance.labelKey || "balance.generic";
		const label = t(key);
		row.appendChild(el("span", "balance-label", label === key ? t("balance.generic") : label));
		row.appendChild(el("span", "balance-value", formatMoney(balance.amount, balance.currency)));
		return row;
	}

	function createErrorBlock(provider) {
		const block = el("div", "provider-error");
		block.appendChild(el("p", null, provider.error || t("provider.error")));
		const retry = el("button", "retry-button", t("provider.retry"));
		retry.type = "button";
		retry.addEventListener("click", () => {
			refreshUsage({ force: true, manual: true });
		});
		block.appendChild(retry);
		return block;
	}

	// Available GLM reset cards live under meta.resetCards, read best-effort by
	// the provider. They are not quota windows, so they render as their own
	// compact line: a visible summary plus one tooltip line per card. Expiry
	// times arrive as Beijing time without a zone marker, so the tooltip labels
	// them UTC+8 instead of letting the browser guess the local zone.
	function renderResetCards(provider) {
		const meta = provider && typeof provider.meta === "object" && provider.meta !== null ? provider.meta : null;
		const cards = meta && typeof meta.resetCards === "object" && meta.resetCards !== null ? meta.resetCards : null;
		if (!cards) return null;
		const read = (list) => (Array.isArray(list) ? list : []).filter((card) => {
			return card && typeof card === "object" && typeof card.expireTime === "string" && card.expireTime.length >= 10;
		});
		const groups = [
			{ type: t("glm.reset.fiveHour"), cards: read(cards.fiveHour) },
			{ type: t("glm.reset.week"), cards: read(cards.week) }
		];
		let total = 0;
		let earliest = "";
		for (const group of groups) {
			total += group.cards.length;
			for (const card of group.cards) {
				if (!earliest || card.expireTime < earliest) earliest = card.expireTime;
			}
		}
		if (!total) return null;
		const parts = [];
		for (const group of groups) {
			if (group.cards.length) parts.push(t("glm.reset.count", { type: group.type, count: group.cards.length }));
		}
		parts.push(t("glm.reset.expires", { date: earliest.slice(0, 10) }));
		const line = el("p", "provider-resets", t("glm.reset.label") + " " + parts.join(" · "));
		const tip = [t("glm.reset.title")];
		for (const group of groups) {
			for (const card of group.cards) {
				const grantType = typeof card.grantType === "string" ? card.grantType.trim() : "";
				tip.push(grantType
					? t("glm.reset.card", { type: group.type, grantType: grantType, expireTime: card.expireTime })
					: t("glm.reset.cardPlain", { type: group.type, expireTime: card.expireTime }));
			}
		}
		tip.push(t("glm.reset.note"));
		line.title = tip.join("\n");
		return line;
	}

	function createProviderCard(provider) {
		const meta = PROVIDER_INDEX[provider.id] || { name: provider.id, short: String(provider.id).slice(0, 3).toUpperCase(), order: 99 };
		const card = el("article", "provider provider-" + provider.id);
		const head = el("div", "provider-head");
		head.appendChild(el("div", "provider-badge", meta.short));
		const title = el("div", "provider-title");
		title.appendChild(el("h2", null, meta.name));
		const parts = providerMetaParts(provider);
		if (parts.length) title.appendChild(el("p", "provider-meta", parts.join(" · ")));
		head.appendChild(title);
		const chip = providerChip(provider);
		if (chip) head.appendChild(chip);
		card.appendChild(head);

		const windows = Array.isArray(provider.windows) ? provider.windows : [];
		if (windows.length) {
			card.appendChild(renderWindows(windows));
		} else if (provider.status !== "error") {
			card.appendChild(el("p", "provider-meta", t("provider.noData")));
		}

		const resets = renderResetCards(provider);
		if (resets) card.appendChild(resets);

		if (!state.config || state.config.showBalances !== false) {
			const balance = createBalanceRow(provider.balance);
			if (balance) card.appendChild(balance);
		}

		if (provider.status === "error" || provider.error) {
			card.appendChild(createErrorBlock(provider));
		}
		return card;
	}

	function rankProvider(id) {
		const order = providerOrder();
		const index = order.indexOf(id);
		if (index >= 0) return index;
		const meta = PROVIDER_INDEX[id];
		return 100 + (meta ? meta.order : 99);
	}

	function renderEmptyState() {
		const box = el("div", "empty-state");
		box.appendChild(el("h2", null, t("empty.title")));
		box.appendChild(el("p", null, t("empty.body")));
		const button = el("button", "button button-primary", t("empty.action"));
		button.type = "button";
		button.addEventListener("click", openSettings);
		box.appendChild(button);
		PROVIDERS_EL.replaceChildren(box);
		nativePostHeight();
	}

	function renderErrorState(error) {
		const box = el("div", "empty-state");
		box.appendChild(el("h2", null, t("status.failed")));
		box.appendChild(el("p", null, error && error.message ? error.message : t("status.offline")));
		// After a rejected token a retry cannot succeed until the page is
		// reopened from the app, so do not offer the button.
		if (!state.unauthorized) {
			const button = el("button", "button button-primary", t("provider.retry"));
			button.type = "button";
			button.addEventListener("click", () => {
				refreshUsage({ force: true, manual: true });
			});
			box.appendChild(button);
		}
		PROVIDERS_EL.replaceChildren(box);
		nativePostHeight();
	}

	function renderUsage() {
		if (!state.usage) return;
		const usage = state.usage;
		const enabled = Array.isArray(usage.enabled) ? usage.enabled : [];
		const providers = Array.isArray(usage.providers) ? usage.providers.slice() : [];

		PROVIDERS_EL.replaceChildren();
		if (!enabled.length) {
			renderEmptyState();
			renderStatus();
			return;
		}

		providers.sort((a, b) => rankProvider(a.id) - rankProvider(b.id));
		if (!providers.length) {
			renderEmptyState();
			renderStatus();
			return;
		}

		for (const provider of providers) PROVIDERS_EL.appendChild(createProviderCard(provider));
		renderStatus();
	}

	function scheduleNext() {
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		if (document.hidden || state.unauthorized) return;
		state.timer = setTimeout(() => {
			// The scheduled poll must stay authoritative: an unforced read lands
			// inside the collector's cache window (cacheMs 30 s is shorter than
			// every refresh interval) and would answer with last-known data
			// forever, pinning the "Cached" state. The server throttles forced
			// reads to one per 5 s, which no poll interval can hit.
			refreshUsage({ force: true });
		}, refreshInterval());
	}

	function refreshUsage(options) {
		const settings = options || {};
		const force = Boolean(settings.force);
		const manual = Boolean(settings.manual);
		// Without a valid token the server rejects every request: stop the retry
		// loop and let only an explicit user action try again.
		if (state.unauthorized && !manual) return Promise.resolve();

		if (state.inflight) {
			if (force && !state.inflightForce) {
				// A user-triggered refresh must not be swallowed by a background
				// request that is already on the wire: queue a forced refresh that
				// starts as soon as the current one settles, and hand the caller
				// its promise.
				if (state.rerun) return state.rerun.promise;
				let start;
				const promise = new Promise((resolve) => {
					start = resolve;
				});
				state.rerun = { force: true, manual, promise, start };
				state.refreshing = true;
				if (state.timer) clearTimeout(state.timer);
				state.timer = null;
				renderStatus();
				return promise;
			}
			return state.inflight;
		}

		state.inflightForce = force;
		state.refreshing = true;
		if (state.timer) clearTimeout(state.timer);
		state.timer = null;
		renderStatus();

		state.inflight = (async () => {
			try {
				const usage = await api(force ? "/api/usage?refresh=1" : "/api/usage");
				state.usage = usage;
				state.fetchError = null;
				state.unauthorized = false;
				state.lastFetch = Date.now();
				renderUsage();
			} catch (error) {
				state.fetchError = error;
				if (error && error.status === 401) {
					// Polling cannot recover from a rejected token; drop the
					// pending timer so no further automatic requests go out.
					state.unauthorized = true;
					if (state.timer) clearTimeout(state.timer);
					state.timer = null;
				}
				if (state.usage) {
					renderUsage();
					if (manual) showToast(state.unauthorized ? t("status.unauthorized") : t("status.offline"));
				} else {
					renderErrorState(error);
				}
			} finally {
				const rerun = state.rerun;
				state.rerun = null;
				state.refreshing = false;
				state.inflight = null;
				state.inflightForce = false;
				renderStatus();
				if (rerun) {
					const next = refreshUsage({ force: rerun.force, manual: rerun.manual });
					rerun.start(next);
				} else {
					scheduleNext();
				}
			}
		})();

		return state.inflight;
	}

	function showToast(message) {
		if (!message) return;
		TOAST.textContent = message;
		TOAST.hidden = false;
		if (state.toastTimer) clearTimeout(state.toastTimer);
		state.toastTimer = setTimeout(() => {
			TOAST.hidden = true;
			state.toastTimer = null;
		}, 2800);
	}

	function setSettingsStatus(message, tone) {
		SETTINGS_STATUS.textContent = message || "";
		SETTINGS_STATUS.classList.toggle("is-ok", tone === true && Boolean(message));
	}

	function setSettingsBusy(busy) {
		SETTINGS_SAVE.disabled = busy;
		SETTINGS_CANCEL.disabled = busy;
		SETTINGS_SAVE.textContent = busy ? t("settings.saving") : t("settings.save");
	}

	function noteFor(enabled, ref) {
		if (!enabled) return t("provider.disabled");
		if (ref) return t("provider.usesKey", { ref: ref });
		return t("provider.usesStore");
	}

	function updateLaunchUI() {
		const launch = state.settings && state.settings.launchAtLogin;
		if (!launch) {
			LAUNCH_TOGGLE.checked = false;
			LAUNCH_TOGGLE.disabled = true;
			LAUNCH_NOTE.textContent = "";
			return;
		}
		LAUNCH_TOGGLE.checked = Boolean(launch.enabled);
		LAUNCH_TOGGLE.disabled = !launch.appInstalled || state.launchBusy;
		LAUNCH_NOTE.textContent = !launch.appInstalled
			? t("settings.launchUnavailable")
			: launch.enabled ? t("settings.launchEnabled") : t("settings.launchDisabled");
	}

	function selectValue(select, value) {
		const text = String(value);
		const exists = Array.prototype.some.call(select.options, (option) => option.value === text);
		if (!exists) {
			const option = document.createElement("option");
			option.value = text;
			option.textContent = formatDuration(value);
			select.appendChild(option);
		}
		select.value = text;
	}

	function buildSelects() {
		const fill = (select, values, isCache) => {
			select.replaceChildren();
			for (const value of values) {
				const option = document.createElement("option");
				option.value = String(value);
				option.textContent = isCache && Number(value) === 0 ? t("cache.off") : formatDuration(value);
				select.appendChild(option);
			}
		};

		const currentRefresh = state.config ? Number(state.config.refreshMs) : DEFAULT_REFRESH_MS;
		const refreshValues = REFRESH_VALUES.slice();
		if (Number.isFinite(currentRefresh) && refreshValues.indexOf(currentRefresh) < 0) refreshValues.push(currentRefresh);
		refreshValues.sort((a, b) => a - b);
		fill(REFRESH_SELECT, refreshValues, false);

		const currentCache = state.config ? Number(state.config.cacheMs) : 30000;
		const cacheValues = CACHE_VALUES.slice();
		if (Number.isFinite(currentCache) && cacheValues.indexOf(currentCache) < 0) cacheValues.push(currentCache);
		cacheValues.sort((a, b) => a - b);
		fill(CACHE_SELECT, cacheValues, true);

		LOCALE_SELECT.replaceChildren();
		for (const value of ["auto", "zh", "en"]) {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = t("locale." + value);
			LOCALE_SELECT.appendChild(option);
		}
	}

	function populateSettings() {
		if (!state.config) return;
		const config = state.config;

		PROVIDER_OPENCODE.checked = config.opencodeGoEnabled !== false;
		PROVIDER_COMMAND.checked = config.commandCodeEnabled !== false;
		PROVIDER_GLM.checked = config.glmEnabled !== false;
		PROVIDER_NOTE_OPENCODE.textContent = noteFor(PROVIDER_OPENCODE.checked, config.opencodeGoApiKeyEnv);
		PROVIDER_NOTE_COMMAND.textContent = noteFor(PROVIDER_COMMAND.checked, config.commandCodeApiKeyEnv);
		PROVIDER_NOTE_GLM.textContent = noteFor(PROVIDER_GLM.checked, config.glmApiKeyEnv);

		selectValue(REFRESH_SELECT, config.refreshMs);
		selectValue(CACHE_SELECT, config.cacheMs);
		SHOW_BALANCES.checked = config.showBalances !== false;
		LOCALE_SELECT.value = normalizeLocale(config.locale);

		const modeInputs = document.getElementsByName("panelMode");
		const panelMode = normalizePanelMode(config.panelMode);
		for (const input of modeInputs) {
			input.checked = input.value === panelMode;
			input.disabled = !NATIVE;
		}

		SETTINGS_PATH.textContent = state.settings && state.settings.file ? state.settings.file : "~/.dsh-provider-usage/desktop.json";
		const overrides = Number(config.credentialOverrideCount) || 0;
		CREDENTIAL_NOTE.textContent = overrides > 0
			? t("settings.credentialOverrides", { count: overrides })
			: t("settings.credentialStore");

		updateLaunchUI();
	}

	function updateProviderNotes() {
		if (!state.config) return;
		PROVIDER_NOTE_OPENCODE.textContent = noteFor(PROVIDER_OPENCODE.checked, state.config.opencodeGoApiKeyEnv);
		PROVIDER_NOTE_COMMAND.textContent = noteFor(PROVIDER_COMMAND.checked, state.config.commandCodeApiKeyEnv);
		PROVIDER_NOTE_GLM.textContent = noteFor(PROVIDER_GLM.checked, state.config.glmApiKeyEnv);
	}

	async function loadSettings() {
		try {
			const payload = await api("/api/settings");
			state.settings = payload;
			state.config = payload && payload.config ? payload.config : null;
			setLanguage(resolveLang(state.config && state.config.locale));
			buildSelects();
			populateSettings();
			if (NATIVE && state.config && state.config.panelMode) {
				nativePost({ type: "panel-mode", mode: normalizePanelMode(state.config.panelMode) });
			}
			if (state.usage) renderUsage();
			else renderStatus();
			return true;
		} catch (error) {
			return false;
		}
	}

	function addPanelModeNote() {
		if (NATIVE) return;
		const segmented = document.querySelector(".segmented");
		if (!segmented || document.getElementById("panel-mode-note")) return;
		const note = el("p", "settings-hint", t("settings.browserOnly"));
		note.id = "panel-mode-note";
		segmented.parentElement.appendChild(note);
	}

	async function openSettings() {
		if (!state.config) {
			const loaded = await loadSettings();
			if (!loaded) {
				showToast(t("settings.loadFailed"));
				return;
			}
		}
		populateSettings();
		SETTINGS_EL.hidden = false;
		SETTINGS_EL.setAttribute("aria-hidden", "false");
		nativePost({ type: "settings", open: true });
		setSettingsStatus("", null);
		SETTINGS_CLOSE.focus();
		nativePostHeight();
	}

	function closeSettings() {
		if (SETTINGS_EL.hidden) return;
		SETTINGS_EL.hidden = true;
		SETTINGS_EL.setAttribute("aria-hidden", "true");
		nativePost({ type: "settings", open: false });
		SETTINGS_BUTTON.focus();
		nativePostHeight();
	}

	async function saveSettings(event) {
		event.preventDefault();
		if (state.saving || !state.config) return;
		const modeInput = document.querySelector('input[name="panelMode"]:checked');
		const patch = {
			opencodeGoEnabled: PROVIDER_OPENCODE.checked,
			commandCodeEnabled: PROVIDER_COMMAND.checked,
			glmEnabled: PROVIDER_GLM.checked,
			refreshMs: Number(REFRESH_SELECT.value),
			cacheMs: Number(CACHE_SELECT.value),
			panelMode: normalizePanelMode(modeInput && NATIVE ? modeInput.value : state.config.panelMode),
			showBalances: SHOW_BALANCES.checked,
			locale: normalizeLocale(LOCALE_SELECT.value)
		};

		state.saving = true;
		setSettingsBusy(true);
		setSettingsStatus("", null);
		try {
			const payload = await api("/api/settings", { method: "POST", body: patch });
			state.settings = payload;
			state.config = payload && payload.config ? payload.config : state.config;
			setLanguage(resolveLang(state.config.locale));
			buildSelects();
			populateSettings();
			renderUsage();
			if (NATIVE) nativePost({ type: "panel-mode", mode: normalizePanelMode(state.config.panelMode) });
			closeSettings();
			showToast(t("settings.saved"));
			refreshUsage({ force: true });
		} catch (error) {
			setSettingsStatus(t("settings.saveFailed", { error: error.message }), false);
		} finally {
			state.saving = false;
			setSettingsBusy(false);
		}
	}

	async function onLaunchToggle() {
		if (state.launchBusy) return;
		const launch = state.settings && state.settings.launchAtLogin;
		if (!launch || !launch.appInstalled) {
			updateLaunchUI();
			return;
		}
		const desired = LAUNCH_TOGGLE.checked;
		state.launchBusy = true;
		LAUNCH_TOGGLE.disabled = true;
		LAUNCH_NOTE.textContent = t("settings.launchUpdating");
		try {
			const payload = await api("/api/launch-at-login", { method: "POST", body: { enabled: desired } });
			if (payload && payload.launchAtLogin) {
				state.settings.launchAtLogin = Object.assign({}, launch, payload.launchAtLogin);
			}
			setSettingsStatus("", null);
			showToast(desired ? t("settings.launchEnabled") : t("settings.launchDisabled"));
		} catch (error) {
			const unavailable = error.payload && error.payload.error === "app-not-installed";
			setSettingsStatus(unavailable ? t("settings.launchUnavailable") : t("settings.launchFailed", { error: error.message }), false);
		} finally {
			state.launchBusy = false;
			updateLaunchUI();
		}
	}

	function hidePanel() {
		if (NATIVE) {
			nativePost({ type: "hide" });
		} else {
			showToast(t("toast.hideUnavailable"));
		}
	}

	function bindEvents() {
		REFRESH_BUTTON.addEventListener("click", () => {
			refreshUsage({ force: true, manual: true });
		});
		SETTINGS_BUTTON.addEventListener("click", openSettings);
		HIDE_BUTTON.addEventListener("click", hidePanel);
		SETTINGS_CLOSE.addEventListener("click", closeSettings);
		SETTINGS_CANCEL.addEventListener("click", closeSettings);
		SETTINGS_FORM.addEventListener("submit", saveSettings);
		SETTINGS_EL.addEventListener("click", (event) => {
			if (event.target === SETTINGS_EL) closeSettings();
		});
		LAUNCH_TOGGLE.addEventListener("change", onLaunchToggle);
		PROVIDER_OPENCODE.addEventListener("change", updateProviderNotes);
		PROVIDER_COMMAND.addEventListener("change", updateProviderNotes);
		PROVIDER_GLM.addEventListener("change", updateProviderNotes);

		PROVIDERS_EL.addEventListener("click", (event) => {
			const target = event.target;
			if (target && target.classList && target.classList.contains("retry-button")) {
				refreshUsage({ force: true, manual: true });
			}
		});

		document.addEventListener("keydown", (event) => {
			if (event.key === "Escape" && !SETTINGS_EL.hidden) {
				closeSettings();
			}
		});

		document.addEventListener("visibilitychange", () => {
			if (document.hidden) {
				if (state.timer) clearTimeout(state.timer);
				state.timer = null;
				return;
			}
			const age = state.lastFetch ? Date.now() - state.lastFetch : Infinity;
			if (age >= refreshInterval()) refreshUsage({ force: false });
			else scheduleNext();
		});

		window.addEventListener("focus", () => {
			if (document.hidden) return;
			const age = state.lastFetch ? Date.now() - state.lastFetch : Infinity;
			if (age >= Math.max(15000, refreshInterval() / 2)) refreshUsage({ force: false });
		});

		window.addEventListener("online", () => {
			refreshUsage({ force: true });
		});

		window.addEventListener("resize", nativePostHeight);
	}

	async function boot() {
		setLanguage(resolveLang(null));
		document.documentElement.classList.add(NATIVE ? "native" : "browser");
		addPanelModeNote();
		buildSelects();
		bindEvents();
		applyStaticStrings();
		STATUS_LINE.textContent = t("status.loading");
		setDot("is-load");

		await loadSettings();
		await refreshUsage({ force: true });

		if (document.fonts && document.fonts.ready) {
			document.fonts.ready.then(nativePostHeight).catch(() => {});
		}
		nativePostHeight();
	}

	window.dshRefresh = (force) => refreshUsage({ force: force !== false, manual: true });
	window.dshOpenSettings = () => { openSettings(); };
	window.dshSetManualSize = (enabled) => {
		const manual = Boolean(enabled);
		document.documentElement.classList.toggle("manual-size", manual);
		if (!manual) {
			// The page may be returning to the same content height it had before
			// the manual resize; force a fresh measurement and native post.
			lastHeight = 0;
			nativePostHeight();
		}
	};

	boot().catch((error) => {
		renderErrorState(error);
		renderStatus();
	});
})();
