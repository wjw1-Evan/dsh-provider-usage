// App-only updater: registry checks, semver gating, apply orchestration and the
// detached runner handoff. No network and no real installer are used here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
	UpdateError,
	createUpdateService,
	isNewerVersion,
	isUpdateVersion,
	parseVersion
} from "../desktop/lib/update.mjs";
import { appExecutablePath, appInstallPath, desktopHome } from "../desktop/lib/paths.mjs";

function tempHome() {
	return mkdtempSync(join(tmpdir(), "dsh-desktop-update-"));
}

function installFakeApp(home, version = "0.17.0") {
	const appPath = appInstallPath({ home });
	const executable = appExecutablePath(appPath);
	mkdirSync(join(executable, ".."), { recursive: true });
	writeFileSync(executable, "#!/bin/sh\n");
	writeFileSync(join(appPath, "Contents", "Info.plist"), `<plist><dict><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
	return appPath;
}

function metadataResponse(version) {
	const body = JSON.stringify({
		version,
		dist: {
			tarball: `https://registry.npmjs.org/dsh-multi-provider-usage/-/dsh-multi-provider-usage-${version}.tgz`,
			integrity: `sha512-${Buffer.alloc(64).toString("base64")}`
		}
	});
	return {
		ok: true,
		status: 200,
		headers: { get: (name) => (name.toLowerCase() === "content-length" ? String(Buffer.byteLength(body)) : null) },
		arrayBuffer: async () => Buffer.from(body)
	};
}

function fakeChild() {
	const listeners = new Map();
	return {
		unref() {},
		once(event, handler) { listeners.set(event, handler); },
		on(event, handler) { listeners.set(event, handler); },
		emit(event, ...args) { listeners.get(event)?.(...args); }
	};
}

function createService(options = {}) {
	const home = options.home ?? tempHome();
	const appPath = options.appPath ?? installFakeApp(home, options.version ?? "0.17.0");
	return {
		home,
		appPath,
		service: createUpdateService({
			home,
			env: {},
			version: options.version ?? "0.17.0",
			appPath,
			runtime: null,
			platform: "darwin",
			buildTools: options.buildTools ?? (() => true),
			loginEnabled: true,
			fetchImpl: options.fetchImpl ?? (async () => metadataResponse("0.18.0")),
			spawnImpl: options.spawnImpl ?? (() => fakeChild()),
			now: options.now ?? Date.now
		})
	};
}

test("update versions compare without the DSH semver module", () => {
	assert.deepEqual(parseVersion("v0.18.0"), [0, 18, 0]);
	assert.deepEqual(parseVersion("1.2"), [1, 2, 0]);
	assert.equal(parseVersion("not-a-version"), null);
	assert.equal(isNewerVersion("0.18.0", "0.17.9"), true);
	assert.equal(isNewerVersion("0.17.0", "0.17.0"), false);
	assert.equal(isNewerVersion("0.16.9", "0.17.0"), false);
	assert.equal(isUpdateVersion("0.18.0"), true);
	assert.equal(isUpdateVersion("0.18.0-beta.1"), true);
	assert.equal(isUpdateVersion("0.18"), false);
});

test("the update check caches success and failure and reports availability", async () => {
	let calls = 0;
	let now = 1_000_000;
	const { service, home } = createService({
		now: () => now,
		fetchImpl: async () => {
			calls += 1;
			return metadataResponse("0.18.0");
		}
	});
	const first = await service.check(false);
	assert.equal(first.available, true);
	assert.equal(first.latest, "0.18.0");
	assert.equal(first.current, "0.17.0");
	assert.equal(first.canApply, true);
	assert.equal(first.reason, null);
	assert.equal(calls, 1);
	await service.check(false);
	assert.equal(calls, 1, "a success is cached for 24h");
	now += 24 * 60 * 60 * 1000 + 1;
	await service.check(false);
	assert.equal(calls, 2, "an expired success checks again");
	rmSync(home, { recursive: true, force: true });
});

test("registry failures are recorded, cached for an hour, and never throw", async () => {
	let calls = 0;
	let now = 2_000_000;
	const { service, home } = createService({
		now: () => now,
		fetchImpl: async () => {
			calls += 1;
			throw new Error("offline");
		}
	});
	const first = await service.check(false);
	assert.equal(first.available, false);
	assert.equal(first.error.code, "update-check-failed");
	assert.match(first.error.message, /offline/);
	await service.check(false);
	assert.equal(calls, 1);
	now += 60 * 60 * 1000 + 1;
	await service.check(false);
	assert.equal(calls, 2);
	rmSync(home, { recursive: true, force: true });
});

test("canApply explains development builds and missing build tools", async () => {
	const devHome = tempHome();
	const dev = createUpdateService({
		home: devHome,
		env: {},
		version: "0.17.0",
		appPath: join(devHome, "dev", "DSH Provider Usage.app"),
		runtime: null,
		platform: "darwin",
		buildTools: () => true,
		loginEnabled: true,
		fetchImpl: async () => metadataResponse("0.18.0")
	});
	const devCheck = await dev.check(false);
	assert.equal(devCheck.canApply, false);
	assert.equal(devCheck.reason, "development-build");
	rmSync(devHome, { recursive: true, force: true });

	const noTools = createService({ buildTools: () => false });
	const noToolsCheck = await noTools.service.check(false);
	assert.equal(noToolsCheck.canApply, false);
	assert.equal(noToolsCheck.reason, "build-tools-missing");
	rmSync(noTools.home, { recursive: true, force: true });
});

test("apply validates the latest version, writes the journal and spawns the runner", async () => {
	let spawned = null;
	const { service, home, appPath } = createService({
		spawnImpl: (command, args, options) => {
			spawned = { command, args, options };
			return fakeChild();
		}
	});
	await service.check(false);
	const result = await service.apply("0.18.0");
	assert.equal(result.ok, true);
	assert.equal(result.phase, "starting");
	assert.equal(result.version, "0.18.0");
	assert.equal(spawned.command, process.execPath);
	assert.ok(spawned.args.includes("--version"));
	assert.ok(spawned.args.includes("0.18.0"));
	assert.ok(spawned.args.includes("--app"));
	assert.ok(spawned.args.includes(appPath));
	assert.ok(spawned.args.includes("--desktop-home"));
	assert.equal(spawned.options.detached, true);
	const state = JSON.parse(readFileSync(join(desktopHome({ home, env: {} }), "update-state.json"), "utf8"));
	assert.equal(state.phase, "starting");
	assert.equal(state.version, "0.18.0");
	const status = service.status();
	assert.equal(status.job.phase, "starting");
	assert.equal(status.canApply, false);
	assert.equal(status.reason, "update-in-progress");
	rmSync(home, { recursive: true, force: true });
});

test("a runner that exits without recording a result stops blocking the next update", async () => {
	const child = fakeChild();
	const { service, home } = createService({ spawnImpl: () => child });
	await service.check(false);
	await service.apply("0.18.0");
	assert.equal(service.status().reason, "update-in-progress");
	child.emit("exit", 1, null);
	const status = service.status();
	assert.equal(status.job.phase, "failed", "the abandoned journal is marked failed");
	assert.equal(status.reason, null, "a new update is allowed again");
	rmSync(home, { recursive: true, force: true });
});

test("a job that keeps making progress is not stale just because it started long ago", () => {
	const now = 1_000_000_000;
	const { service, home } = createService({ now: () => now });
	const stateFile = join(desktopHome({ home, env: {} }), "update-state.json");
	mkdirSync(dirname(stateFile), { recursive: true });
	try {
		writeFileSync(stateFile, JSON.stringify({
			phase: "installing",
			version: "0.18.0",
			startedAt: new Date(now - 60 * 60_000).toISOString(),
			updatedAt: new Date(now - 60_000).toISOString()
		}));
		assert.equal(service.status().job.phase, "installing", "updatedAt keeps a long build alive");
		writeFileSync(stateFile, JSON.stringify({
			phase: "installing",
			version: "0.18.0",
			startedAt: new Date(now - 60 * 60_000).toISOString(),
			updatedAt: new Date(now - 11 * 60_000).toISOString()
		}));
		assert.equal(service.status().job, null, "a job with no progress for ten minutes is stale");
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

test("apply refuses a non-latest version and unsupported installations", async () => {
	const { service, home } = createService();
	await service.check(false);
	await assert.rejects(() => service.apply("0.17.5"), (error) => {
		assert.ok(error instanceof UpdateError);
		assert.equal(error.code, "update-not-available");
		assert.equal(error.status, 409);
		return true;
	});
	rmSync(home, { recursive: true, force: true });

	const devHome = tempHome();
	const dev = createUpdateService({
		home: devHome,
		env: {},
		version: "0.17.0",
		appPath: join(devHome, "dev", "DSH Provider Usage.app"),
		runtime: null,
		platform: "darwin",
		buildTools: () => true,
		loginEnabled: true,
		fetchImpl: async () => metadataResponse("0.18.0")
	});
	await dev.check(false);
	await assert.rejects(() => dev.apply("0.18.0"), (error) => {
		assert.equal(error.code, "update-unsupported");
		assert.equal(error.details.reason, "development-build");
		return true;
	});
	rmSync(devHome, { recursive: true, force: true });
});
