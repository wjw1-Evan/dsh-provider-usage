	function updateProviderNotes() {
		if (!state.config) return;
		PROVIDER_NOTE_OPENCODE.textContent = noteFor(PROVIDER_OPENCODE.checked, state.config.opencodeGoApiKeyEnv);
		PROVIDER_NOTE_COMMAND.textContent = noteFor(PROVIDER_COMMAND.checked, state.config.commandCodeApiKeyEnv);
		PROVIDER_NOTE_GLM.textContent = noteFor(PROVIDER_GLM.checked, state.config.glmApiKeyEnv);
		syncAutoRedeemControls();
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

