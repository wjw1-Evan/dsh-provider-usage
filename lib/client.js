// GENERATED FILE - do not edit; edit lib/client/parts/*.js and run: npm run build:client
// (see lib/client/index.js for the ordered part list)
// dsh-multi-provider-usage — browser half.
//
// Hand-authored client bundle in the DSH module-loader factory format:
// `window.__ModuleLoader__.load({ id, factory })`. The factory receives the
// module-table `require`, so only shell-externalized modules may be imported
// (react / react/jsx-runtime are in the static table). It registers a widget
// into the sidebar's `sidebar.footer.action` list slot and polls the
// same-origin `/provider-usage/usage` proxy owned by the host half — API keys
// never enter the browser. UI strings are bilingual via the DSH locale
// service (dictionaries under the `dsh-multi-provider-usage` namespace).
//
// Every declaration that must not collide with another plugin's classic-script
// globals is kept INSIDE the factory: the shell evaluates all client bundles
// in one shared global lexical scope, so a top-level `const PACKAGE_NAME`
// would make the whole web boot fail with "Identifier has already been
// declared".
window.__ModuleLoader__.load({
	id: "dsh-multi-provider-usage",
	factory: (require) => {
		const PACKAGE_NAME = "dsh-multi-provider-usage";
		/** The OpenCode Console origin, linked from a low balance badge for top-ups. */
		const OPENCODE_CONSOLE_URL = "https://opencode.ai/console";
		const CONFIG_KEY = PACKAGE_NAME;
		// GLM Coding Plan invitation link (Z.ai "Invite Friends, Get Credits").
		// It is public by nature and is not a credential, so the settings page
		// renders it directly and it never enters the saved settings value.
		const GLM_INVITE_URL = "https://zcode.z.ai/invite/SMBZKGEF";
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");

		// ── styles (injected once, same pattern as built-in client plugins) ──
		const CSS_ID = "dsh-multi-provider-usage/widget.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=\"" + CSS_ID + "\"]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-multi-provider-usage";
			tag.dataset.pluginCss = CSS_ID;
			tag.textContent = [
				// One scale for every root, the same numbers as the macOS panel:
				// type 9 / 10 / 11 / 12, radii 3 / 6 / 8, motion 120 / 180 / 350 ms.
				".dpu-widget,.dpu-rail,.dpu-cfg{--dpu-text-2xs:9px;--dpu-text-xs:10px;--dpu-text-sm:11px;--dpu-text-md:12px;--dpu-r-bar:3px;--dpu-r-sm:6px;--dpu-r-md:8px;--dpu-t-press:120ms;--dpu-t-hover:180ms;--dpu-t-bar:350ms;--dpu-ease:cubic-bezier(.2,0,0,1)}",
				".dpu-widget{box-sizing:border-box;width:100%;min-width:0;padding:6px 6px 4px;display:flex;flex-direction:column;gap:5px;border-top:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);transition:background var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-widget:hover{background:var(--dsw-alias-interactive-bg-hover)}",
				".dpu-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--dpu-text-md);font-weight:600;line-height:18px}",
				// The title and the one-line failover status share the header row:
				// the status follows the title and truncates when the sidebar is
				// narrow, while the refresh/settings controls stay pinned right.
				".dpu-headleft{display:flex;align-items:center;gap:8px;flex:1;min-width:0}",
				".dpu-brand{white-space:nowrap;flex:none}",
				".dpu-headright{display:flex;align-items:center;gap:6px;min-width:0;flex:none}",
				// The header buttons and the card titles are reached by keyboard:
				// they take the same 1px ring as the metric triggers.
				".dpu-refresh{cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font-size:var(--dpu-text-sm);line-height:18px;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-refresh:hover{color:var(--dsw-alias-label-primary)}",
				".dpu-stale{flex:none;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;white-space:nowrap;color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent);cursor:default}",
				".dpu-settings{cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font-size:var(--dpu-text-sm);line-height:18px;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-settings:hover{color:var(--dsw-alias-label-primary)}",
				".dpu-refresh:focus-visible,.dpu-settings:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-radius:var(--dpu-r-sm)}",
				".dpu-providers{display:flex;flex-direction:column;gap:9px;min-width:0}",
				".dpu-provider{position:relative;box-sizing:border-box;min-width:0;padding:6px 0 2px;border-top:1px solid var(--dsw-alias-border-l2)}",
				".dpu-provider:first-child{border-top:none;padding-top:0}",
				".dpu-provider-row{display:flex;align-items:center;gap:4px;min-width:0}",
				".dpu-provider-side{position:relative;flex:none;display:flex;align-items:center;gap:2px;min-width:0}",
				".dpu-provider-head{display:flex;align-items:center;gap:4px;flex:1 1 auto;min-width:0;border:none;background:transparent;border-radius:var(--dpu-r-sm);padding:1px 1px;font:inherit;color:inherit;cursor:pointer;text-align:left;transition:background var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-provider-head:hover{background:var(--dsw-alias-interactive-bg-hover)}",
				".dpu-provider-head:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px}",
				".dpu-provider-logo{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;flex:none;width:20px;height:20px;border-radius:var(--dpu-r-sm);color:#fff;background:#5b6472;font-size:var(--dpu-text-2xs);line-height:1;font-weight:700;letter-spacing:.01em;box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}",
				".dpu-provider-logo.dpu-logo-opencode-go{background:#2b8a66}",
				".dpu-provider-logo.dpu-logo-command-code{background:#2f6fed}",
				".dpu-provider-logo.dpu-logo-glm{background:#8e5bd8}",
				".dpu-provider-logo.dpu-logo-kimi{background:#1a7bd9}",
				".dpu-provider-logo.dpu-logo-minimax{background:#e0433a}",
				// An unavailable provider keeps its mark but drops the brand colour,
				// so a glance at the column separates usable providers from broken ones.
				".dpu-provider-logo.dpu-logo-muted{background:#6b7280;box-shadow:none}",
				".dpu-provider-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--dpu-text-md);font-weight:600}",
				".dpu-provider-pct{flex:none;font-size:var(--dpu-text-sm);font-weight:700;line-height:16px;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}",
				".dpu-provider-balance{flex:none;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 3px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-xs);line-height:16px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, transparent);transition:color var(--dpu-t-hover) var(--dpu-ease),background var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-provider-balance.dpu-muted{color:var(--dsw-alias-label-tertiary)}",
				".dpu-provider-balance.dpu-low{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent)}",
				".dpu-provider-balance.dpu-critical{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent)}",
				".dpu-provider-balance.dpu-hit{animation:dpu-balance-pop 1.4s ease}",
				".dpu-provider-balance.dpu-recharge{cursor:pointer;text-decoration:none}",
				".dpu-balance-setup{flex:none;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-xs);line-height:16px;font-weight:600;color:var(--dsw-alias-label-secondary);background:transparent;border:1px dashed color-mix(in srgb, var(--dsw-alias-label-secondary) 55%, transparent);cursor:pointer;transition:color var(--dpu-t-hover) var(--dpu-ease),border-color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-balance-setup:hover{color:var(--dsw-alias-label-primary);border-color:currentColor}",
				".dpu-balance-setup:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px}",
				".dpu-balance-float{position:absolute;right:4px;top:-3px;z-index:4;pointer-events:none;padding:0 3px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:700;white-space:nowrap;animation:dpu-balance-fly 1.6s ease-out forwards}",
				".dpu-balance-float.dpu-down-text{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent)}",
				".dpu-balance-float.dpu-up-text{color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 20%, transparent)}",
				"@keyframes dpu-balance-pop{0%{transform:scale(.86);opacity:.35}35%{transform:scale(1.16);opacity:1}65%{transform:scale(1.02)}100%{transform:scale(1)}}",
				"@keyframes dpu-balance-fly{0%{opacity:0;transform:translateY(5px) scale(.9)}18%{opacity:1;transform:translateY(0) scale(1)}100%{opacity:0;transform:translateY(-12px) scale(.95)}}",
				".dpu-provider-body{display:flex;flex-direction:column;gap:4px;min-width:0;padding:2px 0 3px}",
				// A card's own error line reads like the widget-level one below it.
				".dpu-provider-error{font-size:var(--dpu-text-sm);line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}",
				".dpu-account{flex:none;max-width:56px;overflow:hidden;text-overflow:ellipsis;padding:0 2px;border-radius:var(--dpu-r-sm);background:var(--dsw-alias-interactive-bg-hover);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
				".dpu-plan{flex:none;max-width:64px;overflow:hidden;text-overflow:ellipsis;padding:0 2px;border-radius:var(--dpu-r-sm);background:var(--dsw-alias-interactive-bg-hover);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
				".dpu-badge{flex:none;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);white-space:nowrap;cursor:default}",
				".dpu-current{color:var(--dsw-alias-label-primary);background:color-mix(in srgb, var(--dsw-static-deepseek-450, #5686fe) 22%, transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsw-static-deepseek-450, #5686fe) 40%, transparent)}",
				".dpu-provider.dpu-current-provider{border-top-color:color-mix(in srgb, var(--dsw-static-deepseek-450, #5686fe) 55%, var(--dsw-alias-border-l2))}",
				".dpu-row{display:flex;flex-direction:column;gap:3px;min-width:0}",
				".dpu-row-label{display:flex;gap:8px;min-width:0;font-size:var(--dpu-text-sm);line-height:15px;color:var(--dsw-alias-label-secondary)}",
				".dpu-row-label b{font-weight:500;color:var(--dsw-alias-label-primary);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".dpu-row-value b{min-width:34px;text-align:right;font-variant-numeric:tabular-nums}",
				".dpu-row-time{flex:none;margin-left:auto;font-size:var(--dpu-text-xs);line-height:15px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;font-variant-numeric:tabular-nums}",
				".dpu-row-tokens{display:inline-flex;align-items:baseline;min-width:0;max-width:100%;font-size:var(--dpu-text-xs);line-height:15px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-row-tokens:hover{color:var(--dsw-alias-label-secondary);text-decoration:underline;text-decoration-style:dotted;text-underline-offset:2px}",
				".dpu-row-tokens:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-radius:var(--dpu-r-bar)}",
				".dpu-glm-stats{display:inline-flex;min-width:0;max-width:100%;font-size:var(--dpu-text-xs);line-height:15px;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-glm-stats:hover{color:var(--dsw-alias-label-secondary);text-decoration:underline;text-decoration-style:dotted;text-underline-offset:2px}",
				".dpu-glm-stats:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-radius:var(--dpu-r-bar)}",
				// GLM's seven-day summary and its reset-card line share one row:
				// side by side while the card is wide enough, stacked when it is not.
				".dpu-glm-meta{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:10px;row-gap:2px;min-width:0}",
				".dpu-row-tokens-text{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".dpu-row-tokens.dpu-inline{margin-right:0}",
				// The metric tooltip opens on hover/focus without the native
				// title delay and toggles pinned on click. Fixed positioning
				// escapes the sidebar's scroll clipping; the inline left/width
				// and top/bottom clamp it to the viewport. The border is mixed
				// from the tooltip's own label colour so it follows the theme.
				".dpu-tip{position:fixed;z-index:100;box-sizing:border-box;padding:6px 8px;border-radius:var(--dpu-r-md);border:1px solid color-mix(in srgb, var(--dsw-alias-tooltip-label, #fff) 14%, transparent);background:var(--dsw-alias-tooltip-bg,#2b303b);color:var(--dsw-alias-tooltip-label,#fff);font-size:var(--dpu-text-xs);line-height:15px;font-variant-numeric:tabular-nums;white-space:pre-line;overflow-wrap:anywhere;box-shadow:0 6px 22px rgba(0,0,0,.28);pointer-events:none;animation:dpu-tip-in var(--dpu-t-press) var(--dpu-ease)}",
				"@keyframes dpu-tip-in{from{opacity:0;transform:translateY(2px)}to{opacity:1;transform:none}}",
				".dpu-row-projection{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--dpu-text-xs);line-height:15px;color:var(--dsw-alias-label-tertiary)}",
				".dpu-row-projection::before{content:'·';margin-right:4px}",
				".dpu-row-value{display:inline-flex;align-items:center;gap:4px;flex:none;min-width:0}",
				".dpu-window-status{flex:none;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;white-space:nowrap;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover)}",
				".dpu-window-status.dpu-status-exceeded{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 15%, transparent)}",
				".dpu-window-status.dpu-status-rate-limited{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 17%, transparent)}",
				// GLM peak-hours footer: the plan counts Mon–Fri 14:00–18:00 (UTC+8)
				// as peak, and the chip flips with the clock rather than with a quota
				// read.
				".dpu-peak{display:flex;align-items:flex-start;gap:5px;min-width:0;font-size:var(--dpu-text-xs);line-height:15px;color:var(--dsw-alias-label-tertiary)}",
				".dpu-peak-chip{flex:none;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;white-space:nowrap;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover)}",
				".dpu-peak-chip.dpu-peak-now{color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent)}",
				".dpu-peak-window{flex:1;min-width:0;overflow-wrap:anywhere}",
				".dpu-meta{display:flex;align-items:center;gap:6px;min-width:0}",
				".dpu-meta .dpu-bars{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}",
				// The usage track keeps a hairline ring so it still reads as a bar
				// when the fill is ~0 (a nearly-empty Command Code window used to
				// look like the row had no usage bar at all).
				".dpu-track{box-sizing:border-box;flex:none;height:5px;border-radius:var(--dpu-r-bar);background:var(--dsw-alias-border-l2);box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--dsw-alias-label-tertiary) 32%, transparent);overflow:hidden}",
				".dpu-fill{height:100%;border-radius:var(--dpu-r-bar);transition:width var(--dpu-t-bar) var(--dpu-ease)}",
				".dpu-timetrack{box-sizing:border-box;flex:none;display:flex;width:100%;height:3px;border-radius:var(--dpu-r-bar);overflow:hidden;background:var(--dsw-alias-border-l2);opacity:.78}",
				".dpu-timeelapsed{height:100%;flex:none;background:var(--dsw-alias-border-l2);border-radius:var(--dpu-r-bar);transition:width var(--dpu-t-bar) var(--dpu-ease)}",
				".dpu-timeremain{height:100%;flex:1 1 auto;min-width:0;background:var(--dsw-static-deepseek-450, #5686fe);border-radius:var(--dpu-r-bar);transition:width var(--dpu-t-bar) var(--dpu-ease)}",
				".dpu-err{font-size:var(--dpu-text-sm);line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}",
				".dpu-err.dpu-retry{cursor:pointer;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-err.dpu-retry:hover{color:var(--dsw-alias-label-primary)}",
				".dpu-ok{font-size:var(--dpu-text-sm);line-height:16px;color:var(--dsw-alias-label-secondary)}",
				".dpu-rail{box-sizing:border-box;width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:var(--dpu-r-md);font-size:var(--dpu-text-xs);font-weight:700;color:var(--dsw-alias-label-primary);cursor:default;transition:background var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-rail:hover{background:var(--dsw-alias-interactive-bg-hover)}",
				".dpu-update{display:inline-block;padding:1px 6px;border:0;border-radius:var(--dpu-r-md);font-family:inherit;font-size:var(--dpu-text-xs);line-height:16px;font-weight:600;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);text-decoration:none;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:110px;transition:background var(--dpu-t-hover) var(--dpu-ease),opacity var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-update:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px}",
				".dpu-update[data-phase=running]{cursor:progress;opacity:.7}",
				".dpu-failover{display:flex;flex:0 1 auto;min-width:0;max-width:100%;font-size:var(--dpu-text-xs);line-height:15px;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-failover:hover{color:var(--dsw-alias-label-secondary);text-decoration:underline;text-decoration-style:dotted;text-underline-offset:2px}",
				".dpu-failover:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-radius:var(--dpu-r-bar)}",
				".dpu-failover-text{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				// Plugin settings page: the layout stays inline (PS), so these
				// classes carry only hover, focus and transition feedback. The
				// hover colours need !important to win against the inline ones.
				".dpu-cfg-button,.dpu-cfg-input,.dpu-cfg-ghost{transition:color var(--dpu-t-hover) var(--dpu-ease),background var(--dpu-t-hover) var(--dpu-ease),border-color var(--dpu-t-hover) var(--dpu-ease),transform var(--dpu-t-press) var(--dpu-ease)}",
				".dpu-cfg-button:hover:not(:disabled){color:var(--dsw-alias-label-primary)!important;border-color:var(--dsw-alias-label-tertiary)!important;background:var(--dsw-alias-interactive-bg-hover)!important}",
				".dpu-cfg-primary:hover:not(:disabled){color:var(--dsw-alias-bg-layer-3)!important;border-color:transparent!important;background:color-mix(in srgb, var(--dsw-alias-label-primary, #0f1115) 84%, var(--dsw-alias-bg-layer-3, #16181d))!important}",
				".dpu-cfg-danger:hover:not(:disabled){color:var(--dsw-alias-state-error-primary)!important;border-color:currentColor!important;background:color-mix(in srgb, var(--dsw-alias-state-error-primary, #e5484d) 12%, transparent)!important}",
				".dpu-cfg-button:active:not(:disabled){transform:scale(.98)}",
				".dpu-cfg-ghost:hover:not(:disabled){color:var(--dsw-alias-label-primary)!important}",
				".dpu-cfg-input:hover:not(:disabled){border-color:color-mix(in srgb, var(--dsw-alias-label-tertiary, #8a8f98) 70%, transparent)!important}",
				".dpu-cfg-input:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-color:var(--dsw-alias-label-secondary, #a8adb8)!important}",
				".dpu-cfg-button:focus-visible,.dpu-cfg-ghost:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px}",
			].join("");
			document.head.appendChild(tag);
		}

		// ── locale dictionaries ──
		const NS = "dsh-multi-provider-usage";
		const zh = {
			"window.rolling": "5 小时窗口",
			"window.five-hour": "5 小时窗口",
			"window.weekly": "周窗口",
			"window.monthly": "月窗口",
			"window.mcp": "MCP 工具 （月）",
			"window.token": "Token 窗口",
			"window.other": "其他窗口",
			"window.five-hour.hint": "5h",
			"window.mcp.hint": "月",
			"window.tokens.title": "Token 用量",
			"unit.locale": "zh",
			"window.calls.title": "调用次数",
			"window.usage.title": "用量",
			"window.projection.short": "约 {date} 用尽",
			"window.tokens.breakdown": "输入 {in} · 输出 {out}",
			"window.tokens.breakdown.cached": "输入 {in} · 输出 {out} · 缓存 {cached}",
			"window.tokens.requests": "{requests} 次请求",
			"window.tokens.cacheHit": "缓存命中 {rate}%",
			"window.models.text": "主要模型 {models}",
			"window.period.text": "周期 {start} → {end}（UTC）",
			"window.credits.remaining": "套餐剩余 {remaining} / {cap} 积分",
			"window.credits.title": "套餐额度（积分）",
			"window.credits.left": "剩余 {remaining}",
			"window.mcp.detail": "{name}: {usage}",
			"glm.stats.range": "近 {days} 天",
			"glm.stats.period": "本订阅周期 {start} 至 {end}",
			"glm.stats.periodPartial": "本订阅周期最近 {days} 天",
			"glm.stats.offPeakDetail": "非高峰用量 {rate}%",
			"glm.reset.label": "重置卡",
			"glm.reset.fiveHour": "5 小时卡",
			"glm.reset.week": "周卡",
			"glm.reset.count": "{type} ×{count}",
			"glm.reset.expires": "{date} 到期",
			"glm.reset.title": "GLM 重置卡（可用）",
			"glm.reset.card": "{type} · {grantType} · {expireTime}（UTC+8）",
			"glm.reset.cardPlain": "{type} · {expireTime}（UTC+8）",
			"glm.reset.note": "使用后恢复该额度满额并重新计时；仅列出当前可用的卡。",
			"glm.reset.autoIn": "{time}后自动使用",
			"glm.reset.autoUsed": "已自动用 {n} 张",
			"glm.reset.autoMark": "将自动使用",
			"glm.reset.autoPolicy": "将在到期前 {lead}自动使用最早到期的一张。",
			"glm.reset.autoOff": "自动使用已关闭，可在插件设置中开启。",
			"glm.reset.autoUsedAt": "已于 {time} 自动使用{type}。",
			"glm.reset.autoFailed": "{time} 自动使用失败：{message}",
			"glm.reset.autoFailedShort": "自动使用失败",
			"glm.reset.lead.5m": "5 分钟",
			"glm.reset.lead.1h": "1 小时",
			"glm.reset.lead.6h": "6 小时",
			"glm.reset.lead.24h": "24 小时",
			"glm.reset.lead.72h": "3 天",
			"plan.monthly": "月付",
			"plan.yearly": "年付",
			"plan.renews": "下次续费 {date}",
			"window.projection.title": "按当前使用速度线性推算，仅供参考",
			"window.source.workspace": "工作区 {name}",
			"widget.stale": "缓存",
			"widget.stale.title": "正在显示上次成功读取的数据，后台刷新中（上次更新 {time}）",
			"refresh.last": "刷新 · 上次更新 {time}",
			"window.totals.text": "{requests} 次请求 · 成功率 {rate}%",
			"balance.recharge.title": "打开 OpenCode Console 充值",
			"time.soon": "即将重置",
			"time.minutes": "{n}分",
			"time.hours": "{n}小时{m}分",
			"time.days": "{n}天{m}小时",
			"time.elapsed.title": "本窗口时间进度：已流逝 {pct}%，剩余 {rest}%",
			"time.resetsAt": "重置于 {time}",
			"refresh": "刷新",
			"settings": "设置",
			"settings.title": "打开插件设置",
			"loading": "加载中…",
			"error": "错误",
			"noProviders": "未启用任何服务商。请在插件设置中启用。",
			"provider.opencode-go": "OpenCode GO",
			"provider.command-code": "Command Code",
			"provider.glm": "GLM Code Plan",
			"provider.kimi": "Kimi Code",
			"provider.minimax": "MiniMax Coding Plan",
			"region.auto": "自动识别",
			"region.zai": "国际版",
			"region.bigmodel": "国内版",
			"region.cn": "国内版",
			"region.intl": "国际版",
			"region.custom": "自定义",
			"status.ok": "正常",
			"status.exceeded": "已超限",
			"status.rate-limited": "限流中",
			"status.error": "失败",
			"status.disabled": "已禁用",
			"status.unknown": "未知",
			"rail.plain": "用量",
			"rail.all": "服务商用量：{summary}",
			"rail.error": "{provider}： 读取失败",
			"rail.title": "{provider} · {pct}%",
			"rail.title.account": "{provider} · {account} · {pct}%",
			"widget.brand": "服务商用量",
			"widget.current": "当前",
			"widget.current.title": "当前使用：{provider}/{model}（最近一次前台请求）",
			"widget.inuse": "使用中",
			"widget.inuse.title": "{n} 个会话正在使用：{routes}",
			"widget.account.title": "当前账号：{name}",
			"widget.fallback": "内置",
			"widget.fallback.title": "实际来源：{source}；请求来源：{requested}；回退原因：{reason}{message}",
			"widget.partial.title": "部分接口失败：{error}",
			"widget.region.title": "{provider} 版本：{region}（{base}）",
			"peak.now": "高峰中",
			"peak.off": "非高峰",
			"peak.ends": "距高峰结束 {time}",
			"peak.starts": "距高峰开始 {time}",
			"peak.glm.window": "高峰时段 · 工作日 14:00–18:00（UTC+8）",
			"peak.glm.title": "GLM Code Plan：{window}\n现在 {clock}（UTC+8）· {state}",
			"peak.cc.window": "DeepSeek 高峰 · 工作日 09:00–12:00、14:00–18:00（UTC+8）",
			"peak.cc.title": "Command Code：{window}\n现在 {clock}（UTC+8）· {state}\n高峰全价，其余时间与周末半价",
			"peak.go.window": "DeepSeek 高峰 · 工作日 09:00–12:00、14:00–18:00（UTC+8）",
			"peak.go.title": "OpenCode GO：{window}\n现在 {clock}（UTC+8）· {state}\n仅 DeepSeek V4.1 Flash / V4 Pro：高峰按低谷价 2 倍计费，额度也按 2 倍消耗；其他模型不分峰谷",
			"balance.extra": "充值余额",
			"balance.zen": "充值余额",
			"balance.short": "余额",
			"balance.none": "余额 —",
			"balance.title": "订阅外充值余额 {amount}（来源：{source}）",
			"balance.delta.title": "本轮余额变化：{from} → {to}",
			"balance.none.title": "充值余额不可用：{error}",
			"balance.setup": "配置余额",
			"balance.setup.title": "没有可用的 OpenCode 控制台 OAuth 登录，无法读取充值余额（API Key 登录不含余额，令牌过期也会如此）。点击打开设置页查看分步引导，或运行 opencode auth login 并选择 OpenCode Console 账号。",
			"balance.missing": "无充值额度",
			"balance.missing.title": "Command Code 的 credits 接口未返回购买或免费额度，因此没有充值余额可显示。",
			"balance.details.extra": "购买 {purchased} + 免费 {free}",
			"widget.noData": "暂无数据",
			"source.opencode-go": "dsh-opencode-go 当前账号",
			"source.builtin": "DSH 内置提供商",
			"reason.not-installed": "未安装 dsh-opencode-go",
			"reason.entry-disabled": "dsh-opencode-go 已禁用",
			"reason.service-unavailable": "宿主服务不可用",
			"reason.read-failed": "读取额度失败",
			"reason.invalid-response": "额度数据不合法",
			"reason.unknown": "未知原因",
			"update.available": "新版本 v{v}",
			"update.title": "点击通过 DSH 插件管理器更新到 v{v}（失败时可打开插件管理器或 npm 页面）",
			"update.confirm": "确认更新",
			"update.confirm.title": "再次点击确认更新到 v{v}；DSH 插件管理器会替换当前安装的文件",
			"update.running": "更新中…",
			"update.done": "已更新 · 刷新",
			"update.done.title": "已更新到 v{v}，刷新页面以加载新版",
			"update.restart": "重启后生效",
			"update.restart.title": "已更新到 v{v}，需要重启 DSH 才能生效",
			"update.restartChip": "重启生效",
			"update.restartLocal.title": "本地链接安装：检出目录已是 v{installed}，运行中的 DSH 仍是 v{current}。重启 DSH 后加载新代码，无需通过插件管理器更新。",
			"update.manual": "v{v} 手动更新",
			"update.manual.title": "本地链接安装（开发模式）：DSH 插件管理器无法更新它。请在检出目录拉取或切换代码后重启 DSH；npm 最新版本为 v{v}。",
			"update.unverified": "v{v} · 插件面板更新",
			"update.unverified.title": "宿主没有报告这个插件的安装来源（旧版插件宿主，或 profile 不可读），组件里的更新按钮可能失败。请在 DSH 插件面板中更新，或更新检出目录后重启 DSH；npm 最新版本为 v{v}。",
			"update.failed": "更新失败",
			"update.failed.title": "更新失败：{reason}。再次点击可打开 DSH 插件管理器继续更新",
			"update.failed.unknown": "未知原因",
			"update.failed.unavailable": "当前 DSH 没有提供插件更新接口",
			"update.failed.linked": "这个插件是从本地目录链接安装的（开发模式），无法由插件管理器更新；请在检出目录中手动更新",
			"update.failed.unmanaged": "这个插件不是当前 profile 中的第三方包，无法由插件管理器更新",
			"update.failed.self": "这个插件带有插件管理能力，不能被替换",
			"update.failed.noversion": "插件没有声明可用的版本号",
			"update.failed.timeout": "插件管理器在限定时间内没有回应；它可能仍在后台安装。稍后刷新页面，或到 DSH 插件面板确认已安装的版本",
			"update.step.checking": "正在检查新版本…",
			"update.step.removing": "正在移除旧版本…",
			"update.step.installing": "正在安装新版本…",
			"update.step.restoring": "更新失败，正在恢复旧版本…",
			"error.retry": "点击重试",
			"widget.tokens.metric": "Token：{v}",
			"widget.crashed": "用量组件出错了。",
			"error.no-subscription": "当前账号没有 OpenCode GO 订阅，暂时读不到用量。开通订阅后会自动恢复；如果不需要，可在插件设置中关闭 OpenCode GO。",

			// settings page (Plugins panel)
			"cfg.summary": "在一个侧边栏组件中查看 OpenCode GO、Command Code、GLM Code Plan、Kimi Code 与 MiniMax 的套餐用量。",
			"cfg.title": "服务商用量设置",
			"cfg.lead": "选择要显示的服务商与凭据引用。保存后立即生效，无需重启。API Key 保存在 DSH 凭据域中，不会出现在这里。",
			"cfg.providers": "服务商",
			"cfg.console.status": "充值余额",
			"cfg.console.hint": "运行 opencode auth login 登录 OpenCode 控制台，或把控制台令牌保存为 OPENCODE_CONSOLE_TOKEN 凭据，即可显示充值余额。",
			"cfg.console.apiKey": "本机 OpenCode 当前是 API Key 登录，不含控制台余额；请运行 opencode auth login 并选择 OpenCode Console 账号。",
			"cfg.console.expired": "控制台登录已过期，请重新运行 opencode auth login 后再刷新。",
			"cfg.console.guide.title": "如何显示充值余额",
			"cfg.console.guide.step1": "在终端运行以下命令，选择 OpenCode Console 账号登录：",
			"cfg.console.guide.step2": "完成后点击重新检测，插件会重读登录状态并立即刷新余额，无需重启 DSH。",
			"cfg.console.copy.command": "复制命令",
			"cfg.console.recheck": "重新检测",
			"cfg.console.rechecking": "检测中…",
			"cfg.console.copied": "已复制",
			"cfg.console.copyFailed": "复制失败，请手动复制。",
			"cfg.usage": "实时用量",
			"cfg.usage.refresh": "刷新用量",
			"cfg.usage.refreshing": "刷新中…",
			"cfg.usage.loading": "正在读取用量…",
			"cfg.usage.loadFailed": "用量读取失败：{error}",
			"cfg.usage.disabled": "已禁用，启用并保存后显示。",
			"cfg.usage.noData": "暂无数据",
			"cfg.usage.error": "读取失败：{error}",
			"cfg.usage.no-subscription": "当前账号没有 OpenCode GO 订阅，暂时读不到用量。开通订阅后会自动恢复；不需要时可在上方关闭该服务商。",
			"cfg.usage.balance": "充值余额",
			"cfg.usage.noBalance": "暂无充值余额",
			"cfg.usage.updatedAt": "更新于 {time}",
			"cfg.enabled": "启用",
			"cfg.order.hint": "拖动此处调整显示顺序",
			"cfg.move.up": "上移",
			"cfg.move.down": "下移",
			"cfg.credential": "凭据引用 （apiKeyEnv）",
			"cfg.credential.configured": "设置指定",
			"cfg.credential.route": "跟随模型线路",
			"cfg.credential.fallback": "默认顺序",
			"cfg.credential.auto": "自动（跟随模型线路）",
			"cfg.glm.region": "GLM 版本",
			"cfg.glm.region.auto": "自动识别（国际版 → 国内版）",
			"cfg.glm.region.zai": "国际版 · api.z.ai",
			"cfg.glm.region.bigmodel": "国内版 · open.bigmodel.cn",
			"cfg.glm.region.custom": "自定义接口",
			"cfg.kimi.region": "Kimi 版本",
			"cfg.kimi.region.auto": "自动识别（国内版 → 国际版）",
			"cfg.kimi.region.intl": "国际版 · api.kimi.ai",
			"cfg.kimi.region.cn": "国内版 · api.kimi.com",
			"cfg.kimi.region.custom": "自定义接口",
			"cfg.minimax.region": "MiniMax 版本",
			"cfg.minimax.region.auto": "自动识别（国际版 → 国内版）",
			"cfg.minimax.region.intl": "国际版 · api.minimax.io",
			"cfg.minimax.region.cn": "国内版 · api.minimaxi.com",
			"cfg.minimax.region.custom": "自定义接口",
			"cfg.glm.autoRedeem": "到期前自动使用重置卡",
			"cfg.glm.autoRedeemHint": "用卡不可撤销：卡进入提前期后，每次检查最多用掉最早到期的一张。DSH 需保持运行并联网。",
			"cfg.invite": "推广链接",
			"cfg.invite.copy": "复制",
			"cfg.invite.copied": "已复制",
			"cfg.invite.copyFailed": "复制失败，请手动选中链接复制。",
			"cfg.status.configured": "已配置",
			"cfg.status.notConfigured": "未配置",
			"cfg.status.enabled": "已启用",
			"cfg.status.disabled": "已禁用",
			"cfg.status.account": "账号",
			"cfg.status.region": "GLM 版本",
			"cfg.loading": "正在加载设置…",
			"cfg.save": "保存",
			"cfg.saving": "保存中…",
			"cfg.reload": "重新加载",
			"cfg.reloading": "加载中…",
			"cfg.reloaded": "已重新加载。",
			"cfg.retry": "重试",
			"cfg.saved": "已保存，设置已更新。",
			"cfg.noChanges": "没有需要保存的更改。",
			"cfg.unsaved": "未保存",
			"cfg.conflict": "保存冲突：设置已被其他会话修改，请点击「重新加载」后再保存。",
			"cfg.saveFailed": "保存失败：{error}",
			"cfg.loadFailed": "加载设置失败：{error}",
			"cfg.unsupported": "宿主未提供设置描述符 （503）。请确认插件以 profile 条目安装，且 schemastery 版本 ≥ 3.18.4。",
			"cfg.failover.title": "自动切换",
			"cfg.failover.enabled": "启用",
			"cfg.failover.lead": "默认开启，无需任何设置。订阅窗口用尽或凭据失效时，自动切换到另一个可用服务商的相近模型；候选在每次请求开始时确定，不会中途反复变化。",
			"cfg.failover.autoBadge": "已开启",
			"cfg.failover.offBadge": "已关闭",
			"cfg.failover.turnOff": "关闭自动切换",
			"cfg.failover.turnOn": "开启自动切换",
			"cfg.failover.toggling": "正在保存…",
			"cfg.failover.disabledHint": "自动切换已关闭。所有请求都会留在「模型」页选择的模型上；订阅窗口用尽时只会报错，不会换服务商。用量与健康信息仍然可用。",
			"cfg.failover.enabledDone": "已开启自动切换。",
			"cfg.failover.disabledDone": "已关闭自动切换。",
			"cfg.failover.currentNow": "当前使用：{to}",
			"cfg.failover.currentManyNow": "{n} 个会话正在使用：{routes}",
			"cfg.failover.activeNow": "有会话正在使用备用路由：{to}",
			"cfg.failover.activeManyNow": "{n} 个会话正在使用备用路由：{routes}",
			"cfg.failover.reason.quota": "配额用尽",
			"cfg.failover.reason.auth": "凭据失效",
			"cfg.failover.reason.balance": "余额策略",
			"cfg.failover.reason.proactive": "用量达到阈值",
			"cfg.failover.reason.recovered": "已恢复",
			"cfg.failover.reason.exhausted": "所有候选均不可用",
			"cfg.failover.reason.rate-limit": "限流",
			"cfg.failover.reason.server": "服务端错误",
			"cfg.failover.reason.model-backend-error": "模型后端暂不可用",
			"cfg.failover.reason.timeout": "超时",
			"cfg.failover.reason.transport": "网络中断",
			"cfg.failover.reason.empty-response": "空响应",
			"cfg.failover.reason.context-window-exceeded": "上下文超限",
			"cfg.failover.reason.no-adapter": "无可用适配器",
			"cfg.failover.reason.unknown-model": "未知模型",
			"cfg.failover.reason.invalid-request": "请求无效",
			"cfg.failover.reason.unsupported-content": "内容不支持",
			"cfg.failover.reason.user": "用户更换模型",
			"cfg.failover.statusUnavailable": "暂时无法读取自动切换状态，请稍后重试；如果刚更新插件，请完全退出并重开 DSH。",
			"cfg.failover.partial": "运行中的插件版本还不支持完整状态；重启 DSH 后可查看候选与健康信息。",
			"cfg.failover.chain": "本次自动候选",
			"cfg.failover.chainEmpty": "首次请求时自动发现候选。",
			"cfg.failover.provider": "服务商",
			"cfg.failover.model": "模型",
			"cfg.failover.usage": "用量映射",
			"cfg.failover.usageHint": "可选：共享同一配额的服务商标识，例如 glm",
			"cfg.failover.remove": "移除",
			"cfg.failover.chainHint": "由插件从已安装模型目录自动选择，按与首选模型的能力接近程度排序，并避开同一服务商/共享配额；每次请求最多 4 个候选，失败后按冷却时间半开恢复。",
			"cfg.failover.switchAt": "切换阈值（用量 %）",
			"cfg.failover.maxAttempts": "每轮最多切换次数",
			"cfg.failover.balancePolicy": "订阅用尽后的余额策略",
			"cfg.failover.balance.never": "不使用余额（推荐）",
			"cfg.failover.balance.whenAllBlocked": "全部候选被阻断时才使用余额",
			"cfg.failover.proactive": "主动提前切换（用量达到阈值）",
			"cfg.failover.requireEmpty": "仅在尝试尚未产生输出时切换",
			"cfg.failover.extraUsage": "OpenCode Go 已开启 Extra Usage",
			"cfg.failover.advanced": "高级设置",
			"cfg.failover.cooldown": "配额冷却（分钟）",
			"cfg.failover.authCooldown": "凭据失效冷却（小时）",
			"cfg.failover.usageMaxAge": "用量快照有效期（分钟）",
			"cfg.failover.refreshMin": "刷新最小间隔（秒）",
			"cfg.failover.strikeReset": "连续失败计数重置（小时）",
			"cfg.failover.probeTtl": "半开探测租约（秒）",
			"cfg.failover.onCodes": "触发切换的错误码",
			"cfg.failover.onCodesHint": "逗号分隔，例如 QUOTA, ACCOUNT_QUOTA。",
			"cfg.failover.aliases": "用量服务商别名",
			"cfg.failover.addAlias": "添加别名",
			"cfg.failover.aliasesHint": "把用量接口里的服务商标识映射到健康状态键；同配额的服务商共享阻断。",
			"cfg.failover.aliasFrom": "来源",
			"cfg.failover.aliasTo": "目标",
			"cfg.failover.health": "健康状态",
			"cfg.failover.reset": "重置健康状态",
			"cfg.failover.resetting": "重置中…",
			"cfg.failover.updatedAt": "更新于 {time}",
			"cfg.failover.runtimeOff": "当前运行环境没有加载自动切换（请重启或检查插件版本）。",
			"cfg.failover.healthy": "当前没有阻断或半开探测中的服务商。",
			"cfg.failover.blockedUntil": "阻断至 {time}",
			"cfg.failover.halfOpen": "半开探测中",
			"cfg.failover.recovered": "已恢复",
			"cfg.failover.strikes": "连续失败 {n}",
			"cfg.failover.noDecision": "本次会话还没有自动切换记录。",
			"cfg.failover.lastDecision": "最近切换：{from} → {to}（{reason}）",
			"cfg.failover.lastRecovered": "最近恢复：{to}",
			"cfg.failover.lastError": "最近错误：{error}",
			"cfg.failover.resetDone": "自动切换健康状态已重置。",
			"widget.failover.blocked": "{n} 个候选被阻断",
			"widget.failover.active": "已切至 {to}",
			"widget.failover.activeMany": "{n} 个会话已切至备用路由",
			"widget.failover.recovered": "已恢复 {to}",
			"widget.failover.probing": "{halfOpen} 个候选正在探测",
			"widget.failover.ready": "{n} 个候选待命",
			"widget.failover.detail.chain": "候选链（{n} 个，按尝试顺序）",
			"widget.failover.detail.chainEmpty": "首次请求后显示候选",
			"widget.failover.detail.health": "健康状态",
			"widget.failover.detail.healthy": "所有候选均健康，无阻断或探测",
			"widget.failover.detail.active": "正在使用备用路由的会话（{n} 个）",
			"widget.failover.detail.session": "会话 {id}",
			"widget.failover.detail.usage": " · 与 {usage} 共用配额",
			"widget.failover.detail.unavailable": "状态尚未就绪，首次请求后显示",
			"cfg.revision": "revision {n}"
		};
		const en = {
			"window.rolling": "5-hour window",
			"window.five-hour": "5-hour window",
			"window.weekly": "Weekly",
			"window.monthly": "Monthly",
			"window.mcp": "MCP tools (monthly)",
			"window.token": "Token window",
			"window.other": "Other window",
						"window.five-hour.hint": "5h",
			"window.mcp.hint": "mo",
						"window.tokens.title": "Token usage",
			"unit.locale": "en",
			"window.calls.title": "Tool calls",
			"window.usage.title": "Usage",
			"window.projection.short": "runs out ~{date}",
			"window.tokens.breakdown": "{in} in · {out} out",
			"window.tokens.breakdown.cached": "{in} in · {out} out · {cached} cached",
			"window.tokens.requests": "{requests} requests",
			"window.tokens.cacheHit": "cache hit {rate}%",
			"window.models.text": "Top models {models}",
			"window.period.text": "Period {start} → {end} (UTC)",
			"window.credits.remaining": "Plan credits left {remaining} / {cap}",
			"window.credits.title": "Plan credits",
			"window.credits.left": "{remaining} left",
			"window.mcp.detail": "{name}: {usage}",
			"glm.stats.range": "Last {days} days",
			"glm.stats.period": "Subscription period {start} → {end}",
			"glm.stats.periodPartial": "Last {days} days of this subscription period",
			"glm.stats.offPeakDetail": "off-peak usage {rate}%",
			"glm.reset.label": "reset cards",
			"glm.reset.fiveHour": "5h card",
			"glm.reset.week": "weekly card",
			"glm.reset.count": "{type} ×{count}",
			"glm.reset.expires": "expires {date}",
			"glm.reset.title": "GLM reset cards (available)",
			"glm.reset.card": "{type} · {grantType} · {expireTime} (UTC+8)",
			"glm.reset.cardPlain": "{type} · {expireTime} (UTC+8)",
			"glm.reset.note": "Using one restores that allowance in full and restarts its period; only cards available now are listed.",
			"glm.reset.autoIn": "auto-use in {time}",
			"glm.reset.autoUsed": "{n} used automatically",
			"glm.reset.autoMark": "will be used automatically",
			"glm.reset.autoPolicy": "The card that expires first is used automatically {lead} before it expires.",
			"glm.reset.autoOff": "Automatic use is off; turn it on in the plugin settings.",
			"glm.reset.autoUsedAt": "{time}: {type} used automatically.",
			"glm.reset.autoFailed": "{time}: automatic use failed: {message}",
			"glm.reset.autoFailedShort": "automatic use failed",
			"glm.reset.lead.5m": "5 minutes",
			"glm.reset.lead.1h": "1 hour",
			"glm.reset.lead.6h": "6 hours",
			"glm.reset.lead.24h": "24 hours",
			"glm.reset.lead.72h": "3 days",
			"plan.monthly": "monthly",
			"plan.yearly": "yearly",
			"plan.renews": "renews {date}",
			"window.projection.title": "Linear projection from the current burn rate; rough estimate",
			"window.source.workspace": "Workspace {name}",
			"widget.stale": "Cached",
			"widget.stale.title": "Showing the last successful read while refreshing (last update {time})",
			"refresh.last": "Refresh · last update {time}",
			"window.totals.text": "{requests} requests · {rate}% success",
			"balance.recharge.title": "Open the OpenCode Console to top up",
			"time.soon": "resets soon",
			"time.minutes": "{n}m",
			"time.hours": "{n}h{m}m",
			"time.days": "{n}d{m}h",
			"time.elapsed.title": "Window time: {pct}% elapsed, {rest}% left",
			"time.resetsAt": "resets at {time}",
			"refresh": "Refresh",
			"settings": "Settings",
			"settings.title": "Open plugin settings",
			"loading": "Loading…",
			"error": "Error",
			"noProviders": "No providers are enabled. Enable one in the plugin settings.",
			"provider.opencode-go": "OpenCode GO",
			"provider.command-code": "Command Code",
			"provider.glm": "GLM Code Plan",
			"provider.kimi": "Kimi Code",
			"provider.minimax": "MiniMax Coding Plan",
			"region.auto": "auto-detect",
			"region.zai": "International",
			"region.bigmodel": "China",
			"region.cn": "China",
			"region.intl": "International",
			"region.custom": "Custom",
			"status.ok": "ok",
			"status.exceeded": "exceeded",
			"status.rate-limited": "rate-limited",
			"status.error": "failed",
			"status.disabled": "disabled",
			"status.unknown": "unknown",
			"rail.plain": "Usage",
			"rail.all": "Provider usage: {summary}",
			"rail.error": "{provider}: read failed",
			"rail.title": "{provider} · {pct}%",
			"rail.title.account": "{provider} · {account} · {pct}%",
			"widget.brand": "Provider usage",
			"widget.current": "Current",
			"widget.current.title": "Current: {provider}/{model} (latest foreground request)",
			"widget.inuse": "In use",
			"widget.inuse.title": "{n} conversations are using: {routes}",
			"widget.account.title": "Active account: {name}",
			"widget.fallback": "Built-in",
			"widget.fallback.title": "Effective source: {source}; requested: {requested}; fallback reason: {reason}{message}",
			"widget.partial.title": "Some endpoints failed: {error}",
			"widget.region.title": "{provider} version: {region} ({base})",
			"peak.now": "Peak",
			"peak.off": "Off-peak",
			"peak.ends": "peak ends in {time}",
			"peak.starts": "peak starts in {time}",
			"peak.glm.window": "Peak hours · Mon–Fri 14:00–18:00 (UTC+8)",
			"peak.glm.title": "GLM Code Plan: {window}\nNow {clock} (UTC+8) · {state}",
			"peak.cc.window": "DeepSeek peak · Mon–Fri 09:00–12:00, 14:00–18:00 (UTC+8)",
			"peak.cc.title": "Command Code: {window}\nNow {clock} (UTC+8) · {state}\nFull price at peak; half price off-peak and all weekend",
			"peak.go.window": "DeepSeek peak · Mon–Fri 09:00–12:00, 14:00–18:00 (UTC+8)",
			"peak.go.title": "OpenCode GO: {window}\nNow {clock} (UTC+8) · {state}\nDeepSeek V4.1 Flash / V4 Pro only: peak bills at twice the off-peak price and drains the allowance twice as fast; other models are flat",
			"balance.extra": "Top-up",
			"balance.zen": "Top-up",
			"balance.short": "Bal.",
			"balance.none": "Balance —",
			"balance.title": "Top-up balance {amount} (source: {source})",
			"balance.delta.title": "Balance change this turn: {from} → {to}",
			"balance.none.title": "Top-up balance unavailable: {error}",
			"balance.setup": "Set up",
			"balance.setup.title": "No usable OpenCode console OAuth login, so the top-up balance cannot be read (API-key logins carry no balance, and expired sessions fail too). Click to open the plugin settings for the step-by-step guide, or run opencode auth login and choose the OpenCode Console account.",
			"balance.missing": "No top-up",
			"balance.missing.title": "Command Code's credits response carried no purchased or free credits, so there is no top-up balance to show.",
			"balance.details.extra": "purchased {purchased} + free {free}",
			"widget.noData": "No data",
			"source.opencode-go": "dsh-opencode-go current account",
			"source.builtin": "DSH built-in provider",
			"reason.not-installed": "dsh-opencode-go not installed",
			"reason.entry-disabled": "dsh-opencode-go disabled",
			"reason.service-unavailable": "host service unavailable",
			"reason.read-failed": "quota read failed",
			"reason.invalid-response": "invalid quota response",
			"reason.unknown": "unknown reason",
			"update.available": "v{v} available",
			"update.title": "Click to update to v{v} through DSH's plugin manager (falls back to its Plugins panel or the npm page)",
			"update.confirm": "Confirm update",
			"update.confirm.title": "Click again to update to v{v}; DSH's plugin manager replaces the installed files",
			"update.running": "Updating…",
			"update.done": "Updated · reload",
			"update.done.title": "Updated to v{v}; reload the page to load the new version",
			"update.restart": "Restart to apply",
			"update.restart.title": "Updated to v{v}; restart DSH for it to take effect",
			"update.restartChip": "Restart to apply",
			"update.restartLocal.title": "Local link install: the checkout is at v{installed} while DSH is running v{current}. Restart DSH to load the new code; the plugin manager is not involved.",
			"update.manual": "v{v} · manual update",
			"update.manual.title": "Local link install (development mode): DSH's plugin manager cannot update it. Update the checkout, then restart DSH. npm has v{v}.",
			"update.unverified": "v{v} · update in Plugins",
			"update.unverified.title": "The host did not report how this copy was installed (older plugin host, or an unreadable profile), so the in-widget update button may fail. Update it from DSH's Plugins panel, or update the checkout and restart DSH. npm has v{v}.",
			"update.failed": "Update failed",
			"update.failed.title": "Update failed: {reason}. Click again to open DSH's plugin manager and finish there",
			"update.failed.unknown": "unknown reason",
			"update.failed.unavailable": "this DSH build exposes no plugin update API",
			"update.failed.linked": "this copy is linked from a local checkout (development mode), so the plugin manager cannot update it; update the checkout manually",
			"update.failed.unmanaged": "this plugin is not a third-party package of the current profile, so the plugin manager cannot update it",
			"update.failed.self": "this plugin carries plugin management and cannot be replaced",
			"update.failed.noversion": "the plugin declares no usable version",
			"update.failed.timeout": "the plugin manager did not answer in time; it may still be installing in the background. Reload the page later, or check the installed version in DSH's Plugins panel",
			"update.step.checking": "Checking for a new version…",
			"update.step.removing": "Removing the old version…",
			"update.step.installing": "Installing the new version…",
			"update.step.restoring": "The update failed; restoring the old version…",
			"error.retry": "Click to retry",
			"widget.tokens.metric": "Token: {v}",
			"widget.crashed": "The usage widget hit an error.",
			"error.no-subscription": "This account has no OpenCode GO subscription, so usage can't be read yet. It will come back once the subscription is active — or turn OpenCode GO off in the plugin settings if you don't need it.",

			// settings page (Plugins panel)
			"cfg.summary": "OpenCode GO, Command Code, GLM Code Plan, Kimi Code and MiniMax plan usage in one sidebar widget.",
			"cfg.title": "Provider usage settings",
			"cfg.lead": "Choose which providers to show and their credential refs. Changes apply immediately; no restart needed. API keys stay in the DSH credentials domain and are never shown here.",
			"cfg.providers": "Providers",
			"cfg.console.status": "Top-up balance",
			"cfg.console.hint": "Run opencode auth login to sign in to the OpenCode console, or store the console token as the OPENCODE_CONSOLE_TOKEN credential, to show the top-up balance.",
			"cfg.console.apiKey": "The local OpenCode login is an API key, which carries no console balance; run opencode auth login and choose the OpenCode Console account.",
			"cfg.console.expired": "The console sign-in expired; run opencode auth login again and refresh.",
			"cfg.console.guide.title": "How to show the top-up balance",
			"cfg.console.guide.step1": "Run this command in a terminal and choose the OpenCode Console account:",
			"cfg.console.guide.step2": "When done, click Re-check — the plugin re-reads the sign-in state and refreshes the balance immediately; no DSH restart needed.",
			"cfg.console.copy.command": "Copy command",
			"cfg.console.recheck": "Re-check",
			"cfg.console.rechecking": "Checking…",
			"cfg.console.copied": "Copied",
			"cfg.console.copyFailed": "Copy failed; copy it manually.",
			"cfg.usage": "Live usage",
			"cfg.usage.refresh": "Refresh usage",
			"cfg.usage.refreshing": "Refreshing…",
			"cfg.usage.loading": "Loading usage…",
			"cfg.usage.loadFailed": "Failed to load usage: {error}",
			"cfg.usage.disabled": "Disabled; enable it and save to show usage.",
			"cfg.usage.noData": "No data",
			"cfg.usage.error": "read failed: {error}",
			"cfg.usage.no-subscription": "This account has no OpenCode GO subscription, so usage can't be read yet. It will come back once the subscription is active; turn the provider off above if you don't need it.",
			"cfg.usage.balance": "Top-up balance",
			"cfg.usage.noBalance": "no top-up balance",
			"cfg.usage.updatedAt": "Updated {time}",
			"cfg.enabled": "Enabled",
			"cfg.order.hint": "Drag here to reorder",
			"cfg.move.up": "Move up",
			"cfg.move.down": "Move down",
			"cfg.credential": "Credential ref (apiKeyEnv)",
			"cfg.credential.configured": "set in settings",
			"cfg.credential.route": "from model route",
			"cfg.credential.fallback": "default order",
			"cfg.credential.auto": "auto (follow the model route)",
			"cfg.glm.region": "GLM version",
			"cfg.glm.region.auto": "Auto (international → China)",
			"cfg.glm.region.zai": "International · api.z.ai",
			"cfg.glm.region.bigmodel": "China · open.bigmodel.cn",
			"cfg.glm.region.custom": "Custom endpoint",
			"cfg.kimi.region": "Kimi version",
			"cfg.kimi.region.auto": "Auto (China → international)",
			"cfg.kimi.region.intl": "International · api.kimi.ai",
			"cfg.kimi.region.cn": "China · api.kimi.com",
			"cfg.kimi.region.custom": "Custom endpoint",
			"cfg.minimax.region": "MiniMax version",
			"cfg.minimax.region.auto": "Auto (international → China)",
			"cfg.minimax.region.intl": "International · api.minimax.io",
			"cfg.minimax.region.cn": "China · api.minimaxi.com",
			"cfg.minimax.region.custom": "Custom endpoint",
			"cfg.glm.autoRedeem": "Use reset cards before they expire",
			"cfg.glm.autoRedeemHint": "Using a card cannot be undone: once a card enters its lead, at most one — the earliest to expire — is used per check. DSH must stay running and online.",
			"cfg.invite": "Referral link",
			"cfg.invite.copy": "Copy",
			"cfg.invite.copied": "Copied",
			"cfg.invite.copyFailed": "Copy failed; select the link and copy it manually.",
			"cfg.status.configured": "configured",
			"cfg.status.notConfigured": "not configured",
			"cfg.status.enabled": "enabled",
			"cfg.status.disabled": "disabled",
			"cfg.status.account": "Account",
			"cfg.status.region": "GLM version",
			"cfg.loading": "Loading settings…",
			"cfg.save": "Save",
			"cfg.saving": "Saving…",
			"cfg.reload": "Reload",
			"cfg.reloading": "Loading…",
			"cfg.reloaded": "Reloaded.",
			"cfg.retry": "Retry",
			"cfg.saved": "Saved — settings updated.",
			"cfg.noChanges": "Nothing to save.",
			"cfg.unsaved": "unsaved",
			"cfg.conflict": "Save conflict: the settings were changed by another session. Click Reload, then save again.",
			"cfg.saveFailed": "Save failed: {error}",
			"cfg.loadFailed": "Failed to load settings: {error}",
			"cfg.unsupported": "The host exposes no settings descriptor (503). Make sure the plugin is installed as a profile entry and schemastery is ≥ 3.18.4.",
			"cfg.failover.title": "Automatic failover",
			"cfg.failover.enabled": "Enabled",
			"cfg.failover.lead": "On by default with nothing to configure. When a subscription window runs out or credentials fail, switch to a similar model on another usable provider. The candidates are frozen at the start of each request.",
			"cfg.failover.autoBadge": "On",
			"cfg.failover.offBadge": "Off",
			"cfg.failover.turnOff": "Turn off failover",
			"cfg.failover.turnOn": "Turn on failover",
			"cfg.failover.toggling": "Saving…",
			"cfg.failover.disabledHint": "Automatic failover is off. Every request stays on the model selected in Models; an exhausted subscription shows its error instead of switching providers. Usage and health stay visible.",
			"cfg.failover.enabledDone": "Automatic failover is on.",
			"cfg.failover.disabledDone": "Automatic failover is off.",
			"cfg.failover.currentNow": "Current: {to}",
			"cfg.failover.currentManyNow": "{n} conversations in use: {routes}",
			"cfg.failover.activeNow": "A session is using a fallback route: {to}",
			"cfg.failover.activeManyNow": "{n} conversations are using fallback routes: {routes}",
			"cfg.failover.reason.quota": "quota exhausted",
			"cfg.failover.reason.auth": "invalid credentials",
			"cfg.failover.reason.balance": "balance policy",
			"cfg.failover.reason.proactive": "usage threshold",
			"cfg.failover.reason.recovered": "recovered",
			"cfg.failover.reason.exhausted": "every candidate blocked",
			"cfg.failover.reason.rate-limit": "rate limited",
			"cfg.failover.reason.server": "server error",
			"cfg.failover.reason.model-backend-error": "model backend unavailable",
			"cfg.failover.reason.timeout": "timeout",
			"cfg.failover.reason.transport": "transport error",
			"cfg.failover.reason.empty-response": "empty response",
			"cfg.failover.reason.context-window-exceeded": "context overflow",
			"cfg.failover.reason.no-adapter": "no adapter",
			"cfg.failover.reason.unknown-model": "unknown model",
			"cfg.failover.reason.invalid-request": "invalid request",
			"cfg.failover.reason.unsupported-content": "unsupported content",
			"cfg.failover.reason.user": "user changed model",
			"cfg.failover.statusUnavailable": "Could not read failover status. Try again shortly; if you just updated the plugin, fully quit and reopen DSH.",
			"cfg.failover.partial": "The running plugin does not expose full status; restart DSH to see candidates and health.",
			"cfg.failover.chain": "Automatic candidates",
			"cfg.failover.chainEmpty": "Candidates are discovered on the first request.",
			"cfg.failover.provider": "Provider",
			"cfg.failover.model": "Model",
			"cfg.failover.usage": "Usage key",
			"cfg.failover.usageHint": "Optional shared-quota provider id, for example glm",
			"cfg.failover.remove": "Remove",
			"cfg.failover.chainHint": "Chosen automatically from the installed model catalog by closeness to the primary model, avoiding the same provider or shared quota. At most 4 candidates per request; blocked candidates recover on a cooldown.",
			"cfg.failover.switchAt": "Switch threshold (usage %)",
			"cfg.failover.maxAttempts": "Max switches per turn",
			"cfg.failover.balancePolicy": "Balance policy after subscriptions",
			"cfg.failover.balance.never": "Never use balance (recommended)",
			"cfg.failover.balance.whenAllBlocked": "Use balance only when every candidate is blocked",
			"cfg.failover.proactive": "Switch proactively at the threshold",
			"cfg.failover.requireEmpty": "Switch only before the attempt produced output",
			"cfg.failover.extraUsage": "OpenCode Go Extra Usage is enabled",
			"cfg.failover.advanced": "Advanced",
			"cfg.failover.cooldown": "Quota cooldown (minutes)",
			"cfg.failover.authCooldown": "Invalid-credential cooldown (hours)",
			"cfg.failover.usageMaxAge": "Usage snapshot TTL (minutes)",
			"cfg.failover.refreshMin": "Minimum refresh interval (seconds)",
			"cfg.failover.strikeReset": "Failure strike reset (hours)",
			"cfg.failover.probeTtl": "Half-open probe lease (seconds)",
			"cfg.failover.onCodes": "Error codes that trigger a switch",
			"cfg.failover.onCodesHint": "Comma separated, for example QUOTA, ACCOUNT_QUOTA.",
			"cfg.failover.aliases": "Usage provider aliases",
			"cfg.failover.addAlias": "Add alias",
			"cfg.failover.aliasesHint": "Map a usage-API provider id onto a health key; providers sharing a quota share the block.",
			"cfg.failover.aliasFrom": "From",
			"cfg.failover.aliasTo": "To",
			"cfg.failover.health": "Health",
			"cfg.failover.reset": "Reset health",
			"cfg.failover.resetting": "Resetting…",
			"cfg.failover.updatedAt": "updated {time}",
			"cfg.failover.runtimeOff": "This runtime did not load failover (restart or check the plugin version).",
			"cfg.failover.healthy": "No provider is blocked or half-open right now.",
			"cfg.failover.blockedUntil": "blocked until {time}",
			"cfg.failover.halfOpen": "half-open probe",
			"cfg.failover.recovered": "recovered",
			"cfg.failover.strikes": "{n} consecutive failures",
			"cfg.failover.noDecision": "No automatic switch in this session yet.",
			"cfg.failover.lastDecision": "Last switch: {from} → {to} ({reason})",
			"cfg.failover.lastRecovered": "Last recovery: {to}",
			"cfg.failover.lastError": "Last error: {error}",
			"cfg.failover.resetDone": "Failover health reset.",
			"widget.failover.blocked": "Failover: {n} candidates blocked",
			"widget.failover.active": "Failover: switched to {to}",
			"widget.failover.activeMany": "Failover: {n} conversations on fallbacks",
			"widget.failover.recovered": "Failover: recovered {to}",
			"widget.failover.probing": "Failover: probing {halfOpen} candidates",
			"widget.failover.ready": "Failover: {n} candidates ready",
			"widget.failover.detail.chain": "Candidate chain ({n}, in attempt order)",
			"widget.failover.detail.chainEmpty": "Candidates appear after the first request",
			"widget.failover.detail.health": "Health",
			"widget.failover.detail.healthy": "All candidates are healthy; none blocked or probing",
			"widget.failover.detail.active": "Conversations using a fallback ({n})",
			"widget.failover.detail.session": "session {id}",
			"widget.failover.detail.usage": " · shares quota with {usage}",
			"widget.failover.detail.unavailable": "Status is not ready yet; it appears after the first request",
			"cfg.revision": "revision {n}"
		};
		// ── data helpers ──────────────────────────────────────────────────

		/** Fraction of the window ALREADY elapsed, derived from its reset time. */
		function timeElapsedFraction(resetsAt, windowMs) {
			if (!resetsAt || !windowMs) return null;
			const reset = new Date(resetsAt).getTime();
			if (!Number.isFinite(reset)) return null;
			const elapsed = (windowMs - (reset - Date.now())) / windowMs;
			return Math.max(0, Math.min(1, elapsed));
		}

		/** Span text of a duration: minutes, then hours + minutes, then days + hours. */
		function spanText(ms, t) {
			const mins = Math.floor(ms / 60000);
			if (mins < 60) return t("time.minutes", { n: mins });
			const hours = Math.floor(mins / 60);
			if (hours < 24) return t("time.hours", { n: hours, m: mins % 60 });
			return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
		}

		/** Short human relative time until `iso`, localized. */
		function timeUntil(iso, t) {
			const target = new Date(iso).getTime();
			if (!Number.isFinite(target)) return "";
			const diff = target - Date.now();
			// A minute or less (including an already-past reset) reads as "resets
			// soon": "0m" would look like a broken countdown.
			if (diff < 60_000) return t("time.soon");
			return spanText(diff, t);
		}

		/**
		 * Countdown until a reset card is spent automatically. It never borrows
		 * the windows' "resets soon": a card inside its last minute is still a
		 * card about to be spent, so it reads as one minute.
		 */
		function cardCountdown(expireAt, t) {
			if (typeof expireAt !== "number" || !Number.isFinite(expireAt)) return "";
			return spanText(Math.max(60_000, expireAt - Date.now()), t);
		}

		/**
		 * Right-hand text of one quota row. A window that ran out still has a
		 * countdown worth showing, so the remaining time wins over the status
		 * label; that label moves into the hover title (`timeSlotTitle`)
		 * instead. The label only fills the slot when the vendor sent no reset
		 * time.
		 */
		function timeSlotText(t, window) {
			const countdown = window.resetsAt ? timeUntil(window.resetsAt, t) : "";
			if (countdown !== "") return countdown;
			if (typeof window.status === "string" && window.status !== "" && window.status !== "ok") {
				return statusText(t, window.status);
			}
			return window.hintKey ? t(window.hintKey) : "";
		}

		/** Hover title: the absolute reset time plus the state the slot no longer shows. */
		function timeSlotTitle(t, window) {
			const parts = [];
			if (window.resetsAt) {
				const at = new Date(window.resetsAt).getTime();
				if (Number.isFinite(at)) parts.push(t("time.resetsAt", { time: new Date(at).toLocaleString() }));
			}
			if (typeof window.status === "string" && window.status !== "" && window.status !== "ok") {
				parts.push(statusText(t, window.status));
			}
			return parts.length === 0 ? undefined : parts.join(" · ");
		}

		/**
		 * The projected exhaustion date for a window ("" when there is none).
		 * OpenCode GO ships per-window projections (`meta.projections`);
		 * Command Code's legacy single monthly projection is still honored.
		 */
		function windowProjectionText(t, window, meta) {
			if (!meta || typeof meta !== "object") return "";
			const perWindow = meta.projections && typeof meta.projections === "object"
				? meta.projections[window.key]
				: null;
			const legacy = window.key === "monthly" && meta.projection && typeof meta.projection === "object"
				? meta.projection
				: null;
			const projection = perWindow ?? legacy;
			const days = projection && typeof projection.runsOutInDays === "number" && Number.isFinite(projection.runsOutInDays)
				? projection.runsOutInDays
				: null;
			if (days === null || days <= 0) return "";
			const when = new Date(Date.now() + days * 864e5);
			return t("window.projection.short", { date: when.toLocaleDateString() });
		}

		/** UTC date (`YYYY-MM-DD`) from an ISO timestamp; "" when invalid. */
		function periodDay(value) {
			if (typeof value !== "string") return "";
			const at = Date.parse(value);
			return Number.isFinite(at) ? new Date(at).toISOString().slice(0, 10) : "";
		}

		/**
		 * Credit amount with enough precision for small fractional usage
		 * (Command Code's 5-hour window can sit at 0.012 credits, which the
		 * token formatter would round to "0").
		 */
		function formatCreditValue(value) {
			if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
			if (value === 0) return "0";
			if (value >= 1000) return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
			if (value >= 10) return String(Math.round(value * 10) / 10);
			if (value >= 1) return String(Math.round(value * 100) / 100);
			return String(Math.round(value * 1000) / 1000);
		}

		/**
		 * Top two models as "model share%" entries. The label goes on the first
		 * line and further models get their own line, so a narrow popover never
		 * splits "GLM-5.3-Flash 33.5%" across two lines.
		 */
		function modelsSummaryText(t, models) {
			const list = Array.isArray(models) ? models : [];
			const parts = [];
			for (const entry of list.slice(0, 2)) {
				if (!entry || typeof entry.model !== "string" || entry.model === "") continue;
				const share = Number.isFinite(entry.share) ? formatPercent(entry.share) + "%" : "";
				parts.push(share === "" ? entry.model : entry.model + " " + share);
			}
			if (parts.length === 0) return "";
			return t("window.models.text", { models: parts[0] })
				+ (parts.length > 1 ? "\n" + parts.slice(1).join("\n") : "");
		}

		/**
		 * The token span's hover title: metric name plus the full count, and on
		 * the monthly row the billing period, source workspace, in/out/cache
		 * split, cache hit rate, top models, remaining plan credits and request
		 * totals — each only when its provider reports it.
		 */
		function monthlyTokensTitle(t, window, meta, tokensText) {
			let title = t("window.tokens.title") + ": " + tokensText;
			if (window.key !== "monthly" || !meta || typeof meta !== "object") return title;
			const units = unitLocaleOf(t);
			const period = meta.period && typeof meta.period === "object" ? meta.period : null;
			const periodStart = period === null ? "" : periodDay(period.start);
			const periodEnd = period === null ? "" : periodDay(period.end);
			if (periodStart !== "" && periodEnd !== "") {
				title += "\n" + t("window.period.text", { start: periodStart, end: periodEnd });
			}
			const workspace = meta.opencodeUsage && typeof meta.opencodeUsage === "object"
				&& typeof meta.opencodeUsage.orgName === "string"
				? meta.opencodeUsage.orgName.trim()
				: "";
			if (workspace !== "") title += "\n" + t("window.source.workspace", { name: workspace });
			const totals = meta.totals && typeof meta.totals === "object" ? meta.totals : null;
			if (totals !== null) {
				if (Number.isFinite(totals.tokensIn) && Number.isFinite(totals.tokensOut)) {
					const cached = Number.isFinite(totals.tokensCached) && totals.tokensCached > 0
						? formatCompact(totals.tokensCached, units)
						: "";
					title += "\n" + t(cached === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
						in: formatCompact(totals.tokensIn, units),
						out: formatCompact(totals.tokensOut, units),
						...(cached === "" ? {} : { cached })
					});
				}
				if (Number.isFinite(totals.cacheHitRate)) {
					title += "\n" + t("window.tokens.cacheHit", { rate: formatPercent(totals.cacheHitRate) });
				}
				const models = modelsSummaryText(t, meta.models);
				if (models !== "") title += "\n" + models;
				const monthly = meta.monthly && typeof meta.monthly === "object" ? meta.monthly : null;
				const remaining = monthly !== null && Number.isFinite(monthly.remaining) ? formatCreditValue(monthly.remaining) : "";
				const cap = monthly !== null && Number.isFinite(monthly.cap) ? formatCreditValue(monthly.cap) : "";
				if (remaining !== "" && cap !== "") {
					title += "\n" + t("window.credits.remaining", { remaining, cap });
				}
				if (Number.isFinite(totals.requests)) {
					if (Number.isFinite(totals.successRate)) {
						title += "\n" + t("window.totals.text", { requests: formatCompact(totals.requests, units), rate: formatPercent(totals.successRate) });
					} else {
						title += "\n" + t("window.tokens.requests", { requests: formatCompact(totals.requests, units) });
					}
				}
			}
			return title;
		}

		/**
		 * The non-token metric's hover title: the used/cap pair, plus the
		 * absolute remainder for credit windows and GLM's per-tool MCP split.
		 */
		function usageMetricTitle(t, window, usageText) {
			if (usageText === "") return "";
			const base = t(window.unit === "credits" ? "window.credits.title" : window.key === "mcp" ? "window.calls.title" : "window.usage.title") + ": " + usageText;
			const extras = [];
			if (window.unit === "credits" && Number.isFinite(window.remaining)) {
				extras.push(t("window.credits.left", { remaining: formatCreditValue(window.remaining) }));
			}
			if (Array.isArray(window.details)) {
				for (const entry of window.details.slice(0, 4)) {
					if (!entry || typeof entry.name !== "string" || entry.name === "") continue;
					extras.push(t("window.mcp.detail", {
						name: entry.name,
						usage: formatCompact(entry.usage, unitLocaleOf(t))
					}));
				}
			}
			return extras.length === 0 ? base : base + "\n" + extras.join("\n");
		}

		/**
		 * GLM's usage summary: the visible line is only the total token count,
		 * worded like the monthly token rows of the other cards. The instant
		 * popover carries the subscription-period range, the input/output/cache
		 * split, the cache hit rate, the off-peak share and the top models.
		 */
		function glmStatsLine(t, meta) {
			const usage = meta && typeof meta === "object" && meta.usage && typeof meta.usage === "object" ? meta.usage : null;
			if (usage === null) return null;
			const days = Number.isFinite(usage.rangeDays) ? usage.rangeDays : 7;
			const units = unitLocaleOf(t);
			// The rate text carries the digits only: every GLM stats string below
			// appends its own "%" (a value with "%" produced "98.5%%").
			const cache = Number.isFinite(usage.cacheHitRate) ? formatPercent(usage.cacheHitRate) : "";
			const offPeak = Number.isFinite(usage.offPeakUsageRate) ? formatPercent(usage.offPeakUsageRate) : "";
			const tokenText = Number.isFinite(usage.totalTokens) && usage.totalTokens > 0
				? formatCompact(usage.totalTokens, units)
				: "";
			// The card's first layer carries the token total alone, worded exactly
			// like the monthly token metric on the other cards ("Token: 1.2B").
			// The statistics range and the cache / off-peak rates stay in the
			// popover: they are context, not the headline.
			if (tokenText === "") return null;
			// The stats cover the running subscription period; the seven-day
			// wording only survives when the subscription could not be read.
			const rangeStart = typeof usage.rangeStart === "string" ? usage.rangeStart : "";
			const rangeEnd = typeof usage.rangeEnd === "string" ? usage.rangeEnd : "";
			const partial = usage.periodPartial === true;
			const rangeText = rangeStart !== "" && rangeEnd !== ""
				? t(partial ? "glm.stats.periodPartial" : "glm.stats.period", partial ? { days } : { start: rangeStart, end: rangeEnd })
				: t("glm.stats.range", { days });
			const lines = [rangeText];
			lines.push(t("window.tokens.title") + ": " + tokenText);
			const totals = usage.totals && typeof usage.totals === "object" ? usage.totals : null;
			if (totals !== null && Number.isFinite(totals.tokensIn) && Number.isFinite(totals.tokensOut)) {
				const cached = Number.isFinite(totals.tokensCached) && totals.tokensCached > 0
					? formatCompact(totals.tokensCached, units)
					: "";
				lines.push(t(cached === "" ? "window.tokens.breakdown" : "window.tokens.breakdown.cached", {
					in: formatCompact(totals.tokensIn, units),
					out: formatCompact(totals.tokensOut, units),
					...(cached === "" ? {} : { cached })
				}));
			}
			if (cache !== "") lines.push(t("window.tokens.cacheHit", { rate: cache }));
			if (offPeak !== "") lines.push(t("glm.stats.offPeakDetail", { rate: offPeak }));
			const models = modelsSummaryText(t, usage.models);
			if (models !== "") lines.push(models);
			return react_jsx_runtime.jsx(MetricTip, {
				className: "dpu-glm-stats",
				text: lines.join("\n"),
				children: t("widget.tokens.metric", { v: tokenText })
			}, "glm-stats");
		}

		/**
		 * Bottom token summary for OpenCode GO and Command Code. GLM keeps its
		 * usage summary (glmStatsLine); the others move their monthly token
		 * total here so the window rows only carry used/cap metrics.
		 */
		function providerTokenLine(t, provider) {
			if (!provider || provider.status !== "ok" || provider.id === "glm") return null;
			const windows = Array.isArray(provider.windows) ? provider.windows.filter((window) => {
				return window && Number.isFinite(window.tokensUsed);
			}) : [];
			if (windows.length === 0) return null;
			const window = windows.find((entry) => entry.key === "monthly") ?? windows[0];
			const tokensValue = formatCompact(window.tokensUsed, unitLocaleOf(t));
			if (tokensValue === "") return null;
			return react_jsx_runtime.jsx(MetricTip, {
				className: "dpu-glm-stats",
				text: monthlyTokensTitle(t, window, provider.meta, tokensValue),
				children: t("widget.tokens.metric", { v: tokensValue })
			}, "token-stats");
		}

		/** Leads the host accepts for spending a reset card, in the order the pick list shows them. */
		const GLM_RESET_LEADS = ["5m", "1h", "6h", "24h", "72h"];

		/**
		 * GLM's reset-card line: how many five-hour and weekly quota resets are
		 * still available on the account, with each card's expiry in the
		 * popover. The adapter already drops spent/expired cards and sorts them
		 * by expiry, so this only groups them; a team plan has no personal card
		 * inventory and therefore no line.
		 *
		 * A card waiting to be spent automatically replaces the expiry date with
		 * its countdown, and the cards spent that way in the last day are counted
		 * at the end — which keeps the line for a day after the last card is gone.
		 * A recent failure keeps it too, so a card that expired while the schedule
		 * kept failing is still reported. The popover states the rule, the last use
		 * and the last failure.
		*/
		function glmResetLine(t, meta) {
			const cards = meta && typeof meta === "object" && meta.resetCards && typeof meta.resetCards === "object"
				? meta.resetCards
				: null;
			if (cards === null) return null;
			const auto = cards.auto && typeof cards.auto === "object" ? cards.auto : null;
			const read = (list) => (Array.isArray(list) ? list : []).filter((card) => card !== null
				&& typeof card === "object"
				&& typeof card.expireTime === "string" && card.expireTime.length >= 10);
			const groups = [];
			const fiveHour = read(cards.fiveHour);
			if (fiveHour.length > 0) groups.push({ label: t("glm.reset.fiveHour"), cards: fiveHour });
			const week = read(cards.week);
			if (week.length > 0) groups.push({ label: t("glm.reset.week"), cards: week });
			const used = auto !== null && auto.used && typeof auto.used === "object"
				&& typeof auto.used.count === "number" && auto.used.count > 0
				? auto.used
				: null;
			const failure = auto !== null && auto.error && typeof auto.error === "object" && typeof auto.error.message === "string"
				? auto.error
				: null;
			// A recent failure keeps the line on its own: a card that expired while
			// the schedule kept failing must not vanish without a trace.
			if (groups.length === 0 && used === null && failure === null) return null;
			// Keep the per-card lines in the same five-hour-then-weekly order as
			// the visible segments, and derive the earliest expiry across both.
			const all = [];
			for (const group of groups) {
				for (const card of group.cards) all.push({ label: group.label, card });
			}
			let earliest = null;
			for (const entry of all) {
				if (earliest === null || entry.card.expireTime < earliest) earliest = entry.card.expireTime;
			}
			// The card inside its lead is the next one spent: its countdown stands
			// where the expiry date was.
			const next = auto !== null && auto.enabled === true && auto.next && typeof auto.next === "object"
				? auto.next
				: null;
			const countdown = next === null ? "" : cardCountdown(next.expireAt, t);
			const visible = groups.map((group) => t("glm.reset.count", { type: group.label, count: group.cards.length }));
			if (countdown !== "") visible.push(t("glm.reset.autoIn", { time: countdown }));
			else if (earliest !== null) visible.push(t("glm.reset.expires", { date: earliest.slice(0, 10) }));
			if (used !== null) visible.push(t("glm.reset.autoUsed", { n: used.count }));
			if (failure !== null) visible.push(t("glm.reset.autoFailedShort"));
			const lines = [t("glm.reset.title")];
			for (const entry of all) {
				const grantType = typeof entry.card.grantType === "string" ? entry.card.grantType.trim() : "";
				const detail = grantType === ""
					? t("glm.reset.cardPlain", { type: entry.label, expireTime: entry.card.expireTime })
					: t("glm.reset.card", { type: entry.label, grantType, expireTime: entry.card.expireTime });
				lines.push(next !== null && entry.card.recordId === next.recordId ? detail + " · " + t("glm.reset.autoMark") : detail);
			}
			if (auto !== null) {
				// Only a lead this build knows is named; another version's value
				// would otherwise print its raw key.
				if (auto.enabled !== true) lines.push(t("glm.reset.autoOff"));
				else if (GLM_RESET_LEADS.indexOf(auto.before) >= 0) lines.push(t("glm.reset.autoPolicy", { lead: t("glm.reset.lead." + auto.before) }));
			}
			if (used !== null && used.last && typeof used.last === "object") {
				lines.push(t("glm.reset.autoUsedAt", {
					time: formatDateTime(used.last.at),
					type: t(used.last.kind === "week" ? "glm.reset.week" : "glm.reset.fiveHour")
				}));
			}
			if (failure !== null) {
				lines.push(t("glm.reset.autoFailed", { time: formatDateTime(failure.at), message: failure.message }));
			}
			lines.push(t("glm.reset.note"));
			return react_jsx_runtime.jsx(MetricTip, {
				className: "dpu-glm-stats",
				text: lines.join("\n"),
				children: t("glm.reset.label") + " " + visible.join(" · ")
			}, "glm-resets");
		}

		/**
		 * Plan badge tooltip: the vendor's raw plan name, enriched with the
		 * subscription product, billing cycle and next renewal when the host
		 * carries them (GLM's `/api/biz/subscription/list`).
		 */
		function planBadgeTitle(t, provider, planName) {
			const subscription = provider && provider.meta && typeof provider.meta === "object"
				&& provider.meta.subscription && typeof provider.meta.subscription === "object"
				? provider.meta.subscription
				: null;
			if (subscription === null) return planName;
			const parts = [];
			if (typeof subscription.productName === "string" && subscription.productName.trim() !== "") {
				parts.push(subscription.productName.trim());
			}
			const cycle = typeof subscription.billingCycle === "string" ? subscription.billingCycle.trim().toLowerCase() : "";
			if (cycle === "monthly") parts.push(t("plan.monthly"));
			else if (cycle === "yearly" || cycle === "annual") parts.push(t("plan.yearly"));
			else if (cycle !== "") parts.push(cycle);
			if (typeof subscription.nextRenewTime === "string" && subscription.nextRenewTime.length >= 10) {
				parts.push(t("plan.renews", { date: subscription.nextRenewTime.slice(0, 10) }));
			}
			return parts.length === 0 ? planName : parts.join(" · ");
		}

		/**
		 * The status chip that follows a window's percentage, or "" for a healthy
		 * window. Keeping it next to the percentage leaves the remaining-time
		 * slot free for the countdown.
		 */
		function windowStatusText(t, window) {
			if (typeof window.status !== "string" || window.status === "" || window.status === "ok") return "";
			return statusText(t, window.status);
		}

		/** Tone class for the status chip (exceeded reads as an error, rate-limited as a warning). */
		function windowStatusClass(status) {
			if (status === "exceeded") return "dpu-window-status dpu-status-exceeded";
			if (status === "rate-limited") return "dpu-window-status dpu-status-rate-limited";
			return "dpu-window-status";
		}

		/** Local date+time for health expiry stamps; "" when invalid. */
		function formatDateTime(value) {
			const date = new Date(value);
			if (Number.isNaN(date.getTime())) return "";
			try {
				return date.toLocaleString([], { hour12: false });
			} catch (_error) {
				return date.toISOString();
			}
		}

		/** Compact local clock "HH:MM" for the 「更新于」 stamp; "" when invalid. */
		function formatClock(ms) {
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
			try {
				return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
			} catch (_error) {
				return "";
			}
		}

		// ── peak hours (GLM, Command Code/DeepSeek, OpenCode GO/DeepSeek) ─
		//
		// These vendors schedule their weekdays in Beijing time, so the clock is a
		// fixed +8h shift rather than the host's local zone or Intl data: the same
		// card then agrees with the vendor's page on every machine. GLM counts one
		// peak window per workday; Command Code passes DeepSeek's two windows on
		// (half price outside them, including the whole weekend), and OpenCode GO
		// takes the same two windows for its DeepSeek models (off-peak price is the
		// listed one, peak doubles it). The quota APIs report single percentages
		// with no peak split, so these hints never alter the numbers — they only
		// say which hours the vendor treats as peak.
		const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
		const GLM_PEAK_WINDOWS = [[14 * 60, 18 * 60]];
		const COMMAND_CODE_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];
		// OpenCode GO only prices DeepSeek on this schedule (V4.1 Flash and V4 Pro
		// carry the catalog's ×2 multiplier); every other Go model is flat.
		const OPENCODE_GO_PEAK_WINDOWS = [[9 * 60, 12 * 60], [14 * 60, 18 * 60]];

		/** True when a weekday index (Sunday = 0, may exceed 6) is Monday–Friday. */
		function isWorkday(index) {
			const day = ((index % 7) + 7) % 7;
			return day >= 1 && day <= 5;
		}

		/**
		 * The peak state at `nowMs` plus how long until the next state change.
		 * `windows` are [start, end) minute ranges of the Beijing day; every
		 * schedule starts and ends on a weekday, so the UTC and Beijing weekdays
		 * agree for all peak instants.
		 * @param {number} nowMs
		 * @param {number[][]} windows
		 * @returns {{ peak: boolean, untilNextChangeMs: number }}
		 */
		function peakState(nowMs, windows) {
			const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
			const beijing = new Date(at + BEIJING_OFFSET_MS);
			const weekday = beijing.getUTCDay(); // 0 = Sunday
			const minuteOfDay = beijing.getUTCHours() * 60 + beijing.getUTCMinutes() + beijing.getUTCSeconds() / 60;
			if (isWorkday(weekday)) {
				for (const [start, end] of windows) {
					if (minuteOfDay >= start && minuteOfDay < end) {
						return { peak: true, untilNextChangeMs: Math.max(0, (end - minuteOfDay) * 60000) };
					}
				}
			}
			// The nearest window start: later today, or on the next workday.
			let untilMin = Infinity;
			for (let daysAhead = 0; daysAhead <= 7; daysAhead += 1) {
				if (!isWorkday(weekday + daysAhead)) continue;
				for (const [start] of windows) {
					const delta = daysAhead * 1440 + start - minuteOfDay;
					if (delta > 0 && delta < untilMin) untilMin = delta;
				}
			}
			return { peak: false, untilNextChangeMs: Math.max(0, (Number.isFinite(untilMin) ? untilMin : 0) * 60000) };
		}

		/** The GLM Code Plan peak state (workdays 14:00–18:00 Beijing). */
		function glmPeakInfo(nowMs) {
			return peakState(nowMs, GLM_PEAK_WINDOWS);
		}

		/** The Command Code DeepSeek peak state (workdays 09:00–12:00 and 14:00–18:00 Beijing). */
		function commandCodePeakInfo(nowMs) {
			return peakState(nowMs, COMMAND_CODE_PEAK_WINDOWS);
		}

		/** The OpenCode GO DeepSeek peak state (workdays 09:00–12:00 and 14:00–18:00 Beijing). */
		function opencodeGoPeakInfo(nowMs) {
			return peakState(nowMs, OPENCODE_GO_PEAK_WINDOWS);
		}

		/** "HH:MM" on the Beijing clock, whatever the host's local zone is. */
		function beijingClock(nowMs) {
			const at = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
			const beijing = new Date(at + BEIJING_OFFSET_MS);
			const pad = (value) => String(value).padStart(2, "0");
			return pad(beijing.getUTCHours()) + ":" + pad(beijing.getUTCMinutes());
		}

		/**
		 * Relative time for the peak tooltip, reusing the quota rows' countdown
		 * wording ("2小时30分" / "3d4h"). Rounds up, so an imminent change never
		 * reads as "0m".
		 */
		function peakSpan(t, ms) {
			const minutes = Math.max(1, Math.ceil((Number.isFinite(ms) ? ms : 0) / 60000));
			if (minutes < 60) return t("time.minutes", { n: minutes });
			const hours = Math.floor(minutes / 60);
			if (hours < 24) return t("time.hours", { n: hours, m: minutes % 60 });
			return t("time.days", { n: Math.floor(hours / 24), m: hours % 24 });
		}

		/** Where each provider's peak hint comes from. */
		const PEAK_HINTS = {
			glm: { windows: GLM_PEAK_WINDOWS, windowKey: "peak.glm.window", titleKey: "peak.glm.title" },
			"command-code": { windows: COMMAND_CODE_PEAK_WINDOWS, windowKey: "peak.cc.window", titleKey: "peak.cc.title" },
			"opencode-go": { windows: OPENCODE_GO_PEAK_WINDOWS, windowKey: "peak.go.window", titleKey: "peak.go.title" }
		};

		/**
		 * One provider's peak-hours footer: the window in plain words, a chip for
		 * the live state, and a tooltip carrying the Beijing clock plus the time
		 * until the next switch. Shared by the widget and the settings page's
		 * live-usage inset so both tell the same story.
		 */
		function peakHint(t, nowMs, spec) {
			const info = peakState(nowMs, spec.windows);
			const state = t(info.peak ? "peak.ends" : "peak.starts", { time: peakSpan(t, info.untilNextChangeMs) });
			const title = t(spec.titleKey, {
				window: t(spec.windowKey),
				clock: beijingClock(nowMs),
				state
			});
			return react_jsx_runtime.jsx("div", {
				className: "dpu-peak",
				title,
				children: [
					react_jsx_runtime.jsx("span", {
						className: "dpu-peak-chip" + (info.peak ? " dpu-peak-now" : ""),
						children: t(info.peak ? "peak.now" : "peak.off")
					}),
					react_jsx_runtime.jsx("span", { className: "dpu-peak-window", children: t(spec.windowKey) })
				]
			});
		}

		/** The peak hint for a provider id, or null when its schedule is unknown. */
		function peakHintFor(id, t, nowMs) {
			const spec = PEAK_HINTS[id];
			return spec === undefined ? null : peakHint(t, nowMs, spec);
		}

		/** Fill color by usage percent — themed alias tokens (light/dark safe). */
		function fillColor(percent) {
			if (percent >= 90) return "var(--dsw-alias-state-error-primary)";
			if (percent >= 70) return "var(--dsw-alias-state-warn-primary)";
			return "var(--dsw-alias-state-success-primary)";
		}

		// ── defensive display helpers ─────────────────────────────────────
		function asText(value) {
			if (typeof value === "string") return value;
			if (value === null || value === undefined) return "";
			return String(value);
		}

		/**
		 * One-decimal display percentage; null/NaN renders as an em dash. A
		 * tiny but non-zero share (< 0.05%) would round to "0" and read as "no
		 * usage at all", so it renders as "<0.1" — the fill bar itself is
		 * sub-pixel at that size and would otherwise look absent.
		 */
		function formatPercent(value) {
			if (typeof value !== "number" || !Number.isFinite(value)) return "—";
			const rounded = Math.round(value * 10) / 10;
			if (rounded === 0 && value > 0) return "<0.1";
			return String(rounded);
		}

		/** Full token count with thousands separators (locale independent); invalid renders "". */
		function formatTokens(value) {
			if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
			return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		}

		/**
		 * The number unit style follows the active dictionary: zh counts in
		 * 万/亿, en in K/M/B, and values below the smallest unit keep their
		 * full grouped digits.
		 */
		function unitLocaleOf(t) {
			return t("unit.locale") === "zh" ? "zh" : "en";
		}

		/** One-decimal scaled text with the trailing ".0" stripped. */
		function compactText(value, scale) {
			return (Math.round(value / scale * 10) / 10).toFixed(1).replace(/\.0$/, "");
		}

		/**
		 * Compact number with a unit ("19.8亿" / "2B"); "" for invalid input.
		 *
		 * The unit is picked from the ROUNDED value: 999,999 must read "1M",
		 * not "1000K". Each threshold is 0.9995 of the next unit, so a number
		 * that rounds up to 1000 of one unit is promoted instead of overflowing
		 * its scale.
		 */
		function formatCompact(value, unitLocale) {
			if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "";
			if (unitLocale === "zh") {
				if (value >= 999.5e9) return compactText(value, 1e12) + "万亿";
				if (value >= 9999.5e4) return compactText(value, 1e8) + "亿";
				if (value >= 9999.5) return compactText(value, 1e4) + "万";
			} else {
				if (value >= 999.5e9) return compactText(value, 1e12) + "T";
				if (value >= 999.5e6) return compactText(value, 1e9) + "B";
				if (value >= 999.5e3) return compactText(value, 1e6) + "M";
				if (value >= 999.5) return compactText(value, 1e3) + "K";
			}
			return formatTokens(value);
		}

		/**
		 * Compact "used / cap" pair for vendor-counted windows (GLM's monthly
		 * MCP tool limit); "" when either side is missing.
		 */
		function formatUsagePair(t, window) {
			const used = typeof window.used === "number" && Number.isFinite(window.used) && window.used >= 0 ? window.used : null;
			const cap = typeof window.cap === "number" && Number.isFinite(window.cap) && window.cap > 0 ? window.cap : null;
			if (used === null || cap === null) return "";
			if (window.unit === "credits") return formatCreditValue(used) + " / " + formatCreditValue(cap);
			const locale = unitLocaleOf(t);
			return formatCompact(used, locale) + " / " + formatCompact(cap, locale);
		}

		/** Format a provider balance for the badge. */
		function formatMoney(balance) {
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			const amount = balance.amount.toFixed(2);
			// A malformed currency (object, number) must not render as "[object Object]".
			const currency = typeof balance.currency === "string" && balance.currency !== "" ? balance.currency : "USD";
			return currency === "USD" ? "$" + amount : amount + " " + currency;
		}

		/** Compact signed delta without the currency symbol, e.g. -0.1. */
		function formatDeltaShort(change) {
			if (!change || typeof change.amount !== "number" || !Number.isFinite(change.amount)) return "";
			const text = Math.abs(change.amount).toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
			return (change.amount < 0 ? "-" : "+") + text;
		}

		/**
		 * Balance tone class (leading space included): at or below the critical
		 * threshold the chip turns red, at or below the low threshold amber,
		 * otherwise the usual green. Thresholds are in the currency unit and
		 * apply to USD and CNY plans alike — single-digit balances are exactly
		 * when "how much is left" starts to matter.
		 */
		function balanceTone(balance) {
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			if (balance.amount <= 1) return " dpu-critical";
			if (balance.amount <= 5) return " dpu-low";
			return "";
		}

		/** Animate a balance from its previous value to the refreshed value. */
		function AnimatedBalance({ value, currency, delta }) {
			const from = delta && typeof delta.from === "number" ? delta.from : value;
			const [shown, setShown] = react.useState(from);
			react.useEffect(() => {
				const target = typeof value === "number" ? value : from;
				if (!delta || typeof delta.from !== "number" || from === target) {
					setShown(target);
					return;
				}
				if (typeof window.requestAnimationFrame !== "function") {
					setShown(target);
					return;
				}
				let raf = null;
				const started = typeof window.performance?.now === "function" ? window.performance.now() : Date.now();
				const duration = 650;
				const step = (now) => {
					const progress = Math.min(1, Math.max(0, (now - started) / duration));
					const eased = 1 - Math.pow(1 - progress, 3);
					setShown(from + (target - from) * eased);
					if (progress < 1) raf = window.requestAnimationFrame(step);
					else setShown(target);
				};
				raf = window.requestAnimationFrame(step);
				return () => { if (raf !== null) window.cancelAnimationFrame(raf); };
			}, [delta?.seq, value, currency, from]);
			return formatMoney({ amount: shown, currency });
		}

		/**
		 * Instant, click-pinnable tooltip shared by metric rows and the failover
		 * status line.
		 *
		 * The native `title` attribute waits about a second before it appears and
		 * cannot be pinned, which made the details feel unresponsive. This span
		 * opens its own popover immediately on hover/focus; clicking (or
		 * Enter/Space) pins it so touch and keyboard users can read the detail too.
		 * Escape or a click outside closes a pinned popover. The popover is
		 * fixed-position and clamped to the viewport, so the sidebar's scroll
		 * container cannot clip it.
		 */
		function InstantTip({ className, text, children, textClassName, maxWidth }) {
			const [hovered, setHovered] = react.useState(false);
			const [pinned, setPinned] = react.useState(false);
			const [place, setPlace] = react.useState(null);
			const triggerRef = react.useRef(null);
			const tipRef = react.useRef(null);
			const open = (hovered || pinned) && typeof text === "string" && text.length > 0;
			const limit = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : 250;

			// Position the popover once it opens, preferring the space above the
			// trigger (the widget sits at the sidebar bottom) and following it on
			// scroll/resize.
			react.useEffect(() => {
				if (!open) return undefined;
				const placeTip = () => {
					const trigger = triggerRef.current;
					if (!trigger || typeof trigger.getBoundingClientRect !== "function") return;
					const rect = trigger.getBoundingClientRect();
					const viewportWidth = Number.isFinite(window.innerWidth) ? window.innerWidth : 1024;
					const viewportHeight = Number.isFinite(window.innerHeight) ? window.innerHeight : 768;
					const width = Math.max(160, Math.min(limit, viewportWidth - 16));
					const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
					const measured = tipRef.current && typeof tipRef.current.offsetHeight === "number"
						? tipRef.current.offsetHeight
						: 0;
					const height = measured > 0 ? measured : 72;
					setPlace(rect.top >= height + 16
						? { left, width, bottom: viewportHeight - rect.top + 6 }
						: { left, width, top: rect.bottom + 6 });
				};
				placeTip();
				window.addEventListener("resize", placeTip);
				window.addEventListener("scroll", placeTip, true);
				return () => {
					window.removeEventListener("resize", placeTip);
					window.removeEventListener("scroll", placeTip, true);
				};
			}, [open, limit]);

			// A pinned popover survives mouse-out; Escape and an outside click
			// close it. Clicks inside the trigger toggle the pin itself.
			react.useEffect(() => {
				if (!pinned) return undefined;
				const onPointerDown = (event) => {
					const target = event.target;
					const trigger = triggerRef.current;
					const tip = tipRef.current;
					if (target && typeof target === "object") {
						if (trigger && typeof trigger.contains === "function" && trigger.contains(target)) return;
						if (tip && typeof tip.contains === "function" && tip.contains(target)) return;
					}
					setPinned(false);
				};
				const onKeyDown = (event) => {
					if (event.key === "Escape") {
						setPinned(false);
						setHovered(false);
					}
				};
				document.addEventListener("mousedown", onPointerDown);
				document.addEventListener("keydown", onKeyDown);
				return () => {
					document.removeEventListener("mousedown", onPointerDown);
					document.removeEventListener("keydown", onKeyDown);
				};
			}, [pinned]);

			return react_jsx_runtime.jsx("span", {
				ref: triggerRef,
				className,
				role: "button",
				tabIndex: 0,
				"aria-expanded": open,
				onMouseEnter: () => setHovered(true),
				onMouseLeave: () => setHovered(false),
				onFocus: () => setHovered(true),
				onBlur: () => setHovered(false),
				onClick: () => setPinned((value) => !value),
				onKeyDown: (event) => {
					if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
						event.preventDefault();
						setPinned((value) => !value);
					}
				},
				children: [
					react_jsx_runtime.jsx("span", { className: textClassName, children }),
					open ? react_jsx_runtime.jsx("span", {
						ref: tipRef,
						className: "dpu-tip",
						role: "tooltip",
						style: place === null ? { visibility: "hidden" } : place,
						children: text
					}) : null
				]
			});
		}

		/** Token/credit metric with an instant breakdown tooltip. */
		function MetricTip({ className, text, children }) {
			return InstantTip({ className, text, children, textClassName: "dpu-row-tokens-text", maxWidth: 250 });
		}

		/** Failover status line with an instant chain/health detail tooltip. */
		function FailoverBadge({ className, text, detail }) {
			return InstantTip({ className, text: detail, children: text, textClassName: "dpu-failover-text", maxWidth: 300 });
		}

		/** Snapshot the current balances keyed by provider id. */
		function balancesFromProviders(providers) {
			const out = {};
			for (const provider of providers ?? []) {
				const balance = provider?.balance;
				if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) continue;
				out[provider.id] = {
					amount: balance.amount,
					currency: typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD"
				};
			}
			return out;
		}

		/** Compare two balance snapshots and return only providers whose balance changed. */
		function balanceDeltasBetween(previous, providers) {
			const out = {};
			for (const provider of providers ?? []) {
				const balance = provider?.balance;
				const before = previous?.[provider?.id];
				if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) continue;
				if (!before || typeof before.amount !== "number" || !Number.isFinite(before.amount)) continue;
				const currency = typeof balance.currency === "string" && balance.currency.length > 0 ? balance.currency : "USD";
				const beforeCurrency = typeof before.currency === "string" && before.currency.length > 0 ? before.currency : "USD";
				if (currency !== beforeCurrency) continue;
				const raw = balance.amount - before.amount;
				if (!Number.isFinite(raw)) continue;
				// Money is displayed in cents; rounding here keeps 5.14 - 4.88 from
				// surfacing as -0.2600000000000006.
				const amount = Math.round(raw * 100) / 100;
				if (Math.abs(amount) < 0.005) continue;
				out[provider.id] = { amount, currency, from: before.amount, to: balance.amount };
			}
			return out;
		}

		/** Signed money for the per-turn balance delta. */
		function formatSignedMoney(change) {
			if (!change || typeof change.amount !== "number" || !Number.isFinite(change.amount)) return "";
			const amount = Math.abs(change.amount) < 0.005 ? 0 : change.amount;
			const absolute = Math.abs(amount).toFixed(2);
			const sign = amount < 0 ? "-" : amount > 0 ? "+" : "";
			return change.currency === "USD" || !change.currency ? sign + "$" + absolute : sign + absolute + " " + change.currency;
		}

		/**
		 * The window whose percentage is shown on the header and collapsed rail:
		 * the most constrained one (highest percentage), so an exhausted weekly
		 * window is not hidden behind a just-reset 5-hour window. Ties prefer
		 * the plan's main window (monthly, then 5-hour) for a stable label.
		 */
		function primaryWindow(provider) {
			if (!provider || !Array.isArray(provider.windows)) return null;
			const candidates = provider.windows.filter((window) => {
				return window && typeof window.percent === "number" && Number.isFinite(window.percent);
			});
			if (candidates.length === 0) return null;
			const rank = (window) => window.key === "monthly" ? 0 : (window.key === "rolling" || window.key === "five-hour") ? 1 : 2;
			return candidates.reduce((best, window) => {
				const delta = window.percent - best.percent;
				if (delta > 0) return window;
				if (delta < 0) return best;
				return rank(window) < rank(best) ? window : best;
			});
		}

		function primaryPercent(provider) {
			const window = primaryWindow(provider);
			return window && typeof window.percent === "number" && Number.isFinite(window.percent) ? window.percent : null;
		}

		function statusText(t, status) {
			const key = "status." + (typeof status === "string" && status !== "" ? status : "unknown");
			const label = t(key);
			if (label !== key) return label;
			return typeof status === "string" && status !== "" ? status : t("status.unknown");
		}

		function sourceLabel(t, source) {
			if (source === "opencode-go") return t("source.opencode-go");
			if (source === "builtin") return t("source.builtin");
			return asText(source);
		}

		/**
		 * The vendors that sell one plan on two hosts: the short name their
		 * version tooltip starts with, and the settings key that names the
		 * version in a card's status line.
		 */
		const REGION_PROVIDER_LABELS = { glm: "GLM", kimi: "Kimi", minimax: "MiniMax" };
		const REGION_STATUS_KEYS = { glm: "cfg.status.region", kimi: "cfg.kimi.region", minimax: "cfg.minimax.region" };
		/** The version kinds each vendor's adapter may report in `meta.regionKind`. */
		const REGION_PROVIDER_KINDS = {
			glm: new Set(["zai", "bigmodel", "custom"]),
			kimi: new Set(["intl", "cn", "custom"]),
			minimax: new Set(["intl", "cn", "custom"])
		};

		/** Plan version the card answered from ("zai" | "bigmodel" | "cn" | "intl" | "custom" | ""), "" for a single-host provider. */
		function providerRegionKind(provider) {
			if (!provider || !Object.hasOwn(REGION_PROVIDER_LABELS, provider.id)) return "";
			const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
			// Only this vendor's own kinds: another vendor's version never reaches the card.
			if (typeof meta.regionKind === "string" && REGION_PROVIDER_KINDS[provider.id].has(meta.regionKind)) return meta.regionKind;
			if (provider.id !== "glm") return "";
			// Older host payloads only carry the base URL.
			const base = typeof meta.region === "string" ? meta.region.replace(/\/+$/, "") : "";
			if (base === "https://api.z.ai") return "zai";
			if (base === "https://open.bigmodel.cn") return "bigmodel";
			return base === "" ? "" : "custom";
		}

		/** Base URL behind a two-host provider's card, "" when the host did not say. */
		function providerRegionBase(provider) {
			const meta = provider && provider.meta && typeof provider.meta === "object" ? provider.meta : {};
			return typeof meta.region === "string" ? meta.region : "";
		}

		/** Localized "国际版（https://api.z.ai）" naming for a two-host provider's card, "" for the others. */
		function providerRegionLabel(t, provider) {
			const kind = providerRegionKind(provider);
			if (kind === "") return "";
			const region = t("region." + kind);
			const base = providerRegionBase(provider);
			if (base === "") return region;
			return t("widget.region.title", { provider: REGION_PROVIDER_LABELS[provider.id], region: region, base: base });
		}

		function reasonLabel(t, reason) {
			const key = "reason." + (typeof reason === "string" && reason !== "" ? reason : "unknown");
			const label = t(key);
			return label === key ? t("reason.unknown") : label;
		}

		function fallbackTitle(t, fallback, source) {
			const requested = fallback && (fallback.from === "builtin" || fallback.from === "opencode-go") ? fallback.from : source;
			const raw = asText(fallback && fallback.message);
			return t("widget.fallback.title", {
				source: sourceLabel(t, source),
				requested: sourceLabel(t, requested),
				reason: reasonLabel(t, fallback && fallback.reason),
				message: raw === "" ? "" : " · " + raw
			});
		}

		/** Detect zh vs en for the tests and for hosts without a locale seat. */
		function detectLang() {
			try {
				const lang = (typeof document !== "undefined" && document.documentElement && document.documentElement.lang)
					|| (typeof navigator !== "undefined" && navigator.language)
					|| "";
				return String(lang).toLowerCase();
			} catch (_error) {
				return "";
			}
		}

		function fallbackT(key, params) {
			const table = detectLang().indexOf("zh") === 0 ? zh : en;
			let raw = Object.hasOwn(table, key) ? table[key] : Object.hasOwn(zh, key) ? zh[key] : key;
			if (params === null || params === undefined) return raw;
			return String(raw).replace(/\{(\w+)\}/g, (match, name) => (params[name] === null || params[name] === undefined ? "" : String(params[name])));
		}

		function translateFor(props) {
			return props && typeof props.t === "function" ? props.t : fallbackT;
		}

		/** Applicable windows for a provider, skipping malformed rows. */
		function providerWindows(provider) {
			return Array.isArray(provider?.windows)
				? provider.windows.filter((window) => window && typeof window.percent === "number")
				: [];
		}

		const WINDOW_KEY = /^(window|balance)\.[a-z0-9-]+$/;

		function windowLabel(t, window) {
			// Only plugin-shaped keys reach the translator: a host-supplied label must
			// never make the fallback print an arbitrary object key as its label.
			const explicit = typeof window.labelKey === "string" && WINDOW_KEY.test(window.labelKey) ? window.labelKey : "";
			const key = explicit !== "" ? explicit : "window." + asText(window.key);
			const label = t(key);
			const base = label === key ? asText(window.key) : label;
			return typeof window.note === "string" && window.note.length > 0 ? base + " · " + window.note : base;
		}

		const PROVIDER_LOGOS = {
			"opencode-go": { short: "GO", className: "dpu-logo-opencode-go" },
			"command-code": { short: "CC", className: "dpu-logo-command-code" },
			glm: { short: "GLM", className: "dpu-logo-glm" },
			kimi: { short: "K", className: "dpu-logo-kimi" },
			minimax: { short: "MM", className: "dpu-logo-minimax" }
		};

		/** Small colored provider mark shared by the widget and settings cards. */
		function providerLogo(provider) {
			const id = provider && typeof provider.id === "string" ? provider.id : "";
			const logo = PROVIDER_LOGOS[id] || {
				short: id === "" ? "?" : id.slice(0, 2).toUpperCase(),
				className: ""
			};
			// A provider that is not ok (error, disabled, unknown) is not usable right
			// now: grey its mark while keeping the same shape. Partial endpoint failures
			// still leave the provider ok and keep the brand colour.
			const muted = !provider || provider.status !== "ok";
			return react_jsx_runtime.jsx("span", {
				className: "dpu-provider-logo" + (logo.className === "" ? "" : " " + logo.className) + (muted ? " dpu-logo-muted" : ""),
				"aria-hidden": "true",
				children: logo.short
			});
		}

		function providerPctText(provider) {
			const pct = primaryPercent(provider);
			return pct === null ? "—" : formatPercent(pct) + "%";
		}

		function providerTitle(t, provider) {
			const parts = [provider.name || t("provider." + provider.id), providerPctText(provider)];
			const account = provider.account && typeof provider.account.name === "string" ? provider.account.name.trim() : "";
			if (account !== "") parts.push(account);
			const plan = provider.plan && typeof provider.plan.name === "string" ? provider.plan.name.trim() : "";
			if (plan !== "") parts.push(plan);
			const region = providerRegionLabel(t, provider);
			if (region !== "") parts.push(region);
			const money = formatMoney(provider.balance);
			if (money !== "") parts.push(money);
			const partial = provider?.meta && Array.isArray(provider.meta.errors)
				? provider.meta.errors.filter((message) => typeof message === "string" && message !== "")
				: [];
			if (provider.status !== "error" && partial.length > 0) parts.push(t("widget.partial.title", { error: partial.join("; ") }));
			if (provider.status === "error" && typeof provider.error === "string") parts.push(provider.error);
			return parts.join(" · ");
		}

		/**
	 * Sanitize a failover snapshot before it reaches the widget or the settings
	 * card. Every element is rebuilt from typed fields, so a malformed entry
	 * (null health record, a chain item without a model) cannot throw while
	 * rendering; missing top-level arrays stay missing so a reduced snapshot
	 * from an older host half is still reported as partial.
	 */
	function normalizeFailover(state) {
		if (state === null || typeof state !== "object" || Array.isArray(state)) return null;
		const text = (value) => (typeof value === "string" ? value : "");
		const stamp = (value) => (typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? value : "");
		const count = (value) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
		const route = (value) => (value !== null && typeof value === "object"
			&& typeof value.provider === "string" && typeof value.model === "string"
			? { provider: value.provider, model: value.model, ...(typeof value.usage === "string" ? { usage: value.usage } : {}) }
			: null);
		const out = { enabled: state.enabled === true };
		if (typeof state.auto === "boolean") out.auto = state.auto;
		if (typeof state.balancePolicy === "string") out.balancePolicy = state.balancePolicy;
		if (Array.isArray(state.allowedProviders)) out.allowedProviders = state.allowedProviders.filter((id) => typeof id === "string");
		if (Array.isArray(state.chain)) out.chain = state.chain.map(route).filter((entry) => entry !== null);
		if (Array.isArray(state.health)) {
			out.health = state.health
				.filter((record) => record !== null && typeof record === "object")
				.map((record) => ({
					provider: text(record.provider),
					code: typeof record.code === "string" || typeof record.code === "number" ? String(record.code) : "",
					source: text(record.source),
					strikes: count(record.strikes),
					blockedUntil: stamp(record.blockedUntil),
					probeUntil: stamp(record.probeUntil),
					blocked: record.blocked === true,
					halfOpen: record.halfOpen === true,
					lastFailureAt: stamp(record.lastFailureAt),
					message: text(record.message)
				}));
		}
		const current = route(state.current);
		out.current = current === null ? null : { ...current, at: stamp(state.current.at) };
		if (Array.isArray(state.active)) {
			out.active = state.active
				.filter((entry) => entry !== null && typeof entry === "object")
				.map((entry) => ({
					sessionId: text(entry.sessionId),
					primary: route(entry.primary),
					active: route(entry.active),
					reason: text(entry.reason),
					attempts: count(entry.attempts)
				}));
		}
		// Per-session routes currently in use (foreground streams, or recently
		// used). An older host half omits this and the UI falls back to the
		// single `current` marker.
		if (Array.isArray(state.currentSessions)) {
			out.currentSessions = state.currentSessions
				.filter((entry) => entry !== null && typeof entry === "object")
				.map((entry) => ({
					sessionId: text(entry.sessionId),
					provider: text(entry.provider),
					model: text(entry.model),
					usage: text(entry.usage),
					running: entry.running === true,
					at: stamp(entry.at)
				}))
				.filter((entry) => entry.provider.length > 0 && entry.model.length > 0);
		}
		const decision = state.lastDecision;
		out.lastDecision = decision !== null && typeof decision === "object"
			? { reason: text(decision.reason), from: route(decision.from), to: route(decision.to), at: stamp(decision.at) }
			: null;
		const error = state.lastError;
		out.lastError = error !== null && typeof error === "object"
			? { provider: text(error.provider), code: text(error.code), message: text(error.message), at: stamp(error.at) }
			: null;
		const persistence = state.persistence;
		if (persistence !== null && typeof persistence === "object") {
			out.persistence = {
				enabled: persistence.enabled === true,
				restored: persistence.restored === true,
				restoredAt: stamp(persistence.restoredAt),
				savedAt: stamp(persistence.savedAt)
			};
		}
		return out;
	}
	/**
	 * Distinct routes used by live conversations, with how many sessions sit on
	 * each. Empty when the host half predates `currentSessions`; callers then
	 * fall back to the single global `current` marker.
	 */
	function currentRoutes(input) {
		const state = normalizeFailover(input);
		if (!state || state.enabled !== true || !Array.isArray(state.currentSessions)) return [];
		const routes = [];
		for (const session of state.currentSessions) {
			const existing = routes.find((route) => route.provider === session.provider && route.model === session.model);
			if (existing !== undefined) {
				existing.count += 1;
				existing.running = existing.running || session.running;
				continue;
			}
			routes.push({
				provider: session.provider,
				model: session.model,
				usage: session.usage,
				count: 1,
				running: session.running
			});
		}
		return routes;
	}

	/** Conversations whose selection currently sits on an automatic fallback. */
	function activeFallbacks(state) {
		if (!Array.isArray(state.active)) return [];
		return state.active.filter((entry) => entry && entry.active
			&& typeof entry.active.provider === "string" && entry.active.provider.length > 0
			&& typeof entry.active.model === "string" && entry.active.model.length > 0);
	}

	/** Keep a session label readable in a narrow tooltip. */
	function shortSessionId(value) {
		const id = typeof value === "string" ? value : "";
		return id.length > 8 ? id.slice(0, 8) : id;
	}

		/** One-line failover state for the widget header (empty when disabled). */
		function failoverNotice(t, input) {
		const state = normalizeFailover(input);
			if (!state || state.enabled !== true) return "";
			const chain = Array.isArray(state.chain) ? state.chain.length : 0;
			const health = Array.isArray(state.health) ? state.health : [];
			const blocked = health.filter((record) => record.blocked === true).length;
			const halfOpen = health.filter((record) => record.halfOpen === true).length;
			// A live fallback is the most useful footer state; the global last
			// decision is history and must not keep saying "switched" after recovery.
			// Several conversations may sit on fallbacks at once, so the count is
			// part of the message instead of naming one arbitrary session.
			const actives = activeFallbacks(state);
			if (actives.length > 1) {
				return t("widget.failover.activeMany", { n: actives.length });
			}
			if (actives.length === 1) {
				return t("widget.failover.active", { to: actives[0].active.provider + "/" + actives[0].active.model });
			}
			if (blocked > 0) return t("widget.failover.blocked", { n: blocked });
			const decision = state.lastDecision;
			if (decision && decision.reason === "recovered" && decision.to) {
				return t("widget.failover.recovered", { to: decision.to.provider + "/" + decision.to.model });
			}
			if (halfOpen > 0) return t("widget.failover.probing", { halfOpen: halfOpen });
			return t("widget.failover.ready", { n: chain });
		}

		/** Map a machine failover reason to a localized label, keeping unknown reasons readable. */
		function failoverReasonLabel(t, reason) {
			if (typeof reason !== "string" || reason === "") return "?";
			const key = "cfg.failover.reason." + reason;
			const label = t(key);
			return label === key ? reason : label;
		}

		/** Multi-line detail for the header popover (empty when failover is off). */
		function failoverDetail(t, input) {
			const state = normalizeFailover(input);
			if (!state || state.enabled !== true) return "";
			const lines = [];
			if (Array.isArray(state.chain)) {
				if (state.chain.length === 0) {
					lines.push(t("widget.failover.detail.chainEmpty"));
				} else {
					lines.push(t("widget.failover.detail.chain", { n: state.chain.length }));
					state.chain.forEach((route, index) => {
						const usage = typeof route.usage === "string" ? route.usage : "";
						// The usage id is only worth naming when it maps this route onto
						// another subscription; repeating the provider id adds no information.
						const sharedUsage = usage !== "" && usage.toLowerCase() !== String(route.provider).toLowerCase();
						lines.push((index + 1) + ". " + route.provider + "/" + route.model
							+ (sharedUsage ? t("widget.failover.detail.usage", { usage }) : ""));
					});
				}
			}
			if (Array.isArray(state.health)) {
				if (state.health.length === 0) {
					lines.push(t("widget.failover.detail.healthy"));
				} else {
					lines.push(t("widget.failover.detail.health"));
					state.health.forEach((record) => {
						const status = record.blocked === true
							? t("cfg.failover.blockedUntil", { time: formatDateTime(record.blockedUntil) })
							: record.halfOpen === true ? t("cfg.failover.halfOpen") : t("cfg.failover.recovered");
						lines.push("  " + record.provider + (record.code !== "" ? " · " + record.code : "") + " · " + status
							+ (record.strikes > 0 ? " · " + t("cfg.failover.strikes", { n: record.strikes }) : ""));
					});
				}
			}
			if (state.current && state.current.provider && state.current.model) {
				lines.push(t("cfg.failover.currentNow", { to: state.current.provider + "/" + state.current.model }));
			}
			const actives = activeFallbacks(state);
			if (actives.length === 1) {
				lines.push(t("cfg.failover.activeNow", { to: actives[0].active.provider + "/" + actives[0].active.model }));
			} else if (actives.length > 1) {
				lines.push(t("widget.failover.detail.active", { n: actives.length }));
				for (const entry of actives) {
					lines.push("  " + entry.active.provider + "/" + entry.active.model
						+ " · " + t("widget.failover.detail.session", { id: shortSessionId(entry.sessionId) }));
				}
			}
			const decision = state.lastDecision;
			if (decision && decision.from && decision.to) {
				lines.push(t("cfg.failover.lastDecision", {
					from: decision.from.provider + "/" + decision.from.model,
					to: decision.to.provider + "/" + decision.to.model,
					reason: failoverReasonLabel(t, decision.reason)
				}));
			} else if (decision && decision.to) {
				lines.push(t("cfg.failover.lastRecovered", { to: decision.to.provider + "/" + decision.to.model }));
			}
			if (state.lastError && state.lastError.message) {
				lines.push(t("cfg.failover.lastError", { error: state.lastError.message }));
			}
			if (lines.length === 0) lines.push(t("widget.failover.detail.unavailable"));
			return lines.join("\n");
		}

		/** Compact balance label for a provider header (empty when unavailable). */
		function formatBalanceShort(_t, provider) {
			const balance = provider?.balance;
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			// The header is tight; the amount alone is enough, the tooltip carries
			// the "balance" label and source.
			return formatMoney(balance);
		}

		function collapseStorageKey() {
			return PACKAGE_NAME + ":collapsed";
		}

		function readCollapsedProviders() {
			try {
				const raw = window.localStorage.getItem(collapseStorageKey());
				const parsed = raw === null ? [] : JSON.parse(raw);
				return new Set(Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : []);
			} catch (_error) {
				return new Set();
			}
		}

		function storeCollapsedProviders(value) {
			try {
				window.localStorage.setItem(collapseStorageKey(), JSON.stringify([...value]));
			} catch (_error) {
				// private mode / storage disabled: collapse state is session-only
			}
		}

		/** Apply the saved provider order to the displayed sections. */
		function orderedProviders(data) {
			// A null row (malformed host payload) must not crash the sort or the
			// render below; drop it here once for rail and sections alike.
			const providers = data && Array.isArray(data.providers)
				? data.providers.filter((provider) => provider && typeof provider === "object")
				: [];
			const order = data && Array.isArray(data.providerOrder) ? data.providerOrder : [];
			if (order.length === 0) return providers;
			const rank = new Map();
			order.forEach((id, index) => {
				if (typeof id === "string" && !rank.has(id)) rank.set(id, index);
			});
			// Stable sort: providers missing from the order keep the host order.
			return providers
				.map((provider, index) => ({ provider, index }))
				.sort((a, b) => ((rank.get(a.provider.id) ?? Infinity) - (rank.get(b.provider.id) ?? Infinity)) || (a.index - b.index))
				.map((entry) => entry.provider);
		}

		function railSummary(t, providers) {
			return providers.map((provider) => {
				const name = provider.name || t("provider." + provider.id);
				const pct = primaryPercent(provider);
				const money = formatMoney(provider.balance);
				return name + " " + (pct === null ? "—" : formatPercent(pct) + "%") + (money === "" ? "" : " · " + money);
			}).join(" · ");
		}

		let pluginContext = null;

		/** Open this bundle's page in the Plugins panel (its configuration page). */
		function openPluginSettings() {
			const ctx = pluginContext;
			if (!ctx || typeof ctx.get !== "function") return;
			try {
				const navigation = ctx.get("pluginNavigation");
				if (navigation && typeof navigation.openBundle === "function") {
					navigation.openBundle(PACKAGE_NAME);
					return;
				}
				const layout = ctx.get("layout");
				if (layout && typeof layout.selectPanel === "function") layout.selectPanel("plugins");
			} catch (_error) {
				// a host without the Plugins panel simply has no settings shortcut
			}
		}
		// ── DSH-managed updates ──────────────────────────────────────────────
		// This bundle only reports versions. Applying an update belongs to DSH:
		// its plugin manager owns the profile package files and is the single
		// writer, so the badge talks to that manager through the client `remote`
		// service when the host exposes it, and otherwise falls back to the
		// official Plugins panel or the npm page.
		const DSH_UPDATE_EVENT = "plugin-manager/update-state";

		/**
		 * How long one `updateBundle` answer may take. The RPC can stay pending
		 * forever when the host restarts or the plugin module reloads mid-call:
		 * the old transport drops the reply instead of rejecting it, and the
		 * badge then reads 「更新中…」 until the page is reloaded. A deadline turns
		 * that into an outcome the UI can explain. Generous on purpose, because
		 * a real install runs pnpm.
		 */
		const UPDATE_RPC_TIMEOUT_MS = 180_000;

		/** Rejection marker that separates our deadline from a host error. */
		const UPDATE_DEADLINE = Symbol("dsh-update-deadline");

		/** Settle `promise` at the latest after `timeoutMs`; a missing/0 delay waits forever. */
		function withUpdateDeadline(promise, timeoutMs) {
			if (!(timeoutMs > 0) || typeof setTimeout !== "function") return promise;
			return new Promise((resolve, reject) => {
				const timer = setTimeout(() => reject(UPDATE_DEADLINE), timeoutMs);
				const clear = () => {
					if (typeof clearTimeout === "function") clearTimeout(timer);
				};
				promise.then((value) => { clear(); resolve(value); }, (error) => { clear(); reject(error); });
			});
		}

		/** The plugin-manager remote surface of a Cordis client ctx, or null. */
		function dshUpdateApi(ctx) {
			if (!ctx || typeof ctx.get !== "function") return null;
			let remote;
			try {
				remote = ctx.get("remote");
			} catch (_error) {
				return null;
			}
			const manager = remote && remote.pluginManager;
			if (!manager || typeof manager.updateBundle !== "function") return null;
			return { remote, manager };
		}

		/** A request id keeps progress events of concurrent updates apart. */
		function newUpdateRequestId() {
			const cryptoImpl = typeof globalThis === "undefined" ? null : globalThis.crypto;
			if (cryptoImpl && typeof cryptoImpl.randomUUID === "function") {
				try {
					return cryptoImpl.randomUUID();
				} catch (_error) {
					// fall through to the timestamp form
				}
			}
			return "dpu-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
		}

		/**
		 * Update this bundle through DSH's plugin manager. The outcome is small and
		 * host-agnostic so the UI never has to read plugin-manager internals:
		 * `{ ok: true, restartRequired }` or
		 * `{ ok: false, reason: "unavailable" | "refused" | "failed" | "timeout", message }`.
		 *
		 * `options.timeoutMs` overrides the wait for an answer (tests / hosts that
		 * need a shorter deadline); the default keeps a lost reply from spinning.
		 */
		async function requestDshUpdate(ctx, version, onProgress, options) {
			const api = dshUpdateApi(ctx);
			if (api === null) return { ok: false, reason: "unavailable", message: "" };
			if (typeof version !== "string" || version.length === 0) return { ok: false, reason: "failed", message: "" };
			const timeoutMs = options && typeof options.timeoutMs === "number" ? options.timeoutMs : UPDATE_RPC_TIMEOUT_MS;
			const requestId = newUpdateRequestId();
			let off = null;
			if (typeof onProgress === "function" && typeof api.remote.$on === "function") {
				try {
					off = api.remote.$on(DSH_UPDATE_EVENT, (progress) => {
						if (!progress || progress.requestId !== requestId) return;
						onProgress({ requestId, step: progress.step });
					});
				} catch (_error) {
					// Forwarded events are optional: the RPC result still settles it.
					off = null;
				}
			}
			try {
				const answer = await withUpdateDeadline(api.manager.updateBundle(PACKAGE_NAME, version, { requestId }), timeoutMs);
				if (!answer || answer.ok !== true) {
					const message = answer && answer.error && typeof answer.error.message === "string" ? answer.error.message : "";
					return { ok: false, reason: "refused", message };
				}
				const value = answer.value && typeof answer.value === "object" ? answer.value : {};
				const result = value.result && typeof value.result === "object" ? value.result : null;
				const restore = value.restore && typeof value.restore === "object" ? value.restore : null;
				if (result === null || result.application === "failed" || result.application === "cancelled" || (restore !== null && restore.changed === true)) {
					const failed = (result && result.error) || (restore && restore.error) || null;
					const message = failed && typeof failed.message === "string" ? failed.message : "";
					return { ok: false, reason: "failed", message };
				}
				return { ok: true, restartRequired: result.application === "restart-required" };
			} catch (error) {
				// The plugin manager never answered: report it instead of leaving the
				// badge at 「更新中…」 forever. It may still be installing in the
				// background, so the message stays neutral (see update.failed.timeout).
				if (error === UPDATE_DEADLINE) return { ok: false, reason: "timeout", message: "" };
				return { ok: false, reason: "failed", message: error && typeof error.message === "string" ? error.message : "" };
			} finally {
				if (typeof off === "function") {
					try { off(); } catch (_error) { /* already disposed */ }
				}
			}
		}

		/** Badge text/title for the update flow; `run` is the local UI state. */
		function updateBadge(t, info, run) {
			const version = info && typeof info.latest === "string" ? info.latest : "";
			const phase = run && typeof run === "object" ? run.phase : null;
			const step = run && typeof run.step === "string" && (run.step === "removing" || run.step === "installing" || run.step === "restoring" || run.step === "checking") ? run.step : "checking";
			if (phase === "confirm") return { text: t("update.confirm"), title: t("update.confirm.title", { v: version }) };
			if (phase === "running") return { text: t("update.running"), title: t("update.step." + step) };
			if (phase === "done") return { text: t("update.done"), title: t("update.done.title", { v: version }) };
			if (phase === "restart") return { text: t("update.restart"), title: t("update.restart.title", { v: version }) };
			if (phase === "failed") {
				const message = typeof run.message === "string" ? run.message : "";
				let reason = message;
				// A deadline is this bundle's own verdict, not a host sentence.
				if (run && run.reason === "timeout") reason = t("update.failed.timeout");
				else if (/installed neither from a registry/i.test(message)) reason = t("update.failed.linked");
				else if (/is not a third-party package/i.test(message)) reason = t("update.failed.unmanaged");
				else if (/carries plugin management/i.test(message)) reason = t("update.failed.self");
				else if (/declares no semver/i.test(message)) reason = t("update.failed.noversion");
				if (reason === "") reason = t("update.failed.unknown");
				return { text: t("update.failed"), title: t("update.failed.title", { reason }) };
			}
			return { text: t("update.available", { v: version }), title: t("update.title", { v: version }) };
		}

		/**
		 * The badge for an install DSH cannot replace. A linked checkout (or an
		 * unpinned Git copy) is updated outside the profile — edit or pull the
		 * checkout, then restart DSH — so the badge carries the instruction
		 * instead of starting an update the plugin manager would refuse. An
		 * install source the host did not name (`managed` null or absent, e.g. an
		 * older plugin host or an unreadable profile) gets the panel hint for the
		 * same reason: the button it would offer must fail.
		 */
		function localUpdateBadge(t, update) {
			if (update && update.restartRequired === true) {
				return {
					kind: "restart",
					text: t("update.restartChip"),
					title: t("update.restartLocal.title", {
						installed: typeof update.installed === "string" ? update.installed : "",
						current: typeof update.current === "string" ? update.current : ""
					})
				};
			}
			const version = update && typeof update.latest === "string" ? update.latest : "";
			if (update && update.managed === false) {
				return {
					kind: "manual",
					text: t("update.manual", { v: version }),
					title: t("update.manual.title", { v: version })
				};
			}
			return {
				kind: "unverified",
				text: t("update.unverified", { v: version }),
				title: t("update.unverified.title", { v: version })
			};
		}

		/** Last resort: open the official Plugins panel, else the npm package page. */
		function openPluginUpdateTarget() {
			const ctx = pluginContext;
			if (ctx && typeof ctx.get === "function") {
				try {
					const navigation = ctx.get("pluginNavigation");
					if (navigation && typeof navigation.openBundle === "function") {
						navigation.openBundle(PACKAGE_NAME);
						return true;
					}
				} catch (_error) {
					// fall through to the npm page
				}
			}
			try {
				if (typeof window !== "undefined" && typeof window.open === "function") {
					window.open("https://www.npmjs.com/package/" + PACKAGE_NAME, "_blank", "noreferrer");
					return true;
				}
			} catch (_error) {
				return false;
			}
			return false;
		}

		// After a successful update the running Host still reports the old current
		// version until DSH restarts, so remember the version this browser already
		// applied and keep the badge quiet meanwhile.
		const UPDATE_APPLIED_KEY = "dsh-multi-provider-usage.applied-update";

		/** The version this browser already updated to, or "". */
		function readAppliedUpdateVersion() {
			try {
				if (typeof localStorage === "undefined") return "";
				const value = localStorage.getItem(UPDATE_APPLIED_KEY);
				return typeof value === "string" ? value : "";
			} catch (_error) {
				return "";
			}
		}

		/** Remember that this browser applied `version` (best effort). */
		function markUpdateApplied(version) {
			if (typeof version !== "string" || version === "") return;
			try {
				if (typeof localStorage !== "undefined") localStorage.setItem(UPDATE_APPLIED_KEY, version);
			} catch (_error) {
				// no storage (private mode): the badge simply reappears after reload
			}
		}

		/**
		 * True when the balance failed in a way the user can fix by signing in
		 * again (no console token, an API-key-only login, or an expired grant).
		 * The host marks these with `meta.balanceSetup`; the message pattern
		 * keeps older host payloads working.
		 */
		function isBalanceSetupError(provider) {
			const setup = provider?.meta && typeof provider.meta.balanceSetup === "string" ? provider.meta.balanceSetup : "";
			if (setup === "no-credential" || setup === "api-key" || setup === "expired") return true;
			const message = provider?.meta && typeof provider.meta.balanceError === "string" ? provider.meta.balanceError : "";
			return /no console credential|opencode auth login|not an OpenCode Console session|expired or not a Console login/i.test(message);
		}

		/** Open the plugin settings from the balance chip (never toggles the card). */
		function activateBalanceSetup(event) {
			if (event) {
				if (typeof event.preventDefault === "function") event.preventDefault();
				if (typeof event.stopPropagation === "function") event.stopPropagation();
			}
			openPluginSettings();
		}

		/** Enter/Space activation for the keyboard-reachable balance chip. */
		function balanceSetupKeyDown(event) {
			if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) activateBalanceSetup(event);
		}

		/** Follow the recharge link without toggling the provider card. */
		function rechargeClick(event) {
			if (event && typeof event.stopPropagation === "function") event.stopPropagation();
		}

		/** Idle backoff: consecutive identical payloads stretch the poll gap. */
		const POLL_STEPS_MS = [30_000, 45_000, 60_000, 90_000, 120_000];
		/**
		 * The current-provider marker follows an automatic failover, so it needs a
		 * faster first few reads than the quota poll — but once the route has been
		 * stable it settles into the same idle rhythm instead of waking the
		 * renderer every 5 s for as long as the widget is visible.
		 */
		const FAILOVER_POLL_STEPS_MS = [5_000, 5_000, 15_000, 30_000, 60_000];
		/** Follow-up cap: stop chasing a background refresh after 3 tries. */
		const STALE_FOLLOW_UPS_MAX = 3;

		/** Cross-component ping: a settings save asks the widget to reload now. */
		const usageRefreshStore = {
			listeners: new Set(),
			publish() {
				for (const listener of this.listeners) listener();
			},
			subscribe(listener) {
				this.listeners.add(listener);
				return () => this.listeners.delete(listener);
			}
		};


	/**
	 * Local error boundary for the sidebar widget. The host's slot boundary is
	 * sticky (a crashed entry stays blank until the plugin is re-registered),
	 * so a render error is caught here instead: the card shows a retry control
	 * and remounts the widget on the next click. Only a real React has
	 * `Component`; the test harness has no class support and gets the bare
	 * widget (the boundary then simply is the widget).
	 */
	const WidgetBoundary = typeof react.Component === "function"
		? class WidgetBoundaryImpl extends react.Component {
			constructor(props) {
				super(props);
				this.state = { error: null };
			}

			static getDerivedStateFromError(error) {
				return { error };
			}

			componentDidCatch(error) {
				try {
					console.error("dsh-multi-provider-usage: widget crashed:", error);
				} catch (_error) {
					// logging is best-effort
				}
			}

			dismiss() {
				this.setState({ error: null });
			}

			render() {
				const error = this.state.error;
				if (error === null) return react.createElement(Widget, this.props);
				const t = this.props && typeof this.props.t === "function" ? this.props.t : fallbackT;
				return react_jsx_runtime.jsx("div", {
					className: "dpu-err dpu-retry",
					role: "button",
					tabIndex: 0,
					title: t("error.retry"),
					onClick: () => this.dismiss(),
					onKeyDown: (event) => {
						if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) {
							if (typeof event.preventDefault === "function") event.preventDefault();
							this.dismiss();
						}
					},
					children: t("widget.crashed")
				});
			}
		}
		: Widget;
	// ── widget component ──────────────────────────────────────────────
		/**
		 * All enabled providers are stacked in one column. Each provider header
		 * collapses/expands its own body; collapse state is persisted locally.
		 * @param {{ wide?: boolean, t?: Function }} props - owner share from the
		 * sidebar (`sidebar.footer.action` is rendered with `{ wide }`) plus the
		 * locale translate seat declared by this registration.
		 */
		function Widget(props) {
			const t = props.t || ((key) => key);
			const [data, setData] = react.useState(null);
			const [error, setError] = react.useState(null);
			const [stamp, setStamp] = react.useState(0);
			const [collapsed, setCollapsed] = react.useState(readCollapsedProviders);
			const [balanceDeltas, setBalanceDeltas] = react.useState({});
			// "Now" for the peak chips (GLM, Command Code and OpenCode GO's DeepSeek
			// models). The quota payload carries no peak state, so it is derived from
			// the clock and re-read on a minute-aligned tick.
			const [nowMs, setNowMs] = react.useState(() => Date.now());
			/** When the last non-stale document arrived (0 until the first read). */
			const [lastFreshAt, setLastFreshAt] = react.useState(0);
			// DSH-managed update flow: null (idle) → "confirm" → "running" →
			// "done" | "restart" | "failed". The plugin never replaces its own
			// files; DSH's plugin manager performs the update on the user's click.
			const [updateRun, setUpdateRun] = react.useState(null);
			const updateBusyRef = react.useRef(false);
			const previousBalancesRef = react.useRef(null);
			const deltaTimersRef = react.useRef(new Map());
			const lastBodyRef = react.useRef("");
			const etagRef = react.useRef(null);
			const followUpRef = react.useRef(null);
			const followUpCountRef = react.useRef(0);
			const pollStepRef = react.useRef(0);
			/** True while a document is on screen (cleared whenever a read fails). */
			const hasDataRef = react.useRef(false);
			/** True while the document on screen is the host's last good (stale) answer. */
			const staleRef = react.useRef(false);
			/** A card with a peak schedule is on screen, so its chip needs a live clock. */
			const peakShown = Array.isArray(data?.providers)
				&& data.providers.some((provider) => provider && (provider.id === "glm" || provider.id === "command-code" || provider.id === "opencode-go"));

			// A pending confirmation reverts on its own, so the badge never sits in
			// a confirmation state the user has forgotten about.
			react.useEffect(() => {
				if (!updateRun || updateRun.phase !== "confirm") return undefined;
				const timer = window.setTimeout(() => {
					setUpdateRun((current) => (current && current.phase === "confirm" ? null : current));
				}, 8000);
				return () => { window.clearTimeout(timer); };
			}, [updateRun && updateRun.phase]);

			react.useEffect(() => {
				let alive = true;
				/** True when the tab is hidden (guarded for hosts without DOM). */
				const isHidden = () => typeof document !== "undefined" && document.hidden === true;
				// One pending poll slot at a time: every tick re-slots before it
				// fires, so extra loads (follow-up, visibility, force) never fork
				// the chain. Extra loads do not reschedule the chain themselves.
				let pollTimer = null;
				const clearPollTimer = () => {
					if (pollTimer !== null) {
						window.clearTimeout(pollTimer);
						pollTimer = null;
					}
				};
				const schedulePoll = () => {
					clearPollTimer();
					if (alive) {
						pollTimer = window.setTimeout(() => {
							pollTimer = null;
							// A hidden tab keeps no poll chain: nobody is looking at
							// the numbers, and waking up only to skip the load is
							// wasted work. Visibility restarts the chain below.
							if (isHidden()) return;
							schedulePoll();
							void load(false);
						}, POLL_STEPS_MS[pollStepRef.current]);
					}
				};
				/** Same document as on screen: keep it and step the backoff. */
				const markUnchanged = () => {
					pollStepRef.current = Math.min(pollStepRef.current + 1, POLL_STEPS_MS.length - 1);
					schedulePoll();
				};
				/** Data changed or errored: drop the backoff, next slot at base. */
				const markChanged = () => {
					pollStepRef.current = 0;
					schedulePoll();
				};
				// Overlapping loads (poll tick + stale follow-up + manual refresh)
				// must not settle last-wins: a slow stale answer would overwrite
				// newer numbers already on screen. A monotonic sequence lets only
				// the most recent start commit.
				let loadSeq = 0;
				const load = async (force) => {
					// A hidden tab has nobody looking at the numbers: skip the poll
					// and catch up the moment it becomes visible again.
					if (isHidden() && !force) return;
					const seq = ++loadSeq;
					try {
						const url = "/provider-usage/usage" + (force ? "?refresh=1" : "");
						// A forced read means "re-read upstream and answer 200": the
						// stale validator must not turn it into a 304 that leaves a
						// failed panel without data.
						const headers = force || etagRef.current === null ? undefined : { "if-none-match": etagRef.current };
						const res = await fetch(url, { cache: "no-store", headers });
						if (!alive || seq !== loadSeq) return;
						if (res.status === 304) {
							// Unchanged per the host ETag: what is on screen is current.
							// Feed the backoff and skip the body entirely — unless the
							// screen holds no document (an earlier read failed), which a
							// 304 cannot prove current: drop the validator and refetch
							// once. A forced read carries no validator, so its 304 can
							// only come from a misbehaving intermediary and is not retried.
							if (!hasDataRef.current && !force) {
								etagRef.current = null;
								void load(true);
								return;
							}
							// A stale document that comes back unchanged means the host
							// is still refreshing upstream: keep the 4 s follow-up and
							// the base poll instead of backing off as if it were fresh.
							if (staleRef.current && !force && followUpCountRef.current < STALE_FOLLOW_UPS_MAX) {
								followUpCountRef.current += 1;
								if (followUpRef.current !== null) window.clearTimeout(followUpRef.current);
								followUpRef.current = window.setTimeout(() => {
									followUpRef.current = null;
									void load(false);
								}, 4000);
								pollStepRef.current = 0;
								schedulePoll();
								return;
							}
							markUnchanged();
							setLastFreshAt(Date.now());
							return;
						}
						const json = await res.json().catch(() => null);
						if (!alive || seq !== loadSeq) return;
						const etag = res.headers && typeof res.headers.get === "function" ? res.headers.get("etag") : null;
						etagRef.current = typeof etag === "string" && etag.length > 0 ? etag : null;
						const jsonProviders = json !== null && typeof json === "object" && Array.isArray(json.providers) ? json.providers : null;
						// Nothing enabled is a configuration state, not a failure. Current
						// hosts answer it as 200 with an empty provider list; older ones
						// answered 502 with the known "no providers enabled" string, which
						// must not surface as an English failure line. A 502 with any other
						// error text (a host exception also sends empty lists) stays an
						// error so its message is not hidden.
						const noProviders = jsonProviders !== null && jsonProviders.length === 0
							&& Array.isArray(json.enabled) && json.enabled.length === 0
							&& (res.status === 200 || json.error === "no providers enabled");
						if (json === null || (typeof json.error === "string" && (jsonProviders === null || jsonProviders.length === 0))) {
								if (noProviders) {
									setData(json);
									staleRef.current = json.servedStale === true;
									// A document can carry providers and a top-level error at once (all
									// providers failed but the host still answered); show both.
									setError(null);
									if (json.servedStale !== true) setLastFreshAt(Date.now());
									lastBodyRef.current = JSON.stringify(json);
									hasDataRef.current = true;
									markChanged();
							} else {
								setError(asText(json?.error) || "HTTP " + res.status);
								setData(null);
								staleRef.current = false;
								hasDataRef.current = false;
								markChanged();
							}
						} else {
							const providers = jsonProviders !== null ? jsonProviders : [];
							if (json.servedStale !== true) setLastFreshAt(Date.now());
							const body = JSON.stringify(json);
							if (body === lastBodyRef.current && hasDataRef.current) {
								// Byte-identical document and it is already on screen: skip
								// the re-render and the balance-delta bookkeeping, and let
								// the poll back off. Without data on screen (a failed read)
								// the identical body is the recovery: render it below.
								markUnchanged();
							} else {
								lastBodyRef.current = body;
								staleRef.current = json.servedStale === true;
								const previous = previousBalancesRef.current;
								previousBalancesRef.current = balancesFromProviders(providers);
								if (previous !== null) {
									const changes = balanceDeltasBetween(previous, providers);
									const ids = Object.keys(changes);
									if (ids.length > 0) {
										const stamped = {};
										for (const id of ids) stamped[id] = { ...changes[id], seq: Date.now() + Math.random() };
										setBalanceDeltas((current) => ({ ...current, ...stamped }));
										for (const id of ids) {
											const existing = deltaTimersRef.current.get(id);
											if (existing !== undefined) window.clearTimeout(existing);
											const seq = stamped[id].seq;
											const timer = window.setTimeout(() => {
												setBalanceDeltas((current) => {
													if (current[id]?.seq !== seq) return current;
													const next = { ...current };
													delete next[id];
													return next;
												});
												deltaTimersRef.current.delete(id);
											}, 6000);
											deltaTimersRef.current.set(id, timer);
										}
									}
								}
								setData(json);
								// A document can carry providers and a top-level error at once (every
								// provider failed but the host still answered); keep the cards and show it.
								setError(typeof json.error === "string" && json.error !== "" ? asText(json.error) : null);
								hasDataRef.current = true;
								markChanged();
							}
							if (json.servedStale === true) {
								// The host answered with last-known data while refreshing
								// upstream behind this response: catch up shortly. The cap
								// stops the chase if upstream stays slow; any fresh
								// document resets the counter.
								pollStepRef.current = 0;
								if (followUpCountRef.current < STALE_FOLLOW_UPS_MAX) {
									followUpCountRef.current += 1;
									if (followUpRef.current !== null) window.clearTimeout(followUpRef.current);
									followUpRef.current = window.setTimeout(() => {
										followUpRef.current = null;
										void load(false);
									}, 4000);
								}
							} else {
								followUpCountRef.current = 0;
							}
						}
				} catch (e) {
					if (!alive || seq !== loadSeq) return;
					setError(asText(e && e.message) || String(e));
					setData(null);
					staleRef.current = false;
					hasDataRef.current = false;
					markChanged();
				}
			};
				// The manual refresh forces one immediate upstream read; the poll
				// chain then rides the host cache, with the idle backoff stepping
				// the gap up to two minutes while nothing changes.
				load(stamp > 0);
				schedulePoll();
				const onVisibility = () => {
					if (!document.hidden) {
						markChanged();
						void load(false);
					}
				};
				document.addEventListener("visibilitychange", onVisibility);
				return () => {
					alive = false;
					clearPollTimer();
					if (followUpRef.current !== null) {
						window.clearTimeout(followUpRef.current);
						followUpRef.current = null;
					}
					document.removeEventListener("visibilitychange", onVisibility);
				};
			}, [stamp]);
			react.useEffect(() => () => {
				for (const timer of deltaTimersRef.current.values()) window.clearTimeout(timer);
				deltaTimersRef.current.clear();
			}, []);

			react.useEffect(() => usageRefreshStore.subscribe(() => setStamp((n) => n + 1)), []);

			// Peak state changes only on a minute boundary (:00), so one
			// minute-aligned timeout is enough. A plain interval would keep a timer
			// alive for every host with a peak-hours card; this one exists only
			// while such a card does, and a returned tab catches up immediately.
			react.useEffect(() => {
				if (!peakShown || typeof window === "undefined" || typeof window.setTimeout !== "function") return undefined;
				let alive = true;
				let timer = null;
				const tick = () => {
					if (!alive) return;
					if (timer !== null) {
						window.clearTimeout(timer);
						timer = null;
					}
					const now = Date.now();
					setNowMs(now);
					timer = window.setTimeout(tick, 60_000 - (now % 60_000) + 25);
				};
				const onVisible = () => {
					if (typeof document === "undefined" || document.hidden !== true) tick();
				};
				tick();
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisible);
				}
				return () => {
					alive = false;
					if (timer !== null) window.clearTimeout(timer);
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisible);
					}
				};
			}, [peakShown]);

			// The quota document polls slowly (30 s, backing off when unchanged),
			// but the current-provider marker must follow an automatic failover.
			// A tiny same-origin status read keeps that marker fresh without
			// forcing the providers upstream again.
			const failoverLive = data !== null && data.failover !== null
				&& typeof data.failover === "object"
				&& data.failover.enabled === true;
			react.useEffect(() => {
				if (!props.wide || !failoverLive) return undefined;
				if (typeof window === "undefined" || typeof window.setTimeout !== "function") return undefined;
				let alive = true;
				let timer = null;
				let generation = 0;
				// An unchanged status must not keep polling at 5 s forever, but a
				// conversation that is streaming must stay fresh: reset the
				// backoff while any session reports `running`.
				let step = 0;
				const hidden = () => typeof document !== "undefined" && document.hidden === true;
				const mergeStatus = (status) => {
					const next = status && status.current;
					const hasCurrent = next && typeof next.provider === "string" && typeof next.model === "string";
					const sessions = Array.isArray(status?.currentSessions) ? status.currentSessions : null;
					if (!hasCurrent && sessions === null) return;
					if (sessions !== null && sessions.some((entry) => entry && entry.running === true)) step = 0;
					setData((prev) => {
						if (prev === null || typeof prev !== "object") return prev;
						const old = prev.failover && typeof prev.failover === "object" ? prev.failover : {};
						const merged = { ...old };
						let changed = false;
						if (hasCurrent) {
							const previous = old.current;
							const sameRoute = previous && previous.provider === next.provider && previous.model === next.model;
							const oldAt = previous && typeof previous.at === "string" ? Date.parse(previous.at) : Number.NaN;
							const nextAt = typeof next.at === "string" ? Date.parse(next.at) : Number.NaN;
							const older = Number.isFinite(oldAt) && Number.isFinite(nextAt) && nextAt < oldAt;
							if (!sameRoute && !older) {
								merged.current = next;
								changed = true;
							}
						}
						if (sessions !== null) {
							// The status route is authoritative for which conversations are
							// in use; replace the whole list so a finished conversation
							// disappears instead of lingering until the quota poll.
							const before = JSON.stringify(old.currentSessions ?? null);
							const after = JSON.stringify(sessions);
							if (before !== after) {
								merged.currentSessions = sessions;
								changed = true;
							}
						}
						return changed ? { ...prev, failover: merged } : prev;
					});
				};
				const readCurrent = async () => {
					if (hidden()) return;
					const mine = ++generation;
					try {
						const res = await fetch("/provider-usage/failover", { cache: "no-store" });
						if (!alive || !res || res.ok === false) return;
						const json = await res.json().catch(() => null);
						if (!alive || mine !== generation || json === null || typeof json !== "object") return;
						mergeStatus(json.status);
					} catch {
						// The marker is best-effort: the normal quota poll still renders.
					}
				};
				const nextDelay = () => FAILOVER_POLL_STEPS_MS[Math.min(step, FAILOVER_POLL_STEPS_MS.length - 1)];
				const schedule = () => {
					if (!alive) return;
					timer = window.setTimeout(() => {
						timer = null;
						void readCurrent().finally(() => {
							step += 1;
							schedule();
						});
					}, nextDelay());
				};
				const onVisible = () => {
					if (hidden()) return;
					// Coming back to the tab is exactly when a switch may have
					// happened unnoticed: read now and drop a pending slow step
					// instead of waiting out the backed-off delay.
					step = 0;
					if (timer !== null) {
						window.clearTimeout(timer);
						timer = null;
					}
					void readCurrent();
					schedule();
				};
				void readCurrent();
				schedule();
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisible);
				}
				return () => {
					alive = false;
					if (timer !== null) window.clearTimeout(timer);
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisible);
					}
				};
			}, [props.wide, failoverLive]);

			const providers = orderedProviders(data);
			const currentRoute = data && data.failover && data.failover.current
				&& typeof data.failover.current.provider === "string"
				&& typeof data.failover.current.model === "string"
				? data.failover.current
				: null;
			// Several conversations may use different models at once. Mark every
			// route that is actually in use; the single global `current` marker is
			// only a fallback for an idle widget or an older host half.
			const liveRoutes = currentRoutes(data && data.failover);
			const badgeRoutes = liveRoutes.length > 0
				? liveRoutes
				: currentRoute === null
					? []
					: [{
						provider: currentRoute.provider,
						model: currentRoute.model,
						usage: typeof currentRoute.usage === "string" ? currentRoute.usage : "",
						count: 1,
						running: false
					}];
			const multiCurrent = badgeRoutes.length > 1;

			// The next set is computed from the rendered state and persisted outside
			// the updater: React may invoke updaters twice (StrictMode), and a side
			// effect there would write stale or duplicate values.
			const toggleProvider = (id) => {
				const next = new Set(collapsed);
				if (next.has(id)) next.delete(id);
				else next.add(id);
				setCollapsed(next);
				storeCollapsedProviders(next);
			};

			/** Click/keyboard retry: force one fresh upstream read for all cards. */
			const forceRefresh = () => setStamp((n) => n + 1);
			const retryKeyDown = (event) => {
				if (event && (event.key === "Enter" || event.key === " " || event.key === "Spacebar")) {
					if (typeof event.preventDefault === "function") event.preventDefault();
					forceRefresh();
				}
			};

			// Collapsed rail: a single compact badge summarising all providers.
			if (!props.wide) {
				const maxPct = providers.reduce((max, provider) => {
					const pct = primaryPercent(provider);
					return pct !== null && (max === null || pct > max) ? pct : max;
				}, null);
				const title = error !== null
					? error
					: providers.length === 0 ? t("rail.plain") : t("rail.all", { summary: railSummary(t, providers) });
				return react_jsx_runtime.jsx("div", {
					className: "dpu-rail",
					title: title,
					children: maxPct === null ? (providers.length === 0 ? "—" : t("rail.plain")) : formatPercent(maxPct) + "%"
				});
			}

			const sections = providers.map((provider) => {
				const isCollapsed = collapsed.has(provider.id);
				const pctText = providerPctText(provider);
				const balanceText = formatBalanceShort(t, provider);
				const balance = provider.balance && typeof provider.balance.amount === "number" ? provider.balance : null;
				const delta = balanceDeltas[provider.id] && typeof balanceDeltas[provider.id].amount === "number" ? balanceDeltas[provider.id] : null;
				const showDelta = delta !== null && Math.abs(delta.amount) >= 0.005;
				const balanceClass = "dpu-provider-balance" + (showDelta ? " dpu-hit" : "") + balanceTone(balance);
				// Command Code's balance is purchased + free credits; name the
				// composition in the tooltip so the single number stays honest.
				const balanceDetails = balance && balance.details && typeof balance.details === "object" && typeof balance.details.purchased === "number"
					? t("balance.details.extra", {
						purchased: formatMoney({ amount: balance.details.purchased, currency: balance.currency }),
						free: formatMoney({ amount: typeof balance.details.free === "number" ? balance.details.free : 0, currency: balance.currency })
					})
					: "";
				const balanceTitle = showDelta
					? t("balance.delta.title", {
						from: formatMoney({ amount: delta.from, currency: delta.currency }),
						to: formatMoney({ amount: delta.to, currency: delta.currency })
					})
					: t("balance.title", { amount: balanceText, source: balance ? asText(balance.source) : "" }) + (balanceDetails === "" ? "" : " · " + balanceDetails);
				const rawBalanceError = provider.meta && typeof provider.meta.balanceError === "string" ? provider.meta.balanceError : "";
				// No console credential (or an API-key-only / expired login) is
				// actionable, not a failure: the header shows a "set up balance"
				// chip that opens the plugin settings. Its tooltip carries the
				// precise host reason when one exists.
				const balanceSetup = isBalanceSetupError(provider);
				const balanceSetupTitle = rawBalanceError === "" ? t("balance.setup.title") : t("balance.setup.title") + " · " + rawBalanceError;
				const balanceError = rawBalanceError !== "" && !balanceSetup ? rawBalanceError : "";
				// Command Code: credits answered without either credit pool, so
				// there is no top-up balance to show (it is not a config problem).
				const balanceMissing = provider.meta && provider.meta.balanceMissing === true;
				// A low OpenCode prepaid balance that the console says can be
				// topped up becomes a direct console link instead of a dead number.
				const canRecharge = balance !== null
					&& balanceTone(balance) !== ""
					&& balance.details !== null && typeof balance.details === "object"
					&& (balance.details.canPurchaseCredits === true || balance.details.canEnableAutoRecharge === true);

				const accountName = provider.account && typeof provider.account.name === "string" ? provider.account.name.trim() : "";
				const planName = provider.plan && typeof provider.plan.name === "string" ? provider.plan.name.trim() : "";
				const fallback = provider.fallback && typeof provider.fallback === "object" ? provider.fallback : null;
				const regionKind = providerRegionKind(provider);
				const matchedRoutes = badgeRoutes.filter((route) => route.usage === provider.id || route.provider === provider.id);
				const isCurrent = matchedRoutes.length > 0;
				const currentBadge = isCurrent ? react_jsx_runtime.jsx("span", {
					className: "dpu-badge dpu-current",
					title: multiCurrent
						? t("widget.inuse.title", {
							n: matchedRoutes.reduce((total, route) => total + route.count, 0),
							routes: matchedRoutes.map((route) => route.provider + "/" + route.model).join(", ")
						})
						: t("widget.current.title", { provider: matchedRoutes[0].provider, model: matchedRoutes[0].model }),
					children: t(multiCurrent ? "widget.inuse" : "widget.current")
				}, "current") : null;

				const accountBadge = accountName === "" ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-account",
					title: t("widget.account.title", { name: accountName }),
					children: accountName
				}, "account");
				const planBadge = planName === "" || planName.length > 12 ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-plan",
					title: planBadgeTitle(t, provider, planName),
					children: planName
				}, "plan");
				const fallbackBadge = fallback === null ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-badge",
					title: fallbackTitle(t, fallback, provider.source),
					children: t("widget.fallback")
				}, "fallback");
				// GLM, Kimi Code and MiniMax each ship as an international and a
				// China plan; say which one answered so auto mode is never a guess.
				const regionBadge = regionKind === "" ? null : react_jsx_runtime.jsx("span", {
					className: "dpu-badge",
					title: providerRegionLabel(t, provider),
					children: t("region." + regionKind)
				}, "region");

				const rows = [];
				if (provider.status === "ok") {
					for (const win of providerWindows(provider)) {
						const elapsed = timeElapsedFraction(win.resetsAt, win.windowMs);
						const statusChip = windowStatusText(t, win);
						const usageText = formatUsagePair(t, win);
						// Token totals are a bottom summary (providerTokenLine);
						// the row only carries a used/cap metric when one exists.
						const metricText = usageText;
						const metricTitle = usageMetricTitle(t, win, usageText);
						// The projected exhaustion date follows the window's metric
						// (OpenCode GO reports it for weekly and monthly; Command
						// Code's monthly projection is the legacy single one).
						const projectionText = windowProjectionText(t, win, provider.meta);
						rows.push(react_jsx_runtime.jsx("div", {
							className: "dpu-row",
							children: [
								react_jsx_runtime.jsx("div", {
									className: "dpu-row-label",
									children: [
										react_jsx_runtime.jsx("b", { children: windowLabel(t, win) }),
										...(metricText === "" ? [] : [react_jsx_runtime.jsx(MetricTip, {
											className: "dpu-row-tokens" + (projectionText === "" ? "" : " dpu-inline"),
											text: metricTitle,
											children: metricText
										})]),
										...(projectionText === "" ? [] : [react_jsx_runtime.jsx("span", {
											className: "dpu-row-projection",
											title: t("window.projection.title"),
											children: projectionText
										})]),
										react_jsx_runtime.jsx("span", {
											className: "dpu-row-time",
											title: timeSlotTitle(t, win),
											children: timeSlotText(t, win)
										}),
										react_jsx_runtime.jsx("span", {
											className: "dpu-row-value",
											children: [
												react_jsx_runtime.jsx("b", { children: formatPercent(win.percent) + "%" }),
												statusChip === "" ? null : react_jsx_runtime.jsx("span", {
													className: windowStatusClass(win.status),
													children: statusChip
												})
											]
										})
									]
								}),
								react_jsx_runtime.jsx("div", {
									className: "dpu-meta",
									children: [
										react_jsx_runtime.jsx("div", {
											className: "dpu-bars",
											children: [
												react_jsx_runtime.jsx("div", {
													className: "dpu-track",
													children: react_jsx_runtime.jsx("div", {
														className: "dpu-fill",
														style: {
															width: Math.max(0, Math.min(100, Number.isFinite(win.percent) ? win.percent : 0)) + "%",
															// A non-zero share below one pixel of track used to
															// vanish entirely; keep a sliver so "a little usage"
															// never reads as "no usage".
															...(win.percent > 0 ? { minWidth: "2px" } : {}),
															background: fillColor(win.percent)
														}
													})
												}),
												elapsed === null ? null : react_jsx_runtime.jsx("div", {
													className: "dpu-timetrack",
													title: t("time.elapsed.title", { pct: Math.round(elapsed * 100), rest: Math.round((1 - elapsed) * 100) }),
													children: [
														react_jsx_runtime.jsx("div", {
															className: "dpu-timeelapsed",
															style: { width: (elapsed * 100) + "%" }
														}),
														react_jsx_runtime.jsx("div", {
															className: "dpu-timeremain",
															style: { width: ((1 - elapsed) * 100) + "%" }
														})
													]
												})
											]
										})
									]
								})
							]
						}, win.key));
					}
				}

				const body = [];
				if (provider.status === "error") {
					const message = asText(provider.error) || t("status.error");
					// An account that simply lacks the OpenCode GO subscription
					// gets an actionable, localized line; the raw vendor answer
					// stays in the tooltip for diagnostics.
					const text = provider.code === "no-subscription" ? t("error.no-subscription") : message;
					body.push(react_jsx_runtime.jsx("div", {
						className: "dpu-provider-error dpu-retry",
						role: "button",
						tabIndex: 0,
						title: message + " · " + t("error.retry"),
						onClick: forceRefresh,
						onKeyDown: retryKeyDown,
						children: text
					}, "error"));
				} else if (rows.length === 0) {
					body.push(react_jsx_runtime.jsx("div", { className: "dpu-provider-error", children: t("widget.noData") }, "empty"));
				} else {
					body.push(react_jsx_runtime.jsx(react.Fragment, { children: rows }, "rows"));
				}
				// OpenCode GO / Command Code move their monthly token total here,
				// under the windows, matching GLM's seven-day summary line.
				const tokenSummary = providerTokenLine(t, provider);
				if (tokenSummary !== null) body.push(tokenSummary);
				// GLM, Command Code (DeepSeek models) and OpenCode GO (its DeepSeek
				// models only) name their peak window in a footer, plus whether
				// "now" falls inside it: off-peak reads as a neutral chip, peak as
				// an amber one.
				// GLM's seven-day cache/off-peak summary and its available reset
				// cards sit between the quota rows and the peak-hours footer. They
				// share one wrapping row so the card stays a single line while
				// there is room and falls back to two lines on narrow widths.
				const stats = glmStatsLine(t, provider.meta);
				const resets = glmResetLine(t, provider.meta);
				if (stats !== null && resets !== null) {
					body.push(react_jsx_runtime.jsx("div", {
						className: "dpu-glm-meta",
						children: [stats, resets]
					}, "glm-meta"));
				} else if (stats !== null) {
					body.push(stats);
				} else if (resets !== null) {
					body.push(resets);
				}
				const peak = peakHintFor(provider.id, t, nowMs);
				if (peak !== null) body.push(peak);

				const balanceBadge = balance !== null || showDelta
					? canRecharge
						? react_jsx_runtime.jsx("a", {
							className: balanceClass + " dpu-recharge",
							title: t("balance.recharge.title"),
							href: OPENCODE_CONSOLE_URL,
							target: "_blank",
							rel: "noreferrer",
							onClick: rechargeClick,
							children: showDelta && balance !== null
								? react_jsx_runtime.jsx(AnimatedBalance, {
									value: balance.amount,
									currency: balance.currency,
									delta
								})
								: showDelta ? formatSignedMoney(delta) : balanceText
						}, "balance")
						: react_jsx_runtime.jsx("span", {
							className: balanceClass,
							title: balanceTitle,
							children: showDelta && balance !== null
								? react_jsx_runtime.jsx(AnimatedBalance, {
									value: balance.amount,
									currency: balance.currency,
									delta
								})
								: showDelta ? formatSignedMoney(delta) : balanceText
						}, "balance")
					: balanceError !== ""
						? react_jsx_runtime.jsx("span", {
							className: "dpu-provider-balance dpu-muted",
							title: t("balance.none.title", { error: balanceError }),
							children: t("balance.none")
						}, "balance-error")
						: balanceSetup
							? react_jsx_runtime.jsx("span", {
								className: "dpu-balance-setup",
								role: "button",
								tabIndex: 0,
								title: balanceSetupTitle,
								onClick: activateBalanceSetup,
								onKeyDown: balanceSetupKeyDown,
								children: t("balance.setup")
							}, "balance-setup")
							: balanceMissing
								? react_jsx_runtime.jsx("span", {
									className: "dpu-provider-balance dpu-muted",
									title: t("balance.missing.title"),
									children: t("balance.missing")
								}, "balance-missing")
								: null;
				const deltaChip = showDelta
					? react_jsx_runtime.jsx("span", {
						className: "dpu-balance-float " + (delta.amount < 0 ? "dpu-down-text" : "dpu-up-text"),
						title: balanceTitle,
						children: formatDeltaShort(delta)
					}, "delta")
					: null;

				return react_jsx_runtime.jsx("div", {
					className: "dpu-provider" + (isCurrent ? " dpu-current-provider" : ""),
					children: [
						// The header is a row: the collapse button and, beside it, the balance
						// controls. A link or a role="button" control must never sit inside a
						// <button> (invalid HTML, and its click toggled the card as well).
						react_jsx_runtime.jsx("div", {
							className: "dpu-provider-row",
							children: [
								react_jsx_runtime.jsx("button", {
									type: "button",
									className: "dpu-provider-head",
									onClick: () => toggleProvider(provider.id),
									title: providerTitle(t, provider),
									"aria-expanded": !isCollapsed,
									children: [
								providerLogo(provider),
								react_jsx_runtime.jsx("span", {
									className: "dpu-provider-name",
									children: provider.name || t("provider." + provider.id)
								}),
								currentBadge,
								accountBadge,
								planBadge,
								fallbackBadge,
								regionBadge,
								react_jsx_runtime.jsx("span", {
									className: "dpu-provider-pct",
									children: pctText
								})
							]
						}, "head"),
						balanceBadge === null && deltaChip === null ? null : react_jsx_runtime.jsx("div", {
							className: "dpu-provider-side",
							children: [balanceBadge, deltaChip]
						}, "side")
							]
						}, "row"),
						isCollapsed ? null : react_jsx_runtime.jsx("div", { className: "dpu-provider-body", children: body }, "body")
					]
				}, provider.id);
			});

			// DSH owns the update: the badge only drives its plugin manager. A
			// version this browser already applied stays hidden until the Host
			// restarts and reports it as the current version. Only a copy the host
			// explicitly reports as manager-owned (`managed: true`) gets the button:
			// a linked checkout, and any copy whose install source the host cannot
			// name, gets the restart/manual hint instead of an update that must fail.
			const updateMeta = data && typeof data.update === "object" ? data.update : null;
			const updateLatest = updateMeta !== null && updateMeta.available === true
				&& typeof updateMeta.latest === "string" && updateMeta.latest !== ""
				? updateMeta.latest
				: "";
			const updateManaged = updateMeta !== null && updateMeta.managed === true;
			const localUpdate = updateMeta !== null
				&& (updateMeta.restartRequired === true || (!updateManaged && updateLatest !== ""))
				? localUpdateBadge(t, updateMeta)
				: null;
			const updateInfo = localUpdate === null && updateLatest !== "" && updateManaged && (updateRun !== null || readAppliedUpdateVersion() !== updateLatest)
				? { latest: updateLatest }
				: null;
			const updateText = updateBadge(t, updateInfo, updateRun);

			/** Badge click: confirm once, then let DSH's plugin manager update. */
			const updateAction = async () => {
				if (updateInfo === null) return;
				if (updateRun && updateRun.phase === "done") {
					// The update is installed: the reload is what makes the new
					// client bundle active, so the badge's click does it instead
					// of doing nothing.
					try {
						if (typeof window !== "undefined" && window.location) window.location.reload();
					} catch (_error) {
						// an embedding host without a reloadable location: no-op
					}
					return;
				}
				if (updateRun && updateRun.phase === "restart") return;
				if (updateRun && updateRun.phase === "failed") {
					openPluginUpdateTarget();
					return;
				}
				const version = updateInfo.latest;
				if (!updateRun || updateRun.phase !== "confirm") {
					setUpdateRun({ phase: "confirm", version });
					return;
				}
				if (updateBusyRef.current) return;
				updateBusyRef.current = true;
				setUpdateRun({ phase: "running", version, step: "checking" });
				try {
					const outcome = await requestDshUpdate(pluginContext, version, (progress) => {
						const step = progress && typeof progress.step === "string" ? progress.step : "checking";
						setUpdateRun({ phase: "running", version, step });
					});
					if (outcome.ok) markUpdateApplied(version);
					if (outcome.ok && outcome.restartRequired) {
						setUpdateRun({ phase: "restart", version });
						return;
					}
					if (outcome.ok) {
						setUpdateRun({ phase: "done", version });
						return;
					}
					if (outcome.reason === "unavailable" && openPluginUpdateTarget()) {
						setUpdateRun(null);
						return;
					}
					const message = outcome.reason === "unavailable"
						? t("update.failed.unavailable")
						: (outcome.message || "");
					setUpdateRun({ phase: "failed", version, message, reason: outcome.reason });
				} finally {
					updateBusyRef.current = false;
				}
			};

			const failoverText = failoverNotice(t, data && data.failover);

			return react_jsx_runtime.jsx("div", {
				className: "dpu-widget",
				children: [
					react_jsx_runtime.jsx("div", {
						className: "dpu-head",
						children: [
							react_jsx_runtime.jsx("div", {
								className: "dpu-headleft",
								children: [
									react_jsx_runtime.jsx("span", { className: "dpu-brand", children: t("widget.brand") }),
									failoverText === "" ? null : react_jsx_runtime.jsx(FailoverBadge, {
										className: "dpu-failover",
										text: failoverText,
										detail: failoverDetail(t, data && data.failover)
									})
								]
							}),
							react_jsx_runtime.jsx("div", {
								className: "dpu-headright",
								children: [
									(localUpdate === null
										? null
										: react_jsx_runtime.jsx(InstantTip, {
											className: "dpu-update",
											text: localUpdate.title,
											maxWidth: 300,
											children: localUpdate.text
										})),
									(updateInfo === null
										? null
										: react_jsx_runtime.jsx("button", {
											type: "button",
											className: "dpu-update",
											"data-phase": updateRun ? updateRun.phase : undefined,
											onClick: updateAction,
											title: updateText.title,
											"aria-label": updateText.title,
											children: updateText.text
										})),
									(data && data.servedStale === true
										? react_jsx_runtime.jsx("span", {
											className: "dpu-stale",
											title: t("widget.stale.title", {
												time: lastFreshAt > 0 ? new Date(lastFreshAt).toLocaleTimeString() : "—"
											}),
											children: t("widget.stale")
										})
										: null),
									react_jsx_runtime.jsx("button", {
										type: "button",
										className: "dpu-refresh",
										onClick: () => setStamp((n) => n + 1),
										title: lastFreshAt > 0
											? t("refresh.last", { time: new Date(lastFreshAt).toLocaleTimeString() })
											: undefined,
										children: t("refresh")
									}),
									react_jsx_runtime.jsx("button", {
										className: "dpu-settings",
										onClick: openPluginSettings,
										title: t("settings.title"),
										children: t("settings")
									})
								]
							})
						]
					}),
					sections.length > 0 ? react_jsx_runtime.jsx("div", { className: "dpu-providers", children: sections }) : null,
					error ? react_jsx_runtime.jsx("div", {
						className: "dpu-err dpu-retry",
						role: "button",
						tabIndex: 0,
						title: t("error.retry"),
						onClick: forceRefresh,
						onKeyDown: retryKeyDown,
						children: error
					}) : null,
					!error && data === null ? react_jsx_runtime.jsx("div", { className: "dpu-ok", children: t("loading") }) : null,
					data !== null && providers.length === 0
						? react_jsx_runtime.jsx("div", { className: "dpu-err", children: t("noProviders") })
						: null
				]
			});
		}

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

		function Field(props) {
			return react_jsx_runtime.jsx("label", {
				style: PS.field,
				children: [
					react_jsx_runtime.jsx("span", { style: PS.fieldLabel, children: props.label }),
					props.children
				]
			});
		}

		function StatusLine(props) {
			return react_jsx_runtime.jsx("div", {
				style: props.error ? PS.err : PS.status,
				children: props.children
			});
		}

		/**
		 * Copy a short text, preferring the async clipboard and falling back to
		 * a hidden selection for shells that only ship `execCommand`. Returns a
		 * boolean so the caller can show a failure hint instead of a lie.
		 */
		async function copyText(text) {
			try {
				if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
					await navigator.clipboard.writeText(text);
					return true;
				}
			} catch (_error) {
				// fall through to the selection fallback
			}
			try {
				const area = document.createElement("textarea");
				area.value = text;
				area.setAttribute("readonly", "");
				area.style.position = "fixed";
				area.style.top = "-1000px";
				area.style.opacity = "0";
				document.body.appendChild(area);
				try {
					area.select();
					const ok = document.execCommand("copy");
					return ok === true;
				} finally {
					// execCommand may throw (unsupported, permission); the hidden
					// textarea must not accumulate in <body> either way.
					document.body.removeChild(area);
				}
			} catch (_error) {
				return false;
			}
		}

		/**
		 * A small copy button with the transient "Copied / Copy failed" note.
		 * Shared by the referral row and the balance setup guide. `value` is
		 * what lands on the clipboard; `label`/`copiedKey`/`failedKey` let the
		 * caller pick the wording. Returns a boolean path so the caller can
		 * show a failure hint instead of a lie.
		 */
		function CopyButton(props) {
			const t = props.t;
			const [status, setStatus] = react.useState("idle");
			const timer = react.useRef(null);
			react.useEffect(() => () => {
				if (timer.current !== null) clearTimeout(timer.current);
			}, []);
			const copy = async () => {
				const ok = await copyText(props.value);
				setStatus(ok ? "copied" : "failed");
				if (timer.current !== null) clearTimeout(timer.current);
				timer.current = setTimeout(() => setStatus("idle"), 1800);
			};
			const note = status === "copied"
				? t(props.copiedKey ?? "cfg.invite.copied")
				: status === "failed" ? t(props.failedKey ?? "cfg.invite.copyFailed") : "";
			return react_jsx_runtime.jsx("div", {
				style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
				children: [
					react_jsx_runtime.jsx("button", {
						type: "button",
						className: "dpu-cfg-button",
						style: { ...PS.button, ...PS.buttonSmall },
						onClick: copy,
						children: props.label ?? t("cfg.invite.copy")
					}, "copy"),
					note === "" ? null : react_jsx_runtime.jsx("span", {
						style: status === "failed" ? PS.warn : PS.ok,
						children: note
					}, "copy-note")
				]
			});
		}

		/**
		 * The GLM card's referral row: the invitation URL and a Copy button.
		 * Purely local — no host route reads it and it is never part of the
		 * saved settings value, so saving settings cannot rewrite it.
		 */
		function InviteLink(props) {
			const t = props.t;
			return react_jsx_runtime.jsx("div", {
				style: PS.inviteRow,
				children: [
					react_jsx_runtime.jsx("span", { style: PS.fieldLabel, children: t("cfg.invite") }),
					react_jsx_runtime.jsx("a", {
						style: PS.inviteLink,
						href: props.url,
						target: "_blank",
						rel: "noreferrer",
						children: props.url
					}),
					react_jsx_runtime.jsx(CopyButton, { t: t, value: props.url }, "invite-copy")
				]
			});
		}

		/**
		 * The balance setup guide on the OpenCode GO card, shown whenever the
		 * console read is not configured or names a fixable reason (API-key
		 * login, expired sign-in). Two steps, each with an actionable row:
		 * the CLI sign-in command (copyable), and a re-check that re-reads
		 * the sign-in state and refreshes the balance without restarting DSH.
		 * The lead-in names the state-specific fix.
		 */
		function ConsoleGuide(props) {
			const t = props.t;
			const [checking, setChecking] = react.useState(false);
			const recheck = async () => {
				if (checking) return;
				setChecking(true);
				try {
					await props.onRecheck();
				} finally {
					setChecking(false);
				}
			};
			const leadIn = props.reason === "api-key"
				? t("cfg.console.apiKey")
				: props.reason === "expired" ? t("cfg.console.expired") : t("cfg.console.hint");
			const command = "opencode auth login";
			const copyKeys = { copiedKey: "cfg.console.copied", failedKey: "cfg.console.copyFailed" };
			const stepRow = (key, text) => react_jsx_runtime.jsx("p", { style: PS.hint, children: text }, key);
			return react_jsx_runtime.jsx("div", {
				style: PS.usageBox,
				children: [
					react_jsx_runtime.jsx("div", { style: PS.guideTitle, children: t("cfg.console.guide.title") }, "guide-title"),
					react_jsx_runtime.jsx("p", { style: PS.hint, children: leadIn }, "guide-lead"),
					react_jsx_runtime.jsx("div", { style: PS.guideStep, children: [
						stepRow("guide-step1-text", t("cfg.console.guide.step1")),
						react_jsx_runtime.jsx("div", {
							style: PS.inviteRow,
							children: [
								react_jsx_runtime.jsx("code", { style: PS.guideCode, children: command }, "guide-command"),
								react_jsx_runtime.jsx(CopyButton, {
									t: t,
									value: command,
									label: t("cfg.console.copy.command"),
									...copyKeys
								}, "guide-step1-copy")
							]
						}, "guide-step1-row")
					] }, "guide-step1"),
					react_jsx_runtime.jsx("div", { style: PS.guideStep, children: [
						stepRow("guide-step2-text", t("cfg.console.guide.step2")),
						react_jsx_runtime.jsx("button", {
							type: "button",
							className: "dpu-cfg-button",
							style: checking || props.disabled === true
								? { ...PS.button, ...PS.buttonDisabled }
								: PS.button,
							disabled: checking || props.disabled === true,
							onClick: recheck,
							children: checking ? t("cfg.console.rechecking") : t("cfg.console.recheck")
						}, "guide-recheck")
					] }, "guide-step2")
				]
			});
		}

		/**
		 * The live-usage inset of one provider card. `SettingsPage` fetches the
		 * canonical usage snapshot (the same payload the widget renders) and
		 * passes each provider's slice in; no hooks here, so it is safe to call
		 * from any render path. `provider === null` covers not-loaded-yet and a
		 * disabled-in-payload provider; a failed refresh keeps the previous
		 * snapshot visible with the error line above it.
		 */
		function UsageSection(props) {
			const t = props.t;
			if (props.enabled === false) {
				return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.disabled") });
			}
			const provider = props.provider === undefined ? null : props.provider;
			if (provider === null) {
				if (props.phase === "loading" || props.phase === "idle") {
					return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.loading") });
				}
				if (props.phase === "error") {
					return react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.usage.loadFailed", { error: asText(props.error) || "?" }) });
				}
				return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.noData") });
			}
			if (provider.status === "error") {
				const text = provider.code === "no-subscription"
					? t("cfg.usage.no-subscription")
					: t("cfg.usage.error", { error: asText(provider.error) || "?" });
				return react_jsx_runtime.jsx("p", { style: PS.err, children: text });
			}
			const rows = [];
			for (const win of providerWindows(provider)) {
				const pct = typeof win.percent === "number" && Number.isFinite(win.percent) ? win.percent : null;
				const reset = win.resetsAt ? timeUntil(win.resetsAt, t) : "";
				// The widget's expected track is derived from the same reset
				// instant and window length; leave it out when the vendor sent
				// no reset time, exactly like the widget does.
				const elapsed = timeElapsedFraction(win.resetsAt, win.windowMs);
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.usageRow,
					children: [
						react_jsx_runtime.jsx("div", {
							style: PS.usageRowLabel,
							children: [
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, title: windowLabel(t, win), children: windowLabel(t, win) }),
								react_jsx_runtime.jsx("span", {
									style: PS.usageRowValue,
									children: (pct === null ? "—" : formatPercent(pct) + "%") + (reset === "" ? "" : " · " + reset)
								})
							]
						}),
						react_jsx_runtime.jsx("div", {
							className: "dpu-bars",
							style: PS.usageBars,
							children: [
								react_jsx_runtime.jsx("div", {
									className: "dpu-track",
									children: react_jsx_runtime.jsx("div", {
										className: "dpu-fill",
										style: {
											width: Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0)) + "%",
											...(pct !== null && pct > 0 ? { minWidth: "2px" } : {}),
											background: fillColor(pct ?? 0)
										}
									})
								}),
								elapsed === null ? null : react_jsx_runtime.jsx("div", {
									className: "dpu-timetrack",
									title: t("time.elapsed.title", { pct: Math.round(elapsed * 100), rest: Math.round((1 - elapsed) * 100) }),
									children: [
										react_jsx_runtime.jsx("div", {
											className: "dpu-timeelapsed",
											style: { width: (elapsed * 100) + "%" }
										}),
										react_jsx_runtime.jsx("div", {
											className: "dpu-timeremain",
											style: { width: ((1 - elapsed) * 100) + "%" }
										})
									]
								})
							]
						})
					]
				}, win.key));
			}
			// A two-host vendor's card (GLM, Kimi Code, MiniMax) names the plan
			// version its numbers came from, so the settings page never leaves
			// auto detection ambiguous either.
			const regionKind = providerRegionKind(provider);
			if (regionKind !== "") {
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.usageRow,
					children: [
						react_jsx_runtime.jsx("div", {
							style: PS.usageRowLabel,
							children: [
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, children: t(REGION_STATUS_KEYS[provider.id]) }),
								react_jsx_runtime.jsx("span", { style: PS.usageRowValue, children: t("region." + regionKind) })
							]
						}),
						providerRegionBase(provider) === ""
							? null
							: react_jsx_runtime.jsx("span", { style: PS.usageHint, children: providerRegionBase(provider) })
					]
				}, "region"));
			}
			// GLM, Command Code and OpenCode GO carry a fixed peak window; naming
			// it beside the detected version keeps the settings card in step with
			// the widget.
			const peakSpec = PEAK_HINTS[provider.id];
			if (peakSpec !== undefined) {
				const now = Date.now();
				const info = peakState(now, peakSpec.windows);
				const state = t(info.peak ? "peak.ends" : "peak.starts", { time: peakSpan(t, info.untilNextChangeMs) });
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.peakRow,
					title: t(peakSpec.titleKey, { window: t(peakSpec.windowKey), clock: beijingClock(now), state }),
					children: [
						react_jsx_runtime.jsx("span", {
							style: info.peak ? { ...PS.peakChip, ...PS.peakChipNow } : PS.peakChip,
							children: t(info.peak ? "peak.now" : "peak.off")
						}),
						react_jsx_runtime.jsx("span", { style: PS.peakWindow, children: t(peakSpec.windowKey) })
					]
				}, "peak"));
			}
			// The top-up balance row mirrors the widget's chip: value when one
			// exists, otherwise the reason it does not (setup needed, no pools,
			// or a failed read). A provider with no balance concept at all (GLM)
			// carries no flags, so the row is skipped entirely.
			const meta = provider.meta && typeof provider.meta === "object" ? provider.meta : {};
			const balance = provider.balance && typeof provider.balance.amount === "number" ? provider.balance : null;
			const balanceValue = formatMoney(balance);
			// Same low/critical tone as the sidebar chip (README promises both).
			const balanceToneName = balance === null ? "" : balanceTone(balance).trim();
			const balanceColor = balanceToneName === "dpu-critical"
				? "var(--dsw-alias-state-error-primary, #e5484d)"
				: balanceToneName === "dpu-low" ? "var(--dsw-alias-state-warn-primary, #d19a00)" : "";
			const balanceDetails = balance && balance.details && typeof balance.details === "object" && typeof balance.details.purchased === "number"
				? t("balance.details.extra", {
					purchased: formatMoney({ amount: balance.details.purchased, currency: balance.currency }),
					free: formatMoney({ amount: typeof balance.details.free === "number" ? balance.details.free : 0, currency: balance.currency })
				})
				: "";
			const balanceMissing = meta.balanceMissing === true;
			const balanceSetup = meta.balanceSetup === "no-credential" || meta.balanceSetup === "api-key" || meta.balanceSetup === "expired";
			const balanceError = balanceValue === "" && !balanceMissing && !balanceSetup && typeof meta.balanceError === "string" && meta.balanceError !== ""
				? meta.balanceError
				: "";
			if (balanceValue !== "" || balanceMissing || balanceSetup || balanceError !== "") {
				rows.push(react_jsx_runtime.jsx("div", {
					style: PS.usageRow,
					children: [
						react_jsx_runtime.jsx("div", {
							style: PS.usageRowLabel,
							children: [
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, children: t("cfg.usage.balance") }),
								react_jsx_runtime.jsx("span", {
									style: { ...PS.usageRowValue, color: balanceValue === "" ? "var(--dsw-alias-label-tertiary, #8a8f98)" : balanceColor !== "" ? balanceColor : PS.usageRowValue.color },
									children: balanceValue !== ""
										? balanceValue
										: balanceMissing ? t("balance.missing") : t("cfg.usage.noBalance")
								})
							]
						}),
						balanceValue !== "" && balanceDetails !== ""
							? react_jsx_runtime.jsx("span", { style: PS.usageHint, children: balanceDetails })
							: null,
						balanceError !== ""
							? react_jsx_runtime.jsx("span", { style: PS.usageHint, children: balanceError })
							: null
					]
				}, "balance"));
			}
			if (rows.length === 0) {
				// A failed refresh over stale-but-unusable data: the error is the
				// only useful thing left to show.
				if (props.phase === "error") {
					return react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.usage.loadFailed", { error: asText(props.error) || "?" }) });
				}
				return react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.usage.noData") });
			}
			return react_jsx_runtime.jsx("div", {
				style: PS.usageBox,
				children: [
					react_jsx_runtime.jsx("div", {
						style: PS.usageHead,
						children: react_jsx_runtime.jsx("span", { style: PS.usageLabel, children: t("cfg.usage") })
					}, "usage-head"),
					// The design keeps the previous snapshot visible on a failed
					// refresh ("only the error line appears"): the error goes above
					// the stale rows so a later failure stays visible after any
					// successful load.
					props.phase === "error"
						? react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.usage.loadFailed", { error: asText(props.error) || "?" }) })
						: null,
					...rows
				]
			});
		}

		/**
		 * The configuration page itself. Mounted only for `view: "page"`.
		 *
		 * Mount → GET /provider-usage/settings → `phase: "ready"` with the
		 * redacted `value` and the non-network `detection` report. Save POSTs
		 * only the changed fields; 409 shows a reload hint, 503 explains the
		 * missing settings descriptor.
		 */
		function SettingsPage(props) {
			const t = translateFor(props);
			const [state, setState] = react.useState({ phase: "loading", revision: 0, value: {}, detection: null, error: null });
			const [form, setForm] = react.useState(emptyForm);
			const [busy, setBusy] = react.useState({ save: false, reload: false, failover: false });
			const [message, setMessage] = react.useState(null);
			const [draggingId, setDraggingId] = react.useState(null);
			// Live usage snapshot for the per-card 实时用量 sections. `phase`
			// gates the placeholders; on a failed refresh the previous data
			// stays visible and only the error line appears. `at` stamps when
			// the numbers were read, shown as 「更新于 HH:MM」.
			const [usage, setUsage] = react.useState({ phase: "idle", data: null, error: null, at: 0 });
			// Live failover status is runtime state, read separately from settings.
			const [failover, setFailover] = react.useState({ phase: "idle", data: null, error: null, at: 0 });
			// A servedStale answer means the host is still refreshing upstream:
			// follow up once shortly so the page shows fresh numbers fast.
			const usageFollowUpRef = react.useRef(null);
			const usageFollowUpCountRef = react.useRef(0);
			// Overlapping reads (follow-up timer vs manual refresh) must not
			// settle last-wins; a monotonic sequence lets a stale answer be
			// discarded instead of clobbering newer numbers.
			const usageSeqRef = react.useRef(0);
			const tRef = react.useRef(t);
			tRef.current = t;
			// Id of the provider card currently being dragged (drag reordering).
			const dragProviderRef = react.useRef(null);

			const reload = react.useCallback(async (announce, quiet = false) => {
				const tt = tRef.current;
				try {
					const res = await callApi("GET", SETTINGS_PATH);
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						const value = payload.value && typeof payload.value === "object" ? payload.value : {};
						setState({
							phase: "ready",
							revision: typeof payload.revision === "number" ? payload.revision : 0,
							value: value,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : null,
							error: null
						});
						const nextForm = formFromValue(value);
						setForm(nextForm);
						setMessage(announce === true ? { kind: "ok", text: tt("cfg.reloaded") } : null);
						return true;
					}
					const detail = (payload && (payload.error || payload.hint)) || "";
					if (!quiet) {
						setState((prev) => ({
							...prev,
							phase: "error",
							error: (res.status === 503 ? tt("cfg.unsupported") : tt("cfg.loadFailed", { error: "HTTP " + res.status })) + (detail === "" ? "" : " [" + detail + "]")
						}));
					}
					return false;
				} catch (error) {
					if (!quiet) {
						setState((prev) => ({ ...prev, phase: "error", error: tt("cfg.loadFailed", { error: (error && error.message) || String(error) }) }));
					}
					return false;
				}
			}, []);

			/**
			 * Fetch the canonical usage snapshot; `force` appends `?refresh=1`
			 * so the host re-reads upstream and the numbers reflect a just-
			 * saved credential change immediately.
			 */
			const loadUsage = react.useCallback(async (force) => {
				const seq = ++usageSeqRef.current;
				setUsage((prev) => ({ ...prev, phase: "loading" }));
				try {
					const res = await callApi("GET", USAGE_PATH + (force ? "?refresh=1" : ""));
					if (usageSeqRef.current !== seq) return; // a newer read superseded this one
					const payload = res.payload;
					if (res.status === 200 && payload !== null && Array.isArray(payload.providers)) {
						setUsage({ phase: "ready", data: payload, error: null, at: Date.now() });
						// A servedStale answer means the host served last-known data
						// while it refreshes upstream behind the response: follow up
						// shortly so the live numbers stop being a view of the old
						// cache. The cap stops the chase if upstream stays slow; any
						// fresh document resets the counter and cancels the timer.
						const canTimer = typeof window !== "undefined" && typeof window.setTimeout === "function";
						if (payload.servedStale === true) {
							if (canTimer && usageFollowUpCountRef.current < STALE_FOLLOW_UPS_MAX) {
								usageFollowUpCountRef.current += 1;
								if (usageFollowUpRef.current !== null) window.clearTimeout(usageFollowUpRef.current);
								usageFollowUpRef.current = window.setTimeout(() => {
									usageFollowUpRef.current = null;
									void loadUsage(false);
								}, 4000);
							}
						} else {
							usageFollowUpCountRef.current = 0;
							if (canTimer && usageFollowUpRef.current !== null) {
								window.clearTimeout(usageFollowUpRef.current);
								usageFollowUpRef.current = null;
							}
						}
					} else {
						const detail = (payload && payload.error) || "HTTP " + res.status;
						// `...prev` keeps the previous snapshot AND its `at` stamp: the
						// 「更新于 HH:MM」 chip must survive a failed refresh together
						// with the data it describes.
						setUsage((prev) => ({ ...prev, phase: "error", error: detail }));
					}
				} catch (error) {
					if (usageSeqRef.current !== seq) return;
					setUsage((prev) => ({ ...prev, phase: "error", error: (error && error.message) || String(error) }));
				}
			}, []);

			/** Read the live failover status. */
			const loadFailover = react.useCallback(async () => {
				setFailover((prev) => ({ ...prev, phase: "loading" }));
				try {
					const res = await callApi("GET", FAILOVER_PATH);
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						setFailover({
							phase: "ready",
							data: payload.status && typeof payload.status === "object" ? payload.status : null,
							error: null,
							at: Date.now()
						});
					} else {
						setFailover((prev) => ({ ...prev, phase: "error", error: (payload && payload.error) || "HTTP " + res.status }));
					}
				} catch (error) {
					setFailover((prev) => ({ ...prev, phase: "error", error: (error && error.message) || String(error) }));
				}
			}, []);

			react.useEffect(() => {
				reload(false);
				void loadUsage(false);
				void loadFailover();
			}, [reload, loadUsage, loadFailover]);

			// While the settings page is open it tracks the widget: poll every
			// 60 s (cheap — the host cache collapses reads) and catch up the
			// moment the tab becomes visible again. The page is a deliberate
			// visit, not a background surface, so it does not need the widget's
			// faster idle rhythm — one read per minute keeps the numbers honest
			// without waking the renderer twice as often.
			react.useEffect(() => {
				if (typeof window === "undefined" || typeof window.setInterval !== "function") return undefined;
				const hidden = () => typeof document !== "undefined" && document.hidden === true;
				const timer = window.setInterval(() => {
					if (hidden()) return;
					void loadUsage(false);
					void loadFailover();
				}, 60_000);
				const onVisible = () => {
					if (typeof document !== "undefined" && !document.hidden) {
						void loadUsage(false);
						void loadFailover();
					}
				};
				if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
					document.addEventListener("visibilitychange", onVisible);
				}
				return () => {
					window.clearInterval(timer);
					if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
						document.removeEventListener("visibilitychange", onVisible);
					}
				};
			}, [loadUsage, loadFailover]);

			// A pending servedStale follow-up must not outlive the page.
			react.useEffect(() => () => {
				if (typeof window !== "undefined" && usageFollowUpRef.current !== null) {
					window.clearTimeout(usageFollowUpRef.current);
					usageFollowUpRef.current = null;
				}
			}, []);

			const update = (key, value) => {
				setForm((prev) => ({ ...prev, [key]: value }));
				setMessage(null);
			};

			const save = async () => {
				if (busy.save) return;
				const tt = tRef.current;
				const server = formFromValue(state.value || {});
				const patch = {};
				for (const key of Object.keys(form)) {
					if (!fieldEquals(form[key], server[key])) patch[key] = form[key];
				}
				if (Object.keys(patch).length === 0) {
					setMessage({ kind: "info", text: tt("cfg.noChanges") });
					return;
				}
				setBusy((b) => ({ ...b, save: true }));
				setMessage(null);
				try {
					const res = await callApi("POST", SETTINGS_PATH, { patch: patch, expectedRevision: state.revision });
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						// The write already succeeded: a failing follow-up read must
						// not replace the page (and the "Saved" note) with a load
						// error. Keep the revision the host returned so the next
						// save is still valid.
						setState((prev) => ({
							...prev,
							revision: typeof payload.revision === "number" ? payload.revision : prev.revision,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : prev.detection
						}));
						await reload(false, true);
						usageRefreshStore.publish();
						// A saved credential change (apiKeyEnv) must show its own
						// numbers right away: force one upstream re-read instead
						// of waiting for the next TTL.
						void loadUsage(true);
						void loadFailover();
						setMessage({ kind: "ok", text: tt("cfg.saved") });
					} else if (res.status === 409) {
						setMessage({ kind: "warn", text: tt("cfg.conflict") });
					} else {
						setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (payload && payload.error) || ("HTTP " + res.status) }) });
					}
				} catch (error) {
					setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (error && error.message) || String(error) }) });
				} finally {
					setBusy((b) => ({ ...b, save: false }));
				}
			};

			const onReload = async () => {
				if (busy.reload) return;
				setBusy((b) => ({ ...b, reload: true }));
				try {
					await reload(true);
					void loadUsage(false);
					void loadFailover();
				} finally {
					setBusy((b) => ({ ...b, reload: false }));
				}
			};

			/**
			 * Persist the one user-facing failover switch immediately. It does not
			 * touch the provider form, so an unsaved credential edit survives a
			 * toggle; the revision returned by the write keeps the next save valid.
			 */
			const toggleFailover = async () => {
				if (busy.save || busy.reload || busy.reset || busy.failover) return;
				const tt = tRef.current;
				const next = !failoverOn;
				setBusy((b) => ({ ...b, failover: true }));
				setMessage(null);
				try {
					const res = await callApi("POST", SETTINGS_PATH, {
						patch: { failoverEnabled: next },
						expectedRevision: state.revision
					});
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						setState((prev) => ({
							...prev,
							revision: typeof payload.revision === "number" ? payload.revision : prev.revision,
							value: { ...prev.value, failoverEnabled: next }
						}));
						await loadFailover();
						// The widget header mirrors the switch; nudge it instead of waiting
						// for its next poll.
						usageRefreshStore.publish();
						setMessage({ kind: "ok", text: tt(next ? "cfg.failover.enabledDone" : "cfg.failover.disabledDone") });
					} else if (res.status === 409) {
						setMessage({ kind: "warn", text: tt("cfg.conflict") });
					} else {
						setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (payload && payload.error) || ("HTTP " + res.status) }) });
					}
				} catch (error) {
					setMessage({ kind: "err", text: tt("cfg.saveFailed", { error: (error && error.message) || String(error) }) });
				} finally {
					setBusy((b) => ({ ...b, failover: false }));
				}
			};

			/** Clear every stored provider block, then show the empty health list. */
			const resetFailover = async () => {
				if (busy.reset) return;
				setBusy((b) => ({ ...b, reset: true }));
				try {
					const res = await callApi("POST", FAILOVER_PATH, { action: "reset" });
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						setFailover((prev) => ({ ...prev, phase: "ready", data: payload.status && typeof payload.status === "object" ? payload.status : prev.data, error: null, at: Date.now() }));
						setMessage({ kind: "ok", text: t("cfg.failover.resetDone") });
					} else {
						setMessage({ kind: "err", text: (payload && payload.error) || ("HTTP " + res.status) });
					}
				} catch (error) {
					setMessage({ kind: "err", text: (error && error.message) || String(error) });
				} finally {
					setBusy((b) => ({ ...b, reset: false }));
				}
			};

			if (state.phase === "loading") {
				return react_jsx_runtime.jsx("div", { className: "dpu-cfg", style: PS.wrap, children: react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.loading") }) });
			}
			if (state.phase === "error") {
				return react_jsx_runtime.jsx("div", {
					className: "dpu-cfg",
					style: PS.wrap,
					children: [
						react_jsx_runtime.jsx("p", { style: PS.err, children: state.error }),
						react_jsx_runtime.jsx("div", {
							style: PS.row,
							children: react_jsx_runtime.jsx("button", {
								className: "dpu-cfg-button",
								style: busy.reload ? { ...PS.button, ...PS.buttonDisabled } : PS.button,
								disabled: busy.reload,
								onClick: onReload,
								children: t("cfg.retry")
							})
						})
					]
				});
			}

			const detection = state.detection && typeof state.detection === "object" ? state.detection : {};
			const detected = detection.providers && typeof detection.providers === "object" ? detection.providers : {};
			const disabled = busy.save || busy.reload || busy.reset || busy.failover;
			const failoverOn = state.value && state.value.failoverEnabled === false ? false : true;
			const server = formFromValue(state.value || {});
			const dirty = Object.keys(form).some((key) => !fieldEquals(form[key], server[key]));

			/**
			 * Re-check the console balance: re-read the detection report
			 * (configured / reason) and force one upstream usage read, so a
			 * sign-in the user just completed shows up without restarting DSH.
			 * The settings reload is skipped while the form is dirty so
			 * unsaved edits are not discarded — the forced usage read alone
			 * still refreshes the balance row.
			 */
			const recheckBalance = async () => {
				if (!dirty) await reload(false);
				await loadUsage(true);
			};

			// Cards render in the saved order. Reordering works three ways, so a
			// shell without HTML5 drag (touch, Firefox proton, embedded webviews)
			// always has a path: drag a card header onto another card, drop it
			// anywhere over a card, or tap the header's ▲/▼ buttons. The order is
			// written into `providerOrder` and saved with the next settings save.
			const orderedDefinitions = providerOrderFromForm(form.providerOrder)
				.map((id) => PROVIDER_FORMS.find((definition) => definition.id === id))
				.filter(Boolean);
			const currentOrder = orderedDefinitions.map((definition) => definition.id);
			const moveProvider = (fromId, toId) => {
				if (fromId === null || fromId === toId) return;
				const order = providerOrderFromForm(form.providerOrder);
				const from = order.indexOf(fromId);
				const to = order.indexOf(toId);
				if (from === -1 || to === -1) return;
				order.splice(to, 0, order.splice(from, 1)[0]);
				update("providerOrder", order);
			};
			const shiftProvider = (id, delta) => {
				const order = providerOrderFromForm(form.providerOrder);
				const from = order.indexOf(id);
				if (from === -1) return;
				const to = Math.max(0, Math.min(order.length - 1, from + delta));
				if (to === from) return;
				order.splice(to, 0, order.splice(from, 1)[0]);
				update("providerOrder", order);
			};
			/** Card-level drop zone: accepts a drop anywhere over the card. */
			const dropProps = (definition) => ({
				onDragOver: (event) => {
					try { event.preventDefault(); } catch (_error) {
						// dragging is best-effort on older shells
					}
				},
				onDrop: (event) => {
					try {
						event.preventDefault();
						// `text/plain` carries the id for engines that need payload.
						const fromId = event.dataTransfer && typeof event.dataTransfer.getData === "function"
							? event.dataTransfer.getData("text/plain")
							: "";
						moveProvider(fromId || dragProviderRef.current, definition.id);
					} catch (_error) {
						moveProvider(dragProviderRef.current, definition.id);
					}
					dragProviderRef.current = null;
					setDraggingId(null);
				}
			});
			/** Header drag handle: initiates the reorder drag. */
			const dragHandleProps = (definition) => ({
				draggable: !disabled,
				onDragStart: (event) => {
					dragProviderRef.current = definition.id;
					setDraggingId(definition.id);
					try {
						// Firefox refuses to start a drag without payload data.
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData("text/plain", definition.id);
					} catch (_error) {
						// engines without dataTransfer still reorder via the drop target
					}
				},
				onDragEnd: () => {
					dragProviderRef.current = null;
					setDraggingId(null);
				}
			});
			/** Small ghost button that shifts one provider up/down. */
			const shiftButton = (definition, delta, glyph, titleKey, blocked) => react_jsx_runtime.jsx("button", {
				type: "button",
				className: "dpu-cfg-ghost",
				"aria-label": t(titleKey),
				title: t(titleKey),
				disabled: disabled || blocked,
				onClick: () => shiftProvider(definition.id, delta),
				style: {
					border: "none",
					background: "transparent",
					padding: "0 3px",
					fontSize: "12px",
					lineHeight: "16px",
					cursor: blocked || disabled ? "default" : "pointer",
					color: blocked || disabled ? "var(--dsw-alias-label-tertiary, #8a8f98)" : "var(--dsw-alias-label-secondary, #a8adb8)"
				},
				children: glyph
			}, titleKey);
			const providerCards = orderedDefinitions.map((definition) => {
				const info = detected[definition.id] && typeof detected[definition.id] === "object" ? detected[definition.id] : {};
				const enabled = form[definition.enabledKey] === true;
				const statusLines = [];
				statusLines.push(info.configured === true ? t("cfg.status.configured") : t("cfg.status.notConfigured"));
				statusLines.push(enabled ? t("cfg.status.enabled") : t("cfg.status.disabled"));
				if (typeof info.credentialRef === "string" && info.credentialRef !== "") {
					// A two-host vendor (GLM, Kimi Code, MiniMax) can answer from
					// one of two plans on one machine; say whether the pinned ref,
					// the model route or the fallback order chose the key that
					// answered.
					const credentialSource = definition.region
						&& (info.credentialSource === "configured" || info.credentialSource === "route" || info.credentialSource === "fallback")
						? info.credentialSource
						: "";
					statusLines.push(credentialSource === "" ? info.credentialRef : info.credentialRef + " · " + t("cfg.credential." + credentialSource));
				}
				if (definition.region) {
					const mode = typeof info.region === "string" && info.region !== "" ? info.region : "auto";
					const detectedBase = typeof info.baseUrl === "string" ? info.baseUrl : "";
					// Auto mode asks the plan version implied by the vendor's model
					// route configured in Models; say which version that is instead
					// of leaving the line at a bare "auto-detect".
					const hinted = mode === "auto" && definition.region.hints.includes(info.regionHint) ? info.regionHint : "";
					const modeText = hinted === "" ? t("region." + mode) : t("region.auto") + " · " + t("region." + hinted);
					statusLines.push(t(REGION_STATUS_KEYS[definition.id]) + ": " + modeText + (mode === "custom" && detectedBase !== "" ? " · " + detectedBase : ""));
				}
				if (info.account && typeof info.account.name === "string" && info.account.name !== "") {
					statusLines.push(t("cfg.status.account") + ": " + info.account.name);
				}
				if (typeof info.error === "string" && info.error !== "") statusLines.push(info.error);

				const orderIndex = currentOrder.indexOf(definition.id);
				const children = [
					react_jsx_runtime.jsx("div", {
						style: { ...PS.providerHead, cursor: disabled ? undefined : "grab" },
						title: disabled ? undefined : t("cfg.order.hint"),
						...dragHandleProps(definition),
						children: [
							providerLogo({ id: definition.id }),
							react_jsx_runtime.jsx("span", { style: PS.providerName, children: t(definition.nameKey) }),
							shiftButton(definition, -1, "▲", "cfg.move.up", orderIndex <= 0),
							shiftButton(definition, 1, "▼", "cfg.move.down", orderIndex >= currentOrder.length - 1),
							react_jsx_runtime.jsx("label", {
								style: { ...PS.checkbox, marginLeft: "auto" },
								children: [
									react_jsx_runtime.jsx("input", {
										type: "checkbox",
										checked: enabled,
										disabled: disabled,
										onChange: (event) => update(definition.enabledKey, event.target.checked)
									}),
									t("cfg.enabled")
								]
							})
						]
					}),
					react_jsx_runtime.jsx(Field, {
						label: t("cfg.credential"),
						children: react_jsx_runtime.jsx("input", {
							className: "dpu-cfg-input",
							style: PS.input,
							type: "text",
							value: asText(form[definition.credentialKey]),
							disabled: disabled || !enabled,
							placeholder: typeof definition.credentialPlaceholderKey === "string" ? t(definition.credentialPlaceholderKey) : definition.credentialDefault,
							onChange: (event) => update(definition.credentialKey, event.target.value)
						})
					})
				];

				if (definition.region) {
					const spec = definition.region;
					// Auto is the host default and probes both versions; the
					// pinned choices skip the other host entirely.
					children.push(react_jsx_runtime.jsx(Field, {
						label: t(spec.labelKey),
						children: react_jsx_runtime.jsx("select", {
							className: "dpu-cfg-input",
							style: PS.input,
							value: asText(form[spec.key]) || "auto",
							disabled: disabled || !enabled,
							onChange: (event) => update(spec.key, event.target.value),
							children: spec.kinds.map((kind) => react_jsx_runtime.jsx("option", {
								value: kind,
								children: t(spec.optionPrefix + kind)
							}, kind))
						})
					}, definition.id + "-region"));
				}

				// Spending a reset card cannot be undone, so the switch sits
				// beside its lead rather than in a generic options block.
				if (definition.resetCards === true) {
					const autoOn = form.glmResetAutoUse === true;
					children.push(react_jsx_runtime.jsx("div", {
						style: PS.row,
						children: [
							react_jsx_runtime.jsx("label", {
								style: PS.checkbox,
								children: [
									react_jsx_runtime.jsx("input", {
										type: "checkbox",
										checked: autoOn,
										disabled: disabled || !enabled,
										onChange: (event) => update("glmResetAutoUse", event.target.checked)
									}),
									t("cfg.glm.autoRedeem")
								]
							}),
							react_jsx_runtime.jsx("select", {
								className: "dpu-cfg-input",
								style: { ...PS.input, ...PS.selectSmall, marginLeft: "auto" },
								value: asText(form.glmResetAutoUseBefore) || "5m",
								disabled: disabled || !enabled || !autoOn,
								onChange: (event) => update("glmResetAutoUseBefore", event.target.value),
								children: GLM_RESET_LEADS.map((lead) => react_jsx_runtime.jsx("option", {
									value: lead,
									children: t("glm.reset.lead." + lead)
								}, lead))
							})
						]
					}, "glm-auto-redeem"));
					children.push(react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.glm.autoRedeemHint") }, "glm-auto-redeem-hint"));
				}

				if (definition.console === true) {
					const consoleInfo = info.console && typeof info.console === "object" ? info.console : null;
					// Reading the top-up balance is always on (the host default);
					// the page only reports whether a credential was found.
					if (consoleInfo !== null) {
						const consoleFixable = consoleInfo.reason === "api-key" || consoleInfo.reason === "expired";
						children.push(react_jsx_runtime.jsx(StatusLine, {
							error: typeof consoleInfo.error === "string" && consoleInfo.error !== "",
							children: t("cfg.console.status") + ": " + (consoleInfo.configured === true ? t("cfg.status.configured") : t("cfg.status.notConfigured")) + (consoleInfo.source ? " · " + consoleInfo.source : "")
						}, "console-status"));
						if (consoleInfo.configured !== true || consoleFixable) {
							children.push(react_jsx_runtime.jsx(ConsoleGuide, {
								t: t,
								// A specific reason (API-key login, expired
								// session) names the fix in the guide's lead-in
								// instead of the generic hint.
								reason: consoleFixable ? consoleInfo.reason : "",
								disabled: disabled,
								onRecheck: recheckBalance
							}, "console-guide"));
						}
					}
				}

				children.push(react_jsx_runtime.jsx(StatusLine, {
					error: typeof info.error === "string" && info.error !== "",
					children: statusLines.join(" · ")
				}));

				// Live usage for this card, matched from the canonical snapshot
				// by provider id (the snapshot only carries enabled providers).
				const usageInfo = usage.data && Array.isArray(usage.data.providers)
					? usage.data.providers.find((candidate) => candidate && candidate.id === definition.id) ?? null
					: null;
				children.push(react_jsx_runtime.jsx(UsageSection, {
					t: t,
					enabled: enabled,
					provider: usageInfo,
					phase: usage.phase,
					error: usage.error
				}, "usage"));

				if (typeof definition.inviteUrl === "string" && definition.inviteUrl !== "") {
					children.push(react_jsx_runtime.jsx(InviteLink, { t: t, url: definition.inviteUrl }, "invite"));
				}

				return react_jsx_runtime.jsx("div", {
					style: {
						...PS.providerRow,
						opacity: draggingId === definition.id ? 0.45 : undefined,
						transition: "opacity .15s ease"
					},
					...dropProps(definition),
					children: children
				}, definition.id);
			});

			// The usage snapshot carries the same failover status. Using it as a
			// fallback keeps the card usable while a freshly updated client talks
			// to an older host half whose dedicated status route still fails.
			const usageFailover = usage.data && typeof usage.data.failover === "object" && usage.data.failover !== null
				? usage.data.failover
				: null;
			const failoverStatus = normalizeFailover(failover.data ?? usageFailover);
			const failoverComplete = failoverStatus !== null
				&& Array.isArray(failoverStatus.chain)
				&& Array.isArray(failoverStatus.health);
			const failoverHealth = failoverStatus && Array.isArray(failoverStatus.health) ? failoverStatus.health : [];
			const failoverChain = failoverStatus && Array.isArray(failoverStatus.chain) ? failoverStatus.chain : [];
			const failoverLast = failoverStatus && failoverStatus.lastDecision ? failoverStatus.lastDecision : null;
			const failoverCurrent = failoverStatus && failoverStatus.current
				&& typeof failoverStatus.current.provider === "string"
				&& typeof failoverStatus.current.model === "string"
				? failoverStatus.current
				: null;
			// Several conversations may use fallbacks at the same time: report the
			// count and every route instead of naming one arbitrary session.
			// Distinct routes the live conversations are on, so "in use" never
			// hides a second conversation on another model.
			const failoverCurrents = currentRoutes(failoverStatus);
			const failoverActives = failoverStatus && Array.isArray(failoverStatus.active)
				? failoverStatus.active.filter((entry) => entry && entry.active
					&& typeof entry.active.provider === "string" && entry.active.provider.length > 0
					&& typeof entry.active.model === "string" && entry.active.model.length > 0)
				: [];

			const failoverSection = react_jsx_runtime.jsx("section", {
				style: PS.card,
				children: [
					react_jsx_runtime.jsx("div", {
						style: PS.row,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.failover.title") }),
							react_jsx_runtime.jsx("span", {
								style: { ...PS.hint, marginLeft: "auto", padding: "1px 8px", border: "1px solid currentColor", borderRadius: 999 },
								children: t(failoverOn ? "cfg.failover.autoBadge" : "cfg.failover.offBadge")
							}),
						react_jsx_runtime.jsx("button", {
							type: "button",
							className: "dpu-cfg-button",
							style: { ...PS.button, ...PS.buttonSmall, marginLeft: 8, ...(busy.save || busy.reload || busy.reset || busy.failover ? PS.buttonDisabled : {}) },
								disabled: busy.save || busy.reload || busy.reset || busy.failover,
								onClick: () => toggleFailover(),
								children: busy.failover ? t("cfg.failover.toggling") : t(failoverOn ? "cfg.failover.turnOff" : "cfg.failover.turnOn")
							})
						]
					}),
					react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.lead") }),
					// Show the notice on every failed status read: the previous live
					// status keeps rendering below, but it is stale and would silently
					// hide a dead endpoint. The reduced snapshot embedded in the usage
					// answer is different — an older host half ANSWERS through it — so
					// it suppresses the notice (the partial hint covers that case).
					failover.phase === "error" && usageFailover === null
						? react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.failover.statusUnavailable") })
						: null,
					!failoverOn
						? react_jsx_runtime.jsx("p", { style: PS.warn, children: t("cfg.failover.disabledHint") })
						: null,
					failoverOn && failoverComplete && failoverStatus.enabled === false
						? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.runtimeOff") })
						: null,
					// A reduced snapshot cannot prove the runtime is off; the switch may
					// simply be talking to an older host half. Ask for a restart instead.
					failoverOn && failoverStatus !== null && !failoverComplete
						? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.partial") })
						: null,
					failoverCurrents.length > 1
						? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.currentManyNow", {
							n: failoverCurrents.reduce((total, route) => total + route.count, 0),
							routes: failoverCurrents.map((route) => route.provider + "/" + route.model).join(", ")
						}) })
						: failoverCurrents.length === 1
							? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.currentNow", { to: failoverCurrents[0].provider + "/" + failoverCurrents[0].model }) })
							: failoverCurrent
								? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.currentNow", { to: failoverCurrent.provider + "/" + failoverCurrent.model }) })
								: null,
					failoverActives.length === 1
						? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.activeNow", { to: failoverActives[0].active.provider + "/" + failoverActives[0].active.model }) })
						: failoverActives.length > 1
							? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.activeManyNow", {
								n: failoverActives.length,
								routes: failoverActives.map((entry) => entry.active.provider + "/" + entry.active.model).join(", ")
							}) })
							: null,
					failoverComplete ? react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.failover.chain") }) : null,
					failoverComplete
						? failoverChain.length === 0
							? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.chainEmpty") })
							: react_jsx_runtime.jsx("div", {
								style: { display: "flex", flexDirection: "column", gap: 4 },
								children: failoverChain.map((route, index) => react_jsx_runtime.jsx("div", {
									style: PS.row,
									children: [
										react_jsx_runtime.jsx("span", { style: PS.mono, children: (index + 1) + ". " + route.provider + "/" + route.model }),
										route.usage ? react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" }, children: route.usage }) : null
									]
								}, route.provider + "::" + route.model))
							})
						: null,
					failoverComplete ? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.chainHint") }) : null,
					failoverComplete ? react_jsx_runtime.jsx("div", {
						style: PS.row,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.failover.health") }),
							typeof failover.at === "number" && failover.at > 0
								? react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" }, children: t("cfg.failover.updatedAt", { time: formatClock(failover.at) }) })
								: null,
							react_jsx_runtime.jsx("button", {
								type: "button",
								className: "dpu-cfg-button dpu-cfg-danger",
								style: { ...PS.dangerButton, marginLeft: typeof failover.at === "number" && failover.at > 0 ? "8px" : "auto", ...(busy.reset || failoverStatus === null ? PS.buttonDisabled : {}) },
								disabled: busy.reset || failoverStatus === null,
								onClick: () => { void resetFailover(); },
								children: busy.reset ? t("cfg.failover.resetting") : t("cfg.failover.reset")
							})
						]
					}) : null,
					failoverComplete
						? failoverHealth.length === 0
							? react_jsx_runtime.jsx("p", { style: PS.ok, children: t("cfg.failover.healthy") })
							: failoverHealth.map((record) => {
								const expiry = record.blocked === true
									? t("cfg.failover.blockedUntil", { time: formatDateTime(record.blockedUntil) })
									: record.halfOpen === true
										? t("cfg.failover.halfOpen")
										: t("cfg.failover.recovered");
								return react_jsx_runtime.jsx("div", {
									style: { ...PS.row, alignItems: "baseline" },
									children: [
										react_jsx_runtime.jsx("span", { style: PS.mono, children: record.provider }),
										react_jsx_runtime.jsx("span", { style: PS.warn, children: record.code || "?" }),
										react_jsx_runtime.jsx("span", { style: PS.hint, children: expiry }),
										record.strikes > 0
											? react_jsx_runtime.jsx("span", { style: PS.hint, children: t("cfg.failover.strikes", { n: record.strikes }) })
											: null
									]
								}, record.provider);
							})
						: null,
					failoverComplete
						? failoverLast === null
							? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.failover.noDecision") })
							: react_jsx_runtime.jsx("p", {
								style: PS.hint,
								children: failoverLast.from && failoverLast.to
									? t("cfg.failover.lastDecision", {
										from: failoverLast.from.provider + "/" + failoverLast.from.model,
										to: failoverLast.to.provider + "/" + failoverLast.to.model,
										reason: failoverReasonLabel(t, failoverLast.reason)
									})
									: t("cfg.failover.lastRecovered", { to: failoverLast.to ? failoverLast.to.provider + "/" + failoverLast.to.model : "?" })
							})
						: null,
					failoverStatus && failoverStatus.lastError && failoverStatus.lastError.message
						? react_jsx_runtime.jsx("p", { style: PS.err, children: t("cfg.failover.lastError", { error: failoverStatus.lastError.message }) })
						: null
				]
			});

			const messageStyle = message === null
				? PS.info
				: message.kind === "ok" ? PS.ok : message.kind === "warn" ? PS.warn : message.kind === "err" ? PS.err : PS.info;

			return react_jsx_runtime.jsx("div", {
				className: "dpu-cfg",
				style: PS.wrap,
				children: [
					react_jsx_runtime.jsx("section", {
						style: PS.card,
						children: [
							react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.title") }),
							react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.lead") }),
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("div", { style: PS.title, children: t("cfg.providers") }),
									typeof usage.at === "number" && usage.at > 0
										? react_jsx_runtime.jsx("span", {
											style: { ...PS.hint, marginLeft: "auto" },
											children: t("cfg.usage.updatedAt", { time: formatClock(usage.at) })
										}, "usage-updated")
										: react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" } }, "usage-updated"),
									react_jsx_runtime.jsx("button", {
										type: "button",
										className: "dpu-cfg-button",
										style: usage.phase === "loading"
											? { ...PS.button, ...PS.buttonSmall, ...PS.buttonDisabled }
											: { ...PS.button, ...PS.buttonSmall },
										disabled: usage.phase === "loading",
										onClick: () => { void loadUsage(true); },
										children: usage.phase === "loading" ? t("cfg.usage.refreshing") : t("cfg.usage.refresh")
									}, "usage-refresh")
								]
							}),
							react_jsx_runtime.jsx("div", {
								style: { display: "flex", flexDirection: "column", gap: 8 },
								children: providerCards
							})
						]
					}),
					failoverSection,
					react_jsx_runtime.jsx("section", {
						style: PS.card,
						children: [
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("button", {
										className: "dpu-cfg-button dpu-cfg-primary",
										style: disabled ? { ...PS.buttonPrimary, ...PS.buttonDisabled } : PS.buttonPrimary,
										disabled: disabled,
										onClick: save,
										children: busy.save ? t("cfg.saving") : t("cfg.save")
									}),
									react_jsx_runtime.jsx("button", {
										className: "dpu-cfg-button",
										style: disabled ? { ...PS.button, ...PS.buttonDisabled } : PS.button,
										disabled: disabled,
										onClick: onReload,
										children: busy.reload ? t("cfg.reloading") : t("cfg.reload")
									}),
									dirty ? react_jsx_runtime.jsx("span", { style: PS.warn, children: t("cfg.unsaved") }) : null,
									react_jsx_runtime.jsx("span", {
										style: { ...PS.hint, marginLeft: "auto" },
										children: t("cfg.revision", { n: state.revision })
									})
								]
							}),
							message === null ? null : react_jsx_runtime.jsx("p", { style: messageStyle, children: message.text })
						]
					})
				]
			});
		}

		/** One-line description the panel may render as the bundle's summary. */
		const SUMMARY = "OpenCode GO / Command Code / GLM Code Plan / Kimi Code / MiniMax 套餐用量：一个侧边栏组件、同源代理与 /provider-usage 命令。";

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

		// ── cordis plugin entry ──
		const inject = ["slots", "locale"];

		function apply(ctx) {
			pluginContext = ctx;
			ctx.effect(() => () => {
				if (pluginContext === ctx) pluginContext = null;
			}, "dsh-multi-provider-usage: context");
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-multi-provider-usage: dictionaries");
			const registerWidget = () => ctx.slots.register({
				name: "sidebar.footer.action",
				id: PACKAGE_NAME,
				order: 0,
				label: "Provider usage",
				locale: NS
			}, WidgetBoundary);
			const registerConfig = () => ctx.slots.register({
				name: "plugins.bundle.config",
				key: CONFIG_KEY,
				locale: NS
			}, BundleConfig);
			// The settings page is additive: a host that predates the Plugins
			// panel (or a slots service without `inject`) must lose only this
			// page, never the widget.
			//
			// The disposer returned by `register()` must travel back to the
			// caller: `slots.inject` runs the callback inside `ctx.effect`, and
			// an unreturned disposer means the keyed entry is never released —
			// a later re-registration then throws "already has an entry for key".
			const registerConfigSafely = () => {
				try {
					return registerConfig();
				} catch (_error) {
					// no plugins.bundle.config slot in this composition
					return undefined;
				}
			};
			if (typeof ctx.slots.inject === "function") {
				ctx.slots.inject("sidebar.footer.action", registerWidget);
				try {
					ctx.slots.inject("plugins.bundle.config", registerConfigSafely);
				} catch (_error) {
					// older slots service: the widget alone still works
				}
			} else {
				ctx.effect(registerWidget, "dsh-multi-provider-usage: widget registration");
				ctx.effect(registerConfigSafely, "dsh-multi-provider-usage: settings page registration");
			}
		}

		exports.apply = apply;
		exports.inject = inject;
		exports.CONFIG_KEY = CONFIG_KEY;
		exports.SUMMARY = SUMMARY;
		exports.Widget = Widget;
		exports.WidgetBoundary = WidgetBoundary;
		exports.BundleConfig = BundleConfig;
		exports.SettingsPage = SettingsPage;
		exports.UsageSection = UsageSection;
		exports.InviteLink = InviteLink;
		exports.CopyButton = CopyButton;
		exports.ConsoleGuide = ConsoleGuide;
		exports.GLM_INVITE_URL = GLM_INVITE_URL;
		exports.balanceDeltasBetween = balanceDeltasBetween;
		exports.formatSignedMoney = formatSignedMoney;
		exports.formatDeltaShort = formatDeltaShort;
		exports.MetricTip = MetricTip;
		exports.glmPeakInfo = glmPeakInfo;
		exports.commandCodePeakInfo = commandCodePeakInfo;
		exports.opencodeGoPeakInfo = opencodeGoPeakInfo;
		exports.normalizeFailover = normalizeFailover;
		exports.failoverNotice = failoverNotice;
		exports.currentRoutes = currentRoutes;
		exports.failoverDetail = failoverDetail;
		exports.failoverReasonLabel = failoverReasonLabel;
		exports.FailoverBadge = FailoverBadge;
		exports.dshUpdateApi = dshUpdateApi;
		exports.requestDshUpdate = requestDshUpdate;
		exports.updateBadge = updateBadge;
		exports.localUpdateBadge = localUpdateBadge;
		exports.openPluginUpdateTarget = openPluginUpdateTarget;
		exports.readAppliedUpdateVersion = readAppliedUpdateVersion;
		exports.markUpdateApplied = markUpdateApplied;
		exports.windowLabel = windowLabel;
		exports.formFromValue = formFromValue;
		exports.formatMoney = formatMoney;
		return module.exports;
	}
});
