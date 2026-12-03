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
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DESKTOP_DIR = dirname(fileURLToPath(import.meta.url));
export const PACKAGE_DIR = dirname(DESKTOP_DIR);
export const BUILD_DIR = join(DESKTOP_DIR, "build");
export const APP_BUNDLE_NAME = "DSH Provider Usage.app";
export const APP_EXECUTABLE_NAME = "DSHProviderUsage";

/** @param {string} [root] */
export function defaultAppPath(root = PACKAGE_DIR) {
	return join(root, "desktop", "build", APP_BUNDLE_NAME);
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

function infoPlist(version) {
	return [
		'<?xml version="1.0" encoding="UTF-8"?>',
		'<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
		'<plist version="1.0">',
		'<dict>',
		'	<key>CFBundleDevelopmentRegion</key>',
		'	<string>en</string>',
		'	<key>CFBundleDisplayName</key>',
		'	<string>DSH Provider Usage</string>',
		'	<key>CFBundleExecutable</key>',
		'	<string>' + APP_EXECUTABLE_NAME + '</string>',
		'	<key>CFBundleIdentifier</key>',
		'	<string>com.dsh.provider-usage.desktop</string>',
		'	<key>CFBundleInfoDictionaryVersion</key>',
		'	<string>6.0</string>',
		'	<key>CFBundleName</key>',
		'	<string>DSH Provider Usage</string>',
		'	<key>CFBundlePackageType</key>',
		'	<string>APPL</string>',
		'	<key>CFBundleShortVersionString</key>',
		'	<string>' + version + '</string>',
		'	<key>CFBundleVersion</key>',
		'	<string>' + version + '</string>',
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
		'	<string>DSH Provider Usage</string>',
		'</dict>',
		'</plist>',
		''
	].join("\n");
}

function copyFile(from, to) {
	mkdirSync(dirname(to), { recursive: true });
	cpSync(from, to);
}

/**
 * Build the .app bundle into desktop/build.
 * @param {{ root?: string, output?: string, version?: string, quiet?: boolean }} [options]
 */
export function buildDesktopApp(options = {}) {
	if (process.platform !== "darwin") {
		throw new Error("The macOS desktop companion can only be built on macOS.");
	}
	const root = resolve(options.root ?? PACKAGE_DIR);
	const version = options.version ?? readPackageVersion(root);
	const output = resolve(options.output ?? defaultAppPath(root));
	const resourceDir = join(output, "Contents", "Resources");
	const macosDir = join(output, "Contents", "MacOS");
	const executablePath = join(macosDir, APP_EXECUTABLE_NAME);

	if (!output.endsWith(".app")) throw new Error("output must be an .app bundle path");
	if (!existsSync(join(root, "desktop", "server.mjs"))) {
		throw new Error("desktop/server.mjs is missing");
	}

	rmSync(output, { recursive: true, force: true });
	mkdirSync(macosDir, { recursive: true });
	mkdirSync(join(resourceDir, "desktop"), { recursive: true });
	mkdirSync(join(resourceDir, "lib"), { recursive: true });

	writeFileSync(join(output, "Contents", "Info.plist"), infoPlist(version));
	writeFileSync(join(output, "Contents", "PkgInfo"), "APPL????");

	// Server, UI, and desktop helper modules.
	copyFile(join(root, "desktop", "server.mjs"), join(resourceDir, "desktop", "server.mjs"));
	for (const name of ["config.mjs", "credentials.mjs", "launch-agent.mjs", "paths.mjs", "runtime.mjs", "usage.mjs"]) {
		copyFile(join(root, "desktop", "lib", name), join(resourceDir, "desktop", "lib", name));
	}
	for (const name of ["index.html", "app.js", "style.css"]) {
		copyFile(join(root, "desktop", "ui", name), join(resourceDir, "desktop", "ui", name));
	}

	// Provider adapters. desktop/lib/usage.mjs imports ../../lib/providers.js,
	// which resolves to Contents/Resources/lib/providers.js.
	for (const name of ["providers.js", "opencode-console.js", "util.js"]) {
		copyFile(join(root, "lib", name), join(resourceDir, "lib", name));
	}
	copyFile(join(root, "package.json"), join(resourceDir, "package.json"));

	const arch = process.arch === "arm64" ? "arm64" : "x86_64";
	const compileArgs = [
		"swiftc",
		"-O",
		"-swift-version", "5",
		"-target", arch + "-apple-macos12.0",
		"-framework", "AppKit",
		"-framework", "WebKit",
		"-framework", "CoreGraphics",
		"-o", executablePath,
		join(root, "desktop", "macos", "main.swift")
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

const invokedDirectly = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) {
	try {
		main();
	} catch (error) {
		console.error("[desktop:build] " + (error instanceof Error ? error.message : String(error)));
		process.exitCode = 1;
	}
}
