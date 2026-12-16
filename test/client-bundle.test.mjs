// Client bundle contract: registration under the package name, the sidebar
// widget and settings-page slots, the host/client route agreement, and the
// small exported helpers whose behavior the rest of the suite relies on.

import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {
	host,
	pkg,
	captured,
	code,
	react,
	loadExports,
	readClientText,
} from "./support/client-runtime.mjs";

test("the bundle registers under the package name", () => {
	assert.ok(captured !== null, "window.__ModuleLoader__.load was called");
	assert.equal(captured.id, pkg.name);
	assert.equal(typeof captured.factory, "function");
});

test("apply registers the sidebar widget and the Plugins-panel config page", () => {
	const exports = loadExports();
	const registrations = [];
	const locales = [];
	const ctx = {
		effect: (fn) => { fn(); return () => {}; },
		locale: { register: (ns, tables) => { locales.push({ ns, tables }); return () => {}; } },
		slots: {
			inject: (_name, callback) => { callback(); },
			register: (options, component) => {
				registrations.push({ options, component });
				return () => {};
			}
		}
	};
	exports.apply(ctx);

	assert.deepEqual(locales.map((entry) => entry.ns), ["dsh-multi-provider-usage"]);
	assert.ok(locales[0].tables.zh["widget.brand"]);
	assert.ok(locales[0].tables.en["widget.brand"]);
	assert.equal(locales[0].tables.zh["window.rolling"], "5 小时窗口");
	assert.equal(locales[0].tables.zh["window.five-hour"], "5 小时窗口");
	assert.equal(locales[0].tables.zh["cfg.invite"], "推广链接");
	assert.equal(locales[0].tables.en["cfg.invite"], "Referral link");
	assert.ok(locales[0].tables.zh["cfg.invite.copy"]);
	assert.ok(locales[0].tables.en["cfg.invite.copy"]);
	assert.ok(locales[0].tables.zh["widget.current"] && locales[0].tables.en["widget.current"], "the current-provider badge is localized");
	assert.ok(locales[0].tables.zh["cfg.failover.next"] && locales[0].tables.en["cfg.failover.next"], "the next-target label is localized");
	assert.ok(locales[0].tables.zh["widget.failover.next"] && locales[0].tables.en["widget.failover.next"], "the widget's next-target line is localized");
	assert.ok(locales[0].tables.zh["widget.failover.current"] && locales[0].tables.en["widget.failover.current"], "the widget's current-model line is localized");
	assert.ok(locales[0].tables.zh["cfg.failover.partial"] && locales[0].tables.en["cfg.failover.partial"], "the stale-runtime hint is localized");
	assert.ok(locales[0].tables.zh["cfg.failover.statusUnavailable"] && locales[0].tables.en["cfg.failover.statusUnavailable"], "the status-unavailable hint is localized");

	const widget = registrations.find((entry) => entry.options.name === "sidebar.footer.action");
	assert.ok(widget !== undefined, "sidebar.footer.action registered");
	assert.equal(widget.options.id, pkg.name);

	const config = registrations.find((entry) => entry.options.name === "plugins.bundle.config");
	assert.ok(config !== undefined, "plugins.bundle.config registered");
	assert.equal(config.options.key, pkg.name, "the config cell is keyed by the package name");
	assert.equal(config.options.locale, "dsh-multi-provider-usage");
});

test("summary view is a plain string; page view mounts the settings page", () => {
	const exports = loadExports();
	const summary = exports.BundleConfig({ view: "summary" });
	assert.equal(typeof summary, "string");
	assert.ok(summary.length > 0);

	const page = exports.BundleConfig({ view: "page" });
	assert.ok(page !== null && typeof page === "object", "page view returns an element");
	assert.equal(page.type, exports.SettingsPage);

	react.reset();
	const loading = exports.SettingsPage({});
	assert.ok(loading !== null && typeof loading === "object");
	assert.equal(loading.props.style.display, "flex");
});

test("balance deltas compare only providers with a changed balance", () => {
	const exports = loadExports();
	const previous = { "opencode-go": { amount: 5.14, currency: "USD" } };
	const current = [{ id: "opencode-go", balance: { amount: 4.88, currency: "USD" } }];
	const change = exports.balanceDeltasBetween(previous, current)["opencode-go"];
	assert.deepEqual(change, { amount: -0.26, currency: "USD", from: 5.14, to: 4.88 });
	assert.equal(exports.formatSignedMoney(change), "-$0.26");
	assert.equal(exports.formatSignedMoney({ amount: 1.5, currency: "USD" }), "+$1.50");
	assert.equal(exports.formatSignedMoney({ amount: 0, currency: "USD" }), "$0.00");
	assert.equal(exports.formatDeltaShort({ amount: -0.1, currency: "USD" }), "-0.1");
	assert.equal(exports.formatDeltaShort({ amount: -0.26, currency: "USD" }), "-0.26");
	assert.equal(exports.formatDeltaShort({ amount: 1.5, currency: "USD" }), "+1.5");
	assert.deepEqual(exports.balanceDeltasBetween(null, current), {});
	assert.deepEqual(exports.balanceDeltasBetween(previous, [{ id: "glm", status: "error" }]), {});
});

test("top-level bundle code does not collide with another plugin's globals", () => {
	// The shell evaluates every client bundle as a classic script in one shared
	// global lexical scope. Another plugin may declare `PACKAGE_NAME` at top
	// level; ours must keep its identifiers factory-local.
	const context = vm.createContext({
		window: { __ModuleLoader__: { load() {} } }
	});
	vm.runInContext('var PACKAGE_NAME = "@astervolans/dsh-opencode-go-usage"; var CONFIG_KEY = PACKAGE_NAME;', context);
	assert.doesNotThrow(
		() => vm.runInContext(code, context),
		"client bundle must not declare top-level lexical identifiers"
	);
});

test("host and client agree on the routes and provider ids", async () => {
	const text = await readClientText();
	assert.ok(text.includes(host.PROVIDER_USAGE_INFO.usageRoute), "client polls the usage route");
	assert.ok(text.includes(host.PROVIDER_USAGE_INFO.settingsRoute), "client calls the settings route");
	for (const id of host.PROVIDER_USAGE_INFO.providerIds) {
		assert.ok(text.includes(`"${id}"`), `client mentions provider ${id}`);
	}
	assert.ok(text.includes("plugins.bundle.config"), "client uses the official config slot");
	assert.ok(text.includes("sidebar.footer.action"), "client uses the sidebar footer slot");
});

test("window labels only accept plugin-shaped translation keys", () => {
	const exports = loadExports();
	const t = (key) => (key === "window.weekly" ? "Weekly" : key);
	// A host-supplied key that is not a plugin key falls back to the window id,
	// never to an inherited object member such as "constructor".
	assert.equal(exports.windowLabel(t, { key: "monthly", labelKey: "constructor" }), "monthly");
	assert.equal(exports.windowLabel(t, { key: "monthly", labelKey: "__proto__" }), "monthly");
	assert.equal(exports.windowLabel(t, { key: "monthly", labelKey: "cfg.title" }), "monthly");
	assert.equal(exports.windowLabel(t, { key: "weekly", labelKey: "window.weekly" }), "Weekly", "a plugin-shaped key is translated");
	assert.equal(exports.windowLabel(t, { key: "weekly", labelKey: "balance.extra" }), "weekly", "an untranslated key falls back to the window id");
});

test("formFromValue keeps only values of the default type", () => {
	const exports = loadExports();
	const form = exports.formFromValue({
		opencodeGoEnabled: "false",
		commandCodeEnabled: 0,
		glmApiKeyEnv: 5,
		providerOrder: "glm",
		glmRegion: "zai",
		kimiEnabled: "false",
		kimiApiKeyEnv: 7,
		kimiRegion: "intl",
		minimaxEnabled: false,
		minimaxApiKeyEnv: "MINIMAX_CN_API_KEY",
		minimaxRegion: "cn"
	});
	assert.equal(form.opencodeGoEnabled, true, "a string \"false\" never reads as an explicit choice");
	assert.equal(form.commandCodeEnabled, true);
	assert.equal(form.glmApiKeyEnv, "");
	assert.deepEqual(form.providerOrder, ["opencode-go", "command-code", "glm", "kimi", "minimax"]);
	assert.equal(form.glmRegion, "zai", "a well-typed value is kept");
	assert.deepEqual(exports.formFromValue({ providerOrder: ["glm", 3, "glm", "nope"] }).providerOrder, ["glm", "opencode-go", "command-code", "kimi", "minimax"], "the order is canonicalised like the form does on save");
	// Kimi Code and MiniMax follow the same rules with their own fields.
	assert.equal(form.kimiEnabled, true);
	assert.equal(form.kimiApiKeyEnv, "", "a non-string ref reads as the auto default");
	assert.equal(form.kimiRegion, "intl");
	assert.equal(form.minimaxEnabled, false);
	assert.equal(form.minimaxApiKeyEnv, "MINIMAX_CN_API_KEY");
	assert.equal(form.minimaxRegion, "cn");
});

test("formatMoney never renders an object currency", () => {
	const exports = loadExports();
	assert.equal(exports.formatMoney({ amount: 1.5, currency: {} }), "$1.50");
	assert.equal(exports.formatMoney({ amount: 1.5, currency: "CNY" }), "1.50 CNY");
	assert.equal(exports.formatMoney({ amount: Number.NaN }), "");
});

test("the widget slot is registered behind the local error boundary", () => {
	const exports = loadExports();
	// The test harness has no React.Component, so the boundary degrades to the
	// bare widget; with a real React it is a class with the lifecycle hooks.
	assert.equal(typeof exports.WidgetBoundary, "function");
	assert.equal(exports.WidgetBoundary, exports.Widget);
});
