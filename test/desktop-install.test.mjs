// Node-resolution and install-state helpers must be testable without macOS
// UI, launchd, or network access. Hooks replace every process spawn.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	MIN_NODE_MAJOR,
	assertSafeRemoval,
	hasExecutableBit,
	installStatus,
	isExecutableFile,
	listAppProcesses,
	nodeBundleFor,
	parseNodeVersion,
	parseProcessList,
	parseWhichOutput,
	pickNodeRuntime,
	readBundleVersion,
	resolveNodeRuntime,
	stopRunningApp,
	uninstallDesktop
} from "../desktop/install.mjs";
import { BUNDLE_IDENTIFIER } from "../desktop/build.mjs";
import { appInstallPath, desktopConfigPath, desktopHome } from "../desktop/lib/paths.mjs";
import { readRuntime, writeRuntime } from "../desktop/lib/runtime.mjs";

test("parseNodeVersion reads major versions and rejects junk", () => {
	assert.equal(parseNodeVersion("v20.11.1"), 20);
	assert.equal(parseNodeVersion("22.0.0\n"), 22);
	assert.equal(parseNodeVersion("18"), null);
	assert.equal(parseNodeVersion("not a version"), null);
	assert.equal(parseNodeVersion(""), null);
	assert.equal(MIN_NODE_MAJOR, 22);
});

test("pickNodeRuntime skips missing and too-old candidates in order", () => {
	const picked = pickNodeRuntime([
		{ path: "/missing/node" },
		{ path: "/old/node" },
		{ path: "/ok/node" },
		{ path: "/ok/node" }
	], {
		isExecutable: (path) => path !== "/missing/node",
		probe: (path) => path === "/old/node" ? "v16.20.0" : "v22.11.1"
	});
	assert.deepEqual(picked, {
		nodePath: "/ok/node",
		nodeKind: "node",
		nodeMajor: 22,
		nodeVersion: "v22.11.1"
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
		/Node.js 22\+ was not found/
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

test("isExecutableFile requires a regular file with an executable mode bit", () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-desktop-exec-"));
	try {
		const plain = join(dir, "plain");
		const exec = join(dir, "exec");
		const groupExec = join(dir, "group-exec");
		writeFileSync(plain, "#!/bin/sh\n");
		writeFileSync(exec, "#!/bin/sh\n");
		writeFileSync(groupExec, "#!/bin/sh\n");
		chmodSync(plain, 0o644);
		chmodSync(exec, 0o755);
		chmodSync(groupExec, 0o740);
		assert.equal(isExecutableFile(plain), false, "a file without any exec bit is not executable");
		assert.equal(isExecutableFile(exec), true);
		assert.equal(isExecutableFile(groupExec), true, "a group-only exec bit counts");
		assert.equal(isExecutableFile(dir), false, "directories are never executable files");
		assert.equal(isExecutableFile(join(dir, "missing")), false);
		assert.equal(hasExecutableBit(0o100644), false);
		assert.equal(hasExecutableBit(0o100755), true);
		assert.equal(hasExecutableBit(0o100710), true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("pickNodeRuntime's default isExecutable hook honours the mode bits", () => {
	const dir = mkdtempSync(join(tmpdir(), "dsh-desktop-pick-"));
	try {
		const plain = join(dir, "plain-node");
		const exec = join(dir, "real-node");
		writeFileSync(plain, "");
		writeFileSync(exec, "");
		chmodSync(plain, 0o644);
		chmodSync(exec, 0o755);
		const picked = pickNodeRuntime([{ path: plain }, { path: exec }], { probe: () => "v22.0.0" });
		assert.equal(picked.nodePath, exec);
		assert.throws(() => pickNodeRuntime([{ path: plain }], { probe: () => "v22.0.0" }), /missing or not executable/);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("parseWhichOutput keeps only the first PATH hit", () => {
	assert.equal(parseWhichOutput("/opt/homebrew/bin/node\n/usr/local/bin/node\n"), "/opt/homebrew/bin/node");
	assert.equal(parseWhichOutput("  /usr/local/bin/node  \n"), "/usr/local/bin/node");
	assert.equal(parseWhichOutput(""), "");
	assert.equal(parseWhichOutput("\n \n"), "");
});

test("parseProcessList reads pid and full executable path from ps output", () => {
	const rows = parseProcessList([
		"  656 /System/Library/CoreServices/loginwindow.app/Contents/MacOS/loginwindow",
		"42713 /opt/homebrew/bin/node",
		"  501 /Users/me/Applications/DSH Provider Usage.app/Contents/MacOS/DSHProviderUsage",
		"  502 (not a path)",
		""
	].join("\n"));
	assert.deepEqual(rows, [
		{ pid: 656, path: "/System/Library/CoreServices/loginwindow.app/Contents/MacOS/loginwindow" },
		{ pid: 42713, path: "/opt/homebrew/bin/node" },
		{ pid: 501, path: "/Users/me/Applications/DSH Provider Usage.app/Contents/MacOS/DSHProviderUsage" }
	]);
});

test("listAppProcesses matches the exact executable path, never the process name", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-proc-"));
	try {
		const ours = join(appInstallPath({ home }), "Contents", "MacOS", "DSHProviderUsage");
		const customApp = join(home, "Custom", "DSH Provider Usage.app");
		const recorded = join(customApp, "Contents", "MacOS", "DSHProviderUsage");
		writeRuntime({
			nodePath: "/opt/homebrew/bin/node",
			nodeKind: "node",
			serverPath: "server.mjs",
			packageDir: "Resources",
			appPath: customApp,
			version: "1.0.0",
			installedAt: "2026-01-01T00:00:00.000Z"
		}, { home, env: {} });
		const ps = [
			"  501 " + ours,
			"  502 /Users/someone-else/Applications/DSH Provider Usage.app/Contents/MacOS/DSHProviderUsage",
			"  503 /tmp/DSHProviderUsage",
			"  504 /Applications/DSH Provider Usage.app/Contents/MacOS/DSHProviderUsage",
			"  505 " + recorded
		].join("\n");
		assert.deepEqual(listAppProcesses({ home, env: {}, listProcesses: () => ps }).map((row) => row.pid), [501, 504, 505]);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("stopRunningApp signals only listed pids: SIGTERM, wait, then SIGKILL", () => {
	const signals = [];
	let sleeps = 0;
	let polls = 0;
	const result = stopRunningApp({
		waitMs: 15,
		listProcesses: () => [{ pid: 7 }, { pid: 8 }, { pid: 0 }, { pid: 1 }, { pid: process.pid }],
		isAlive: (pid) => {
			if (pid === 8) return true;
			polls += 1;
			return polls < 2;
		},
		kill: (pid, signal) => signals.push([pid, signal]),
		sleep: () => {
			sleeps += 1;
		}
	});
	assert.equal(result, true);
	assert.deepEqual(signals, [[7, "SIGTERM"], [8, "SIGTERM"], [8, "SIGKILL"]]);
	assert.ok(sleeps >= 1);
});

test("stopRunningApp returns false and signals nothing when no copy is running", () => {
	const signals = [];
	assert.equal(stopRunningApp({ listProcesses: () => [], kill: (pid, signal) => signals.push([pid, signal]) }), false);
	assert.deepEqual(signals, []);
});

test("assertSafeRemoval refuses root, home, its ancestors, and foreign locations", () => {
	const home = join(tmpdir(), "dsh-home-" + process.pid);
	assert.throws(() => assertSafeRemoval("/", { home, allowedParents: ["/"] }), /home directory or one of its ancestors/);
	assert.throws(() => assertSafeRemoval(home, { home, allowedParents: [home] }), /home directory or one of its ancestors/);
	assert.throws(() => assertSafeRemoval(tmpdir(), { home, allowedParents: [tmpdir()] }), /ancestors/);
	assert.throws(() => assertSafeRemoval("/Applications/Other.app", { home, allowedParents: [join(home, "Applications")] }), /not inside/);
	assert.throws(() => assertSafeRemoval(join(home, "Applications"), { home, allowedParents: [join(home, "Applications")] }), /not inside/);
	assert.throws(() => assertSafeRemoval(join(home, "Applications", "X.app"), { home, allowedParents: [] }), /no allowed location/);
	assert.equal(assertSafeRemoval(join(home, "Applications", "X.app"), { home, allowedParents: [join(home, "Applications")] }), join(home, "Applications", "X.app"));
});

test("uninstallDesktop removes the app and, with purge, the settings dir via its hooks", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-uninstall-"));
	try {
		const appPath = appInstallPath({ home });
		mkdirSync(join(appPath, "Contents", "MacOS"), { recursive: true });
		const settingsDir = desktopHome({ home, env: {} });
		mkdirSync(settingsDir, { recursive: true });
		writeFileSync(join(settingsDir, "settings.json"), "{}");
		const calls = [];
		const result = uninstallDesktop({
			home,
			env: {},
			quiet: true,
			purge: true,
			stopApp: () => {
				calls.push("stop");
				return true;
			},
			bootout: () => calls.push("bootout"),
			disableLaunchAgent: (settings) => calls.push("disable:" + settings.home)
		});
		assert.deepEqual(calls, ["stop", "bootout", "disable:" + home]);
		assert.equal(result.removed, true);
		assert.equal(result.purged, true);
		assert.equal(existsSync(appPath), false);
		assert.equal(existsSync(settingsDir), false);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("uninstallDesktop vets every target before stopping or deleting anything", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-uninstall-"));
	try {
		const appPath = appInstallPath({ home });
		mkdirSync(join(appPath, "Contents", "MacOS"), { recursive: true });
		const calls = [];
		const hooks = {
			quiet: true,
			purge: true,
			stopApp: () => calls.push("stop"),
			bootout: () => calls.push("bootout"),
			disableLaunchAgent: () => calls.push("disable")
		};
		assert.throws(
			() => uninstallDesktop({ ...hooks, home, env: { DSH_PROVIDER_USAGE_HOME: "/" } }),
			/refusing to remove settings .*ancestors/
		);
		assert.throws(
			() => uninstallDesktop({ ...hooks, home, env: { DSH_PROVIDER_USAGE_HOME: "/opt" } }),
			/refusing to remove settings .*not inside/
		);
		assert.deepEqual(calls, [], "no side effect before every target passed");
		assert.equal(existsSync(join(appPath, "Contents", "MacOS")), true, "the app is left in place when a target is refused");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("nodeBundleFor names the app bundle that owns an app-bundled Node", () => {
	assert.equal(nodeBundleFor("/Applications/DSH.app/Contents/MacOS/DSH"), "/Applications/DSH.app");
	assert.equal(nodeBundleFor("/Users/me/My Tools.app/Contents/MacOS/tool"), "/Users/me/My Tools.app");
	assert.equal(nodeBundleFor("/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness"), "/Applications/DeepSeek Harness.app");
	assert.equal(nodeBundleFor("/opt/homebrew/bin/node"), "", "a standalone Node belongs to no bundle");
	assert.equal(nodeBundleFor("/opt/homebrew/Cellar/node/26.0.0/bin/node"), "");
	assert.equal(nodeBundleFor("/Applications/Notes.app"), "");
	assert.equal(nodeBundleFor("relative/Thing.app/Contents/MacOS/thing"), "", "only absolute paths are recorded");
	assert.equal(nodeBundleFor(""), "");
});

test("the installer records the owning bundle so the shell can trust exactly it", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-install-record-"));
	try {
		// What installDesktop writes for an Electron fallback: the executable path
		// plus the bundle that owns it. The native shell reads this back; without
		// it a legitimately recorded /Applications runtime is rejected by the
		// trust gate and the app fails with "Node.js was not found".
		const execPath = "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness";
		const written = writeRuntime({
			nodePath: execPath,
			nodeKind: "electron",
			nodeBundle: nodeBundleFor(execPath),
			serverPath: join(home, "app", "Contents", "Resources", "desktop", "server.mjs"),
			packageDir: join(home, "app", "Contents", "Resources"),
			appPath: join(home, "app"),
			version: "1.0.0",
			installedAt: "2026-01-01T00:00:00.000Z"
		}, { home, env: {} });
		assert.equal(written.nodeBundle, "/Applications/DeepSeek Harness.app");
		const read = readRuntime({ home, env: {} });
		assert.equal(read.nodeBundle, "/Applications/DeepSeek Harness.app");
		assert.equal(read.nodeKind, "electron");

		// A standalone Node records no bundle, so the prefix rules keep deciding.
		const plain = writeRuntime({
			nodePath: "/opt/homebrew/bin/node",
			nodeKind: "node",
			nodeBundle: nodeBundleFor("/opt/homebrew/bin/node"),
			serverPath: join(home, "app", "Contents", "Resources", "desktop", "server.mjs"),
			packageDir: join(home, "app", "Contents", "Resources")
		}, { home, env: {} });
		assert.equal(plain.nodeBundle, "");
		assert.equal(readRuntime({ home, env: {} }).nodeBundle, "");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("uninstallDesktop --purge refuses a settings dir that is not the app's own", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-purge-"));
	try {
		const documents = join(home, "Documents");
		mkdirSync(documents, { recursive: true });
		writeFileSync(join(documents, "taxes.pdf"), "keep");
		const hooks = { quiet: true, purge: true, stopApp: () => true, bootout: () => {}, disableLaunchAgent: () => {} };
		assert.throws(
			() => uninstallDesktop({ ...hooks, home, env: { DSH_PROVIDER_USAGE_HOME: documents } }),
			/does not contain this app's files/
		);
		assert.equal(existsSync(join(documents, "taxes.pdf")), true, "an unrelated directory is left untouched");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("uninstall reports whether an app was there, and --purge clears preferences and saved window state", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-purge-state-"));
	try {
		const hooks = { quiet: true, purge: true, stopApp: () => false, bootout: () => {}, disableLaunchAgent: () => {} };
		const purged = [];
		// Preferences and saved application state live under ~/Library, keyed
		// by the bundle identifier; a reinstall must not inherit them.
		const preferences = join(home, "Library", "Preferences", BUNDLE_IDENTIFIER + ".plist");
		const savedState = join(home, "Library", "Saved Application State", BUNDLE_IDENTIFIER + ".savedState");
		mkdirSync(join(home, "Library", "Preferences"), { recursive: true });
		mkdirSync(savedState, { recursive: true });
		writeFileSync(preferences, "<plist/>");
		writeFileSync(join(savedState, "data.data"), "x");
		const result = uninstallDesktop({ ...hooks, home, env: {}, purgePreferences: (identifier) => purged.push(identifier) });
		assert.equal(result.removed, false, "no app bundle was installed: nothing was removed there");
		assert.equal(result.purged, true);
		assert.deepEqual(purged, [BUNDLE_IDENTIFIER], "cfprefsd's copy is cleared through the hook");
		assert.deepEqual(result.stateRemoved.sort(), [preferences, savedState].sort());
		assert.equal(existsSync(preferences), false);
		assert.equal(existsSync(savedState), false);

		// Without --purge the preferences are not this command's business.
		mkdirSync(join(home, "Library", "Preferences"), { recursive: true });
		writeFileSync(preferences, "<plist/>");
		const kept = uninstallDesktop({ ...hooks, purge: false, home, env: {}, purgePreferences: () => purged.push("should-not-run") });
		assert.equal(kept.purged, false);
		assert.equal(existsSync(preferences), true);
		assert.deepEqual(purged, [BUNDLE_IDENTIFIER]);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("installStatus reports the running server from its own record", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-status-server-"));
	try {
		mkdirSync(join(home, ".dsh-provider-usage"), { recursive: true });
		const status = installStatus({ home, env: {} });
		assert.equal(status.server, null, "no record: nothing is running");
		writeFileSync(join(home, ".dsh-provider-usage", "server.json"), JSON.stringify({ pid: 4242, port: 4321, version: "0.38.2", startedAt: "2026-12-18T00:00:00.000Z" }));
		assert.equal(installStatus({ home, env: {}, isAlive: () => true }).server.running, true);
		assert.equal(installStatus({ home, env: {} }).server.running, false, "a pid that is not alive never reads as running");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("uninstallDesktop --purge refuses a symlinked settings path that leaves home", () => {
	const home = mkdtempSync(join(tmpdir(), "dsh-desktop-purge-link-"));
	const outside = mkdtempSync(join(tmpdir(), "dsh-desktop-purge-outside-"));
	try {
		mkdirSync(join(outside, "data"), { recursive: true });
		writeFileSync(join(outside, "data", "keep.txt"), "keep");
		symlinkSync(outside, join(home, "link"));
		const hooks = { quiet: true, purge: true, stopApp: () => true, bootout: () => {}, disableLaunchAgent: () => {} };
		assert.throws(
			() => uninstallDesktop({ ...hooks, home, env: { DSH_PROVIDER_USAGE_HOME: join(home, "link", "data") } }),
			/not inside/
		);
		assert.equal(existsSync(join(outside, "data", "keep.txt")), true, "the symlink target survives");
	} finally {
		rmSync(home, { recursive: true, force: true });
		rmSync(outside, { recursive: true, force: true });
	}
});
