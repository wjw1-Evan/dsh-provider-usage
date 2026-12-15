// Settings page: failover status and its master switch, the live usage
// section, the console/balance guides, referral rows and the GLM Code Plan
// credential and version reporting.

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
	assert.match(tree, /https:\/\/zcode\.z\.ai\/invite\/SMBZKGEF/, "the invitation URL is rendered in the GLM card");
	assert.match(tree, /dpu-provider-logo/, "provider cards carry the colored mark");
	assert.match(tree, /"children":"GLM"/, "the GLM mark uses the short label");
	assert.match(tree, /"key":"invite"/, "the GLM card gets the invite row");
});

test("the settings page renders failover status with its master switch", () => {
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const status = {
		enabled: true,
		auto: true,
		chain: [{ provider: "p2", model: "m2" }, { provider: "p3", model: "m3", usage: "glm" }],
		balancePolicy: "never",
		current: { provider: "p3", model: "m3", usage: "glm", at: "2026-12-03T10:00:00.000Z" },
		health: [{ provider: "glm", code: "QUOTA", source: "error", strikes: 1, blocked: true, halfOpen: false, blockedUntil: "2026-12-04T00:00:00.000Z", probeUntil: null, lastFailureAt: "2026-12-03T10:00:00.000Z", message: "quota" }],
		active: [],
		lastDecision: null,
		lastError: null
	};
	// Slots: state, form, busy, message, draggingId, usage, failover.
	react.reset();
	react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });
	react.seed(6, { phase: "ready", data: status, error: null, at: Date.now() });

	const tree = JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	assert.match(tree, /cfg\.failover\.title/);
	assert.match(tree, /cfg\.failover\.autoBadge/);
	assert.match(tree, /cfg\.failover\.turnOff/, "the switch can turn failover off");
	assert.doesNotMatch(tree, /cfg\.failover\.runtimeOff/, "an enabled switch does not claim the runtime is missing");
	assert.match(tree, /cfg\.failover\.chain/);
	assert.match(tree, /1\. p2\/m2/, "automatic candidates are listed as text");
	assert.match(tree, /2\. p3\/m3/);
	assert.match(tree, /cfg\.failover\.currentNow/, "the provider currently in use is shown");
	assert.match(tree, /p3\/m3/, "the current route names the provider and model");
	assert.doesNotMatch(tree, /"value":"p2"/, "the chain is not an editable input");
	assert.match(tree, /QUOTA/, "live health is shown next to the chain");
	assert.match(tree, /cfg\.failover\.reset/, "the health reset control is available");

	// Turning the switch off persists in the descriptor value and renders the
	// off badge plus the explanation, not the misleading "runtime missing" line.
	react.reset();
	react.seed(0, { phase: "ready", revision: 4, value: { ...value, failoverEnabled: false }, detection: null, error: null });
	react.seed(1, { ...value, failoverEnabled: false });
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });
	react.seed(6, { phase: "ready", data: { ...status, enabled: false, current: null }, error: null, at: Date.now() });
	const offTree = JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	assert.match(offTree, /cfg\.failover\.offBadge/, "the card shows the off state");
	assert.match(offTree, /cfg\.failover\.turnOn/, "the switch can turn failover back on");
	assert.match(offTree, /cfg\.failover\.disabledHint/, "the off state explains that requests stay put");
	assert.doesNotMatch(offTree, /cfg\.failover\.runtimeOff/, "a user-off state is not reported as a missing runtime");
});

test("the settings page counts every conversation that is on a fallback", () => {
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const status = {
		enabled: true,
		auto: true,
		chain: [{ provider: "p2", model: "m2" }],
		balancePolicy: "never",
		current: { provider: "p2", model: "m2" },
		health: [],
		active: [
			{ sessionId: "chat-a", primary: { provider: "p1", model: "m1" }, active: { provider: "p2", model: "m2" }, reason: "quota", synced: true },
			{ sessionId: "chat-b", primary: { provider: "p3", model: "m3" }, active: { provider: "p2", model: "m2" }, reason: "auth", synced: true },
			{ sessionId: "chat-c", primary: { provider: "p1", model: "m1" }, active: null, reason: "recovered", synced: false }
		],
		lastDecision: null,
		lastError: null
	};
	react.reset();
	react.seed(0, { phase: "ready", revision: 5, value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });
	react.seed(6, { phase: "ready", data: status, error: null, at: Date.now() });
	const tree = JSON.stringify(exports.SettingsPage({ t: (key, params) => (params ? key + JSON.stringify(params) : key) }));
	assert.match(tree, /cfg\.failover\.activeManyNow/, "every conversation on a fallback is reported together");
	assert.match(tree, /p2\/m2, p2\/m2/, "only the two conversations on a fallback are listed");
	assert.doesNotMatch(tree, /cfg\.failover\.activeNow/, "a single-session line would hide the second conversation");
});

test("the settings page lists every live model instead of one current route", () => {
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const status = {
		enabled: true,
		auto: true,
		chain: [],
		balancePolicy: "never",
		current: { provider: "p1", model: "m1" },
		currentSessions: [
			{ sessionId: "chat-a", provider: "p1", model: "m1", usage: "p1", running: true, at: "2026-12-11T07:00:00.000Z" },
			{ sessionId: "chat-b", provider: "p3", model: "m3", usage: "p3", running: false, at: "2026-12-11T06:59:00.000Z" }
		],
		health: [],
		active: [],
		lastDecision: null,
		lastError: null
	};
	react.reset();
	react.seed(0, { phase: "ready", revision: 6, value, detection: null, error: null });
	react.seed(1, value);
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "idle", data: null, error: null });
	react.seed(6, { phase: "ready", data: status, error: null, at: Date.now() });
	const tree = JSON.stringify(exports.SettingsPage({ t: (key, params) => (params ? key + JSON.stringify(params) : key) }));
	assert.match(tree, /cfg\.failover\.currentManyNow/, "both conversations are reported");
	assert.match(tree, /p1\/m1, p3\/m3/, "every live route is named");
	assert.doesNotMatch(tree, /cfg\.failover\.currentNow/, "the single-current line would hide the second conversation");
});

test("the settings page degrades gracefully when the host status route fails", () => {
	const exports = loadExports();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		opencodeGoApiKeyEnv: "OPENCODE_GO_API_KEY",
		commandCodeEnabled: true,
		commandCodeApiKeyEnv: "COMMANDCODE_API_KEY",
		glmEnabled: true,
		glmApiKeyEnv: "ZAI_API_KEY",
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const render = (fallback) => {
		react.reset();
		react.seed(0, { phase: "ready", revision: 3, value, detection: null, error: null });
		react.seed(1, value);
		react.seed(2, { save: false, reload: false, failover: false });
		react.seed(3, null);
		react.seed(4, null);
		react.seed(5, {
			phase: "ready",
			data: { providers: [], enabled: [], providerOrder: [], failover: fallback },
			error: null
		});
		react.seed(6, { phase: "error", data: null, error: "cannot get property \"llm\" without inject", at: null });
		return JSON.stringify(exports.SettingsPage({ t: (key) => key }));
	};

	// A new client talking to an older host half only receives the reduced
	// usage snapshot. It must not surface the raw internal error, and it must
	// not pretend the candidate chain is empty.
	const staleTree = render({ enabled: false });
	assert.match(staleTree, /cfg\.failover\.partial/, "a reduced snapshot asks for a restart");
	assert.match(staleTree, /cfg\.failover\.turnOff/, "the master switch remains usable");
	assert.doesNotMatch(staleTree, /cfg\.failover\.runtimeOff/, "a reduced snapshot is not misreported as off");
	assert.doesNotMatch(staleTree, /cfg\.failover\.statusUnavailable/, "the fallback answers without the unavailable notice");
	assert.doesNotMatch(staleTree, /cannot get property/, "no internal error text leaks into the UI");
	assert.doesNotMatch(staleTree, /cfg\.failover\.chain/, "an incomplete snapshot does not render a misleading empty chain");
	assert.doesNotMatch(staleTree, /cfg\.failover\.health/, "an incomplete snapshot does not render empty health");

	const partialTree = render({ enabled: true });
	assert.match(partialTree, /cfg\.failover\.partial/, "an incomplete but enabled snapshot asks for a restart");
	assert.doesNotMatch(partialTree, /cfg\.failover\.runtimeOff/, "an enabled snapshot is not reported as off");
	assert.doesNotMatch(partialTree, /cfg\.failover\.statusUnavailable/, "the fallback answers without the unavailable notice");
	assert.doesNotMatch(partialTree, /cfg\.failover\.chain/, "the chain stays hidden until the full snapshot arrives");

	// With no fallback either, the card still must not echo the host's internal
	// inject error anywhere in the rendered tree.
	const downTree = render(null);
	assert.match(downTree, /cfg\.failover\.statusUnavailable/, "a total status failure shows the generic retry hint");
	assert.doesNotMatch(downTree, /cannot get property/, "the internal error is never used as visible copy");
	assert.doesNotMatch(downTree, /cfg\.failover\.partial/, "a missing fallback is not described as a partial snapshot");
});

test("the settings page toggles failover through the settings patch", async () => {
	const engine = createHookEngine();
	const exports = loadExportsWith(engine);
	resetTimers();
	const value = {
		failoverEnabled: true,
		opencodeGoEnabled: true,
		commandCodeEnabled: true,
		glmEnabled: true,
		providerOrder: ["opencode-go", "command-code", "glm"]
	};
	const status = (enabled) => ({
		enabled,
		auto: true,
		chain: [],
		health: [],
		active: [],
		lastDecision: null,
		lastError: null
	});
	const net = installFetch([
		{ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision: 3, value, detection: null } },
		{ status: 200, body: { ok: true, providers: [], enabled: [], providerOrder: [] } },
		{ status: 200, body: { ok: true, available: true, status: status(true) } },
		{ status: 200, body: { ok: true, revision: 4 } },
		{ status: 200, body: { ok: true, available: true, status: status(false) } }
	]);
	try {
		await engine.mount(exports.SettingsPage, { t: (key) => key });
		const toggle = findType(engine.tree, "button")
			.find((button) => button.props.children === "cfg.failover.turnOff");
		assert.ok(toggle, "the enabled card offers a switch to turn failover off");

		await toggle.props.onClick();
		await engine.paint();

		assert.equal(net.requests.length, 5, "the toggle writes settings and re-reads failover status");
		assert.equal(net.requests[3].url, "/provider-usage/settings");
		assert.equal(net.requests[3].init.method, "POST");
		const body = JSON.parse(net.requests[3].init.body);
		assert.deepEqual(body.patch, { failoverEnabled: false }, "only the master switch is written");
		assert.equal(body.expectedRevision, 3, "the current settings revision is sent");
		assert.equal(engine.peek(0).value.failoverEnabled, false, "the descriptor value follows the write");
		assert.equal(engine.peek(0).revision, 4, "the returned revision replaces the stale one");
		assert.equal(engine.peek(6).data.enabled, false, "the card re-reads the host status");
		const tree = JSON.stringify(engine.tree);
		assert.match(tree, /cfg\.failover\.turnOn/, "the switch now offers to turn failover back on");
		assert.match(tree, /cfg\.failover\.offBadge/, "the badge shows the off state");
		assert.match(tree, /cfg\.failover\.disabledDone/, "the save confirmation is shown");
	} finally {
		net.restore();
		resetTimers();
		engine.unmount();
	}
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
	assert.equal(exports.GLM_INVITE_URL, "https://zcode.z.ai/invite/SMBZKGEF");

	react.reset();
	const row = exports.InviteLink({ t: (key) => key, url: exports.GLM_INVITE_URL });
	const tree = JSON.stringify(row);
	assert.match(tree, /"type":"a"/, "the URL is a real anchor");
	assert.match(tree, /"href":"https:\/\/zcode\.z\.ai\/invite\/SMBZKGEF"/);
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
		providerOrder: ["opencode-go", "command-code", "glm", "kimi", "minimax"]
	};
	const usage = {
		phase: "ready",
		at: 0,
		data: {
			providers: [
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
	assert.equal((tree.match(/"key":"usage"/g) ?? []).length, 5, "each provider card embeds a usage section");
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
	react.seed(0, { providers: [], defaultProvider: "auto" });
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
			defaultProvider: "auto"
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
			defaultProvider: "auto"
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
	assert.equal(label.props.children[0].props.checked, true, "spending cards before they expire is on by default");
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
	// still opens on the defaults instead of an unchecked switch.
	const legacy = { ...descriptor };
	delete legacy.glmResetAutoUse;
	delete legacy.glmResetAutoUseBefore;
	const fallback = glmAutoRedeemControls(render(legacy));
	assert.equal(fallback.label.props.children[0].props.checked, true, "a legacy descriptor keeps the switch on");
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
	const failover = { status: 200, body: { ok: true, available: true, status: { enabled: true, auto: true, chain: [], health: [], active: [], lastDecision: null, lastError: null } } };
	const net = installFetch([
		settings(3, value), usage, failover,
		{ status: 200, body: { ok: true, revision: 4 } },
		settings(4, saved), usage, failover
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
		assert.equal(net.requests.length, 7, "the page re-reads settings, usage and failover after saving");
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
	const failover = { status: 200, body: { ok: true, available: true, status: { enabled: true, auto: true, chain: [], health: [], active: [], lastDecision: null, lastError: null } } };
	const net = installFetch([
		{ status: 200, body: { ok: true, namespace: "dsh-multi-provider-usage", revision: 3, value, detection: null } },
		usage,
		failover,
		{ status: 200, body: { ok: true, revision: 4 } },
		// The follow-up read fails: the write already succeeded.
		{ status: 500, body: { ok: false, error: "boom" } },
		usage,
		failover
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
		failoverEnabled: true,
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
	react.seed(2, { save: false, reload: false, failover: false });
	react.seed(3, null);
	react.seed(4, null);
	react.seed(5, { phase: "error", data: usageBody(42), error: "network gone", at: 1234567890000 });
	react.seed(6, { phase: "error", data: { enabled: true, chain: [], health: [] }, error: "HTTP 503", at: 9 });
	const flat = JSON.stringify(exports.SettingsPage({ t }));
	assert.match(flat, /cfg\.usage\.updatedAt/, "the updated stamp survives a failed refresh");
	assert.match(flat, /"phase":"error","error":"network gone"/, "the cards receive the error phase with the stale snapshot");
	assert.match(flat, /"percent":42/, "the stale snapshot travels into the cards");
	assert.match(flat, /cfg\.failover\.statusUnavailable/, "a dead status route still shows the retry hint over a stale status");
});
