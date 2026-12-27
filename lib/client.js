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
		// GLM Coding Plan referral link (BigModel).
		// It is public by nature and is not a credential, so the settings page
		// renders it directly and it never enters the saved settings value.
		const GLM_INVITE_URL = "https://www.bigmodel.cn/glm-coding?ic=MQXGG2CYGM";
		// Where releases are published (package.json "repository"); the settings
		// page links a new version's release notes there, the way Sparkle and
		// electron-updater prompts do. Tags are `vX.Y.Z`.
		const RELEASES_URL = "https://github.com/wjw1-Evan/dsh-provider-usage/releases";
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
				".dpu-provider-logo.dpu-logo-qwen{background:#6150c9}",
				".dpu-provider-logo.dpu-logo-github{background:#252930}",
				".dpu-provider-logo.dpu-logo-xiaomi{background:#c45400}",
				".dpu-provider-logo.dpu-logo-moonshot{background:#384980}",
				".dpu-provider-logo.dpu-logo-vercel{background:#242424}",
				".dpu-provider-logo.dpu-logo-openrouter{background:#6265b7}",
				".dpu-provider-logo.dpu-logo-claude{background:#a95839}",
				".dpu-provider-logo.dpu-logo-codex{background:#187b76}",
				".dpu-options,.dpu-trend,.dpu-add{font-size:var(--dpu-text-sm);line-height:1.55;color:var(--dsw-alias-label-secondary)}",
				".dpu-settings-nav{display:flex;gap:4px;padding:4px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dpu-r-md)}",
				".dpu-settings-nav button{flex:1;cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:var(--dpu-text-md);border:1px solid transparent;border-radius:var(--dpu-r-sm);padding:7px 4px}",
				".dpu-settings-nav button[aria-pressed=true]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-3);border-color:var(--dsw-alias-border-l2);font-weight:600;box-shadow:0 1px 3px #0001}",
				".dpu-save-bar[data-pending=true]{box-shadow:0 -4px 16px #0001}",
				".dpu-account-card,.dpu-extra-accounts{scroll-margin-block:12px 110px;overflow-wrap:anywhere}",
				".dpu-cfg .dpu-options{font-size:var(--dpu-text-md)}",
				".dpu-options .dpu-mode{max-width:420px;margin:0}",
				".dpu-options .dpu-mode button{min-height:30px;min-width:70px}",
				".dpu-options .dpu-actions button{padding:4px 8px;font-size:var(--dpu-text-md)}",
				".dpu-options .dpu-actions button[aria-pressed=true]{border-radius:var(--dpu-r-sm);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover);box-shadow:inset 0 0 0 1px currentColor}",
				".dpu-options .dpu-actions:empty{display:none}",
				".dpu-options label{display:flex;align-items:flex-start;gap:4px;padding-block:2px;cursor:pointer}",
				".dpu-options input{flex:none;margin:2px 0}",
				".dpu-range{border-top:1px solid var(--dsw-alias-border-l2);margin-top:5px}",
				".dpu-range label{align-items:center;justify-content:space-between}",
				".dpu-range input[type=date]{min-width:0;max-width:76%;border-radius:var(--dpu-r-sm);color:inherit;background:transparent;font:inherit;border:1px solid var(--dsw-alias-border-l2);padding:2px 4px}",
				".dpu-actions button:disabled{opacity:.55;cursor:default}",
				".dpu-mode,.dpu-actions{display:flex;gap:6px;flex-wrap:wrap;margin:5px 0}",
				".dpu-mode button,.dpu-add{background:none;color:inherit;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dpu-r-sm);padding:3px 6px}",
				".dpu-mode button{font:inherit;flex:1}",
				".dpu-mode button[aria-pressed=true],.dpu-add:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:currentColor}",
				".dpu-spark{display:flex;align-items:flex-end;gap:2px;height:24px;color:var(--dsw-alias-state-success-primary,#278d83);margin:3px 0}",
				".dpu-widget:hover{background:var(--dsw-alias-interactive-bg-hover)}",
				".dpu-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:var(--dpu-text-md);font-weight:600;line-height:18px}",
				// The title shares the header row with the refresh/settings
				// controls, which stay pinned right.
				".dpu-headleft{display:flex;align-items:center;gap:8px;flex:1;min-width:0}",
				".dpu-brand{white-space:nowrap;flex:none}",
				".dpu-headright{display:flex;align-items:center;gap:6px;min-width:0;flex:none}",
				// The header buttons and the card titles are reached by keyboard:
				// they take the same 1px ring as the metric triggers.
				".dpu-refresh{cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font-size:var(--dpu-text-sm);line-height:18px;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-refresh:hover{color:var(--dsw-alias-label-primary)}",
				// A refresh in progress dims the button and shows the busy cursor; the
				// label stays, so the header never changes width.
				".dpu-refresh[aria-busy=true]{opacity:.6;cursor:progress}",
				".dpu-stale{flex:none;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;white-space:nowrap;color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 16%, transparent);cursor:default}",
				".dpu-settings{cursor:pointer;border:none;background:none;padding:0;color:var(--dsw-alias-label-secondary);font-size:var(--dpu-text-sm);line-height:18px;transition:color var(--dpu-t-hover) var(--dpu-ease)}",
				".dpu-settings:hover{color:var(--dsw-alias-label-primary)}",
				".dpu-refresh:focus-visible,.dpu-settings:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-radius:var(--dpu-r-sm)}",
				".dpu-providers{display:flex;flex-direction:column;gap:9px;min-width:0}",
				".dpu-provider{position:relative;box-sizing:border-box;min-width:0;padding:6px 0 2px;border-top:1px solid var(--dsw-alias-border-l2)}",
				".dpu-provider:first-child{border-top:none;padding-top:0}",
				".dpu-widget[data-mode=compact] .dpu-providers{gap:3px}",
				".dpu-widget[data-mode=compact] .dpu-provider{padding:3px 0 0}",
				".dpu-widget[data-mode=compact] .dpu-provider-body{gap:2px;padding:1px 0}",
				".dpu-compact-row{display:grid;grid-template-columns:minmax(0,44px) minmax(12px,1fr) 40px minmax(0,68px);align-items:center;gap:5px;line-height:16px;font-size:var(--dpu-text-sm);font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}",
				".dpu-compact-row>span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
				".dpu-compact-row>b{text-align:right;font-weight:600;color:var(--dsw-alias-label-primary)}",
				".dpu-compact-row>span:last-child{justify-self:end;max-width:100%;box-sizing:border-box}",
				".dpu-compact-reset{font-size:var(--dpu-text-xs)}",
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
				".dpu-provider-logo.dpu-logo-deepseek{background:#4d6bfe}",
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
				// A balance-only provider (DeepSeek) has no window rows: this line
				// carries the top-up/granted split under the header instead.
				".dpu-provider-note{font-size:var(--dpu-text-xs);line-height:15px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
				".dpu-provider-note.dpu-warn{color:var(--dsw-alias-state-warn-primary)}",
				// A card's own error line reads like the widget-level one below it.
				".dpu-provider-error{font-size:var(--dpu-text-sm);line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}",
				".dpu-account{flex:none;max-width:56px;overflow:hidden;text-overflow:ellipsis;padding:0 2px;border-radius:var(--dpu-r-sm);background:var(--dsw-alias-interactive-bg-hover);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
				".dpu-plan{flex:none;max-width:64px;overflow:hidden;text-overflow:ellipsis;padding:0 2px;border-radius:var(--dpu-r-sm);background:var(--dsw-alias-interactive-bg-hover);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
				".dpu-badge{flex:none;padding:0 4px;border-radius:var(--dpu-r-sm);font-size:var(--dpu-text-2xs);line-height:14px;font-weight:600;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);white-space:nowrap;cursor:default}",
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
				".dpu-tip{position:fixed;z-index:100;box-sizing:border-box;padding:6px 8px;border-radius:var(--dpu-r-md);border:1px solid color-mix(in srgb, var(--dsw-alias-tooltip-label, #fff) 14%, transparent);background:var(--dsw-alias-tooltip-bg,#2b303b);color:var(--dsw-alias-tooltip-label,#fff);font-size:var(--dpu-text-xs);line-height:15px;font-variant-numeric:tabular-nums;white-space:pre-line;overflow-wrap:anywhere;box-shadow:0 6px 22px rgba(0,0,0,.28);pointer-events:auto;user-select:text;animation:dpu-tip-in var(--dpu-t-press) var(--dpu-ease)}",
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
				// The retry lines and the recharge link are reached by keyboard too:
				// the same 1px ring as the header buttons.
				".dpu-err.dpu-retry:focus-visible,.dpu-provider-balance.dpu-recharge:focus-visible{outline:1px solid var(--dsw-alias-label-primary);outline-offset:1px;border-radius:var(--dpu-r-sm)}",
				// Text for screen readers only: the live status line and the final
				// value of a rolling balance (which must never be read frame by frame).
				".dpu-sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}",
				// Reduced motion: the same kill switch as the macOS panel. The
				// balance roll becomes an instant change (see AnimatedBalance), and
				// the pop / fly-away / tooltip fades collapse to their end state.
				"@media (prefers-reduced-motion: reduce){.dpu-widget *,.dpu-widget *::before,.dpu-widget *::after,.dpu-rail *,.dpu-cfg *,.dpu-cfg *::before,.dpu-cfg *::after{animation-duration:.001ms !important;animation-iteration-count:1 !important;transition-duration:.001ms !important;}}",
				// Plugin settings page: the layout stays inline (PS), so these
				// classes carry only hover, focus and transition feedback. The
				// hover colours need !important to win against the inline ones.
				".dpu-cfg-button,.dpu-cfg-input,.dpu-cfg-ghost{transition:color var(--dpu-t-hover) var(--dpu-ease),background var(--dpu-t-hover) var(--dpu-ease),border-color var(--dpu-t-hover) var(--dpu-ease),transform var(--dpu-t-press) var(--dpu-ease)}",
				".dpu-cfg-button:hover:not(:disabled){color:var(--dsw-alias-label-primary)!important;border-color:var(--dsw-alias-label-tertiary)!important;background:var(--dsw-alias-interactive-bg-hover)!important}",
				".dpu-cfg-primary:hover:not(:disabled){color:var(--dsw-alias-bg-layer-3)!important;border-color:transparent!important;background:color-mix(in srgb, var(--dsw-alias-label-primary, #0f1115) 84%, var(--dsw-alias-bg-layer-3, #16181d))!important}",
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
			"view.tokens": "周期 Token",
			"view.today": "今天",
			"view.custom": "自定义日期",
			"view.from": "起始",
			"view.end": "结束",
			"view.range": "{start} 至 {end}（UTC） · {n} 条",
			"view.invalid": "请选择近 30 天内有效的起止日期。",
			"view.legacy": "导出旧版记录",
			"view.legacyConfirm": "旧版数据没有区分账号。确认导出此浏览器内所有旧版记录（JSON）？",
			"view.secure": "请通过 HTTPS 或 localhost 打开并允许本地存储，以区分账号。",
			"view.hint": "按当前可识别的账号展示和导出每日最后一次读数（UTC）。Token 为服务商报告的周期累计值，不可跨天相加。若同名凭据更换账号，请先清除记录。",
			"view.label": "显示与提醒",
			"compact.five-hour": "5 小时",
			"compact.weekly": "周额度",
			"compact.monthly": "月额度",
			"compact.mcp": "MCP",
			"view.compactHint": "每个周期一行，显示用量和重置倒计时。超限或限流时优先显示状态。",
			"view.standardHint": "显示额度和时间进度、Token 统计、用尽预测及高峰提示（如有）。",
			"view.proHint": "在标准模式的基础上，开启历史记录后可查看用量趋势。",
			"view.compact": "极简",
			"view.standard": "标准",
			"view.pro": "专业",
			"view.priority": "按已用百分比从高到低排序",
			"view.start": "＋ 打开设置，连接第一个服务商",
			"view.add": "＋ 添加服务商（{n} 个未配置）",
			"view.used": "最高用量占比",
			"view.balance": "余额",
			"view.expiry": "GLM 重置卡将在 24 小时内到期。",
			"view.quiet": "夜间静音（本地时间 22:00–08:00）",
			"view.alerts": "浏览器提醒（余额低、已用 ≥90%、恢复、重置卡到期）",
			"view.low": "余额低，请查看用量面板。",
			"view.high": "额度已使用至少 90%。",
			"view.recovered": "用量已恢复至预警线以内。",
			"view.blocked": "浏览器不支持通知或未授权。",
			"view.history": "在此浏览器记录近 30 天用量",
			"view.local": "更改立即生效，仅保存在当前浏览器中。",
			"view.days": "近 {n} 天",
			"view.clear": "清除记录",
			"view.confirm": "清除本浏览器内所有服务商的历史记录并停止记录？",
			"view.storageError": "浏览器存储不可用，请检查设置。",
			"view.exportError": "无法导出，请检查浏览器下载权限。",
			"window.rolling": "5 小时窗口",
			"window.five-hour": "5 小时窗口",
			"window.weekly": "周窗口",
			"window.billing-period": "计费周期",
			"region.sgp": "新加坡",
			"region.ams": "阿姆斯特丹",
			"extra.region": "地区",
			"balance.toppedUp": "充值 {amount}",
			"balance.granted": "赠送 {amount}",
			"balance.creditLimit": "授信总额 {amount}",
			"balance.frozen": "冻结 {amount}",
			"balance.creditAvailable": "可用授信 {amount}",
			"balance.unavailable": "账户暂无可用余额",
			"window.daily": "每日",
			"usageOnly.credits": "已用 {used} 积分",
			"usageOnly.requests": "已用 {used} 次请求",
			"usageOnly.period": "{period} · 未提供额度上限",
			"extra.name.qwen-token-plan-individual": "千问 Token Plan · 个人版",
			"extra.name.qwen-token-plan-team": "千问 Token Plan · 团队版",
			"extra.auth.qwen-token-plan-individual": "请在 DSH 凭据中设置，此处只填名称。填 bl 使用当前百炼 CLI 配置，或指定 bl:work。也支持 console:控制台令牌。",
			"extra.auth.qwen-token-plan-team": "请在 DSH 凭据中设置，此处只填名称。百炼 CLI 填 bl::席位ID 或 bl:work:席位ID。也可填 seat:席位ID:AccessKeyId:AccessKeySecret，只授权 GetSubscriptionSeatDetails。",
			"extra.auth.github-copilot": "请在 DSH 凭据中设置，此处只填名称。填 copilot-cli 查询已登录账号的套餐额度。也可用 GitHub 细粒度令牌（Plan 只读）查个人用量，末尾可加 |credits=1000 或 |requests=300 设置本地月预算。",
			"window.copilot-premium": "高级请求",
			"window.copilot-budget": "自定月预算",
			"window.requests.title": "请求次数",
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
		"widget.stale.one.title": "{provider} 正在显示上次成功读取的数据，后台刷新中（上次更新 {time}）；其余服务商为最新数据",
		"widget.stale.some.title": "{providers} 正在显示上次成功读取的数据，后台刷新中（{times}）；其余服务商为最新数据",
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
			"provider.deepseek": "DeepSeek",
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
			"balance.deepseek.setup.title": "没有可用的 DeepSeek 凭据：既未登录 DSH 账户，也没有 API Key。点击打开设置页，或设置 DEEPSEEK_API_KEY。",
			"balance.missing": "无充值额度",
			"balance.missing.title": "Command Code 的 credits 接口未返回购买或免费额度，因此没有充值余额可显示。",
			"balance.details.extra": "购买 {purchased} + 免费 {free}",
			"balance.deepseek": "余额",
			"balance.deepseek.title": "账户余额 {amount}（来源：{source}）",
			"balance.deepseek.split": "充值 {toppedUp} · 赠送 {granted}",
			"balance.deepseek.unavailable": "余额不足，DeepSeek 接口可能拒绝请求",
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
			"update.title": "点击通过 DSH 插件管理器更新到 v{v}（失败时可打开插件管理器或 npm 页面）；发行说明与「跳过此版本」在插件设置页",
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
			"cfg.summary": "在一个侧边栏组件中查看 DeepSeek 余额与 OpenCode GO、Command Code、GLM Code Plan、Kimi Code、MiniMax 的套餐用量。",
			"extra.detected": "本机已检测",
			"extra.use": "使用此凭据",
			"extra.empty": "尚未发现账号。请在下方选择服务商，添加第一个账号。",
			"extra.emptySnapshot": "暂无近期额度快照，请按上方说明完成配置后刷新。",
			"extra.noKey": "未找到凭据，请在 DSH 凭据管理中核对名称。",
			"extra.title": "更多服务商和账号",
			"extra.guide": "请先在 DSH 凭据管理中保存密钥，再选择或填写对应的凭据名称。这里不能填写密钥。分地区的账号只访问所选地区。",
			"extra.environment": "移除账号会保留 DSH 凭据，重启后不会自动重新添加。",
			"extra.invalidVendor": "请选择服务商。",
			"extra.invalidAlias": "别名最多 32 位，由大写字母、数字和下划线组成，不能以下划线开头。",
			"extra.duplicate": "同一服务商、同一地区的账号请使用不同别名。",
			"extra.invalidRef": "请输入匹配此服务商的凭据名称，例如下方建议值。仅支持大写字母、数字和下划线。",
			"extra.blocked": "请检查账号别名和凭据名称。最多可添加 16 个扩展账号。",
			"extra.overrideHint": "保存后将清除自定义接口地址，改用所选地区的接口。请确认凭据适用于该地区。",
			"extra.editHint": "改名或切换地区不会更改凭据名称。保存后将使用所选地区的接口，必要时请同时更换凭据。",
			"extra.pending": "保存后将读取此账号的用量。",
			"extra.remove": "移除",
			"extra.vendor": "服务商及地区",
			"extra.alias": "别名（可选，显示在面板和导出中）",
			"extra.ref": "DSH 凭据名称",
			"extra.choose": "选择服务商和地区",
			"extra.add": "＋ 添加账号",
			"extra.local": "本地额度快照",
			"extra.privacy": "启用后由 DSH 所在设备读取本地数据。快照最多保留 24 小时的有效窗口，可能来自上次登录，不参与历史和提醒。",
			"extra.codex": "从本机 Codex 近期会话文件末尾读取额度。请先使用一次 Codex，保存后刷新。",
			"extra.claude": "需要配置 Claude Code 的 statusLine 命令。只有状态栏输入包含额度时才会生成快照。",
			"extra.setup": "查看 Claude Code 配置步骤",
			"extra.statusLine": "安装后将下面的字段合并进个人 Claude Code 设置。已有状态栏时请保留原命令，将输入副本另传给 dsh-quota-claude --quiet。",
			"cfg.search": "搜索服务商或别名",
			"cfg.clearSearch": "清空搜索",
			"cfg.noResults": "没有匹配的账号。",
			"cfg.discard": "重新加载会放弃尚未保存的账号修改。继续吗？",
			"cfg.manage": "添加账号",
			"cfg.findError": "定位错误",
			"cfg.accountCount": "已启用 {enabled} / {total}",
			"cfg.title": "服务商用量设置",
			"cfg.lead": "可直接修改别名和地区，保存后生效。凭据只填名称，请勿粘贴密钥。",
			"cfg.providers": "服务商和账号",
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
		"cfg.credential.invalid": "凭据引用只能包含字母、数字和下划线，且不能以数字开头（最长 128 个字符）；留空表示自动选择。",
		"cfg.credential.blocked": "有 {n} 个凭据引用无效，修正后才能保存。",
		"cfg.update.available": "新版本 v{v} 可用",
		"cfg.update.skipped": "已跳过 v{v}，有更新的版本时会再次提示。",
		"cfg.update.notes": "发行说明",
		"cfg.update.skip": "跳过此版本",
		"cfg.update.unskip": "恢复提示",
		"cfg.update.how": "点击侧边栏组件标题栏的「新版本」徽标，即可通过 DSH 插件管理器更新。"
		};
		const en = {
			"view.tokens": "Period tokens",
			"view.today": "Today",
			"view.custom": "Custom dates",
			"view.from": "From",
			"view.end": "Through",
			"view.range": "{start} to {end} UTC · {n} records",
			"view.invalid": "Select a valid range in the last 30 days.",
			"view.legacy": "Export legacy history",
			"view.legacyConfirm": "Older records are not account-specific. Export all legacy history from this browser as JSON?",
			"view.secure": "Use HTTPS or localhost and enable local storage for account-specific history.",
			"view.hint": "View and export daily snapshots for currently detected accounts (UTC). Period tokens are reported totals. Do not sum them across days. Clear history before reusing a credential name for a different account.",
			"view.label": "Display & alerts",
			"compact.five-hour": "5h",
			"compact.weekly": "Weekly",
			"compact.monthly": "Monthly",
			"compact.mcp": "MCP",
			"view.compactHint": "One line per window with usage and time to reset. Limit warnings take priority.",
			"view.standardHint": "Show usage and time bars, token counts, forecasts and peak hours when available.",
			"view.proHint": "Show Standard details plus usage trends when history is enabled.",
			"view.compact": "Compact",
			"view.standard": "Standard",
			"view.pro": "Pro",
			"view.priority": "Sort by highest usage first",
			"view.start": "＋ Connect your first provider in Settings",
			"view.add": "＋ Add provider ({n} not configured)",
			"view.used": "Highest usage",
			"view.balance": "Balance",
			"view.expiry": "A GLM reset card expires within 24 hours.",
			"view.quiet": "Quiet hours (22:00–08:00 local time)",
			"view.alerts": "Browser alerts for low balance, ≥90% usage, recovery and reset card expiry",
			"view.low": "Low balance. Check your usage panel.",
			"view.high": "At least 90% of a quota has been used.",
			"view.recovered": "Usage is back within warning limits.",
			"view.blocked": "Browser notifications are unavailable or blocked.",
			"view.history": "Save 30 days of history in this browser",
			"view.local": "Changes apply immediately and are saved only in this browser.",
			"view.days": "{n} days",
			"view.clear": "Clear history",
			"view.confirm": "Clear all provider history in this browser and stop recording?",
			"view.storageError": "Browser storage unavailable. Check your settings.",
			"view.exportError": "Cannot export. Check browser download permissions.",
			"window.rolling": "5-hour window",
			"window.five-hour": "5-hour window",
			"window.weekly": "Weekly",
			"window.billing-period": "Billing period",
			"region.sgp": "Singapore",
			"region.ams": "Amsterdam",
			"extra.region": "Region",
			"balance.toppedUp": "Paid balance {amount}",
			"balance.granted": "Promotional balance {amount}",
			"balance.creditLimit": "Credit limit {amount}",
			"balance.frozen": "Frozen {amount}",
			"balance.creditAvailable": "Available credit {amount}",
			"balance.unavailable": "No available balance",
			"window.daily": "Daily",
			"usageOnly.credits": "{used} credits used",
			"usageOnly.requests": "{used} requests used",
			"usageOnly.period": "{period} · No limit reported",
			"extra.name.qwen-token-plan-individual": "Qwen Token Plan · Individual",
			"extra.name.qwen-token-plan-team": "Qwen Token Plan · Team",
			"extra.auth.qwen-token-plan-individual": "Store the value in DSH Credentials. Enter only the reference here. Use bl for your current Bailian CLI profile, bl:work for a named profile or console:token.",
			"extra.auth.qwen-token-plan-team": "Store the value in DSH Credentials. Enter only the reference here. Use bl::seatId or bl:work:seatId with Bailian CLI. Alternatively use seat:seatId:AccessKeyId:AccessKeySecret with only GetSubscriptionSeatDetails permission.",
			"extra.auth.github-copilot": "Store the value in DSH Credentials. Enter only the reference here. Use copilot-cli for the signed-in plan quota or a fine-grained GitHub token (Plan read) for personal usage. Append |credits=1000 or |requests=300 for a local monthly budget.",
			"window.copilot-premium": "Premium requests",
			"window.copilot-budget": "Custom monthly budget",
			"window.requests.title": "Requests",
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
		"widget.stale.one.title": "{provider} shows its last successful read while refreshing (last update {time}); the other cards are current",
		"widget.stale.some.title": "{providers} show their last successful read while refreshing ({times}); the other cards are current",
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
			"provider.deepseek": "DeepSeek",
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
			"balance.deepseek.setup.title": "No usable DeepSeek credential: neither a DSH account sign-in nor an API key. Open settings, or set DEEPSEEK_API_KEY.",
			"balance.missing": "No top-up",
			"balance.missing.title": "Command Code's credits response carried no purchased or free credits, so there is no top-up balance to show.",
			"balance.details.extra": "purchased {purchased} + free {free}",
			"balance.deepseek": "Balance",
			"balance.deepseek.title": "Account balance {amount} (source: {source})",
			"balance.deepseek.split": "Topped up {toppedUp} · Granted {granted}",
			"balance.deepseek.unavailable": "Balance too low; DeepSeek may reject requests",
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
			"update.title": "Click to update to v{v} through DSH's plugin manager (falls back to its Plugins panel or the npm page); release notes and “Skip this version” are in the plugin settings",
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
			"cfg.summary": "DeepSeek balance and OpenCode GO, Command Code, GLM Code Plan, Kimi Code and MiniMax plan usage in one sidebar widget.",
			"extra.detected": "Detected locally",
			"extra.use": "Use credential",
			"extra.empty": "No accounts detected. Select a provider below to add your first account.",
			"extra.emptySnapshot": "No recent snapshot. Follow the setup instructions above, then refresh.",
			"extra.noKey": "No credential found. Check the name in DSH Credentials.",
			"extra.title": "More providers and accounts",
			"extra.guide": "Save your key in DSH Credentials first. Select or enter its reference here. Never paste an API key. Regional accounts use only the selected region.",
			"extra.environment": "Removing an account keeps its DSH credential and prevents automatic relinking on restart.",
			"extra.invalidVendor": "Choose a provider.",
			"extra.invalidAlias": "Use up to 32 uppercase letters, digits or underscores. Start with a letter or digit.",
			"extra.duplicate": "Use different aliases for accounts with the same provider and region.",
			"extra.invalidRef": "Enter a credential reference for this provider using uppercase letters, digits and underscores. See the suggestion below.",
			"extra.blocked": "Check aliases and credential names. Up to 16 additional accounts are supported.",
			"extra.overrideHint": "Saving clears the custom endpoint and uses the selected region. Check that the credential works in that region.",
			"extra.editHint": "Renaming or changing regions keeps the credential reference. After saving, requests use the selected region. Change the reference too if needed.",
			"extra.pending": "Save to load this account’s usage.",
			"extra.remove": "Remove",
			"extra.vendor": "Provider and region",
			"extra.alias": "Alias (optional, shown in panel and exports)",
			"extra.ref": "DSH credential reference",
			"extra.choose": "Choose provider and region",
			"extra.add": "＋ Add account",
			"extra.local": "Local quota snapshots",
			"extra.privacy": "The DSH host reads local files when enabled. Unexpired windows from the last 24 hours may belong to a previous login. Snapshots are excluded from history and alerts.",
			"extra.codex": "Reads quota events from the ends of recent local Codex session files. Use Codex on this machine, save, then refresh.",
			"extra.claude": "Requires a Claude Code statusLine command. A snapshot is available only when the status line receives rate limits.",
			"extra.setup": "Set up Claude Code",
			"extra.statusLine": "Install the command above and merge the field below into your personal Claude Code settings. To keep an existing status line, pipe a copy of its input to dsh-quota-claude --quiet.",
			"cfg.search": "Search providers or aliases",
			"cfg.clearSearch": "Clear search",
			"cfg.noResults": "No matching accounts.",
			"cfg.discard": "Reload and discard unsaved account changes?",
			"cfg.manage": "Add account",
			"cfg.findError": "Go to error",
			"cfg.accountCount": "{enabled} of {total} enabled",
			"cfg.title": "Provider usage settings",
			"cfg.lead": "Edit aliases and regions here, then save. Enter credential names only. Never paste an API key.",
			"cfg.providers": "Providers and accounts",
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
		"cfg.credential.invalid": "A credential ref may only contain letters, digits and underscores, and cannot start with a digit (128 characters at most); leave it empty for the automatic choice.",
		"cfg.credential.blocked": "{n} invalid credential ref(s); fix them before saving.",
		"cfg.update.available": "v{v} available",
		"cfg.update.skipped": "v{v} skipped; you will be told again when a newer release appears.",
		"cfg.update.notes": "Release notes",
		"cfg.update.skip": "Skip this version",
		"cfg.update.unskip": "Unskip",
		"cfg.update.how": "Click the version badge in the sidebar widget's header to update through DSH's plugin manager."
		};
		// ── data helpers ──────────────────────────────────────────────────

		/** Fraction of the window ALREADY elapsed, derived from its reset time. */
		function timeElapsedFraction(resetsAt, windowMs) {
			if (!resetsAt) return null;
			const span = Number(windowMs);
			if (!Number.isFinite(span) || span <= 0) return null;
			const reset = new Date(resetsAt).getTime();
			if (!Number.isFinite(reset)) return null;
			const elapsed = (span - (reset - Date.now())) / span;
			if (!Number.isFinite(elapsed)) return null;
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
			return typeof window.hintKey === "string" && WINDOW_KEY.test(window.hintKey) ? t(window.hintKey) : "";
		}

		/** Hover title: the absolute reset time plus the state the slot no longer shows. */
		function timeSlotTitle(t, window) {
			const parts = [];
			if (window.resetsAt) {
				const at = new Date(window.resetsAt).getTime();
				if (Number.isFinite(at)) parts.push(t("time.resetsAt", { time: localStamp(at, unitLocaleOf(t), "full") }));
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
			return t("window.projection.short", { date: localStamp(when, unitLocaleOf(t), "date") });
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
			const base = t(window.key === "copilot-budget" ? "window.copilot-budget" : window.unit === "credits" ? "window.credits.title" : window.unit === "requests" ? "window.requests.title" : window.key === "mcp" ? "window.calls.title" : "window.usage.title") + ": " + usageText;
			const extras = [];
			if (["credits", "requests"].includes(window.unit) && Number.isFinite(window.remaining)) {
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
		// Reuse formatters across window rows and poll renders. Keep only the
		// active locale so switching languages cannot grow the cache.
		const dateFields = { year: "numeric", month: "numeric", day: "numeric" };
		const fullFields = { ...dateFields, hour: "numeric", minute: "numeric", second: "numeric" };
		const stampOptions = {
			date: dateFields,
			full: fullFields,
			journal: { ...fullFields, hour12: false },
			clock: { hour: "2-digit", minute: "2-digit" }
		};
		let stampLocale;
		const stampFormats = new Map();
		function localStamp(value, locale, kind) {
			if (locale !== stampLocale) {
				stampFormats.clear();
				stampLocale = locale;
			}
			if (!stampFormats.has(kind)) {
				stampFormats.set(kind, new Intl.DateTimeFormat(locale || undefined, stampOptions[kind]));
			}
			return stampFormats.get(kind).format(value);
		}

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
					time: formatDateTime(used.last.at, unitLocaleOf(t)),
					type: t(used.last.kind === "week" ? "glm.reset.week" : "glm.reset.fiveHour")
				}));
			}
			if (failure !== null) {
				lines.push(t("glm.reset.autoFailed", { time: formatDateTime(failure.at, unitLocaleOf(t)), message: failure.message }));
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

		/**
		 * Local date+time for health expiry stamps; "" when invalid. `locale` is
		 * the active dictionary's ("zh" / "en"), so a DSH running Chinese on an
		 * English browser still stamps times the Chinese way.
		 */
		function formatDateTime(value, locale) {
			const date = new Date(value);
			if (Number.isNaN(date.getTime())) return "";
			try {
				return localStamp(date, locale, "journal");
			} catch (_error) {
				return date.toISOString();
			}
		}

		/** Compact local clock "HH:MM" for the 「更新于」 stamp; "" when invalid. */
		function formatClock(ms, locale) {
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return "";
			try {
				return localStamp(ms, locale, "clock");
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

		/**
		 * True when the console's model summary names a DeepSeek model, or when
		 * no model information arrived at all: OpenCode GO only prices DeepSeek
		 * on the peak schedule, so an account that provably never touched it is
		 * not told about a schedule that cannot affect it.
		 * @param {unknown} models `meta.models` of the OpenCode GO result
		 */
		function opencodeGoPricesDeepSeek(models) {
			if (!Array.isArray(models) || models.length === 0) return true;
			return models.some((entry) => typeof entry?.model === "string" && /deepseek/i.test(entry.model));
		}

		/**
		 * The peak hint for one provider, or null when its schedule is unknown.
		 * @param {{ id?: string, meta?: { models?: unknown } }} provider
		 */
		function peakHintFor(provider, t, nowMs) {
			const id = provider?.id;
			// Own properties only: an id like `__proto__` must not resolve to
			// Object.prototype and crash the schedule destructuring.
			const spec = Object.hasOwn(PEAK_HINTS, id) ? PEAK_HINTS[id] : undefined;
			if (spec === undefined) return null;
			if (id === "opencode-go" && !opencodeGoPricesDeepSeek(provider?.meta?.models)) return null;
			return peakHint(t, nowMs, spec);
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

		/** Symbols for the currencies the vendors report; other codes keep their ISO text. */
		const CURRENCY_SYMBOLS = { USD: "$", CNY: "¥", EUR: "€", GBP: "£", JPY: "¥" };

		/** Format a provider balance for the badge. */
		function formatMoney(balance) {
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			const amount = balance.amount.toFixed(2);
			// A malformed currency (object, number) must not render as "[object Object]".
			const currency = typeof balance.currency === "string" && balance.currency !== "" ? balance.currency : "USD";
			const symbol = Object.hasOwn(CURRENCY_SYMBOLS, currency) ? CURRENCY_SYMBOLS[currency] : "";
			return symbol === "" ? amount + " " + currency : symbol + amount;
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
		// The host's low-balance thresholds (plugin settings). The defaults are
		// the host schema's own, so an older payload still paints.
		let balanceThresholds = { warn: 5, critical: 1 };

		/**
		 * Adopt the thresholds of a usage document: finite and non-negative,
		 * critical never above warn, anything malformed back to the default.
		 * @param {{ warn?: unknown, critical?: unknown } | null | undefined} thresholds
		 */
		function setBalanceThresholds(thresholds) {
			const read = (value, fallback) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback);
			const warn = read(thresholds?.warn, 5);
			balanceThresholds = { warn, critical: Math.min(read(thresholds?.critical, 1), warn) };
		}

		function balanceTone(balance) {
			if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) return "";
			if (balance.amount <= balanceThresholds.critical) return " dpu-critical";
			if (balance.amount <= balanceThresholds.warn) return " dpu-low";
			return "";
		}

		/** Animate a balance from its previous value to the refreshed value. */
	/** True when the user asked for reduced motion (the stylesheet's kill switch covers the CSS side). */
	function prefersReducedMotion() {
		try {
			return typeof window !== "undefined" && typeof window.matchMedia === "function"
				&& window.matchMedia("(prefers-reduced-motion: reduce)").matches === true;
		} catch (_error) {
			return false;
		}
	}

	/**
	 * Animate a balance from its previous value to the refreshed value.
	 *
	 * The rolling digits are sight-only: they are hidden from assistive
	 * technology and a static copy of the final value is announced instead, so
	 * a screen reader never reads forty intermediate numbers. With reduced
	 * motion requested the value simply changes.
	 */
	function AnimatedBalance({ value, currency, delta }) {
		const from = delta && typeof delta.from === "number" ? delta.from : value;
		const [shown, setShown] = react.useState(from);
		const target = typeof value === "number" ? value : from;
		const animating = delta !== null && delta !== undefined && typeof delta.from === "number" && from !== target;
		const finalText = formatMoney({ amount: target, currency });
		// Hooks run unconditionally; the branches below only decide what to show.
		react.useEffect(() => {
			if (!animating) {
				setShown(target);
				return undefined;
			}
			if (prefersReducedMotion() || typeof window.requestAnimationFrame !== "function") {
				setShown(target);
				return undefined;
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
		if (!animating) return finalText;
		return react_jsx_runtime.jsx("span", { className: "dpu-balance-value", children: [
			react_jsx_runtime.jsx("span", { "aria-hidden": "true", children: formatMoney({ amount: shown, currency }) }, "roll"),
			react_jsx_runtime.jsx("span", { className: "dpu-sr-only", children: finalText }, "final")
		] }, "value");
	}

	/** Running id for tooltip elements, so a trigger can describe its popover. */
	let tipSeq = 0;

	/** How long a left popover stays, so the pointer can move into it. */
	const TIP_HOVER_CLOSE_MS = 150;

	/**
	 * Instant, click-pinnable tooltip shared by metric rows.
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
		const closeTimerRef = react.useRef(null);
		// Leaving the trigger does not close the popover at once: the pointer may
		// be on its way into it, where the detail can be selected and copied
		// (workspace and model names live there). Entering the popover cancels
		// the close; leaving it schedules another.
		const cancelClose = () => {
			if (closeTimerRef.current !== null) {
				window.clearTimeout(closeTimerRef.current);
				closeTimerRef.current = null;
			}
		};
		const scheduleClose = () => {
			cancelClose();
			closeTimerRef.current = window.setTimeout(() => {
				closeTimerRef.current = null;
				setHovered(false);
			}, TIP_HOVER_CLOSE_MS);
		};
		react.useEffect(() => cancelClose, []);
		// The open popover is described by its trigger (WAI-ARIA tooltip
		// pattern), so a screen reader reads the detail after the label.
		const tipIdRef = react.useRef(null);
		if (tipIdRef.current === null) tipIdRef.current = "dpu-tip-" + (++tipSeq);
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
					const width = Math.max(0, Math.min(limit, viewportWidth - 16));
					const left = Math.max(8, Math.min(rect.left, viewportWidth - width - 8));
					const measured = tipRef.current && typeof tipRef.current.offsetHeight === "number"
						? tipRef.current.offsetHeight
						: 0;
					const height = measured > 0 ? measured : 72;
					const next = rect.top >= height + 16
						? { left, width, bottom: viewportHeight - rect.top + 6 }
						: { left, width, top: Math.max(8, Math.min(rect.bottom + 6, viewportHeight - height - 8)) };
					setPlace(previous => previous && previous.left === left && previous.width === width
						&& previous.top === next.top && previous.bottom === next.bottom ? previous : next);
				};
				placeTip();
				window.addEventListener("resize", placeTip);
				window.addEventListener("scroll", placeTip, true);
				return () => {
					window.removeEventListener("resize", placeTip);
					window.removeEventListener("scroll", placeTip, true);
				};
			}, [open, limit, text]);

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
				"aria-describedby": open ? tipIdRef.current : undefined,
				onMouseEnter: () => { cancelClose(); setHovered(true); },
				onMouseLeave: scheduleClose,
				onFocus: () => { cancelClose(); setHovered(true); },
				onBlur: () => { cancelClose(); setHovered(false); },
				onClick: () => setPinned((value) => !value),
				onKeyDown: (event) => {
					// Escape dismisses a hover/focus-opened popover too: the
					// document listener below only exists while it is pinned.
					if (event.key === "Escape" && open) {
						event.preventDefault();
						setPinned(false);
						setHovered(false);
						return;
					}
					if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
						event.preventDefault();
						setPinned((value) => !value);
					}
				},
				children: [
					react_jsx_runtime.jsx("span", { className: textClassName, children }),
				open ? react_jsx_runtime.jsx("span", {
					ref: tipRef,
					id: tipIdRef.current,
					className: "dpu-tip",
						role: "tooltip",
						style: place === null ? { visibility: "hidden" } : place,
						onMouseEnter: cancelClose,
						onMouseLeave: scheduleClose,
						children: text
					}) : null
				]
			});
		}

		/** Token/credit metric with an instant breakdown tooltip. */
		function MetricTip({ className, text, children }) {
			return InstantTip({ className, text, children, textClassName: "dpu-row-tokens-text", maxWidth: 250 });
		}

		/** Snapshot the current balances keyed by provider id. */
		function balancesFromProviders(providers) {
			const out = {};
			for (const provider of providers ?? []) {
				const balance = provider?.balance;
				if (!balance || typeof balance.amount !== "number" || !Number.isFinite(balance.amount)) continue;
				out[provider.id] = {
					identity: accountIdentity(provider),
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
				if (before.identity && before.identity !== accountIdentity(provider)) continue;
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

		// One optional `.hint` segment: window definitions carry `window.<key>.hint`
		// for the time slot, while labels stay `window.<key>` / `balance.<key>`.
		const WINDOW_KEY = /^(window|balance)\.[a-z0-9-]+(\.hint)?$/;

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
			"qwen-token-plan-individual": { short: "Q", className: "dpu-logo-qwen" },
			"qwen-token-plan-team": { short: "Q", className: "dpu-logo-qwen" },
			"github-copilot": { short: "GH", className: "dpu-logo-github" },
			xiaomi: { short: "Mi", className: "dpu-logo-xiaomi" },
			"xiaomi-token-plan": { short: "TP", className: "dpu-logo-xiaomi" },
			moonshot: { short: "MS", className: "dpu-logo-moonshot" },
			vercel: { short: "VC", className: "dpu-logo-vercel" },
			openrouter: { short: "OR", className: "dpu-logo-openrouter" },
			"claude-local": { short: "CL", className: "dpu-logo-claude" },
			"codex-local": { short: "CX", className: "dpu-logo-codex" },
			deepseek: { short: "DS", className: "dpu-logo-deepseek" },
			"opencode-go": { short: "GO", className: "dpu-logo-opencode-go" },
			"command-code": { short: "CC", className: "dpu-logo-command-code" },
			glm: { short: "GLM", className: "dpu-logo-glm" },
			kimi: { short: "K", className: "dpu-logo-kimi" },
			minimax: { short: "MM", className: "dpu-logo-minimax" }
		};

		/** Small colored provider mark shared by the widget and settings cards. */
		function providerLogo(provider) {
			const id = provider && typeof provider.id === "string" ? provider.id.split(":")[0] : "";
			const base = EXTRA_VENDORS[id.toUpperCase()]?.[1] ?? id;
			const logo = Object.hasOwn(PROVIDER_LOGOS, base) ? PROVIDER_LOGOS[base] : {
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

		function usageSummary(t, provider) {
			const meta = provider?.meta;
			if (provider?.status !== "ok" || !meta?.usageOnly || !Number.isFinite(meta.used) || meta.used < 0
				|| !["credits", "requests"].includes(meta.unit)) return "";
			return t("usageOnly." + meta.unit, { used: meta.used.toLocaleString(undefined, { maximumFractionDigits: 12 }) });
		}

		function providerPctText(provider) {
			const pct = primaryPercent(provider);
			// A balance-only provider (DeepSeek) shows its money chip instead of
			// a meaningless "—%".
			if (pct === null && providerWindows(provider).length === 0 && provider?.balance) return "";
			return pct === null ? "—" : formatPercent(pct) + "%";
		}

		function balanceBreakdown(t, balance) {
			const details = balance?.details;
			if (!details) return "";
			const money = amount => formatMoney({ amount, currency: balance.currency });
			const parts = [];
			if (Number.isFinite(details.purchased)) {
				parts.push(t("balance.details.extra", { purchased: money(details.purchased), free: money(details.free ?? 0) }));
			}
			if (Number.isFinite(details.toppedUp) && Number.isFinite(details.granted)) {
				parts.push(t("balance.deepseek.split", { toppedUp: money(details.toppedUp), granted: money(details.granted) }));
			} else if (Number.isFinite(details.toppedUp)) {
				parts.push(t("balance.toppedUp", { amount: money(details.toppedUp) }));
			} else if (Number.isFinite(details.granted)) {
				parts.push(t("balance.granted", { amount: money(details.granted) }));
			}
			for (const field of ["creditAvailable", "creditLimit", "frozen"]) {
				if (Number.isFinite(details[field]) && details[field] > 0) parts.push(t("balance." + field, { amount: money(details[field]) }));
			}
			return parts.join(" · ");
		}

		function providerBalanceNote(t, provider) {
			const usage = usageSummary(t, provider);
			if (usage) return react_jsx_runtime.jsx("div", {
				className: "dpu-provider-note", children: t("usageOnly.period", { period: provider.meta.period })
			}, "usage-note");
			const balance = provider?.balance;
			if (!balance || typeof balance !== "object") return null;
			const breakdown = balanceBreakdown(t, balance);
			if (balance.details?.available === false) {
				const warning = t(provider.id.split(":")[0] === "deepseek" ? "balance.deepseek.unavailable" : "balance.unavailable");
				return react_jsx_runtime.jsx("div", { className: "dpu-provider-note dpu-warn", children: warning }, "balance-note");
			}
			if (breakdown) {
				return react_jsx_runtime.jsx("div", { className: "dpu-provider-note", children: breakdown }, "balance-note");
			}
			if (provider.meta?.balanceOnly && Number.isFinite(balance.amount)) {
				return react_jsx_runtime.jsx("div", {
					className: "dpu-provider-note",
					children: t("view.balance") + " · " + formatMoney(balance)
				}, "balance-note");
			}
			return null;
		}

		function providerTitle(t, provider) {
			const parts = [provider.name || t("provider." + provider.id), usageSummary(t, provider) || providerPctText(provider)];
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
			return parts.filter((part) => typeof part === "string" && part !== "").join(" · ");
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
				const metric = pct === null ? money : formatPercent(pct) + "%" + (money === "" ? "" : " · " + money);
				return name + " " + (metric === "" ? "—" : metric);
			}).join(" · ");
		}

	/**
	 * Tooltip of the 「缓存」 badge. The host flags the whole document as soon
	 * as one provider is answered from its last good read, so the badge names
	 * the cards that are really behind — each with the time it last answered
	 * fresh — and says the rest are current. A host that flags only the
	 * document (an older payload) or a document with every card stale gets the
	 * single-stamp wording.
	 */
	function staleBadgeTitle(t, data, freshAt, lastFreshAt) {
		const locale = unitLocaleOf(t);
		const stamp = (ms) => (typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? formatClock(ms, locale) : "—");
		const providers = orderedProviders(data);
		const stale = providers.filter((provider) => provider.servedStale === true);
		if (stale.length === 0 || stale.length === providers.length) {
			return t("widget.stale.title", { time: stamp(lastFreshAt) });
		}
		const nameOf = (provider) => asText(provider.name) || t("provider." + provider.id);
		if (stale.length === 1) {
			return t("widget.stale.one.title", { provider: nameOf(stale[0]), time: stamp(freshAt.get(stale[0].id)) });
		}
		const times = stale.map((provider) => nameOf(provider) + " " + stamp(freshAt.get(provider.id))).join(" · ");
		return t("widget.stale.some.title", { providers: stale.map(nameOf).join(" · "), times });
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
	// applied and keep the badge quiet meanwhile. The marker also says whether
	// DSH still has to be restarted: the Host cannot know that for a registry
	// install, and without the flag a page reload would drop the reminder.
	const UPDATE_APPLIED_KEY = "dsh-multi-provider-usage.applied-update";
	// A version the user chose not to be told about again (Sparkle's "skip
	// this version"): the badge stays quiet until a newer release appears.
	const UPDATE_SKIPPED_KEY = "dsh-multi-provider-usage.skipped-update";

	/**
	 * The browser's localStorage (the collapse state reads it the same way), or
	 * null without one. Going through `window` keeps a bare host without a
	 * storage seat from ever touching a `localStorage` global.
	 */
	function localStore() {
		try {
			if (typeof window !== "undefined") return typeof window.localStorage === "undefined" ? null : window.localStorage;
			return typeof localStorage === "undefined" ? null : localStorage;
		} catch (_error) {
			return null;
		}
	}

	/** Read a string setting; "" when absent or unreadable. */
	function readLocalSetting(key) {
		const store = localStore();
		if (store === null) return "";
		try {
			const value = store.getItem(key);
			return typeof value === "string" ? value : "";
		} catch (_error) {
			return "";
		}
	}

	/** Write a string setting; an empty value removes it. Best effort. */
	function writeLocalSetting(key, value) {
		const store = localStore();
		if (store === null) return;
		try {
			if (value === "") store.removeItem(key);
			else store.setItem(key, value);
		} catch (_error) {
			// no storage (private mode): the setting simply does not persist
		}
	}

	/**
	 * The update this browser already applied — `{ version, restartRequired }`
	 * — or null. A marker written by an older build is the bare version and
	 * carries no restart flag.
	 */
	function readAppliedUpdate() {
		const raw = readLocalSetting(UPDATE_APPLIED_KEY);
		if (raw === "") return null;
		if (raw.charAt(0) === "{") {
			try {
				const parsed = JSON.parse(raw);
				if (parsed && typeof parsed === "object" && typeof parsed.v === "string" && parsed.v !== "") {
					return { version: parsed.v, restartRequired: parsed.r === true };
				}
			} catch (_error) {
				// fall through: not a marker this build wrote
			}
		}
		return { version: raw, restartRequired: false };
	}

	/** The version this browser already updated to, or "". */
	function readAppliedUpdateVersion() {
		const applied = readAppliedUpdate();
		return applied === null ? "" : applied.version;
	}

	/** Remember that this browser applied `version` (best effort). */
	function markUpdateApplied(version, restartRequired) {
		if (typeof version !== "string" || version === "") return;
		writeLocalSetting(UPDATE_APPLIED_KEY, JSON.stringify({ v: version, r: restartRequired === true }));
	}

	/** The version the user skipped, or "". */
	function readSkippedUpdateVersion() {
		return readLocalSetting(UPDATE_SKIPPED_KEY);
	}

	/** Stop advertising `version`; a newer release is still announced. */
	function skipUpdateVersion(version) {
		if (typeof version !== "string" || version === "") return;
		writeLocalSetting(UPDATE_SKIPPED_KEY, version);
	}

	/** Advertise the skipped version again. */
	function unskipUpdateVersion() {
		writeLocalSetting(UPDATE_SKIPPED_KEY, "");
	}

	/** Release notes of one version (the repository's `vX.Y.Z` tag). */
	function releaseNotesUrl(version) {
		return RELEASES_URL + "/tag/v" + String(typeof version === "string" ? version : "").replace(/^v/, "");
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
	 * The settings page's update row: what an update prompt is expected to
	 * carry (Sparkle, electron-updater) and a sidebar badge cannot — a link to
	 * the release notes, "skip this version", and the way back once skipped.
	 * The update itself still starts from the widget badge, which owns the
	 * two-click confirmation; the row only points there.
	 */
	function UpdateRow(props) {
		const t = props.t;
		const update = props.update && typeof props.update === "object" ? props.update : null;
		const version = update !== null && update.available === true
			&& typeof update.latest === "string" && update.latest !== "" ? update.latest : "";
		if (version === "") return null;
		const skipped = readSkippedUpdateVersion() === version;
		const change = (apply) => () => {
			apply(version);
			if (typeof props.onChanged === "function") props.onChanged();
		};
		const smallButton = { ...PS.button, ...PS.buttonSmall };
		return react_jsx_runtime.jsx("div", {
			style: PS.field,
			children: [
				react_jsx_runtime.jsx("div", {
					style: PS.row,
					children: [
						react_jsx_runtime.jsx("span", {
							style: PS.usageRowValue,
							children: skipped ? t("cfg.update.skipped", { v: version }) : t("cfg.update.available", { v: version })
						}, "text"),
						react_jsx_runtime.jsx("a", {
							style: PS.inviteLink,
							href: releaseNotesUrl(version),
							target: "_blank",
							rel: "noreferrer",
							children: t("cfg.update.notes")
						}, "notes"),
						react_jsx_runtime.jsx("button", {
							type: "button",
							className: "dpu-cfg-button",
							style: smallButton,
							onClick: skipped ? change(unskipUpdateVersion) : change(skipUpdateVersion),
							children: skipped ? t("cfg.update.unskip") : t("cfg.update.skip")
						}, "skip")
					]
				}, "row"),
				// Only a manager-owned install updates from the badge; a linked
				// checkout is told what to do by its own chip's tooltip.
				update.managed === true && !skipped
					? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.update.how") }, "how")
					: null
			]
		}, "update-row");
	}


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
		// Browser-local preferences. Do not copy host payloads, account names,
		// source URLs, credential references or upstream errors into storage.
		const viewKey = PACKAGE_NAME + ":view:v1";
		const legacyKey = PACKAGE_NAME + ":daily:v1";
		const historyKey = PACKAGE_NAME + ":daily:v2";
		const saltKey = PACKAGE_NAME + ":local-salt:v2";
		const alertsKey = PACKAGE_NAME + ":alerts:v2";
		// Native storage events only reach other tabs. Settings and the
		// sidebar can be mounted simultaneously in the same DSH window.
		const localListeners = new Set();
		function changedLocal(key, value) {
			for (const listener of localListeners) listener({ key }, value);
		}
		const modes = ["compact", "standard", "pro"];
		function readLocal(key) {
			try { return JSON.parse(window.localStorage.getItem(key)); }
			catch { return null; }
		}

		function readView() {
			const stored = readLocal(viewKey);
			return {
				mode: modes.includes(stored?.mode) ? stored.mode : "standard",
				days: [1, 7, 30].includes(stored?.days) ? stored.days : 7,
				range: validDay(stored?.range?.start) && validDay(stored.range.end)
					&& stored.range.start >= utcDay(Date.now() - 29 * dayMs) && stored.range.end <= utcDay(Date.now())
					&& stored.range.start <= stored.range.end ? { start: stored.range.start, end: stored.range.end } : null,
				priority: stored?.priority === true,
				quiet: stored?.quiet === true,
				history: stored?.history === true,
				alerts: stored?.alerts === true && window.Notification?.permission === "granted"
			};
		}

		function needsSetup(provider) {
			return provider.status === "error" && provider.code === "no-credential"
				&& !provider.balance && !provider.lastGoodAt
				&& !["read-failed", "invalid-response", "service-unavailable"].includes(provider.fallback?.reason);
		}

		function isLocalSnapshot(row) {
			return Boolean(row.meta?.snapshotAt) || row.source === "local-snapshot"
				|| row.id === "codex-local" || row.id === "claude-local";
		}

		function freshRows(data) {
			const rows = orderedProviders(data);
			if (data?.servedStale && !rows.some(row => row.servedStale)) return [];
			return rows.filter(row => row.status === "ok" && !row.servedStale && !isLocalSnapshot(row))
				.map(row => row.meta?.balanceTransient ? { ...row, balance: null } : row);
		}

		// Daily UTC snapshots. Keep the highest used percentage, never sum
		// overlapping windows or infer spending from balance changes.
		const dayMs = 86400000;
		const utcDay = ms => new Date(ms).toISOString().slice(0, 10);
		const historyId = id => typeof id === "string" && /^[a-z][a-z0-9_-]{0,30}(:[a-z0-9_-]{1,48})?$/i.test(id);
		const validCurrency = code => typeof code === "string" && /^[A-Z]{3}$/.test(code);
		const validDay = day => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)
			&& Number.isFinite(Date.parse(day)) && utcDay(Date.parse(day)) === day;
		const validScope = scope => typeof scope === "string" && /^[a-f0-9]{64}$/.test(scope);
		const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");

		// Never infer a different account from a plan renewal or the balance.
		// If a host exposes only a reference, a key replacement behind the same
		// reference is not observable. Users can clear local history explicitly.
		function accountIdentity(provider) {
			const account = provider.account;
			return JSON.stringify([
				provider.id, provider.accountScope, account?.id, account?.ref,
				account?.name, provider.source, provider.meta?.regionKind,
				provider.meta?.opencodeUsage?.orgName
			]);
		}

		async function scopeRows(rows) {
			if (!globalThis.crypto?.subtle) throw new Error("Web Crypto unavailable");
			let salt = readLocal(saltKey);
			if (!validScope(salt)) {
				salt = hex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
				window.localStorage.setItem(saltKey, JSON.stringify(salt));
			}
			const encoder = new TextEncoder();
			return Promise.all(rows.filter(row => historyId(row.id)).map(async row => {
				const bytes = encoder.encode(salt + accountIdentity(row));
				const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
				return { ...row, scope: hex(new Uint8Array(digest)) };
			}));
		}

		const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
		const periodType = key => ["monthly", "weekly", "five-hour", "rolling", "subscription", "partial", "usage", "other"].includes(key) ? key : "other";
		// One reported window per day. Weekly, five-hour and monthly totals
		// overlap, and summing consecutive snapshots would double count too.
		function tokenSnapshot(provider) {
			const meta = provider.meta;
			if (meta?.opencodeUsage?.transient) return {};
			const usage = provider.id === "glm" ? meta?.usage : null;
			const windows = Array.isArray(provider.windows)
				? provider.windows.filter(w => count(w?.tokensUsed) !== null) : [];
			const preferred = windows.find(w => w.key === "monthly") ?? windows[0];
			const tokens = count(usage?.totalTokens ?? preferred?.tokensUsed);
			if (tokens === null) return {};
			const totals = usage ? usage.totals : preferred?.key === "monthly" ? meta?.totals : null;
			const range = preferred?.key === "monthly" ? meta?.period : null;
			return {
				tokens,
				tokenPeriod: usage
					? (usage.periodPartial ? "partial" : usage.rangeStart ? "subscription" : "usage")
					: periodType(preferred?.key),
				tokenStart: usage?.rangeStart ?? periodDay(range?.start),
				tokenEnd: usage?.rangeEnd ?? periodDay(range?.end),
				tokensIn: totals?.tokensIn, tokensOut: totals?.tokensOut, tokensCached: totals?.tokensCached
			};
		}

		// Whitelist the fields even when reading our own storage. A modified
		// local record cannot inject formulas or arbitrary fields into CSV.
		function metrics(row) {
			const hasBalance = Number.isFinite(row.amount) && validCurrency(row.currency);
			const tokens = count(row.tokens);
			return {
				day: row.day, used: Number.isFinite(row.used) ? row.used : null,
				amount: hasBalance ? row.amount : null, currency: hasBalance ? row.currency : null,
				tokens, tokenPeriod: tokens === null ? null : periodType(row.tokenPeriod),
				tokenStart: validDay(row.tokenStart) ? row.tokenStart : null,
				tokenEnd: validDay(row.tokenEnd) ? row.tokenEnd : null,
				tokensIn: count(row.tokensIn), tokensOut: count(row.tokensOut), tokensCached: count(row.tokensCached)
			};
		}

		function readHistory(now = Date.now()) {
			const stored = readLocal(historyKey);
			const start = utcDay(now - 29 * dayMs);
			const end = utcDay(now);
			if (!Array.isArray(stored)) return [];
			return stored.slice(-3000).filter(row => validScope(row?.scope)
				&& validDay(row.day) && row.day >= start && row.day <= end)
				.map(row => ({ scope: row.scope, ...metrics(row) }));
		}

		function updateHistory(providers) {
			const now = Date.now();
			const day = utcDay(now);
			if (!providers.length) return;
			const rows = readHistory(now);
			const today = new Map();
			for (const [index, row] of rows.entries()) {
				if (row.day === day) today.set(row.scope, index);
			}
			for (const provider of providers) {
				const scope = provider.scope;
				const point = { scope, ...metrics({
					day, used: primaryPercent(provider), amount: provider.balance?.amount,
					currency: provider.balance?.currency, ...tokenSnapshot(provider)
				}) };
				if (point.amount === null && point.used === null && point.tokens === null) continue;
				const index = today.get(scope);
				if (index === undefined) {
					today.set(scope, rows.length);
					rows.push(point);
				} else rows[index] = point;
			}
			const latest = rows.slice(-3000);
			const encoded = JSON.stringify(latest);
			if (encoded === window.localStorage.getItem(historyKey)) return;
			window.localStorage.setItem(historyKey, encoded);
			changedLocal(historyKey, latest);
		}

		function selectedHistory(history, scopes, start, end) {
			// Resolve aliases only in the current view or an explicit export.
			// Never persist the ID, which can include a user's personal alias.
			return history.filter(row => scopes.has(row.scope) && row.day >= start && row.day <= end)
				.map(row => ({ id: scopes.get(row.scope), ...metrics(row) }))
				.sort((a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id));
		}

		function exportHistory(format, rows, start, end) {
			const csv = format === "csv";
			const text = csv
				? ["provider,day_utc,used_percent,balance,currency,reported_tokens,period,period_start,period_end,tokens_in,tokens_out,tokens_cached",
					...rows.map(row => Object.values(row).join(","))].join("\r\n")
				: JSON.stringify(rows, null, 2);
			const url = URL.createObjectURL(new Blob([text], { type: csv ? "text/csv;charset=utf-8" : "application/json" }));
			const link = document.createElement("a");
			link.href = url;
			link.download = "dsh-quota-" + start + "-" + end + "." + format;
			try { link.click(); }
			finally { window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
		}

		function trend(t, provider, history, dates) {
			const jsx = react_jsx_runtime.jsx;
			const points = history.filter(row => row.id === provider.id);
			const daily = new Map(points.map(row => [row.day, row]));
			const currency = provider.balance?.currency;
			const charts = [];
			for (const field of ["used", "amount", "tokens"]) {
				const pct = field === "used";
				const values = dates.map(day => {
					const row = daily.get(day);
					return field !== "amount" || row?.currency === currency ? row?.[field] : null;
				});
				const observed = values.filter(Number.isFinite);
				if (observed.length === 0) continue;
				const max = Math.max(pct ? 100 : 0.01, ...observed.map(Math.abs));
				const format = n => pct ? formatPercent(n) + "%"
					: field === "tokens" ? formatCompact(n, unitLocaleOf(t)) : formatMoney({ amount: n, currency });
				const label = t(field === "amount" ? "view.balance" : "view." + field) + " · " + format(observed[0]) + " → " + format(observed.at(-1));
				const bars = dates.map((day, i) => {
					const value = values[i];
					const title = day + " · " + (Number.isFinite(value) ? (field === "tokens" ? formatTokens(value) : format(value)) : "—");
					return jsx("span", { title, role: "img", "aria-label": title, style: {
						flex: 1, height: Number.isFinite(value) ? Math.max(5, 100 * Math.abs(value) / max) + "%" : "5%",
						opacity: Number.isFinite(value) ? 1 : .16, borderRadius: "2px",
						background: value < 0 ? "var(--dsw-alias-state-error-primary, #c24141)" : "currentColor"
					} }, day);
				});
				charts.push(jsx("div", {
					className: "dpu-trend",
					children: [label, jsx("div", { className: "dpu-spark", children: bars })]
				}, field));
			}
			return charts;
		}

		// Keep notification content generic so the lock screen never shows a
		// credential, account label, specific balance or detailed plan.
		function checkAlerts(t, providers, previous, quiet) {
			const hour = new Date().getHours();
			if (quiet && (hour >= 22 || hour < 8)) return;
			const api = window.Notification;
			if (api?.permission !== "granted") return;
			for (const provider of providers) {
				const id = provider.id;
				if (!historyId(id)) continue;
				const scope = provider.scope;
				const before = previous.get(scope);
				let reminded = before?.expiry;
				const cards = provider.id === "glm" ? provider.meta?.resetCards : null;
				if (cards && !cards.auto?.enabled) {
					const expiry = [cards.week, cards.fiveHour].filter(Array.isArray).flat()
						.filter(card => typeof card?.expireTime === "string" && /^\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d$/.test(card.expireTime))
						.map(card => Date.parse(card.expireTime.replace(" ", "T") + "+08:00"))
						.filter(ms => ms > Date.now() && ms <= Date.now() + dayMs)
						.sort((a, b) => a - b)[0];
					if (expiry && reminded !== expiry) {
						new api("DSH Quota · GLM", { body: t("view.expiry"), tag: "dsh-quota-glm-expiry" });
						reminded = expiry;
					}
				}
				const used = primaryPercent(provider);

				// A temporary loss of one metric cannot announce a recovery.
				const low = Number.isFinite(provider.balance?.amount)
					? balanceTone(provider.balance) !== "" : Boolean(before?.low);
				const high = used === null ? Boolean(before?.high) : used >= 90;
				const warning = low || high;
				previous.set(scope, { warning, low, high, at: Date.now(), expiry: reminded });
				if (before?.warning === warning || (!before && !warning)) continue;
				const name = id.split(":")[0];
				new api("DSH Quota · " + name, {
					body: t(!warning ? "view.recovered" : low ? "view.low" : "view.high"),
					tag: "dsh-quota-" + (validScope(scope) ? scope : name)
				});
			}
		}

		// Dedupe across tabs and reloads. Only alert state and its keyed scope
		// survive a reload; no amounts, vendor IDs, or user-facing text.
		function notify(t, providers, previous, quiet) {
			const stored = readLocal(alertsKey);
			if (Array.isArray(stored)) {
				const now = Date.now();
				for (const item of stored.slice(-100)) {
					if (!validScope(item?.scope) || !(item.at > now - dayMs && item.at <= now)) continue;
					previous.set(item.scope, {
						at: item.at, low: item.low === true, high: item.high === true,
						warning: item.low === true || item.high === true,
						expiry: Number.isFinite(item.expiry) ? item.expiry : null
					});
				}
			}
			checkAlerts(t, providers, previous, quiet);
			const records = [...previous].filter(([scope, entry]) => validScope(scope) && entry.at > Date.now() - dayMs)
				.map(([scope, entry]) => ({ scope, ...entry })).sort((a, b) => a.at - b.at).slice(-100);
			try { window.localStorage.setItem(alertsKey, JSON.stringify(records)); }
			catch { /* session-only deduplication */ }
		}

		function useWidgetOptions(data, stale, t, lastFreshAt, settings = false) {
			// A valid 304 can be the first fresh observation on a new UTC day
			// (or after quiet hours). No extra timer or network poll is needed.
			const hourBucket = Math.floor(lastFreshAt / 3600000);
			const [view, setView] = react.useState(readView);
			const { days, range } = view;
			const [draft, setDraft] = react.useState(null);
			const [message, setMessage] = react.useState("");
			const [history, setHistory] = react.useState(readHistory);
			const [legacy, setLegacy] = react.useState(() => Array.isArray(readLocal(legacyKey)));
			const [resolved, setResolved] = react.useState(null);
			const currentView = react.useRef(view);
			react.useEffect(() => {
				// Stop writes in other tabs when a user clears or disables history.
				const sync = (event, value) => {
					if (!event.key || event.key === viewKey) {
						currentView.current = value ?? readView();
						setView(currentView.current);
					}
					if (!event.key || event.key === historyKey) setHistory(value ?? readHistory());
					if (!event.key || event.key === legacyKey) setLegacy(Array.isArray(readLocal(legacyKey)));
				};
				localListeners.add(sync);
				window.addEventListener?.("storage", sync);
				return () => {
					localListeners.delete(sync);
					window.removeEventListener?.("storage", sync);
				};
			}, []);
			const alerts = react.useRef(new Map());
			const change = patch => {
				const next = { ...currentView.current, ...patch };
				// Keep both surfaces in sync even when storage is unavailable.
				changedLocal(viewKey, next);
				try {
					window.localStorage.setItem(viewKey, JSON.stringify(next));
					if (patch.alerts === false) window.localStorage.removeItem(alertsKey);
					setMessage("");
				} catch { setMessage("view.storageError"); }
			};
			react.useEffect(() => {
				if (!view.alerts) alerts.current.clear();
				if (!data || stale || (!view.history && !view.alerts && !history.length)) return;
				const fresh = freshRows(data);
				let cancelled = false;
				const processRows = async () => {
					let scoped;
					try {
						scoped = await scopeRows(fresh);
					} catch {
						if (cancelled) return;
						if (view.history || history.length) setMessage("view.secure");
						if (!settings && view.alerts) {
							try {
								checkAlerts(t, fresh.filter(row => historyId(row.id)).map(row => ({
									...row, scope: accountIdentity(row)
								})), alerts.current, view.quiet);
							} catch { setMessage("view.blocked"); }
						}
						return;
					}
					if (cancelled) return;
					setResolved({ data, scopes: new Map(scoped.map(row => [row.scope, row.id])) });
					// Only the sidebar records readings and sends notifications.
					// Settings resolves the active accounts for safe exports.
					if (settings) return;
					if (view.history && currentView.current.history) {
						try {
							updateHistory(scoped);
						} catch { setMessage("view.storageError"); }
					}
					if (view.alerts && currentView.current.alerts) {
						try { notify(t, scoped, alerts.current, view.quiet); }
						catch { setMessage("view.blocked"); }
					}
				};
				void processRows();
				return () => { cancelled = true; };
			}, [data, stale, view.history, view.alerts, view.quiet, hourBucket, history.length > 0]);

			const toggleAlerts = async () => {
				if (view.alerts) return change({ alerts: false });
				try {
					const api = window.Notification;
					if (api && (api.permission === "granted" || await api.requestPermission() === "granted")) {
						return change({ alerts: true });
					}
				} catch { /* browser denied permission */ }
				setMessage("view.blocked");
			};
			const clear = () => {
				if (!window.confirm(t("view.confirm"))) return;
				try {
					// A full store can reject preference writes. Free the
					// history space first, then persist the opt-out.
					window.localStorage.removeItem(historyKey);
					changedLocal(historyKey, []);
					window.localStorage.removeItem(legacyKey);
					changedLocal(legacyKey);
					change({ history: false });
				} catch { setMessage("view.storageError"); }
			};
			const now = Date.now();
			const today = utcDay(now);
			const oldest = utcDay(now - 29 * dayMs);
			const custom = draft ?? (range?.start >= oldest ? range : null);
			const start = custom ? custom.start : utcDay(now - (days - 1) * dayMs);
			const end = custom ? custom.end : today;
			const valid = validDay(start) && validDay(end) && start >= oldest && start <= end && end <= today;
			const dates = valid ? Array.from({ length: 1 + (Date.parse(end) - Date.parse(start)) / dayMs },
				(_, i) => utcDay(Date.parse(start) + i * dayMs)) : [];
			// Hide a previous account immediately on a new document, even before
			// the new asynchronous scope resolution succeeds.
			const selected = (settings || (view.history && view.mode === "pro")) && valid && resolved?.data === data && data && !stale
				? selectedHistory(history, resolved.scopes, start, end) : [];
			if (!settings) return { view, history: selected, dates };
			const setRange = next => {
				if (next && (!validDay(next.start) || !validDay(next.end) || next.start < oldest || next.end > today || next.start > next.end)) {
					setDraft(next);
					return;
				}
				setDraft(null);
				change({ range: next });
			};
			const setDays = days => {
				setDraft(null);
				change({ days, range: null });
			};
			const jsx = react_jsx_runtime.jsx;
			const action = (name, onClick, disabled = false, pressed) => jsx("button", {
				"aria-pressed": pressed,
				className: "dpu-refresh", type: "button", children: name, onClick, disabled
			}, name);
			const toggle = (key, onChange) => jsx("label", {
				children: [jsx("input", { type: "checkbox", checked: view[key], onChange }), t("view." + key)]
			}, key);
			const download = format => {
				try { exportHistory(format, selected, start, end); }
				catch { setMessage("view.exportError"); }
			};
			const downloadLegacy = () => {
				// Never silently merge pre-1.0 rows with an active account.
				try {
					const stored = readLocal(legacyKey);
					if (Array.isArray(stored) && window.confirm(t("view.legacyConfirm"))) {
						const rows = stored.filter(row => historyId(row?.id) && validDay(row.day))
							.map(row => ({ id: row.id, ...metrics(row) }));
						exportHistory("json", rows, "legacy", today);
					}
				} catch { setMessage("view.exportError"); }
			};
			const dayInput = (field, value) => jsx("label", {
				children: [t(field === "start" ? "view.from" : "view.end"), jsx("input", {
					type: "date", min: oldest, max: today, value, required: true,
					onChange: event => setRange({ start, end, [field]: event.target.value })
				})]
			}, field);
			const controls = jsx("section", {
				style: PS.card,
				className: "dpu-options",
				children: [
					jsx("div", { style: PS.title, children: t("view.label") }),
					jsx("p", { style: PS.hint, children: t("view.local") }),
					jsx("div", { className: "dpu-mode", children: modes.map(mode => jsx("button", {
						type: "button", "aria-pressed": view.mode === mode, onClick: () => change({ mode }), children: t("view." + mode)
					}, mode)) }),
					jsx("p", { style: PS.hint, "aria-live": "polite", children: t("view." + view.mode + "Hint") }),
					toggle("priority", () => change({ priority: !view.priority })),
					toggle("alerts", toggleAlerts),
					view.alerts ? toggle("quiet", () => change({ quiet: !view.quiet })) : null,
					toggle("history", () => change(view.history ? { history: false } : { history: true, mode: "pro" })),
					jsx("p", { style: PS.hint, children: t("view.hint") }),
					!view.history && !history.length ? null : jsx("div", { className: "dpu-range", children: [
						jsx("div", { className: "dpu-actions", children: [
							action(t("view.today"), () => setDays(1), false, !custom && days === 1),
							action(t("view.days", { n: 7 }), () => setDays(7), false, !custom && days === 7),
							action(t("view.days", { n: 30 }), () => setDays(30), false, !custom && days === 30),
							action(t("view.custom"), () => setRange(custom ? null : { start, end }), false, !!custom)
						] }),
						custom ? dayInput("start", start) : null,
						custom ? dayInput("end", end) : null,
						jsx("div", { role: "status", children: valid ? t("view.range", { start, end, n: selected.length }) : t("view.invalid") }),
					] }),
					jsx("div", { className: "dpu-actions", children: [
						view.history || history.length ? action("CSV", () => download("csv"), !selected.length) : null,
						view.history || history.length ? action("JSON", () => download("json"), !selected.length) : null,
						legacy ? action(t("view.legacy"), downloadLegacy) : null,
						view.history || history.length || legacy ? action(t("view.clear"), clear) : null
					] }),
					message && jsx("div", { role: "status", children: t(message) })
				]
			}, "options");
			return { controls };
		}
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
			// True while the document on screen is stale: the host's last good
			// answer, or a document kept through a failed read (see showFailure).
			const [staleShown, setStaleShown] = react.useState(false);
			// True while a refresh the user asked for is in flight (a background
			// poll never flips the button: no flicker every half minute).
			const [refreshing, setRefreshing] = react.useState(false);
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
			/** When each provider last answered fresh (ms): a stale card names its own time. */
			const freshAtRef = react.useRef(new Map());
			/** True while the document on screen is only there because the read that replaced it failed. */
			const keptAfterFailureRef = react.useRef(false);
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
				let hasLocalSnapshots = false;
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
						}, hasLocalSnapshots ? 15_000 : POLL_STEPS_MS[pollStepRef.current]);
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
				/**
				 * A failed read (host unreachable, a non-JSON answer, a host exception)
				 * keeps the last document on screen under the 「缓存」 badge with the error
				 * line beneath it — the settings page already keeps its snapshot this way,
				 * and a restarting host no longer blanks the cards. Without a document
				 * the error line is all there is.
				 */
				const showFailure = (message) => {
					setError(message);
					if (hasDataRef.current) {
						keptAfterFailureRef.current = true;
						staleRef.current = true;
						setStaleShown(true);
					} else {
						setData(null);
						staleRef.current = false;
						setStaleShown(false);
					}
					markChanged();
				};
				const load = async (force) => {
					// A hidden tab has nobody looking at the numbers: skip the poll
					// and catch up the moment it becomes visible again.
					if (isHidden() && !force) return;
					if (force) setRefreshing(true);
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
							// A document kept through a failed read comes back unchanged: the host
							// is answering again and the numbers on screen are current, so the error
							// line and the cached mark go away.
							if (keptAfterFailureRef.current && !force) {
								keptAfterFailureRef.current = false;
								staleRef.current = false;
								setStaleShown(false);
								setError(null);
							}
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
							// A 304 only says "unchanged": a stale document on screen
							// must not be stamped as freshly read.
							if (!staleRef.current) setLastFreshAt(Date.now());
							return;
						}
						const json = await res.json().catch(() => null);
						if (!alive || seq !== loadSeq) return;
						const etag = res.headers && typeof res.headers.get === "function" ? res.headers.get("etag") : null;
						etagRef.current = typeof etag === "string" && etag.length > 0 ? etag : null;
						const jsonProviders = json !== null && typeof json === "object" && Array.isArray(json.providers) ? json.providers : null;
						if (jsonProviders) hasLocalSnapshots = jsonProviders.some(p => p?.id === "codex-local" || p?.id === "claude-local");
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
									setStaleShown(staleRef.current);
									keptAfterFailureRef.current = false;
									// A document can carry providers and a top-level error at once (all
									// providers failed but the host still answered); show both.
									setError(null);
									if (json.servedStale !== true) setLastFreshAt(Date.now());
									lastBodyRef.current = JSON.stringify(json);
									hasDataRef.current = true;
									markChanged();
							} else {
								showFailure(asText(json?.error) || "HTTP " + res.status);
							}
						} else {
							const providers = jsonProviders !== null ? jsonProviders : [];
							// The thresholds are settings: every document carries them.
							setBalanceThresholds(json.thresholds);
							// A document kept through a failed read is replaced — or confirmed — by
							// this answer: its cached mark and the error line under it go away.
							const kept = keptAfterFailureRef.current;
							keptAfterFailureRef.current = false;
							const readAt = Date.now();
							// 「上次更新」 follows the cards that are current: one provider stuck on
							// its last good read must not freeze the stamp for all the others. A host
							// that flags only the document (an older payload) leaves every card stale.
							const flagged = providers.some((provider) => provider && provider.servedStale === true);
							let anyFresh = json.servedStale !== true;
							for (const provider of providers) {
								if (!provider || (json.servedStale === true && (provider.servedStale === true || !flagged))) continue;
								freshAtRef.current.set(provider.id, readAt);
								anyFresh = true;
							}
							if (anyFresh) setLastFreshAt(readAt);
							const body = JSON.stringify(json);
							if (body === lastBodyRef.current && hasDataRef.current) {
								if (kept) {
									staleRef.current = json.servedStale === true;
									setStaleShown(staleRef.current);
									setError(typeof json.error === "string" && json.error !== "" ? asText(json.error) : null);
								}
								// Byte-identical document and it is already on screen: skip
								// the re-render and the balance-delta bookkeeping, and let
								// the poll back off. Without data on screen (a failed read)
								// the identical body is the recovery: render it below.
								markUnchanged();
							} else {
								lastBodyRef.current = body;
								staleRef.current = json.servedStale === true;
								setStaleShown(staleRef.current);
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
					showFailure(asText(e && e.message) || String(e));
				} finally {
					// The newest read owns the button: a superseded load leaves it to the
					// one that replaced it, so a forced refresh never stays busy.
					if (alive && seq === loadSeq) setRefreshing(false);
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


			const { view, history, dates } = useWidgetOptions(data, keptAfterFailureRef.current, t, lastFreshAt);
			const allRows = orderedProviders(data);
			const providers = allRows.filter(row => !needsSetup(row));
			const hiddenCount = allRows.length - providers.length;
			// When every adapter fails the host repeats their errors in a single
			// line. Suppress only that aggregate, never a later transport failure.
			const visibleError = hiddenCount && error === data?.error && !keptAfterFailureRef.current ? null : error;
			if (view.priority) providers.sort((a, b) => (primaryPercent(b) ?? -1) - (primaryPercent(a) ?? -1));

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
				const title = visibleError !== null
					? visibleError
					: providers.length === 0 ? t("rail.plain") : t("rail.all", { summary: railSummary(t, providers) });
				// A compact, non-interactive summary: it is an image with a label, so
				// a screen reader reads the whole summary instead of a bare "42%".
				return react_jsx_runtime.jsx("div", {
					className: "dpu-rail",
					role: "img",
					"aria-label": title,
					title: title,
					children: maxPct === null ? (providers.length === 0 ? "—" : t("rail.plain")) : formatPercent(maxPct) + "%"
				});
			}

			const sections = providers.map((provider) => {
				const isCollapsed = collapsed.has(provider.id);
				const pctText = usageSummary(t, provider) || providerPctText(provider);
				const balanceText = formatBalanceShort(t, provider);
				const balance = provider.balance && typeof provider.balance.amount === "number" ? provider.balance : null;
				const delta = balanceDeltas[provider.id] && typeof balanceDeltas[provider.id].amount === "number" ? balanceDeltas[provider.id] : null;
				const showDelta = delta !== null && Math.abs(delta.amount) >= 0.005;
				const balanceClass = "dpu-provider-balance" + (showDelta ? " dpu-hit" : "") + balanceTone(balance);
				// Command Code's balance is purchased + free credits; name the
				// composition in the tooltip so the single number stays honest.
				const balanceDetails = balanceBreakdown(t, balance);
				const balanceTitle = showDelta
					? t("balance.delta.title", {
						from: formatMoney({ amount: delta.from, currency: delta.currency }),
						to: formatMoney({ amount: delta.to, currency: delta.currency })
					})
					: t(provider.id === "deepseek" || provider.meta?.balanceOnly ? "balance.deepseek.title" : "balance.title", { amount: balanceText, source: balance ? asText(balance.source || provider.source) : "" }) + (balanceDetails === "" ? "" : " · " + balanceDetails);
				const rawBalanceError = provider.meta && typeof provider.meta.balanceError === "string" ? provider.meta.balanceError : "";
				// No console credential (or an API-key-only / expired login) is
				// actionable, not a failure: the header shows a "set up balance"
				// chip that opens the plugin settings. Its tooltip carries the
				// precise host reason when one exists.
				const balanceSetup = isBalanceSetupError(provider);
				const setupTitle = t(provider.id === "deepseek" ? "balance.deepseek.setup.title" : "balance.setup.title");
				const balanceSetupTitle = rawBalanceError === "" ? setupTitle : setupTitle + " · " + rawBalanceError;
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
				const compact = view.mode === "compact";
				const rows = [];
				if (provider.status === "ok") {
					for (const win of providerWindows(provider)) {
						const track = react_jsx_runtime.jsx("div", {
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
						});
						const statusChip = windowStatusText(t, win);
						const usageText = formatUsagePair(t, win);
						// Token totals are a bottom summary (providerTokenLine);
						// the row only carries a used/cap metric when one exists.
						const metricText = usageText;
						const metricTitle = usageMetricTitle(t, win, usageText);
						if (compact) {
							const label = windowLabel(t, win);
							const period = win.key === "rolling" ? "five-hour" : win.key;
							const short = ["five-hour", "weekly", "monthly", "mcp"].includes(period)
								&& (!win.labelKey || win.labelKey === "window." + win.key || win.labelKey === "window." + period)
								? t("compact." + period) : label;
							const reset = timeSlotText(t, win);
							const percent = formatPercent(win.percent) + "%";
							const detail = [label, percent, metricTitle, timeSlotTitle(t, win) || reset].filter(Boolean).join(" · ");
							const jsx = react_jsx_runtime.jsx;
							rows.push(jsx("div", {
								className: "dpu-compact-row", title: detail, role: "group", "aria-label": detail,
								children: [
									jsx("span", { children: short }),
									track,
									jsx("b", { children: percent }),
									jsx("span", { className: statusChip ? windowStatusClass(win.status) : "dpu-compact-reset",
										children: statusChip || reset })
								]
							}, win.key));
							continue;
						}
						const elapsed = timeElapsedFraction(win.resetsAt, win.windowMs);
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
												track,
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
					// A balance-only provider (DeepSeek) has no windows by design:
					// its split line replaces the "no data" note.
					const note = providerBalanceNote(t, provider);
					body.push(note !== null ? note : react_jsx_runtime.jsx("div", { className: "dpu-provider-error", children: t("widget.noData") }, "empty"));
				} else {
					body.push(react_jsx_runtime.jsx(react.Fragment, { children: rows }, "rows"));
					const quota = !compact && providerWindows(provider).find(w => w.key?.startsWith("copilot-") && Number.isFinite(w.remaining));
					if (quota) body.push(react_jsx_runtime.jsx("div", {
						className: "dpu-provider-meta", children: t("window.credits.left", { remaining: formatCreditValue(quota.remaining) })
					}, "remaining"));
				}
				// OpenCode GO / Command Code move their monthly token total here,
				// under the windows, matching GLM's seven-day summary line.
				const tokenSummary = compact ? null : providerTokenLine(t, provider);
				if (tokenSummary !== null) body.push(tokenSummary);
				// GLM, Command Code (DeepSeek models) and OpenCode GO (its DeepSeek
				// models only) name their peak window in a footer, plus whether
				// "now" falls inside it: off-peak reads as a neutral chip, peak as
				// an amber one.
				// GLM's seven-day cache/off-peak summary and its available reset
				// cards sit between the quota rows and the peak-hours footer. They
				// share one wrapping row so the card stays a single line while
				// there is room and falls back to two lines on narrow widths.
				const stats = compact ? null : glmStatsLine(t, provider.meta);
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
				const peak = compact ? null : peakHintFor(provider, t, nowMs);
				if (peak !== null) body.push(peak);
				if (view.mode === "pro" && view.history && provider.status === "ok" && !isLocalSnapshot(provider)) {
					body.push(...trend(t, provider, history, dates));
				}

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
						// Decorative: the badge's tooltip carries the same delta.
						"aria-hidden": "true",
						className: "dpu-balance-float " + (delta.amount < 0 ? "dpu-down-text" : "dpu-up-text"),
						title: balanceTitle,
						children: formatDeltaShort(delta)
					}, "delta")
					: null;

				return react_jsx_runtime.jsx("div", {
					className: "dpu-provider",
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
									children: asText(provider.name) || t("provider." + provider.id)
								}),
								accountBadge,
								compact ? null : planBadge,
								fallbackBadge,
								regionBadge,
								pctText === "" || (compact && !isCollapsed && rows.length) ? null : react_jsx_runtime.jsx("span", {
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
			// A version the user skipped stays quiet until a newer release
			// appears; the restart reminder of a linked checkout is a fact, not
			// an offer, so it is never skipped.
			const updateSkipped = updateLatest !== "" && readSkippedUpdateVersion() === updateLatest;
			const appliedUpdate = updateMeta !== null ? readAppliedUpdate() : null;
			const localUpdate = updateMeta !== null
				&& (updateMeta.restartRequired === true || (!updateSkipped && !updateManaged && updateLatest !== ""))
				? localUpdateBadge(t, updateMeta)
				: null;
			const updateInfo = localUpdate === null && updateLatest !== "" && updateManaged && !updateSkipped
				&& (updateRun === null || updateRun.phase !== "restart")
				&& (updateRun !== null || appliedUpdate === null || appliedUpdate.version !== updateLatest)
				? { latest: updateLatest }
				: null;
			const updateText = updateBadge(t, updateInfo, updateRun);
			// The chip forms of the badge. A restart that is still pending —
			// right after the install, or after a page reload (the applied marker
			// says so) — is a reminder with a tooltip, not a button that does
			// nothing; it reads like the linked checkout's own restart chip.
			const updateChip = localUpdate !== null
				? localUpdate
				: updateRun !== null && updateRun.phase === "restart"
					? { text: t("update.restart"), title: updateText.title }
					: updateRun === null && appliedUpdate !== null && appliedUpdate.restartRequired === true
						&& appliedUpdate.version === updateLatest && updateMeta.restartRequired !== true
						? { text: t("update.restartChip"), title: t("update.restart.title", { v: updateLatest }) }
						: null;
			/** What a screen reader is told when the state changes (polite live region). */
			const announce = visibleError !== null
				? visibleError + " · " + t("error.retry")
				: updateRun !== null ? updateText.text + ". " + updateText.title : "";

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
								// A running installation owns the badge: a click must not make the
				// UI look cancelled while the request is still in flight.
				if (updateRun && updateRun.phase === "running") return;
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
					if (outcome.ok) markUpdateApplied(version, outcome.restartRequired);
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

			return react_jsx_runtime.jsx("div", {
				className: "dpu-widget",
				"data-mode": view.mode,
				children: [
					react_jsx_runtime.jsx("div", {
						className: "dpu-head",
						children: [
							react_jsx_runtime.jsx("div", {
								className: "dpu-headleft",
								children: [
									react_jsx_runtime.jsx("span", { className: "dpu-brand", children: t("widget.brand") })
								]
							}),
							react_jsx_runtime.jsx("div", {
								className: "dpu-headright",
								children: [
									(updateChip === null
										? null
										: react_jsx_runtime.jsx(InstantTip, {
											className: "dpu-update",
											text: updateChip.title,
											maxWidth: 300,
											children: updateChip.text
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
									// `staleShown` is kept in step with the document's own flag and also covers
									// a document kept through a failed read.
									(data && (data.servedStale === true || staleShown)
										? react_jsx_runtime.jsx("span", {
											className: "dpu-stale",
											title: staleBadgeTitle(t, data, freshAtRef.current, lastFreshAt),
											children: t("widget.stale")
										})
										: null),
									react_jsx_runtime.jsx("button", {
										type: "button",
										className: "dpu-refresh",
										// A refresh the user asked for shows progress and cannot be
										// stacked; the poll behind the numbers leaves the button alone.
										disabled: refreshing,
										"aria-busy": refreshing ? true : undefined,
										onClick: () => { if (!refreshing) setStamp((n) => n + 1); },
										title: lastFreshAt > 0
											? t("refresh.last", { time: formatClock(lastFreshAt, unitLocaleOf(t)) })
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
					// Screen readers hear state changes here (a failed read, the update
					// flow) without ever reading the rolling balance frame by frame.
					react_jsx_runtime.jsx("span", { className: "dpu-sr-only", role: "status", "aria-live": "polite", children: announce }, "announce"),
					sections.length > 0 ? react_jsx_runtime.jsx("div", { className: "dpu-providers", children: sections }) : null,
					visibleError ? react_jsx_runtime.jsx("div", {
						className: "dpu-err dpu-retry",
						role: "button",
						tabIndex: 0,
						title: t("error.retry"),
						onClick: forceRefresh,
						onKeyDown: retryKeyDown,
						children: visibleError
					}) : null,
					!error && data === null ? react_jsx_runtime.jsx("div", { className: "dpu-ok", children: t("loading") }) : null,
					data !== null && allRows.length === 0
						? react_jsx_runtime.jsx("div", { className: "dpu-err", children: t("noProviders") })
						: null,
					hiddenCount > 0 || (data && allRows.length === 0 && !visibleError)
						? react_jsx_runtime.jsx("button", {
							className: "dpu-add", type: "button", onClick: openPluginSettings,
							title: allRows.filter(needsSetup).map(row => asText(row.name)).join(" · "),
							children: providers.length ? t("view.add", { n: hiddenCount }) : t("view.start")
						}) : null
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
		// Metadata for legacy login readers. Only discovered or explicitly
		// linked accounts use these fields; the catalog is not a list of cards.
		const SETTINGS_PATH = "/provider-usage/settings";
		/** Same-origin usage snapshot the settings page renders live. */
		const USAGE_PATH = "/provider-usage/usage";
		const PROVIDER_FORMS = [
			{
				id: "deepseek",
				nameKey: "provider.deepseek",
				credentialKey: "deepseekApiKeyEnv",
				credentialDefault: "DEEPSEEK_API_KEY",
				enabledKey: "deepseekEnabled"
			},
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
				deepseekEnabled: true,
				deepseekApiKeyEnv: "DEEPSEEK_API_KEY",
				opencodeGoEnabled: true,
				opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
				commandCodeEnabled: true,
				commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
				glmEnabled: true,
				// Empty keeps the host's model-route-aware auto-selection.
				glmApiKeyEnv: "",
				glmRegion: "auto",
				// Reset cards are spent only with explicit consent.
				glmResetAutoUse: false,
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
				// Omit the field for pre-account hosts. In particular a save
				// of a regular credential never turns off environment discovery.
				const extra = extraValue(value.extraAccounts);
				if (extra) {
					form.extraAccounts = extra;
					form.primaryAccounts = Array.isArray(value.primaryAccounts) ? value.primaryAccounts.filter(row =>
						row && canonicalProviderOrder().includes(row.id) && typeof row.alias === "string"
					).map(({ id, alias, removed }) => ({ id, alias, removed: removed === true })) : [];
				}
				for (const key of Object.keys(form)) {
					if (key === "extraAccounts" || key === "primaryAccounts") continue;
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
			// A custom URL takes precedence over the stored region at runtime.
			// Reflect it in the picker so choosing a standard region is an edit.
			for (const { id, region } of PROVIDER_FORMS) {
				if (region && asText(value?.[id + "BaseUrl"]).trim()) form[region.key] = "custom";
			}
			return form;
		}

		/** Longest credential ref the host accepts (the credential-ref role's limit). */
	const CREDENTIAL_REF_MAX_LENGTH = 128;

	/**
	 * Why a credential ref cannot be saved, as a translation key ("" when it
	 * can). This is the host's own rule — `^[A-Za-z_][A-Za-z0-9_]*$`, at most
	 * 128 characters — mirrored here because the host drops anything else from
	 * the patch silently: without this check an invalid ref saved next to other
	 * changes answers 200 and shows "Saved" although it was never written.
	 */
	function credentialRefError(value) {
		if (typeof value !== "string") return "cfg.credential.invalid";
		const text = value.trim();
		if (text === "") return "";
		return text.length > CREDENTIAL_REF_MAX_LENGTH || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(text) ? "cfg.credential.invalid" : "";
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
					// Announced when it appears: a screen-reader user hears "Copied"
					// instead of a silent colour change.
					note === "" ? null : react_jsx_runtime.jsx("span", {
						role: "status",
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
				if (provider.code === "no-snapshot" || provider.code === "credential-unavailable") {
					return react_jsx_runtime.jsx("p", { style: PS.hint, children: t(provider.code === "no-snapshot" ? "extra.emptySnapshot" : "extra.noKey") });
				}
				const text = provider.code === "no-subscription"
					? t("cfg.usage.no-subscription")
					: t("cfg.usage.error", { error: asText(provider.error) || "?" });
				return react_jsx_runtime.jsx("p", { style: PS.err, children: text });
			}
			const usage = usageSummary(t, provider);
			if (usage) return react_jsx_runtime.jsx("p", {
				style: PS.status, children: usage + " · " + t("usageOnly.period", { period: provider.meta.period })
			});
			const rows = [];
			for (const win of providerWindows(provider)) {
				const pct = typeof win.percent === "number" && Number.isFinite(win.percent) ? win.percent : null;
				const pair = formatUsagePair(t, win);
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
				if (pair && win.key?.startsWith("copilot-")) rows.push(react_jsx_runtime.jsx("span", {
					style: PS.usageHint, children: usageMetricTitle(t, win, pair)
				}, win.key + "-amount"));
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
			const peakSpec = Object.hasOwn(PEAK_HINTS, provider.id) ? PEAK_HINTS[provider.id] : undefined;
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
			const balanceDetails = balanceBreakdown(t, balance);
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
								react_jsx_runtime.jsx("span", { style: PS.usageRowName, children: t(meta.balanceOnly || provider.id === "deepseek" ? "view.balance" : "cfg.usage.balance") }),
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
			const [busy, setBusy] = react.useState({ save: false, reload: false });
			const [message, setMessage] = react.useState(null);
			const [draggingId, setDraggingId] = react.useState(null);
			// Live usage snapshot for the per-card 实时用量 sections. `phase`
			// gates the placeholders; on a failed refresh the previous data
			// stays visible and only the error line appears. `at` stamps when
			// the numbers were read, shown as 「更新于 HH:MM」.
			const [usage, setUsage] = react.useState({ phase: "idle", data: null, error: null, at: 0 });
			// A servedStale answer means the host is still refreshing upstream:
			// follow up once shortly so the page shows fresh numbers fast.
			const usageFollowUpRef = react.useRef(null);
			const usageFollowUpCountRef = react.useRef(0);
			// Overlapping reads (follow-up timer vs manual refresh) must not
			// settle last-wins; a monotonic sequence lets a stale answer be
			// discarded instead of clobbering newer numbers.
			const usageSeqRef = react.useRef(0);
			const usagePendingRef = react.useRef(null);
			const tRef = react.useRef(t);
			tRef.current = t;
			// Id of the provider card currently being dragged (drag reordering).
			const dragProviderRef = react.useRef(null);
			// When each provider's numbers were last read fresh (ms): a stale card names
			// its own time in the 「缓存」 tooltip, exactly like the widget.
			const usageFreshAtRef = react.useRef(new Map());
			// Bumped on every edit. The reload that follows a save keeps whatever the
			// user typed while that save was in flight instead of dropping it.
			const editSeqRef = react.useRef(0);
			const keepEditsRef = react.useRef(null);
			const [newVendor, setNewVendor] = react.useState("");
			const [showDisplay, setShowDisplay] = react.useState(false);
			const [search, setSearch] = react.useState("");
			const accountList = react.useRef(null);
			const moreSection = react.useRef(null);
			const query = search.trim().toLowerCase();
			const matches = (...parts) => !query || parts.join(" ").toLowerCase().includes(query);
			const openMore = () => {
				const more = moreSection.current;
				if (!more) return;
				more.open = true;
				const picker = more.querySelector("select");
				picker?.focus({ preventScroll: true });
				more.scrollIntoView({ block: "start" });
			};
			const findError = () => {
				const field = accountList.current?.querySelector('[aria-invalid="true"]');
				if (!field) return;
				for (let node = field.parentElement; node; node = node.parentElement) {
					if (node.tagName === "DETAILS") node.open = true;
				}
				field.focus({ preventScroll: true });
				field.scrollIntoView({ block: "center" });
			};

			const reload = react.useCallback(async (announce, quiet = false) => {
				const tt = tRef.current;
				try {
					const res = await callApi("GET", SETTINGS_PATH);
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						const value = payload.value && typeof payload.value === "object" ? { ...payload.value } : {};
						const extra = extraValue(payload.extraAccounts);
						if (extra) value.extraAccounts = extra;
						setState({
							phase: "ready",
							revision: typeof payload.revision === "number" ? payload.revision : 0,
							value: value,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : null,
							error: null
						});
						const nextForm = formFromValue(value);
						// Right after a save the form follows the reloaded value, except
						// for fields edited while that save was in flight: those are the
						// user's newest input and must not be silently reverted.
						const since = keepEditsRef.current;
						keepEditsRef.current = null;
						setForm((prev) => {
							if (since === null || editSeqRef.current === since) return nextForm;
							const merged = { ...nextForm };
							for (const key of Object.keys(merged)) {
								if (!fieldEquals(prev[key], nextForm[key])) merged[key] = prev[key];
							}
							return merged;
						});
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
				// A timer or visibility event must not supersede a manual read.
				// Allow a later poll to recover if the browser request hangs.
				const pending = usagePendingRef.current;
				if (!force && pending && Date.now() - pending.at < 60_000) return;
				const seq = ++usageSeqRef.current;
				usagePendingRef.current = { seq, at: Date.now() };
				// Only a read the user asked for (or the first one) reads as "refreshing":
				// the minute tick runs behind the numbers already on screen.
				setUsage((prev) => ({ ...prev, phase: force || prev.data === null ? "loading" : prev.phase }));
				try {
					const res = await callApi("GET", USAGE_PATH + (force ? "?refresh=1" : ""));
					if (usageSeqRef.current !== seq) return; // a newer read superseded this one
					const payload = res.payload;
					// A 502 with provider cards means every adapter failed. The
					// per-card reason is more useful than repeating the aggregate.
					if (payload !== null && Array.isArray(payload.providers)
						&& (res.status === 200 || (res.status === 502 && payload.providers.length > 0))) {
						setBalanceThresholds(payload.thresholds);
						setUsage((prev) => {
							const readAt = Date.now();
							const flagged = payload.providers.some((provider) => provider && provider.servedStale === true);
							let anyFresh = payload.servedStale !== true;
							for (const provider of payload.providers) {
								if (!provider || (payload.servedStale === true && (provider.servedStale === true || !flagged))) continue;
								usageFreshAtRef.current.set(provider.id, readAt);
								anyFresh = true;
							}
							// 「更新于」 names the last time a card on screen was read fresh: a
							// stale answer restamps nothing, and a first, stale answer carries no
							// stamp at all — the 「缓存」 chip says why.
							return { phase: "ready", data: payload, error: null, at: anyFresh ? readAt : prev.at };
						});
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
				} finally {
					if (usagePendingRef.current?.seq === seq) usagePendingRef.current = null;
				}
			}, []);

			react.useEffect(() => {
				reload(false);
				void loadUsage(false);
			}, [reload, loadUsage]);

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
				}, 60_000);
				const onVisible = () => {
					if (typeof document !== "undefined" && !document.hidden) {
						void loadUsage(false);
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
			}, [loadUsage]);

			// A pending servedStale follow-up must not outlive the page.
			react.useEffect(() => () => {
				// Invalidate any in-flight read: its response must not schedule
				// another follow-up after unmount.
				usageSeqRef.current += 1;
				usagePendingRef.current = null;
				if (typeof window !== "undefined" && usageFollowUpRef.current !== null) {
					window.clearTimeout(usageFollowUpRef.current);
					usageFollowUpRef.current = null;
				}
			}, []);

			const changeFields = fields => {
				editSeqRef.current += 1;
				setForm((prev) => ({ ...prev, ...fields }));
				setMessage(null);
			};

			const update = (key, value) => changeFields({ [key]: value });

			const save = async () => {
				if (busy.save) return;
				// The Save button is disabled while a credential ref is invalid; a
				// handler reached anyway (assistive technology, a script) explains
				// instead of posting a patch the host would silently cut down.
				if (extraInvalid) {
					setMessage({ kind: "err", text: tRef.current("extra.blocked") });
					return;
				}
				if (credentialInvalid) {
					setMessage({ kind: "err", text: tRef.current("cfg.credential.blocked", { n: Object.keys(credentialErrors).length }) });
					return;
				}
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
				// The host trims string fields before writing; do the same here so the
				// value merged into the loaded state below is exactly what was saved.
				const submitted = { ...patch };
				for (const definition of PROVIDER_FORMS) {
					const regionKey = definition.region?.key;
					const baseKey = definition.id + "BaseUrl";
					if (regionKey && Object.hasOwn(submitted, regionKey) && submitted[regionKey] !== "custom"
						&& asText(state.value?.[baseKey]).trim()) submitted[baseKey] = "";
					const key = definition.credentialKey;
					if (Object.hasOwn(submitted, key) && typeof submitted[key] === "string") submitted[key] = submitted[key].trim();
				}
				// Edits made from here on (during the write and its re-read) are the
				// user's newest input and survive the reload that follows.
				const editsBeforeSave = editSeqRef.current;
				setBusy((b) => ({ ...b, save: true }));
				setMessage(null);
				try {
					const res = await callApi("POST", SETTINGS_PATH, { patch: submitted, expectedRevision: state.revision });
					const payload = res.payload;
					if (res.status === 200 && payload !== null) {
						// Do not label the previous account's figures as the new
						// account while waiting for the post-save reload.
						for (const row of submitted.primaryAccounts || []) pendingRows.delete(row);
						for (const row of submitted.extraAccounts?.accounts || []) pendingRows.delete(row);
						if (Object.keys(submitted).some(key => /Accounts$|ApiKeyEnv$|Region$|BaseUrl$|Source$|AuthFile$|OrgId$|DbFile$/.test(key))) {
							usageSeqRef.current += 1;
							usageFreshAtRef.current.clear();
							setUsage({ phase: "loading", data: null, error: null, at: 0 });
						}
						// The write succeeded: merge what was submitted into the loaded
						// value FIRST, so a failing follow-up read still leaves the form and
						// the loaded state in agreement — no "Saved" beside "unsaved", and
						// no second save of the same fields. Keep the revision the host
						// returned so the next save is still valid.
						setState((prev) => ({
							...prev,
							revision: typeof payload.revision === "number" ? payload.revision : prev.revision,
							detection: payload.detection && typeof payload.detection === "object" ? payload.detection : prev.detection,
							value: { ...(prev.value && typeof prev.value === "object" ? prev.value : {}), ...submitted }
						}));
						// The re-read must keep what the user types while it is in flight.
						setSearch("");
						keepEditsRef.current = editsBeforeSave;
						await reload(false, true);
						usageRefreshStore.publish();
						// A saved credential change (apiKeyEnv) must show its own
						// numbers right away: force one upstream re-read instead
						// of waiting for the next TTL.
						void loadUsage(true);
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
				if (busy.reload || busy.save) return;
				if (state.phase === "ready" && dirty && !window.confirm(t("cfg.discard"))) return;
				setBusy((b) => ({ ...b, reload: true }));
				try {
					await reload(true);
					void loadUsage(false);
				} finally {
					setBusy((b) => ({ ...b, reload: false }));
				}
			};

			const { controls } = useWidgetOptions(usage.data, usage.phase !== "ready", t, usage.at, true);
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
						}),
						controls
					]
				});
			}

			const detection = state.detection && typeof state.detection === "object" ? state.detection : {};
			const detected = detection.providers && typeof detection.providers === "object" ? detection.providers : {};
			const disabled = busy.save || busy.reload;
			const server = formFromValue(state.value || {});
			const dirty = Object.keys(form).some((key) => !fieldEquals(form[key], server[key]));
			// An invalid credential ref blocks the save (the host would drop it
			// silently) and is named under its own field; nothing else is held back.
			const credentialErrors = {};
			for (const definition of PROVIDER_FORMS) {
				const errorKey = credentialRefError(form[definition.credentialKey]);
				if (errorKey !== "") credentialErrors[definition.id] = errorKey;
			}
			const credentialInvalid = Object.keys(credentialErrors).length > 0;
			const accountErrors = extraErrors(form.extraAccounts);
			const primaryErrors = {};
			for (const row of form.primaryAccounts || []) {
				if (row.removed) continue;
				const region = PROVIDER_FORMS.find(def => def.id === row.id)?.region;
				if (!validAlias(row.alias)) primaryErrors[row.id] = "extra.invalidAlias";
				else if (form.extraAccounts.accounts.some(other => EXTRA_VENDORS[other.vendor]?.[1] === row.id
					&& other.alias === row.alias && (!region || form[region.key] === accountRegion(other.vendor)))) {
					primaryErrors[row.id] = "extra.duplicate";
				}
			}
			const extraInvalid = accountErrors.length > EXTRA_LIMIT || accountErrors.some(Boolean) || Object.keys(primaryErrors).length > 0;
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
			const metadata = id => form.primaryAccounts?.find(row => row.id === id);
			const discovered = id => {
				const info = detected[id];
				return info?.configured === true || info?.console?.configured === true
					|| !!info?.account?.name || !!info?.accounts?.length;
			};
			const linked = definition => {
				const row = metadata(definition.id);
				if (row) return !row.removed;
				const ref = asText(server[definition.credentialKey]);
				if (credentialErrors[definition.id] || (ref !== "" && ref !== definition.credentialDefault)) return true;
				if (form.extraAccounts?.accounts.some(other => EXTRA_VENDORS[other.vendor]?.[1] === definition.id)
					|| server.ignoredProviders?.includes(definition.id)) return false;
				return discovered(definition.id);
			};
			const definitionFor = vendor => orderedDefinitions.find(def => def.id === EXTRA_VENDORS[vendor]?.[1]);
			const canLink = vendor => {
				const definition = definitionFor(vendor);
				return !!definition && !linked(definition);
			};
			const setAccount = (definition, alias, removed, fields = {}, draft = false) => {
				const id = definition.id;
				const row = { id, alias, removed };
				if (draft || pendingRows.has(metadata(id))) pendingRows.add(row);
				changeFields({ ...fields, primaryAccounts: [...form.primaryAccounts.filter(other => other.id !== id), row] });
			};
			const link = vendor => {
				const def = definitionFor(vendor);
				const fields = { [def.enabledKey]: true };
				if (def.region) fields[def.region.key] = accountRegion(vendor);
				if (def.resetCards) fields.glmResetAutoUse = false;
				setAccount(def, "", false, fields, true);
			};
			const remove = def => {
				const fields = { [def.enabledKey]: false, [def.credentialKey]: "" };
				if (def.resetCards) fields.glmResetAutoUse = false;
				setAccount(def, "", true, fields);
			};
			// A pre-multi-account host still needs its original fields. Current
			// hosts render exclusively from detected and saved account records.
			const visibleDefinitions = form.extraAccounts ? orderedDefinitions.filter(linked) : orderedDefinitions;
			const groupOrder = id => visibleDefinitions.map(def => def.id)
				.filter(other => pendingRows.has(metadata(other)) === pendingRows.has(metadata(id)));
			const moveProvider = (fromId, toId) => {
				if (fromId === null || fromId === toId || !groupOrder(fromId).includes(toId)) return;
				const order = providerOrderFromForm(form.providerOrder);
				const from = order.indexOf(fromId);
				const to = order.indexOf(toId);
				if (from === -1 || to === -1) return;
				order.splice(to, 0, order.splice(from, 1)[0]);
				update("providerOrder", order);
			};
			const shiftProvider = (id, delta) => {
				const order = groupOrder(id);
				const target = order[order.indexOf(id) + delta];
				if (target) moveProvider(id, target);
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
			const listed = [], drafts = [];
			visibleDefinitions.forEach((definition) => {
				const info = detected[definition.id] && typeof detected[definition.id] === "object" ? detected[definition.id] : {};
				const enabled = form[definition.enabledKey] === true;
				// Why this card's credential ref cannot be saved (a translation key), or
				// undefined when it can; see credentialRefError.
				const credentialError = credentialErrors[definition.id];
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

				const currentOrder = groupOrder(definition.id);
				const orderIndex = currentOrder.indexOf(definition.id);
				const record = metadata(definition.id);
				const managed = !!form.extraAccounts;
				if (managed && !pendingRows.has(record) && !credentialError && !primaryErrors[definition.id]
					&& !matches(definition.id, t(definition.nameKey), record?.alias, server.primaryAccounts?.find(row => row.id === definition.id)?.alias)) return;
				const children = accountEditor({
					t, disabled, id: definition.id, name: t(definition.nameKey),
					enabled, alias: record?.alias || "", ref: form[definition.credentialKey],
					placeholder: definition.credentialPlaceholderKey ? t(definition.credentialPlaceholderKey) : definition.credentialDefault,
					refs: managed ? [...new Set([info.credentialRef, definition.credentialDefault].filter(ref => ref && !credentialRefError(ref)))] : null,
					error: credentialError || primaryErrors[definition.id],
					onRef: ref => changeFields({
						[definition.credentialKey]: ref,
						...(definition.resetCards ? { glmResetAutoUse: false } : {})
					}),
					onEnabled: value => update(definition.enabledKey, value),
					onRemove: managed ? () => remove(definition) : null,
					onAlias: managed ? alias => setAccount(definition, alias, false) : null,
					drag: { props: { ...dragHandleProps(definition), title: disabled ? undefined : t("cfg.order.hint") },
						style: { cursor: disabled ? undefined : "grab" } },
					order: managed && (query || currentOrder.length < 2) ? [] : [
						shiftButton(definition, -1, "▲", "cfg.move.up", orderIndex <= 0),
						shiftButton(definition, 1, "▼", "cfg.move.down", orderIndex >= currentOrder.length - 1)
					]
				});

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
							disabled: disabled || (!managed && !enabled),
							onChange: (event) => changeFields({
								[spec.key]: event.target.value,
								...(definition.resetCards ? { glmResetAutoUse: false } : {})
							}),
							children: spec.kinds.map((kind) => react_jsx_runtime.jsx("option", {
								value: kind,
								children: t(spec.optionPrefix + kind)
							}, kind))
						})
					}, definition.id + "-region"));
					if (managed && form[spec.key] !== server[spec.key]) {
						const hint = asText(state.value?.[definition.id + "BaseUrl"]).trim() ? "extra.overrideHint" : "extra.editHint";
						children.push(react_jsx_runtime.jsx("p", { style: PS.hint, children: t(hint) }, "region-hint"));
					}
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

				if (!managed || enabled) children.push(react_jsx_runtime.jsx(StatusLine, {
					error: typeof info.error === "string" && info.error !== "",
					children: statusLines.join(" · ")
				}));

				// Live usage for this card, matched from the canonical snapshot
				// by provider id (the snapshot only carries enabled providers).
				const usageInfo = usage.data && Array.isArray(usage.data.providers)
					? usage.data.providers.find((candidate) => candidate && candidate.id === definition.id) ?? null
					: null;
				const changedAccount = managed && enabled && (pendingRows.has(record)
					|| server[definition.credentialKey] !== form[definition.credentialKey]
					|| (definition.region && server[definition.region.key] !== form[definition.region.key]));
				children.push(changedAccount ? react_jsx_runtime.jsx("p", { style: PS.hint, children: t("extra.pending") }) : react_jsx_runtime.jsx(UsageSection, {
					t: t,
					enabled: enabled,
					provider: usageInfo,
					phase: usage.phase,
					error: usage.error
				}, "usage"));

				if (typeof definition.inviteUrl === "string" && definition.inviteUrl !== "") {
					children.push(react_jsx_runtime.jsx(InviteLink, { t: t, url: definition.inviteUrl }, "invite"));
				}

				const group = pendingRows.has(record) ? drafts : listed;
				group.push(react_jsx_runtime.jsx("div", {
					className: "dpu-account-card",
					style: {
						...PS.providerRow,
						opacity: draggingId === definition.id ? 0.45 : undefined,
						transition: "opacity .15s ease"
					},
					...dropProps(definition),
					children: children
				}, definition.id));
			});
			const messageStyle = message === null
				? PS.info
				: message.kind === "ok" ? PS.ok : message.kind === "warn" ? PS.warn : message.kind === "err" ? PS.err : PS.info;

			const extras = extraSettings({ t, form, server, detected, usage, disabled, update, errors: accountErrors, discovery: detection.extras, newVendor, setNewVendor, canLink, link, drafts, matches });
			const jsx = react_jsx_runtime.jsx;
			const online = [
				...visibleDefinitions.map(def => form[def.enabledKey]),
				...(form.extraAccounts?.accounts || []).map(row => row.enabled)
			];
			const nav = (display, label) => jsx("button", {
				type: "button", "aria-pressed": showDisplay === display,
				className: "dpu-cfg-button", onClick: () => setShowDisplay(display),
				children: [t(label), !display && dirty ? jsx("span", { title: t("cfg.unsaved"), children: " •" }) : null]
			}, label);
			const invalid = credentialInvalid || extraInvalid;
			const stack = { display: "flex", flexDirection: "column", gap: 8 };
			return react_jsx_runtime.jsx("div", {
				className: "dpu-cfg",
				style: PS.wrap,
				children: [
					jsx("div", { className: "dpu-settings-nav", role: "group", "aria-label": t("cfg.title"),
						children: [nav(false, "cfg.providers"), nav(true, "view.label")] }),
					react_jsx_runtime.jsx("section", {
						style: { ...PS.card, display: showDisplay ? "none" : "flex" },
						children: [
							react_jsx_runtime.jsx("p", { style: PS.hint, children: t("cfg.lead") }),
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									jsx("div", { style: PS.title, children: t("cfg.accountCount", { enabled: online.filter(Boolean).length, total: online.length }) }),
									typeof usage.at === "number" && usage.at > 0
										? react_jsx_runtime.jsx("span", {
											style: { ...PS.hint, marginLeft: "auto" },
											children: t("cfg.usage.updatedAt", { time: formatClock(usage.at, unitLocaleOf(t)) })
										}, "usage-updated")
										: react_jsx_runtime.jsx("span", { style: { ...PS.hint, marginLeft: "auto" } }, "usage-updated"),
									// The numbers on screen are the host's last good read: say so here
									// too (the widget's chip and tooltip) instead of letting 「更新于」
									// vouch for them.
									usage.data !== null && usage.data.servedStale === true
										? react_jsx_runtime.jsx("span", {
											className: "dpu-stale",
											title: staleBadgeTitle(t, usage.data, usageFreshAtRef.current, usage.at),
											children: t("widget.stale")
										}, "usage-stale")
										: null,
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
							form.extraAccounts ? jsx("div", { style: PS.row, children: [
								jsx("input", {
									type: "search", className: "dpu-cfg-input", style: { ...PS.input, flex: "1 1 140px" },
									placeholder: t("cfg.search"), "aria-label": t("cfg.search"), value: search,
									onChange: event => setSearch(event.target.value) }),
								jsx("button", {
									className: "dpu-cfg-button", type: "button", style: PS.button,
									onClick: openMore, children: "＋ " + t("cfg.manage") })
							] }) : null,
							// A new release is explained here — release notes, skip this
							// version — while the update itself still starts from the widget's
							// badge, which owns the two-click confirmation.
							react_jsx_runtime.jsx(UpdateRow, {
								t: t,
								update: usage.data !== null && typeof usage.data.update === "object" ? usage.data.update : null,
								onChanged: () => usageRefreshStore.publish()
							}, "update-row"),
							react_jsx_runtime.jsx("div", {
								className: "dpu-provider-list", ref: accountList, style: stack,
								children: [
									react_jsx_runtime.jsx("div", {
										className: "dpu-listed-accounts", style: stack,
										children: listed.length || extras.listed.length ? [...listed, ...extras.listed]
											: query ? jsx("div", { style: PS.row, children: [
												jsx("span", { style: PS.hint, children: t("cfg.noResults") }),
												jsx("button", {
													type: "button", className: "dpu-cfg-button", style: PS.button,
													onClick: () => setSearch(""), children: t("cfg.clearSearch") })
											] }) : jsx("p", { style: PS.hint, children: t("extra.empty") })
									}),
									react_jsx_runtime.jsx("details", {
										className: "dpu-extra-accounts",
										ref: element => {
											if (element && !element.dataset.initialized) {
												element.dataset.initialized = "true";
												if (!online.length && !extras.listed.length && !query) element.open = true;
											}
											moreSection.current = element;
										},
										children: [
											react_jsx_runtime.jsx("summary", {
												style: { ...PS.title, display: "list-item", cursor: "pointer", padding: "6px 0" },
												children: t("extra.title")
											}),
											react_jsx_runtime.jsx("div", { style: { ...stack, marginTop: PS_GAP.row }, children: extras.more })
										]
									})
								]
							})
						]
					}),
					react_jsx_runtime.jsx("section", {
						className: "dpu-save-bar", "data-pending": dirty || invalid,
						style: { ...PS.card, display: showDisplay ? "none" : "flex", padding: "10px 12px",
							gap: message ? PS_GAP.row : 0, position: dirty || invalid ? "sticky" : "static", bottom: 0, zIndex: 2 },
						children: [
							react_jsx_runtime.jsx("div", {
								style: PS.row,
								children: [
									react_jsx_runtime.jsx("button", {
										className: "dpu-cfg-button dpu-cfg-primary",
										style: disabled || credentialInvalid || extraInvalid ? { ...PS.buttonPrimary, ...PS.buttonDisabled } : PS.buttonPrimary,
										disabled: disabled || credentialInvalid || extraInvalid,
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
									extraInvalid ? react_jsx_runtime.jsx("span", { style: PS.err, children: t("extra.blocked") }, "extra-blocked") : null,
									// An invalid credential ref also blocks the save. The
									// reason is spelled out under the field and counted here.
									credentialInvalid
										? react_jsx_runtime.jsx("span", { style: PS.err, children: t("cfg.credential.blocked", { n: Object.keys(credentialErrors).length }) }, "credential-blocked")
										: null,
									invalid ? jsx("button", {
										type: "button", style: { ...PS.button, ...PS.buttonSmall },
										className: "dpu-cfg-button", onClick: findError, children: t("cfg.findError") }) : null
								]
							}),
					// Always in the DOM, empty when idle: a live region that exists before
					// its text changes is announced reliably by every screen reader.
					react_jsx_runtime.jsx("p", { style: messageStyle, role: "status", children: message === null ? "" : message.text }, "message")
						]
					}),
					jsx("div", { hidden: !showDisplay, children: controls })
				]
			});
		}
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
		exports.dshUpdateApi = dshUpdateApi;
		exports.requestDshUpdate = requestDshUpdate;
		exports.updateBadge = updateBadge;
		exports.localUpdateBadge = localUpdateBadge;
		exports.openPluginUpdateTarget = openPluginUpdateTarget;
		exports.readAppliedUpdateVersion = readAppliedUpdateVersion;
exports.readAppliedUpdate = readAppliedUpdate;
exports.readSkippedUpdateVersion = readSkippedUpdateVersion;
exports.skipUpdateVersion = skipUpdateVersion;
exports.unskipUpdateVersion = unskipUpdateVersion;
exports.releaseNotesUrl = releaseNotesUrl;
exports.RELEASES_URL = RELEASES_URL;
exports.UpdateRow = UpdateRow;
exports.credentialRefError = credentialRefError;
exports.staleBadgeTitle = staleBadgeTitle;
exports.AnimatedBalance = AnimatedBalance;
exports.prefersReducedMotion = prefersReducedMotion;
		exports.markUpdateApplied = markUpdateApplied;
		exports.windowLabel = windowLabel;
		exports.formFromValue = formFromValue;
		exports.formatMoney = formatMoney;
		return module.exports;
	}
});
