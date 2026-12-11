	function showToast(message) {
		if (!message) return;
		if (state.toastTimer) clearTimeout(state.toastTimer);
		TOAST.classList.remove("is-leaving");
		TOAST.textContent = message;
		TOAST.hidden = false;
		state.toastTimer = setTimeout(fadeOutToast, TOAST_HOLD_MS);
	}

	/** Starts the fade-out; the toast is hidden once it has played. */
	function fadeOutToast() {
		TOAST.classList.add("is-leaving");
		state.toastTimer = setTimeout(() => {
			TOAST.hidden = true;
			TOAST.classList.remove("is-leaving");
			state.toastTimer = null;
		}, TOAST_LEAVE_MS);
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

