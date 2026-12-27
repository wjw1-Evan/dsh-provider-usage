// desktop/macos/main.swift is never compiled by the test suite, so the strings
// it hands to the browser are checked here. The WKUserScript that publishes the
// per-launch token is the panel's security boundary: when its source is not
// valid JavaScript the script silently never runs, the page has no token, and
// every /api request answers 401 — with no test failure anywhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const MAIN_SWIFT = join(dirname(fileURLToPath(import.meta.url)), "..", "desktop", "macos", "main.swift");
const APP_DELEGATE_SWIFT = join(dirname(fileURLToPath(import.meta.url)), "..", "desktop", "macos", "app-delegate.swift");
const PANEL_WINDOW_SWIFT = join(dirname(fileURLToPath(import.meta.url)), "..", "desktop", "macos", "panel-window.swift");
const WEB_VIEW_SWIFT = join(dirname(fileURLToPath(import.meta.url)), "..", "desktop", "macos", "web-view.swift");
const TOKEN = "synthetic_Token-0123456789abcdefghijklmn";
const INTERPOLATION = "\u0000INTERPOLATION\u0000";

/**
 * Read the one string literal passed to WKUserScript(source:) and decode it the
 * way Swift does: \\" and \\\\ lose their escape, \\n and \\t become control
 * characters, everything else (a stray quote included) survives literally, and
 * \\( ... ) is the interpolation that receives the JSON-encoded token.
 * @returns {string}
 */
function tokenScriptTemplate() {
	const source = readFileSync(MAIN_SWIFT, "utf8");
	const match = /source:\s*"((?:[^"\\]|\\.)*)"/.exec(source);
	assert.ok(match, "main.swift must pass one string literal to WKUserScript(source:)");
	const literal = match[1];
	let out = "";
	for (let index = 0; index < literal.length; index += 1) {
		const char = literal[index];
		if (char !== "\\") {
			out += char;
			continue;
		}
		const next = literal[index + 1];
		assert.notEqual(next, undefined, "a Swift string literal must not end in a dangling escape");
		index += 1;
		if (next === "(") {
			const close = literal.indexOf(")", index);
			assert.ok(close > index, "the token interpolation must be closed");
			out += INTERPOLATION;
			index = close;
		} else if (next === "n") {
			out += "\n";
		} else if (next === "t") {
			out += "\t";
		} else if (next === "r") {
			out += "\r";
		} else {
			out += next;
		}
	}
	return out;
}

/** The exact script a page receives for one token. @param {string} token */
function emittedScript(token) {
	return tokenScriptTemplate().replace(INTERPOLATION, JSON.stringify(token));
}

/** Parse the script with V8; throws when it is not valid JavaScript. */
function assertParses(script) {
	const dir = mkdtempSync(join(tmpdir(), "dsh-desktop-token-"));
	try {
		const file = join(dir, "inject.js");
		writeFileSync(file, script);
		execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Evaluate the script in a fresh page-like global and read the token it sets. */
function evaluateScript(script) {
	const dir = mkdtempSync(join(tmpdir(), "dsh-desktop-token-"));
	try {
		const file = join(dir, "page.mjs");
		writeFileSync(file, "const window = {};\n" + script + "\nprocess.stdout.write(JSON.stringify(window.__DSH_DESKTOP_TOKEN__ ?? null));\n");
		return JSON.parse(execFileSync(process.execPath, [file], { encoding: "utf8", stdio: "pipe" }));
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("the token WKUserScript is one valid statement that sets the global", () => {
	const template = tokenScriptTemplate();
	assert.equal(template.split(INTERPOLATION).length, 2, "the script interpolates the token exactly once");
	const script = emittedScript(TOKEN);
	assert.equal(script, 'window.__DSH_DESKTOP_TOKEN__ = "' + TOKEN + '";', "the emitted source is one assignment ending in a semicolon");
	assertParses(script);
	assert.equal(evaluateScript(script), TOKEN, "the page must end up with the per-launch token");
});

test("tokens containing characters that need escaping still inject cleanly", () => {
	for (const token of [TOKEN, 'quote"inside-token-0123456789', "back\\slash-token-0123456789", "tab\tand\nnewline-0123456789"]) {
		const script = emittedScript(token);
		assertParses(script);
		assert.equal(evaluateScript(script), token);
	}
});

test("the accessory shell installs an Edit menu so web text fields can paste", () => {
	const source = readFileSync(APP_DELEGATE_SWIFT, "utf8");
	assert.match(source, /applicationDidFinishLaunching[\s\S]*buildMainMenu\(\)/, "the menu must be installed at launch");
	assert.match(source, /NSApp\.mainMenu = mainMenu/, "AppKit routes editing key equivalents through the main menu");
	assert.match(source, /installEditingMonitor\(\)/, "the nonactivating panel needs the paste monitor at launch");
	assert.match(source, /NSApp\.sendAction\(#selector\(NSText\.paste\(_:\)\)/, "the monitor sends paste to the first responder");
	for (const [selector, key] of [["cut", "x"], ["copy", "c"], ["paste", "v"], ["selectAll", "a"]]) {
		const pattern = new RegExp(`#selector\\(NSText\\.${selector}\\(_:\\)\\)[\\s\\S]{0,160}keyEquivalent: "${key}"`);
		assert.match(source, pattern, `${selector} must keep the Cmd+${key.toUpperCase()} shortcut`);
	}
});

test("the shell keeps its quit, navigation and geometry safeguards", () => {
	// The Swift shell is only compiled on macOS with the Command Line Tools, so
	// these intent checks run everywhere; desktop/build.mjs is the real compile.
	const delegate = readFileSync(APP_DELEGATE_SWIFT, "utf8");
	assert.match(delegate, /stopServer\(waitForExit: true\)/, "quitting waits for the child before the main queue stops");
	assert.match(delegate, /removeScriptMessageHandler\(forName: "dshDesktop"\)/, "the script-message handler is removed on quit");

	const webView = readFileSync(WEB_VIEW_SWIFT, "utf8");
	assert.match(webView, /scheme == "http" \|\| scheme == "https"/, "https link clicks reach the browser hand-off");

	const panel = readFileSync(PANEL_WINDOW_SWIFT, "utf8");
	assert.match(panel, /targetSize\.width = min\(size\.width/, "the panel size is clamped before its position");
	assert.match(panel, /max\(visible\.minX \+ 8, min\(origin\.x/, "the position clamp keeps its lower bound");
});

test("notification permission only comes from the explicit menu switch", () => {
	const source = readFileSync(new URL("../desktop/macos/status-item.swift", import.meta.url), "utf8");
	const toggle = source.slice(source.indexOf("@objc private func toggleQuotaAlerts"), source.indexOf("func deliverQuotaAlert"));
	assert.match(toggle, /requestAuthorization\(options: \[\.alert\]\)/);
	assert.equal(source.match(/requestAuthorization\(/g)?.length, 1);
	assert.match(source, /func deliverQuotaAlert[\s\S]*guard UserDefaults\.standard\.bool\(forKey: alertsPreference\)/);
	const bridge = readFileSync(new URL("../desktop/macos/token-bridge.swift", import.meta.url), "utf8");
	assert.match(bridge, /case "quota-alert":/);
	assert.doesNotMatch(bridge, /requestAuthorization|toggleQuotaAlerts/);
});
