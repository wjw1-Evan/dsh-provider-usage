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
