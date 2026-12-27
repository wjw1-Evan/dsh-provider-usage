	const EXTRA_VENDORS = {
		OPENROUTER: "OpenRouter", VERCEL: "Vercel AI Gateway", DEEPSEEK: "DeepSeek",
		OPENCODE_GO: "OpenCode GO", COMMAND_CODE: "Command Code",
		GLM_CN: "GLM · BigModel", GLM_INTL: "GLM · Z.ai",
		KIMI_CN: "Kimi Code · CN", KIMI_INTL: "Kimi Code · Intl",
		MINIMAX_CN: "MiniMax · CN", MINIMAX_INTL: "MiniMax · Intl"
	};
	const extraUI = {};
	for (const id of ["settings", "vendor", "list", "key", "alias", "save", "cancel", "status", "codex", "claude"]) {
		extraUI[id] = document.getElementById("extra-" + id);
	}
	const moreProviders = document.getElementById("more-providers");
	let discovered = {};
	let discoveryRequest = 0;

	// Run only when opening Settings. The server returns booleans and vendor
	// ids, never credentials, account names, session text or filesystem paths.
	async function discoverProviders() {
		const request = ++discoveryRequest;
		try {
			const data = await api("/api/discovery");
			if (request !== discoveryRequest || !Array.isArray(data?.vendors)) return;
			discovered = data;
			renderProviderGroups();
		} catch { /* Keep the saved accounts available even if discovery fails. */ }
	}

	function renderProviderGroups() {
		if (!state.config) return;
		const primary = [], missing = [], snapshots = [], hiddenSnapshots = [];
		for (const row of PROVIDER_SWITCHES) {
			const local = (row.id === "command-code" && discovered.commandCode)
				|| (row.id === "opencode-go" && (discovered.opencode || credentialStatus("opencode-console").configured));
			const configured = credentialStatus(row.id).configured;
			if (local && !configured && row.toggle.checked) row.note.textContent = t("discovery.local");
			else row.note.textContent = noteFor(row.toggle.checked, state.config[row.refKey]);
			(configured || local ? primary : missing).push(document.getElementById("switch-" + row.id));
		}
		const extra = state.config.extraAccounts || { accounts: [] };
		for (const id of ["codex", "claude"]) {
			(extra[id] || discovered[id] ? snapshots : hiddenSnapshots).push(document.getElementById("switch-" + id));
		}
		document.getElementById("configured-providers").replaceChildren(...primary);
		document.getElementById("more-primary").replaceChildren(...missing);
		document.getElementById(credentialStatus("glm").configured ? "configured-glm" : "more-glm")
			.replaceChildren(document.getElementById("glm-reset-options"));
		document.getElementById("configured-snapshots").replaceChildren(...snapshots);
		document.getElementById("more-snapshots").replaceChildren(...hiddenSnapshots);
		const detected = document.getElementById("detected-accounts");
		detected.replaceChildren();
		for (const vendor of discovered.vendors || []) {
			if (!Object.hasOwn(EXTRA_VENDORS, vendor) || extra.accounts.some(a => a.vendor === vendor && !a.alias)) continue;
			const row = el("div", "credential-controls extra-account");
			const label = el("div", "switch-text");
			label.appendChild(el("strong", "", EXTRA_VENDORS[vendor]));
			label.appendChild(el("small", "", t("discovery.key")));
			row.appendChild(label);
			const use = el("button", "button button-ghost", t("discovery.import"));
			use.type = "button";
			use.addEventListener("click", () => changeAccount({ action: "import", vendor }));
			row.appendChild(use);
			detected.appendChild(row);
		}
		document.getElementById("providers-empty").hidden = Boolean(primary.length || snapshots.length || extra.accounts.length || detected.children.length);
	}

	let editingAccount = null;
	let accountBusy = false;
	function editAccount(row) {
		editingAccount = row;
		extraUI.vendor.disabled = Boolean(row);
		extraUI.vendor.value = row ? row.vendor : "OPENROUTER";
		extraUI.alias.value = row ? row.alias : "";
		extraUI.alias.placeholder = t("extra.alias");
		extraUI.key.value = "";
		extraUI.key.placeholder = t(row ? "extra.keep" : "credentials.placeholder");
		extraUI.save.textContent = t(row ? "credentials.save" : "extra.add");
		extraUI.cancel.hidden = !row;
		extraUI.status.textContent = "";
	}

	async function changeAccount(body) {
		if (accountBusy || state.saving) return;
		accountBusy = true;
		extraUI.settings.disabled = true;
		SETTINGS_SAVE.disabled = true;
		extraUI.status.textContent = t("credentials.saving");
		try {
			const result = await api("/api/accounts", { method: "POST", body });
			state.config.extraAccounts = result.extraAccounts;
			alertBaselines.clear();
			state.balances = {};
			if (body.action === "add" || (body.ref && body.ref === editingAccount?.ref)) editAccount(null);
			renderExtraAccounts();
			extraUI.status.textContent = t("settings.saved");
			// A forced request already running may still refer to the old key.
			if (state.inflight) await state.inflight;
			void refreshUsage({ force: true });
		} catch (error) {
			renderExtraAccounts();
			extraUI.status.textContent = t(error.status === 400 ? "extra.invalid" : "extra.failed");
		} finally {
			accountBusy = false;
			extraUI.settings.disabled = false;
			SETTINGS_SAVE.disabled = state.saving;
		}
	}

	function renderExtraAccounts() {
		renderProviderGroups();
		const extra = state.config.extraAccounts || { accounts: [] };
		extraUI.codex.checked = Boolean(extra.codex);
		extraUI.claude.checked = Boolean(extra.claude);
		extraUI.list.replaceChildren();
		for (const account of extra.accounts) {
			const label = EXTRA_VENDORS[account.vendor] + (account.alias ? " · " + account.alias : "");
			const row = el("div", "credential-controls extra-account");
			row.appendChild(el("span", "credential-label", label));
			const toggle = el("input", "switch");
			toggle.type = "checkbox";
			toggle.checked = account.enabled;
			toggle.setAttribute("aria-label", label);
			toggle.addEventListener("change", () => changeAccount({ ...account, enabled: toggle.checked, action: "edit", value: "" }));
			row.appendChild(toggle);
			const edit = el("button", "button button-ghost", t("extra.edit"));
			edit.type = "button";
			edit.setAttribute("aria-label", t("extra.edit") + " · " + label);
			edit.addEventListener("click", () => {
				moreProviders.open = true;
				editAccount(account);
				extraUI.alias.focus();
			});
			row.appendChild(edit);
			const remove = el("button", "button button-ghost", t("extra.delete"));
			remove.type = "button";
			let armed = false;
			remove.addEventListener("click", () => {
				if (armed) return changeAccount({ action: "delete", ref: account.ref });
				armed = true;
				remove.textContent = t("extra.confirm");
				setTimeout(() => { armed = false; remove.textContent = t("extra.delete"); }, 4000);
			});
			row.appendChild(remove);
			extraUI.list.appendChild(row);
		}
	}

	function bindExtraAccounts() {
		for (const [value, name] of Object.entries(EXTRA_VENDORS)) {
			const option = el("option", "", name);
			option.value = value;
			extraUI.vendor.appendChild(option);
		}
		// Do not carry a pending key to a different provider or region.
		extraUI.vendor.addEventListener("change", () => { extraUI.key.value = ""; });
		const submit = () => changeAccount({
			action: editingAccount ? "edit" : "add",
			ref: editingAccount?.ref,
			enabled: editingAccount?.enabled ?? true,
			vendor: extraUI.vendor.value,
			alias: extraUI.alias.value.trim().toUpperCase(),
			value: extraUI.key.value.trim()
		});
		extraUI.save.addEventListener("click", submit);
		extraUI.cancel.addEventListener("click", () => editAccount(null));
		for (const input of [extraUI.alias, extraUI.key]) input.addEventListener("keydown", event => {
			if (event.key === "Enter") {
				event.preventDefault();
				submit();
			}
		});
		for (const input of [extraUI.codex, extraUI.claude]) input.addEventListener("change", () =>
			changeAccount({ action: "snapshots", codex: extraUI.codex.checked, claude: extraUI.claude.checked }));
	}
