// The build's --output guard must refuse destructive or foreign destinations
// before anything is deleted, and Info.plist values must be escaped. Nothing
// here compiles or signs: every refusal happens ahead of the first write.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
	APP_BUNDLE_NAME,
	BUNDLE_IDENTIFIER,
	PACKAGE_DIR,
	buildDesktopApp,
	defaultAppPath,
	infoPlist,
	validateOutputPath,
	xmlEscape
} from "../desktop/build.mjs";

function scratch() {
	const base = mkdtempSync(join(tmpdir(), "dsh-desktop-build-"));
	const home = join(base, "home");
	const root = join(base, "src");
	mkdirSync(home);
	mkdirSync(join(root, "desktop", "build"), { recursive: true });
	return { base, home, root };
}

function writeBundle(appPath, identifier) {
	mkdirSync(join(appPath, "Contents"), { recursive: true });
	writeFileSync(join(appPath, "Contents", "Info.plist"), infoPlist("1.0.0").replace(BUNDLE_IDENTIFIER, identifier));
}

test("xmlEscape escapes every XML text-node metacharacter", () => {
	assert.equal(xmlEscape("1.2.3"), "1.2.3");
	assert.equal(xmlEscape("<b>&'\""), "&lt;b&gt;&amp;&apos;&quot;");
});

test("infoPlist escapes the version string instead of splicing it in", () => {
	const plist = infoPlist("1.0</string><string>x&y");
	assert.ok(!plist.includes("</string><string>x"), "no raw markup from the version");
	assert.ok(plist.includes("1.0&lt;/string&gt;&lt;string&gt;x&amp;y"));
	assert.ok(plist.includes("<key>CFBundleIdentifier</key>\n\t<string>" + BUNDLE_IDENTIFIER + "</string>"));
});

test("validateOutputPath accepts the default location and a fresh .app path", () => {
	const { root, home } = scratch();
	try {
		assert.equal(validateOutputPath(defaultAppPath(root), { root, home }), defaultAppPath(root));
		const fresh = join(home, "Desktop", "Fresh.app");
		assert.equal(validateOutputPath(fresh, { root, home }), fresh);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("validateOutputPath refuses /, the home directory, and its ancestors", () => {
	const { root, home } = scratch();
	try {
		for (const target of ["/", home, join(home, "..")]) {
			assert.throws(() => validateOutputPath(target, { root, home }), /home directory or one of its ancestors/, target);
		}
		assert.throws(() => validateOutputPath("", { root, home }), /output path is empty/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("validateOutputPath refuses a non-bundle path inside the source tree", () => {
	const { root, home } = scratch();
	try {
		assert.throws(() => validateOutputPath(root, { root, home }), /\.app bundle path \(it is inside the source tree\)/);
		assert.throws(() => validateOutputPath(join(root, "desktop", "out"), { root, home }), /\.app bundle path \(it is inside the source tree\)/);
		assert.throws(() => validateOutputPath(join(home, "out"), { root, home }), /^Error: output must be an \.app bundle path: /);
		assert.equal(validateOutputPath(join(root, "desktop", "build", "X.app"), { root, home }), join(root, "desktop", "build", "X.app"));
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("validateOutputPath refuses existing paths that are not our own bundle", () => {
	const { base, root, home } = scratch();
	try {
		const file = join(home, "file.app");
		writeFileSync(file, "x");
		const plainDir = join(home, "plain.app");
		mkdirSync(plainDir);
		const foreign = join(home, "Other.app");
		writeBundle(foreign, "com.example.other");
		const ours = join(home, APP_BUNDLE_NAME);
		writeBundle(ours, BUNDLE_IDENTIFIER);
		const link = join(home, "link.app");
		symlinkSync(ours, link, "dir");

		assert.throws(() => validateOutputPath(file, { root, home }), /not a directory/);
		assert.throws(() => validateOutputPath(plainDir, { root, home }), /not an \.app bundle/);
		assert.throws(() => validateOutputPath(foreign, { root, home }), /belongs to com\.example\.other/);
		assert.throws(() => validateOutputPath(link, { root, home }), /symlink/);
		assert.equal(validateOutputPath(ours, { root, home }), ours);
		assert.equal(existsSync(join(foreign, "Contents", "Info.plist")), true, "refusal must not touch the existing bundle");
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test("buildDesktopApp refuses a bad --output before touching the filesystem", () => {
	const { base, root, home } = scratch();
	try {
		assert.throws(() => buildDesktopApp({ root, output: "/" }), /refusing output \/: /);
		// buildDesktopApp vets against the real home directory, never a test fixture.
		assert.throws(() => buildDesktopApp({ root, output: homedir() }), /refusing output .*: it is the home directory/);
		assert.throws(() => buildDesktopApp({ root, output: join(homedir(), "..") }), /refusing output .*ancestors/);
		assert.throws(() => buildDesktopApp({ root, output: join(root, "desktop") }), /inside the source tree/);
		assert.deepEqual(readdirSync(home), [], "nothing was written or removed");
	} finally {
		rmSync(base, { recursive: true, force: true });
	}
});

test("the build CLI exits non-zero with a clear message for a bad --output", () => {
	const result = spawnSync(process.execPath, [join(PACKAGE_DIR, "desktop", "build.mjs"), "--output", "/"], { encoding: "utf8" });
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /^\[desktop:build\] refusing output \/: /);
	assert.equal(result.stdout, "");
});
