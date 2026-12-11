		// ── settings page (Plugins panel → this bundle) ───────────────────
		//
		// `plugins.bundle.config` is a KEYED slot: the plugin manager asks a
		// bundle for its configuration page by PACKAGE NAME and renders it above
		// the bundle's rows. The slot component branches on `props.view` before
		// any hook: `summary` is a plain string and `page` mounts SettingsPage.
		//
		// The form exposes the knobs touched most often only: one enable flag and
		// one credential ref per provider — plus the region for the vendors that
		// sell one plan on two hosts — and the general options. Endpoints, CLI
		// auth files and the console credential stay in the auto-generated
		// "Plugin configuration" form (they keep their defaults) so this page
		// stays short.
		const SETTINGS_PATH = "/provider-usage/settings";
		/** Same-origin usage snapshot the settings page renders live. */
		const USAGE_PATH = "/provider-usage/usage";
		/** Same-origin failover status and reset endpoint. */
		const FAILOVER_PATH = "/provider-usage/failover";
		const PROVIDER_FORMS = [
			{
				id: "opencode-go",
				nameKey: "provider.opencode-go",
				credentialKey: "opencodeGoApiKeyEnv",
				credentialDefault: "OPENCODE_GO_API_KEY",
				enabledKey: "opencodeGoEnabled",
				console: true
			},
			{
				id: "command-code",
				nameKey: "provider.command-code",
				credentialKey: "commandCodeApiKeyEnv",
				credentialDefault: "COMMANDCODE_API_KEY",
				enabledKey: "commandCodeEnabled"
			},
			{
				id: "glm",
				nameKey: "provider.glm",
				credentialKey: "glmApiKeyEnv",
				credentialDefault: "ZAI_API_KEY",
				// Empty means auto: follow the GLM model route's credential.
				credentialPlaceholderKey: "cfg.credential.auto",
				enabledKey: "glmEnabled",
				// The vendor sells one plan on two hosts: the card says which
				// version answered and offers the region setting. `hints` are the
				// versions auto mode may name before the first read.
				region: {
					key: "glmRegion",
					labelKey: "cfg.glm.region",
					optionPrefix: "cfg.glm.region.",
					kinds: ["auto", "zai", "bigmodel", "custom"],
					hints: ["zai", "bigmodel"]
				},
				// The GLM card also carries the reset-card switch and its lead.
				resetCards: true,
				inviteUrl: GLM_INVITE_URL
			},
			{
				id: "kimi",
				nameKey: "provider.kimi",
				credentialKey: "kimiApiKeyEnv",
				credentialDefault: "KIMI_API_KEY",
				credentialPlaceholderKey: "cfg.credential.auto",
				enabledKey: "kimiEnabled",
				region: {
					key: "kimiRegion",
					labelKey: "cfg.kimi.region",
					optionPrefix: "cfg.kimi.region.",
					kinds: ["auto", "intl", "cn", "custom"],
					hints: ["intl", "cn"]
				}
			},
			{
				id: "minimax",
				nameKey: "provider.minimax",
				credentialKey: "minimaxApiKeyEnv",
				credentialDefault: "MINIMAX_API_KEY",
				credentialPlaceholderKey: "cfg.credential.auto",
				enabledKey: "minimaxEnabled",
				region: {
					key: "minimaxRegion",
					labelKey: "cfg.minimax.region",
					optionPrefix: "cfg.minimax.region.",
					kinds: ["auto", "intl", "cn", "custom"],
					hints: ["intl", "cn"]
				}
			}
		];

		function emptyForm() {
			return {
				opencodeGoEnabled: true,
				opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
				commandCodeEnabled: true,
				commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
				glmEnabled: true,
				// Empty keeps the host's model-route-aware auto-selection.
				glmApiKeyEnv: "",
				glmRegion: "auto",
				// A reset card that expires is simply lost, so spending it is on by default.
				glmResetAutoUse: true,
				glmResetAutoUseBefore: "5m",
				kimiEnabled: true,
				kimiApiKeyEnv: "",
				kimiRegion: "auto",
				minimaxEnabled: true,
				minimaxApiKeyEnv: "",
				minimaxRegion: "auto",
				providerOrder: PROVIDER_FORMS.map((definition) => definition.id)
			};
		}

		/** The known provider ids, canonically ordered (the form default). */
		function canonicalProviderOrder() {
			return PROVIDER_FORMS.map((definition) => definition.id);
		}

		/** Fix up a saved order into a full permutation of the known ids. */
		function providerOrderFromForm(value) {
			const order = [];
			if (Array.isArray(value)) {
				for (const id of value) {
					if (typeof id === "string" && !order.includes(id) && canonicalProviderOrder().includes(id)) order.push(id);
				}
			}
			for (const id of canonicalProviderOrder()) {
				if (!order.includes(id)) order.push(id);
			}
			return order;
		}

		/** Field-level dirty check; the chain and alias map need a deep compare. */
		function fieldEquals(a, b) {
			if (a === b) return true;
			if (Array.isArray(a) && Array.isArray(b)) {
				return a.length === b.length && a.every((item, index) => fieldEquals(item, b[index]));
			}
			if (a !== null && b !== null && typeof a === "object" && typeof b === "object") {
				const aKeys = Object.keys(a);
				const bKeys = Object.keys(b);
				if (aKeys.length !== bKeys.length) return false;
				return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && fieldEquals(a[key], b[key]));
			}
			return false;
		}

		function formFromValue(value) {
			const form = emptyForm();
			if (value !== null && typeof value === "object") {
				for (const key of Object.keys(form)) {
					// Keep only values of the default's type: a hand-edited or legacy
					// `"false"` string must not read as an enabled provider.
					const candidate = value[key];
					if (candidate === undefined) continue;
					if (Array.isArray(form[key])) {
						if (Array.isArray(candidate)) form[key] = key === "providerOrder" ? providerOrderFromForm(candidate) : candidate.filter((id) => typeof id === "string");
					} else if (typeof candidate === typeof form[key]) {
						form[key] = candidate;
					}
				}
			}
			return form;
		}

		/** Call one of this plugin's routes. */
		async function callApi(method, path, body) {
			const init = { method: method, cache: "no-store", credentials: "same-origin" };
			if (body !== undefined) {
				init.headers = { "content-type": "application/json" };
				init.body = JSON.stringify(body);
			}
			const res = await fetch(path, init);
			let payload = null;
			try {
				payload = await res.json();
			} catch (_error) {
				payload = null;
			}
			return { status: res.status, payload: payload };
		}

		// Inline styles on the DSH design tokens. Keeping them inline means the
		// page needs no extra CSS rule to be picked up; only hover, focus and
		// transition feedback lives in class rules (dpu-cfg-*, injected with the
		// widget stylesheet). Sizes share the widget's scale: type 11 / 12 / 13,
		// radii 6 / 8 / 10. Every button pads 6px vertically (3px for the small
		// ones), so a primary button is as tall as its neighbour.
		const PS_TYPE = { label: 11, body: 12, title: 13 };
		const PS_RADIUS = { small: 6, control: 8, card: 10 };
		const PS_GAP = { bar: 3, field: 4, inset: 6, row: 8, card: 10, page: 12 };
		const PS = {
			wrap: { display: "flex", flexDirection: "column", gap: PS_GAP.page, padding: "4px 0 8px" },
			card: {
				background: "var(--dsw-alias-bg-layer-3, #16181d)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: PS_RADIUS.card,
				padding: "14px 16px",
				display: "flex",
				flexDirection: "column",
				gap: PS_GAP.card
			},
			title: { fontSize: PS_TYPE.title, fontWeight: 600, color: "var(--dsw-alias-label-primary, #e8e8e8)" },
			hint: { margin: 0, fontSize: PS_TYPE.body, lineHeight: 1.5, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			providerRow: {
				display: "flex",
				flexDirection: "column",
				gap: PS_GAP.row,
				padding: "10px 12px",
				borderRadius: PS_RADIUS.control,
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)"
			},
			providerHead: { display: "flex", alignItems: "center", gap: PS_GAP.row, minWidth: 0 },
			providerName: { fontSize: PS_TYPE.title, fontWeight: 600, color: "var(--dsw-alias-label-primary, #e8e8e8)" },
			status: { fontSize: PS_TYPE.label, lineHeight: 1.5, color: "var(--dsw-alias-label-tertiary, #8a8f98)", overflowWrap: "anywhere" },
			field: { display: "flex", flexDirection: "column", gap: PS_GAP.field, minWidth: 0 },
			fieldLabel: { fontSize: PS_TYPE.label, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			input: {
				font: "inherit",
				fontSize: PS_TYPE.body,
				color: "var(--dsw-alias-label-primary, #e8e8e8)",
				background: "var(--dsw-alias-bg-layer-2, #101216)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: PS_RADIUS.control,
				padding: "6px 8px",
				minWidth: 0
			},
			row: { display: "flex", gap: PS_GAP.row, alignItems: "center", flexWrap: "wrap" },
			inviteRow: { display: "flex", alignItems: "center", gap: PS_GAP.row, flexWrap: "wrap", minWidth: 0 },
			inviteLink: {
				fontSize: PS_TYPE.body,
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-info-primary, #6cb6ff)",
				textDecoration: "none",
				overflowWrap: "anywhere"
			},
			checkbox: { display: "flex", alignItems: "center", gap: PS_GAP.inset, fontSize: PS_TYPE.body, color: "var(--dsw-alias-label-secondary, #a8adb8)" },
			ok: { margin: 0, fontSize: PS_TYPE.body, color: "var(--dsw-alias-state-success-primary, #5dbb76)" },
			warn: { margin: 0, fontSize: PS_TYPE.body, color: "var(--dsw-alias-state-warn-primary, #d19a00)" },
			err: { margin: 0, fontSize: PS_TYPE.body, color: "var(--dsw-alias-state-error-primary, #e5484d)" },
			info: { margin: 0, fontSize: PS_TYPE.body, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			button: {
				font: "inherit",
				cursor: "pointer",
				background: "transparent",
				color: "var(--dsw-alias-label-secondary, #a8adb8)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: PS_RADIUS.control,
				padding: "6px 14px",
				fontSize: PS_TYPE.body
			},
			buttonPrimary: {
				font: "inherit",
				cursor: "pointer",
				background: "var(--dsw-alias-label-primary, #0f1115)",
				color: "var(--dsw-alias-bg-layer-3, #ffffff)",
				border: "1px solid transparent",
				borderRadius: PS_RADIUS.control,
				padding: "6px 16px",
				fontSize: PS_TYPE.body,
				fontWeight: 500
			},
			buttonDisabled: { opacity: 0.4, cursor: "not-allowed" },
			buttonSmall: { padding: "3px 10px" },
			selectSmall: { padding: "4px 6px" },
			// live-usage inset of a provider card
			usageBox: {
				display: "flex",
				flexDirection: "column",
				gap: PS_GAP.inset,
				padding: "8px 10px",
				borderRadius: PS_RADIUS.control,
				background: "var(--dsw-alias-bg-layer-2, #101216)"
			},
			usageHead: { display: "flex", alignItems: "center", gap: PS_GAP.row },
			usageLabel: { fontSize: PS_TYPE.label, fontWeight: 600, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			usageRow: { display: "flex", flexDirection: "column", gap: PS_GAP.bar },
			usageRowLabel: { display: "flex", justifyContent: "space-between", gap: PS_GAP.row, fontSize: PS_TYPE.body, lineHeight: 1.5, minWidth: 0 },
			usageRowName: { fontSize: PS_TYPE.body, color: "var(--dsw-alias-label-secondary, #a8adb8)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
			usageRowValue: { flex: "none", fontSize: PS_TYPE.body, fontWeight: 500, color: "var(--dsw-alias-label-primary, #e8e8e8)" },
			// Same two-track stack as the widget: actual usage on top, the
			// elapsed/remaining time rail below. The bars reuse the widget's
			// `dpu-*` classes so both surfaces stay pixel-identical.
			usageBars: { display: "flex", flexDirection: "column", gap: PS_GAP.bar, minWidth: 0 },
			usageHint: { margin: 0, fontSize: PS_TYPE.label, lineHeight: 1.5, color: "var(--dsw-alias-label-tertiary, #8a8f98)", overflowWrap: "anywhere" },
			// GLM peak-hours line (settings live-usage inset).
			peakRow: { display: "flex", alignItems: "flex-start", gap: PS_GAP.inset, fontSize: PS_TYPE.label, lineHeight: 1.5, minWidth: 0, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			peakChip: { flex: "none", padding: "0 5px", borderRadius: PS_RADIUS.small, fontSize: PS_TYPE.label, fontWeight: 600, color: "var(--dsw-alias-label-secondary, #a8adb8)", background: "var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,0.06))" },
			peakChipNow: { color: "var(--dsw-alias-state-warn-primary, #d19a00)", background: "color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d19a00) 16%, transparent)" },
			peakWindow: { minWidth: 0, overflowWrap: "anywhere" },
			// balance setup guide (OpenCode GO card)
			guideTitle: { fontSize: PS_TYPE.body, fontWeight: 600, color: "var(--dsw-alias-label-secondary, #a8adb8)" },
			guideStep: { display: "flex", flexDirection: "column", gap: PS_GAP.field },
			guideCode: {
				fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
				fontSize: PS_TYPE.label,
				color: "var(--dsw-alias-label-primary, #e8e8e8)",
				background: "var(--dsw-alias-bg-layer-3, #16181d)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: PS_RADIUS.small,
				padding: "2px 6px",
				overflowWrap: "anywhere"
			},
			// failover candidate rows (read-only)
			chain: { display: "flex", flexDirection: "column", gap: PS_GAP.inset },
			chainRow: { display: "flex", alignItems: "center", gap: PS_GAP.inset, minWidth: 0 },
			chainIndex: { flex: "none", width: 18, fontSize: PS_TYPE.label, color: "var(--dsw-alias-label-tertiary, #8a8f98)", textAlign: "right" },
			chainInput: { flex: "1 1 0", minWidth: 0 },
			ghostButton: {
				flex: "none",
				border: "none",
				background: "transparent",
				padding: "0 4px",
				fontSize: PS_TYPE.body,
				lineHeight: "18px",
				cursor: "pointer",
				color: "var(--dsw-alias-label-secondary, #a8adb8)"
			},
			grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: PS_GAP.card },
			advanced: { fontSize: PS_TYPE.body, color: "var(--dsw-alias-label-secondary, #a8adb8)" },
			advancedBody: { display: "flex", flexDirection: "column", gap: PS_GAP.card, paddingTop: 8 },
			healthRow: {
				display: "flex",
				alignItems: "baseline",
				gap: PS_GAP.row,
				flexWrap: "wrap",
				padding: "6px 8px",
				borderRadius: PS_RADIUS.control,
				background: "var(--dsw-alias-bg-layer-2, #101216)",
				fontSize: PS_TYPE.label,
				lineHeight: 1.5
			},
			mono: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
			dangerButton: {
				font: "inherit",
				cursor: "pointer",
				background: "transparent",
				color: "var(--dsw-alias-state-error-primary, #e5484d)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: PS_RADIUS.control,
				padding: "6px 12px",
				fontSize: PS_TYPE.body
			}
		};

