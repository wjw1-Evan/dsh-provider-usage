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
	if (options.storage !== undefined) sandbox.localStorage = options.storage;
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

test("credential rows save and clear a key without rendering its value", async () => {
	const secret = "sk-test-secret";
	const statuses = {
		"opencode-go": { ref: "OPENCODE_GO_API_KEY", configured: false, source: null },
		"opencode-console": { ref: "OPENCODE_CONSOLE_TOKEN", configured: false, source: null },
		"command-code": { ref: "COMMANDCODE_API_KEY", configured: false, source: null },
		glm: { ref: "ZAI_API_KEY", configured: true, source: "env" },
	};
	const harness = createHarness({
		token: "abc",
		respond: (call) => {
			if (call.path === "/api/settings") return settingsPayload({}, statuses);
			if (call.path === "/api/credentials" && call.method === "POST") {
				const body = JSON.parse(call.body);
				const saved = body.value !== "";
				return ok({
					credentials: {
						...statuses,
						[body.provider]: { ...statuses[body.provider], configured: saved, source: saved ? "override" : null },
					},
				});
			}
			return defaultRespond(call);
		},
	});
	await settle();

	const list = harness.elements.get("credential-list");
	assert.equal(list.children.length, 4);
	const row = list.children[0];
	const input = row.children[1].children[0];
	const save = row.children[1].children[1];
	const clear = row.children[1].children[2];
	const note = row.children[2];
	assert.equal(input.type, "password");
	assert.equal(note.textContent, "Not configured.");
	assert.equal(list.children[3].children[2].textContent, "Currently from environment variable ZAI_API_KEY.");

	input.value = secret;
	await save.dispatch("click");
	await settle();

	const post = harness.fetchCalls.find((call) => call.path === "/api/credentials" && call.method === "POST");
	assert.ok(post, "credential POST sent");
	assert.equal(post.headers.Authorization, "Bearer abc");
	assert.equal(post.headers["X-DSH-Desktop"], "1");
	assert.deepEqual(JSON.parse(post.body), { provider: "opencode-go", value: secret });
	assert.equal(input.value, "");
	assert.equal(note.textContent, "Saved in desktop.json.");
	assert.equal(list.children[0].children[2].textContent.includes(secret), false);

	await clear.dispatch("click");
	await settle();
	const posts = harness.fetchCalls.filter((call) => call.path === "/api/credentials");
	assert.equal(JSON.parse(posts[posts.length - 1].body).value, "");
	assert.equal(note.textContent, "Not configured.");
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
	payload.enabled = ["opencode-go", "command-code", "glm"];
	payload.providers = [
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
