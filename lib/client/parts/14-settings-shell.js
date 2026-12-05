		// ── settings page (Plugins panel → this bundle) ───────────────────
		//
		// `plugins.bundle.config` is a KEYED slot: the plugin manager asks a
		// bundle for its configuration page by PACKAGE NAME and renders it above
		// the bundle's rows. The slot component branches on `props.view` before
		// any hook: `summary` is a plain string and `page` mounts SettingsPage.
		//
		// The form exposes the knobs touched most often only: one enable flag
		// and one credential ref per provider, plus the general options. End-
		// points, regions, CLI auth files and the console credential stay in the
		// auto-generated "Plugin configuration" form (they keep their defaults)
		// so this page never scrolls.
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
				region: true,
				inviteUrl: GLM_INVITE_URL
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
		// page needs no extra CSS rule to be picked up.
		const PS = {
			wrap: { display: "flex", flexDirection: "column", gap: 12, padding: "4px 0 8px" },
			card: {
				background: "var(--dsw-alias-bg-layer-3, #16181d)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: 10,
				padding: "14px 16px",
				display: "flex",
				flexDirection: "column",
				gap: 10
			},
			title: { fontSize: 13, fontWeight: 600, color: "var(--dsw-alias-label-primary, #e8e8e8)" },
			hint: { margin: 0, fontSize: 12, lineHeight: 1.6, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			providerRow: {
				display: "flex",
				flexDirection: "column",
				gap: 8,
				padding: "10px 12px",
				borderRadius: 8,
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)"
			},
			providerHead: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 },
			providerName: { fontSize: 13, fontWeight: 600, color: "var(--dsw-alias-label-primary, #e8e8e8)" },
			status: { fontSize: 11, lineHeight: 1.5, color: "var(--dsw-alias-label-tertiary, #8a8f98)", overflowWrap: "anywhere" },
			field: { display: "flex", flexDirection: "column", gap: 4, minWidth: 0 },
			fieldLabel: { fontSize: 11, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			input: {
				font: "inherit",
				fontSize: 12,
				color: "var(--dsw-alias-label-primary, #e8e8e8)",
				background: "var(--dsw-alias-bg-layer-2, #101216)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: 7,
				padding: "6px 8px",
				minWidth: 0
			},
			row: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
			inviteRow: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0 },
			inviteLink: {
				fontSize: 12,
				lineHeight: 1.5,
				color: "var(--dsw-alias-state-info-primary, #6cb6ff)",
				textDecoration: "none",
				overflowWrap: "anywhere"
			},
			checkbox: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--dsw-alias-label-secondary, #a8adb8)" },
			ok: { margin: 0, fontSize: 12, color: "var(--dsw-alias-state-success-primary, #5dbb76)" },
			warn: { margin: 0, fontSize: 12, color: "var(--dsw-alias-state-warn-primary, #d6a64b)" },
			err: { margin: 0, fontSize: 12, color: "var(--dsw-alias-state-error-primary, #e5484d)" },
			info: { margin: 0, fontSize: 12, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			button: {
				font: "inherit",
				cursor: "pointer",
				background: "transparent",
				color: "var(--dsw-alias-label-secondary, #a8adb8)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: 8,
				padding: "6px 14px",
				fontSize: 12
			},
			buttonPrimary: {
				font: "inherit",
				cursor: "pointer",
				background: "var(--dsw-alias-label-primary, #0f1115)",
				color: "var(--dsw-alias-bg-layer-3, #ffffff)",
				border: "1px solid transparent",
				borderRadius: 8,
				padding: "7px 16px",
				fontSize: 12,
				fontWeight: 500
			},
			buttonDisabled: { opacity: 0.4, cursor: "not-allowed" },
			// live-usage inset of a provider card
			usageBox: {
				display: "flex",
				flexDirection: "column",
				gap: 6,
				padding: "8px 10px",
				borderRadius: 8,
				background: "var(--dsw-alias-bg-layer-2, #101216)"
			},
			usageHead: { display: "flex", alignItems: "center", gap: 8 },
			usageLabel: { fontSize: 11, fontWeight: 600, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			usageRow: { display: "flex", flexDirection: "column", gap: 3 },
			usageRowLabel: { display: "flex", justifyContent: "space-between", gap: 8, fontSize: 12, lineHeight: 1.5, minWidth: 0 },
			usageRowName: { fontSize: 12, color: "var(--dsw-alias-label-secondary, #a8adb8)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
			usageRowValue: { flex: "none", fontSize: 12, fontWeight: 500, color: "var(--dsw-alias-label-primary, #e8e8e8)" },
			// Same two-track stack as the widget: actual usage on top, the
			// elapsed/remaining time rail below. The bars reuse the widget's
			// `dpu-*` classes so both surfaces stay pixel-identical.
			usageBars: { display: "flex", flexDirection: "column", gap: 3, minWidth: 0 },
			usageHint: { margin: 0, fontSize: 11, lineHeight: 1.5, color: "var(--dsw-alias-label-tertiary, #8a8f98)", overflowWrap: "anywhere" },
			// GLM peak-hours line (settings live-usage inset).
			peakRow: { display: "flex", alignItems: "flex-start", gap: 6, fontSize: 11, lineHeight: 1.5, minWidth: 0, color: "var(--dsw-alias-label-tertiary, #8a8f98)" },
			peakChip: { flex: "none", padding: "0 5px", borderRadius: 6, fontSize: 10, fontWeight: 600, color: "var(--dsw-alias-label-secondary, #a8adb8)", background: "var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,0.06))" },
			peakChipNow: { color: "var(--dsw-alias-state-warn-primary, #d19a00)", background: "color-mix(in srgb, var(--dsw-alias-state-warn-primary, #d19a00) 16%, transparent)" },
			peakWindow: { minWidth: 0, overflowWrap: "anywhere" },
			// balance setup guide (OpenCode GO card)
			guideTitle: { fontSize: 12, fontWeight: 600, color: "var(--dsw-alias-label-secondary, #a8adb8)" },
			guideStep: { display: "flex", flexDirection: "column", gap: 4 },
			guideCode: {
				fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
				fontSize: 11,
				color: "var(--dsw-alias-label-primary, #e8e8e8)",
				background: "var(--dsw-alias-bg-layer-3, #16181d)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: 6,
				padding: "2px 6px",
				overflowWrap: "anywhere"
			},
			// failover candidate rows (read-only)
			chain: { display: "flex", flexDirection: "column", gap: 6 },
			chainRow: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 },
			chainIndex: { flex: "none", width: 18, fontSize: 11, color: "var(--dsw-alias-label-tertiary, #8a8f98)", textAlign: "right" },
			chainInput: { flex: "1 1 0", minWidth: 0 },
			ghostButton: {
				flex: "none",
				border: "none",
				background: "transparent",
				padding: "0 4px",
				fontSize: 12,
				lineHeight: "18px",
				cursor: "pointer",
				color: "var(--dsw-alias-label-secondary, #a8adb8)"
			},
			grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 10 },
			advanced: { fontSize: 12, color: "var(--dsw-alias-label-secondary, #a8adb8)" },
			advancedBody: { display: "flex", flexDirection: "column", gap: 10, paddingTop: 8 },
			healthRow: {
				display: "flex",
				alignItems: "baseline",
				gap: 8,
				flexWrap: "wrap",
				padding: "6px 8px",
				borderRadius: 7,
				background: "var(--dsw-alias-bg-layer-2, #101216)",
				fontSize: 11,
				lineHeight: 1.5
			},
			mono: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
			dangerButton: {
				font: "inherit",
				cursor: "pointer",
				background: "transparent",
				color: "var(--dsw-alias-state-error-primary, #e5484d)",
				border: "1px solid var(--dsw-alias-border-l2, #2a2d34)",
				borderRadius: 8,
				padding: "5px 12px",
				fontSize: 12
			}
		};

