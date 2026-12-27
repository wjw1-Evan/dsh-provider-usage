// Manifest for the desktop panel script.
//
// desktop/ui/app.js is a classic browser script: index.html loads it with a
// plain <script src="app.js"></script>, the desktop server serves that one file,
// and test/desktop-ui.test.mjs evaluates its bytes as a single script in a vm
// context. There is therefore no module system to split the panel across: the
// source is kept as ORDERED FRAGMENTS instead. Every part in ./ is a contiguous
// slice of the whole script, and desktop/ui/app.js is nothing but a banner plus
// a concatenation of them in this order. Parts are NOT importable on their own —
// they only make sense as a prefix of the complete script.
//
// Edit the parts (never desktop/ui/app.js, which is generated), then run:
// npm run build:desktop-ui

/** Ordered source fragments; concatenating them reproduces desktop/ui/app.js. */
export const parts = [
	"00-header-constants.js",
	"01-strings.js",
	"02-state.js",
	"03-text-helpers.js",
	"04-preferences.js",
	"05-format-helpers.js",
	"05a-instant-tip.js",
	"05b-usage-metrics.js",
	"06-api-client.js",
	"07-status-helpers.js",
	"08-provider-render.js",
	"09-card-parts.js",
	"10-provider-cards.js",
	"11-usage-render.js",
	"12-refresh-loop.js",
	"13-settings-feedback.js",
	"14-settings-form.js",
	"14a-accounts.js",
	"15-settings-lifecycle.js",
	"16-settings-dialog.js",
	"17-events-boot.js",
	"18-update.js",
	"18-window-api.js",
];

/**
 * Banner written at the top of the generated desktop/ui/app.js. It is the only
 * difference between the generated script and the concatenated parts, and it is
 * a line comment, so the "use strict" directive still opens the IIFE body.
 */
export const banner = [
	"// GENERATED FILE - do not edit; edit desktop/ui/app-parts/*.js and run: npm run build:desktop-ui",
	"// (see desktop/ui/app-parts/index.mjs for the ordered part list)",
	"",
];
