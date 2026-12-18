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
		// Where releases are published (package.json "repository"); the settings
		// page links a new version's release notes there, the way Sparkle and
		// electron-updater prompts do. Tags are `vX.Y.Z`.
		const RELEASES_URL = "https://github.com/wjw1-Evan/dsh-provider-usage/releases";
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
