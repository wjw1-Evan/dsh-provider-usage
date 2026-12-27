	/** Editable key rows; `refKey` is the desktop settings field naming the credential ref. */
	const CREDENTIAL_FIELDS = [
		{ provider: "deepseek", labelKey: "credentials.deepseek", refKey: "deepseekApiKeyEnv" },
		{ provider: "opencode-go", labelKey: "credentials.opencodeGo", refKey: "opencodeGoApiKeyEnv" },
		{ provider: "opencode-console", labelKey: "credentials.opencodeConsole", refKey: "opencodeConsoleApiKeyEnv" },
		{ provider: "command-code", labelKey: "credentials.commandCode", refKey: "commandCodeApiKeyEnv" },
		{ provider: "glm", labelKey: "credentials.glm", refKey: "glmApiKeyEnv" },
		{ provider: "kimi", labelKey: "credentials.kimi", refKey: "kimiApiKeyEnv" },
		{ provider: "minimax", labelKey: "credentials.minimax", refKey: "minimaxApiKeyEnv" }
	];
	const CREDENTIAL_INPUT_PREFIX = "credential-input-";
	/** Providers whose credential request is in flight; their rows stay disabled. */
	const credentialBusy = new Set();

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

		for (const row of PROVIDER_SWITCHES) {
			row.toggle.checked = config[row.enabledKey] !== false;
			row.note.textContent = noteFor(row.toggle.checked, config[row.refKey]);
		}

		selectValue(REFRESH_SELECT, config.refreshMs);
		selectValue(CACHE_SELECT, config.cacheMs);
		// A reset card that expires is simply lost, so spending it is on unless
		// the settings say otherwise; an unknown lead falls back to the default.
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
		renderCredentialRows();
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

	/** The credential row currently in the document for `provider`, if any. */
	function credentialRow(provider) {
		if (!CREDENTIAL_LIST || !CREDENTIAL_LIST.children) return null;
		for (const row of Array.from(CREDENTIAL_LIST.children)) {
			const controls = row && row.children ? row.children[1] : null;
			const input = controls && controls.children ? controls.children[0] : null;
			if (input && input.id === CREDENTIAL_INPUT_PREFIX + provider) return row;
		}
		return null;
	}

	/** Disable one row's input and both buttons while its request is in flight. */
	function setCredentialRowBusy(provider, busy) {
		const row = credentialRow(provider);
		if (!row) return;
		for (const node of Array.from(row.children[1].children)) {
			if (node) node.disabled = busy;
		}
	}

	/** Values typed into the rows that are about to be rebuilt, keyed by provider. */
	function credentialDrafts() {
		const drafts = new Map();
		if (!CREDENTIAL_LIST || !CREDENTIAL_LIST.children) return drafts;
		for (const row of Array.from(CREDENTIAL_LIST.children)) {
			const controls = row && row.children ? row.children[1] : null;
			const input = controls && controls.children ? controls.children[0] : null;
			if (!input || typeof input.id !== "string" || input.id.indexOf(CREDENTIAL_INPUT_PREFIX) !== 0) continue;
			drafts.set(input.id.slice(CREDENTIAL_INPUT_PREFIX.length), input.value);
		}
		return drafts;
	}

	/**
	 * Rebuild the key rows. A saved value is never sent back to the page, so
	 * the row only shows its presence and source; a draft typed into a row but
	 * not yet submitted is carried across the rebuild.
	 */
	function renderCredentialRows() {
		if (!CREDENTIAL_LIST || !state.config) return;
		// The rows are rebuilt on every settings load/save: keep what was typed
		// (and not yet sent) instead of silently dropping it.
		const drafts = credentialDrafts();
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
			input.id = CREDENTIAL_INPUT_PREFIX + field.provider;
			input.value = drafts.get(field.provider) || "";
			label.setAttribute("for", input.id);
			const save = el("button", "button button-ghost credential-save", t("credentials.save"));
			save.type = "button";
			save.setAttribute("aria-label", t("credentials.save") + " · " + t(field.labelKey));
			const clear = el("button", "button button-ghost credential-clear", t("credentials.clear"));
			clear.type = "button";
			clear.setAttribute("aria-label", t("credentials.clear") + " · " + t(field.labelKey));
			if (credentialBusy.has(field.provider)) {
				input.disabled = true;
				save.disabled = true;
				clear.disabled = true;
			}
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
		if (credentialBusy.has(field.provider)) return;
		const value = clear ? "" : String(input.value || "").trim();
		if (!clear && value === "") return;
		credentialBusy.add(field.provider);
		setCredentialRowBusy(field.provider, true);
		note.textContent = t("credentials.saving");
		note.classList.remove("is-ok");
		try {
			const payload = await api("/api/credentials", {
				method: "POST",
				body: { provider: field.provider, value }
			});
			input.value = "";
			if (state.settings && payload && payload.credentials) {
				state.settings.credentials = payload.credentials;
				alertBaselines.clear();
			}
			const status = credentialStatus(field.provider);
			// The row may have been rebuilt by a settings save while the request
			// was in flight: update the row that is on screen now, never a
			// detached one.
			const row = credentialRow(field.provider);
			if (row) {
				const rowInput = row.children[1].children[0];
				const rowNote = row.children[2];
				if (rowInput) rowInput.value = "";
				if (rowNote) {
					rowNote.textContent = credentialNoteText(status);
					rowNote.classList.toggle("is-ok", status.configured === true);
				}
			}
			showToast(t(clear ? "credentials.cleared" : "credentials.saved"));
			refreshUsage({ force: true });
		} catch (error) {
			const row = credentialRow(field.provider);
			const rowNote = row ? row.children[2] : note;
			if (rowNote) {
				rowNote.textContent = t("credentials.saveFailed", { error: error.message });
				rowNote.classList.remove("is-ok");
			}
		} finally {
			credentialBusy.delete(field.provider);
			setCredentialRowBusy(field.provider, false);
		}
	}
