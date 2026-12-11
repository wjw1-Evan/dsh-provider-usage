// One scale for every surface. The macOS panel stylesheet and the injected
// DSH widget CSS may only use the sizes their token blocks define, both sides
// share the brand colours and the motion timings, the keyboard can reach the
// widget's controls, and the plugin settings page keeps its sizes in PS.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parts as styleParts } from "../desktop/ui/style-parts/index.mjs";
import { styleTags, loadExports } from "./support/client-runtime.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = (relative) => readFileSync(path.join(HERE, relative), "utf8");

const WEIGHTS = ["400", "500", "600", "700"];
const TIME = ["120ms", "180ms", "350ms"];
const PANEL_SCALE = { text: ["9px", "9.5px", "10.5px", "12px", "13px", "14px"], radius: ["3px", "6px", "8px", "13px", "18px", "99px"], time: TIME };
const WIDGET_SCALE = { text: ["9px", "10px", "11px", "12px"], radius: ["3px", "6px", "8px"], time: TIME };

const PANEL_TOKENS = read("../desktop/ui/style-parts/00-preamble-tokens.css");
const PANEL_CSS = styleParts.map((name) => read(path.join("..", "desktop", "ui", "style-parts", name))).join("");
const SETTINGS_PARTS = ["15-settings-widgets.js", "17-settings-page-state.js", "18-settings-page-cards.js", "19-settings-page-render.js"];
const SETTINGS_SOURCE = SETTINGS_PARTS.map((name) => read(path.join("..", "lib", "client", "parts", name))).join("\n");
const SHELL_SOURCE = read("../lib/client/parts/14-settings-shell.js");

/** The stylesheet the widget injects, as one string. */
function widgetCss() {
	loadExports();
	return styleTags[styleTags.length - 1].textContent;
}

/** Custom properties of a stylesheet or rule body, first definition wins. */
function customProperties(css) {
	const map = new Map();
	for (const [, name, value] of css.matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
		if (!map.has(name)) map.set(name, value.trim());
	}
	return map;
}

/** Innermost rule blocks of a stylesheet, comments removed. */
function rules(css) {
	const found = [];
	for (const [, selector, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		found.push({ selectors: selector.split(",").map((entry) => entry.trim()), body });
	}
	return found;
}

const isTime = (token) => /^-?\d*\.?\d+m?s$/.test(token);

function onScale(value, allowed) {
	// "var(--text-" accepts every token of that family; anything else is a literal.
	return allowed.some((entry) => entry.startsWith("var(") ? value.startsWith(entry) : value === entry);
}

/** Every size and transition in a stylesheet, checked against the scale. */
function offScale(name, css, scale, radiusExtras, prefix = "--") {
	const problems = [];
	for (const rule of rules(css)) {
		for (const declaration of rule.body.split(";")) {
			const colon = declaration.indexOf(":");
			if (colon === -1) continue;
			const property = declaration.slice(0, colon).trim();
			const value = declaration.slice(colon + 1).trim();
			// The reduced-motion kill switch shortens everything on purpose.
			if (value.endsWith("!important")) continue;
			const allowed = {
				"font-size": ["var(" + prefix + "text-", ...scale.text],
				"font-weight": ["var(" + prefix + "w-", ...WEIGHTS],
				"border-radius": ["var(" + prefix + "r-", ...scale.radius, ...(radiusExtras || [])]
			}[property];
			if (allowed) {
				const parts = property === "border-radius" ? value.split(/[\s/]+/) : [value];
				for (const part of parts) {
					if (!onScale(part, allowed)) problems.push(name + ": " + rule.selectors.join(",") + " { " + property + ": " + value + " }");
				}
			}
			if (property === "transition") {
				// `property duration easing delay`: one timing, one easing.
				for (const item of value.split(",")) {
					for (const token of item.trim().split(/\s+/).slice(1)) {
						const duration = token.startsWith("var(" + prefix + "t-") || isTime(token);
						const ok = duration ? onScale(token, ["var(" + prefix + "t-", ...scale.time]) : token === "var(" + prefix + "ease)";
						if (!ok) problems.push(name + ": " + rule.selectors.join(",") + " { transition: " + value + " }");
					}
				}
			}
		}
	}
	return problems;
}

function ruleFor(css, selector) {
	const rule = rules(css).find((entry) => entry.selectors.includes(selector));
	assert.ok(rule, "the stylesheet has a " + selector + " rule");
	return rule;
}

test("the panel's tokens are exactly the shared scale", () => {
	const tokens = customProperties(PANEL_TOKENS);
	const values = (prefix) => [...tokens].filter(([name]) => name.startsWith(prefix)).map(([, value]) => value).sort();
	assert.deepEqual(values("--text-"), [...PANEL_SCALE.text].sort(), "type: 9 / 9.5 / 10.5 / 12 / 13 / 14");
	assert.deepEqual(values("--r-"), [...PANEL_SCALE.radius].sort(), "radii: 3 / 6 / 8 / 13 / 18 / pills");
	assert.deepEqual(values("--t-"), [...TIME], "motion: 120 / 180 / 350 ms");
	assert.deepEqual(values("--w-").map(Number).sort((a, b) => a - b), WEIGHTS.map(Number), "weights: 400 to 700");
});

test("the panel stylesheet only uses scale sizes, radii and timings", () => {
	assert.deepEqual(offScale("desktop/ui/style-parts", PANEL_CSS, PANEL_SCALE, ["50%", "inherit", "0"]), []);
});

test("the widget defines the same motion and radius steps on its three roots", () => {
	const css = widgetCss();
	const root = rules(css).find((rule) => rule.body.includes("--dpu-text-2xs"));
	assert.deepEqual(root.selectors, [".dpu-widget", ".dpu-rail", ".dpu-cfg"], "the widget, the collapsed rail and the settings page all resolve the variables");
	const tokens = customProperties(root.body);
	const values = (prefix) => [...tokens].filter(([name]) => name.startsWith(prefix)).map(([, value]) => value);
	assert.deepEqual(values("--dpu-text-"), WIDGET_SCALE.text, "type: 9 / 10 / 11 / 12, smallest first");
	assert.deepEqual(values("--dpu-r-"), WIDGET_SCALE.radius, "radii: 3 / 6 / 8");
	assert.deepEqual(values("--dpu-t-"), TIME, "the same motion steps as the panel");
		// The same curve, however it is spelled: 0.2 and .2 are one number.
	const curve = (value) => value.replace(/\(\s*0?(\.\d+)/, "($1").replace(/\s+/g, "");
	assert.equal(curve(tokens.get("--dpu-ease")), curve(customProperties(PANEL_TOKENS).get("--ease")), "one easing curve on both sides");
});

test("the widget stylesheet only uses scale sizes, radii and timings", () => {
	assert.deepEqual(offScale("widget CSS", widgetCss(), WIDGET_SCALE, [], "--dpu-"), []);
});

test("brand colours and the expected-remaining blue match on both sides", () => {
	const css = widgetCss();
	const panel = customProperties(PANEL_TOKENS);
	for (const [id, selector] of [
		["opencode-go", ".dpu-provider-logo.dpu-logo-opencode-go"],
		["command-code", ".dpu-provider-logo.dpu-logo-command-code"],
		["glm", ".dpu-provider-logo.dpu-logo-glm"],
		["kimi", ".dpu-provider-logo.dpu-logo-kimi"],
		["minimax", ".dpu-provider-logo.dpu-logo-minimax"]
	]) {
		const background = ruleFor(css, selector).body.match(/background:(#[0-9a-f]{6})/);
		assert.ok(background, selector + " sets a brand colour");
		assert.equal(background[1].toLowerCase(), panel.get("--provider-" + id).toLowerCase(), "the " + id + " mark is the same colour as the panel's");
	}
	const fallbacks = [...css.matchAll(/var\(--dsw-static-deepseek-450, (#[0-9a-f]{6})\)/g)].map((match) => match[1].toLowerCase());
	assert.ok(fallbacks.length >= 2, "the widget's expected-remaining blue names a fallback");
	for (const fallback of fallbacks) assert.equal(fallback, panel.get("--expected").toLowerCase());
});

test("the widget's header buttons and card titles show a keyboard focus ring", () => {
	const css = widgetCss();
	for (const selector of [".dpu-refresh:focus-visible", ".dpu-settings:focus-visible", ".dpu-provider-head:focus-visible", ".dpu-cfg-button:focus-visible", ".dpu-cfg-input:focus-visible"]) {
		assert.match(ruleFor(css, selector).body, /outline:\s*1px solid var\(--dsw-alias-label-primary\)/, selector + " draws the shared 1px ring");
	}
	assert.match(css, /\.dpu-tip\{[^}]*border:1px solid color-mix\(in srgb, var\(--dsw-alias-tooltip-label, #fff\) 14%, transparent\)/, "the tooltip border follows the theme instead of a fixed white");
	assert.doesNotMatch(css, /\.dpu-sub\{/, "the unrendered .dpu-sub rule stays deleted");
});

test("the plugin settings page keeps its sizes in the PS constants", () => {
	const start = SHELL_SOURCE.indexOf("const PS = {");
	const block = SHELL_SOURCE.slice(start, SHELL_SOURCE.indexOf("\n\t};", start));
	assert.doesNotMatch(block, /fontSize: \d|borderRadius: \d|\bgap: \d/, "a size literal slipped past the PS constants");
	assert.match(SHELL_SOURCE, /const PS_TYPE = \{ label: 11, body: 12, title: 13 \};/);
	assert.match(SHELL_SOURCE, /const PS_RADIUS = \{ small: 6, control: 8, card: 10 \};/);
	assert.match(SHELL_SOURCE, /const PS_GAP = \{ bar: 3, field: 4, inset: 6, row: 8, card: 10, page: 12 \};/);
	assert.doesNotMatch(block, /lineHeight: 1\.6/, "hint lines share one line height");
	const warnFallbacks = [...block.matchAll(/var\(--dsw-alias-state-warn-primary, (#[0-9a-f]{6})\)/g)].map((match) => match[1]);
	assert.ok(warnFallbacks.length >= 2, "warn names a fallback colour");
	assert.deepEqual([...new Set(warnFallbacks)], ["#d19a00"], "one warn fallback instead of two nearly identical ones");

	// One vertical padding per button size: a primary button is as tall as
	// the secondary one beside it.
	const padY = (key) => Number(block.match(new RegExp("\\b" + key + ": \\{[^}]*?padding: \"(\\d+)px "))[1]);
	assert.deepEqual(["button", "buttonPrimary", "dangerButton"].map(padY), [6, 6, 6]);
	assert.equal(padY("buttonSmall"), 3);
});

test("every settings-page control carries its hover and focus class", () => {
	const seen = [];
	for (const [, tag, props] of SETTINGS_SOURCE.matchAll(/jsx\("(button|input|select)", \{\n((?:\t+[^\n]*\n){1,4})/g)) {
		if (props.includes('type: "checkbox"')) continue;
		seen.push(tag);
		// Buttons name their variant after the shared class; fields share one class.
		const expected = tag === "button" ? 'className: "dpu-cfg-' : 'className: "dpu-cfg-input"';
		assert.ok(props.includes(expected), "a <" + tag + "> without its dpu-cfg class:\n" + props);
	}
	// 9 buttons (one of them the shared ▲/▼), 1 text field, 2 selects.
	assert.equal(seen.length, 12, "buttons, text inputs and selects on the settings page");
	assert.equal([...SETTINGS_SOURCE.matchAll(/className: "dpu-cfg"/g)].length, 3, "each of the page's three roots resolves the scale variables");
	assert.doesNotMatch(SETTINGS_SOURCE, /padding: "3px 10px"|padding: "4px 6px"/, "small controls read PS.buttonSmall / PS.selectSmall");

	const css = widgetCss();
	for (const selector of [".dpu-cfg-button:hover:not(:disabled)", ".dpu-cfg-primary:hover:not(:disabled)", ".dpu-cfg-danger:hover:not(:disabled)", ".dpu-cfg-ghost:hover:not(:disabled)", ".dpu-cfg-input:hover:not(:disabled)"]) {
		ruleFor(css, selector);
	}
});

test("dead panel rules stay deleted", () => {
	assert.doesNotMatch(PANEL_CSS, /\.balance-row\s*\{|\.balance-label\s*\{|\.balance-value\s*\{/);
	assert.doesNotMatch(PANEL_CSS, /@keyframes fade\b/);
	assert.match(PANEL_CSS, /\.toast\.is-leaving\s*\{[^}]*animation:\s*toast-out/, "the toast leaves with a fade");
});
