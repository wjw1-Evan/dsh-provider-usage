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
const UNAUTHORIZED_EN = "Unauthorized: open this page inside the DSH Quota desktop app";
const UNAUTHORIZED_ZH = "未授权：请在 DSH 额度 桌面应用中打开此页面";

const ok = (payload) => ({ ok: true, status: 200, json: async () => payload });
const unauthorized = () => ({ ok: false, status: 401, json: async () => ({ error: "unauthorized" }) });
const usagePayload = () => ({
	enabled: ["opencode-go"],
	providers: [{ id: "opencode-go", status: "ok", windows: [] }],
	fetchedAt: "2026-12-04T10:00:00.000Z",
});
const settingsPayload = (config = {}, credentials = {}) => ok({
	file: "/Users/example/.dsh-provider-usage/desktop.json",
	config: { panelMode: "floating", locale: "en", refreshMs: 60000, cacheMs: 30000, providerOrder: ["opencode-go"], ...config },
	credentials,
});
const settingsWithApp = (config = {}) => ok({
	file: "/Users/example/.dsh-provider-usage/desktop.json",
	config: { panelMode: "floating", locale: "en", refreshMs: 60000, cacheMs: 30000, providerOrder: ["opencode-go"], ...config },
	app: { version: "0.17.0", installed: true, path: "/Users/example/Applications/DSH Provider Usage.app", platform: "darwin" },
});
const updatePayload = () => ({
	current: "0.17.0",
	latest: "0.18.0",
	available: true,
	checkedAt: "2026-12-06T10:00:00.000Z",
	error: null,
	canApply: true,
	reason: null,
	job: null,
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
		removeAttribute(name) { delete element[name]; },
		focus() {},
		getBoundingClientRect() {
			const height = Number.isFinite(element.rectHeight) ? element.rectHeight : 0;
			return { height, width: 0, top: 0, left: 0 };
		},
	};
	return element;
}

/**
 * Loads app.js into a fresh context.
 * @param {object} options
 * @param {string} [options.token] Value for window.__DSH_DESKTOP_TOKEN__ (undefined = plain browser).
 * @param {boolean} [options.native] Simulate the WKWebView bridge (window.webkit.messageHandlers).
 * @param {string[]} [options.languages] navigator.languages.
 * @param {number} [options.now] Fixed clock for the page's Date.now().
 * @param {(call: object) => Promise<object>|object} [options.respond] Fetch responder.
 */
function createHarness(options = {}) {
	const fetchCalls = [];
	const posted = [];
	const timers = [];
	// setInterval callbacks (the peak ticker, the periodic update check). Kept
	// apart from `timers` so a test that counts scheduled polls is unaffected.
	const intervals = [];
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
		setInterval(fn) {
			intervals.push(fn);
			return intervals.length;
		},
		clearInterval: () => {},
	};
	if (options.storage !== undefined) sandbox.localStorage = options.storage;
	if (options.now !== undefined) {
		sandbox.Date = class extends Date {
			static now() { return options.now; }
		};
	}
	vm.runInNewContext(APP_SOURCE, sandbox, { filename: "app.js" });
	return { window, document, elements, panelInputs, fetchCalls, posted, timers, intervals };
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

/** Depth-first search for a node whose className contains `className`. */
function findByClass(node, className) {
	if (!node || !node.children) return null;
	for (const child of node.children) {
		if (child && typeof child.className === "string" && child.className.split(/\s+/).includes(className)) return child;
		const nested = findByClass(child, className);
		if (nested) return nested;
	}
	return null;
}

/** The rendered provider card for `id`, or undefined. */
function providerCard(harness, id) {
	return harness.elements.get("providers").children.find((child) => child.className === "provider provider-" + id);
}

function headerPart(harness, id, className) {
	const card = providerCard(harness, id);
	return card ? findByClass(card, className) : null;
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
				// the scheduled poll answer immediately.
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
	assert.deepEqual(usageCalls(harness).map((call) => call.path), ["/api/usage?refresh=1", "/api/usage"],
		"the scheduled poll reuses the cache window like the refresh setting says");

	// A manual unforced refresh is held below; a forced one queues behind it.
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
		["/api/usage?refresh=1", "/api/usage", "/api/usage", "/api/usage?refresh=1"]);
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

test("one account editor creates and removes a default key without displaying its value", async () => {
	const credentials = { glm: { configured: true, source: "env", ref: "ZAI_API_KEY" },
		minimax: { configured: true, source: "override", ref: "MINIMAX_CN_API_KEY" } };
	const harness = createHarness({ token: "abc", respond: call => {
		if (call.path === "/api/settings") return settingsPayload({}, credentials);
		if (call.path === "/api/credentials") {
			const change = JSON.parse(call.body);
			return settingsPayload({accountAliases: { "opencode-go": change.alias }}, {
				...credentials, [change.provider]: { configured: change.action !== "delete", source: "keychain" }
			});
		}
		return defaultRespond(call);
	} });
	await settle();
	const field = id => harness.elements.get("extra-" + id);
	const list = field("list");
	assert.equal(list.children.length, 2);
	assert.match(list.children[0].children[0].children[0].textContent, /ZAI_API_KEY/);
	assert.match(list.children[1].children[0].children[0].textContent, /desktop.json/);
	assert.match(INDEX_SOURCE, /type="password" id="extra-key"/);
	field("vendor").value = "OPENCODE_GO";
	field("alias").value = "work";
	field("key").value = "sk-test-secret";
	await field("save").dispatch("click");
	await settle();
	const post = harness.fetchCalls.find(call => call.path === "/api/credentials");
	assert.equal(post.headers.Authorization, "Bearer abc");
	assert.equal(post.headers["X-DSH-Desktop"], "1");
	assert.equal(JSON.parse(post.body).provider, "opencode-go");
	assert.equal(field("key").value, "");
	assert.match(list.children[0].children[0].textContent, /OpenCode GO · WORK/);
	assert.equal(list.children[0].children[0].children[0].textContent, "Saved in macOS Keychain.");
	const clear = list.children[0].children[3];
	await clear.dispatch("click");
	assert.equal(list.children.length, 3);
	await clear.dispatch("click");
	await settle();
	assert.equal(list.children.length, 2);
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
	const line = findByClass(card, "provider-resets");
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
	assert.equal(findByClass(card, "provider-resets"), null);
});

test("the reset-card line names the waiting card, the day's uses and the rule", async () => {
	const MINUTE = 60000;
	const now = Date.parse("2027-01-03T12:00:00.000Z");
	const NOTE = "Using one restores that allowance in full and restarts its period; only cards available now are listed.";
	const cards = {
		fiveHour: [{ recordId: 7, grantType: "DIRECT", expireTime: "2027-01-03 20:04:20" }],
		week: [{ recordId: 16, grantType: "GLOBAL", expireTime: "2027-02-01 23:59:59" }],
	};
	const waiting = {
		enabled: true,
		before: "5m",
		next: { kind: "five-hour", recordId: 7, expireTime: "2027-01-03 20:04:20", expireAt: now + 4 * MINUTE + 20000 },
		used: { count: 2, last: { at: now - 60 * MINUTE, kind: "week" } },
		error: null,
	};
	/** Render the GLM card's reset line: its visible text plus tooltip lines. */
	const panel = async (auto, options = {}) => {
		const payload = {
			...usagePayload(),
			enabled: ["glm"],
			providers: [{
				id: "glm",
				status: "ok",
				windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 10 }],
				meta: { resetCards: { ...(options.inventory || cards), auto } },
			}],
		};
		const harness = createHarness({
			token: "abc",
			now,
			respond: (call) => (call.path === "/api/settings" ? settingsPayload({ locale: options.locale }) : ok(payload)),
		});
		await settle();
		const line = findByClass(providerCard(harness, "glm"), "provider-resets");
		return line ? { text: line.textContent, tip: line.title.split("\n") } : null;
	};

	// A card inside its lead: its countdown stands where the expiry date was.
	const due = await panel(waiting);
	assert.equal(due.text, "Reset cards 5h card ×1 · Weekly card ×1 · auto-use in 4m · 2 used automatically");
	assert.deepEqual(due.tip.slice(0, 4), [
		"GLM reset cards (available)",
		"5h card · DIRECT · 2027-01-03 20:04:20 (UTC+8) · will be used automatically",
		"Weekly card · GLOBAL · 2027-02-01 23:59:59 (UTC+8)",
		"The card that expires first is used automatically 5 minutes before it expires.",
	], "the waiting card is the marked one and the rule names the lead");
	assert.match(due.tip[4], /^Weekly card used automatically at .+\.$/, "the last use is dated");
	assert.equal(due.tip[5], NOTE);
	assert.equal(due.tip.length, 6);

	// The same line in Chinese: the lead reads as a bare duration.
	const zh = await panel(waiting, { locale: "zh" });
	assert.equal(zh.text, "重置卡 5 小时卡 ×1 · 周卡 ×1 · 4分后自动使用 · 已自动用 2 张");
	assert.equal(zh.tip[1], "5 小时卡 · DIRECT · 2027-01-03 20:04:20（UTC+8） · 将自动使用");
	assert.equal(zh.tip[3], "将在到期前 5 分钟自动使用最早到期的一张。");

	// The last minute is still a card about to be spent, never "resets soon".
	const lastMinute = await panel({
		...waiting,
		next: { kind: "five-hour", recordId: 7, expireTime: "2027-01-03 20:00:10", expireAt: now + 10000 },
		used: null,
	});
	assert.equal(lastMinute.text, "Reset cards 5h card ×1 · Weekly card ×1 · auto-use in 1m");

	// Switched off: the expiry date returns and the tooltip says why.
	const off = await panel({ enabled: false, before: "5m", next: null, used: null, error: null });
	assert.equal(off.text, "Reset cards 5h card ×1 · Weekly card ×1 · expires 2027-01-03");
	assert.equal(off.tip[3], "Automatic use is off; turn it on in Settings.");

	// The inventory is gone but a card was spent today: the line stays to say so.
	const spent = await panel({
		enabled: true,
		before: "5m",
		next: null,
		used: { count: 1, last: { at: now - MINUTE, kind: "five-hour" } },
		error: null,
	}, { inventory: { fiveHour: [], week: [] } });
	assert.equal(spent.text, "Reset cards 1 used automatically");
	assert.equal(spent.tip.length, 4, "title, rule, last use, note");

	// A failure is reported with its reason — on the line itself, not only in
	// the tooltip; a lead this build does not know is not printed as its raw key.
	const failing = await panel({ enabled: true, before: "3d", next: null, used: null, error: { at: now - MINUTE, message: "boom" } });
	assert.equal(failing.text, "Reset cards 5h card ×1 · Weekly card ×1 · expires 2027-01-03 · automatic use failed");
	assert.match(failing.tip[3], /^.+: automatic use failed: boom$/);
	assert.doesNotMatch(failing.tip.join("\n"), /3d/);

	// The inventory is gone and no card was used: the failure alone keeps the
	// line, so a card that expired unsung is still reported.
	const lost = await panel({ enabled: true, before: "5m", next: null, used: null, error: { at: now - MINUTE, message: "boom" } }, { inventory: { fiveHour: [], week: [] } });
	assert.equal(lost.text, "Reset cards automatic use failed");
	assert.equal(lost.tip.length, 4, "title, rule, failure, note");
});

test("the settings carry the reset-card switch and its lead", async () => {
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: call => {
			const credentials = { glm: { configured: true, source: "keychain" } };
			if (call.path === "/api/credentials") return settingsPayload({ glmEnabled: JSON.parse(call.body).enabled }, credentials);
			if (call.path === "/api/settings") return settingsPayload(call.method === "POST"
				? { glmResetAutoUse: false, glmResetAutoUseBefore: "1h" }
				: { glmResetAutoUse: true, glmResetAutoUseBefore: "6h" }, credentials);
			return defaultRespond(call);
		},
	});
	await settle();
	const toggle = harness.elements.get("auto-redeem-toggle");
	const before = harness.elements.get("auto-redeem-before");
	assert.equal(toggle.tagName, "INPUT", "the markup carries the switch");
	assert.equal(before.tagName, "SELECT", "the markup carries the lead select");
	assert.match(INDEX_SOURCE, /<legend data-i18n="settings\.resetCards">/);
	assert.equal(toggle.checked, true, "a saved opt-in is remembered");
	assert.equal(before.value, "6h", "the saved lead is selected");
	assert.deepEqual(before.options.map((option) => option.value), ["5m", "1h", "6h", "24h", "72h"]);
	assert.deepEqual(before.options.map((option) => option.textContent), ["5 minutes", "1 hour", "6 hours", "24 hours", "3 days"]);
	assert.equal(before.disabled, false);

	// The lead only matters while the switch is on and GLM itself is enabled.
	toggle.checked = false;
	await toggle.dispatch("change");
	assert.equal(before.disabled, true, "the lead follows its switch");
	toggle.checked = true;
	await toggle.dispatch("change");
	const glm = harness.elements.get("extra-list").children[0].children[1];
	glm.checked = false;
	await glm.dispatch("change");
	assert.equal(toggle.disabled, true, "a disabled GLM card has nothing to spend with");
	assert.equal(before.disabled, true);
	glm.checked = true;
	await glm.dispatch("change");

	toggle.checked = false;
	before.value = "1h";
	await harness.elements.get("settings-form").dispatch("submit");
	await settle();
	const post = harness.fetchCalls.find((call) => call.path === "/api/settings" && call.method === "POST");
	assert.ok(post, "settings POST sent");
	assert.equal(JSON.parse(post.body).glmResetAutoUse, false);
	assert.equal(JSON.parse(post.body).glmResetAutoUseBefore, "1h");
	assert.equal(toggle.checked, false, "the form follows the saved settings");
	assert.equal(before.value, "1h");

	// A settings file from before the feature, or a lead this build dropped,
	// opens on the defaults instead of an empty select — and saving keeps them.
	const legacy = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload({ glmResetAutoUseBefore: "9d" }) : defaultRespond(call)),
	});
	await settle();
	assert.equal(legacy.elements.get("auto-redeem-toggle").checked, false, "a config without the switch keeps it off");
	assert.equal(legacy.elements.get("auto-redeem-before").value, "5m", "an unknown lead falls back to the default");
	await legacy.elements.get("settings-form").dispatch("submit");
	await settle();
	const saved = JSON.parse(legacy.fetchCalls.find((call) => call.method === "POST").body);
	assert.equal(saved.glmResetAutoUse, false);
	assert.equal(saved.glmResetAutoUseBefore, "5m");

	// A turned-off switch is remembered; the Chinese labels read as durations.
	const off = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload({ locale: "zh", glmResetAutoUse: false }) : defaultRespond(call)),
	});
	await settle();
	assert.equal(off.elements.get("auto-redeem-toggle").checked, false);
	assert.equal(off.elements.get("auto-redeem-before").disabled, true);
	assert.deepEqual(off.elements.get("auto-redeem-before").options.map((option) => option.textContent), ["5 分钟", "1 小时", "6 小时", "24 小时", "3 天"]);
});

/**
 * A page whose only provider is GLM, fed from a mutable `view`: a test moves
 * the page clock through `options.now`, switches the card off with
 * `view.auto = null` and changes the auto-use record between polls.
 */
function glmAutoRedeemPage(view) {
	const options = {
		token: "abc",
		now: view.now,
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok({
			...usagePayload(),
			enabled: view.auto ? ["glm"] : [],
			providers: view.auto ? [{ id: "glm", status: "ok", windows: [], meta: { resetCards: { fiveHour: [], week: [], auto: view.auto } } }] : [],
		})),
	};
	return { harness: createHarness(options), options };
}

test("a reset card spent while the panel is open is announced once", async () => {
	const T0 = Date.parse("2026-12-11T08:00:00.000Z");
	const view = { now: T0, auto: { enabled: true, before: "5m", next: null, used: { count: 1, last: { at: T0 - 3600e3, kind: "week" } }, error: null } };
	const { harness, options } = glmAutoRedeemPage(view);
	await settle();
	const toast = harness.elements.get("toast");
	const bootTimers = harness.timers.length;
	assert.equal(toast.hidden, true, "a card spent before the panel opened is history, not news");

	// The same last use again: still nothing to announce.
	options.now = T0 + 30e3;
	await harness.window.dshRefresh(true);
	await settle();
	assert.equal(toast.hidden, true);
	const pollTimers = harness.timers.length;
	assert.equal(pollTimers, bootTimers + 1, "a quiet poll schedules only the next one");

	// A use after that poll lands on the next one, an hour later (the Mac slept).
	view.auto = { ...view.auto, used: { count: 2, last: { at: T0 + 60e3, kind: "week" } } };
	options.now = T0 + 3600e3;
	await harness.window.dshRefresh(true);
	await settle();
	assert.equal(toast.hidden, false, "the spent card is announced");
	assert.equal(toast.textContent, "Weekly card used automatically");
	assert.equal(harness.timers.length, pollTimers + 2, "the toast schedules its own hide timer");

	options.now = T0 + 3660e3;
	await harness.window.dshRefresh(true);
	await settle();
	assert.equal(harness.timers.length, pollTimers + 3, "the same use is not announced twice");
});

test("a use older than the previous snapshot is not announced", async () => {
	const T0 = Date.parse("2026-12-11T08:00:00.000Z");
	const oldUse = { count: 1, last: { at: T0 - 3600e3, kind: "week" } };
	const view = { now: T0, auto: { enabled: true, before: "5m", next: null, used: null, error: null } };
	const { harness, options } = glmAutoRedeemPage(view);
	await settle();
	const toast = harness.elements.get("toast");
	const poll = async (at) => {
		options.now = at;
		await harness.window.dshRefresh(true);
		await settle();
	};

	// The server answered without the journal; an hour-old use shows up later.
	view.auto = { ...view.auto, used: oldUse };
	await poll(T0 + 60e3);
	assert.equal(toast.hidden, true, "history is not news because it was missing a moment ago");

	// The GLM card is switched off, then back on with the same old use.
	view.auto = null;
	await poll(T0 + 120e3);
	view.auto = { enabled: true, before: "5m", next: null, used: oldUse, error: null };
	await poll(T0 + 180e3);
	assert.equal(toast.hidden, true, "a card that comes back does not announce an old use again");

	// A use since that last poll is news — once.
	view.auto = { ...view.auto, used: { count: 2, last: { at: T0 + 200e3, kind: "fiveHour" } } };
	await poll(T0 + 240e3);
	assert.equal(toast.hidden, false, "a use since the previous poll is announced");
	assert.equal(toast.textContent, "5h card used automatically");
	const announced = harness.timers.length;
	await poll(T0 + 300e3);
	assert.equal(harness.timers.length, announced + 1, "only the next poll is scheduled: no second toast");
});

test("the toast fades out before it is hidden", async () => {
	const T0 = Date.parse("2026-12-11T08:00:00.000Z");
	const view = { now: T0, auto: { enabled: true, before: "5m", next: null, used: { count: 1, last: { at: T0 - 3600e3, kind: "week" } }, error: null } };
	const { harness, options } = glmAutoRedeemPage(view);
	await settle();
	const toast = harness.elements.get("toast");
	const leaving = () => toast.classList.contains("is-leaving");
	const poll = async (at, last) => {
		options.now = at;
		view.auto = { ...view.auto, used: { count: 2, last } };
		await harness.window.dshRefresh(true);
		await settle();
	};

	// A new use goes up at once and stays for its hold.
	await poll(T0 + 90e3, { at: T0 + 60e3, kind: "week" });
	assert.equal(toast.hidden, false);
	assert.equal(leaving(), false);

	// The hold ends: the fade-out starts, and the toast stays up while it plays.
	// The toast's timer is the one scheduled before the next poll.
	const toastTimer = harness.timers.length - 2;
	const scheduled = harness.timers.length;
	harness.timers[toastTimer]();
	assert.equal(leaving(), true, "the fade-out class is on");
	assert.equal(toast.hidden, false, "the toast is still up during the fade");
	assert.equal(harness.timers.length, scheduled + 1, "the fade schedules the hide");

	// A second announcement during the fade keeps the toast up and restarts the hold.
	await poll(T0 + 180e3, { at: T0 + 150e3, kind: "fiveHour" });
	assert.equal(toast.hidden, false);
	assert.equal(leaving(), false, "a fresh toast is not leaving");

	// Let the hold end and the fade finish: hidden again, class cleared.
	harness.timers[harness.timers.length - 2]();
	assert.equal(leaving(), true);
	harness.timers[harness.timers.length - 1]();
	assert.equal(toast.hidden, true, "hidden once the fade has played");
	assert.equal(leaving(), false, "the fade class does not linger for the next toast");
});

/** Chip nodes across every rendered provider card, as "class:text". */
function providerChips(harness) {
	return harness.elements.get("providers").children
		.filter((card) => String(card.className).indexOf("provider ") === 0)
		.flatMap((card) => {
			const head = findByClass(card, "provider-head");
			return head ? head.children.filter((child) => String(child.className).indexOf("provider-chip") >= 0) : [];
		})
		.map((chip) => chip.className + ":" + chip.textContent);
}

test("a credit window row carries its used/cap pair, projection and exceeded chip", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "command-code",
		status: "ok",
		windows: [
			{ key: "five-hour", labelKey: "window.five-hour", percent: 0, used: 0, cap: 14, unit: "credits" },
			{ key: "weekly", labelKey: "window.weekly", percent: 79.3, used: 27.7, cap: 35, unit: "credits", status: "exceeded" },
			{ key: "monthly", labelKey: "window.monthly", percent: 39.6, tokensUsed: 1100000000 },
		],
		meta: {
			projection: { runsOutInDays: 12.5 },
			monthly: { remaining: 20.4, cap: 35 },
			totals: { requests: 1200, successRate: 99.1, tokensIn: 800, tokensOut: 200 },
			period: { start: "2026-12-01T00:00:00.000Z", end: "2027-01-01T00:00:00.000Z" },
		},
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = providerCard(harness, "command-code");
	assert.ok(card, "the card rendered");
	const windows = findByClass(card, "provider-windows");
	assert.ok(windows);
	const rows = windows.children;
	assert.equal(rows.length, 3);

	const firstLabel = findByClass(rows[0], "window-label");
	assert.equal(findByClass(firstLabel, "window-label-name").textContent, "5-hour window");
	assert.equal(findByClass(firstLabel, "window-metric").textContent, "0 / 14");

	const weeklyMetric = findByClass(rows[1], "window-metric");
	assert.equal(weeklyMetric.textContent, "27.7 / 35");
	assert.match(weeklyMetric.title, /Plan credits/);

	const weeklyStatus = findByClass(rows[1], "window-status");
	assert.ok(weeklyStatus);
	assert.equal(weeklyStatus.textContent, "exceeded");

	const monthlyLabel = findByClass(rows[2], "window-label");
	assert.equal(findByClass(monthlyLabel, "window-metric"), null, "the token total is not a row metric");
	assert.match(findByClass(monthlyLabel, "window-projection").textContent, /runs out ~/);

	const tokenLine = findByClass(card, "provider-token-stats");
	assert.ok(tokenLine, "the monthly token total is a bottom summary line");
	assert.equal(tokenLine.textContent, "Token: 1.1B");
	const tokenTip = tokenLine.title;
	assert.match(tokenTip, /Token usage: 1.1B/);
	assert.match(tokenTip, /800 in · 200 out/);
	assert.match(tokenTip, /Plan credits left 20.4 \/ 35/);
	assert.match(tokenTip, /1.2K requests/);
	assert.match(tokenTip, /2026-12-01 → 2027-01-01/);
});

test("the provider header carries the primary percentage and a toned balance badge", async () => {
	const payload = usagePayload();
	payload.enabled = ["deepseek", "opencode-go", "command-code", "glm"];
	payload.providers = [
		{
			id: "deepseek",
			status: "ok",
			windows: [],
			balance: { amount: 123.45, currency: "CNY", labelKey: "balance.deepseek", source: "api:user/balance", details: { toppedUp: 113.45, granted: 10 } },
		},
		{
			id: "opencode-go",
			status: "ok",
			windows: [{ key: "monthly", percent: 32.1 }],
			balance: { amount: 0.47, currency: "USD", labelKey: "balance.zen", source: "console", details: { canPurchaseCredits: true } },
		},
		{
			id: "command-code",
			status: "ok",
			windows: [{ key: "monthly", percent: 39.6 }],
			balance: { amount: 5.11, currency: "USD", labelKey: "balance.extra", source: "credits", details: { purchased: 4, free: 1.11 } },
		},
		{
			id: "glm",
			status: "ok",
			windows: [{ key: "five-hour", percent: 0 }],
			balance: { amount: 5, currency: "USD", labelKey: "balance.generic", source: "test" },
		},
	];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	assert.equal(findByClass(providerCard(harness, "opencode-go"), "provider-pct").textContent, "32.1%");
	assert.equal(findByClass(providerCard(harness, "command-code"), "provider-pct").textContent, "39.6%");
	assert.equal(findByClass(providerCard(harness, "glm"), "provider-pct").textContent, "0%");

	// DeepSeek has no windows: no em-dash percentage, and the wallet split
	// stands where the window rows would be.
	const wallet = providerCard(harness, "deepseek");
	assert.equal(findByClass(wallet, "provider-pct"), null);
	const walletBadge = findByClass(wallet, "provider-balance");
	assert.equal(walletBadge.textContent, "¥123.45");
	assert.match(walletBadge.title, /Account balance ¥123\.45/);
	assert.match(walletBadge.title, /Topped up ¥113\.45 · Granted ¥10\.00/);
	assert.equal(findByClass(wallet, "provider-meta").textContent, "Topped up ¥113.45 · Granted ¥10.00");

	const critical = findByClass(providerCard(harness, "opencode-go"), "provider-balance");
	assert.equal(critical.textContent, "$0.47");
	assert.match(critical.className, /is-critical/);
	// A low balance the console says can be topped up links straight to it.
	assert.equal(critical.tagName, "A");
	assert.equal(critical.href, "https://opencode.ai/console");
	assert.equal(critical.title, "Open the OpenCode Console to top up");
	const healthy = findByClass(providerCard(harness, "command-code"), "provider-balance");
	assert.equal(healthy.textContent, "$5.11");
	assert.doesNotMatch(healthy.className, /is-critical|is-low/);
	assert.match(healthy.title, /purchased \$4\.00 \+ free \$1\.11/);
	const low = findByClass(providerCard(harness, "glm"), "provider-balance");
	assert.match(low.className, /is-low/);
});

test("the balance tone follows the saved thresholds", async () => {
	const payload = usagePayload();
	payload.providers = [
		{ id: "command-code", status: "ok", windows: [], balance: { amount: 8, currency: "USD", labelKey: "balance.extra", source: "test" } },
		{ id: "glm", status: "ok", windows: [], balance: { amount: 2, currency: "USD", labelKey: "balance.generic", source: "test" } }
	];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings"
			? settingsPayload({ lowBalanceWarn: 10, lowBalanceCritical: 3 })
			: ok(payload))
	});
	await settle();
	// 8 would be healthy under the default 5/1; the saved 10 makes it amber.
	assert.match(findByClass(providerCard(harness, "command-code"), "provider-balance").className, /is-low/);
	assert.match(findByClass(providerCard(harness, "glm"), "provider-balance").className, /is-critical/);
});

test("the balance badge shares the second line with plan and account", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "opencode-go",
		status: "ok",
		plan: "pro",
		account: { name: "Evan" },
		windows: [{ key: "monthly", percent: 32.1 }],
		balance: { amount: 0.47, currency: "USD", source: "console" },
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = providerCard(harness, "opencode-go");
	const sub = findByClass(card, "provider-sub");
	assert.ok(sub, "the second line exists");
	assert.equal(sub.children[0].className, "provider-meta", "plan/account come first");
	assert.equal(findByClass(sub, "provider-balance").textContent, "$0.47");
	assert.equal(findByClass(findByClass(card, "provider-head"), "provider-balance"), null, "the title row keeps only the primary percentage");
	assert.match(STYLE_SOURCE, /\.provider-pct\s*\{[^}]*text-align:\s*right/s, "the header percentage ends on the same edge as window percentages");
	assert.match(STYLE_SOURCE, /\.window-value b\s*\{[^}]*text-align:\s*right/s);
});

test("the logo spans both text lines and still collapses the card", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "command-code",
		status: "ok",
		plan: "GOAT",
		account: { name: "Evan" },
		windows: [{ key: "monthly", percent: 20 }],
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = providerCard(harness, "command-code");
	const top = findByClass(card, "provider-top");
	const head = findByClass(card, "provider-head");
	const badge = findByClass(top, "provider-badge");
	assert.ok(badge, "the logo is a direct child of the header grid");
	assert.equal(findByClass(head, "provider-badge"), null, "the logo stays outside the header button");
	assert.ok(findByClass(card, "provider-meta"), "the plan/account line is still present");
	assert.match(STYLE_SOURCE, /\.provider-badge\s*\{[^}]*grid-row:\s*1 \/ span 2/s, "the logo spans the name and key rows");
	await badge.dispatch("click");
	assert.equal(card.classList.contains("is-collapsed"), true);
	assert.equal(head.getAttribute("aria-expanded"), "false");
});

test("the header follows the most constrained window, not a just-reset one", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "glm",
		status: "ok",
		windows: [
			{ key: "five-hour", labelKey: "window.five-hour", percent: 0, used: 0, cap: 12000, unit: "credits" },
			{ key: "weekly", labelKey: "window.weekly", percent: 100, used: 60012, cap: 60000, unit: "credits", status: "exceeded" },
		],
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = providerCard(harness, "glm");
	// The weekly window is what blocks the account; showing the fresh 0% 5-hour
	// window in the header made "0% + exceeded" look like a calculation bug.
	assert.equal(findByClass(card, "provider-pct").textContent, "100%");
	assert.equal(findByClass(card, "provider-chip").textContent, "Exceeded");
	const weekly = findByClass(card, "provider-windows").children[1];
	assert.equal(findByClass(weekly, "window-status").textContent, "exceeded");
});

test("the countdown sits before the percentage on one right-hand line", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "command-code",
		status: "ok",
		windows: [
			{ key: "five-hour", labelKey: "window.five-hour", percent: 0, used: 0, cap: 14, unit: "credits" },
			{ key: "weekly", labelKey: "window.weekly", percent: 50, used: 7, cap: 14, unit: "credits", resetsAt: new Date(Date.now() + 3600e3).toISOString() },
		],
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const rows = findByClass(providerCard(harness, "command-code"), "provider-windows").children;
	assert.equal(rows.length, 2);
	// The countdown and percentage share the right column; the countdown comes
	// first, so the time no longer needs a separate line below the bars.
	for (const row of rows) {
		assert.equal(findByClass(row, "window-meta"), null, "the old bars+time wrapper is gone");
		assert.ok(row.children.some((child) => child.className === "window-bars"), "bars are a direct row child");
		const value = findByClass(row, "window-value");
		assert.ok(value);
		assert.equal(value.children[0].className, "window-reset", "time comes first");
		assert.equal(value.children[1].tagName, "B", "percentage follows the time");
	}
	const empty = findByClass(rows[0], "window-reset");
	assert.ok(empty, "the empty countdown span is still rendered");
	assert.equal(empty.textContent, "");
	const filled = findByClass(rows[1], "window-reset");
	assert.ok(filled);
	assert.notEqual(filled.textContent, "");
	assert.match(STYLE_SOURCE, /\.window-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto/s);
	assert.match(STYLE_SOURCE, /\.window-value\s*\{[^}]*grid-column:\s*2/s);
	assert.match(STYLE_SOURCE, /\.window-value\s*\{[^}]*justify-content:\s*flex-end/s);
	assert.match(STYLE_SOURCE, /\.window-bars\s*\{[^}]*grid-column:\s*1 \/ -1/s);
	assert.doesNotMatch(STYLE_SOURCE, /\.window-reset\s*\{[^}]*grid-column/s);
	assert.doesNotMatch(STYLE_SOURCE, /\.window-meta\s*\{/);
});


test("manual resize reports the natural content height for the native cap", async () => {
	const harness = createHarness({ native: true, token: "abc" });
	await settle();
	const panel = harness.elements.get("panel");

	// Auto mode still drives the window height from the measured content.
	panel.rectHeight = 480;
	await withTimeout(harness.window.dshRefresh(true));
	await settle();
	assert.equal(harness.posted.filter((message) => message.type === "resize").at(-1).height, 480);

	// Once the user has a manual size, a content change only updates the cap;
	// it must not resize the window out from under them.
	harness.window.dshSetManualSize(true);
	panel.rectHeight = 520;
	await withTimeout(harness.window.dshRefresh(true));
	await settle();
	const contentHeights = harness.posted.filter((message) => message.type === "content-height");
	assert.equal(contentHeights.at(-1).height, 520);
	assert.equal(harness.posted.filter((message) => message.type === "resize").at(-1).height, 480);
});

test("OpenCode GO's monthly token total is a bottom summary, like GLM's", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "opencode-go",
		status: "ok",
		windows: [
			{ key: "rolling", labelKey: "window.five-hour", percent: 5 },
			{ key: "weekly", labelKey: "window.weekly", percent: 40 },
			{ key: "monthly", labelKey: "window.monthly", percent: 32, tokensUsed: 7720000000 },
		],
		meta: {
			totals: { tokensIn: 6100000000, tokensOut: 620000000, requests: 4820 },
		},
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = providerCard(harness, "opencode-go");
	const rows = findByClass(card, "provider-windows").children;
	assert.equal(findByClass(rows[2], "window-metric"), null, "no token metric in the monthly row");
	const line = findByClass(card, "provider-token-stats");
	assert.ok(line, "the token total moved to the card footer");
	assert.equal(line.textContent, "Token: 7.7B");
	assert.match(line.title, /Token usage: 7.7B/);
	assert.match(line.title, /4.8K requests/);
});

test("a GLM card falls back to the seven-day token total without a subscription period", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "glm",
		status: "ok",
		windows: [{ key: "five-hour", percent: 10, resetsAt: "2026-12-06T10:00:00.000Z" }],
		meta: {
			regionKind: "bigmodel",
			region: "https://open.bigmodel.cn",
			usage: {
				rangeDays: 7,
				totalTokens: 8920000000,
				cacheHitRate: 98.5,
				offPeakUsageRate: 77,
				totals: { tokensIn: 7000000000, tokensOut: 920000000, tokensCached: 1000000000 },
				models: [{ model: "GLM-5.3", share: 60 }, { model: "GLM-4.7", share: 40 }],
			},
		},
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const card = providerCard(harness, "glm");
	const stats = findByClass(card, "provider-token-stats");
	assert.ok(stats, "the fallback token line rendered");
	assert.equal(stats.textContent, "Token: 8.9B");
	assert.match(stats.title, /Last 7 days/);
	assert.match(stats.title, /cache hit 98.5%/);
	assert.match(stats.title, /off-peak usage 77%/);
	assert.match(stats.title, /Top models GLM-5.3 60%/);

	const peak = findByClass(card, "provider-peak");
	assert.ok(peak, "the peak footer rendered");
	assert.equal(findByClass(peak, "provider-peak-window").textContent, "Peak hours · Mon–Fri 14:00–18:00 (UTC+8)");
	assert.match(findByClass(peak, "provider-peak-chip").textContent, /^(Peak|Off-peak)$/);
	assert.match(peak.title, /GLM Code Plan/);
	assert.match(peak.title, /UTC\+8/);

	const region = findByClass(card, "provider-meta-part");
	assert.ok(region);
});

test("an OpenCode GO card names the DeepSeek peak windows", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "opencode-go",
		status: "ok",
		windows: [{ key: "rolling", percent: 12 }],
		meta: {},
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const peak = findByClass(providerCard(harness, "opencode-go"), "provider-peak");
	assert.ok(peak, "the peak footer rendered on the Go card");
	assert.equal(findByClass(peak, "provider-peak-window").textContent, "DeepSeek peak · Mon–Fri 09:00–12:00, 14:00–18:00 (UTC+8)");
	assert.match(findByClass(peak, "provider-peak-chip").textContent, /^(Peak|Off-peak)$/);
	assert.match(peak.title, /OpenCode GO/);
	assert.match(peak.title, /twice the off-peak price/);
	assert.match(peak.title, /UTC\+8/);
});

test("a GLM card names the subscription period in its token stats", async () => {
	const payload = usagePayload();
	payload.providers = [{
		id: "glm",
		status: "ok",
		windows: [{ key: "five-hour", percent: 10 }],
		meta: {
			usage: {
				rangeDays: 30,
				rangeStart: "2026-11-25",
				rangeEnd: "2026-12-25",
				totalTokens: 8920000000,
				cacheHitRate: 98.5,
			},
		},
	}];
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)),
	});
	await settle();
	const stats = findByClass(providerCard(harness, "glm"), "provider-token-stats");
	assert.ok(stats, "the token line rendered");
	assert.equal(stats.textContent, "Token: 8.9B");
	assert.match(stats.title, /^Subscription period 2026-11-25 → 2026-12-25/);
	assert.doesNotMatch(stats.title, /Last 7 days/);
});

test("collapsing a provider is remembered for the next panel launch", async () => {
	const map = new Map();
	const storage = {
		getItem: (key) => (map.has(key) ? map.get(key) : null),
		setItem: (key, value) => map.set(key, String(value)),
		removeItem: (key) => map.delete(key),
	};
	const payload = usagePayload();
	payload.providers = [{ id: "command-code", status: "ok", windows: [{ key: "monthly", percent: 20 }] }];
	const respond = (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload));
	const first = createHarness({ token: "abc", storage, respond });
	await settle();
	const card = providerCard(first, "command-code");
	const head = findByClass(card, "provider-head");
	await head.dispatch("click", { target: head });
	assert.equal(card.classList.contains("is-collapsed"), true);
	assert.equal(head.getAttribute("aria-expanded"), "false");
	assert.deepEqual(JSON.parse(map.get("dsh-provider-usage.desktop.collapsed")), ["command-code"]);

	const second = createHarness({ token: "abc", storage, respond });
	await settle();
	const restored = providerCard(second, "command-code");
	assert.equal(restored.classList.contains("is-collapsed"), true);
	assert.equal(findByClass(restored, "provider-head").getAttribute("aria-expanded"), "false");
});

test("a changed balance counts to the new value and floats a signed delta", async () => {
	let usageSeen = 0;
	const provider = (amount) => ({
		id: "command-code",
		status: "ok",
		windows: [{ key: "monthly", percent: 20 }],
		balance: { amount, currency: "USD", labelKey: "balance.extra", source: "credits" },
	});
	const harness = createHarness({
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsPayload();
			usageSeen += 1;
			const payload = usagePayload();
			payload.providers = [provider(usageSeen <= 1 ? 5.11 : 4.85)];
			return ok(payload);
		},
	});
	await settle();
	let card = providerCard(harness, "command-code");
	assert.equal(findByClass(card, "provider-balance").textContent, "$5.11");
	assert.equal(findByClass(card, "balance-delta"), null);

	harness.timers[0]();
	await settle(60);
	card = providerCard(harness, "command-code");
	assert.equal(findByClass(card, "provider-balance").textContent, "$4.85");
	const delta = findByClass(card, "balance-delta");
	assert.ok(delta, "the delta chip rendered");
	assert.equal(delta.textContent, "-0.26");
	assert.match(delta.className, /is-down/);
	assert.match(delta.title, /\$5\.11 → \$4\.85/);
});

test("the native app installs a discovered update automatically at launch", async () => {
	let applied = null;
	const respond = (call) => {
		if (call.path === "/api/settings") return settingsWithApp();
		if (call.path.startsWith("/api/usage")) return ok(usagePayload());
		if (call.path.startsWith("/api/update")) {
			if (call.method === "POST") {
				applied = JSON.parse(call.body);
				return ok({ ok: true, phase: "starting", version: "0.18.0" });
			}
			return ok(updatePayload());
		}
		return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
	};
	const harness = createHarness({ native: true, token: "abc", respond });
	await settle();

	assert.ok(harness.fetchCalls.some((call) => call.path === "/api/update"), "launch checks npm");
	const post = harness.fetchCalls.find((call) => call.path === "/api/update" && call.method === "POST");
	assert.ok(post, "the discovered update starts without a click");
	assert.deepEqual(applied, { version: "0.18.0", confirm: true });
	assert.equal(post.headers.Authorization, "Bearer abc");
	assert.equal(post.headers["X-DSH-Desktop"], "1");
	const badge = harness.elements.get("update-badge");
	assert.equal(badge.hidden, false);
	assert.equal(badge.textContent, "Updating…");
	assert.equal(badge.getAttribute("data-phase"), "running");
	assert.ok(harness.timers.length > 0, "the update poll is scheduled");
});

test("a long-lived panel re-checks for updates without installing under the user", async () => {
	let checks = 0;
	const respond = (call) => {
		if (call.path === "/api/settings") return settingsWithApp();
		if (call.path.startsWith("/api/usage")) return ok(usagePayload());
		if (call.path.startsWith("/api/update")) {
			if (call.method === "POST") return ok({ ok: true, phase: "starting", version: "0.18.0" });
			checks += 1;
			// The startup check finds nothing; the periodic one finds 0.18.0.
			return ok(checks === 1 ? Object.assign(updatePayload(), { available: false, latest: null }) : updatePayload());
		}
		return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
	};
	const harness = createHarness({ native: true, token: "abc", respond });
	await settle();
	assert.equal(checks, 1, "the launch check ran once");
	assert.equal(harness.intervals.length, 2, "the peak ticker and the update re-check are scheduled");
	// Let six hours pass: the server-side cache decides whether npm is asked,
	// the UI just requests it again.
	await harness.intervals[1]();
	await settle();
	assert.equal(checks, 2, "the periodic check asked the server again");
	assert.equal(harness.fetchCalls.some((call) => call.path === "/api/update" && call.method === "POST"), false,
		"a periodic check never installs while the panel is in use");
	assert.equal(harness.elements.get("update-badge").hidden, false, "the badge offers the update instead");
	// A hidden panel does not check at all.
	harness.document.hidden = true;
	await harness.intervals[1]();
	await settle();
	assert.equal(checks, 2, "a hidden panel stays quiet");
});

test("an automatic check does not install when the app cannot update itself", async () => {
	const payload = Object.assign(updatePayload(), { canApply: false, reason: "build-tools-missing" });
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsWithApp();
			if (call.path.startsWith("/api/usage")) return ok(usagePayload());
			if (call.path.startsWith("/api/update")) return ok(payload);
			return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
		}
	});
	await settle();
	assert.equal(harness.fetchCalls.some((call) => call.method === "POST"), false, "an unsupported install is never attempted");
	const badge = harness.elements.get("update-badge");
	assert.equal(badge.textContent, "v0.18.0");
	assert.match(badge.title, /Xcode Command Line Tools/);
});

test("a manual check also installs immediately", async () => {
	let applied = null;
	const respond = (call) => {
		if (call.path === "/api/settings") return settingsWithApp();
		if (call.path.startsWith("/api/usage")) return ok(usagePayload());
		if (call.path === "/api/update?refresh=1") return ok(updatePayload());
		if (call.path === "/api/update" && call.method === "POST") {
			applied = JSON.parse(call.body);
			return ok({ ok: true, phase: "starting", version: "0.18.0" });
		}
		if (call.path.startsWith("/api/update")) return ok(Object.assign(updatePayload(), { latest: null, available: false }));
		return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
	};
	const harness = createHarness({ native: true, token: "abc", respond });
	await settle();
	assert.equal(harness.fetchCalls.some((call) => call.method === "POST"), false, "the launch check found no update");

	harness.window.dshOpenSettings();
	await settle();
	await harness.elements.get("update-check").dispatch("click");
	await settle();
	assert.ok(harness.fetchCalls.some((call) => call.path === "/api/update?refresh=1"));
	assert.deepEqual(applied, { version: "0.18.0", confirm: true });
	assert.equal(harness.elements.get("update-badge").textContent, "Updating…");
});

test("the update settings show the current version without an auto-update toggle", async () => {
	assert.equal(MARKUP.has("update-toggle"), false, "the auto-update switch is gone");
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings" && call.method === "POST") return settingsWithApp();
			if (call.path === "/api/settings") return settingsWithApp();
			if (call.path.startsWith("/api/usage")) return ok(usagePayload());
			if (call.path.startsWith("/api/update")) return ok(Object.assign(updatePayload(), { latest: null, available: false }));
			return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
		}
	});
	await settle();
	harness.window.dshOpenSettings();
	await settle();
	assert.equal(harness.elements.get("update-version").textContent, "0.17.0");
	await harness.elements.get("settings-form").dispatch("submit");
	await settle();
	const post = harness.fetchCalls.find((call) => call.path === "/api/settings" && call.method === "POST");
	const patch = JSON.parse(post.body);
	assert.equal(Object.hasOwn(patch, "updateCheck"), false);
});

test("the settings Check and update forces a registry read and installs", async () => {
	let applied = null;
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsWithApp();
			if (call.path.startsWith("/api/usage")) return ok(usagePayload());
			if (call.path === "/api/update?refresh=1") return ok(updatePayload());
			if (call.path === "/api/update" && call.method === "POST") {
				applied = JSON.parse(call.body);
				return ok({ ok: true, phase: "starting", version: "0.18.0" });
			}
			if (call.path.startsWith("/api/update")) return ok(Object.assign(updatePayload(), { latest: null, available: false }));
			return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
		}
	});
	await settle();
	harness.window.dshOpenSettings();
	await settle();
	await harness.elements.get("update-check").dispatch("click");
	await settle();
	assert.ok(harness.fetchCalls.some((call) => call.path === "/api/update?refresh=1"));
	assert.deepEqual(applied, { version: "0.18.0", confirm: true });
});

test("a refused automatic update leaves the failure phase on the badge", async () => {
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsWithApp();
			if (call.path.startsWith("/api/usage")) return ok(usagePayload());
			if (call.path === "/api/update" && call.method === "POST") {
				return { ok: false, status: 409, json: async () => ({ error: "update-unsupported", message: "missing build tools", reason: "build-tools-missing" }) };
			}
			if (call.path.startsWith("/api/update")) return ok(updatePayload());
			return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
		}
	});
	await settle();
	const badge = harness.elements.get("update-badge");
	assert.equal(badge.textContent, "Update failed");
	assert.match(badge.title, /Update failed/);
	assert.equal(badge.getAttribute("data-phase"), "failed");
});

/** The parts of a card's second line (plan · account · version), with their tooltips. */
function metaLine(card) {
	const line = findByClass(card, "provider-meta");
	if (!line) return null;
	// The plan stands alone and the other parts sit in one group, so the parts
	// are read in document order at any depth.
	const parts = [];
	const walk = (node) => {
		for (const child of node.children ?? []) {
			if (child && typeof child.className === "string" && child.className.split(/\s+/).includes("provider-meta-part")) {
				parts.push({ text: child.textContent, tip: child.getAttribute("data-tip") });
			}
			if (child) walk(child);
		}
	};
	walk(line);
	return parts;
}

test("Kimi Code and MiniMax cards show their windows, plan, version and own mark", async () => {
	const payload = {
		...usagePayload(),
		enabled: ["kimi", "minimax"],
		providerOrder: ["kimi", "minimax"],
		providers: [
			{
				id: "kimi",
				status: "ok",
				plan: { name: "Allegretto" },
				account: { ref: "KIMI_API_KEY", id: null, name: "" },
				balance: null,
				windows: [
					{ key: "five-hour", labelKey: "window.five-hour", percent: 12.5, status: "ok", resetsAt: null, windowMs: null },
					{ key: "weekly", labelKey: "window.weekly", percent: 26, status: "ok", resetsAt: null, windowMs: null },
					{ key: "monthly", labelKey: "window.monthly", percent: 50, status: "ok", resetsAt: null, windowMs: null }
				],
				meta: { region: "https://api.kimi.com", regionKind: "cn", regionHint: "cn", regionHintFrom: "credential" }
			},
			{
				id: "minimax",
				status: "ok",
				plan: { name: "Token Plan · TokenPlanPlus-年度会员", periodEnd: "2100-01-01T00:00:00.000Z" },
				account: { ref: "MINIMAX_API_KEY", id: null, name: "" },
				balance: null,
				windows: [
					{ key: "five-hour", labelKey: "window.five-hour", percent: 4, status: "ok", resetsAt: null, windowMs: null },
					{ key: "weekly", labelKey: "window.weekly", percent: 1, status: "ok", resetsAt: null, windowMs: null }
				],
				meta: { region: "https://api.minimax.io", regionKind: "intl", quotaEndpoint: "token-plan" }
			}
		]
	};
	const harness = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload({ providerOrder: ["kimi", "minimax"] }) : ok(payload)),
	});
	await settle();

	assert.deepEqual(harness.elements.get("providers").children.map((child) => child.className), ["provider provider-kimi", "provider provider-minimax"], "the saved order is followed");
	assert.equal(harness.elements.get("status-line").textContent, "All 2 providers are up to date");

	const kimi = providerCard(harness, "kimi");
	assert.equal(findByClass(kimi, "provider-badge").textContent, "K", "the Kimi mark is its own initial");
	assert.equal(findByClass(kimi, "provider-badge").classList.contains("is-muted"), false, "a healthy provider keeps its colour");
	assert.equal(findByClass(kimi, "provider-title").children[0].textContent, "Kimi Code");
	// The header shows the window closest to its limit, like every other card.
	assert.equal(findByClass(kimi, "provider-pct").textContent, "50%");
	assert.deepEqual(metaLine(kimi), [
		{ text: "Allegretto", tip: "Allegretto" },
		{ text: "KIMI_API_KEY", tip: "Active account: KIMI_API_KEY" },
		{ text: "China", tip: "Kimi version: China (https://api.kimi.com)" }
	]);
	assert.deepEqual(findByClass(kimi, "provider-windows").children.map((row) => findByClass(row, "window-label-name").textContent), ["5-hour window", "Weekly", "Monthly"]);
	// The plan stands alone and the account and version share one group: the
	// stylesheet's shrink order (plan, then account, version never) needs it.
	const kimiLine = findByClass(kimi, "provider-meta");
	assert.deepEqual(kimiLine.children.map((child) => child.className), ["provider-meta-part", "provider-meta-rest"]);
	assert.deepEqual(findByClass(kimiLine, "provider-meta-rest").children.map((child) => child.className), ["provider-meta-sep", "provider-meta-part", "provider-meta-sep", "provider-meta-part"]);
	assert.equal(findByClass(kimiLine, "provider-meta-rest").children[3].classList.contains("has-tip"), true, "the version keeps its own tooltip inside the group");
	// Nothing a plan without a balance, a token count or an error would show.
	for (const className of ["provider-balance", "provider-error", "provider-token-stats", "provider-chip", "provider-resets", "provider-peak"]) {
		assert.equal(findByClass(kimi, className), null, className + " does not render");
	}

	const minimax = providerCard(harness, "minimax");
	assert.equal(findByClass(minimax, "provider-badge").textContent, "MM");
	assert.equal(findByClass(minimax, "provider-title").children[0].textContent, "MiniMax Coding Plan");
	assert.equal(findByClass(minimax, "provider-pct").textContent, "4%");
	assert.deepEqual(metaLine(minimax), [
		{ text: "Token Plan · TokenPlanPlus-年度会员", tip: "Token Plan · TokenPlanPlus-年度会员" },
		{ text: "MINIMAX_API_KEY", tip: "Active account: MINIMAX_API_KEY" },
		{ text: "International", tip: "MiniMax version: International (https://api.minimax.io)" }
	]);
	assert.equal(findByClass(minimax, "provider-windows").children.length, 2, "a plan with two windows shows two");

	// Both cards say the same in Chinese.
	const zh = createHarness({
		token: "abc",
		respond: (call) => (call.path === "/api/settings" ? settingsPayload({ locale: "zh" }) : ok(payload)),
	});
	await settle();
	assert.deepEqual(metaLine(providerCard(zh, "kimi")).map((part) => part.text), ["Allegretto", "KIMI_API_KEY", "国内版"]);
	assert.equal(metaLine(providerCard(zh, "kimi"))[2].tip, "Kimi 版本：国内版（https://api.kimi.com）");
	assert.equal(metaLine(providerCard(zh, "minimax"))[2].tip, "MiniMax 版本：国际版（https://api.minimax.io）");
});

test("another vendor's version never reaches a Kimi Code or MiniMax card", async () => {
	const payload = {
		...usagePayload(),
		enabled: ["kimi", "minimax"],
		providers: [
			{ id: "kimi", status: "ok", windows: [{ key: "five-hour", percent: 12 }], meta: { region: "https://api.kimi.com", regionKind: "zai" } },
			{ id: "minimax", status: "ok", windows: [{ key: "five-hour", percent: 12 }], meta: { region: "https://api.minimax.io" } }
		]
	};
	const harness = createHarness({ token: "abc", respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)) });
	await settle();
	// A GLM kind is not Kimi's; a host alone is not a version (only GLM derives
	// one for older host payloads).
	assert.deepEqual(metaLine(providerCard(harness, "kimi")), null);
	assert.deepEqual(metaLine(providerCard(harness, "minimax")), null);
});

test("a Kimi Code card without a key says which variable to set", async () => {
	const payload = {
		...usagePayload(),
		enabled: ["kimi", "minimax"],
		providers: [
			{ id: "kimi", status: "error", code: "no-credential", error: "Kimi Code: no API key (set KIMI_API_KEY)", windows: [], meta: null },
			{ id: "minimax", status: "ok", windows: [{ key: "five-hour", percent: 4 }], meta: { regionKind: "intl", region: "https://api.minimax.io" } }
		]
	};
	const harness = createHarness({ token: "abc", respond: (call) => (call.path === "/api/settings" ? settingsPayload() : ok(payload)) });
	await settle();
	assert.equal(providerCard(harness, "kimi"), undefined);
	assert.equal(harness.elements.get("status-dot").classList.contains("is-err"), false);
	const setup = findByClass(harness.elements.get("providers"), "setup-toggle");
	assert.equal(setup.textContent, "Show unconfigured (1)");
	setup.dispatch("click");
	const kimi = providerCard(harness, "kimi");
	assert.equal(findByClass(kimi, "provider-badge").classList.contains("is-muted"), true, "an unusable provider is greyed");
	assert.equal(findByClass(kimi, "provider-chip").textContent, "Error");
	assert.equal(findByClass(kimi, "provider-pct").textContent, "—", "no percentage without a window");
	const error = findByClass(kimi, "provider-error");
	assert.equal(error.children[0].textContent, "Kimi Code: no API key (set KIMI_API_KEY)", "the card names the variable, not a generic failure");
	assert.equal(harness.elements.get("status-line").textContent, "1 of 2 providers available");
});

test("Kimi and MiniMax are dynamic accounts, with two independently configurable Kimi regions", async () => {
	const credentials = { kimi: { configured: true, source: "keychain" }, minimax: { configured: true, source: "env", ref: "MINIMAX_CN_API_KEY" } };
	const config = { kimiEnabled: true, kimiRegion: "cn", minimaxEnabled: true, minimaxRegion: "cn" };
	const harness = createHarness({ token: "abc", respond: call => {
		if (call.path === "/api/settings") return settingsPayload(config, credentials);
		if (call.path === "/api/credentials") return settingsPayload({ ...config, kimiEnabled: JSON.parse(call.body).enabled }, credentials);
		if (call.path === "/api/accounts") return ok({extraAccounts: { accounts: [{ vendor: "KIMI_INTL", alias: "LAB", enabled: true, ref: "opaque" }] }});
		return defaultRespond(call);
	} });
	await settle();
	assert.doesNotMatch(INDEX_SOURCE, /provider-kimi|provider-minimax|credential-list" id="credential-list"/);
	const field = id => harness.elements.get("extra-" + id);
	const list = field("list");
	const toggle = list.children[0].children[1];
	assert.match(list.children[0].children[0].textContent, /Kimi Code · CN/);
	assert.match(list.children[1].children[0].textContent, /MiniMax · CN/);
	toggle.checked = false;
	await toggle.dispatch("change");
	await settle();
	assert.equal(list.children[0].children[1].checked, false);
	assert.equal(list.children[1].children[1].checked, true);
	assert.equal(harness.fetchCalls.at(-1).path, "/api/usage?refresh=1");
	field("vendor").value = "KIMI_INTL";
	field("alias").value = "lab";
	field("key").value = "test-intl";
	await field("save").dispatch("click");
	await settle();
	assert.equal(list.children.length, 3);
	assert.match(list.children[2].children[0].textContent, /Kimi Code · Intl · LAB/);
	assert.equal(JSON.parse(harness.fetchCalls.find(c => c.path === "/api/accounts").body).vendor, "KIMI_INTL");
	await harness.elements.get("settings-form").dispatch("submit");
	const patch = JSON.parse(harness.fetchCalls.find(c => c.method === "POST" && c.path === "/api/settings").body);
	assert.equal(Object.hasOwn(patch, "kimiEnabled"), false, "general settings cannot overwrite account switches");
});

test("a refused settings patch marks its field and names the rule", async () => {
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings" && call.method === "POST") {
				return {
					ok: false,
					status: 400,
					json: async () => ({
						error: "invalid-setting",
						field: "refreshMs",
						message: "refreshMs must be a number of milliseconds between 15000 and 1800000"
					})
				};
			}
			return defaultRespond(call);
		}
	});
	await settle();
	await harness.elements.get("settings-form").dispatch("submit");
	await settle();
	const select = harness.elements.get("refresh-select");
	assert.equal(select.classList.contains("is-invalid"), true, "the refused field is marked");
	assert.equal(select.getAttribute("aria-invalid"), "true");
	assert.match(harness.elements.get("settings-status").textContent, /refreshMs must be a number/,
		"the message says which rule the value broke");
});

test("saving general settings uses cached reads and leaves accounts alone", async () => {
	const harness = createHarness({ native: true, token: "abc" });
	await settle();
	const usageCalls = () => harness.fetchCalls.filter((call) => call.path.startsWith("/api/usage"));
	const before = usageCalls().length;
	await harness.elements.get("settings-form").dispatch("submit");
	await settle();
	const plain = usageCalls().slice(before);
	assert.equal(plain.length, 1);
	assert.equal(plain[0].path, "/api/usage", "a cosmetic save lets the server reuse its cache");
	assert.equal(harness.fetchCalls.filter(c => c.path === "/api/credentials").length, 0);
});

test("the settings sheet lists values a hand-edited file lost", async () => {
	const warnings = ["deepseekBaseUrl was ignored: \"https://proxy.example\" is not an official host; set \"customEndpoints\": true in desktop.json to use another host, variable or file"];
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => (call.path === "/api/settings"
			? ok({
				file: "/Users/example/.dsh-provider-usage/desktop.json",
				config: { panelMode: "floating", locale: "en", refreshMs: 60000, cacheMs: 30000, providerOrder: ["opencode-go"] },
				credentials: {},
				warnings
			})
			: defaultRespond(call))
	});
	await settle();
	await harness.elements.get("settings-button").dispatch("click");
	await settle();
	assert.equal(harness.elements.get("settings-warnings").hidden, false, "the warnings block is shown");
	assert.equal(harness.elements.get("settings-warnings-list").children.length, 1);
	assert.match(harness.elements.get("settings-warnings-list").children[0].textContent, /deepseekBaseUrl was ignored/,
		"the reason a hand-edited value is not in effect is visible");
});

test("the panel stylesheet gives the two new marks their own colour and the shared badge geometry", () => {
	assert.match(STYLE_SOURCE, /--provider-kimi:\s*#1a7bd9/i);
	assert.match(STYLE_SOURCE, /--provider-minimax:\s*#e0433a/i);
	assert.match(STYLE_SOURCE, /\.provider-kimi \.provider-badge\s*\{[^}]*background:\s*var\(--provider-kimi\)/);
	assert.match(STYLE_SOURCE, /\.provider-minimax \.provider-badge\s*\{[^}]*background:\s*var\(--provider-minimax\)/);
});

test("the panel stylesheet lets a long meta line give way at its plan before the account and the plan version", () => {
	// MiniMax's plan title alone ("Token Plan · TokenPlanPlus-年度会员") is wider
	// than the card's second line. Cut as one block, the line lost its last part:
	// the plan version, which is what tells the vendor's two hosts apart.
	const line = /\.provider-sub \.provider-meta\s*\{[^}]*--meta-min:\s*1\.5em;[^}]*display:\s*flex;/;
	assert.match(STYLE_SOURCE, line);
	// The plan shrinks first and keeps room for its ellipsis.
	assert.match(STYLE_SOURCE, /\.provider-sub \.provider-meta > \.provider-meta-part\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*var\(--meta-min\);[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/);
	// The rest never shrinks beside the plan, only once the plan is down to its
	// ellipsis, and then only its first part (the account) gives way.
	assert.match(STYLE_SOURCE, /\.provider-sub \.provider-meta-rest\s*\{[^}]*display:\s*flex;[^}]*flex:\s*0 0 auto;[^}]*min-width:\s*0;[^}]*max-width:\s*calc\(100% - var\(--meta-min\)\);/);
	assert.match(STYLE_SOURCE, /\.provider-sub \.provider-meta-rest > \*\s*\{\s*flex:\s*0 0 auto;/);
	assert.match(STYLE_SOURCE, /\.provider-sub \.provider-meta-rest > \.provider-meta-part\s*\{[^}]*flex:\s*0 1 auto;[^}]*min-width:\s*var\(--meta-min\);[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;/);
	// The separators are flex items, and a flex item drops the spaces at the
	// ends of its own line: the separator keeps them, or the line closes up.
	assert.match(STYLE_SOURCE, /\.provider-meta-sep\s*\{[^}]*white-space:\s*pre;/);
});

test("a general settings save preserves an unsent credential draft and requires explicit confirmation", async () => {
	const harness = createHarness({ token: "abc" });
	await settle();
	const input = harness.elements.get("extra-key");
	input.value = "sk-unsent-draft";
	await harness.elements.get("settings-form").dispatch("submit");
	await settle();
	assert.equal(input.value, "sk-unsent-draft");
	assert.equal(harness.fetchCalls.filter(call => call.method === "POST").length, 0);
	await harness.elements.get("extra-cancel").dispatch("click");
	assert.equal(input.value, "");
});

test("account saves are single-flight and settle before another edit", async () => {
	let releaseSave;
	const harness = createHarness({ token: "abc", respond: call => {
		if (call.path === "/api/credentials") return new Promise(resolve => {
			releaseSave = () => resolve(settingsPayload({}, { deepseek: { configured: true, source: "keychain" } }));
		});
		return defaultRespond(call);
	} });
	await settle();
	const field = id => harness.elements.get("extra-" + id);
	field("vendor").value = "DEEPSEEK";
	field("key").value = "sk-secret";
	const pending = field("save").dispatch("click");
	await settle();
	assert.equal(field("settings").disabled, true);
	await field("save").dispatch("click");
	await harness.elements.get("settings-form").dispatch("submit");
	assert.equal(harness.fetchCalls.filter(c => c.method === "POST").length, 1);
	releaseSave();
	await pending;
	assert.equal(field("settings").disabled, false);
	assert.equal(field("key").value, "");
	assert.match(field("list").children[0].children[0].textContent, /DeepSeek/);
});

test("an exhausted update poll ends in the failed phase with a retry", async () => {
	let updateReads = 0;
	const harness = createHarness({
		native: true,
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsWithApp();
			if (call.path.startsWith("/api/usage")) return ok(usagePayload());
			if (call.path === "/api/update" && call.method === "POST") return ok({ ok: true, phase: "starting", version: "0.18.0" });
			if (call.path.startsWith("/api/update")) {
				updateReads += 1;
				if (updateReads === 1) return ok(updatePayload());
				return { ok: false, status: 500, json: async () => ({ error: "installer-restart-failed" }) };
			}
			return { ok: false, status: 404, json: async () => ({ error: "not-found" }) };
		}
	});
	await settle();
	assert.equal(harness.elements.get("update-badge").getAttribute("data-phase"), "running");
	for (let index = 0; index < 15; index += 1) {
		const timer = harness.timers[harness.timers.length - 1];
		timer();
		await settle();
	}
	const badge = harness.elements.get("update-badge");
	assert.equal(badge.getAttribute("data-phase"), "failed");
	assert.equal(badge.textContent, "Update failed");
	assert.match(badge.title, /installer-restart-failed/);
	assert.equal(harness.elements.get("update-check").disabled, false, "the check button retries after a failed restart");
});

test("the provider mark is a keyboard-operable button", async () => {
	const harness = createHarness({ token: "abc" });
	await settle();
	const card = providerCard(harness, "opencode-go");
	const badge = findByClass(card, "provider-badge");
	assert.equal(badge.tagName, "BUTTON");
	assert.equal(badge.type, "button");
	assert.equal(badge.getAttribute("aria-label"), "OpenCode GO");
	await badge.dispatch("click");
	assert.equal(card.classList.contains("is-collapsed"), true, "the button still collapses the card");
});

test("account actions identify the provider and never delete external credentials", async () => {
	const harness = createHarness({token: "abc", respond: call => call.path === "/api/settings"
		? settingsPayload({}, { deepseek: { configured: true, source: "env" }, glm: { configured: true, source: "keychain" } })
		: defaultRespond(call) });
	await settle();
	const rows = harness.elements.get("extra-list").children;
	assert.match(rows[0].children[2].getAttribute("aria-label"), /DeepSeek/);
	assert.equal(rows[0].children.length, 3);
	assert.match(rows[1].children[3].getAttribute("aria-label"), /GLM/);
});

test("the settings sheet is a modal dialog and gives focus back to its opener", async () => {
	assert.match(INDEX_SOURCE, /id="settings"[^>]*role="dialog"/);
	assert.match(INDEX_SOURCE, /id="settings"[^>]*aria-modal="true"/);
	const harness = createHarness({ token: "abc" });
	await settle();
	const opener = harness.elements.get("update-badge");
	let openerFocused = 0;
	let settingsFocused = 0;
	opener.focus = () => { openerFocused += 1; };
	harness.elements.get("settings-button").focus = () => { settingsFocused += 1; };
	harness.document.activeElement = opener;
	harness.window.dshOpenSettings();
	await settle();
	assert.equal(harness.elements.get("settings").hidden, false);
	await harness.elements.get("settings-cancel").dispatch("click");
	assert.equal(openerFocused, 1, "focus returns to the opener");
	assert.equal(settingsFocused, 0);
});

test("the settings dialog traps Tab at both ends", async () => {
	const harness = createHarness({ token: "abc" });
	await settle();
	harness.window.dshOpenSettings();
	await settle();
	const settingsEl = harness.elements.get("settings");
	const title = harness.elements.get("settings-title");
	const first = fakeElement("button");
	const last = fakeElement("button");
	const focused = [];
	first.focus = () => focused.push("first");
	last.focus = () => focused.push("last");
	settingsEl.querySelectorAll = () => [first, last];
	settingsEl.contains = (node) => node === first || node === last || node === title;
	let prevented = 0;
	harness.document.activeElement = last;
	await settingsEl.dispatch("keydown", { key: "Tab", preventDefault: () => { prevented += 1; } });
	assert.deepEqual(focused, ["first"], "Tab from the last control wraps to the first");
	assert.equal(prevented, 1);
	harness.document.activeElement = first;
	await settingsEl.dispatch("keydown", { key: "Tab", shiftKey: true, preventDefault: () => { prevented += 1; } });
	assert.deepEqual(focused, ["first", "last"], "Shift+Tab from the first control wraps to the last");
	assert.equal(prevented, 2);
});

test("the panel-position group is labelled through the i18n table", () => {
	assert.match(INDEX_SOURCE, /role="radiogroup"[^>]*data-i18n-aria="settings\.panelMode"/);
});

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

test("desktop tooltip keeps its pin across hover and focus and transfers ownership on activation", async () => {
	const document = fakeElement();
	document.body = fakeElement("body");
	document.createElement = fakeElement;
	const source = readFileSync(join(HERE, "../desktop/ui/app-parts/05a-instant-tip.js"), "utf8");
	const { attachTip, setTipText } = vm.runInNewContext(source + "\n({ attachTip, setTipText })", {
		document, window: fakeElement(),
	});
	const a = attachTip(fakeElement(), "A");
	const b = attachTip(fakeElement(), "B");
	await a.dispatch("click");
	await a.dispatch("mouseleave");
	await b.dispatch("mouseenter");
	await b.dispatch("focus");
	const tip = document.body.children[0];
	assert.equal(tip.textContent, "A");
	await b.dispatch("keydown", { key: "Enter" });
	assert.equal(tip.textContent, "B");
	assert.equal(a["aria-expanded"], "false");
	assert.equal(a["aria-describedby"], undefined);
	assert.equal(b["aria-describedby"], "instant-tip");
	await document.dispatch("keydown", { key: "Escape" });
	assert.equal(b["aria-expanded"], "false");
	await a.dispatch("focus");
	await b.dispatch("mouseenter");
	await a.dispatch("blur");
	assert.equal(tip.textContent, "B");
	setTipText(b, "");
	assert.equal(b["aria-expanded"], "false");
	assert.equal(tip.style.display, "none");
});

test("native alerts only send fixed events on fresh threshold crossings and recovery", async () => {
	const provider = {
		id: "opencode-go", status: "ok", account: { id: "privateAccount" },
		balance: { currency: "USD", amount: 10 },
		windows: [{ key: "weekly", percent: 89, status: "ok" }]
	};
	const harness = createHarness({
		native: true, token: "abc",
		respond: (call) => call.path.startsWith("/api/usage")
			? ok({ ...usagePayload(), providers: [structuredClone(provider)] }) : defaultRespond(call)
	});
	await settle();
	const alerts = () => harness.posted.filter((m) => m.type === "quota-alert");
	assert.equal(alerts().length, 0);
	provider.balance.amount = 5;
	provider.windows[0].percent = 90;
	provider.servedStale = true;
	await harness.window.dshRefresh(true);
	assert.equal(alerts().length, 0);
	provider.servedStale = false;
	await harness.window.dshRefresh(true);
	await harness.window.dshRefresh(true);
	assert.deepEqual(alerts().map((m) => m.kind), ["balance-low", "quota-low"]);
	provider.balance.amount = 6;
	provider.windows[0].percent = 0;
	await harness.window.dshRefresh(true);
	assert.deepEqual(alerts().map((m) => m.kind), ["balance-low", "quota-low", "balance-ok", "quota-ok"]);
	provider.account.id = "differentAccount";
	provider.balance.amount = 1;
	provider.windows[0].percent = 100;
	await harness.window.dshRefresh(true);
	assert.equal(alerts().length, 4);
	for (const alert of alerts()) {
		assert.deepEqual(Object.keys(alert).sort(), ["kind", "provider", "type"]);
		assert.equal(alert.provider, "opencode-go");
	}
});

test("first run links to settings without hiding rejected keys or failed services", async () => {
	const missing = { id: "kimi", status: "error", code: "no-credential", windows: [] };
	const payload = { ...usagePayload(), enabled: ["kimi"], providers: [missing] };
	const harness = createHarness({ token: "abc", respond: (call) => call.path === "/api/settings" ? settingsPayload() : ok(payload) });
	await settle();
	assert.equal(harness.elements.get("status-line").textContent, "Connect a provider in Settings");
	assert.ok(findByClass(harness.elements.get("providers"), "button-primary"));
	payload.providers = [{ ...missing, code: "unauthorized", error: "Access denied" }];
	await harness.window.dshRefresh(true);
	assert.ok(providerCard(harness, "kimi"));
	assert.equal(harness.elements.get("status-line").textContent, "Usage is unavailable right now");
});

test("account editor adds a named provider, preserves its key when editing, and enables local snapshots", async () => {
	const extra = { accounts: [], codex: false, claude: false };
	const harness = createHarness({
		respond: call => {
			if (call.path === "/api/settings") return settingsPayload({ extraAccounts: extra });
			if (call.path !== "/api/accounts") return defaultRespond(call);
			const body = JSON.parse(call.body);
			if (body.action === "snapshots") extra.codex = body.codex;
			else extra.accounts = [{ vendor: body.vendor, alias: body.alias, enabled: body.enabled, ref: "opaque" }];
			return ok({ extraAccounts: extra });
		}
	});
	await settle();
	const field = name => harness.elements.get("extra-" + name);
	assert.equal(field("vendor").options.length, 23);
	field("key").value = "prior-provider";
	field("vendor").value = "VERCEL";
	await field("vendor").dispatch("change");
	assert.equal(field("key").value, "");
	field("alias").value = "work";
	field("key").value = "test-key";
	await field("save").dispatch("click");
	await settle();
	const changes = () => harness.fetchCalls.filter(c => c.path === "/api/accounts").map(c => JSON.parse(c.body));
	assert.equal(changes()[0].alias, "WORK");
	assert.equal(field("key").value, "");
	await field("list").children[0].children[2].dispatch("click");
	assert.equal(field("vendor").disabled, true);
	field("alias").value = "LAB";
	await field("save").dispatch("click");
	await settle();
	assert.equal(changes()[1].action, "edit");
	assert.equal(changes()[1].value, "");
	field("codex").checked = true;
	await field("codex").dispatch("change");
	await settle();
	assert.equal(changes()[2].codex, true);
});

test("settings group detected accounts without enabling them and reclassify keys on save and clear", async () => {
	const credentials = { kimi: { configured: true, source: "env", ref: "KIMI_API_KEY" } };
	const harness = createHarness({ token: "abc", respond: call => {
		if (call.path === "/api/discovery") return ok({ codex: true, claude: false, commandCode: true, vendors: ["OPENROUTER"] });
		if (call.path === "/api/settings") return settingsPayload({ kimiEnabled: false }, credentials);
		if (call.path === "/api/credentials") {
			const body = JSON.parse(call.body);
			return settingsPayload({ kimiEnabled: false }, { ...credentials, deepseek: { configured: !!body.value, source: "keychain" } });
		}
		return defaultRespond(call);
	} });
	await settle();
	const get = id => harness.elements.get(id);
	assert.ok(!harness.fetchCalls.some(call => call.path === "/api/discovery"));
	harness.window.dshOpenSettings();
	await settle();
	const configured = () => get("extra-list").children;
	assert.equal(configured().length, 2);
	assert.match(configured()[0].children[0].textContent, /Command Code/);
	assert.match(configured()[1].children[0].textContent, /Kimi/);
	assert.equal(configured()[1].children[1].checked, false);
	assert.deepEqual(get("configured-snapshots").children, [get("switch-codex")]);
	assert.deepEqual(get("more-snapshots").children, [get("switch-claude")]);
	assert.equal(get("extra-codex").checked, false);
	assert.equal(get("more-providers").open, false);
	assert.equal(get("detected-accounts").children.length, 1);
	assert.equal(harness.fetchCalls.filter(call => call.method === "POST").length, 0);
	get("extra-vendor").value = "DEEPSEEK";
	get("extra-key").value = "fake";
	await get("extra-save").dispatch("click");
	await settle();
	assert.match(configured()[0].children[0].textContent, /DeepSeek/);
	const clear = configured()[0].children[3];
	await clear.dispatch("click");
	await clear.dispatch("click");
	await settle();
	assert.equal(configured().length, 2);
	assert.ok(get("extra-vendor").options.some(option => option.value === "DEEPSEEK"));
});

test("the editor changes default and named account regions without deleting either account", async () => {
	const extra = { accounts: [{ vendor: "GLM_INTL", alias: "LAB", ref: "saved-ref", enabled: true }] };
	const credentials = { glm: { configured: true, source: "keychain" } };
	const harness = createHarness({token: "abc", respond: call => {
		if (call.path === "/api/settings") return settingsPayload({
			glmRegion: "bigmodel", glmResetAutoUse: true, extraAccounts: extra
		}, credentials);
		if (call.path === "/api/credentials") return settingsPayload({
			glmRegion: "zai", accountAliases: {glm: "MAIN"}, glmResetAutoUse: false, extraAccounts: extra
		}, credentials);
		if (call.path === "/api/accounts") return ok({extraAccounts: {
			accounts: [{vendor: "GLM_CN", alias: "TEST", ref: "saved-ref", enabled: true}]
		}});
		return defaultRespond(call);
	}});
	await settle();
	const field = id => harness.elements.get("extra-" + id);
	const edit = i => field("list").children[i].children[2].dispatch("click");
	const posts = () => harness.fetchCalls.filter(c => c.method === "POST").map(c => JSON.parse(c.body));
	await edit(0);
	assert.equal(field("vendor").disabled, false);
	assert.deepEqual(field("vendor").options.map(o => o.value), ["GLM_CN", "GLM_INTL"]);
	field("vendor").value = "GLM_INTL";
	field("alias").value = "lab";
	await field("save").dispatch("click");
	assert.equal(posts().length, 0, "alias conflict stays in the editor");
	field("alias").value = "main";
	await field("save").dispatch("click");
	assert.equal(posts()[0].region, "INTL");
	assert.equal(posts()[0].value, "");
	assert.equal(posts()[0].alias, "MAIN");
	assert.equal(harness.elements.get("auto-redeem-toggle").checked, false);
	await edit(1);
	assert.deepEqual(field("vendor").options.map(o => o.value), ["GLM_INTL", "GLM_CN"]);
	field("key").value = "replacement";
	field("vendor").value = "GLM_CN";
	await field("vendor").dispatch("change");
	field("alias").value = "test";
	await field("save").dispatch("click");
	assert.equal(posts()[1].vendor, "GLM_CN");
	assert.equal(posts()[1].value, "replacement");
	assert.equal(posts()[1].ref, "saved-ref");
	assert.equal(posts()[1].alias, "TEST");
	assert.deepEqual(posts().map(edit => edit.action), ["edit", "edit"]);
	assert.equal(field("key").value, "");
	assert.match(field("list").children[1].children[0].textContent, /BigModel · TEST/);
});

test("MiMo and Moonshot editors offer only compatible regions and keep distinct accounts", async () => {
	const accounts = [
		{vendor: "XIAOMI", ref: "XIAOMI_API_KEY", enabled: true, alias: ""},
		{vendor: "XIAOMI_TOKEN_PLAN_SGP", ref: "XIAOMI_TOKEN_PLAN_SGP_API_KEY", enabled: false, alias: "LAB"},
		{vendor: "MOONSHOT_CN", ref: "MOONSHOT_API_KEY", enabled: true, alias: "TEAM"}
	];
	const harness = createHarness({token: "abc", respond: call => {
		if (call.path === "/api/settings") return settingsPayload({ extraAccounts: { accounts } });
		if (call.path === "/api/discovery") return ok({vendors: ["MOONSHOT_INTL", "XIAOMI_TOKEN_PLAN_CN"]});
		if (call.path === "/api/accounts") return ok({extraAccounts: { accounts }});
		return defaultRespond(call);
	}});
	await settle();
	harness.window.dshOpenSettings();
	await settle();
	assert.equal(harness.elements.get("detected-accounts").children.length, 0);
	const field = id => harness.elements.get("extra-" + id);
	const options = () => field("vendor").options.map(o => o.value);
	const edits = () => harness.fetchCalls.filter(c => c.path === "/api/accounts").map(c => JSON.parse(c.body));
	const edit = i => field("list").children[i].children[2].dispatch("click");
	assert.ok(options().includes("XIAOMI_TOKEN_PLAN_AMS"));
	await edit(0);
	assert.deepEqual(options(), ["XIAOMI"]);
	field("key").value = "tp-wrong";
	await field("save").dispatch("click");
	assert.match(field("status").textContent, /sk-/);
	assert.deepEqual(edits(), []);
	await edit(1);
	assert.deepEqual(options(), ["XIAOMI_TOKEN_PLAN_SGP", "XIAOMI_TOKEN_PLAN_CN", "XIAOMI_TOKEN_PLAN_AMS"]);
	field("vendor").value = "XIAOMI_TOKEN_PLAN_AMS";
	field("alias").value = "europe";
	await field("save").dispatch("click");
	assert.deepEqual(edits()[0], {action: "edit", vendor: "XIAOMI_TOKEN_PLAN_AMS", value: "", ref: accounts[1].ref, enabled: false, alias: "EUROPE"});
	await edit(2);
	assert.deepEqual(options(), ["MOONSHOT_CN", "MOONSHOT_INTL"]);
});

test("MiMo Token Plan shows billing-period credits and Moonshot shows the account balance", async () => {
	const payload = usagePayload();
	payload.enabled = ["xiaomi_token_plan_sgp:LAB", "moonshot_intl", "xiaomi:WORK"];
	payload.providers = [
		{id: payload.enabled[0], name: "MiMo Token Plan · SGP · LAB", status: "ok", windows: [
			{key: "billing-period", unit: "credits", percent: 25, used: 25, cap: 100, remaining: 75}
		]},
		{id: payload.enabled[1], name: "Moonshot · Intl", status: "ok", windows: [], balance: {amount: 20, currency: "USD"}, meta: {balanceOnly: true}},
		{id: payload.enabled[2], name: "Xiaomi MiMo · WORK", status: "ok", windows: [],
			balance: {amount: 15, currency: "CNY", details: {toppedUp: 12, frozen: 1.5, creditAvailable: 4.5, creditLimit: 10}}, meta: {balanceOnly: true}}
	];
	for (const [locale, label] of [["zh", "计费周期"], ["en", "Billing period"]]) {
		const harness = createHarness({token: "abc", respond: call => call.path === "/api/settings" ? settingsPayload({locale}) : ok(payload)});
		await settle();
		const card = providerCard(harness, payload.enabled[0]);
		assert.equal(findByClass(card, "window-label-name").textContent, label);
		assert.equal(findByClass(card, "window-metric").textContent, "25 / 100");
		assert.match(findByClass(card, "window-metric").title, /75/);
		assert.equal(headerPart(harness, "moonshot_intl", "provider-balance").textContent, "$20.00");
		const wallet = headerPart(harness, "xiaomi:WORK", "provider-balance");
		assert.equal(wallet.textContent, "¥15.00");
		assert.match(wallet.title, /¥12.00.*¥1.50.*¥4.50.*¥10.00/);
		assert.doesNotMatch(wallet.title, /Granted|赠送/);
	}
});

test("Qwen region changes stay within each plan and Copilot has its own billing token", async () => {
	const accounts = [
		{vendor: "QWEN_TOKEN_PLAN_TEAM_CN", ref: "QWEN_TOKEN_PLAN_TEAM_CN_BILLING", enabled: true, alias: "LAB"},
		{vendor: "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", ref: "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING", enabled: false, alias: "DEV"},
		{vendor: "GITHUB_COPILOT", ref: "GITHUB_COPILOT_BILLING_TOKEN", enabled: true, alias: ""}
	];
	const harness = createHarness({token: "abc", respond: call => {
		if (call.path === "/api/settings") return settingsPayload({ extraAccounts: { accounts }, locale: "zh" });
		if (call.path === "/api/accounts") return ok({extraAccounts: { accounts }});
		return defaultRespond(call);
	}});
	await settle();
	const field = id => harness.elements.get("extra-" + id);
	const options = () => field("vendor").options.map(o => o.value);
	const edit = i => field("list").children[i].children[2].dispatch("click");
	assert.ok(options().includes("GITHUB_COPILOT"));
	await edit(0);
	assert.match(field("vendor").options[0].textContent, /团队版/);
	assert.match(field("key-hint").textContent, /seat:.*GetSubscriptionSeatDetails/);
	field("key").value = "sk-incorrect";
	await field("save").dispatch("click");
	assert.match(field("status").textContent, /seat:/);
	assert.equal(harness.fetchCalls.some(call => call.path === "/api/accounts"), false);
	field("key").value = "";
	assert.deepEqual(options(), ["QWEN_TOKEN_PLAN_TEAM_CN", "QWEN_TOKEN_PLAN_TEAM_INTL"]);
	field("vendor").value = "QWEN_TOKEN_PLAN_TEAM_INTL";
	field("alias").value = "work";
	await field("save").dispatch("click");
	const changes = harness.fetchCalls.filter(c => c.path === "/api/accounts").map(c => JSON.parse(c.body));
	assert.deepEqual(changes[0], {action: "edit", vendor: "QWEN_TOKEN_PLAN_TEAM_INTL", alias: "WORK", enabled: true, ref: accounts[0].ref, value: ""});
	await edit(1);
	assert.match(field("vendor").options[0].textContent, /个人版/);
	assert.match(field("key-hint").textContent, /bl:work.*console:/);
	assert.deepEqual(options(), ["QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", "QWEN_TOKEN_PLAN_INDIVIDUAL_CN"]);
	for (const invalid of ["console:sk-test", "bl:../work", "bl:--test"]) {
		field("key").value = invalid;
		await field("save").dispatch("click");
		assert.match(field("status").textContent, /bl:work/);
	}
	field("key").value = "bl:work";
	await field("save").dispatch("click");
	const saved = harness.fetchCalls.filter(c => c.path === "/api/accounts");
	assert.equal(saved.length, 2);
	assert.equal(JSON.parse(saved[1].body).value, "bl:work");
	await edit(2);
	assert.deepEqual(options(), ["GITHUB_COPILOT"]);
	assert.match(field("key-hint").textContent, /GitHub.*Plan/);
	assert.equal(field("key-hint").hidden, false);
});

test("Copilot usage without a limit shows actual units and period with no percentage or fake balance", async () => {
	for (const [locale, used, unit, expected] of [["en", 37.5, "credits", "37.5 credits used"], ["en", 1, "requests", "1 request used"], ["zh", 0, "requests", "已用 0 次请求"]]) {
		const id = "github_copilot:LAB";
		const payload = {...usagePayload(), enabled: [id], providers: [
			{id, name: "GitHub Copilot · LAB", status: "ok", windows: [], balance: null, meta: {usageOnly: true, period: "2026-12", used, unit}}
		]};
		const harness = createHarness({token: "abc", respond: call => call.path === "/api/settings" ? settingsPayload({locale}) : ok(payload)});
		await settle();
		const card = providerCard(harness, id);
		assert.equal(findByClass(card, "provider-usage").textContent, expected);
		assert.match(findByClass(card, "provider-period").textContent, /2026-12/);
		for (const name of ["provider-pct", "provider-windows", "provider-balance", "window-bars"]) assert.equal(findByClass(card, name), null);
	}
});

test("Qwen labels distinguish the five-hour, daily, weekly and billing-period windows", async () => {
	const id = "qwen_token_plan_individual_intl:TEST";
	const windows = ["five-hour", "daily", "weekly", "billing-period"].map((key, index) => ({
		key, percent: 5 + index, used: 5 + index, cap: 100, resetsAt: "2030-01-05T05:00:00Z"
	}));
	const payload = {...usagePayload(), enabled: [id], providers: [{id, name: "Qwen Token Plan · TEST", status: "ok", windows}]};
	for (const [locale, expected] of [["en", ["5-hour window", "Daily", "Weekly", "Billing period"]], ["zh", ["5 小时窗口", "日窗口", "周窗口", "计费周期"]]]) {
		const harness = createHarness({token: "abc", respond: call => call.path === "/api/settings" ? settingsPayload({locale}) : ok(payload)});
		await settle();
		const card = providerCard(harness, id);
		const rows = findByClass(card, "provider-windows").children;
		assert.deepEqual(rows.map(row => findByClass(row, "window-label-name").textContent), expected);
		assert.equal(findByClass(card, "provider-pct").textContent, "8%");
		assert.equal(findByClass(card, "window-metric").textContent, "5 / 100");
		assert.ok(findByClass(card, "window-reset").title);
	}
});
