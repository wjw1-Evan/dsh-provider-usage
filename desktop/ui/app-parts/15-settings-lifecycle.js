	function updateProviderNotes() {
		if (!state.config) return;
		for (const row of PROVIDER_SWITCHES) {
			row.note.textContent = noteFor(row.toggle.checked, state.config[row.refKey]);
		}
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

