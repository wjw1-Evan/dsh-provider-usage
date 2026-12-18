/* Desktop companion for dsh-multi-provider-usage.
   Runs both inside the native panel and in a normal browser. */
(() => {
	"use strict";

	const NATIVE = Boolean(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.dshDesktop);
	const OPENCODE_CONSOLE_URL = "https://opencode.ai/console";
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
	const SETTINGS_TITLE = document.getElementById("settings-title");
	const SETTINGS_FORM = document.getElementById("settings-form");
	const SETTINGS_CLOSE = document.getElementById("settings-close");
	const SETTINGS_CANCEL = document.getElementById("settings-cancel");
	const SETTINGS_SAVE = document.getElementById("settings-save");
	const SETTINGS_STATUS = document.getElementById("settings-status");
	const SETTINGS_PATH = document.getElementById("config-path");
	const SETTINGS_WARNINGS = document.getElementById("settings-warnings");
	const SETTINGS_WARNINGS_LIST = document.getElementById("settings-warnings-list");
	const CREDENTIAL_LIST = document.getElementById("credential-list");
	const AUTO_REDEEM_TOGGLE = document.getElementById("auto-redeem-toggle");
	const AUTO_REDEEM_BEFORE = document.getElementById("auto-redeem-before");
	const REFRESH_SELECT = document.getElementById("refresh-select");
	const CACHE_SELECT = document.getElementById("cache-select");
	const SHOW_BALANCES = document.getElementById("show-balances");
	const LOW_BALANCE_WARN = document.getElementById("low-balance-warn");
	const LOW_BALANCE_CRITICAL = document.getElementById("low-balance-critical");
	const LOCALE_SELECT = document.getElementById("locale-select");
	const LAUNCH_TOGGLE = document.getElementById("launch-toggle");
	const LAUNCH_NOTE = document.getElementById("launch-note");
	const UPDATE_BADGE = document.getElementById("update-badge");
	const UPDATE_VERSION = document.getElementById("update-version");
	const UPDATE_STATUS = document.getElementById("update-status");
	const UPDATE_CHECK = document.getElementById("update-check");
	const TOAST = document.getElementById("toast");

	/**
	 * The provider switches of the Settings sheet. `id` names the switch
	 * (`provider-<id>`) and its note (`provider-note-<id>`); the other two name
	 * the settings fields the switch and the note read.
	 */
	const PROVIDER_SWITCHES = [
		{ id: "deepseek", enabledKey: "deepseekEnabled", refKey: "deepseekApiKeyEnv" },
		{ id: "opencode-go", enabledKey: "opencodeGoEnabled", refKey: "opencodeGoApiKeyEnv" },
		{ id: "command-code", enabledKey: "commandCodeEnabled", refKey: "commandCodeApiKeyEnv" },
		{ id: "glm", enabledKey: "glmEnabled", refKey: "glmApiKeyEnv" },
		{ id: "kimi", enabledKey: "kimiEnabled", refKey: "kimiApiKeyEnv" },
		{ id: "minimax", enabledKey: "minimaxEnabled", refKey: "minimaxApiKeyEnv" }
	].map((row) => ({
		...row,
		toggle: document.getElementById("provider-" + row.id),
		note: document.getElementById("provider-note-" + row.id)
	}));
	// The reset-card controls follow the GLM switch alone.
	const PROVIDER_GLM = PROVIDER_SWITCHES.find((row) => row.id === "glm").toggle;

	const PROVIDER_META = [
		{ id: "deepseek", name: "DeepSeek", short: "DS", order: 0 },
		{ id: "opencode-go", name: "OpenCode GO", short: "GO", order: 1 },
		{ id: "command-code", name: "Command Code", short: "CC", order: 2 },
		{ id: "glm", name: "GLM Code Plan", short: "GLM", order: 3 },
		{ id: "kimi", name: "Kimi Code", short: "K", order: 4 },
		{ id: "minimax", name: "MiniMax Coding Plan", short: "MM", order: 5 }
	];
	const PROVIDER_INDEX = {};
	for (const item of PROVIDER_META) PROVIDER_INDEX[item.id] = item;

	const REFRESH_VALUES = [15000, 30000, 60000, 120000, 300000];
	const CACHE_VALUES = [0, 15000, 30000, 60000, 300000];
	/** How long before its expiry a GLM reset card is used, shortest first. */
	const AUTO_REDEEM_VALUES = ["5m", "1h", "6h", "24h", "72h"];
	const DEFAULT_REFRESH_MS = 60000;
	/** How long a toast stays up, and how long its fade-out takes (the
	   `.toast.is-leaving` animation in style-parts/11-toast-motion.css). */
	const TOAST_HOLD_MS = 2800;
	const TOAST_LEAVE_MS = 120;
