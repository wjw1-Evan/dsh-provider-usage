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
		if (UPDATE_TOGGLE) UPDATE_TOGGLE.checked = config.updateCheck !== false;
		if (UPDATE_VERSION) {
			const app = state.settings && state.settings.app ? state.settings.app : null;
			UPDATE_VERSION.textContent = app && app.version ? app.version : "—";
		}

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
		renderUpdateSettings();
	}

