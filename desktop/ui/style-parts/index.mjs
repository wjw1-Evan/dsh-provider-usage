// Manifest for the desktop panel stylesheet.
//
// desktop/ui/style.css is a plain browser stylesheet: index.html loads it with a
// <link rel="stylesheet">, the desktop server serves that one file, and
// desktop/build.mjs copies exactly it into the .app bundle. There is no CSS
// module system, so the source is kept as ORDERED FRAGMENTS instead. Every part
// in ./ is a contiguous slice of the whole stylesheet, and desktop/ui/style.css
// is nothing but a banner plus a concatenation of them in this order. Parts are
// NOT loadable on their own — they only make sense as a prefix of the complete
// stylesheet, and a selector's cascade position is fixed by this order.
//
// Edit the parts (never desktop/ui/style.css, which is generated), then run:
// npm run build:desktop-ui

/** Ordered stylesheet fragments; concatenating them reproduces desktop/ui/style.css. */
export const parts = [
	"00-preamble-tokens.css",
	"01-base.css",
	"02-shell.css",
	"03-topbar-brand.css",
	"04-providers-list.css",
	"05-provider-card.css",
	"06-balance-empty.css",
	"07-footer-grip.css",
	"08-status-badges.css",
	"09-settings.css",
	"10-buttons.css",
	"11-toast-motion.css",
	"12-responsive.css",
];

/**
 * Banner written at the top of the generated desktop/ui/style.css. It is the only
 * difference between the generated stylesheet and the concatenated parts, and it
 * is a CSS block comment, so it is dropped by the parser before any rule.
 */
export const banner = [
	"/* GENERATED FILE - do not edit; edit desktop/ui/style-parts/*.css and run: npm run build:desktop-ui",
	"   (see desktop/ui/style-parts/index.mjs for the ordered part list) */",
	"",
];
