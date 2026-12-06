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
		renderUpdate();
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

