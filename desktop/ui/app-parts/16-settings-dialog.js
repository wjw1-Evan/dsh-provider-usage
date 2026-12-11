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
		SETTINGS_TITLE.focus();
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
			glmResetAutoUse: AUTO_REDEEM_TOGGLE.checked,
			glmResetAutoUseBefore: AUTO_REDEEM_VALUES.indexOf(AUTO_REDEEM_BEFORE.value) >= 0 ? AUTO_REDEEM_BEFORE.value : "5m",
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

