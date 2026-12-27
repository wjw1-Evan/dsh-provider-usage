		// The host resolves these names. An account card never accepts a vendor
		// endpoint, arbitrary secret, local path or command from the settings API.
		const EXTRA_VENDORS = {
			GITHUB_COPILOT: ["GitHub Copilot", "github-copilot", []],
			QWEN_TOKEN_PLAN_INDIVIDUAL_CN: ["Qwen Token Plan · Individual", "qwen-token-plan-individual", []],
			QWEN_TOKEN_PLAN_INDIVIDUAL_INTL: ["Qwen Token Plan · Individual", "qwen-token-plan-individual", []],
			QWEN_TOKEN_PLAN_TEAM_CN: ["Qwen Token Plan · Team", "qwen-token-plan-team", []],
			QWEN_TOKEN_PLAN_TEAM_INTL: ["Qwen Token Plan · Team", "qwen-token-plan-team", []],
			XIAOMI: ["Xiaomi MiMo", "xiaomi", ["XIAOMI_"]],
			XIAOMI_TOKEN_PLAN_CN: ["MiMo Token Plan", "xiaomi-token-plan", ["XIAOMI_TOKEN_PLAN_"]],
			XIAOMI_TOKEN_PLAN_SGP: ["MiMo Token Plan", "xiaomi-token-plan", ["XIAOMI_TOKEN_PLAN_"]],
			XIAOMI_TOKEN_PLAN_AMS: ["MiMo Token Plan", "xiaomi-token-plan", ["XIAOMI_TOKEN_PLAN_"]],
			MOONSHOT_CN: ["Moonshot", "moonshot", ["MOONSHOT_"]],
			MOONSHOT_INTL: ["Moonshot", "moonshot", ["MOONSHOT_"]],
			OPENROUTER: ["OpenRouter", "openrouter", ["OPENROUTER_"]],
			VERCEL: ["Vercel AI Gateway", "vercel", ["VERCEL_", "AI_GATEWAY_"]],
			DEEPSEEK: ["DeepSeek", "deepseek", ["DEEPSEEK_"]],
			OPENCODE_GO: ["OpenCode GO", "opencode-go", ["OPENCODE_GO_"]],
			COMMAND_CODE: ["Command Code", "command-code", ["COMMANDCODE_"]],
			GLM_CN: ["GLM · CN", "glm", ["GLM_", "BIGMODEL_", "ZAI_"]],
			GLM_INTL: ["GLM · Intl", "glm", ["GLM_", "BIGMODEL_", "ZAI_"]],
			KIMI_CN: ["Kimi Code · CN", "kimi", ["KIMI_"]],
			KIMI_INTL: ["Kimi Code · Intl", "kimi", ["KIMI_"]],
			MINIMAX_CN: ["MiniMax · CN", "minimax", ["MINIMAX_"]],
			MINIMAX_INTL: ["MiniMax · Intl", "minimax", ["MINIMAX_"]]
		};
		const EXTRA_LIMIT = 16;
		function billingName(t, family, fallback) {
			return family?.startsWith("qwen-") ? t("extra.name." + family) : fallback;
		}
		function accountRegion(vendor) {
			if (vendor.startsWith("XIAOMI_TOKEN_PLAN_")) return vendor.split("_").pop().toLowerCase();
			const cn = vendor.endsWith("_CN");
			return vendor.startsWith("GLM_") ? (cn ? "bigmodel" : "zai") : (cn ? "cn" : "intl");
		}
		const extraId = row => row.vendor.toLowerCase() + (row.alias ? ":" + row.alias : row.vendor === "DEEPSEEK" ? ":default" : "");
		const extraRef = row => "DSH_QUOTA_" + row.vendor + "_KEY" + (row.alias ? "_" + row.alias : "");

		function extraValue(raw) {
			if (!raw || typeof raw !== "object" || !Array.isArray(raw.accounts)) return undefined;
			const text = value => typeof value === "string" ? value : "";
			return {
				codex: raw.codex === true,
				claude: raw.claude === true,
				accounts: raw.accounts.map(row => ({
					vendor: text(row?.vendor), alias: text(row?.alias), ref: text(row?.ref),
					enabled: row?.enabled === true
				}))
			};
		}

		function validExtraRef(vendor, ref) {
			if (!Object.hasOwn(EXTRA_VENDORS, vendor) || !/^[A-Z][A-Z0-9_]{0,127}$/.test(ref)) return false;
			const [, family, prefixes] = EXTRA_VENDORS[vendor];
			if (vendor === "XIAOMI" && ref.startsWith("XIAOMI_TOKEN_PLAN_")) return false;
			if (prefixes.some(start => ref.startsWith(start))) return true;
			return Object.keys(EXTRA_VENDORS).some(source => {
				if (EXTRA_VENDORS[source][1] !== family) return false;
				if (source === "GITHUB_COPILOT" && ref === "GITHUB_COPILOT_BILLING_TOKEN") return true;
				if (source.startsWith("QWEN_") && ref === source + "_BILLING") return true;
				const prefix = "DSH_QUOTA_" + source + "_KEY";
				return ref === prefix || (ref.startsWith(prefix + "_")
					&& /^[A-Z0-9][A-Z0-9_]{0,31}$/.test(ref.slice(prefix.length + 1)));
			});
		}

		const validAlias = alias => alias === "" || /^[A-Z0-9][A-Z0-9_]{0,31}$/.test(alias);
		function extraErrors(extra) {
			const accounts = extra?.accounts ?? [];
			return accounts.map(row => {
				if (!Object.hasOwn(EXTRA_VENDORS, row.vendor)) return "extra.invalidVendor";
				if (!validAlias(row.alias)) return "extra.invalidAlias";
				if (accounts.filter(other => extraId(other) === extraId(row)).length > 1) return "extra.duplicate";
				if (!validExtraRef(row.vendor, row.ref)) return "extra.invalidRef";
				return "";
			});
		}

		function removeAccountButton(t, disabled, onClick) {
			return react_jsx_runtime.jsx("button", {
				type: "button", className: "dpu-cfg-button", disabled, onClick,
				style: { ...PS.button, ...PS.buttonSmall, color: "var(--dsw-alias-state-error-primary)" },
				children: t("extra.remove")
			}, "remove");
		}

		// The same account controls serve automatic logins and named keys.
		// Authentication details stay in the host, never in the form.
		function accountEditor({ t, disabled, id, logoId, name, alias, enabled, ref, placeholder, refs, error,
			onAlias, onEnabled, onRef, onRemove, order, drag, region, body }) {
			const jsx = react_jsx_runtime.jsx;
			const invalidAlias = error === "extra.invalidAlias" || error === "extra.duplicate";
			const list = "dpu-account-refs-" + id;
			return [
				jsx("div", { style: { ...PS.row, ...drag?.style }, ...drag?.props, children: [
					providerLogo({ id: logoId || id, status: enabled ? "ok" : "disabled" }),
					jsx("span", { style: PS.providerName, children: alias ? name + " · " + alias : name }),
					...(order || []),
					jsx("div", { style: { ...PS.row, marginLeft: "auto", flexWrap: "nowrap", flexShrink: 0 }, children: [
						jsx("label", { style: PS.checkbox, children: [
							jsx("input", { type: "checkbox", checked: enabled, disabled, onChange: event => onEnabled(event.target.checked) }),
							t("cfg.enabled")
						] }),
						onRemove ? removeAccountButton(t, disabled, onRemove) : null
					] })
				] }, "header"),
				onAlias ? jsx(Field, { label: t("extra.alias"), children: jsx("input", {
					type: "text", className: "dpu-cfg-input", style: PS.input, disabled,
					placeholder: "WORK", value: alias, autoComplete: "off", spellCheck: false,
					"aria-invalid": invalidAlias, "aria-describedby": invalidAlias ? id + "-credential-error" : undefined,
					onChange: event => onAlias(event.target.value.toUpperCase())
				}) }, "alias") : null,
				invalidAlias ? jsx("span", { id: id + "-credential-error", role: "alert", style: PS.err, children: t(error) }, "alias-error") : null,
				jsx(Field, { label: t(onAlias ? "extra.ref" : "cfg.credential"), children: [
					jsx("input", {
						className: "dpu-cfg-input", type: "text", style: PS.input,
						disabled: disabled || (!onAlias && !enabled && !error), list: refs ? list : undefined,
						value: asText(ref), placeholder, autoComplete: "off", spellCheck: false,
						"aria-invalid": error && !invalidAlias ? true : undefined,
						"aria-describedby": error && !invalidAlias ? id + "-credential-error" : undefined,
						onChange: event => onRef(event.target.value)
					}),
					error && !invalidAlias ? jsx("span", { id: id + "-credential-error", role: "alert", style: PS.err, children: t(error) }) : null
				] }, "ref"),
				refs ? jsx("datalist", { id: list, children: refs.map(value => jsx("option", { value }, value)) }) : null,
				region,
				...(body || [])
			];
		}

		// Keep new rows beside the Add buttons while editing. Reloading a saved
		// row creates a fresh object, moving it into the main list.
		const pendingRows = new WeakSet();
		const initialAliases = new WeakMap();
		function extraSettings({ t, form, server, detected, usage, disabled, update, errors, discovery, newVendor, setNewVendor, canLink, link, drafts, matches }) {
			const extra = form.extraAccounts;
			if (!extra) return { listed: [], more: [] };
			const jsx = react_jsx_runtime.jsx;
			const { accounts } = extra;
			const change = patch => update("extraAccounts", { ...extra, ...patch });
			const edit = (index, patch) => change({
				accounts: accounts.map((row, i) => {
					if (i !== index) return row;
					const next = { ...row, ...patch };
					initialAliases.set(next, initialAliases.get(row) ?? row.alias);
					if (row.vendor !== next.vendor && EXTRA_VENDORS[row.vendor]?.[1] !== EXTRA_VENDORS[next.vendor]?.[1]) return row;
					// Only a new draft follows the suggested reference. A saved
					// credential keeps its original name after rename or region edit.
					if (pendingRows.has(row)) {
						pendingRows.add(next);
						if (row.ref === extraRef(row) && patch.ref === undefined) next.ref = extraRef(next);
					}
					return next;
				})
			});
			const add = (vendor, ref) => {
				if (accounts.length >= EXTRA_LIMIT) return;
				const row = { vendor, alias: "", ref: "", enabled: true };
				const family = EXTRA_VENDORS[vendor][1];
				const primary = form.primaryAccounts.find(item => item.id === family && !item.removed);
				const taken = new Set(accounts.filter(other => EXTRA_VENDORS[other.vendor]?.[1] === family).map(other => other.alias));
				if (!canLink(vendor) && PROVIDER_FORMS.some(def => def.id === family)) taken.add(primary?.alias || "");
				let suffix = 2;
				while (taken.has(row.alias)) row.alias = "ACCOUNT_" + suffix++;
				row.ref = ref || extraRef(row);
				if (!ref) pendingRows.add(row);
				change({ accounts: [...accounts, row] });
			};
			const action = (label, onClick, blocked = false) => jsx("button", {
				type: "button", className: "dpu-cfg-button", disabled: disabled || blocked, onClick,
				style: { ...PS.button, ...PS.buttonSmall, ...(disabled || blocked ? PS.buttonDisabled : {}) },
				children: label
			}, label);
			const checkbox = (label, checked, onChange) => jsx("label", {
				style: PS.checkbox,
				children: [
					jsx("input", { type: "checkbox", checked, disabled, onChange: event => onChange(event.target.checked) }),
					label
				]
			}, label);
			const live = (id, current) => {
				if (!current) return jsx("p", { style: PS.status, children: t("extra.pending") });
				const provider = orderedProviders(usage.data).find(row => row.id === id) ?? null;
				return jsx("div", {
					style: PS.field,
					children: [
						provider?.meta?.snapshotAt && typeof provider.meta.snapshotAt === "string"
							? jsx("span", { style: PS.status, children: provider.meta.snapshotAt }) : null,
						jsx(UsageSection, { t, enabled: true, provider, phase: usage.phase, error: usage.error })
					]
				}, "extra-usage");
			};
			const listed = [];
			const more = [];
			const suggestions = Array.isArray(discovery?.suggestions) ? discovery.suggestions : [];
			accounts.forEach((row, index) => {
				const id = extraId(row);
				const spec = Object.hasOwn(EXTRA_VENDORS, row.vendor) ? EXTRA_VENDORS[row.vendor] : null;
				const error = errors[index];
				const saved = server.extraAccounts?.accounts.find(other => extraId(other) === id);
				const definition = PROVIDER_FORMS.find(entry => entry.id === spec?.[1]);
				if (!pendingRows.has(row) && !error && !matches(spec?.[0], billingName(t, spec?.[1], ""), row.vendor, row.alias, initialAliases.get(row),
					definition && t(definition.nameKey))) return;
				const refs = [...new Set([
					extraRef(row),
					detected[spec?.[1]]?.credentialRef,
					...suggestions.filter(item => item.vendor === row.vendor).map(item => item.ref),
					definition && form[definition.credentialKey],
					...accounts.filter(other => other.vendor === row.vendor).map(other => other.ref)
				].filter(ref => typeof ref === "string" && validExtraRef(row.vendor, ref)))];
				const group = pendingRows.has(row) ? more : listed;
				const variants = Object.keys(EXTRA_VENDORS).filter(key => EXTRA_VENDORS[key][1] === spec?.[1]);
				const region = definition?.region ?? (variants.length > 1 ? { labelKey: "extra.region", optionPrefix: "region." } : null);
				const children = accountEditor({
					t, disabled, id: "named-" + index, name: definition ? t(definition.nameKey) : billingName(t, spec?.[1], spec?.[0] ?? t("extra.invalidVendor")),
					logoId: spec?.[1], alias: row.alias, enabled: row.enabled, ref: row.ref,
					onRemove: () => change({ accounts: accounts.filter((_, i) => i !== index) }),
					refs, error, onAlias: alias => edit(index, { alias }),
					onRef: ref => edit(index, { ref: ref.trim() }), onEnabled: enabled => edit(index, { enabled }),
					region: region ? jsx(Field, { label: t(region.labelKey), children: jsx("select", {
						className: "dpu-cfg-input", style: PS.input, disabled, value: row.vendor,
						onChange: event => edit(index, { vendor: event.target.value }),
						children: variants.map(vendor => jsx("option", { value: vendor, children: t(region.optionPrefix + accountRegion(vendor)) }, vendor))
					}) }) : null,
					body: [
						(spec?.[1]?.startsWith("qwen-") || spec?.[1] === "github-copilot")
							? jsx("p", { style: PS.hint, children: t("extra.auth." + spec[1]) }) : null,
						!pendingRows.has(row) && !error && !saved ? jsx("p", { style: PS.hint, children: t("extra.editHint") }) : null,
						error === "extra.invalidRef" ? jsx("code", { style: PS.guideCode, children: extraRef(row) }) : null
					]
				});
				children.push(row.enabled ? (!error ? live(id, fieldEquals(saved, row)) : null) : jsx("p", { style: PS.hint, children: t("cfg.usage.disabled") }));
				group.push(jsx("div", { className: "dpu-account-card", style: PS.providerRow, children }, "extra-" + index));
			});
			const full = accounts.length >= EXTRA_LIMIT;
			const guide = value => jsx("div", { style: PS.row, children: [
				jsx("code", { style: PS.guideCode, children: value }),
				jsx(CopyButton, { t, value, label: t("cfg.invite.copy") })
			] }, value);
			const localCard = (key, name) => jsx("div", {
				className: "dpu-local-card",
				style: PS.providerRow,
				children: [
					checkbox(name, extra[key], enabled => change({ [key]: enabled })),
					jsx("p", { style: PS.hint, children: t("extra." + key) }),
					key === "claude" && extra.claude ? jsx("details", { children: [
						jsx("summary", { style: { ...PS.checkbox, cursor: "pointer" }, children: t("extra.setup") }),
						guide("npm install -g dsh-multi-provider-usage"),
						jsx("p", { style: PS.hint, children: t("extra.statusLine") }),
						guide('{ "statusLine": { "type": "command", "command": "dsh-quota-claude" } }')
					] }) : null,
					extra[key] ? live(key + "-local", server.extraAccounts?.[key] === true) : null
				]
			}, key);
			const optionName = (vendor, name) => {
				const def = PROVIDER_FORMS.find(entry => entry.id === EXTRA_VENDORS[vendor][1]);
				name = billingName(t, EXTRA_VENDORS[vendor][1], name);
				if (!def?.region) return /^(MOONSHOT_|XIAOMI_TOKEN_PLAN_|QWEN_TOKEN_PLAN_)/.test(vendor)
					? name + " · " + t("region." + accountRegion(vendor)) : name;
				return t(def.nameKey) + " · " + t("region." + accountRegion(vendor));
			};
			for (const { vendor, ref } of suggestions) {
				if (!validExtraRef(vendor, ref) || !matches(EXTRA_VENDORS[vendor][0], optionName(vendor, EXTRA_VENDORS[vendor][0])) || accounts.some(row => row.vendor === vendor || row.ref === ref)) continue;
				listed.push(jsx("div", {
					className: "dpu-detected-account", style: PS.providerRow,
					children: [
						jsx("div", { style: PS.row, children: [
							providerLogo({ id: EXTRA_VENDORS[vendor][1] }),
							jsx("span", { style: PS.providerName, children: optionName(vendor, EXTRA_VENDORS[vendor][0]) }),
							jsx("span", { style: PS.status, children: t("extra.detected") }),
							action(t("extra.use"), () => add(vendor, ref), full)
						] }),
						jsx("code", { style: PS.guideCode, children: ref })
					]
				}, "suggest-" + ref));
			}
			const options = Object.entries(EXTRA_VENDORS);
			more.unshift(
				jsx("p", { style: PS.hint, children: t("extra.guide") }, "guide"),
				jsx("div", { style: PS.row, children: [
					jsx("select", {
						className: "dpu-cfg-input", "aria-label": t("extra.vendor"),
						style: { ...PS.input, flex: "1 1 155px" }, disabled, value: newVendor,
						onChange: event => setNewVendor(event.target.value),
						children: [
							jsx("option", { value: "", disabled: true, children: t("extra.choose") }, "none"),
							...options.map(([vendor, [name]]) => jsx("option", { value: vendor, disabled: full && !canLink(vendor), children: optionName(vendor, name) }, vendor))
						]
					}),
					action(t("extra.add"), () => {
						if (!Object.hasOwn(EXTRA_VENDORS, newVendor)) return;
						if (canLink(newVendor)) link(newVendor);
						else add(newVendor);
					}, !newVendor || (full && !canLink(newVendor)))
				] }, "add"),
				...drafts
			);
			more.push(jsx("p", { style: PS.hint, children: t("extra.environment") }, "env"));
			for (const group of [listed, more]) {
				const local = [["codex", "Codex"], ["claude", "Claude Code"]].filter(([key, name]) =>
					(group === more || matches(name)) && (server.extraAccounts?.[key] === true || discovery?.[key] === true) === (group === listed));
				if (!local.length) continue;
				group.push(
					jsx("div", { style: PS.title, children: t("extra.local") }, "local"),
					jsx("p", { style: PS.hint, children: t("extra.privacy") }, "privacy"),
					...local.map(([key, name]) => localCard(key, name))
				);
			}
			return { listed, more };
		}
