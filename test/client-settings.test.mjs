// Settings page: the live usage section, the console/balance guides, referral
// rows and the GLM Code Plan credential and version reporting.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
	host,
	pkg,
	code,
	react,
	loadExports,
	findType,
	findClassName,
	createHookEngine,
	loadExportsWith,
	resetTimers,
	installFetch,
	usageBody,
	readClientText,
} from "./support/client-runtime.mjs";

test("the GLM card on the settings page carries the referral link", () => {
	const exports = loadExports();
	const value = {
		deepseekEnabled: true,
		deepseekApiKeyEnv: "DEEPSEEK_API_KEY",
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	// SettingsPage hooks: state, form, busy, message, draggingId, usage, then refs.
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value: value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /https:\/\/www\.bigmodel\.cn\/glm-coding\?ic=MQXGG2CYGM/, "the invitation URL is rendered in the GLM card");
	assert.match(tree, /dpu-provider-logo/, "provider cards carry the colored mark");
	assert.match(tree, /"children":"GLM"/, "the GLM mark uses the short label");
	assert.match(tree, /"key":"invite"/, "the GLM card gets the invite row");
});

test("the settings page explains how to enable the balance when it is missing", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const render = (consoleInfo) => {
		react.reset();
		react.seed(0, {
			phase: "ready",
			revision: 3,
			value: value,
			detection: { providers: { "opencode-go": { console: consoleInfo } } },
			error: null
		});
		react.seed(1, value);
		react.seed(2, { save: false, reload: false });
		react.seed(3, null);
		react.seed(4, null);
		return exports.SettingsPage({ t: (key) => key });
	};
	const guide = (consoleInfo) => findType(render(consoleInfo), exports.ConsoleGuide);
	// An unconfigured or fixable balance mounts the step-by-step guide.
	assert.equal(guide({ configured: false, source: null }).length, 1, "an unconfigured balance mounts the guide");
	assert.equal(guide({ configured: true, source: "opencode-db" }).length, 0, "a working balance hides the guide");
	assert.equal(guide({ configured: false, source: null, reason: "api-key" })[0]?.props.reason, "api-key", "an API-key login names the precise fix");
	assert.equal(guide({ configured: true, source: "opencode-db", reason: "expired" })[0]?.props.reason, "expired", "an expired sign-in names the fix");
	// The guide is wired to the page's re-check flow.
	assert.equal(typeof guide({ configured: false, source: null })[0]?.props.onRecheck, "function");
});

test("the console guide carries the state-specific fix and copy actions", () => {
	const exports = loadExports();
	const t = (key) => key;
	const render = (props) => {
		react.reset();
		return JSON.stringify(exports.ConsoleGuide({ t, ...props }));
	};
	const generic = render({ reason: "", onRecheck: async () => {} });
	assert.match(generic, /cfg\.console\.guide\.title/);
	assert.match(generic, /cfg\.console\.hint/, "the generic lead-in for an unconfigured balance");
	assert.match(generic, /opencode auth login/, "the CLI sign-in command is shown");
	assert.match(generic, /cfg\.console\.copy\.command/, "the command has a copy button");
	assert.match(generic, /cfg\.console\.recheck/, "the guide offers re-check");

	// A specific reason replaces the generic hint instead of stacking on it.
	assert.match(render({ reason: "api-key", onRecheck: async () => {} }), /cfg\.console\.apiKey/);
	assert.doesNotMatch(render({ reason: "api-key", onRecheck: async () => {} }), /cfg\.console\.hint/);
	assert.match(render({ reason: "expired", onRecheck: async () => {} }), /cfg\.console\.expired/);
	assert.doesNotMatch(render({ reason: "expired", onRecheck: async () => {} }), /cfg\.console\.hint/);

	// The referral row and the guide share one CopyButton implementation.
	react.reset();
	const inviteRow = exports.InviteLink({ t, url: exports.GLM_INVITE_URL });
	assert.equal(findType(inviteRow, exports.CopyButton).length, 1, "the referral row reuses CopyButton");
	// The new guide copy ships in both locales.
	const locales = [];
	exports.apply({
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: (ns, tables) => { locales.push({ ns, tables }); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	for (const key of ["cfg.console.guide.title", "cfg.console.guide.step1", "cfg.console.guide.step2", "cfg.console.copy.command", "cfg.console.recheck", "cfg.console.rechecking", "cfg.console.copied", "cfg.console.copyFailed"]) {
		assert.ok(locales[0].tables.zh[key], `zh ${key} exists`);
		assert.ok(locales[0].tables.en[key], `en ${key} exists`);
	}
});

test("the referral row links out and offers a copy button", () => {
	const exports = loadExports();
	assert.equal(exports.GLM_INVITE_URL, "https://www.bigmodel.cn/glm-coding?ic=MQXGG2CYGM");

	react.reset();
	const row = exports.InviteLink({ t: (key) => key, url: exports.GLM_INVITE_URL });
	const tree = JSON.stringify(row);
	assert.match(tree, /"type":"a"/, "the URL is a real anchor");
	assert.match(tree, /"href":"https:\/\/www\.bigmodel\.cn\/glm-coding\?ic=MQXGG2CYGM"/);
	assert.match(tree, /"target":"_blank"/);
	assert.match(tree, /"rel":"noreferrer"/);
	assert.equal(findType(row, exports.CopyButton).length, 1, "a copy button is present");
	assert.doesNotMatch(tree, /方便|积分|首单/, "no marketing copy is rendered");
});

test("the usage section renders quota windows, balance and a failed provider", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const okProvider = {
		id: "command-code",
		name: "Command Code",
		status: "ok",
		balance: { amount: 7.44, currency: "USD", source: "command-code-credits", details: { purchased: 7.44, free: 0 } },
		windows: [
			{ key: "five-hour", labelKey: "window.five-hour", percent: 12.5, status: "ok", resetsAt: null, windowMs: null },
			{ key: "monthly", labelKey: "window.monthly", percent: 56, status: "ok", resetsAt: null, windowMs: null }
		],
		meta: {}
	};

	react.reset();
	const ready = JSON.stringify(exports.UsageSection({ t: tt, enabled: true, provider: okProvider, phase: "ready" }));
	assert.match(ready, /"key":"five-hour"/, "each quota window gets its own row");
	assert.match(ready, /12\.5%/);
	assert.match(ready, /56%/);
	assert.match(ready, /cfg\.usage\.balance/, "the balance row is labeled");
	assert.match(ready, /\$7\.44/, "the balance value is money-formatted");
	assert.match(ready, /balance\.details\.extra/, "the composition is explained");
	assert.match(ready, /\$0\.00/, "a zero free pool is still named");

	react.reset();
	const errored = JSON.stringify(exports.UsageSection({
		t: tt,
		enabled: true,
		provider: { id: "glm", name: "GLM Code Plan", status: "error", error: "GLM 500: boom", windows: [], meta: null },
		phase: "ready"
	}));
	assert.match(errored, /cfg\.usage\.error/, "a failed provider renders the error");
	assert.match(errored, /GLM 500: boom/);

	react.reset();
	const noSub = JSON.stringify(exports.UsageSection({
		t: tt,
		enabled: true,
		provider: { id: "opencode-go", name: "OpenCode GO", status: "error", code: "no-subscription", error: "OpenCode GO: this account has no active OpenCode GO subscription", windows: [], meta: null },
		phase: "ready"
	}));
	assert.match(noSub, /cfg\.usage\.no-subscription/, "a missing subscription is explained, not shown as a read failure");
	assert.doesNotMatch(noSub, /cfg\.usage\.error/);
});

test("the settings live usage mirrors the widget's actual and expected tracks", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const provider = {
		id: "opencode-go",
		name: "OpenCode GO",
		status: "ok",
		balance: null,
		windows: [{
			key: "five-hour",
			labelKey: "window.five-hour",
			percent: 40,
			status: "ok",
			resetsAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
			windowMs: 5 * 60 * 60 * 1000
		}],
		meta: {}
	};

	react.reset();
	const tree = exports.UsageSection({ t: tt, enabled: true, provider: provider, phase: "ready" });
	const bars = findClassName(tree, "dpu-bars");
	assert.ok(bars !== null, "the usage row carries the widget's bar stack");
	const [actual, expected] = bars.props.children;
	assert.equal(actual.props.className, "dpu-track", "the first bar is actual usage");
	assert.equal(actual.props.children.props.className, "dpu-fill");
	assert.equal(actual.props.children.props.style.width, "40%");
	assert.equal(expected.props.className, "dpu-timetrack", "the second bar is the time track");
	assert.match(expected.props.title, /time\.elapsed\.title/, "the time track explains elapsed vs expected");
	const [elapsed, remaining] = expected.props.children;
	const elapsedPct = parseFloat(elapsed.props.style.width);
	const remainingPct = parseFloat(remaining.props.style.width);
	assert.ok(Number.isFinite(elapsedPct) && Number.isFinite(remainingPct));
	assert.ok(Math.abs(elapsedPct + remainingPct - 100) < 0.0001, "the two time segments fill the track");
});

test("the usage section falls back to placeholders, not blanks", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const show = (props) => JSON.stringify(exports.UsageSection({ t: tt, ...props }));

	assert.match(show({ enabled: false, provider: null, phase: "ready" }), /cfg\.usage\.disabled/, "a disabled provider explains itself");
	assert.match(show({ enabled: true, provider: null, phase: "loading" }), /cfg\.usage\.loading/, "loading shows a placeholder");
	assert.match(show({ enabled: true, provider: null, phase: "error", error: "HTTP 502" }), /cfg\.usage\.loadFailed/, "a failed snapshot is named");
	assert.match(show({ enabled: true, provider: null, phase: "error", error: "HTTP 502" }), /HTTP 502/, "the route failure detail is carried");
	assert.match(show({ enabled: true, provider: null, phase: "idle" }), /cfg\.usage\.loading/, "the initial idle phase reads as loading");

	const noBalance = show({
		enabled: true,
		phase: "ready",
		provider: {
			id: "opencode-go",
			name: "OpenCode GO",
			status: "ok",
			balance: null,
			windows: [{ key: "monthly", labelKey: "window.monthly", percent: 10, status: "ok", resetsAt: null, windowMs: null }],
			meta: { balanceSetup: "api-key", balanceError: "the local OpenCode login is an API key" }
		}
	});
	assert.match(noBalance, /cfg\.usage\.noBalance/, "a setup-blocked balance renders muted instead of blank");
	assert.doesNotMatch(noBalance, /the local OpenCode login/, "the console hints above carry the precise fix");
});

test("the settings live-usage balance uses the same low and critical tone as the widget", () => {
	const exports = loadExports();
	const tt = (key) => key;
	const colorOf = (amount) => {
		const tree = exports.UsageSection({
			t: tt,
			enabled: true,
			phase: "ready",
			provider: {
				id: "opencode-go",
				name: "OpenCode GO",
				status: "ok",
				balance: { amount, currency: "USD" },
				windows: [],
				meta: {}
			}
		});
		const money = "$" + amount.toFixed(2);
		const walk = (node) => {
			if (node === null || typeof node !== "object") return null;
			if (node.props && node.props.children === money) return node.props.style?.color ?? null;
			for (const child of [].concat(node.props?.children ?? [])) {
				const found = walk(child);
				if (found !== null) return found;
			}
			return null;
		};
		return walk(tree);
	};
	assert.match(colorOf(0.4), /state-error-primary/, "a near-empty balance is critical, like the sidebar chip");
	assert.match(colorOf(3), /state-warn-primary/, "a low balance is amber");
	assert.equal(colorOf(10), "var(--dsw-alias-label-primary, #e8e8e8)", "a normal balance keeps the ordinary label colour");
});

test("the settings page renders live usage in every provider card", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		kimiEnabled: true,
		kimiApiKeyEnv: "KIMI_API_KEY",
		minimaxEnabled: true,
		minimaxApiKeyEnv: "MINIMAX_API_KEY",
		providerOrder: ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"]
	};
	const usage = {
		phase: "ready",
		at: 0,
		data: {
			providers: [
				{
					id: "deepseek",
					name: "DeepSeek",
					status: "ok",
					balance: { amount: 123.45, currency: "CNY", source: "test", details: { toppedUp: 113.45, granted: 10 } },
					windows: [],
					meta: {}
				},
				{
					id: "opencode-go",
					name: "OpenCode GO",
					status: "ok",
					balance: { amount: 0.5, currency: "USD", source: "test" },
					windows: [{ key: "monthly", labelKey: "window.monthly", percent: 56, status: "ok", resetsAt: null, windowMs: null }],
					meta: {}
				},
				{ id: "command-code", name: "Command Code", status: "error", error: "Command Code 500: boom", windows: [], meta: null },
				{ id: "glm", name: "GLM Code Plan", status: "ok", balance: null, windows: [], meta: { balanceMissing: true } },
				{
					id: "kimi",
					name: "Kimi Code",
					status: "ok",
					plan: { name: "Allegretto" },
					balance: null,
					windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 12.5, status: "ok", resetsAt: null, windowMs: null }],
					meta: { region: "https://api.kimi.com", regionKind: "cn" }
				},
				{ id: "minimax", name: "MiniMax Coding Plan", status: "error", code: "no-credential", error: "MiniMax Coding Plan: no API key (set MINIMAX_API_KEY, or MINIMAX_CN_API_KEY / MINIMAX_API_TOKEN)", windows: [], meta: null }
			]
		},
		error: null
	};
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value: value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, usage);

	const tree = JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	assert.equal((tree.match(/"key":"usage"/g) ?? []).length, 6, "each provider card embeds a usage section");
	assert.match(tree, /"provider":\{"id":"deepseek"/, "the DeepSeek card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"opencode-go"/, "the OpenCode GO card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"command-code"/, "the Command Code card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"glm"/, "the GLM card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"kimi"/, "the Kimi Code card gets its usage slice");
	assert.match(tree, /"provider":\{"id":"minimax"/, "the MiniMax card gets its usage slice");
	assert.match(tree, /"balance":\{"amount":0\.5/, "the balance reaches the section");
	assert.match(tree, /Command Code 500: boom/, "the failed provider reaches the section");
	assert.match(tree, /cfg\.usage\.refresh/, "a refresh control is present");
});

test("the settings page reloads usage after saving and can force a refresh", async () => {
	const text = await readClientText();
	assert.match(text, /USAGE_PATH \+ \(force \? "\?refresh=1" : ""\)/, "usage reads honor the host's forced-refresh flag");
	assert.match(text, /void loadUsage\(true\)/, "saving forces one upstream re-read so a changed apikey shows its own numbers");
	assert.match(text, /void loadUsage\(false\)/, "the page loads the usage snapshot when it mounts");
});

test("the settings button opens this bundle in the Plugins panel", () => {
	const exports = loadExports();
	const opened = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: () => () => {} },
		slots: {
			inject: (_name, callback) => { callback(); },
			register: () => () => {}
		},
		get: (name) => name === "pluginNavigation"
			? { openBundle: (packageName) => opened.push(packageName) }
			: undefined
	};
	exports.apply(ctx);
	react.reset();
	react.seed(0, { providers: [] });
	react.seed(1, null);
	react.seed(2, 0);
	react.seed(3, new Set());
	react.seed(4, { "opencode-go": { amount: -0.26, currency: "USD", from: 5.14, to: 4.88 } });
	const widget = exports.Widget({ wide: true, t: (key) => key });
	const head = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-head");
	const right = head.props.children[1];
	const classes = right.props.children.map((child) => child && child.props && child.props.className);
	assert.ok(classes.indexOf("dpu-settings") > classes.indexOf("dpu-refresh"), "settings sits right of refresh");
	const button = right.props.children.find((child) => child && child.props && child.props.className === "dpu-settings");
	button.props.onClick();
	assert.deepEqual(opened, [pkg.name]);
});

test("the GLM card names the Code Plan version that answered", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const render = (meta) => {
		react.reset();
		react.seed(0, {
			providers: [{
				id: "glm",
				name: "GLM Code Plan",
				status: "ok",
				account: null,
				plan: null,
				fallback: null,
				balance: null,
				windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 12, status: "ok", resetsAt: null, windowMs: null }],
				meta
			}],
		});
		react.seed(1, null);
		react.seed(2, 0);
		react.seed(3, new Set());
		react.seed(4, {});
		const widget = exports.Widget({ wide: true, t: tt });
		const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
		return JSON.stringify(providers.props.children[0]);
	};

	const international = render({ region: "https://api.z.ai", regionKind: "zai" });
	assert.match(international, /"children":"region\.zai"/, "the international version is badged");
	assert.match(international, /api\.z\.ai/, "the badge tooltip names the host");
	const china = render({ region: "https://open.bigmodel.cn" });
	assert.match(china, /"children":"region\.bigmodel"/, "older payloads derive the version from the base URL");
	assert.doesNotMatch(render({ attempts: [] }), /region\.(zai|bigmodel|custom)/, "an unknown version shows no badge");
});

test("the GLM settings card offers the version choice and reports the detected one", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		glmRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: { providers: { glm: { configured: true, credentialRef: "ZAI_API_KEY", region: "zai", baseUrl: "https://api.z.ai" } } },
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, {
		phase: "ready",
		at: 0,
		data: {
			providers: [{
				id: "glm",
				name: "GLM Code Plan",
				status: "ok",
				balance: null,
				windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 40, status: "ok", resetsAt: null, windowMs: null }],
				meta: { region: "https://api.z.ai", regionKind: "zai" }
			}]
		},
		error: null
	});

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /"key":"glm-region"/, "the GLM card carries the version selector");
	for (const kind of ["auto", "zai", "bigmodel", "custom"]) {
		assert.match(tree, new RegExp('"value":"' + kind + '"'), `the ${kind} option exists`);
	}
	assert.match(tree, /cfg\.status\.region: region\.zai/, "the status line reports the configured version");

	// The live-usage inset is an element at this level; render it directly to
	// check that it names the version the numbers came from.
	const glmProvider = {
		id: "glm",
		name: "GLM Code Plan",
		status: "ok",
		balance: null,
		windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 40, status: "ok", resetsAt: null, windowMs: null }],
		meta: { region: "https://api.z.ai", regionKind: "zai" }
	};
	const usageTree = JSON.stringify(exports.UsageSection({ t: (key) => key, enabled: true, provider: glmProvider, phase: "ready" }));
	assert.match(usageTree, /"children":"region\.zai"/, "live usage names the version that answered");
	assert.match(usageTree, /https:\/\/api\.z\.ai/, "the live usage row carries the host");

	const select = findType(page, "select")[0];
	assert.equal(select.props.value, "auto");
	select.props.onChange({ target: { value: "bigmodel" } });
	assert.equal(react.peek(1).glmRegion, "bigmodel", "choosing a version updates the form");
});

test("the GLM settings card names the auto-detected Code Plan version", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_CODING_CN_API_KEY",
		glmRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: {
			providers: {
				glm: {
					configured: true,
					credentialRef: "ZAI_CODING_CN_API_KEY",
					region: "auto",
					regionHint: "bigmodel",
					regionHintFrom: "route:zai-coding-cn"
				}
			}
		},
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, {
		phase: "ready",
		at: 0,
		data: { providers: [] },
		error: null
	});

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /cfg\.status\.region: region\.auto · region\.bigmodel/, "auto mode reports the inferred China version");
	assert.doesNotMatch(tree, /cfg\.status\.region: region\.auto"/, "auto mode is never a bare guess once the route is known");
});

test("the GLM settings card names where the answering credential came from", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "",
		glmRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: {
			providers: {
				glm: {
					configured: true,
					credentialRef: "ZAI_CODING_CN_API_KEY",
					credentialSource: "route",
					region: "auto",
					regionHint: "bigmodel",
					regionHintFrom: "route:zai-coding-cn"
				}
			}
		},
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, {
		phase: "ready",
		at: 0,
		data: { providers: [] },
		error: null
	});

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /ZAI_CODING_CN_API_KEY · cfg\.credential\.route/, "the status line says the model route chose the key");
	assert.match(tree, /"placeholder":"cfg\.credential\.auto"/, "an empty credential ref advertises auto selection");
});

test("both locales name the two GLM Code Plan versions", () => {
	const locales = [];
	loadExports().apply({
		effect: (fn) => fn(),
		locale: { register: (_ns, tables) => { locales.push(tables); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	const tables = locales[0];
	for (const key of [
		"region.auto",
		"region.zai",
		"region.bigmodel",
		"region.custom",
		"widget.region.title",
		"cfg.glm.region",
		"cfg.glm.region.auto",
		"cfg.glm.region.zai",
		"cfg.glm.region.bigmodel",
		"cfg.glm.region.custom",
		"cfg.status.region"
	]) {
		assert.ok(tables.zh[key], `zh ${key} exists`);
		assert.ok(tables.en[key], `en ${key} exists`);
	}
	assert.equal(tables.zh["region.zai"], "国际版");
	assert.equal(tables.zh["region.bigmodel"], "国内版");
	assert.equal(tables.en["region.zai"], "International");
	assert.equal(tables.en["region.bigmodel"], "China");
});

test("both locales name the Kimi Code and MiniMax plans and their two versions", () => {
	const locales = [];
	loadExports().apply({
		effect: (fn) => fn(),
		locale: { register: (_ns, tables) => { locales.push(tables); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	const tables = locales[0];
	for (const key of [
		"provider.kimi",
		"provider.minimax",
		"region.cn",
		"region.intl",
		"cfg.kimi.region",
		"cfg.kimi.region.auto",
		"cfg.kimi.region.intl",
		"cfg.kimi.region.cn",
		"cfg.kimi.region.custom",
		"cfg.minimax.region",
		"cfg.minimax.region.auto",
		"cfg.minimax.region.intl",
		"cfg.minimax.region.cn",
		"cfg.minimax.region.custom"
	]) {
		assert.ok(tables.zh[key], `zh ${key} exists`);
		assert.ok(tables.en[key], `en ${key} exists`);
	}
	assert.equal(tables.zh["region.cn"], "国内版");
	assert.equal(tables.zh["region.intl"], "国际版");
	assert.equal(tables.en["region.cn"], "China");
	assert.equal(tables.en["region.intl"], "International");
	// Each auto option says which host it asks first: the two vendors start on
	// opposite sides.
	assert.match(tables.zh["cfg.kimi.region.auto"], /国内版.*国际版/);
	assert.match(tables.zh["cfg.minimax.region.auto"], /国际版.*国内版/);
	assert.match(tables.en["cfg.kimi.region.auto"], /^Auto \(China → international\)$/);
	assert.match(tables.en["cfg.minimax.region.auto"], /^Auto \(international → China\)$/);
	assert.match(tables.zh["cfg.kimi.region.cn"], /api\.kimi\.com$/);
	assert.match(tables.en["cfg.kimi.region.intl"], /api\.kimi\.ai$/);
	assert.match(tables.zh["cfg.minimax.region.cn"], /api\.minimaxi\.com$/);
	assert.match(tables.en["cfg.minimax.region.intl"], /api\.minimax\.io$/);
	// The version tooltip names the vendor it belongs to, never GLM's.
	assert.equal(tables.zh["widget.region.title"], "{provider} 版本：{region}（{base}）");
	assert.equal(tables.en["widget.region.title"], "{provider} version: {region} ({base})");
	assert.match(tables.zh["cfg.summary"], /Kimi Code/);
	assert.match(tables.zh["cfg.summary"], /MiniMax/);
});

test("the Kimi Code and MiniMax cards name the plan version that answered and carry their own mark", () => {
	const exports = loadExports();
	const tt = (key, params) => (params ? key + ":" + JSON.stringify(params) : key);
	const render = (id, name, meta) => {
		react.reset();
		react.seed(0, {
			providers: [{
				id,
				name,
				status: "ok",
				account: null,
				plan: null,
				fallback: null,
				balance: null,
				windows: [{ key: "five-hour", labelKey: "window.five-hour", percent: 12, status: "ok", resetsAt: null, windowMs: null }],
				meta
			}],
		});
		react.seed(1, null);
		react.seed(2, 0);
		react.seed(3, new Set());
		react.seed(4, {});
		const widget = exports.Widget({ wide: true, t: tt });
		const providers = widget.props.children.find((child) => child && child.props && child.props.className === "dpu-providers");
		return JSON.stringify(providers.props.children[0]);
	};

	const kimi = render("kimi", "Kimi Code", { region: "https://api.kimi.com", regionKind: "cn" });
	assert.match(kimi, /"className":"dpu-provider-logo dpu-logo-kimi","aria-hidden":"true","children":"K"/, "the Kimi mark is its own initial");
	assert.match(kimi, /"children":"region\.cn"/, "the China version is badged");
	// The tooltip is a string inside the serialised tree, so its quotes are escaped.
	assert.match(kimi, /widget\.region\.title:\{\\"provider\\":\\"Kimi\\",\\"region\\":\\"region\.cn\\",\\"base\\":\\"https:\/\/api\.kimi\.com\\"\}/, "the tooltip names the vendor, the version and the host");
	assert.doesNotMatch(kimi, /region\.(zai|bigmodel)/, "a GLM version never reaches a Kimi card");

	const minimax = render("minimax", "MiniMax Coding Plan", { region: "https://api.minimax.io", regionKind: "intl" });
	assert.match(minimax, /"className":"dpu-provider-logo dpu-logo-minimax","aria-hidden":"true","children":"MM"/);
	assert.match(minimax, /"children":"region\.intl"/, "the international version is badged");
	assert.match(minimax, /\\"provider\\":\\"MiniMax\\",\\"region\\":\\"region\.intl\\",\\"base\\":\\"https:\/\/api\.minimax\.io\\"\}/);

	// No version in the payload means no badge: neither a guess from the host
	// alone nor another vendor's kind.
	for (const meta of [{}, { region: "https://api.kimi.com" }, { regionKind: "zai" }]) {
		assert.doesNotMatch(render("kimi", "Kimi Code", meta), /region\.(cn|intl|zai|bigmodel|custom)/);
	}
});

test("the Kimi Code and MiniMax settings cards offer the version choice and report the detected one", () => {
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "",
		glmRegion: "auto",
		kimiEnabled: true,
		kimiApiKeyEnv: "",
		kimiRegion: "auto",
		minimaxEnabled: true,
		minimaxApiKeyEnv: "",
		minimaxRegion: "auto",
		providerOrder: ["opencode-go", "command-code", "glm", "kimi", "minimax"]
	};
	react.reset();
	react.seed(0, {
		phase: "ready",
		revision: 3,
		value,
		detection: {
			providers: {
				kimi: { configured: true, credentialRef: "KIMI_API_KEY", credentialSource: "route", region: "auto", regionHint: "cn", regionHintFrom: "route:kimi-coding" },
				minimax: { configured: false, credentialRef: "MINIMAX_API_KEY", region: "intl", baseUrl: "https://api.minimax.io" }
			}
		},
		error: null
	});
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });

	const page = exports.SettingsPage({ t: (key) => key });
	const tree = JSON.stringify(page);
	assert.match(tree, /"key":"kimi-region"/, "the Kimi card carries the version selector");
	assert.match(tree, /"key":"minimax-region"/, "the MiniMax card carries the version selector");
	assert.match(tree, /"key":"glm-region"/, "the GLM card keeps its own");
	assert.match(tree, /cfg\.kimi\.region: region\.auto · region\.cn/, "auto mode reports the version the model route names");
	assert.match(tree, /cfg\.minimax\.region: region\.intl/, "a pinned region is reported as it is");
	assert.match(tree, /KIMI_API_KEY · cfg\.credential\.route/, "the status line says the model route chose the key");
	assert.match(tree, /cfg\.status\.notConfigured · cfg\.status\.enabled · MINIMAX_API_KEY · cfg\.minimax\.region/, "an unconfigured provider reports that first");
	assert.doesNotMatch(tree, /cfg\.kimi\.region: region\.auto"/, "auto mode is never a bare guess once the route is known");

	// Each selector lists exactly its vendor's versions and writes its own field.
	const selectors = findType(page, "select").filter((entry) => Array.isArray(entry.props.children));
	const options = (entry) => entry.props.children.map((option) => option.props.value).join(",");
	assert.equal(selectors.filter((entry) => options(entry) === "auto,zai,bigmodel,custom").length, 1, "GLM's versions stay GLM's");
	const twoHost = selectors.filter((entry) => options(entry) === "auto,intl,cn,custom");
	assert.equal(twoHost.length, 2, "Kimi Code and MiniMax each list the international and the China version");
	// Cards render in the saved order: Kimi first, then MiniMax.
	twoHost[1].props.onChange({ target: { value: "cn" } });
	assert.equal(react.peek(1).minimaxRegion, "cn", "the second two-host selector is MiniMax's");
	twoHost[0].props.onChange({ target: { value: "intl" } });
	assert.equal(react.peek(1).kimiRegion, "intl");
	assert.equal(react.peek(1).glmRegion, "auto", "another vendor's version field is untouched");
});

/** The reset-card switch's label and the lead select of a rendered settings page. */
function glmAutoRedeemControls(tree) {
	const label = findType(tree, "label").find((entry) => Array.isArray(entry.props.children)
		&& entry.props.children[1] === "cfg.glm.autoRedeem");
	const select = findType(tree, "select").find((entry) => Array.isArray(entry.props.children)
		&& entry.props.children.map((option) => option.props.value).join(",") === "5m,1h,6h,24h,72h");
	return { label: label ?? null, select: select ?? null };
}

test("the GLM settings card offers the reset-card switch and its lead", () => {
	const exports = loadExports();
	const descriptor = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		glmRegion: "auto",
		glmResetAutoUse: true,
		glmResetAutoUseBefore: "5m",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const render = (value, form) => {
		react.reset();
		react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
		// An unseeded form slot starts from the bundle's own defaults.
		if (form !== undefined) react.seed(1, form);
		react.seed(2, { save: false, reload: false });
		react.seed(3, null);
		react.seed(4, null);
		react.seed(5, { phase: "idle", data: null, error: null });
		return exports.SettingsPage({ t: (key) => key });
	};

	const page = render(descriptor, descriptor);
	const tree = JSON.stringify(page);
	const { label, select } = glmAutoRedeemControls(page);
	assert.ok(label !== null, "the GLM card carries the reset-card switch");
	assert.ok(select !== null, "the lead is chosen beside the switch");
	assert.equal((tree.match(/"key":"glm-auto-redeem"/g) ?? []).length, 1, "only the GLM card gets the row");
	assert.equal(label.props.children[0].props.checked, true, "an explicit choice is respected");
	assert.equal(select.props.value, "5m", "five minutes is the default lead");
	assert.deepEqual(select.props.children.map((option) => option.props.children), [
		"glm.reset.lead.5m", "glm.reset.lead.1h", "glm.reset.lead.6h", "glm.reset.lead.24h", "glm.reset.lead.72h"
	], "the leads run from five minutes to three days");
	assert.equal(select.props.disabled, false);
	assert.match(tree, /cfg\.glm\.autoRedeemHint/, "the card says a use cannot be undone");

	select.props.onChange({ target: { value: "1h" } });
	assert.equal(react.peek(1).glmResetAutoUseBefore, "1h", "choosing a lead updates the form");
	label.props.children[0].props.onChange({ target: { checked: false } });
	assert.equal(react.peek(1).glmResetAutoUse, false, "the switch updates the form");

	// A descriptor from an older host half carries neither field: the page
	// does not assume consent to spend cards.
	const legacy = { ...descriptor };
	delete legacy.glmResetAutoUse;
	delete legacy.glmResetAutoUseBefore;
	const fallback = glmAutoRedeemControls(render(legacy));
	assert.equal(fallback.label.props.children[0].props.checked, false, "an older host without consent defaults to off");
	assert.equal(fallback.select.props.value, "5m", "a legacy descriptor keeps the default lead");

	// A disabled GLM card has nothing to spend with.
	const paused = { ...descriptor, glmEnabled: false };
	const off = glmAutoRedeemControls(render(paused, paused));
	assert.equal(off.label.props.children[0].props.disabled, true, "the switch follows the provider's enabled state");
	assert.equal(off.select.props.disabled, true, "so does the lead");
});

test("saving the GLM card writes the reset-card switch and its lead", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		glmRegion: "auto",
		glmResetAutoUse: true,
		glmResetAutoUseBefore: "5m",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const saved = { ...value, glmResetAutoUse: false, glmResetAutoUseBefore: "1h" };
	const settings = (revision, descriptor) => ({ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision, value: descriptor, detection: null } });
	const usage = { status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } };
	const net = installFetch([
		settings(3, value), usage,
		{ status: 200, body: { ok: true, revision: 4 } },
		settings(4, saved), usage
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: (key) => key });
		const { label, select } = glmAutoRedeemControls(engine.tree);
		assert.ok(label !== null && select !== null, "the mounted page carries both controls");
		select.props.onChange({ target: { value: "1h" } });
		label.props.children[0].props.onChange({ target: { checked: false } });
		await engine.paint();

		const save = findType(engine.tree, "button").find((button) => button.props.children === "cfg.save");
		assert.ok(save, "the page offers a save button once the form is dirty");
		await save.props.onClick();
		await engine.paint();

		const writes = net.requests.filter((request) => request.init.method === "POST");
		assert.equal(writes.length, 1, "one settings write");
		assert.equal(writes[0].url, "/provider-usage/settings");
		assert.deepEqual(JSON.parse(writes[0].init.body), {
			patch: { glmResetAutoUse: false, glmResetAutoUseBefore: "1h" },
			expectedRevision: 3
		}, "only the two reset-card fields are written, against the loaded revision");
		assert.equal(net.requests.length, 5, "the page re-reads settings and usage after saving");
		assert.equal(engine.peek(1).glmResetAutoUse, false, "the form follows the saved descriptor");
		assert.equal(engine.peek(1).glmResetAutoUseBefore, "1h");
	} finally {
		net.restore();
		resetTimers();
		engine.unmount();
	}
});

test("a failed reload after a successful save still reports the save", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		glmRegion: "auto",
		glmResetAutoUse: true,
		glmResetAutoUseBefore: "5m",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const usage = { status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } };
	const net = installFetch([
		{ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision: 3, value, detection: null } },
		usage,
		{ status: 200, body: { ok: true, revision: 4 } },
		// The follow-up read fails: the write already succeeded.
		{ status: 500, body: { ok: false, error: "boom" } },
		usage
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: (key) => key });
		const { select } = glmAutoRedeemControls(engine.tree);
		select.props.onChange({ target: { value: "1h" } });
		await engine.paint();
		const save = findType(engine.tree, "button").find((button) => button.props.children === "cfg.save");
		await save.props.onClick();
		await engine.paint();
		const tree = JSON.stringify(engine.tree);
		assert.match(tree, /cfg\.saved/, "the successful write is still confirmed");
		assert.doesNotMatch(tree, /cfg\.loadFailed/, "a failing follow-up read does not replace the page with an error");
		assert.ok(findType(engine.tree, "button").some((button) => button.props.children === "cfg.save"), "the form stays usable");
	} finally {
		net.restore();
		resetTimers();
		engine.unmount();
	}
});

test("both locales word the automatic use of a reset card", () => {
	const locales = [];
	loadExports().apply({
		effect: (fn) => fn(),
		locale: { register: (_ns, tables) => { locales.push(tables); return () => {}; } },
		slots: { inject: (_name, callback) => { callback(); }, register: () => () => {} }
	});
	const tables = locales[0];
	for (const key of [
		"glm.reset.autoIn",
		"glm.reset.autoUsed",
		"glm.reset.autoMark",
		"glm.reset.autoPolicy",
		"glm.reset.autoOff",
		"glm.reset.autoUsedAt",
		"glm.reset.autoFailed",
		"glm.reset.autoFailedShort",
		"glm.reset.lead.5m",
		"glm.reset.lead.1h",
		"glm.reset.lead.6h",
		"glm.reset.lead.24h",
		"glm.reset.lead.72h",
		"cfg.glm.autoRedeem",
		"cfg.glm.autoRedeemHint"
	]) {
		assert.ok(tables.zh[key], `zh ${key} exists`);
		assert.ok(tables.en[key], `en ${key} exists`);
	}
	// The lead labels are bare durations: the sentence around them owns the wording.
	assert.equal(tables.zh["glm.reset.lead.5m"], "5 分钟");
	assert.equal(tables.en["glm.reset.lead.5m"], "5 minutes");
	assert.equal(tables.zh["glm.reset.lead.72h"], "3 天");
	assert.equal(tables.en["glm.reset.lead.72h"], "3 days");
	assert.equal(tables.zh["glm.reset.autoUsed"], "已自动用 {n} 张");
	assert.equal(tables.en["glm.reset.autoUsed"], "{n} used automatically");
});

test("a failed usage refresh keeps the stale numbers, the stamp and the error line", () => {
	// The page must degrade to "stale numbers + error line + old stamp", never
	// to a blank card that hides the last known percentages.
	const exports = loadExports();
	const value = {
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const t = (key) => key;
	const provider = usageBody(42).providers[0];

	// UsageSection: the error line renders above the stale rows.
	react.reset();
	const section = JSON.stringify(exports.UsageSection({ t, enabled: true, phase: "error", error: "network gone", provider }));
	assert.match(section, /cfg\.usage\.loadFailed/, "the error line renders above the stale rows");
	assert.match(section, /42%/, "the stale rows stay visible");

	// A failed refresh over stale-but-unusable data: the error is all that is
	// left, and it must not read as plain "no data".
	react.reset();
	const empty = JSON.stringify(exports.UsageSection({ t, enabled: true, phase: "error", error: "boom", provider: { ...provider, windows: [null] } }));
	assert.match(empty, /cfg\.usage\.loadFailed/, "unusable stale data still shows the failure");
	assert.doesNotMatch(empty, /cfg\.usage\.noData/, "a failed read is not reported as plain no-data");

	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "error", data: usageBody(42), error: "network gone", at: 1234567890000 });
	const flat = JSON.stringify(exports.SettingsPage({ t }));
	assert.match(flat, /cfg\.usage\.updatedAt/, "the updated stamp survives a failed refresh");
	assert.match(flat, /"phase":"error","error":"network gone"/, "the cards receive the error phase with the stale snapshot");
	assert.match(flat, /"percent":42/, "the stale snapshot travels into the cards");
});

test("additional accounts edit vendor-bound refs, aliases, local snapshots and live usage in one revision", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const environment = { vendor: "DEEPSEEK", alias: "OLD", ref: "DSH_QUOTA_DEEPSEEK_KEY_OLD", enabled: true };
	const initial = { codex: false, claude: false, accounts: [environment] };
	const saved = {
		codex: true, claude: true, accounts: [
			{ vendor: "OPENROUTER", alias: "WORK", ref: "OPENROUTER_BILLING_KEY", enabled: true },
			{ vendor: "VERCEL", alias: "", ref: "DSH_QUOTA_VERCEL_KEY", enabled: false },
			{ vendor: "KIMI_CN", alias: "", ref: "KIMI_WORK", enabled: true }
		]
	};
	const net = installFetch([
		{ status: 200, body: { revision: 3, value: { extraAccounts: null }, extraAccounts: initial,
			detection: { providers: { kimi: { configured: true, credentialRef: "KIMI_WORK" } } } } },
		{ status: 502, body: { providers: [{ id: "deepseek:OLD", status: "error", error: "fixture failure" }] } },
		{ status: 200, body: { ok: true, revision: 4 } },
		{ status: 200, body: { revision: 4, value: { extraAccounts: saved } } },
		{ status: 200, body: { providers: [
			{ id: "openrouter:WORK", status: "ok", balance: { amount: 10, currency: "USD" }, windows: [] },
			{ id: "claude-local", status: "ok", windows: [], meta: { snapshotAt: "2026-12-10T18:00:00Z" } }
		] } }
	]);
	const listed = () => findClassName(engine.tree, "dpu-listed-accounts");
	const section = () => findClassName(engine.tree, "dpu-extra-accounts");
	const button = label => findType(engine.tree, "button").find(node => node.props.children === label);
	const controls = type => findType(section(), "input").filter(input => input.props.type === type);
	const change = async (control, value) => {
		control.props.onChange({ target: { value, checked: value } });
		await engine.paint();
	};
	const press = async label => {
		await button(label).props.onClick();
		await engine.paint();
	};
	try {
		await engine.mount(exports.SettingsPage, { t: key => key });
		assert.deepEqual(engine.peek(1).extraAccounts, initial);
		assert.equal(findType(listed(), exports.UsageSection).find(section => section.props.provider?.id === "deepseek:OLD").props.provider.error, "fixture failure");
		assert.doesNotMatch(JSON.stringify(engine.tree), /cfg.unsaved/);
		const add = async vendor => {
			await change(findType(section(), "select")[0], vendor);
			await press("extra.add");
		};
		findType(listed(), "button").filter(node => node.props.children === "extra.remove").at(-1).props.onClick();
		await engine.paint();
		await add("OPENROUTER");
		await change(controls("text")[0], "work");
		assert.equal(controls("text")[1].props.value, "DSH_QUOTA_OPENROUTER_KEY_WORK");
		await change(controls("text")[1], "DEEPSEEK_PRIVATE_KEY");
		assert.equal(button("cfg.save").props.disabled, true);
		await press("cfg.save");
		assert.equal(net.requests.length, 2, "wrong-vendor credential cannot be submitted");
		await change(controls("text")[1], "OPENROUTER_BILLING_KEY");
		await add("VERCEL");
		await change(controls("checkbox")[1], false);
		await add("KIMI_INTL");
		const vendors = findType(section(), "select");
		assert.deepEqual(findType(vendors[0], "option").map(item => item.props.value).filter(Boolean).sort(), [
			"COMMAND_CODE", "DEEPSEEK", "GITHUB_COPILOT", "GLM_CN", "GLM_INTL", "KIMI_CN", "KIMI_INTL",
			"MINIMAX_CN", "MINIMAX_INTL", "MOONSHOT_CN", "MOONSHOT_INTL", "OPENCODE_GO", "OPENROUTER",
			"QWEN_TOKEN_PLAN_INDIVIDUAL_CN", "QWEN_TOKEN_PLAN_INDIVIDUAL_INTL", "QWEN_TOKEN_PLAN_TEAM_CN", "QWEN_TOKEN_PLAN_TEAM_INTL", "VERCEL",
			"XIAOMI", "XIAOMI_TOKEN_PLAN_AMS", "XIAOMI_TOKEN_PLAN_CN", "XIAOMI_TOKEN_PLAN_SGP"
		]);
		assert.equal(controls("text")[4].props.value, "ACCOUNT_2", "a detected account already occupies the default slot");
		await change(controls("text")[4], "");
		await change(findType(section(), "select")[1], "KIMI_CN");
		assert.equal(controls("text")[5].props.value, "DSH_QUOTA_KIMI_CN_KEY", "a vendor switch resets the ref");
		assert.match(JSON.stringify(findType(section(), "datalist")[2]), /KIMI_WORK/);
		await change(controls("text")[5], "KIMI_WORK");
		await change(controls("checkbox")[3], true);
		await change(controls("checkbox")[4], true);
		assert.match(JSON.stringify(section()), /dsh-quota-claude/);
		assert.equal(button("cfg.save").props.disabled, false);
		await press("cfg.save");
		assert.deepEqual(JSON.parse(net.requests[2].init.body), { expectedRevision: 3, patch: { extraAccounts: saved } });
		assert.equal(net.requests.at(-1).url, "/provider-usage/usage?refresh=1");
		assert.doesNotMatch(JSON.stringify(engine.tree), /cfg.unsaved/);
		assert.equal(findType(listed(), exports.UsageSection)[0].props.provider.balance.amount, 10);
		assert.match(JSON.stringify(listed()), /2026-12-10T18:00:00Z/);
		assert.equal(findType(listed(), "datalist").length, 3);
		assert.equal(findType(section(), "datalist").length, 0);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
	}
});

test("extra account validation enforces unique aliases and the 16-account limit, including disabled rows", () => {
	const exports = loadExports();
	const accounts = Array.from({ length: 16 }, (_, index) => ({
		vendor: "OPENROUTER", alias: "A" + index, ref: "OPENROUTER_KEY_" + index, enabled: false
	}));
	const value = { extraAccounts: { codex: false, claude: false, accounts } };
	const render = () => {
		react.reset();
		react.seed(0, { phase: "ready", revision: 1, value });
		react.seed(1, exports.formFromValue(value));
		return exports.SettingsPage({ t: key => key });
	};
	const button = label => findType(render(), "button").find(node => node.props.children === label);
	const picker = findClassName(render(), "dpu-extra-accounts");
	assert.equal(findType(picker, "option").find(node => node.props.value === "OPENROUTER").props.disabled, true);
	assert.equal(button("cfg.save").props.disabled, false);
	accounts[0].alias = "A1";
	assert.equal(button("cfg.save").props.disabled, true);
	assert.match(JSON.stringify(render()), /extra.duplicate/);
	accounts[0].alias = "_INVALID";
	assert.match(JSON.stringify(render()), /extra.invalidAlias/);
	accounts[0].alias = "";
	accounts[0].ref = "sk-fixture";
	assert.match(JSON.stringify(render()), /extra.invalidRef/);
});

test("settings list groups detected, saved and missing providers without enabling suggestions", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const extraAccounts = { codex: false, claude: false, accounts: [
		{ vendor: "VERCEL", ref: "AI_GATEWAY_API_KEY", alias: "TEAM", enabled: false }
	] };
	const net = installFetch([
		{ status: 200, body: { revision: 2, value: { extraAccounts }, detection: {
			providers: {
				deepseek: { configured: true }, glm: { configured: false, credentialRef: "ZAI_API_KEY" },
				"opencode-go": { configured: false, console: { configured: true } }
			},
			extras: { codex: true, claude: false, suggestions: [
				{ vendor: "OPENROUTER", ref: "OPENROUTER_API_KEY" },
				{ vendor: "VERCEL", ref: "AI_GATEWAY_API_KEY" }
			] }
		} } },
		{ status: 200, body: { providers: [] } }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: key => key });
		const group = name => findClassName(engine.tree, name);
		const listed = group("dpu-listed-accounts");
		const more = group("dpu-extra-accounts");
		const list = group("dpu-provider-list");
		assert.deepEqual(list.props.children, [listed, more], "one list with an inline disclosure after saved accounts");
		assert.equal(findType(engine.tree, "summary").filter(node => node.props.children === "extra.title").length, 1);
		assert.doesNotMatch(JSON.stringify(engine.tree), /extra\.jump/);
		assert.equal(more.type, "details");
		assert.ok(!more.props.open);
		assert.match(JSON.stringify(listed), /DEEPSEEK_API_KEY/);
		assert.match(JSON.stringify(listed), /OPENCODE_GO_API_KEY/);
		assert.doesNotMatch(JSON.stringify(listed), /ZAI_API_KEY|Claude Code/);
		assert.doesNotMatch(JSON.stringify(more), /ZAI_API_KEY|KIMI_API_KEY/, "no fixed fields for missing vendors");
		assert.equal(findType(more, "option").filter(node => node.props.value === "KIMI_CN").length, 1);
		assert.match(JSON.stringify(more), /Claude Code/);
		assert.match(JSON.stringify(listed), /Codex/);
		assert.deepEqual(engine.peek(1).extraAccounts, extraAccounts);
		const use = findType(listed, "button").filter(node => node.props.children === "extra.use");
		assert.equal(use.length, 1, "already linked credentials are not offered twice");
		use[0].props.onClick();
		await engine.paint();
		assert.equal(engine.peek(1).extraAccounts.accounts[1].ref, "OPENROUTER_API_KEY");
		assert.equal(net.requests.length, 2, "linking still requires an explicit save");
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
	}
});

test("every online provider uses the same add and remove controls with no fixed account rows", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const net = installFetch([
		{ status: 200, body: { revision: 1, value: {}, extraAccounts: { codex: false, claude: false, accounts: [] }, detection: { providers: {} } } },
		{ status: 200, body: { providers: [] } }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: key => key });
		const more = () => findClassName(engine.tree, "dpu-extra-accounts");
		const cards = () => findType(more(), "div").filter(node => node.props.className === "dpu-account-card");
		const select = () => findType(more(), "select")[0];
		const click = async (node, label) => {
			findType(node, "button").find(button => button.props.children === label).props.onClick();
			await engine.paint();
		};
		const vendors = findType(select(), "option").map(option => option.props.value).filter(Boolean);
		assert.equal(vendors.length, 22);
		for (const vendor of vendors) {
			assert.equal(cards().length, 0, vendor);
			select().props.onChange({ target: { value: vendor } });
			await engine.paint();
			await click(more(), "extra.add");
			await click(more(), "extra.add");
			assert.equal(cards().length, 2, vendor);
			for (const card of cards()) {
				assert.equal(findType(card, "input").filter(input => input.props.type === "text").length, 2, vendor);
				assert.ok(findType(card, "input").some(input => input.props.type === "checkbox"));
			}
			await click(cards()[0], "extra.remove");
			await click(cards()[0], "extra.remove");
		}
		assert.equal(cards().length, 0);
		assert.equal(net.requests.length, 2);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
	}
});

test("editing saved accounts in place retains credential names across alias and region changes", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const accounts = [
		{ vendor: "KIMI_CN", alias: "A", ref: "DSH_QUOTA_KIMI_CN_KEY_A", enabled: false },
		{ vendor: "MINIMAX_INTL", alias: "B", ref: "MINIMAX_WORK", enabled: true },
		{ vendor: "GLM_INTL", alias: "C", ref: "DSH_QUOTA_GLM_INTL_KEY_C", enabled: false },
		{ vendor: "OPENROUTER", alias: "D", ref: "DSH_QUOTA_OPENROUTER_KEY_D", enabled: true },
		{ vendor: "XIAOMI_TOKEN_PLAN_CN", alias: "E", ref: "DSH_QUOTA_XIAOMI_TOKEN_PLAN_CN_KEY_E", enabled: true },
		{ vendor: "MOONSHOT_INTL", alias: "F", ref: "MOONSHOT_API_KEY", enabled: false },
		{ vendor: "XIAOMI", alias: "G", ref: "XIAOMI_API_KEY", enabled: true }
	];
	const initial = { codex: false, claude: false, accounts };
	const changed = { ...initial, accounts: accounts.map((row, i) => ({
		...row, alias: "NEW_" + row.alias, vendor: ["KIMI_INTL", "MINIMAX_CN", "GLM_CN", "OPENROUTER", "XIAOMI_TOKEN_PLAN_AMS", "MOONSHOT_CN", "XIAOMI"][i]
	})) };
	const net = installFetch([
		{ status: 200, body: { revision: 1, value: { extraAccounts: initial } } },
		{ status: 200, body: { providers: [] } },
		{ status: 200, body: { revision: 2 } },
		{ status: 200, body: { revision: 2, value: { extraAccounts: changed } } },
		{ status: 200, body: { providers: [] } }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: key => key });
		const card = i => findType(findClassName(engine.tree, "dpu-listed-accounts"), "div")
			.filter(el => el.props.className === "dpu-account-card")[i];
		const edit = async (control, value) => {
			control.props.onChange({ target: { value } });
			await engine.paint();
		};
		for (const [i, row] of changed.accounts.entries()) {
			await edit(findType(card(i), "input").find(el => el.props.placeholder === "WORK"), row.alias);
			if (accounts[i].vendor !== row.vendor) await edit(findType(card(i), "select")[0], row.vendor);
			assert.equal(findType(card(i), "input").at(-1).props.value, accounts[i].ref);
		}
		assert.deepEqual(engine.peek(1).extraAccounts, changed);
		assert.match(JSON.stringify(card(0)), /extra.editHint/);
		const save = findType(engine.tree, "button").find(node => node.props.children === "cfg.save");
		assert.equal(save.props.disabled, false);
		await save.props.onClick();
		await engine.paint();
		assert.deepEqual(JSON.parse(net.requests[2].init.body), { expectedRevision: 1, patch: { extraAccounts: changed } });
		assert.deepEqual(engine.peek(1).extraAccounts, changed);
		assert.doesNotMatch(JSON.stringify(card(0)), /extra.editHint/);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
	}
});

test("selecting a standard region for a custom GLM account clears the override and spending permission together", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = {
		glmBaseUrl: "https://example.com/glm", glmRegion: "zai", glmResetAutoUse: true,
		primaryAccounts: [{ id: "glm", alias: "WORK", removed: false }],
		extraAccounts: { codex: false, claude: false, accounts: [] }
	};
	const patch = { glmBaseUrl: "", glmRegion: "zai", glmResetAutoUse: false };
	const net = installFetch([
		{ status: 200, body: { revision: 1, value } },
		{ status: 200, body: { providers: [] } },
		{ status: 200, body: { revision: 2 } },
		{ status: 200, body: { revision: 2, value: { ...value, ...patch } } },
		{ status: 200, body: { providers: [] } }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: key => key });
		const picker = () => findType(findClassName(engine.tree, "dpu-listed-accounts"), "select")[0];
		assert.equal(picker().props.value, "custom");
		assert.doesNotMatch(JSON.stringify(engine.tree), /cfg.unsaved/);
		picker().props.onChange({ target: { value: "zai" } });
		await engine.paint();
		assert.match(JSON.stringify(engine.tree), /extra.overrideHint/);
		await findType(engine.tree, "button").find(node => node.props.children === "cfg.save").props.onClick();
		await engine.paint();
		assert.deepEqual(JSON.parse(net.requests[2].init.body).patch, patch);
		assert.equal(picker().props.value, "zai");
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
	}
});

test("account search, edit and section navigation retain drafts and protect reloads", async () => {
	const engine = createHookEngine();
	const { SettingsPage } = loadExportsWith(engine);
	resetTimers();
	const extraAccounts = { codex: false, claude: false, accounts: [
		{ vendor: "OPENROUTER", alias: "WORK", ref: "OPENROUTER_WORK", enabled: true },
		{ vendor: "VERCEL", alias: "HOME", ref: "AI_GATEWAY_API_KEY", enabled: false }
	] };
	const net = installFetch([
		{ status: 200, body: { value: {}, extraAccounts, revision: 1 } },
		{ status: 200, body: { providers: [] } }
	]);
	const previous = window.confirm;
	let confirmations = 0;
	window.confirm = () => { confirmations++; return false; };
	const group = name => findClassName(engine.tree, name);
	const cards = () => findType(group("dpu-listed-accounts"), "div").filter(node => node.props.className === "dpu-account-card");
	const search = async value => {
		findType(engine.tree, "input").find(field => field.props.type === "search").props.onChange({ target: { value } });
		await engine.paint();
	};
	const click = async label => {
		await findType(engine.tree, "button").find(button => button.props.children === label).props.onClick();
		await engine.paint();
	};
	try {
		await engine.mount(SettingsPage, { t: key => key });
		assert.equal(cards().length, 2);
		assert.equal(group("dpu-edit-account"), null);
		for (const card of cards()) {
			const header = card.props.children[0];
			const actions = header.props.children.at(-1).props.children;
			assert.equal(actions[0].props.children[1], "cfg.enabled");
			assert.equal(actions[1].props.children, "extra.remove");
			assert.ok(findType(card, "input").some(input => input.props.placeholder === "WORK"));
		}
		await search("  wOrK ");
		assert.equal(cards().length, 1);
		const alias = () => findType(cards()[0], "input").find(field => field.props.placeholder === "WORK");
		alias().props.onChange({ target: { value: "studio" } });
		await engine.paint();
		assert.equal(alias().props.value, "STUDIO");
		const nav = () => findType(group("dpu-settings-nav"), "button");
		nav()[1].props.onClick();
		await engine.paint();
		assert.equal(nav()[1].props["aria-pressed"], true);
		assert.equal(group("dpu-save-bar").props.style.display, "none");
		nav()[0].props.onClick();
		await engine.paint();
		assert.equal(group("dpu-save-bar").props.style.position, "sticky");
		await click("cfg.reload");
		assert.equal(confirmations, 1);
		assert.equal(alias().props.value, "STUDIO");
		await search("no match");
		assert.equal(cards().length, 0);
		await click("cfg.clearSearch");
		assert.equal(cards().length, 2);
		await search("vercel");
		assert.equal(cards().length, 1);
		assert.match(JSON.stringify(cards()), /HOME/);
		assert.equal(net.requests.length, 2);
	} finally {
		engine.unmount();
		net.restore();
		resetTimers();
		if (previous === undefined) delete window.confirm;
		else window.confirm = previous;
	}
});
