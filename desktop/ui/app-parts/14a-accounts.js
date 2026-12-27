	// Every online account uses the same editor. Existing full-feature adapters
	// retain their configured route, Keychain reference and optional CLI login.
	const ACCOUNT_TYPES = {
		OPENROUTER: "OpenRouter", VERCEL: "Vercel AI Gateway", DEEPSEEK: "DeepSeek",
		OPENCODE_GO: "OpenCode GO", COMMAND_CODE: "Command Code",
		GLM_CN: "GLM · BigModel", GLM_INTL: "GLM · Z.ai",
		KIMI_CN: "Kimi Code · CN", KIMI_INTL: "Kimi Code · Intl",
		MINIMAX_CN: "MiniMax · CN", MINIMAX_INTL: "MiniMax · Intl",
		XIAOMI: "Xiaomi MiMo",
		XIAOMI_TOKEN_PLAN_CN: "Xiaomi MiMo Token Plan · CN",
		XIAOMI_TOKEN_PLAN_SGP: "Xiaomi MiMo Token Plan · SGP",
		XIAOMI_TOKEN_PLAN_AMS: "Xiaomi MiMo Token Plan · AMS",
		MOONSHOT_CN: "Moonshot · CN", MOONSHOT_INTL: "Moonshot · Intl",
		get QWEN_TOKEN_PLAN_TEAM_CN() { return t("extra.qwenTeam") + " · CN"; },
		get QWEN_TOKEN_PLAN_TEAM_INTL() { return t("extra.qwenTeam") + " · Intl"; },
		get QWEN_TOKEN_PLAN_INDIVIDUAL_CN() { return t("extra.qwenIndividual") + " · CN"; },
		get QWEN_TOKEN_PLAN_INDIVIDUAL_INTL() { return t("extra.qwenIndividual") + " · Intl"; },
		GITHUB_COPILOT: "GitHub Copilot",
		OPENCODE_CONSOLE: "OpenCode Console"
	};
	const ADAPTERS = {
		deepseek: { type: "DEEPSEEK", key: "deepseek" },
		"opencode-go": { type: "OPENCODE_GO", key: "opencodeGo" },
		"opencode-console": { type: "OPENCODE_CONSOLE", key: "opencodeConsole", local: "opencode" },
		"command-code": { type: "COMMAND_CODE", key: "commandCode", local: "commandCode" },
		glm: { type: "GLM", key: "glm", regions: { bigmodel: "CN", zai: "INTL" } },
		kimi: { type: "KIMI", key: "kimi", regions: { cn: "CN", intl: "INTL" } },
		minimax: { type: "MINIMAX", key: "minimax", regions: { cn: "CN", intl: "INTL" } }
	};
	const extraUI = {};
	for (const id of ["settings", "vendor", "list", "key", "alias", "save", "cancel", "status", "codex", "claude"]) {
		extraUI[id] = document.getElementById("extra-" + id);
	}
	const moreProviders = document.getElementById("more-providers");
	let discovered = {};
	let discoveryRequest = 0;
	let editingAccount = null;
	let accountBusy = false;

	async function discoverProviders() {
		const request = ++discoveryRequest;
		try {
			const data = await api("/api/discovery");
			if (request !== discoveryRequest || !Array.isArray(data?.vendors)) return;
			discovered = data;
			renderExtraAccounts();
		} catch { /* Local discovery must never block editing configured accounts. */ }
	}

	function adapterAccounts() {
		const result = [];
		for (const [provider, adapter] of Object.entries(ADAPTERS)) {
			const status = credentialStatus(provider);
			if (!status.configured && !discovered[adapter.local]) continue;
			const region = state.config[adapter.key + "BaseUrl"] ? "custom" : state.config[adapter.key + "Region"] || "auto";
			const suffix = adapter.regions?.[region];
			const vendor = adapter.type + (suffix ? "_" + suffix : "");
			const label = ACCOUNT_TYPES[vendor] || PROVIDER_INDEX[provider].name + " · " + (region === "auto" ? t("extra.auto") : region);
			result.push({
				provider, vendor, label,
				alias: state.config.accountAliases?.[provider] || "",
				enabled: state.config[adapter.key + "Enabled"] !== false,
				canRemove: status.source === "keychain" || status.source === "override",
				source: status.configured ? credentialNoteText(status) : t("discovery.local")
			});
		}
		return result;
	}

	function accountFamily(vendor) {
		return vendor.replace(/_(CN|INTL|SGP|AMS)$/, "");
	}

	// Hints and immediate form feedback mirror the server-side account
	// checks. Only the server resolves environment or Keychain values.
	const ACCOUNT_KEYS = {
		XIAOMI: ["extra.mimoKey", /^sk-\S+$/],
		XIAOMI_TOKEN_PLAN: ["extra.mimoKey", /^tp-\S+$/],
		QWEN_TOKEN_PLAN_TEAM: ["extra.qwenTeamKey", /^(?:seat:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[^\s:]+|bl:(?:[A-Za-z0-9][A-Za-z0-9_-]{0,63})?:[A-Za-z0-9][A-Za-z0-9_-]*)$/],
		QWEN_TOKEN_PLAN_INDIVIDUAL: ["extra.qwenIndividualKey", /^(?:bl|bl:[A-Za-z0-9][A-Za-z0-9_-]{0,63}|console:(?!sk-)\S+)$/],
		GITHUB_COPILOT: ["extra.copilotKey", /^(?:copilot-cli|github_pat_[A-Za-z0-9_-]+(?:\|(?:credits|requests)=[1-9]\d*)?)$/]
	};

	function updateAccountHint() {
		const hint = document.getElementById("extra-key-hint");
		const rule = ACCOUNT_KEYS[accountFamily(extraUI.vendor.value)];
		hint.textContent = rule ? t(rule[0]) : "";
		hint.hidden = !rule;
	}

	function editAccount(row) {
		editingAccount = row;
		extraUI.vendor.replaceChildren();
		const options = row ? [[row.vendor, row.label || ACCOUNT_TYPES[row.vendor]]] : Object.entries(ACCOUNT_TYPES);
		// Offer only regions of the same product. MiMo balance and Token
		// Plan credentials, like Moonshot and Kimi Code, are independent.
		if (row) {
			for (const [vendor, label] of Object.entries(ACCOUNT_TYPES)) {
				if (vendor !== row.vendor && accountFamily(vendor) === accountFamily(row.vendor)) options.push([vendor, label]);
			}
		}
		for (const [value, name] of options) {
			const option = el("option", "", value === "OPENCODE_CONSOLE" ? t("extra.source") : name);
			option.value = value;
			extraUI.vendor.appendChild(option);
		}
		extraUI.vendor.disabled = options.length === 1;
		extraUI.vendor.value = row ? row.vendor : options[0][0];
		updateAccountHint();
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
			const result = await api(body.provider ? "/api/credentials" : "/api/accounts", { method: "POST", body });
			if (body.provider) {
				state.settings.credentials = result.credentials;
				state.settings.config = state.config = result.config;
				if (body.provider === "glm" && (body.value || body.region || body.action === "delete")) {
					AUTO_REDEEM_TOGGLE.checked = false;
				}
				syncAutoRedeemControls();
			} else {
				state.config.extraAccounts = result.extraAccounts;
				if (body.action === "delete") {
					discovered.vendors = (discovered.vendors || []).filter(vendor => accountFamily(vendor) !== accountFamily(body.vendor));
				}
			}
			alertBaselines.clear();
			state.balances = {};
			if (body.action === "add" || (body.provider && body.provider === editingAccount?.provider)
				|| (body.ref && body.ref === editingAccount?.ref)) editAccount(null);
			renderExtraAccounts();
			extraUI.status.textContent = t("settings.saved");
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

	function accountRequest(account, action, changes = {}) {
		const { provider, ref, enabled, alias, vendor } = account;
		return changeAccount({ provider, ref, action, enabled, alias, vendor, value: "", ...changes });
	}

	function renderAccount(account) {
		const label = (account.label || ACCOUNT_TYPES[account.vendor]) + " · " + (account.alias || t("extra.default"));
		const row = el("div", "credential-controls extra-account");
		const heading = el("span", "credential-label", label);
		if (account.source) heading.appendChild(el("small", "settings-hint", account.source));
		row.appendChild(heading);
		const toggle = el("input", "switch");
		toggle.type = "checkbox";
		toggle.checked = account.enabled;
		toggle.setAttribute("aria-label", label);
		toggle.addEventListener("change", () => accountRequest(account, "edit", { enabled: toggle.checked }));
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
		if (account.canRemove !== false) {
			const remove = el("button", "button button-ghost", t("extra.delete"));
			remove.type = "button";
			remove.setAttribute("aria-label", t("extra.delete") + " · " + label);
			let armed = false;
			remove.addEventListener("click", () => {
				if (armed) return accountRequest(account, "delete");
				armed = true;
				remove.textContent = t("extra.confirm");
				setTimeout(() => { armed = false; remove.textContent = t("extra.delete"); }, 4000);
			});
			row.appendChild(remove);
		}
		return row;
	}

	function renderExtraAccounts() {
		if (!state.config) return;
		const extra = state.config.extraAccounts || { accounts: [] };
		const primary = adapterAccounts();
		const rows = [...primary, ...extra.accounts.map(row => ({
			...row,
			source: credentialNoteText({ configured: true, ref: row.ref,
				source: /_KEY_[0-9A-F]{32}$/.test(row.ref) ? "keychain" : "env" })
		}))];
		extraUI.list.replaceChildren(...rows.map(renderAccount));
		document.getElementById("glm-reset-options").hidden = !primary.some(account => account.provider === "glm");
		const snapshots = [], hiddenSnapshots = [];
		for (const id of ["codex", "claude"]) {
			extraUI[id].checked = Boolean(extra[id]);
			(extra[id] || discovered[id] ? snapshots : hiddenSnapshots).push(document.getElementById("switch-" + id));
		}
		document.getElementById("configured-snapshots").replaceChildren(...snapshots);
		document.getElementById("more-snapshots").replaceChildren(...hiddenSnapshots);
		const detected = document.getElementById("detected-accounts");
		detected.replaceChildren();
		for (const vendor of discovered.vendors || []) {
			if (!Object.hasOwn(ACCOUNT_TYPES, vendor) || extra.accounts.some(a => accountFamily(a.vendor) === accountFamily(vendor))) continue;
			const row = el("div", "credential-controls extra-account");
			const label = el("div", "switch-text");
			label.appendChild(el("strong", "", ACCOUNT_TYPES[vendor]));
			label.appendChild(el("small", "", t("discovery.key")));
			row.appendChild(label);
			const use = el("button", "button button-ghost", t("discovery.import"));
			use.type = "button";
			use.addEventListener("click", () => changeAccount({ action: "import", vendor }));
			row.appendChild(use);
			detected.appendChild(row);
		}
		document.getElementById("providers-empty").hidden = Boolean(rows.length || snapshots.length || detected.children.length);
	}

	function bindExtraAccounts() {
		extraUI.vendor.addEventListener("change", () => {
			if (!editingAccount) extraUI.key.value = "";
			updateAccountHint();
		});
		for (const input of [extraUI.alias, extraUI.key]) {
			input.addEventListener("input", () => { extraUI.cancel.hidden = false; });
			input.addEventListener("keydown", event => {
				if (event.key === "Enter") {
					event.preventDefault();
					submit();
				}
			});
		}
		const submit = () => {
			const vendor = extraUI.vendor.value;
			const alias = extraUI.alias.value.trim().toUpperCase();
			const value = extraUI.key.value.trim();
			const rule = ACCOUNT_KEYS[accountFamily(vendor)];
			if (value && rule && !rule[1].test(value)) {
				extraUI.status.textContent = t(rule[0]);
				return;
			}
			const primary = adapterAccounts();
			const present = [...primary, ...(state.config.extraAccounts?.accounts || [])];
			const same = account => editingAccount && (account.provider
				? account.provider === editingAccount.provider : account.ref === editingAccount.ref);
			if (present.some(account => !same(account) && account.vendor === vendor && account.alias === alias)) {
				extraUI.status.textContent = t("extra.aliasNeeded");
				return;
			}
			if (editingAccount) {
				const changes = { alias, value, vendor };
				if (editingAccount.provider && vendor !== editingAccount.vendor) changes.region = vendor.split("_").pop();
				return accountRequest(editingAccount, "edit", changes);
			}
			const [provider] = Object.entries(ADAPTERS).find(([, adapter]) =>
				adapter.type === vendor || (adapter.regions && vendor.startsWith(adapter.type + "_"))) || [];
			const occupied = primary.some(account => account.provider === provider);
			if (!value || (occupied && vendor === "OPENCODE_CONSOLE")) {
				extraUI.status.textContent = t("extra.invalid");
				return;
			}
			const body = { action: "add", vendor, alias, value, enabled: true };
			if (provider && !occupied) {
				body.provider = provider;
				if (ADAPTERS[provider].regions) body.region = vendor.split("_").pop();
			}
			return changeAccount(body);
		};
		extraUI.save.addEventListener("click", submit);
		extraUI.cancel.addEventListener("click", () => editAccount(null));
		for (const input of [extraUI.codex, extraUI.claude]) input.addEventListener("change", () =>
			changeAccount({ action: "snapshots", codex: extraUI.codex.checked, claude: extraUI.claude.checked }));
	}
