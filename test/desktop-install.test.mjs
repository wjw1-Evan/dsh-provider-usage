// Node-resolution and install-state helpers must be testable without macOS
// UI, launchd, or network access. Hooks replace every process spawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	MIN_NODE_MAJOR,
	installStatus,
	parseNodeVersion,
	pickNodeRuntime,
	readBundleVersion,
	resolveNodeRuntime
} from "../desktop/install.mjs";
import { appInstallPath, desktopConfigPath } from "../desktop/lib/paths.mjs";
import { writeRuntime } from "../desktop/lib/runtime.mjs";

test("parseNodeVersion reads major versions and rejects junk", () => {
	assert.equal(parseNodeVersion("v20.11.1"), 20);
	assert.equal(parseNodeVersion("22.0.0\n"), 22);
	assert.equal(parseNodeVersion("18"), null);
	assert.equal(parseNodeVersion("not a version"), null);
	assert.equal(parseNodeVersion(""), null);
	assert.equal(MIN_NODE_MAJOR, 18);
});

test("pickNodeRuntime skips missing and too-old candidates in order", () => {
	const picked = pickNodeRuntime([
		{ path: "/missing/node" },
		{ path: "/old/node" },
		{ path: "/ok/node" },
		{ path: "/ok/node" }
	], {
		isExecutable: (path) => path !== "/missing/node",
		probe: (path) => path === "/old/node" ? "v16.20.0" : "v20.11.1"
	});
	assert.deepEqual(picked, {
		nodePath: "/ok/node",
		nodeKind: "node",
		nodeMajor: 20,
		nodeVersion: "v20.11.1"
	});
});

test("pickNodeRuntime probes Electron candidates with the Electron kind", () => {
	let seen = null;
	const picked = pickNodeRuntime([
		{ path: "/Applications/DSH.app/Contents/MacOS/DSH", kind: "electron" }
	], {
		isExecutable: () => true,
		probe: (path, kind) => {
			seen = kind;
			return "v24.21.0";
		}
	});
	assert.equal(seen, "electron");
	assert.equal(picked.nodeKind, "electron");
	assert.equal(picked.nodeMajor, 24);
});

test("pickNodeRuntime reports a useful error when nothing qualifies", () => {
	assert.throws(
		() => pickNodeRuntime([{ path: "/old/node" }], {
			isExecutable: () => true,
			probe: () => "v16.1.0"
		}),
		/Node.js 18\+ was not found/
	);
});

test("resolveNodeRuntime prefers a PATH Node over DSH's Electron fallback", () => {
	const picked = resolveNodeRuntime({
		env: {
			DSH_PROVIDER_USAGE_NODE: "/missing/node",
			DSH_NODE_EXECUTABLE: "/Applications/DSH.app/Contents/MacOS/DSH"
		},
		execPath: "/usr/bin/node",
		electron: false,
		hooks: {
			whichNode: () => "/opt/homebrew/bin/node",
			isExecutable: (path) => path === "/opt/homebrew/bin/node" || path.endsWith("/DSH"),
			probe: (path) => path.endsWith("/DSH") ? "v24.21.0" : "v26.10.0"
		}
	});
	assert.equal(picked.nodePath, "/opt/homebrew/bin/node");
	assert.equal(picked.nodeKind, "node");
	assert.equal(picked.nodeVersion, "v26.10.0");
});

test("resolveNodeRuntime honors the explicit override before PATH", () => {
	const picked = resolveNodeRuntime({
		env: { DSH_PROVIDER_USAGE_NODE: "/custom/node" },
		execPath: "/usr/bin/node",
		hooks: {
			whichNode: () => "/opt/homebrew/bin/node",
			isExecutable: () => true,
			probe: () => "v22.1.0"
		}
	});
	assert.equal(picked.nodePath, "/custom/node");
	assert.equal(picked.nodeKind, "node");
});

test("resolveNodeRuntime falls back to the DSH Electron binary as Node", () => {
	const electronPath = "/Applications/DSH.app/Contents/MacOS/DSH";
	const picked = resolveNodeRuntime({
		env: { DSH_NODE_EXECUTABLE: electronPath },
		execPath: "/usr/bin/node",
		electron: false,
		hooks: {
			whichNode: () => { throw new Error("no node"); },
			isExecutable: (path) => path === electronPath,
			probe: () => "v24.21.0"
		}
	});
	assert.equal(picked.nodePath, electronPath);
	assert.equal(picked.nodeKind, "electron");
});

test("readBundleVersion reads Info.plist and tolerates a missing bundle", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-install-"));
	try {
		const appPath = appInstallPath({ home });
		mkdirSync(join(appPath, "Contents"), { recursive: true });
		writeFileSync(join(appPath, "Contents", "Info.plist"), [
			"<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
			"<plist version=\"1.0\"><dict>",
			"<key>CFBundleShortVersionString</key>",
			"<string>1.2.3</string>",
			"</dict></plist>"
		].join("\n"));
		assert.equal(readBundleVersion(appPath), "1.2.3");
		assert.equal(readBundleVersion(join(home, "nope.app")), "");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("installStatus reports the app, runtime, settings, and login state", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-install-"));
	try {
		const appPath = appInstallPath({ home });
		mkdirSync(join(appPath, "Contents", "MacOS"), { recursive: true });
		writeFileSync(join(appPath, "Contents", "Info.plist"), [
			"<plist><dict>",
			"<key>CFBundleShortVersionString</key>",
			"<string>1.2.3</string>",
			"</dict></plist>"
		].join("\n"));
		writeFileSync(join(appPath, "Contents", "MacOS", "DSHProviderUsage"), "");
		writeRuntime({
			nodePath: "/opt/homebrew/bin/node",
			nodeKind: "node",
			serverPath: join(appPath, "Contents", "Resources", "desktop", "server.mjs"),
			packageDir: join(appPath, "Contents", "Resources"),
			appPath,
			version: "1.2.3",
			installedAt: "2026-01-02T03:04:05.000Z"
		}, { home, env: {} });

		const status = installStatus({ home, env: {} });
		assert.equal(status.appInstalled, true);
		assert.equal(status.executableExists, true);
		assert.equal(status.version, "1.2.3");
		assert.equal(status.runtime.nodeKind, "node");
		assert.equal(status.runtime.nodePath, "/opt/homebrew/bin/node");
		assert.equal(status.configPath, desktopConfigPath({ home, env: {} }));
		assert.equal(status.launchAtLogin.enabled, false);
		assert.equal(status.launchAtLogin.appInstalled, true);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
