// @ts-check
/**
 * Build the native macOS companion bundle.
 *
 * The bundle is self-contained apart from Node.js: it contains the Swift
 * executable, the local server, the standalone UI, and the provider adapters
 * from lib/. The installer copies the result to ~/Applications and writes
 * runtime.json so the shell knows which Node binary to spawn.
 */

import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const DESKTOP_DIR = dirname(fileURLToPath(import.meta.url));
export const PACKAGE_DIR = dirname(DESKTOP_DIR);
export const BUILD_DIR = join(DESKTOP_DIR, "build");
// The on-disk bundle name never changes: the login item and the updater use it
// to find the installed copy. What users see is APP_DISPLAY_NAME, localized per
// system language through InfoPlist.strings.
export const APP_BUNDLE_NAME = "DSH Provider Usage.app";
export const APP_EXECUTABLE_NAME = "DSHProviderUsage";
export const APP_ICON_NAME = "AppIcon";
// Classic artwork has the 824px squircle and transparent margins; the modern
// variant is edge-to-edge for macOS 26's icon treatment (see appIconSource).
export const APP_ICON_CLASSIC = "app-icon.png";
export const APP_ICON_MODERN = "app-icon-bleed.png";
export const BUNDLE_IDENTIFIER = "com.dsh.provider-usage.desktop";

/** User-visible app name per system language. */
export const LOCALIZED_DISPLAY_NAMES = {
	en: "DSH Quota",
	"zh-Hans": "DSH 额度",
	"zh-Hant": "DSH 額度"
};

export const APP_DISPLAY_NAME = LOCALIZED_DISPLAY_NAMES.en;

/**
 * Ordered list of the Swift sources compiled into the native shell. The module
 * is built as one unit, so declaration order does not matter; the names are
 * kept explicit (and main.swift first) because top-level code is only legal in
 * the file literally named main.swift. Add a new file here when splitting more
 * of the shell out.
 */
export const SWIFT_SOURCES = [
	"main.swift",
	"app-delegate.swift",
	"launch-plan.swift",
	"shell-support.swift",
	"status-item.swift",
	"panel-window.swift",
	"panel-resize.swift",
	"web-view.swift",
	"token-bridge.swift",
	"server-process.swift"
];

/** Absolute paths of the Swift sources, in compile order. @param {string} [root] */
export function swiftSourcePaths(root = PACKAGE_DIR) {
	return SWIFT_SOURCES.map((name) => join(root, "desktop", "macos", name));
}

/** @param {string} [root] */
export function defaultAppPath(root = PACKAGE_DIR) {
	return join(root, "desktop", "build", APP_BUNDLE_NAME);
}

/** Escape text for an XML text node (Info.plist values). @param {string} text */
export function xmlEscape(text) {
	return String(text).replace(/[<>&'"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[ch]);
}

/** Escape a value in an old-style .strings file. @param {string} text */
function stringsEscape(text) {
	return String(text).replace(/[\\"]/g, (ch) => "\\" + ch);
}

/**
 * Contents of Resources/<language>.lproj/InfoPlist.strings. Launch Services
 * reads these when LSHasLocalizedDisplayName is set, so Finder and the About
 * window show the app under its localized name while the bundle path stays put.
 * @param {string} language
 */
export function infoPlistStrings(language) {
	const name = LOCALIZED_DISPLAY_NAMES[language];
	if (name === undefined) throw new Error("unknown localization: " + language);
	return [
		'"CFBundleDisplayName" = "' + stringsEscape(name) + '";',
		'"CFBundleName" = "' + stringsEscape(name) + '";',
		""
	].join("\n");
}

/** @param {string} plistPath */
function readBundleIdentifier(plistPath) {
	try {
		const match = /<key>CFBundleIdentifier<\/key>\s*<string>([^<]*)<\/string>/.exec(readFileSync(plistPath, "utf8"));
		return match ? match[1].trim() : "";
	} catch {
		return "";
	}
}

/**
 * Resolve and vet an --output path before anything is deleted or written.
 *
 * Refused: the filesystem root, the user's home directory (or any of its
 * ancestors), a path inside the source tree that is not an .app bundle, an
 * existing path that is not a bundle (file, symlink, plain directory), and an
 * existing bundle that belongs to another application.
 *
 * @param {string} output
 * @param {{ root?: string, home?: string }} [options]
 * @returns {string} the absolute output path
 */
export function validateOutputPath(output, options = {}) {
	if (typeof output !== "string" || output.trim() === "") throw new Error("output path is empty");
	const root = resolve(options.root ?? PACKAGE_DIR);
	const home = resolve(options.home ?? homedir());
	const target = resolve(output);
	if (target === sep || home === target || home.startsWith(target + sep)) {
		throw new Error("refusing output " + target + ": it is the home directory or one of its ancestors");
	}
	const insideSource = target === root || target.startsWith(root + sep);
	if (!target.endsWith(".app")) {
		throw new Error("output must be an .app bundle path" + (insideSource ? " (it is inside the source tree)" : "") + ": " + target);
	}
	if (existsSync(target)) {
		const stat = lstatSync(target);
		const plistPath = join(target, "Contents", "Info.plist");
		if (stat.isSymbolicLink()) throw new Error("refusing output " + target + ": it is a symlink; pass the real path instead");
		if (!stat.isDirectory()) throw new Error("refusing output " + target + ": it exists and is not a directory");
		if (!existsSync(plistPath)) throw new Error("refusing output " + target + ": it exists and is not an .app bundle");
		const identifier = readBundleIdentifier(plistPath);
		if (identifier !== BUNDLE_IDENTIFIER) {
			throw new Error("refusing output " + target + ": existing bundle belongs to " + (identifier || "an unknown application"));
		}
	}
	return target;
}

function readPackageVersion(root) {
	try {
		const parsed = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
		return typeof parsed.version === "string" ? parsed.version : "0.0.0";
	} catch {
		return "0.0.0";
	}
}

function run(command, args, options = {}) {
	try {
		return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
	} catch (error) {
		const stderr = error && typeof error === "object" && "stderr" in error ? String(error.stderr ?? "") : "";
		const stdout = error && typeof error === "object" && "stdout" in error ? String(error.stdout ?? "") : "";
		throw new Error([command + " failed", stdout.trim(), stderr.trim()].filter(Boolean).join("\n"));
	}
}

/** @param {string} version */
export function infoPlist(version) {
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
		'<plist version="1.0">',
		'<dict>',
		'	<key>CFBundleDevelopmentRegion</key>',
		'	<string>en</string>',
		'	<key>CFBundleDisplayName</key>',
		'	<string>' + xmlEscape(APP_DISPLAY_NAME) + '</string>',
		'	<key>CFBundleExecutable</key>',
		'	<string>' + xmlEscape(APP_EXECUTABLE_NAME) + '</string>',
		'	<key>CFBundleIconFile</key>',
		'	<string>' + xmlEscape(APP_ICON_NAME) + '</string>',
		'	<key>CFBundleIdentifier</key>',
		'	<string>' + xmlEscape(BUNDLE_IDENTIFIER) + '</string>',
		'	<key>CFBundleInfoDictionaryVersion</key>',
		'	<string>6.0</string>',
		'	<key>CFBundleLocalizations</key>',
		'	<array>',
		...Object.keys(LOCALIZED_DISPLAY_NAMES).map((language) => '\t\t<string>' + xmlEscape(language) + '</string>'),
		'	</array>',
		'	<key>CFBundleName</key>',
		'	<string>' + xmlEscape(APP_DISPLAY_NAME) + '</string>',
		'	<key>CFBundlePackageType</key>',
		'	<string>APPL</string>',
		'	<key>CFBundleShortVersionString</key>',
		'	<string>' + xmlEscape(version) + '</string>',
		'	<key>CFBundleVersion</key>',
		'	<string>' + xmlEscape(version) + '</string>',
		'	<key>LSHasLocalizedDisplayName</key>',
		'	<true/>',
		'	<key>LSMinimumSystemVersion</key>',
		'	<string>12.0</string>',
		'	<key>LSMultipleInstancesProhibited</key>',
		'	<true/>',
		'	<key>LSUIElement</key>',
		'	<true/>',
		'	<key>NSHighResolutionCapable</key>',
		'	<true/>',
		'	<key>NSPrincipalClass</key>',
		'	<string>NSApplication</string>',
		'	<key>NSHumanReadableCopyright</key>',
		'	<string>' + xmlEscape(APP_DISPLAY_NAME) + '</string>',
		'</dict>',
		'</plist>',
		''
	].join("\n");
}

function copyFile(from, to) {
	mkdirSync(dirname(to), { recursive: true });
	cpSync(from, to);
}

/** iconutil's required iconset entries: rendered size and file suffix. */
const ICONSET_ENTRIES = [
	[16, "16x16"],
	[32, "16x16@2x"],
	[32, "32x32"],
	[64, "32x32@2x"],
	[128, "128x128"],
	[256, "128x128@2x"],
	[256, "256x256"],
	[512, "256x256@2x"],
	[512, "512x512"],
	[1024, "512x512@2x"]
];

/**
 * Pick the artwork for the build host. macOS 26 masks edge-to-edge icons into
 * its new squircle; an icon with transparent margins is instead placed on a
 * compatibility plate, so newer hosts get APP_ICON_MODERN. Older releases show
 * the classic 824px artwork as-is. Both files ship with the package.
 * @param {string} root
 * @param {number} major macOS major version (26+ means the new icon style)
 */
export function appIconSource(root, major) {
	const name = Number(major) >= 26 ? APP_ICON_MODERN : APP_ICON_CLASSIC;
	return join(root, "desktop", "macos", name);
}

/** Major macOS version of the build host, or 0 when sw_vers is unavailable. */
export function macOSMajorVersion() {
	try {
		const value = execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
		const major = Number.parseInt(String(value).trim().split(".")[0], 10);
		return Number.isFinite(major) ? major : 0;
	} catch {
		return 0;
	}
}

/**
 * Render the checked-in 1024px artwork into Contents/Resources/AppIcon.icns.
 * sips and iconutil ship with macOS, so the build needs no image tooling.
 * @param {string} source
 * @param {string} destination
 */
export function buildAppIcon(source, destination) {
	if (!existsSync(source)) throw new Error("app icon artwork is missing: " + source);
	const temp = mkdtempSync(join(tmpdir(), "dsh-appicon-"));
	const iconset = join(temp, APP_ICON_NAME + ".iconset");
	mkdirSync(iconset);
	try {
		for (const [size, name] of ICONSET_ENTRIES) {
			run("sips", ["-z", String(size), String(size), source, "--out", join(iconset, "icon_" + name + ".png")]);
		}
		run("iconutil", ["-c", "icns", iconset, "-o", destination]);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

/**
 * Build the .app bundle into desktop/build.
 * @param {{ root?: string, output?: string, version?: string, quiet?: boolean }} [options]
 */
export function buildDesktopApp(options = {}) {
	// Validate the destination before anything else: a dangerous --output must be
	// refused with the same message on every platform, and the check is pure.
	const root = resolve(options.root ?? PACKAGE_DIR);
	const version = options.version ?? readPackageVersion(root);
	const output = validateOutputPath(options.output ?? defaultAppPath(root), { root });
	if (process.platform !== "darwin") {
		throw new Error("The macOS desktop companion can only be built on macOS.");
	}
	// Fail before writing anything: without the Command Line Tools the Swift
	// compile below would fail with a raw xcrun error after a half-built bundle.
	try {
		run("xcrun", ["--find", "swiftc"]);
	} catch {
		throw new Error("Xcode Command Line Tools are required to build the desktop app: run `xcode-select --install`, then retry.");
	}
	const resourceDir = join(output, "Contents", "Resources");
	const macosDir = join(output, "Contents", "MacOS");
	const executablePath = join(macosDir, APP_EXECUTABLE_NAME);

	if (!existsSync(join(root, "desktop", "server.mjs"))) {
		throw new Error("desktop/server.mjs is missing");
	}

	rmSync(output, { recursive: true, force: true });
	mkdirSync(macosDir, { recursive: true });
	mkdirSync(join(resourceDir, "desktop"), { recursive: true });
	mkdirSync(join(resourceDir, "lib"), { recursive: true });

	writeFileSync(join(output, "Contents", "Info.plist"), infoPlist(version));
	writeFileSync(join(output, "Contents", "PkgInfo"), "APPL????");

	// Icon and per-language display names live next to the executable. Finder
	// and the About window pick the name for the current system language.
	buildAppIcon(appIconSource(root, macOSMajorVersion()), join(resourceDir, APP_ICON_NAME + ".icns"));
	for (const language of Object.keys(LOCALIZED_DISPLAY_NAMES)) {
		const lproj = join(resourceDir, language + ".lproj");
		mkdirSync(lproj, { recursive: true });
		// Write the traditional UTF-16 (.strings) encoding with its BOM, the
		// format the system's localization loaders expect for InfoPlist.strings.
		writeFileSync(join(lproj, "InfoPlist.strings"), Buffer.from("\uFEFF" + infoPlistStrings(language), "utf16le"));
	}

	// Server, UI, and desktop helper modules.
	copyFile(join(root, "desktop", "server.mjs"), join(resourceDir, "desktop", "server.mjs"));
	for (const name of ["atomic-write.mjs", "config.mjs", "credentials.mjs", "keychain.mjs", "launch-agent.mjs", "paths.mjs", "runtime.mjs", "usage.mjs", "update.mjs", "update-runner.mjs"]) {
		copyFile(join(root, "desktop", "lib", name), join(resourceDir, "desktop", "lib", name));
	}
	for (const name of ["index.html", "app.js", "style.css"]) {
		copyFile(join(root, "desktop", "ui", name), join(resourceDir, "desktop", "ui", name));
	}

	// Provider adapters. desktop/lib/usage.mjs imports ../../lib/providers.js,
	// which resolves to Contents/Resources/lib/providers.js and re-exports the
	// adapters from Contents/Resources/lib/providers/*.js.
	// glm-auto-redeem.js is the reset-card schedule both surfaces share; it
	// imports the two adapter helpers through the same barrel. version.js is
	// the semver helper the app updater shares with the host.
	for (const name of ["providers.js", "usage-result.js", "opencode-console.js", "util.js", "glm-auto-redeem.js", "version.js"]) {
		copyFile(join(root, "lib", name), join(resourceDir, "lib", name));
	}
	mkdirSync(join(resourceDir, "lib", "providers"), { recursive: true });
	for (const name of ["accounts.js", "mimo-moonshot.js", "qwen.js", "qwen-team.js", "copilot.js", "copilot-cli.js", "extra-usage.js", "codex-snapshot.js", "claude-snapshot.js", "catalog.js", "common.js", "dual-host.js", "registry.js", "deepseek.js", "opencode-go.js", "command-code.js", "glm.js", "kimi.js", "minimax.js"]) {
		copyFile(join(root, "lib", "providers", name), join(resourceDir, "lib", "providers", name));
	}
	mkdirSync(join(resourceDir, "lib", "providers", "glm"), { recursive: true });
	for (const name of ["account.js", "bases.js", "constants.js", "limits.js", "messages.js", "monitor.js", "read.js", "regions.js"]) {
		copyFile(join(root, "lib", "providers", "glm", name), join(resourceDir, "lib", "providers", "glm", name));
	}
	mkdirSync(join(resourceDir, "lib", "opencode-console"), { recursive: true });
	for (const name of ["balance.js", "constants.js", "credentials.js", "http.js", "numeric.js", "status.js", "store.js", "url.js", "usage.js"]) {
		copyFile(join(root, "lib", "opencode-console", name), join(resourceDir, "lib", "opencode-console", name));
	}
	copyFile(join(root, "package.json"), join(resourceDir, "package.json"));

	const arch = process.arch === "arm64" ? "arm64" : "x86_64";
	// Keep the helper independent of UI code so a UI-only update need not
	// change the binary that owns the Keychain item.
	const helper = join(macosDir, "DSHQuotaKeychain");
	run("xcrun", ["swiftc", "-O", "-swift-version", "5", "-target", arch + "-apple-macos12.0",
		"-framework", "Security", "-o", helper, join(root, "desktop", "macos", "Keychain.swift")]);
	run("codesign", ["--force", "--sign", "-", "--timestamp=none", helper]);
	const compileArgs = [
		"swiftc",
		"-O",
		"-swift-version", "5",
		"-target", arch + "-apple-macos12.0",
		"-framework", "AppKit",
		"-framework", "WebKit",
		"-framework", "CoreGraphics",
		"-o", executablePath,
		...swiftSourcePaths(root)
	];
	if (!options.quiet) console.log("Compiling native shell…");
	const compileOutput = run("xcrun", compileArgs);
	if (!options.quiet && compileOutput.trim() !== "") console.log(compileOutput.trim());
	chmodSync(executablePath, 0o755);

	if (!options.quiet) console.log("Signing (ad-hoc)…");
	run("codesign", ["--force", "--sign", "-", "--timestamp=none", output]);

	const verify = run("codesign", ["--verify", "--strict", output]);
	if (!options.quiet && verify.trim() !== "") console.log(verify.trim());

	return { appPath: output, executablePath, version };
}

/**
 * Build when run directly: node desktop/build.mjs [--output path]
 */
export function main(argv = process.argv.slice(2)) {
	let output;
	for (let index = 0; index < argv.length; index += 1) {
		if (argv[index] === "--output") output = argv[++index];
		else if (argv[index] === "--quiet") {
			// consumed below by buildDesktopApp
		}
	}
	const quiet = argv.includes("--quiet");
	const result = buildDesktopApp({ output, quiet });
	if (quiet) console.log(result.appPath);
	else console.log("Built " + result.appPath);
	return result;
}

// The entry module has its real path while argv[1] keeps the launch path's
// symlinks (macOS /tmp, a linked checkout): compare real paths, or a launch
// through a symlink would exit 0 without building anything.
const invokedDirectly = process.argv[1] !== undefined && realPath(fileURLToPath(import.meta.url)) === realPath(resolve(process.argv[1]));
if (invokedDirectly) {
	try {
		main();
	} catch (error) {
		console.error("[desktop:build] " + (error instanceof Error ? error.message : String(error)));
		process.exitCode = 1;
	}
}

/** A path as the filesystem spells it, for comparing two names of one file. */
function realPath(file) {
	try {
		return realpathSync.native(file);
	} catch {
		return resolve(file);
	}
}
