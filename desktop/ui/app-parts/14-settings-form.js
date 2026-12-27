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

		// The leads are a closed set the server validates, so the select lists
		// exactly those and never a stray saved value.
		AUTO_REDEEM_BEFORE.replaceChildren();
		for (const value of AUTO_REDEEM_VALUES) {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = t("glm.reset.lead." + value);
			AUTO_REDEEM_BEFORE.appendChild(option);
		}
	}

	/** The lead only matters while the switch is on and GLM itself is enabled. */
	function syncAutoRedeemControls() {
		AUTO_REDEEM_TOGGLE.disabled = state.config?.glmEnabled === false;
		AUTO_REDEEM_BEFORE.disabled = state.config?.glmEnabled === false || !AUTO_REDEEM_TOGGLE.checked;
	}

	function populateSettings() {
		if (!state.config) return;
		const config = state.config;

		selectValue(REFRESH_SELECT, config.refreshMs);
		selectValue(CACHE_SELECT, config.cacheMs);
		// A saved boolean opt-in is required before a card can be spent.
		AUTO_REDEEM_TOGGLE.checked = config.glmResetAutoUse === true;
		AUTO_REDEEM_BEFORE.value = AUTO_REDEEM_VALUES.indexOf(config.glmResetAutoUseBefore) >= 0 ? config.glmResetAutoUseBefore : "5m";
		syncAutoRedeemControls();
		SHOW_BALANCES.checked = config.showBalances !== false;
		LOCALE_SELECT.value = normalizeLocale(config.locale);
		if (UPDATE_VERSION) {
			const app = state.settings && state.settings.app ? state.settings.app : null;
			UPDATE_VERSION.textContent = app && app.version ? app.version : "—";
		}

		LOW_BALANCE_WARN.value = String(numberOf(config.lowBalanceWarn) ?? 5);
		LOW_BALANCE_CRITICAL.value = String(numberOf(config.lowBalanceCritical) ?? 1);

		const modeInputs = document.getElementsByName("panelMode");
		const panelMode = normalizePanelMode(config.panelMode);
		for (const input of modeInputs) {
			input.checked = input.value === panelMode;
			input.disabled = !NATIVE;
		}

		SETTINGS_PATH.textContent = state.settings && state.settings.file ? state.settings.file : "~/.dsh-provider-usage/desktop.json";
		renderSettingsWarnings();
		editAccount(null);
		renderExtraAccounts();

		updateLaunchUI();
		renderUpdateSettings();
	}

	/**
	 * Values a hand-edited settings file set that the server ignored (a host,
	 * credential name or path outside the vendor's rules): named here so the
	 * user can see why the file and the running settings disagree.
	 */
	function renderSettingsWarnings() {
		if (!SETTINGS_WARNINGS || !SETTINGS_WARNINGS_LIST) return;
		const warnings = state.settings && Array.isArray(state.settings.warnings) ? state.settings.warnings : [];
		SETTINGS_WARNINGS.hidden = warnings.length === 0;
		SETTINGS_WARNINGS_LIST.replaceChildren(...warnings.map((warning) => {
			const item = document.createElement("li");
			item.textContent = String(warning);
			return item;
		}));
	}

	/** Presence/source of one editable key, from the last settings payload. */
	function credentialStatus(provider) {
		const statuses = state.settings && state.settings.credentials;
		const status = statuses && typeof statuses === "object" ? statuses[provider] : null;
		return status && typeof status === "object"
			? status
			: { ref: "", configured: false, source: null };
	}

	function credentialNoteText(status) {
		if (!status.configured) return t("credentials.missing");
		if (status.source === "override") return t("credentials.legacy");
		if (status.source === "keychain") return t("credentials.saved");
		return t("credentials.fromEnv", { ref: status.ref || "" });
	}
