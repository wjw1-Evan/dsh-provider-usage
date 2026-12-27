// Verify the actual archive against the project's installed peer dependencies.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const root = mkdtempSync(join(process.cwd(), ".pack-check-"));
try {
	const [archive] = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", root], { encoding: "utf8" }));
	execFileSync("tar", ["-xzf", join(root, archive.filename), "-C", root]);
	const pkg = join(root, "package");
	const manifest = JSON.parse(readFileSync(join(pkg, "package.json")));
	const file = name => join(pkg, name);
	for (const name of [...Object.values(manifest.bin), ...Object.values(manifest.exports), manifest.dsh.bundle.patch,
		"windows/CredentialStore.cs", "windows/panel.ps1", "desktop/macos/Keychain.swift", "docs/upgrade.md"]) {
		assert.ok(existsSync(file(name)), "Missing " + name);
	}
	const host = await import(pathToFileURL(file(manifest.main)).href);
	assert.equal(typeof host.apply, "function");
	assert.equal(execFileSync(process.execPath, [file(manifest.bin["dsh-provider-usage-desktop"]), "--version"], {encoding:"utf8"}).trim(), manifest.version);
	console.log("Validated package", archive.filename, archive.integrity);
} finally {
	rmSync(root, { force: true, recursive: true });
}
