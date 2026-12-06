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
import { createCredentialResolver, parseCredentialRefs, parseYamlScalar, readDshCredentials } from "../desktop/lib/credentials.mjs";
import { buildLaunchAgentPlist, disableLaunchAgent, enableLaunchAgent, launchAgentStatus, readLaunchAgent } from "../desktop/lib/launch-agent.mjs";
import {
	appExecutablePath,
	appInstallPath,
	desktopConfigPath,
	desktopHome,
	desktopLogPath,
	desktopRuntimePath,
	dshCredentialsPath,
	dshHome,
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

	assert.equal(dshHome({ home, env: {} }), "/home/alice/.dsh");
	assert.equal(dshCredentialsPath({ home, env: {} }), "/home/alice/.dsh/.credentials.yaml");
	assert.equal(dshCredentialsPath({ home, env: { DSH_CREDENTIALS_FILE: "~/secret.yaml" } }), "/home/alice/secret.yaml");
	assert.equal(dshCredentialsPath({ home, env: { DSH_CREDENTIALS_FILE: "/etc/creds.yaml" } }), "/etc/creds.yaml");
	assert.equal(dshHome({ home, env: { DSH_HOME: "/opt/dsh" } }), "/opt/dsh");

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
	assert.equal(defaults.updateCheck, true);
	assert.deepEqual(defaults.providerOrder, ["opencode-go", "command-code", "glm"]);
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
		updateCheck: false,
		credentials: { OPENCODE_GO_API_KEY: " secret ", "not a ref": "x", EMPTY: "" }
	});
	assert.equal(normalized.refreshMs, 15000);
	assert.equal(normalized.cacheMs, 0);
	assert.equal(normalized.panelMode, "floating");
	assert.equal(normalized.locale, "auto");
	assert.equal(normalized.glmRegion, "auto");
	assert.equal(normalized.opencodeGoSource, "builtin");
	assert.deepEqual(normalized.providerOrder, ["glm", "opencode-go", "command-code"]);
	assert.equal(normalized.opencodeGoBaseUrl, "https://example.com");
	assert.equal(normalized.glmBaseUrl, "https://glm.example");
	assert.equal(normalized.showBalances, false);
	assert.equal(normalized.updateCheck, false);
	assert.deepEqual(normalized.credentials, { OPENCODE_GO_API_KEY: "secret" });
});

test("settings patches are whitelisted and credentials are never writable through the API", () => {
	const current = normalizeDesktopConfig({ showBalances: true, updateCheck: true });
	const next = applyDesktopSettings(current, {
		opencodeGoEnabled: false,
		refreshMs: 90000,
		panelMode: "desktop",
		showBalances: "no",
		updateCheck: false,
		credentials: { OPENCODE_GO_API_KEY: "stolen" },
		notAField: true
	});
	assert.equal(next.opencodeGoEnabled, false);
	assert.equal(next.refreshMs, 90000);
	assert.equal(next.panelMode, "desktop");
	assert.equal(next.showBalances, true, "wrong type is ignored");
	assert.equal(next.updateCheck, false);
	assert.deepEqual(next.credentials, current.credentials);
	assert.equal(Object.hasOwn(next, "notAField"), false);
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

test("YAML credential refs accept quoted, plain, JSON and empty values", () => {
	assert.equal(parseYamlScalar('"sk-abc"'), "sk-abc");
	assert.equal(parseYamlScalar("'it''s'"), "it's");
	assert.equal(parseYamlScalar("plain#value"), "plain#value");
	assert.equal(parseYamlScalar("plain # comment"), "plain");
	assert.equal(parseYamlScalar("null"), "");
	assert.equal(parseYamlScalar(""), "");

	const refs = parseCredentialRefs([
		"version: 1",
		"refs:",
		'  OPENCODE_GO_API_KEY: "sk-go"',
		"  ZAI_API_KEY: 'zai secret'",
		"  COMMANDCODE_API_KEY: cc#key",
		"  EMPTY: \"\"",
		"  BAD-KEY: nope",
		"other: value"
	].join("\n"));
	assert.deepEqual(refs, {
		OPENCODE_GO_API_KEY: "sk-go",
		ZAI_API_KEY: "zai secret",
		COMMANDCODE_API_KEY: "cc#key"
	});

	assert.deepEqual(parseCredentialRefs('{"refs":{"A_KEY":"one","B_KEY":2}}'), { A_KEY: "one", B_KEY: "2" });
	assert.deepEqual(parseCredentialRefs("not yaml at all"), {});
});

test("YAML refs ignore nested children and stop at the end of the mapping", () => {
	const yaml = [
		"version: 1",
		"refs:",
		"  ZAI_API_KEY: sk-glm",
		"  OPENCODE_CONSOLE_TOKEN:",
		"    value: sk-console",
		"    note: nested",
		"  COMMANDCODE_API_KEY: 'sk-cc'",
		"accounts:",
		"  - name: work",
		"    key: not-a-ref"
	].join("\n");
	assert.deepEqual(parseCredentialRefs(yaml), { ZAI_API_KEY: "sk-glm", COMMANDCODE_API_KEY: "sk-cc" });
});

test("credential resolution prefers overrides, then the environment, then the DSH store", async () => {
	await withHome(async (home) => {
		const dshDir = join(home, ".dsh");
		mkdirSync(dshDir, { recursive: true });
		writeFileSync(join(dshDir, ".credentials.yaml"), [
			"refs:",
			"  OPENCODE_GO_API_KEY: from-store",
			"  ZAI_API_KEY: from-store",
			"  COMMANDCODE_API_KEY: from-store"
		].join("\n"));

		const resolver = createCredentialResolver({
			home,
			env: { ZAI_API_KEY: "from-env" },
			overrides: { OPENCODE_GO_API_KEY: "from-override" }
		});
		const go = await resolver(["OPENCODE_GO_API_KEY"]);
		assert.deepEqual(go, { ref: "OPENCODE_GO_API_KEY", value: "from-override", source: "override" });
		const glm = await resolver(["MISSING_KEY", "ZAI_API_KEY"]);
		assert.deepEqual(glm, { ref: "ZAI_API_KEY", value: "from-env", source: "env" });
		const cc = await resolver(["COMMANDCODE_API_KEY"]);
		assert.deepEqual(cc, { ref: "COMMANDCODE_API_KEY", value: "from-store", source: "dsh" });
		assert.equal(await resolver(["MISSING_KEY"]), null);

		const description = resolver.describe(["ZAI_API_KEY"]);
		assert.deepEqual(description, { configured: true, ref: "ZAI_API_KEY", source: "env" });
		assert.equal(JSON.stringify(description).includes("from-env"), false);
		assert.equal(resolver.describe(["MISSING_KEY"]).configured, false);
		assert.equal(resolver.storeFile(), join(dshDir, ".credentials.yaml"));
	});
});

test("an absent credential store is not an error", async () => {
	await withHome((home) => {
		const state = readDshCredentials({ home, env: {} });
		assert.equal(state.exists, false);
		assert.equal(state.error, null);
		assert.deepEqual(state.refs, {});
	});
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
