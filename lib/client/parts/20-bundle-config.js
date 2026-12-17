		/** One-line description the panel may render as the bundle's summary. */
		const SUMMARY = "DeepSeek 余额、OpenCode GO / Command Code / GLM Code Plan / Kimi Code / MiniMax 套餐用量：一个侧边栏组件、同源代理与 /provider-usage 命令。";

		/**
		 * The `plugins.bundle.config` occupant. The `view` branch is a component
		 * boundary on purpose: SettingsPage opens with hooks, so the summary —
		 * rendered as a plain string by the panel — must not pass through a
		 * hook-bearing parent.
		 */
		function BundleConfig(props) {
			if (props !== null && props !== undefined && props.view === "summary") {
				try {
					return translateFor(props)("cfg.summary");
				} catch (_error) {
					return SUMMARY;
				}
			}
			return react_jsx_runtime.jsx(SettingsPage, props && typeof props.t === "function" ? { t: props.t } : {});
		}
