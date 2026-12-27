// Manifest for the dsh-multi-provider-usage browser bundle.
//
// lib/client.js is a hand-authored module-loader bundle: every declaration lives
// inside one factory closure, because the shell evaluates all client bundles in a
// single shared global lexical scope (a top-level `const PACKAGE_NAME` would blow up
// web boot with "Identifier has already been declared"). So the source is split into
// ORDERED FRAGMENTS instead of real modules: each part in ./parts/ is a contiguous
// slice of the factory body, and lib/client.js is nothing but a concatenation of
// them in this order. Parts are NOT importable on their own — most begin or end
// mid-expression or mid-function and are only valid inside the factory closure.
//
// Edit ./parts/*.js (never lib/client.js, which is generated), keep the shape of
// the bundle intact, then run: npm run build:client

/** Ordered source fragments; concatenating them reproduces lib/client.js verbatim. */
export const parts = [
	"00-bundle-header.js",
	"01-styles.js",
	"02-locale-zh.js",
	"03-locale-en.js",
	"04-window-text.js",
	"05-usage-text.js",
	"06-peak-hours.js",
	"07-format-helpers.js",
	"08-provider-display.js",
	"09-widget-helpers.js",
	"10-plugin-updates.js",
	"10-widget-options.js",
	"11-widget-state.js",
	"12-widget-effects.js",
	"13-widget-render.js",
	"14-settings-shell.js",
	"15-settings-widgets.js",
	"16-usage-section.js",
	"16-extra-accounts.js",
	"17-settings-page-state.js",
	"18-settings-page-cards.js",
	"19-settings-page-render.js",
	"20-bundle-config.js",
	"21-plugin-entry.js",
];

/**
 * Banner written at the top of the generated lib/client.js. It is the ONLY
 * difference between the generated bundle and the concatenated parts.
 */
export const banner = [
	"// GENERATED FILE - do not edit; edit lib/client/parts/*.js and run: npm run build:client",
	"// (see lib/client/index.js for the ordered part list)",
	"",
];
