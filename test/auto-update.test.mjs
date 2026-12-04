// Auto-update decisions: version comparison, safe fast-forward for linked
// checkouts, and in-place self-update for installed packages. No network or
// real git process is touched.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { gzipSync } from "node:zlib";
import {
	applyCheckoutUpdate,
	applyPackageUpdate,
	detectInstall,
	isNewerVersion,
	isReleaseVersion,
	parseTarball,
	resolvePackageRelease,
	startAutoUpdate,
	verifyIntegrity
} from "../lib/auto-update.js";

function tempDir() {
	const dir = mkdtempSync(join(tmpdir(), "dsh-auto-update-"));
	writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "0.3.0" }));
	return dir;
}

function fakeGit(overrides = {}) {
	const calls = [];
	const execImpl = async (_file, args) => {
		const command = args.slice(2).join(" ");
		calls.push(command);
		if (overrides[command] !== undefined) {
			const value = overrides[command];
			if (value instanceof Error) throw value;
			return { stdout: value, stderr: "" };
		}
		if (command === "rev-parse --abbrev-ref HEAD") return { stdout: "main\n", stderr: "" };
		if (command === "status --porcelain -uno") return { stdout: "", stderr: "" };
		if (command === "fetch --quiet origin main") return { stdout: "", stderr: "" };
		if (command === "merge-base --is-ancestor HEAD origin/main") return { stdout: "", stderr: "" };
		if (command === "merge --ff-only origin/main") return { stdout: "Updating\n", stderr: "" };
		throw new Error(`unexpected git command: ${command}`);
	};
	return { calls, execImpl };
}

/** Build one 512-byte tar header + body (+ padding). */
function tarEntry(path, contents, type = "0") {
	const body = Buffer.from(contents);
	const header = Buffer.alloc(512);
	header.write(path.slice(0, 100), 0, "utf8");
	header.write("0000644\0", 100, "utf8");
	header.write("0000000\0", 108, "utf8");
	header.write("0000000\0", 116, "utf8");
	header.write(`${body.length.toString(8).padStart(11, "0")}\0`, 124, "utf8");
	header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136, "utf8");
	header.write("        ", 148, "utf8"); // checksum placeholder: spaces
	header.write(type, 156, "utf8");
	header.write("ustar\0", 257, "utf8");
	header.write("00", 263, "utf8");
	let sum = 0;
	for (const byte of header) sum += byte;
	header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "utf8");
	const padding = Buffer.alloc((512 - (body.length % 512)) % 512);
	return Buffer.concat([header, body, padding]);
}

/** Wrap `{ path: contents }` in a gzipped tar buffer. */
function tarGz(entries) {
	const parts = Object.entries(entries).map(([path, contents]) => tarEntry(path, contents));
	return gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));
}

/** Build a valid pax extended-header record. */
function paxRecord(key, value) {
	const body = ` ${key}=${value}\n`;
	let length = body.length;
	while (String(length).length + body.length !== length) length = String(length).length + body.length;
	return `${length}${body}`;
}

const timers = {
	setTimeout: () => ({ unref() {} }),
	clearTimeout() {},
	setInterval: () => ({ unref() {} }),
	clearInterval() {}
};

/** A package directory shaped like an installed copy. */
function packageDir(version = "0.2.5") {
	const dir = mkdtempSync(join(tmpdir(), "dsh-package-"));
	mkdirSync(join(dir, "lib"), { recursive: true });
	writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "dsh-multi-provider-usage", version }));
	writeFileSync(join(dir, "lib", "index.js"), "old index");
	writeFileSync(join(dir, "lib", "client.js"), "old client");
	writeFileSync(join(dir, "extras.txt"), "keep me");
	return dir;
}

/** A release tarball with the package surface and one file to ignore. */
function releaseTarball(version = "0.3.0") {
	const root = `dsh-provider-usage-${version}`;
	return tarGz({
		[`${root}/package.json`]: JSON.stringify({ name: "dsh-multi-provider-usage", version }),
		[`${root}/lib/index.js`]: "new index",
		[`${root}/lib/client.js`]: "new client",
		[`${root}/cordis.patch.yml`]: "patch: rows",
		[`${root}/docs/widget.png`]: "png",
		[`${root}/test/ignored.test.mjs`]: "not shipped"
	});
}

/** The npm Subresource Integrity string for a tarball. */
function integrityOf(bytes) {
	return `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
}

/** A fake npm registry "latest" manifest response carrying the tarball's integrity. */
function npmManifest(version, tarballUrl, tarball) {
	return jsonResponse({ version, dist: { tarball: tarballUrl, integrity: integrityOf(tarball) } });
}

/** A fake JSON response; the updater reads the body itself under a size cap. */
function jsonResponse(document) {
	const bytes = Buffer.from(JSON.stringify(document));
	return { ok: true, arrayBuffer: async () => bytes };
}

const failed = () => ({ ok: false, status: 500, arrayBuffer: async () => new ArrayBuffer(0) });
const tarballResponse = (bytes) => ({ ok: true, arrayBuffer: async () => bytes });
const githubRelease = (version) => jsonResponse({ tag_name: `v${version}`, html_url: `https://example.test/v${version}`, published_at: "2026-11-05T00:00:00Z" });

const NPM_TARBALL = "https://registry.npmjs.org/dsh-multi-provider-usage/-/dsh-multi-provider-usage-0.3.0.tgz";
const MIRROR_TARBALL = "https://registry.npmmirror.com/dsh-multi-provider-usage/-/dsh-multi-provider-usage-0.3.0.tgz";

/** Route the three "latest" checks; every other URL downloads `tarball`. */
function releaseSources({ npm, mirror, github, tarball, onDownload }) {
	return async (url) => {
		const u = String(url);
		if (u === LATEST.npm) return npm;
		if (u === LATEST.mirror) return mirror;
		if (u === LATEST.github) return github;
		onDownload?.(u);
		return tarballResponse(tarball);
	};
}

const LATEST = {
	npm: "https://registry.npmjs.org/dsh-multi-provider-usage/latest",
	mirror: "https://registry.npmmirror.com/dsh-multi-provider-usage/latest",
	github: "https://api.github.com/repos/wjw1-Evan/dsh-provider-usage/releases/latest"
};

test("version comparison accepts v-prefixed releases", () => {
	assert.equal(isNewerVersion("v0.3.0", "0.2.5"), true);
	assert.equal(isNewerVersion("0.2.5", "0.2.5"), false);
	assert.equal(isNewerVersion("0.2.4", "0.2.5"), false);
	assert.equal(isNewerVersion("1.0.0", "0.99.99"), true);
});

test("applyCheckoutUpdate fast-forwards a clean main checkout", async () => {
	const checkout = tempDir();
	const git = fakeGit();
	try {
		const result = await applyCheckoutUpdate({ checkout, execImpl: git.execImpl });
		assert.deepEqual(result, { updated: true, reason: null, version: "0.3.0" });
		assert.deepEqual(git.calls, [
			"rev-parse --abbrev-ref HEAD",
			"status --porcelain -uno",
			"fetch --quiet origin main",
			"merge-base --is-ancestor HEAD origin/main",
			"merge --ff-only origin/main"
		]);
	} finally {
		rmSync(checkout, { recursive: true, force: true });
	}
});

test("applyCheckoutUpdate refuses local changes, other branches and divergence", async () => {
	const checkout = tempDir();
	try {
		const dirty = await applyCheckoutUpdate({
			checkout,
			execImpl: fakeGit({ "status --porcelain -uno": " M lib/index.js\n" }).execImpl
		});
		assert.equal(dirty.updated, false);
		assert.match(dirty.reason, /local changes/);

		const branch = await applyCheckoutUpdate({
			checkout,
			execImpl: fakeGit({ "rev-parse --abbrev-ref HEAD": "feature\n" }).execImpl
		});
		assert.equal(branch.updated, false);
		assert.match(branch.reason, /not main/);

		const diverged = await applyCheckoutUpdate({
			checkout,
			execImpl: fakeGit({ "merge-base --is-ancestor HEAD origin/main": new Error("not ancestor") }).execImpl
		});
		assert.equal(diverged.updated, false);
		assert.match(diverged.reason, /diverged/);
	} finally {
		rmSync(checkout, { recursive: true, force: true });
	}
});

test("applyCheckoutUpdate ignores untracked files when checking for local changes", async () => {
	// `status --porcelain -uno` excludes untracked files, so editor scratch
	// files (`.zcode/`, `.env`, …) on disk must not read as "local changes";
	// a tracked edit still does (covered by the refuses-local-changes test).
	const checkout = tempDir();
	writeFileSync(join(checkout, ".zcode"), "scratch");
	const git = fakeGit();
	try {
		const result = await applyCheckoutUpdate({ checkout, execImpl: git.execImpl });
		assert.equal(result.updated, true, "untracked scratch files do not block the fast-forward");
		assert.ok(git.calls.includes("status --porcelain -uno"), "untracked files are excluded from the local-change check");
	} finally {
		rmSync(checkout, { recursive: true, force: true });
	}
});

test("detectInstall distinguishes a link checkout from a market package", () => {
	const dir = tempDir();
	try {
		writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { "dsh-multi-provider-usage": "link:/tmp/checkout" } }));
		assert.deepEqual(detectInstall({ packageDir: "/tmp/profile/node_modules/dsh-multi-provider-usage", profileDir: dir, packageName: "dsh-multi-provider-usage" }), {
			kind: "checkout",
			checkout: "/tmp/checkout"
		});
		writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { "dsh-multi-provider-usage": "^0.2.5" } }));
		assert.deepEqual(detectInstall({ packageDir: "/tmp/profile/node_modules/dsh-multi-provider-usage", profileDir: dir, packageName: "dsh-multi-provider-usage" }), {
			kind: "package",
			checkout: null
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("parseTarball reads regular files and applies pax paths", () => {
	const pax = paxRecord("path", "repo-1.0.0/lib/renamed.js");
	const buffer = Buffer.concat([
		tarEntry("pax-header", pax, "x"),
		tarEntry("repo-1.0.0/lib/original.js", "content"),
		tarEntry("repo-1.0.0/docs", "", "5"),
		tarEntry("long-name", "repo-1.0.0/lib/gnu-long.js\0", "L"),
		tarEntry("short.js", "gnu content"),
		Buffer.alloc(1024)
	]);
	const entries = parseTarball(buffer);
	assert.equal(entries.get("repo-1.0.0/lib/renamed.js").toString(), "content");
	assert.equal(entries.get("repo-1.0.0/lib/gnu-long.js").toString(), "gnu content");
	assert.equal(entries.has("repo-1.0.0/docs"), false, "directories are skipped");
});

test("parseTarball does not leak a pax path across a non-file entry", () => {
	// git archive and GNU tar can emit a pax header naming one entry followed
	// by a directory; the override must die with its own entry, not rename the
	// next file (which the updater would then write to the wrong path).
	const pax = paxRecord("path", "repo-1.0.0/lib/wrong.js");
	const buffer = Buffer.concat([
		tarEntry("pax-header", pax, "x"),
		tarEntry("repo-1.0.0/docs", "", "5"),
		tarEntry("repo-1.0.0/lib/index.js", "real index"),
		Buffer.alloc(1024)
	]);
	const entries = parseTarball(buffer);
	assert.equal(entries.get("repo-1.0.0/lib/index.js").toString(), "real index", "the file keeps its own name");
	assert.equal(entries.has("repo-1.0.0/lib/wrong.js"), false, "the pax path is not reused for a later file");
});

test("applyPackageUpdate replaces the packaged files and keeps unrelated ones", async () => {
	const dir = packageDir();
	try {
		const tarball = releaseTarball("0.3.0");
		const result = await applyPackageUpdate({
			packageDir: dir,
			tarballUrl: NPM_TARBALL,
			integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }],
			fetchImpl: async () => tarballResponse(tarball),
			packageName: "dsh-multi-provider-usage",
			expectVersion: "0.3.0"
		});
		assert.equal(result.version, "0.3.0");
		assert.equal(result.files, 5);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index");
		assert.equal(readFileSync(join(dir, "lib", "client.js"), "utf8"), "new client");
		assert.equal(readFileSync(join(dir, "cordis.patch.yml"), "utf8"), "patch: rows");
		assert.equal(readFileSync(join(dir, "package.json"), "utf8").includes("\"0.3.0\""), true);
		assert.equal(readFileSync(join(dir, "extras.txt"), "utf8"), "keep me");
		assert.equal(existsSync(join(dir, "test", "ignored.test.mjs")), false, "test files are never shipped");
		assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith(".dsh-update")), [], "the staging directory is removed");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("applyPackageUpdate refuses a tarball that is not the expected version", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	try {
		await assert.rejects(
			applyPackageUpdate({
				packageDir: dir,
				tarballUrl: NPM_TARBALL,
				integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }],
				fetchImpl: async () => tarballResponse(tarball),
				packageName: "dsh-multi-provider-usage",
				expectVersion: "0.4.0"
			}),
			/expected v0\.4\.0/
		);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index", "nothing is written on a bad release");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the updater fast-forwards a link checkout and reports restartRequired", async () => {
	const checkout = tempDir();
	const git = fakeGit();
	const updater = startAutoUpdate({
		packageDir: checkout,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async () => githubRelease("0.3.0"),
		execImpl: git.execImpl,
		timers,
		detect: () => ({ kind: "checkout", checkout }),
		now: () => 1_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "updated");
		assert.equal(state.version, "0.3.0");
		assert.equal(state.restartRequired, true);
	} finally {
		updater.dispose();
		rmSync(checkout, { recursive: true, force: true });
	}
});

test("a market-installed copy updates itself from the release tarball", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const fetched = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({
			npm: npmManifest("0.3.0", NPM_TARBALL, tarball),
			mirror: npmManifest("0.3.0", MIRROR_TARBALL, tarball),
			github: githubRelease("0.3.0"),
			tarball,
			onDownload: (url) => fetched.push(url)
		}),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "updated");
		assert.equal(state.version, "0.3.0");
		assert.equal(state.restartRequired, true);
		assert.deepEqual(fetched, [NPM_TARBALL], "the npm registry tarball is downloaded first; the mirror is only a fallback");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a release this session already applied is not re-downloaded until restart", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const tarballDownloads = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({
			npm: npmManifest("0.3.0", NPM_TARBALL, tarball),
			mirror: npmManifest("0.3.0", MIRROR_TARBALL, tarball),
			github: failed(),
			tarball,
			onDownload: (url) => tarballDownloads.push(url)
		}),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const first = await updater.checkNow(true);
		assert.equal(first.status, "updated");
		assert.equal(tarballDownloads.length, 1, "the first check downloads the tarball once");

		const second = await updater.checkNow(true);
		assert.equal(second.status, "updated", "the restart notice stays up");
		assert.equal(second.restartRequired, true, "the restart notice stays up");
		assert.equal(tarballDownloads.length, 1, "the same release is not re-downloaded");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a failed self-update leaves an actionable notice instead of a broken install", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			const u = String(url);
			if (u === LATEST.npm) return npmManifest("0.3.0", NPM_TARBALL, tarball);
			if (u === LATEST.mirror) return npmManifest("0.3.0", MIRROR_TARBALL, tarball);
			return failed();
		},
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 3_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "available");
		assert.equal(state.latestVersion, "0.3.0");
		assert.match(state.message, /HTTP 500/);
		assert.match(state.message, /all sources/, "the message lists every download source");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("autoUpdate=false disables the checker without touching the network", async () => {
	let fetched = false;
	const updater = startAutoUpdate({
		packageDir: "/tmp/package",
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: false, autoUpdateCheckHours: 6 }),
		fetchImpl: async () => { fetched = true; return { ok: true, json: async () => ({ tag_name: "v0.3.0" }) }; },
		timers
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "disabled");
		assert.equal(fetched, false);
	} finally {
		updater.dispose();
	}
});

test("a package install falls back to the registry when GitHub is unreachable", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const tarballDownloads = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({
			npm: npmManifest("0.3.0", NPM_TARBALL, tarball),
			mirror: npmManifest("0.3.0", MIRROR_TARBALL, tarball),
			github: failed(),
			tarball,
			onDownload: (url) => tarballDownloads.push(url)
		}),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "updated");
		assert.equal(state.version, "0.3.0");
		assert.deepEqual(tarballDownloads, [NPM_TARBALL]);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("the download falls back to the next source when the first fails", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const downloads = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			const u = String(url);
			if (u === LATEST.npm) return npmManifest("0.3.0", NPM_TARBALL, tarball);
			if (u === LATEST.mirror) return npmManifest("0.3.0", MIRROR_TARBALL, tarball);
			if (u === LATEST.github) return failed();
			downloads.push(u);
			return u === NPM_TARBALL ? failed() : tarballResponse(tarball);
		},
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "updated");
		assert.equal(state.version, "0.3.0");
		assert.deepEqual(downloads, [NPM_TARBALL, MIRROR_TARBALL]);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("every source failing the check reports an error instead of an update", async () => {
	const dir = packageDir();
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async () => failed(),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "error");
		assert.match(state.message, /release check failed from all sources/);
		assert.match(state.message, /npm registry check 500/);
		assert.match(state.message, /GitHub release check 500/);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a local write failure stops the source chain instead of retrying", { skip: process.platform === "win32" }, async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const downloads = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			const u = String(url);
			if (u === LATEST.npm) return npmManifest("0.3.0", NPM_TARBALL, tarball);
			if (u === LATEST.mirror) return npmManifest("0.3.0", MIRROR_TARBALL, tarball);
			if (u === LATEST.github) return failed();
			downloads.push(u);
			return tarballResponse(tarball);
		},
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		chmodSync(dir, 0o555);
		const state = await updater.checkNow(true);
		assert.equal(state.status, "available");
		assert.match(state.message, /EACCES|EPERM/);
		assert.match(state.message, /not writable/, "the message carries a permission hint");
		assert.equal(downloads.length, 1, "no other download source is tried for a local failure");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		chmodSync(dir, 0o755);
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("only plain X.Y.Z strings count as installable releases", () => {
	assert.equal(isReleaseVersion("1.2.3"), true);
	assert.equal(isReleaseVersion("v1.2.3"), true);
	assert.equal(isReleaseVersion("1.2.3-rc.1"), false, "prereleases are never auto-installed");
	assert.equal(isReleaseVersion("1.2.3+build.1"), false);
	assert.equal(isReleaseVersion("1.2"), false);
	assert.equal(isReleaseVersion(""), false);
	assert.equal(isReleaseVersion(null), false);
});

test("verifyIntegrity accepts sha512 and sha1 metadata and rejects other bytes", () => {
	const body = Buffer.from("release bytes");
	assert.equal(verifyIntegrity(body, { integrity: integrityOf(body) }), true);
	assert.equal(verifyIntegrity(body, { shasum: createHash("sha1").update(body).digest("hex") }), true);
	assert.equal(verifyIntegrity(body, { integrity: integrityOf(Buffer.from("other bytes")) }), false);
	assert.equal(verifyIntegrity(body, { integrity: "sha512-not-base64!" }), false);
	assert.equal(verifyIntegrity(body, {}), false, "no metadata never passes");
});

test("parseTarball refuses a header whose body runs past the buffer", () => {
	const header = tarEntry("repo-1.0.0/lib/index.js", "content").subarray(0, 512);
	assert.throws(() => parseTarball(header), /truncated/);
});

test("applyPackageUpdate removes packaged files the release no longer ships", async () => {
	const dir = packageDir();
	mkdirSync(join(dir, "lib", "legacy"));
	writeFileSync(join(dir, "lib", "legacy", "old-module.js"), "stale");
	mkdirSync(join(dir, "docs"));
	writeFileSync(join(dir, "docs", "old.png"), "stale");
	try {
		const tarball = releaseTarball("0.3.0");
		await applyPackageUpdate({
					packageDir: dir,
					tarballUrl: NPM_TARBALL,
					integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }],
					fetchImpl: async () => tarballResponse(tarball),
					packageName: "dsh-multi-provider-usage",
					expectVersion: "0.3.0"
				})
		assert.equal(existsSync(join(dir, "lib", "legacy")), false, "modules dropped by the release are deleted");
		assert.equal(existsSync(join(dir, "docs", "old.png")), false);
		assert.equal(readFileSync(join(dir, "docs", "widget.png"), "utf8"), "png");
		assert.equal(readFileSync(join(dir, "extras.txt"), "utf8"), "keep me", "unrelated files survive");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("applyPackageUpdate refuses to install without integrity metadata or over HTTP", async () => {
	const dir = packageDir();
	try {
		const tarball = releaseTarball("0.3.0");
		const base = { packageDir: dir, fetchImpl: async () => tarballResponse(tarball), expectVersion: "0.3.0" };
		await assert.rejects(applyPackageUpdate({ ...base, tarballUrl: NPM_TARBALL }), /integrity metadata/);
		await assert.rejects(
			applyPackageUpdate({ ...base, tarballUrl: "http://registry.npmjs.org/x.tgz", integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }] }),
			/HTTPS/
		);
		await assert.rejects(
			applyPackageUpdate({ ...base, tarballUrl: NPM_TARBALL, integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }], expectVersion: "0.4.0-rc.1" }),
			/plain X\.Y\.Z/
		);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index", "nothing is written");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("applyPackageUpdate rejects bytes that fail the published integrity", async () => {
	const dir = packageDir();
	try {
		const tarball = releaseTarball("0.3.0");
		await assert.rejects(
			applyPackageUpdate({
				packageDir: dir,
				tarballUrl: NPM_TARBALL,
				integrityChecks: [{ label: "npm", integrity: integrityOf(Buffer.from("a different tarball")) }],
				fetchImpl: async () => tarballResponse(tarball),
				packageName: "dsh-multi-provider-usage",
				expectVersion: "0.3.0"
			}),
			/failed the npm integrity check/
		);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index", "tampered bytes never reach the package");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("applyPackageUpdate stops streaming as soon as the size cap is exceeded", async () => {
	const dir = packageDir();
	let cancelled = false;
	const chunks = [Buffer.alloc(700), Buffer.alloc(700), Buffer.alloc(700)];
	const streaming = {
		ok: true,
		headers: { get: () => null },
		body: {
			getReader: () => ({
				read: async () => (chunks.length > 0 ? { done: false, value: chunks.shift() } : { done: true, value: undefined }),
				cancel: async () => {
					cancelled = true;
				},
				releaseLock() {}
			})
		}
	};
	try {
		await assert.rejects(
			applyPackageUpdate({
				packageDir: dir,
				tarballUrl: NPM_TARBALL,
				integrityChecks: [{ label: "npm", integrity: "sha512-AAAA" }],
				fetchImpl: async () => streaming,
				expectVersion: "0.3.0",
				maxBytes: 1024
			}),
			/larger than 1024 bytes/
		);
		assert.equal(cancelled, true, "the download is cancelled, not just discarded");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a release only one source reports is held back until a second source confirms it", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const downloads = [];
	let clock = 2_000_000;
	let checks = 0;
	const sources = releaseSources({ npm: npmManifest("0.3.0", NPM_TARBALL, tarball), mirror: failed(), github: failed(), tarball, onDownload: (url) => downloads.push(url) });
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			checks += 1;
			return sources(url);
		},
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => clock
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "unconfirmed");
		assert.equal(state.latestVersion, "0.3.0");
		assert.match(state.message, /only by npm/);
		assert.equal(state.restartRequired, false);
		assert.deepEqual(downloads, [], "nothing is downloaded on a single opinion");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
		assert.equal(checks, 3);

		// Asked again after an hour rather than after the full interval.
		clock += 30 * 60_000;
		await updater.checkNow(false);
		assert.equal(checks, 3, "inside the hour: no network call");
		clock += 31 * 60_000;
		const later = await updater.checkNow(false);
		assert.equal(checks, 6, "the retry happened");
		assert.equal(later.status, "unconfirmed", "the mirror still answers with an error");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});


test("a source reporting a version nobody else has cannot push it", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("9.9.9");
	const downloads = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({
			npm: npmManifest("0.2.5", "https://registry.npmjs.org/dsh-multi-provider-usage/-/dsh-multi-provider-usage-0.2.5.tgz", tarball),
			mirror: npmManifest("9.9.9", MIRROR_TARBALL, tarball),
			github: githubRelease("0.2.5"),
			tarball,
			onDownload: (url) => downloads.push(url)
		}),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "unconfirmed");
		assert.equal(state.latestVersion, "9.9.9");
		assert.match(state.message, /only by npmmirror/);
		assert.deepEqual(downloads, []);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});


test("two registries that disagree about the bytes for the same version block the install", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const otherBuild = jsonResponse({ version: "0.3.0", dist: { tarball: MIRROR_TARBALL, integrity: integrityOf(Buffer.from("a different build")) } });
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({
			npm: npmManifest("0.3.0", NPM_TARBALL, tarball),
			mirror: otherBuild,
			github: githubRelease("0.3.0"),
			tarball
		}),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "available");
		assert.match(state.message, /failed the (npm|npmmirror) integrity check/);
		assert.match(state.message, /all sources/);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});


test("a prerelease is never auto-installed even when every source offers it", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.4.0-rc.1");
	const downloads = [];
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({
			npm: npmManifest("0.4.0-rc.1", NPM_TARBALL, tarball),
			mirror: npmManifest("0.4.0-rc.1", MIRROR_TARBALL, tarball),
			github: jsonResponse({ tag_name: "v0.4.0-rc.1" }),
			tarball,
			onDownload: (url) => downloads.push(url)
		}),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "error", "no source produced an installable release");
		assert.match(state.message, /no usable release version/);
		assert.match(state.message, /no usable tag/);
		assert.deepEqual(downloads, []);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});


test("a registry manifest without integrity metadata is not trusted", async () => {
	const tarball = releaseTarball("0.3.0");
	const noIntegrity = jsonResponse({ version: "0.3.0", dist: { tarball: NPM_TARBALL } });
	const release = await resolvePackageRelease({
		packageName: "dsh-multi-provider-usage",
		fetchImpl: releaseSources({ npm: noIntegrity, mirror: noIntegrity, github: githubRelease("0.3.0"), tarball })
	});
	assert.equal(release.confirmed, false, "GitHub alone cannot confirm a release");
	assert.match(release.reason, /only by GitHub/);
	assert.equal(release.integrityChecks, undefined);
});

test("resolvePackageRelease ignores a dist.tarball that leaves the registry hosts", async () => {
	const tarball = releaseTarball("0.3.0");
	const release = await resolvePackageRelease({
		packageName: "dsh-multi-provider-usage",
		fetchImpl: releaseSources({
			npm: npmManifest("0.3.0", "https://evil.example/dsh.tgz", tarball),
			mirror: npmManifest("0.3.0", MIRROR_TARBALL, tarball),
			github: failed(),
			tarball
		})
	});
	assert.equal(release.confirmed, true);
	assert.deepEqual(release.tarballUrls, [NPM_TARBALL, MIRROR_TARBALL], "the canonical registry URL replaces a foreign tarball URL");
});

// --- regressions found by the v0.12.0 hardening audit ---

/** A fetch shim for a registry redirect response. */
function redirectResponse(location, status = 302) {
	return { ok: false, status, headers: { get: (name) => (String(name).toLowerCase() === "location" ? location : null) } };
}

const MIRROR_CDN_TARBALL = "https://cdn.npmmirror.com/packages/dsh-multi-provider-usage/0.3.0/dsh-multi-provider-usage-0.3.0.tgz";

test("applyPackageUpdate survives a package directory with a trailing separator", async () => {
	// Production derives packageDir from fileURLToPath(new URL("..", import.meta.url)),
	// which always ends with a separator. A stale sweep that measures that prefix
	// by length then treats every freshly written file as stale and deletes it.
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	try {
		mkdirSync(join(dir, "lib", "legacy"));
		writeFileSync(join(dir, "lib", "legacy", "old-module.js"), "stale");
		const result = await applyPackageUpdate({
			packageDir: dir + sep,
			tarballUrl: NPM_TARBALL,
			integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }],
			fetchImpl: async () => tarballResponse(tarball),
			packageName: "dsh-multi-provider-usage",
			expectVersion: "0.3.0"
		});
		assert.equal(result.files, 5);
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index", "the files just written are not swept as stale");
		assert.equal(readFileSync(join(dir, "lib", "client.js"), "utf8"), "new client");
		assert.equal(readFileSync(join(dir, "package.json"), "utf8").includes("\"0.3.0\""), true);
		assert.equal(readFileSync(join(dir, "docs", "widget.png"), "utf8"), "png");
		assert.equal(existsSync(join(dir, "lib", "legacy")), false, "a genuinely stale module is still removed");
		assert.equal(readFileSync(join(dir, "extras.txt"), "utf8"), "keep me", "unrelated files survive");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("applyPackageUpdate follows a registry redirect to its own CDN", async () => {
	// registry.npmmirror.com answers a .tgz request with a 302 to cdn.npmmirror.com;
	// refusing every redirect made every mirror download fail.
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const seen = [];
	try {
		const result = await applyPackageUpdate({
			packageDir: dir,
			tarballUrl: MIRROR_TARBALL,
			integrityChecks: [{ label: "npmmirror", integrity: integrityOf(tarball) }],
			fetchImpl: async (url) => {
				seen.push(String(url));
				if (String(url) === MIRROR_TARBALL) return redirectResponse(MIRROR_CDN_TARBALL);
				return tarballResponse(tarball);
			},
			packageName: "dsh-multi-provider-usage",
			expectVersion: "0.3.0"
		});
		assert.deepEqual(seen, [MIRROR_TARBALL, MIRROR_CDN_TARBALL], "the redirect target is fetched instead of failing");
		assert.equal(result.version, "0.3.0");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("applyPackageUpdate refuses a redirect that leaves the registry hosts", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const seen = [];
	try {
		await assert.rejects(
			applyPackageUpdate({
				packageDir: dir,
				tarballUrl: MIRROR_TARBALL,
				integrityChecks: [{ label: "npmmirror", integrity: integrityOf(tarball) }],
				fetchImpl: async (url) => {
					seen.push(String(url));
					return redirectResponse("https://evil.example/dsh.tgz");
				},
				packageName: "dsh-multi-provider-usage",
				expectVersion: "0.3.0"
			}),
			/redirected off the registry hosts/
		);
		assert.deepEqual(seen, [MIRROR_TARBALL], "the hostile location is never fetched");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index", "nothing is written");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a v-prefixed registry version installs instead of failing the version match", async () => {
	// isReleaseVersion("v0.3.0") is true and registries may publish the tag verbatim,
	// so the manifest check must compare parsed versions rather than raw strings.
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	try {
		const result = await applyPackageUpdate({
			packageDir: dir,
			tarballUrl: NPM_TARBALL,
			integrityChecks: [{ label: "npm", integrity: integrityOf(tarball) }],
			fetchImpl: async () => tarballResponse(tarball),
			packageName: "dsh-multi-provider-usage",
			expectVersion: "v0.3.0"
		});
		assert.equal(result.version, "0.3.0");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "new index");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a single-source answer after an apply keeps the restart notice", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	let mirrorUp = true;
	let githubUp = true;
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			const u = String(url);
			if (u === LATEST.npm) return npmManifest("0.3.0", NPM_TARBALL, tarball);
			if (u === LATEST.mirror) return mirrorUp ? npmManifest("0.3.0", MIRROR_TARBALL, tarball) : failed();
			if (u === LATEST.github) return githubUp ? githubRelease("0.3.0") : failed();
			return tarballResponse(tarball);
		},
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 4_000_000
	});
	try {
		const first = await updater.checkNow(true);
		assert.equal(first.status, "updated");
		assert.equal(first.restartRequired, true);
		// Two of the three sources go quiet: the release is still the one already
		// installed, so the pending restart must not be downgraded to "unconfirmed".
		mirrorUp = false;
		githubUp = false;
		const later = await updater.checkNow(true);
		assert.equal(later.status, "updated");
		assert.equal(later.restartRequired, true, "the restart notice survives a single-source answer");
		assert.equal(later.message, null);
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a release the install already has is up-to-date even when one source reports it", async () => {
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.3.0",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: releaseSources({ npm: npmManifest("0.3.0", NPM_TARBALL, tarball), mirror: failed(), github: failed(), tarball }),
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 2_000_000
	});
	try {
		const state = await updater.checkNow(true);
		assert.equal(state.status, "up-to-date", "a single opinion about the installed version is not a pending install");
		assert.equal(state.message, null, "no waiting-for-a-second-source notice");
		assert.equal(readFileSync(join(dir, "lib", "index.js"), "utf8"), "old index");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});
test("an unconfirmed release is retried on the next hourly tick, not the one after", async () => {
	// The first check runs 15s after start (FIRST_CHECK_DELAY_MS) while the tick
	// fires on an exact 1h interval, so the retry gate must open slightly early
	// or the drift pushes the retry past the tick and into the second hour.
	const dir = packageDir();
	const tarball = releaseTarball("0.3.0");
	let clock = 15_000;
	let checks = 0;
	const sources = releaseSources({ npm: npmManifest("0.3.0", NPM_TARBALL, tarball), mirror: failed(), github: failed(), tarball });
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			checks += 1;
			return sources(url);
		},
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => clock
	});
	try {
		const first = await updater.checkNow(true);
		assert.equal(first.status, "unconfirmed");
		assert.equal(checks, 3);
		// The scheduler tick fires 1h after start, i.e. 59m45s after this check.
		clock = 3_600_000;
		const ticked = await updater.checkNow(false);
		assert.equal(checks, 6, "the first hourly tick after an unconfirmed answer retries");
		assert.equal(ticked.status, "unconfirmed");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});

test("an unconfirmed newer release does not clear a pending restart", async () => {
	const dir = packageDir();
	const first = releaseTarball("0.3.0");
	const second = releaseTarball("0.4.0");
	let newest = "0.3.0";
	const tarballFor = () => (newest === "0.3.0" ? first : second);
	const integrityFor = () => integrityOf(tarballFor());
	const updater = startAutoUpdate({
		packageDir: dir,
		profileDir: "/tmp/profile",
		packageName: "dsh-multi-provider-usage",
		currentVersion: "0.2.5",
		getConfig: () => ({ autoUpdate: true, autoUpdateCheckHours: 6 }),
		fetchImpl: async (url) => {
			const u = String(url);
			if (u === LATEST.npm) {
				const bytes = Buffer.from(JSON.stringify({ version: newest, dist: { tarball: NPM_TARBALL, integrity: integrityFor() } }));
				return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes };
			}
			if (u === LATEST.mirror) {
				// The mirror lags one release behind, so it never confirms a newer tip.
				const bytes = Buffer.from(JSON.stringify({ version: "0.3.0", dist: { tarball: MIRROR_TARBALL, integrity: integrityOf(first) } }));
				return { ok: true, status: 200, headers: { get: () => null }, arrayBuffer: async () => bytes };
			}
			if (u === LATEST.github) return failed();
			return tarballResponse(tarballFor());
		},
		execImpl: async () => { throw new Error("must not run git"); },
		timers,
		detect: () => ({ kind: "package", checkout: null }),
		now: () => 5_000_000
	});
	try {
		const applied = await updater.checkNow(true);
		assert.equal(applied.status, "updated");
		assert.equal(applied.restartRequired, true);
		// npmmirror lags, so v0.4.0 is reported by npm only: it cannot be installed
		// yet, but the restart DSH already asked for must stay on screen.
		newest = "0.4.0";
		const held = await updater.checkNow(true);
		assert.equal(held.status, "unconfirmed");
		assert.equal(held.latestVersion, "0.4.0");
		assert.equal(held.restartRequired, true, "the pending restart survives an unconfirmed newer release");
	} finally {
		updater.dispose();
		rmSync(dir, { recursive: true, force: true });
	}
});
