		// The host resolves these names. An account card never accepts a vendor
		// endpoint, arbitrary secret, local path or command from the settings API.
		const EXTRA_VENDORS = {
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
			const prefix = "DSH_QUOTA_" + vendor + "_KEY";
			return ref === prefix || ref.startsWith(prefix + "_")
				|| EXTRA_VENDORS[vendor][2].some(start => ref.startsWith(start));
		}

		function extraErrors(extra) {
			const accounts = extra?.accounts ?? [];
			return accounts.map(row => {
				if (!Object.hasOwn(EXTRA_VENDORS, row.vendor)) return "extra.invalidVendor";
				if (row.alias !== "" && !/^[A-Z0-9][A-Z0-9_]{0,31}$/.test(row.alias)) return "extra.invalidAlias";
				if (accounts.filter(other => extraId(other) === extraId(row)).length > 1) return "extra.duplicate";
				if (!validExtraRef(row.vendor, row.ref)) return "extra.invalidRef";
				return "";
			});
		}

		// Plain render helper, like the six main settings cards. All changes
		// participate in the page's existing save / conflict / reload flow.
		// Keep new rows beside the Add buttons while editing. Reloading a saved
		// row creates a fresh object, moving it into the main list.
		const pendingRows = new WeakSet();
		function extraSettings({ t, form, server, detected, usage, disabled, update, errors, discovery }) {
			const extra = form.extraAccounts;
			if (!extra) return { listed: [], more: [] };
			const jsx = react_jsx_runtime.jsx;
			const { accounts } = extra;
			const change = patch => update("extraAccounts", { ...extra, ...patch });
			const edit = (index, patch) => change({
				accounts: accounts.map((row, i) => {
					if (i !== index) return row;
					const next = { ...row, ...patch };
					if (pendingRows.has(row)) pendingRows.add(next);
					// Switching vendors must never move a credential across hosts.
					if (row.vendor !== next.vendor || (row.alias !== next.alias && row.ref === extraRef(row))) {
						next.ref = extraRef(next);
					}
					return next;
				})
			});
			const add = (vendor, ref) => {
				if (accounts.length >= EXTRA_LIMIT) return;
				const row = { vendor, alias: "", ref: "", enabled: true };
				let suffix = 2;
				while (accounts.some(other => extraId(other) === extraId(row))) row.alias = "ACCOUNT_" + suffix++;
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
				const refs = [...new Set([
					extraRef(row),
					detected[spec?.[1]]?.credentialRef,
					...suggestions.filter(item => item.vendor === row.vendor).map(item => item.ref),
					definition && form[definition.credentialKey],
					...accounts.filter(other => other.vendor === row.vendor).map(other => other.ref)
				].filter(ref => typeof ref === "string" && validExtraRef(row.vendor, ref)))];
				const list = "dpu-account-refs-" + index;
				const group = pendingRows.has(row) ? more : listed;
				group.push(jsx("div", {
					className: "dpu-account-card", style: PS.providerRow,
					children: [
						jsx("div", { style: PS.row, children: [
							providerLogo({ id: spec?.[1], status: row.enabled ? "ok" : "disabled" }),
							jsx("span", { style: PS.providerName, children: spec?.[0] ?? t("extra.invalidVendor") }),
							jsx("span", { style: { marginLeft: "auto" } }),
							checkbox(t("cfg.enabled"), row.enabled, enabled => edit(index, { enabled })),
							action(t("extra.remove"), () => change({ accounts: accounts.filter((_, i) => i !== index) }))
						] }),
						jsx("div", { style: { display: "grid", gap: PS_GAP.row, gridTemplateColumns: "repeat(auto-fit,minmax(min(150px,100%),1fr))" }, children: [
							jsx(Field, { label: t("extra.vendor"), children: jsx("select", {
								className: "dpu-cfg-input", style: PS.input, disabled, value: row.vendor,
								onChange: event => edit(index, { vendor: event.target.value }),
								children: [
									!spec ? jsx("option", { disabled: true, value: row.vendor, children: t("extra.invalidVendor") }) : null,
									...Object.entries(EXTRA_VENDORS).map(([vendor, [name]]) => jsx("option", { value: vendor, children: name }, vendor))
								]
							}) }),
							jsx(Field, { label: t("extra.alias"), children: jsx("input", {
								type: "text", className: "dpu-cfg-input", style: PS.input, disabled,
								placeholder: "WORK", value: row.alias, autoComplete: "off", spellCheck: false,
								"aria-invalid": error === "extra.invalidAlias" || error === "extra.duplicate",
								onChange: event => edit(index, { alias: event.target.value.toUpperCase() })
							}) })
						] }),
						jsx(Field, { label: t("extra.ref"), children: jsx("input", {
							className: "dpu-cfg-input", type: "text", style: PS.input, disabled,
							list, value: row.ref, autoComplete: "off", spellCheck: false,
							"aria-invalid": error === "extra.invalidRef",
							onChange: event => edit(index, { ref: event.target.value.trim() })
						}) }),
						jsx("datalist", { id: list, children: refs.map(value => jsx("option", { value }, value)) }),
						error ? jsx("p", { role: "alert", style: PS.err, children: t(error) }) : null,
						error === "extra.invalidRef" ? jsx("code", { style: PS.guideCode, children: extraRef(row) }) : null,
						row.enabled && !error ? live(id, fieldEquals(saved, row)) : null
					]
				}, "extra-" + index));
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
			for (const { vendor, ref } of suggestions) {
				if (!validExtraRef(vendor, ref) || accounts.some(row => row.ref === ref)) continue;
				listed.push(jsx("div", {
					className: "dpu-detected-account", style: PS.providerRow,
					children: [
						jsx("div", { style: PS.row, children: [
							providerLogo({ id: EXTRA_VENDORS[vendor][1] }),
							jsx("span", { style: PS.providerName, children: EXTRA_VENDORS[vendor][0] }),
							jsx("span", { style: PS.status, children: t("extra.detected") }),
							action(t("extra.use"), () => add(vendor, ref), full)
						] }),
						jsx("code", { style: PS.guideCode, children: ref })
					]
				}, "suggest-" + ref));
			}
			more.unshift(
				jsx("p", { style: PS.hint, children: t("extra.guide") }, "guide"),
				jsx("p", { style: PS.hint, children: t("extra.environment") }, "env")
			);
			more.push(jsx("div", { style: PS.row, children: [
				action("＋ OpenRouter", () => add("OPENROUTER"), full),
				action("＋ Vercel AI Gateway", () => add("VERCEL"), full),
				action(t("extra.add"), () => add("DEEPSEEK"), full),
				jsx("span", { style: PS.status, children: accounts.length + " / " + EXTRA_LIMIT })
			] }, "add"));
			for (const group of [listed, more]) {
				const local = [["codex", "Codex"], ["claude", "Claude Code"]].filter(([key]) =>
					(server.extraAccounts?.[key] === true || discovery?.[key] === true) === (group === listed));
				if (!local.length) continue;
				group.push(
					jsx("div", { style: PS.title, children: t("extra.local") }, "local"),
					jsx("p", { style: PS.hint, children: t("extra.privacy") }, "privacy"),
					...local.map(([key, name]) => localCard(key, name))
				);
			}
			return { listed, more };
		}
