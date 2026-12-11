	/** Editable key rows; `refKey` is the desktop settings field naming the credential ref. */
	const CREDENTIAL_FIELDS = [
		{ provider: "opencode-go", labelKey: "credentials.opencodeGo", refKey: "opencodeGoApiKeyEnv" },
		{ provider: "opencode-console", labelKey: "credentials.opencodeConsole", refKey: "opencodeConsoleApiKeyEnv" },
		{ provider: "command-code", labelKey: "credentials.commandCode", refKey: "commandCodeApiKeyEnv" },
		{ provider: "glm", labelKey: "credentials.glm", refKey: "glmApiKeyEnv" }
	];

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
		AUTO_REDEEM_TOGGLE.disabled = !PROVIDER_GLM.checked;
		AUTO_REDEEM_BEFORE.disabled = !PROVIDER_GLM.checked || !AUTO_REDEEM_TOGGLE.checked;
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
		// A reset card that expires is simply lost, so spending it is on unless
		// the settings say otherwise; an unknown lead falls back to the default.
		AUTO_REDEEM_TOGGLE.checked = config.glmResetAutoUse !== false;
		AUTO_REDEEM_BEFORE.value = AUTO_REDEEM_VALUES.indexOf(config.glmResetAutoUseBefore) >= 0 ? config.glmResetAutoUseBefore : "5m";
		syncAutoRedeemControls();
		SHOW_BALANCES.checked = config.showBalances !== false;
		LOCALE_SELECT.value = normalizeLocale(config.locale);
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
		renderCredentialRows();

		updateLaunchUI();
		renderUpdateSettings();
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
		if (status.source === "override") return t("credentials.saved");
		return t("credentials.fromEnv", { ref: status.ref || "" });
	}

	/**
	 * Rebuild the key rows. Inputs are always empty: a saved value is never
	 * sent back to the page, so the row only shows its presence and source.
	 */
	function renderCredentialRows() {
		if (!CREDENTIAL_LIST || !state.config) return;
		CREDENTIAL_LIST.replaceChildren();
		for (const field of CREDENTIAL_FIELDS) {
			const status = credentialStatus(field.provider);
			const row = el("div", "credential-row");
			const head = el("div", "credential-head");
			const label = el("label", "credential-label", t(field.labelKey));
			const refValue = state.config[field.refKey] || "";
			head.appendChild(label);
			// The env-var name is useful when one is configured; the empty
			// placeholder used to render as a stray dash at the row's right edge.
			if (refValue !== "") head.appendChild(el("code", "credential-ref", refValue));

			const controls = el("div", "credential-controls");
			const input = el("input", "credential-input");
			input.type = "password";
			input.autocomplete = "new-password";
			input.spellcheck = false;
			input.placeholder = t("credentials.placeholder");
			input.id = "credential-input-" + field.provider;
			label.setAttribute("for", input.id);
			const save = el("button", "button button-ghost credential-save", t("credentials.save"));
			save.type = "button";
			const clear = el("button", "button button-ghost credential-clear", t("credentials.clear"));
			clear.type = "button";
			controls.appendChild(input);
			controls.appendChild(save);
			controls.appendChild(clear);

			const note = el("p", "settings-hint credential-note", credentialNoteText(status));
			note.classList.toggle("is-ok", status.configured === true);
			save.addEventListener("click", () => saveCredential(field, input, note, false));
			clear.addEventListener("click", () => saveCredential(field, input, note, true));
			input.addEventListener("keydown", (event) => {
				if (event.key !== "Enter") return;
				event.preventDefault();
				saveCredential(field, input, note, false);
			});

			row.appendChild(head);
			row.appendChild(controls);
			row.appendChild(note);
			CREDENTIAL_LIST.appendChild(row);
		}
	}

	/**
	 * Save (or with `clear`, remove) one key through the API. The response
	 * carries presence/source only, never the value.
	 */
	async function saveCredential(field, input, note, clear) {
		const value = clear ? "" : String(input.value || "").trim();
		if (!clear && value === "") return;
		input.disabled = true;
		note.textContent = t("credentials.saving");
		note.classList.remove("is-ok");
		try {
			const payload = await api("/api/credentials", {
				method: "POST",
				body: { provider: field.provider, value }
			});
			if (state.settings && payload && payload.credentials) {
				state.settings.credentials = payload.credentials;
			}
			const status = credentialStatus(field.provider);
			note.textContent = credentialNoteText(status);
			note.classList.toggle("is-ok", status.configured === true);
			input.value = "";
			showToast(t(clear ? "credentials.cleared" : "credentials.saved"));
			refreshUsage({ force: true });
		} catch (error) {
			note.textContent = t("credentials.saveFailed", { error: error.message });
			note.classList.remove("is-ok");
		} finally {
			input.disabled = false;
		}
	}

