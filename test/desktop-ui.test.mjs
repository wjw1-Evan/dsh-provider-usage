// The desktop panel is a plain browser script with no module system, so it is
// loaded into a vm context with a minimal fake DOM, a recording fetch and
// timers that only fire when a test asks. This covers the client half of the
// bearer-token contract, the forced-refresh queue and preference normalisation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { banner, parts } from "../desktop/ui/app-parts/index.mjs";
import { banner as styleBanner, parts as styleParts } from "../desktop/ui/style-parts/index.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_SOURCE = readFileSync(join(HERE, "..", "desktop", "ui", "app.js"), "utf8");
const STYLE_SOURCE = readFileSync(join(HERE, "..", "desktop", "ui", "style.css"), "utf8");
const INDEX_SOURCE = readFileSync(join(HERE, "..", "desktop", "ui", "index.html"), "utf8");
const UNAUTHORIZED_EN = "Unauthorized: open this page inside the desktop app";
const UNAUTHORIZED_ZH = "未授权：请在 DSH Provider Usage 桌面应用中打开此页面";

const ok = (payload) => ({ ok: true, status: 200, json: async () => payload });
const unauthorized = () => ({ ok: false, status: 401, json: async () => ({ error: "unauthorized" }) });
const usagePayload = () => ({
	enabled: ["opencode-go"],
	providers: [{ id: "opencode-go", status: "ok", windows: [] }],
	fetchedAt: "2026-12-04T10:00:00.000Z",
});
const settingsPayload = (config = {}) => ok({
	file: "/Users/example/.dsh-provider-usage/desktop.json",
	config: { panelMode: "floating", locale: "en", refreshMs: 60000, cacheMs: 30000, providerOrder: ["opencode-go"], ...config },
});
const defaultRespond = (call) => {
	if (call.path === "/api/settings") return settingsPayload();
	if (call.path.startsWith("/api/usage")) return ok(usagePayload());
	return { ok: false, status: 404, json: async () => ({ error: "not found" }) };
};

// Start-up state of the real markup: tag name and the hidden attribute per id.
const MARKUP = new Map();
for (const match of INDEX_SOURCE.matchAll(/<([a-z][\w-]*)\b([^<>]*?)\sid="([^"]+)"([^<>]*)>/gi)) {
	MARKUP.set(match[3], {
		tagName: match[1].toUpperCase(),
		hidden: /(^|\s)hidden(?=[\s=]|$)/.test(match[2] + " " + match[4]),
	});
}

function fakeElement(tagName = "div") {
	const listeners = new Map();
	const classes = new Set();
	const element = {
		tagName: tagName.toUpperCase(),
		style: {},
		children: [],
		options: [],
		value: "",
		checked: false,
		disabled: false,
		hidden: false,
		title: "",
		textContent: "",
		id: "",
		className: "",
		classList: {
			add(...names) { for (const name of names) classes.add(name); },
			remove(...names) { for (const name of names) classes.delete(name); },
			contains(name) { return classes.has(name); },
			toggle(name, force) {
				const next = force === undefined ? !classes.has(name) : Boolean(force);
				if (next) classes.add(name); else classes.delete(name);
				return next;
			},
		},
		addEventListener(type, handler) {
			if (!listeners.has(type)) listeners.set(type, []);
			listeners.get(type).push(handler);
		},
		dispatch(type, event = {}) {
			const baked = Object.assign({ preventDefault() {}, target: element }, event);
			return Promise.all((listeners.get(type) || []).map((handler) => handler(baked)));
		},
		appendChild(child) {
			element.children.push(child);
			if (element.tagName === "SELECT" && child.tagName === "OPTION") element.options.push(child);
			return child;
		},
		replaceChildren(...children) {
			element.children = children;
			element.options = children.filter((child) => child && child.tagName === "OPTION");
		},
		setAttribute(name, value) { element[name] = String(value); },
		getAttribute(name) { return element[name] === undefined ? null : String(element[name]); },
		focus() {},
		getBoundingClientRect() { return { height: 0, width: 0, top: 0, left: 0 }; },
	};
	return element;
}

/**
 * Loads app.js into a fresh context.
 * @param {object} options
 * @param {string} [options.token] Value for window.__DSH_DESKTOP_TOKEN__ (undefined = plain browser).
 * @param {boolean} [options.native] Simulate the WKWebView bridge (window.webkit.messageHandlers).
 * @param {string[]} [options.languages] navigator.languages.
 * @param {(call: object) => Promise<object>|object} [options.respond] Fetch responder.
 */
function createHarness(options = {}) {
	const fetchCalls = [];
	const posted = [];
	const timers = [];
	const elements = new Map();
	const panelInputs = [fakeElement("input"), fakeElement("input")];
	panelInputs[0].value = "floating";
	panelInputs[1].value = "desktop";
	const documentElement = fakeElement("html");
	const respond = options.respond || defaultRespond;
	const document = {
		hidden: false,
		title: "",
		documentElement,
		fonts: undefined,
		getElementById(id) {
			if (!elements.has(id)) {
				const markup = MARKUP.get(id);
				const element = fakeElement(markup ? markup.tagName : "div");
				element.hidden = Boolean(markup && markup.hidden);
				elements.set(id, element);
			}
			return elements.get(id);
		},
		getElementsByTagName: () => [],
		getElementsByName: (name) => (name === "panelMode" ? panelInputs : []),
		querySelector: (selector) => (selector === 'input[name="panelMode"]:checked' ? panelInputs.find((input) => input.checked) || null : null),
		querySelectorAll: () => [],
		createElement: (tag) => fakeElement(tag),
		addEventListener: () => {},
	};
	const window = {
		document,
		addEventListener: () => {},
	};
	window.window = window;
	if (options.native) {
		window.webkit = { messageHandlers: { dshDesktop: { postMessage: (message) => posted.push(message) } } };
	}
	if (options.token !== undefined) window.__DSH_DESKTOP_TOKEN__ = options.token;
	const languages = options.languages || ["en-US"];
	const sandbox = {
		window,
		document,
		navigator: { languages, language: languages[0] || "en-US" },
		fetch(path, init = {}) {
			const call = {
				path,
				method: init.method || "GET",
				headers: Object.assign({}, init.headers || {}),
				body: typeof init.body === "string" ? init.body : null,
			};
			fetchCalls.push(call);
			return Promise.resolve(respond(call));
		},
		setTimeout(fn) {
			timers.push(fn);
			return timers.length;
		},
		clearTimeout: () => {},
	};
	vm.runInNewContext(APP_SOURCE, sandbox, { filename: "app.js" });
	return { window, document, elements, panelInputs, fetchCalls, posted, timers };
}

/** Radio-group semantics: checking one mode unchecks the others. */
function selectPanelMode(harness, value) {
	for (const input of harness.panelInputs) input.checked = input.value === value;
}

/** Lets the context's pending promises (and their continuations) run to completion. */
async function settle(turns = 30) {
	for (let index = 0; index < turns; index += 1) await new Promise((resolve) => setImmediate(resolve));
}

function withTimeout(promise, ms = 2000) {
	return Promise.race([
		Promise.resolve(promise),
		new Promise((_, reject) => setTimeout(() => reject(new Error("timed out waiting for the panel")), ms)),
	]);
}

const usageCalls = (harness) => harness.fetchCalls.filter((call) => call.path.startsWith("/api/usage"));

test("every /api/ request carries the injected bearer token", async () => {
	const harness = createHarness({ token: "s3cret-token" });
	await settle();
	assert.deepEqual(harness.fetchCalls.map((call) => call.path), ["/api/settings", "/api/usage?refresh=1"]);
	for (const call of harness.fetchCalls) {
		assert.equal(call.headers.Authorization, "Bearer s3cret-token");
	}
});

test("no Authorization header without a token or when the token could fold a header", async () => {
	const plain = createHarness();
	await settle();
	assert.equal(plain.fetchCalls.length, 2);
	for (const call of plain.fetchCalls) assert.equal("Authorization" in call.headers, false);

	const folded = createHarness({ token: "abc\r\nX-Injected: 1" });
	await settle();
	assert.equal(folded.fetchCalls.length, 2);
	for (const call of folded.fetchCalls) assert.equal("Authorization" in call.headers, false);

	const blank = createHarness({ token: "   " });
	await settle();
	for (const call of blank.fetchCalls) assert.equal("Authorization" in call.headers, false);
});

test("401 stops polling and shows the bilingual unauthorized notice without a retry button", async () => {
	const harness = createHarness({
		token: "expired",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : unauthorized()),
	});
	await settle();
	assert.equal(usageCalls(harness).length, 1);
	assert.equal(harness.elements.get("status-line").textContent, UNAUTHORIZED_EN);
	assert.equal(harness.elements.get("status-line").title, UNAUTHORIZED_EN);
	assert.match(harness.elements.get("status-dot").className, /\bis-err\b/);
	assert.equal(harness.timers.length, 0, "no poll may be scheduled after a rejected token");
	const [box] = harness.elements.get("providers").children;
	assert.ok(box, "error state rendered");
	assert.equal(box.children[1].textContent, UNAUTHORIZED_EN);
	assert.deepEqual(box.children.map((child) => child.tagName), ["H2", "P"]);

	// Only an explicit user action tries again, and that request is still rejected.
	await withTimeout(harness.window.dshRefresh(true));
	await settle();
	assert.equal(usageCalls(harness).length, 2);
	assert.equal(usageCalls(harness)[1].headers.Authorization, "Bearer expired");
	assert.equal(harness.elements.get("status-line").textContent, UNAUTHORIZED_EN);
	assert.equal(harness.timers.length, 0);
});

test("the unauthorized notice follows the browser language", async () => {
	const harness = createHarness({
		token: "expired",
		languages: ["zh-CN", "en"],
		respond: (call) => (call.path === "/api/settings" ? unauthorized() : unauthorized()),
	});
	await settle();
	assert.equal(harness.elements.get("status-line").textContent, UNAUTHORIZED_ZH);
});

test("a forced refresh during a background poll is queued, not swallowed", async () => {
	let usageSeen = 0;
	let releasePoll = null;
	const harness = createHarness({
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsPayload();
			if (call.path.startsWith("/api/usage")) {
				usageSeen += 1;
				// Call 3 is the unforced manual read held below; the boot read and
				// the scheduled poll (both forced) answer immediately.
				if (usageSeen === 3) return new Promise((resolve) => { releasePoll = () => resolve(ok(usagePayload())); });
				return ok(usagePayload());
			}
			return ok(usagePayload());
		},
	});
	await settle();
	assert.deepEqual(harness.fetchCalls.map((call) => call.path), ["/api/settings", "/api/usage?refresh=1"]);
	assert.equal(harness.timers.length, 1, "boot schedules exactly one poll");

	harness.timers[0]();
	await settle();
	assert.deepEqual(usageCalls(harness).map((call) => call.path), ["/api/usage?refresh=1", "/api/usage?refresh=1"],
		"the scheduled poll is forced so a cached answer cannot pin the panel");

	// A scheduled poll is itself forced, so a manual forced refresh may simply join
	// it; the queue only engages behind an unforced in-flight read.
	const slow = harness.window.dshRefresh(false);
	await settle();
	assert.equal(usageCalls(harness).length, 3);

	const forced = harness.window.dshRefresh(true);
	await settle();
	assert.equal(usageCalls(harness).length, 3, "the forced request waits for the in-flight read");
	assert.match(harness.elements.get("status-dot").className, /\bis-load\b/);

	assert.equal(typeof releasePoll, "function");
	const timersBefore = harness.timers.length;
	releasePoll();
	await withTimeout(forced);
	await settle();
	assert.deepEqual(usageCalls(harness).map((call) => call.path),
		["/api/usage?refresh=1", "/api/usage?refresh=1", "/api/usage", "/api/usage?refresh=1"]);
	assert.equal(harness.elements.get("status-line").textContent.indexOf(UNAUTHORIZED_EN), -1);
	assert.ok(harness.timers.length > timersBefore, "polling resumes after the forced refresh");
});

test("a second forced refresh while one is queued reuses the queued request", async () => {
	let usageSeen = 0;
	let releasePoll = null;
	const harness = createHarness({
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsPayload();
			if (call.path.startsWith("/api/usage")) {
				usageSeen += 1;
				if (usageSeen === 2) return new Promise((resolve) => { releasePoll = () => resolve(ok(usagePayload())); });
				return ok(usagePayload());
			}
			return ok(usagePayload());
		},
	});
	await settle();
	const slow = harness.window.dshRefresh(false);
	await settle();
	assert.equal(usageCalls(harness).length, 2, "the unforced read is in flight");
	const first = harness.window.dshRefresh(true);
	const second = harness.window.dshRefresh(true);
	await settle();
	assert.equal(usageCalls(harness).length, 2, "both forced requests wait for the in-flight read");
	assert.equal(typeof releasePoll, "function");
	releasePoll();
	await withTimeout(Promise.all([first, second]));
	await settle();
	assert.equal(usageCalls(harness).length, 3);
	assert.deepEqual(usageCalls(harness).map((call) => call.path),
		["/api/usage?refresh=1", "/api/usage", "/api/usage?refresh=1"],
		"only one queued fetch ran for both callers");
});

test("persisted display preferences are normalised before reaching the native shell or the form", async () => {
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => (call.path === "/api/settings"
			? settingsPayload({ panelMode: "desktop; rm -rf /", locale: "xx; rm -rf /", providerOrder: ["evil-provider", "opencode-go"] })
			: ok(usagePayload())),
	});
	await settle();
	const modes = harness.posted.filter((message) => message.type === "panel-mode").map((message) => message.mode);
	assert.deepEqual(modes, ["floating"]);
	assert.ok(!harness.posted.some((message) => JSON.stringify(message).includes("rm -rf")));
	assert.equal(harness.panelInputs[0].checked, true);
	assert.equal(harness.panelInputs[1].checked, false);
	assert.equal(harness.elements.get("locale-select").value, "auto");

	const desktop = createHarness({
		native: true,
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload({ panelMode: "desktop", locale: "zh" }) : ok(usagePayload())),
	});
	await settle();
	assert.deepEqual(desktop.posted.filter((message) => message.type === "panel-mode").map((message) => message.mode), ["desktop"]);
	assert.equal(desktop.panelInputs[1].checked, true);
	assert.equal(desktop.elements.get("locale-select").value, "zh");
});

test("saving settings posts a normalised patch with the token and the desktop header", async () => {
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => (call.path === "/api/settings" && call.method === "POST"
			? settingsPayload({ panelMode: "desktop" })
			: defaultRespond(call)),
	});
	await settle();
	assert.equal(harness.elements.get("settings").hidden, true);
	selectPanelMode(harness, "desktop");
	harness.elements.get("locale-select").value = "zh";
	await harness.elements.get("settings-form").dispatch("submit");
	await settle();
	const post = harness.fetchCalls.find((call) => call.method === "POST");
	assert.ok(post, "settings POST sent");
	assert.equal(post.path, "/api/settings");
	assert.equal(post.headers.Authorization, "Bearer abc");
	assert.equal(post.headers["X-DSH-Desktop"], "1");
	assert.equal(post.headers["Content-Type"], "application/json");
	const patch = JSON.parse(post.body);
	assert.equal(patch.panelMode, "desktop");
	assert.equal(patch.locale, "zh");
	assert.equal(patch.refreshMs, 60000);
	assert.equal(patch.cacheMs, 30000);
	assert.equal("apiKey" in patch, false);
	assert.deepEqual(harness.posted.filter((message) => message.type === "panel-mode").map((message) => message.mode), ["floating", "desktop"]);
});

test("a source fallback marks built-in delivery, not cached data", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "opencode-go",
		status: "ok",
		windows: [],
		fallback: { from: "opencode-go", reason: "unavailable", message: "usage service down" },
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	assert.match(harness.elements.get("status-dot").className, /\bis-ok\b/);
	assert.equal(harness.elements.get("status-line").textContent, "All 1 providers are up to date");
	assert.equal(harness.elements.get("stale-badge").hidden, true);
	const chips = providerChips(harness);
	assert.deepEqual(chips, [], "no cached chip on a healthy provider that fell back to built-in");
});

test("served-stale data keeps the cached state and the data's own timestamp", async () => {
	const payload = usagePayload();
	payload.servedStale = true;
	payload.providers[0].servedStale = true;
	payload.dataFetchedAt = "2026-12-04T09:30:00.000Z";
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	assert.match(harness.elements.get("status-dot").className, /\bis-warn\b/);
	assert.equal(harness.elements.get("status-line").textContent, "Showing cached results");
	assert.equal(harness.elements.get("stale-badge").hidden, false);
	assert.deepEqual(providerChips(harness), ["provider-chip is-stale:Cached"]);
	const expected = "Updated " + new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" })
		.format(new Date("2026-12-04T09:30:00.000Z"));
	assert.equal(harness.elements.get("updated").textContent, expected,
		"the stamp shows when the numbers were read, not when the poll ran");
});

test("a GLM card lists available reset cards with their expiries", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "glm",
		status: "ok",
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10 }],
		meta: {
			resetCards: {
				fiveHour: [
					{ recordId: 2, grantType: "DIRECT", expireTime: "2026-12-10 10:00:00" },
					{ recordId: 3, grantType: "DIRECT", expireTime: "2026-12-20 10:00:00" },
				],
				week: [{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-01-03 23:59:59" }],
			},
		},
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = harness.elements.get("providers").children.find((child) => child.className === "provider provider-glm");
	assert.ok(card, "the GLM card rendered");
	const line = card.children.find((child) => child.className === "provider-resets");
	assert.ok(line, "available reset cards render as their own line");
	assert.equal(line.textContent, "Reset cards 5h card ×2 · Weekly card ×1 · expires 2026-12-10");
	assert.deepEqual(line.title.split("\n"), [
		"GLM reset cards (available)",
		"5h card · DIRECT · 2026-12-10 10:00:00 (UTC+8)",
		"5h card · DIRECT · 2026-12-20 10:00:00 (UTC+8)",
		"Weekly card · GLOBAL · 2027-01-03 23:59:59 (UTC+8)",
		"Using one restores that allowance in full and restarts its period; only cards available now are listed.",
	]);
});

test("providers without available reset cards render no reset line", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "glm",
		status: "ok",
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10 }],
		meta: { resetCards: { fiveHour: [], week: [{ recordId: 1, grantType: "GLOBAL", available: false }] } },
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = harness.elements.get("providers").children.find((child) => child.className === "provider provider-glm");
	assert.ok(card);
	assert.equal(card.children.some((child) => child.className === "provider-resets"), false);
});

/** Chip nodes across every rendered provider card, as "class:text". */
function providerChips(harness) {
	return harness.elements.get("providers").children
		.filter((card) => String(card.className).indexOf("provider ") === 0)
		.flatMap((card) => card.children.filter((child) => String(child.className).indexOf("provider-head") >= 0))
		.flatMap((head) => head.children.filter((child) => String(child.className).indexOf("provider-chip") >= 0))
		.map((chip) => chip.className + ":" + chip.textContent);
}

test("desktop/ui/app.js is a fresh concatenation of desktop/ui/app-parts/*.js", () => {
	// app.js is generated: a banner plus the ordered fragments from the manifest.
	// It is committed and copied into the .app bundle, so the shipped script can go
	// stale the moment a part is edited without a rebuild.
	const partsDir = join(HERE, "..", "desktop", "ui", "app-parts");
	const listed = new Set(parts);
	const stray = readdirSync(partsDir)
		.filter((name) => name.endsWith(".js") && !listed.has(name))
		.sort();
	assert.deepEqual(stray, [], "desktop/ui/app-parts holds fragments missing from desktop/ui/app-parts/index.mjs — add them to the manifest or delete them");
	const fresh = banner.join("\n") + parts.map((name) => readFileSync(join(partsDir, name), "utf8")).join("");
	assert.equal(APP_SOURCE, fresh, "desktop/ui/app.js is stale — run npm run build:desktop-ui and commit the result");
});

test("desktop/ui/style.css is a fresh concatenation of desktop/ui/style-parts/*.css", () => {
	// style.css is generated the same way: a banner plus the ordered fragments from
	// the manifest. It is committed and copied into the .app bundle, and a fragment
	// edited without a rebuild would ship a stale stylesheet.
	const partsDir = join(HERE, "..", "desktop", "ui", "style-parts");
	const listed = new Set(styleParts);
	const stray = readdirSync(partsDir)
		.filter((name) => name.endsWith(".css") && !listed.has(name))
		.sort();
	assert.deepEqual(stray, [], "desktop/ui/style-parts holds fragments missing from desktop/ui/style-parts/index.mjs — add them to the manifest or delete them");
	const fresh = styleBanner.join("\n") + styleParts.map((name) => readFileSync(join(partsDir, name), "utf8")).join("");
	assert.equal(STYLE_SOURCE, fresh, "desktop/ui/style.css is stale — run npm run build:desktop-ui and commit the result");
});
