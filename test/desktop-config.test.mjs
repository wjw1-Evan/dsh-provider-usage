// Desktop config, paths, credentials, runtime.json and the LaunchAgent plist:
// all pure file-system behaviour, so this file runs on Linux CI too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
	DESKTOP_DEFAULTS,
	applyDesktopSettings,
	isValidApiKeyEnvName,
	isValidBaseUrl,
	isValidFilePath,
	loadDesktopConfig,
	normalizeDesktopConfig,
	publicDesktopConfig,
	saveDesktopConfig
} from "../desktop/lib/config.mjs";
import { createCredentialResolver } from "../desktop/lib/credentials.mjs";
import { buildLaunchAgentPlist, disableLaunchAgent, enableLaunchAgent, launchAgentStatus, readLaunchAgent } from "../desktop/lib/launch-agent.mjs";
import {
	appExecutablePath,
	appInstallPath,
	desktopConfigPath,
	desktopHome,
	desktopLogPath,
	desktopRuntimePath,
	glmAutoRedeemJournalPath,
	launchAgentPath
} from "../desktop/lib/paths.mjs";
import { readRuntime, writeRuntime } from "../desktop/lib/runtime.mjs";

function tempHome(prefix = "dsh-desktop-") {
	return mkdtempSync(join(tmpdir(), prefix));
}

async function withHome(run) {
	const home = tempHome();
	try {
		return await run(home);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
}

test("desktop paths honour home and environment overrides", () => {
	const home = "/home/alice";
	assert.equal(desktopHome({ home, env: {} }), "/home/alice/.dsh-provider-usage");
	assert.equal(desktopConfigPath({ home, env: {} }), "/home/alice/.dsh-provider-usage/desktop.json");
	assert.equal(desktopRuntimePath({ home, env: {} }), "/home/alice/.dsh-provider-usage/runtime.json");
	assert.equal(desktopLogPath({ home, env: {} }), "/home/alice/.dsh-provider-usage/desktop.log");
	assert.equal(desktopHome({ home, env: { DSH_PROVIDER_USAGE_HOME: "/var/usage" } }), "/var/usage");
	assert.equal(desktopHome({ home, env: { DSH_PROVIDER_USAGE_HOME: "portable" } }), resolve(home, "portable"));
	// The Swift shell expands "~/" and refuses traversal in a relative override;
	// Node must agree or the app and its server would split their state.
	assert.equal(desktopHome({ home, env: { DSH_PROVIDER_USAGE_HOME: "~/portable" } }), join(home, "portable"));
	assert.equal(desktopHome({ home, env: { DSH_PROVIDER_USAGE_HOME: "../outside" } }), join(home, ".dsh-provider-usage"));

	assert.equal(appInstallPath({ home }), "/home/alice/Applications/DSH Provider Usage.app");
	assert.equal(appExecutablePath("/apps/Widget.app"), "/apps/Widget.app/Contents/MacOS/DSHProviderUsage");
	assert.equal(launchAgentPath({ home }), "/home/alice/Library/LaunchAgents/com.dsh.provider-usage.desktop.plist");
});

test("desktop settings normalize every field and clamp the intervals", () => {
	const defaults = normalizeDesktopConfig({});
	assert.equal(defaults.version, 1);
	assert.equal(defaults.refreshMs, DESKTOP_DEFAULTS.refreshMs);
	assert.equal(defaults.cacheMs, DESKTOP_DEFAULTS.cacheMs);
	assert.equal(defaults.panelMode, "floating");
	assert.deepEqual(defaults.providerOrder, ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"]);
	assert.deepEqual(defaults.credentials, {});

	const normalized = normalizeDesktopConfig({
		refreshMs: 10,
		cacheMs: -1,
		panelMode: "above-everything",
		locale: "de",
		glmRegion: "moon",
		opencodeGoSource: "vendor",
		providerOrder: ["glm", "glm", "bogus"],
		opencodeGoBaseUrl: "https://example.com///",
		glmBaseUrl: "https://glm.example///",
		showBalances: false,
		credentials: { OPENCODE_GO_API_KEY: " secret ", "not a ref": "x", EMPTY: "" }
	});
	assert.equal(normalized.refreshMs, 15000);
	assert.equal(normalized.cacheMs, 0);
	assert.equal(normalized.panelMode, "floating");
	assert.equal(normalized.locale, "auto");
	assert.equal(normalized.glmRegion, "auto");
	assert.equal(normalized.opencodeGoSource, "builtin");
	assert.deepEqual(normalized.providerOrder, ["glm", "deepseek", "opencode-go", "command-code", "kimi", "minimax"]);
	assert.equal(normalized.opencodeGoBaseUrl, "https://example.com");
	assert.equal(normalized.glmBaseUrl, "https://glm.example");
	assert.equal(normalized.showBalances, false);
	assert.deepEqual(normalized.credentials, { OPENCODE_GO_API_KEY: "secret" });
});

test("the Kimi Code and MiniMax settings are on by default and closed sets", () => {
	const defaults = normalizeDesktopConfig({});
	assert.equal(defaults.kimiEnabled, true, "a fresh profile shows every provider");
	assert.equal(defaults.kimiApiKeyEnv, "KIMI_API_KEY");
	assert.equal(defaults.kimiBaseUrl, "");
	assert.equal(defaults.kimiRegion, "auto");
	assert.equal(defaults.minimaxEnabled, true);
	assert.equal(defaults.minimaxApiKeyEnv, "MINIMAX_API_KEY");
	assert.equal(defaults.minimaxBaseUrl, "");
	assert.equal(defaults.minimaxRegion, "auto");

	const normalized = normalizeDesktopConfig({
		kimiEnabled: "false",
		kimiApiKeyEnv: "not a ref",
		kimiBaseUrl: "http://api.kimi.example",
		kimiRegion: "bigmodel",
		minimaxEnabled: false,
		minimaxApiKeyEnv: "MINIMAX_CN_API_KEY",
		minimaxBaseUrl: "https://api.minimax.example/v1/",
		minimaxRegion: "cn"
	});
	assert.equal(normalized.kimiEnabled, true, "only a real boolean turns the switch");
	assert.equal(normalized.kimiApiKeyEnv, "KIMI_API_KEY", "a pasted secret is dropped");
	assert.equal(normalized.kimiBaseUrl, "", "a plain-http remote host is dropped");
	assert.equal(normalized.kimiRegion, "auto", "another vendor's version is not a Kimi region");
	assert.equal(normalized.minimaxEnabled, false);
	assert.equal(normalized.minimaxApiKeyEnv, "MINIMAX_CN_API_KEY");
	assert.equal(normalized.minimaxBaseUrl, "https://api.minimax.example/v1");
	assert.equal(normalized.minimaxRegion, "cn");

	// The settings API can turn either provider off and pin its version.
	const next = applyDesktopSettings(defaults, {
		kimiEnabled: false,
		kimiRegion: "intl",
		kimiBaseUrl: "https://proxy.example/kimi",
		minimaxEnabled: false,
		minimaxRegion: "custom",
		minimaxBaseUrl: "https://proxy.example/minimax"
	});
	assert.equal(next.kimiEnabled, false);
	assert.equal(next.kimiRegion, "intl");
	assert.equal(next.kimiBaseUrl, "https://proxy.example/kimi");
	assert.equal(next.minimaxEnabled, false);
	assert.equal(next.minimaxRegion, "custom");
	assert.equal(next.minimaxBaseUrl, "https://proxy.example/minimax");
});

test("settings patches are whitelisted and credentials are never writable through the API", () => {
	const current = normalizeDesktopConfig({
		showBalances: true,
		credentials: { ZAI_API_KEY: "keep-me" }
	});
	const next = applyDesktopSettings(current, {
		opencodeGoEnabled: false,
		refreshMs: 90000,
		panelMode: "desktop",
		showBalances: "no",
		credentials: { OPENCODE_GO_API_KEY: "stolen" },
		notAField: true
	});
	assert.equal(next.opencodeGoEnabled, false);
	assert.equal(next.refreshMs, 90000);
	assert.equal(next.panelMode, "desktop");
	assert.equal(next.showBalances, true, "wrong type is ignored");
	assert.deepEqual(next.credentials, { ZAI_API_KEY: "keep-me" }, "a settings save keeps saved keys");
	assert.equal(Object.hasOwn(next, "notAField"), false);
});

test("the reset-card switch is on by default and its lead is a closed set", () => {
	assert.equal(DESKTOP_DEFAULTS.glmResetAutoUse, true);
	assert.equal(DESKTOP_DEFAULTS.glmResetAutoUseBefore, "5m");
	const defaults = normalizeDesktopConfig({});
	assert.equal(defaults.glmResetAutoUse, true);
	assert.equal(defaults.glmResetAutoUseBefore, "5m");

	assert.equal(normalizeDesktopConfig({ glmResetAutoUse: false }).glmResetAutoUse, false);
	assert.equal(normalizeDesktopConfig({ glmResetAutoUse: "false" }).glmResetAutoUse, true, "only a real boolean turns the switch");
	for (const lead of ["5m", "1h", "6h", "24h", "72h"]) {
		assert.equal(normalizeDesktopConfig({ glmResetAutoUseBefore: lead }).glmResetAutoUseBefore, lead);
	}
	for (const lead of ["0s", "30m", "", 300000, null, undefined]) {
		assert.equal(normalizeDesktopConfig({ glmResetAutoUseBefore: lead }).glmResetAutoUseBefore, "5m", `${String(lead)} is not a lead`);
	}

	// The settings patch reaches both fields and nothing that is not a field.
	const next = applyDesktopSettings(normalizeDesktopConfig({}), {
		glmResetAutoUse: false,
		glmResetAutoUseBefore: "1h",
		glmResetAutoUseBeforeMs: 1,
		glmResetCardRecordId: 16
	});
	assert.equal(next.glmResetAutoUse, false);
	assert.equal(next.glmResetAutoUseBefore, "1h");
	assert.equal(Object.hasOwn(next, "glmResetAutoUseBeforeMs"), false);
	assert.equal(Object.hasOwn(next, "glmResetCardRecordId"), false);
	assert.equal(publicDesktopConfig(next).glmResetAutoUseBefore, "1h", "the panel reads the saved lead");

	// An existing settings file without the fields keeps the defaults.
	const home = tempHome();
	try {
		const file = join(home, ".dsh-provider-usage", "desktop.json");
		mkdirSync(join(home, ".dsh-provider-usage"), { recursive: true });
		writeFileSync(file, JSON.stringify({ version: 1, glmEnabled: false }));
		const loaded = loadDesktopConfig({ home, env: {} });
		assert.equal(loaded.config.glmEnabled, false);
		assert.equal(loaded.config.glmResetAutoUse, true);
		assert.equal(loaded.config.glmResetAutoUseBefore, "5m");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
	assert.equal(glmAutoRedeemJournalPath({ home: "/home/alice", env: {} }), "/home/alice/.dsh-provider-usage/glm-auto-redeem.json");
	assert.equal(glmAutoRedeemJournalPath({ home: "/home/alice", env: { DSH_PROVIDER_USAGE_HOME: "/var/usage" } }), "/var/usage/glm-auto-redeem.json");
});

test("URL, env-name and path fields reject values that would redirect credentials", () => {
	const defaults = DESKTOP_DEFAULTS;

	// Pasted secrets, shell syntax, or anything that is not an identifier.
	for (const bad of ["sk-live-abc", "MY KEY=x", "A-B", "1ABC", "", "TO\tKEN", "a".repeat(200)]) {
		assert.equal(isValidApiKeyEnvName(bad), false, bad);
		assert.equal(normalizeDesktopConfig({ glmApiKeyEnv: bad }).glmApiKeyEnv, defaults.glmApiKeyEnv, bad);
	}
	assert.equal(isValidApiKeyEnvName("_ok_NAME2"), true);
	assert.equal(normalizeDesktopConfig({ glmApiKeyEnv: "  ZAI_TOKEN  " }).glmApiKeyEnv, "ZAI_TOKEN");

	// Plain http off the loopback, embedded credentials, queries and fragments.
	for (const bad of ["http://api.example.com", "https://user:pw@api.example.com", "https://api.example.com?x=1", "https://api.example.com/#frag", "ftp://api.example.com", "api.example.com", "https://", "javascript:alert(1)"]) {
		assert.equal(isValidBaseUrl(bad), false, bad);
		assert.equal(normalizeDesktopConfig({ commandCodeBaseUrl: bad }).commandCodeBaseUrl, defaults.commandCodeBaseUrl, bad);
	}
	assert.equal(isValidBaseUrl("https://api.example.com/v1"), true);
	assert.equal(isValidBaseUrl("http://127.0.0.1:8080/v1"), true, "loopback development endpoints may use http");
	assert.equal(isValidBaseUrl("http://localhost:8080"), true);
	assert.equal(normalizeDesktopConfig({ glmBaseUrl: "http://evil.example" }).glmBaseUrl, "", "an invalid GLM URL falls back to the built-in regions");
	assert.equal(normalizeDesktopConfig({ glmBaseUrl: "https://glm.example///" }).glmBaseUrl, "https://glm.example");

	// Relative or control-character paths for the files the server would read.
	for (const bad of ["relative/opencode.db", "./x.db", "/tmp/x\ny", "~/../etc/passwd\u0000", "/tmp/x\u007f"]) {
		assert.equal(isValidFilePath(bad), false, bad);
		assert.equal(normalizeDesktopConfig({ opencodeConsoleDbFile: bad }).opencodeConsoleDbFile, defaults.opencodeConsoleDbFile, bad);
	}
	assert.equal(isValidFilePath(""), true, "empty disables the file source");
	assert.equal(isValidFilePath("/Users/me/.local/share/opencode/opencode.db"), true);
	assert.equal(isValidFilePath("~/.local/share/opencode/opencode.db"), true);
	assert.equal(normalizeDesktopConfig({ opencodeConsoleAuthFile: "~/.config/opencode/auth.json" }).opencodeConsoleAuthFile, "~/.config/opencode/auth.json");

	// The same rules apply to patches that arrive through the settings API.
	const patched = applyDesktopSettings(normalizeDesktopConfig({}), {
		glmApiKeyEnv: "sk-live-abc",
		glmBaseUrl: "http://evil.example",
		opencodeConsoleDbFile: "relative.db",
		opencodeConsoleOrgId: "org-1\ninjected",
		cacheMs: 12345
	});
	assert.equal(patched.glmApiKeyEnv, defaults.glmApiKeyEnv);
	assert.equal(patched.glmBaseUrl, "");
	assert.equal(patched.opencodeConsoleDbFile, "");
	assert.equal(patched.opencodeConsoleOrgId, "");
	assert.equal(patched.cacheMs, 12345, "valid fields in the same patch still apply");
});

test("settings round-trip through a 0600 file and the public view hides credentials", async () => {
	await withHome((home) => {
		const config = normalizeDesktopConfig({
			refreshMs: 120000,
			showBalances: false,
			credentials: { OPENCODE_GO_API_KEY: "sk-secret" }
		});
		const saved = saveDesktopConfig(config, { home, env: {} });
		const file = desktopConfigPath({ home, env: {} });
		assert.equal(statSync(file).mode & 0o777, 0o600);
		assert.equal(saved.credentials.OPENCODE_GO_API_KEY, "sk-secret");

		const loaded = loadDesktopConfig({ home, env: {} });
		assert.equal(loaded.exists, true);
		assert.equal(loaded.error, null);
		assert.equal(loaded.config.refreshMs, 120000);
		assert.equal(loaded.config.showBalances, false);

		const publicConfig = publicDesktopConfig(loaded.config);
		assert.equal(Object.hasOwn(publicConfig, "credentials"), false);
		assert.equal(publicConfig.credentialOverrideCount, 1);
		assert.equal("sk-secret" in publicConfig, false);

		const text = readFileSync(file, "utf8");
		assert.equal(text.includes("sk-secret"), true, "the override is stored in the private file");
	});
});

test("a corrupt settings file reports an error but still yields defaults", async () => {
	await withHome((home) => {
		mkdirSync(join(home, ".dsh-provider-usage"), { recursive: true });
		writeFileSync(join(home, ".dsh-provider-usage", "desktop.json"), "{ not json");
		const loaded = loadDesktopConfig({ home, env: {} });
		assert.equal(loaded.exists, true);
		assert.match(loaded.error, /invalid JSON/);
		assert.equal(loaded.config.refreshMs, DESKTOP_DEFAULTS.refreshMs);
	});
});

test("a hand-written settings file is tightened to 0600 on read", async () => {
	await withHome((home) => {
		const dir = join(home, ".dsh-provider-usage");
		mkdirSync(dir, { recursive: true });
		const file = join(dir, "desktop.json");
		writeFileSync(file, JSON.stringify({ credentials: { ZAI_API_KEY: "sk-secret" } }), { mode: 0o644 });
		chmodSync(file, 0o644);

		const loaded = loadDesktopConfig({ home, env: {} });
		assert.equal(loaded.config.credentials.ZAI_API_KEY, "sk-secret");
		assert.equal(statSync(file).mode & 0o777, 0o600);
	});
});

test("credential resolution prefers overrides, then the environment", async () => {
	const resolver = createCredentialResolver({
		env: { ZAI_API_KEY: "from-env" },
		overrides: { OPENCODE_GO_API_KEY: "from-override" }
	});
	const go = await resolver(["OPENCODE_GO_API_KEY"]);
	assert.deepEqual(go, { ref: "OPENCODE_GO_API_KEY", value: "from-override", source: "override" });
	const glm = await resolver(["MISSING_KEY", "ZAI_API_KEY"]);
	assert.deepEqual(glm, { ref: "ZAI_API_KEY", value: "from-env", source: "env" });
	assert.equal(await resolver(["COMMANDCODE_API_KEY"]), null);
	assert.equal(await resolver(["MISSING_KEY"]), null);

	const description = resolver.describe(["ZAI_API_KEY"]);
	assert.deepEqual(description, { configured: true, ref: "ZAI_API_KEY", source: "env" });
	assert.equal(JSON.stringify(description).includes("from-env"), false);
	assert.equal(resolver.describe(["MISSING_KEY"]).configured, false);
});

test("the resolver ignores malformed references and empty values", async () => {
	const resolver = createCredentialResolver({
		env: { "not a ref": "x", EMPTY: "" },
		overrides: { "not a ref": "x", EMPTY: "" }
	});
	assert.equal(await resolver(["not a ref", "MISSING_KEY"]), null);
	assert.equal(resolver.describe(["EMPTY"]).configured, false);
});

test("runtime.json round-trips at 0600 and rejects incomplete files", async () => {
	await withHome((home) => {
		const written = writeRuntime({
			nodePath: "/opt/homebrew/bin/node",
			nodeKind: "node",
			serverPath: "/app/Resources/desktop/server.mjs",
			packageDir: "/app/Resources",
			appPath: "/app",
			version: "9.9.9"
		}, { home, env: {} });
		assert.equal(written.nodePath, "/opt/homebrew/bin/node");
		const file = desktopRuntimePath({ home, env: {} });
		assert.equal(statSync(file).mode & 0o777, 0o600);
		const read = readRuntime({ home, env: {} });
		assert.equal(read.nodePath, "/opt/homebrew/bin/node");
		assert.equal(read.nodeKind, "node");
		assert.equal(read.version, "9.9.9");
		assert.equal(read.nodeBundle, "", "a standalone Node records no owning app bundle");

		writeFileSync(file, JSON.stringify({ nodePath: "/node" }));
		assert.equal(readRuntime({ home, env: {} }), null);
		writeFileSync(file, "not json");
		assert.equal(readRuntime({ home, env: {} }), null);
	});
});

test("LaunchAgent plist contains the app executable and escapes XML", () => {
	const plist = buildLaunchAgentPlist({
		appPath: "/Users/A & B/Applications/DSH Provider Usage.app",
		logPath: "/Users/A & B/.dsh-provider-usage/desktop.log"
	});
	assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
	assert.match(plist, /<key>LimitLoadToSessionType<\/key>\s*<string>Aqua<\/string>/);
	assert.match(plist, /com\.dsh\.provider-usage\.desktop/);
	assert.match(plist, /A &amp; B/);
	assert.match(plist, /DSHProviderUsage/);
	assert.equal(plist.includes("A & B"), false);
	// launchd's stdio goes to its own file: desktop.log is written and rotated
	// by the shell, and sharing it duplicated every line and broke rotation.
	assert.match(plist, /<key>StandardOutPath<\/key>\s*<string>[^<]*desktop-launchd\.log<\/string>/);
	assert.match(plist, /<key>StandardErrorPath<\/key>\s*<string>[^<]*desktop-launchd\.log<\/string>/);
	assert.equal(plist.includes("desktop.log<"), false, "launchd never owns the rotating log");

	// A relocated settings directory (or pinned Node) must reach the login item:
	// launchd does not inherit the shell environment.
	const relocated = buildLaunchAgentPlist({
		appPath: "/Applications/DSH Provider Usage.app",
		logPath: "/tmp/desktop.log",
		env: { DSH_PROVIDER_USAGE_HOME: "~/relocated", DSH_PROVIDER_USAGE_NODE: "/opt/node" }
	});
	assert.match(relocated, /<key>DSH_PROVIDER_USAGE_HOME<\/key>\s*<string>~\/relocated<\/string>/);
	assert.match(relocated, /<key>DSH_PROVIDER_USAGE_NODE<\/key>\s*<string>\/opt\/node<\/string>/);
	assert.doesNotMatch(plist, /DSH_PROVIDER_USAGE_HOME/, "nothing is pinned when the environment is plain");
});

test("the login item can be enabled, inspected and disabled without launchctl", async () => {
	await withHome((home) => {
		const appPath = appInstallPath({ home });
		const result = enableLaunchAgent({ home, appPath, logPath: desktopLogPath({ home, env: {} }) });
		assert.equal(result.enabled, true);
		const file = launchAgentPath({ home });
		assert.equal(existsSync(file), true);
		assert.equal(statSync(file).mode & 0o777, 0o600);
		assert.match(readLaunchAgent({ home }).text, /DSHProviderUsage/);
		assert.equal(launchAgentStatus({ home, appPath }).enabled, true);
		assert.equal(launchAgentStatus({ home, appPath }).appInstalled, false);

		chmodSync(file, 0o644);
		disableLaunchAgent({ home });
		assert.equal(existsSync(file), false);
		assert.equal(launchAgentStatus({ home, appPath }).enabled, false);
	});
});

test("a corrupt settings file never echoes the credential text around the error", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-config-leak-"));
	try {
		const dir = join(home, ".dsh-provider-usage");
		mkdirSync(dir, { recursive: true });
		const text = '{"credentials": {"ZAI_API_KEY": sk-super-secret-value}, "refreshMs": 60000}';
		writeFileSync(join(dir, "desktop.json"), text, { mode: 0o600 });

		let raw = "";
		try {
			JSON.parse(text);
		} catch (error) {
			raw = error.message;
		}
		assert.ok(raw.includes("sk-super"), "the raw V8 message quotes the credential text");

		const loaded = loadDesktopConfig({ home, env: {} });
		assert.equal(loaded.exists, true);
		assert.match(loaded.error, /invalid JSON/);
		assert.equal(loaded.error.includes("sk-super"), false, "the credential text is not echoed");
		assert.equal(loaded.error.includes("ZAI_API_KEY"), false, "nor the key name from the file");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
