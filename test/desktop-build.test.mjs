// The build's --output guard must refuse destructive or foreign destinations
// before anything is deleted, and Info.plist values must be escaped. Nothing
// here compiles or signs: every refusal happens ahead of the first write.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import {
	APP_BUNDLE_NAME,
	APP_DISPLAY_NAME,
	APP_ICON_CLASSIC,
	APP_ICON_MODERN,
	APP_ICON_NAME,
	BUNDLE_IDENTIFIER,
	LOCALIZED_DISPLAY_NAMES,
	PACKAGE_DIR,
	appIconSource,
	buildDesktopApp,
	defaultAppPath,
	infoPlist,
	infoPlistStrings,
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

test("infoPlist declares the icon and asks Launch Services to localize the name", () => {
	const plist = infoPlist("1.2.3");
	assert.ok(plist.includes("<key>CFBundleIconFile</key>\n\t<string>" + APP_ICON_NAME + "</string>"));
	assert.ok(plist.includes("<key>LSHasLocalizedDisplayName</key>\n\t<true/>"));
	assert.ok(plist.includes("<key>CFBundleDisplayName</key>\n\t<string>" + APP_DISPLAY_NAME + "</string>"));
	assert.ok(plist.includes("<key>CFBundleName</key>\n\t<string>" + APP_DISPLAY_NAME + "</string>"));
	for (const language of Object.keys(LOCALIZED_DISPLAY_NAMES)) {
		assert.ok(plist.includes("<string>" + language + "</string>"), language + " is declared");
	}
});

test("infoPlistStrings carries the display name for each system language", () => {
	assert.match(infoPlistStrings("en"), /"CFBundleDisplayName" = "DSH Quota";/);
	assert.match(infoPlistStrings("zh-Hans"), /"CFBundleDisplayName" = "DSH 额度";/);
	assert.match(infoPlistStrings("zh-Hant"), /"CFBundleDisplayName" = "DSH 額度";/);
	assert.match(infoPlistStrings("zh-Hans"), /"CFBundleName" = "DSH 额度";/);
	assert.throws(() => infoPlistStrings("fr"), /unknown localization/);
});

test("the icon artwork the build renders into AppIcon.icns is part of the package", () => {
	assert.equal(existsSync(appIconSource(PACKAGE_DIR, 15)), true);
	assert.equal(existsSync(appIconSource(PACKAGE_DIR, 27)), true);
});

test("the desktop bundle copies every shared provider module", () => {
	const source = readFileSync(new URL("../desktop/build.mjs", import.meta.url), "utf8");
	for (const directory of ["lib/providers", "lib/opencode-console"]) {
		for (const name of readdirSync(new URL(`../${directory}`, import.meta.url))) {
			if (!name.endsWith(".js")) continue;
			assert.ok(source.includes(`"${name}"`), `${directory}/${name} is imported by the shared barrel but missing from the build copy list`);
		}
	}
});

test("every module the server's import closure reaches is on a copy list", () => {
	const source = readFileSync(new URL("../desktop/build.mjs", import.meta.url), "utf8");
	const listAfter = (anchor) => {
		const start = source.indexOf(anchor);
		assert.notEqual(start, -1, `copy list "${anchor}" not found`);
		const open = source.indexOf("[", start);
		return source.slice(open + 1, source.indexOf("]", open)).match(/"([^"]+)"/g).map((name) => name.replace(/"/g, ""));
	};
	const copied = new Set([
		...listAfter('for (const name of ["atomic-write.mjs"').map((name) => "desktop/lib/" + name),
		...listAfter('for (const name of ["providers.js"').map((name) => "lib/" + name),
		...listAfter('mkdirSync(join(resourceDir, "lib", "providers"), { recursive: true });').map((name) => "lib/providers/" + name),
		...listAfter('mkdirSync(join(resourceDir, "lib", "providers", "glm"), { recursive: true });').map((name) => "lib/providers/glm/" + name),
		...listAfter('mkdirSync(join(resourceDir, "lib", "opencode-console"), { recursive: true });').map((name) => "lib/opencode-console/" + name)
	]);
	assert.ok(copied.has("lib/version.js"), "the updater imports lib/version.js");
	assert.ok(copied.has("desktop/lib/atomic-write.mjs"), "the server, config, runtime and login-item writes use atomic-write.mjs");

	// Walk relative imports from the bundled roots; nothing reached may be
	// missing from the lists, or the installed app would fail on import.
	const seen = new Set();
	const queue = ["desktop/server.mjs", ...[...copied].filter((name) => name.startsWith("desktop/lib/"))];
	while (queue.length > 0) {
		const file = queue.pop();
		if (seen.has(file)) continue;
		seen.add(file);
		const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
		for (const match of text.matchAll(/(?:from\s+|import\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g)) {
			const target = normalizePath(file, match[1]);
			if (target.startsWith("lib/") || target.startsWith("desktop/")) {
				assert.ok(copied.has(target), `${file} imports ${target}, which is not copied into the bundle`);
				queue.push(target);
			}
		}
	}
	assert.ok(seen.has("lib/version.js") && seen.has("desktop/lib/atomic-write.mjs"), "the walk actually reached the new modules");
});

/** Resolve a relative specifier against its importing file, as a POSIX path from the package root. */
function normalizePath(from, specifier) {
	const parts = from.split("/").slice(0, -1);
	for (const segment of specifier.split("/")) {
		if (segment === ".") continue;
		if (segment === "..") parts.pop();
		else parts.push(segment);
	}
	return parts.join("/");
}

test("appIconSource uses edge-to-edge artwork on macOS 26 and later only", () => {
	assert.equal(appIconSource("/repo", 15).endsWith("/desktop/macos/" + APP_ICON_CLASSIC), true);
	assert.equal(appIconSource("/repo", 26).endsWith("/desktop/macos/" + APP_ICON_MODERN), true);
	assert.equal(appIconSource("/repo", 27).endsWith("/desktop/macos/" + APP_ICON_MODERN), true);
	assert.equal(appIconSource("/repo", 0).endsWith("/desktop/macos/" + APP_ICON_CLASSIC), true);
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

test("the build CLI still runs when it is launched through a symlinked path", () => {
	// macOS /tmp and symlinked checkouts hand argv[1] its symlinks while the
	// module has its real path; comparing the two literally made `node
	// <link>/desktop/build.mjs` exit 0 without building anything.
	const dir = mkdtempSync(join(tmpdir(), "dsh-desktop-build-link-"));
	try {
		symlinkSync(PACKAGE_DIR, join(dir, "link"));
		const result = spawnSync(process.execPath, [join(dir, "link", "desktop", "build.mjs"), "--output", "/"], { encoding: "utf8" });
		assert.notEqual(result.status, 0, "the entry check must recognise the launch");
		assert.match(result.stderr, /^\[desktop:build\] refusing output \/: /);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
