	/** The element that had focus when the sheet opened; focus returns there. */
	let settingsOpener = null;

	async function openSettings() {
		if (!SETTINGS_EL.hidden) {
			populateSettings();
			SETTINGS_TITLE.focus();
			return;
		}
		// Captured before any await: by the time the sheet opens the click may
		// already have moved focus.
		const active = document.activeElement;
		const opener = active && active !== document.body && active !== document.documentElement ? active : null;
		if (!state.config) {
			const loaded = await loadSettings();
			if (!loaded) {
				showToast(t("settings.loadFailed"));
				return;
			}
		}
		settingsOpener = opener;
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
		const opener = settingsOpener;
		settingsOpener = null;
		if (opener && typeof opener.focus === "function" && opener.isConnected !== false) opener.focus();
		else SETTINGS_BUTTON.focus();
		nativePostHeight();
	}

	const SETTINGS_FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";

	/** The visible controls of the open sheet, in document order. */
	function settingsFocusables() {
		if (!SETTINGS_EL || typeof SETTINGS_EL.querySelectorAll !== "function") return [];
		return Array.from(SETTINGS_EL.querySelectorAll(SETTINGS_FOCUSABLE)).filter((node) => {
			if (!node || node.hidden) return false;
			return !(node.getAttribute && node.getAttribute("aria-hidden") === "true");
		});
	}

	/**
	 * Keep Tab inside the sheet: the panel behind it is covered but still in the
	 * tab order, so without this the focus ring disappears under the overlay
	 * after the last control.
	 */
	function trapSettingsFocus(event) {
		if (!event || event.key !== "Tab" || SETTINGS_EL.hidden) return;
		const items = settingsFocusables();
		if (items.length === 0) {
			if (typeof event.preventDefault === "function") event.preventDefault();
			SETTINGS_TITLE.focus();
			return;
		}
		const first = items[0];
		const last = items[items.length - 1];
		const active = document.activeElement;
		const inside = active && typeof SETTINGS_EL.contains === "function" ? SETTINGS_EL.contains(active) : false;
		if (event.shiftKey) {
			// The title sits before the first control and is focused on open.
			if (active === first || active === SETTINGS_TITLE || !inside) {
				event.preventDefault();
				last.focus();
			}
		} else if (active === last || !inside) {
			event.preventDefault();
			first.focus();
		}
	}

	async function saveSettings(event) {
		event.preventDefault();
		if (state.saving || !state.config) return;
		const modeInput = document.querySelector('input[name="panelMode"]:checked');
		const patch = {
			glmResetAutoUse: AUTO_REDEEM_TOGGLE.checked,
			glmResetAutoUseBefore: AUTO_REDEEM_VALUES.indexOf(AUTO_REDEEM_BEFORE.value) >= 0 ? AUTO_REDEEM_BEFORE.value : "5m",
			refreshMs: Number(REFRESH_SELECT.value),
			cacheMs: Number(CACHE_SELECT.value),
			panelMode: normalizePanelMode(modeInput && NATIVE ? modeInput.value : state.config.panelMode),
			showBalances: SHOW_BALANCES.checked,
			locale: normalizeLocale(LOCALE_SELECT.value)
		};
		for (const row of PROVIDER_SWITCHES) patch[row.enabledKey] = row.toggle.checked;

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

