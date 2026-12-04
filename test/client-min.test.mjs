// The committed lib/client.min.js must always be a fresh minification of
// lib/client.js: DSH serves the file the `./client` export points to
// verbatim, and this plugin's own auto-update fast-forwards clean checkouts
// without running npm install — so the built artifact travels with the
// source. Rebuilding with the same esbuild version must reproduce the
// committed bytes; esbuild is a devDependency, so a checkout whose
// devDependencies are absent (e.g. fast-forwarded in place) skips the check
// and trusts the committed artifact.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";

test("lib/client.min.js is a fresh minification of lib/client.js", async (t) => {
	let esbuild;
	try {
		esbuild = await import("esbuild");
	} catch {
		t.skip("esbuild is not installed; trusting the committed artifact");
		return;
	}
	const committed = path.resolve("lib/client.min.js");
	assert.ok(existsSync(committed), "lib/client.min.js is missing — run npm run build:client and commit it");
	const dir = mkdtempSync(path.join(os.tmpdir(), "dpu-min-"));
	try {
		await esbuild.build({
			entryPoints: [path.resolve("lib/client.js")],
			outfile: path.join(dir, "client.min.js"),
			minify: true,
			legalComments: "none",
			logLevel: "silent"
		});
		const fresh = readFileSync(path.join(dir, "client.min.js"), "utf8");
		const mine = readFileSync(committed, "utf8");
		assert.equal(fresh, mine, "lib/client.min.js is stale — run npm run build:client and commit the result");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("scripts/build-client.mjs rebuilds from a checkout path containing spaces", async (t) => {
	try {
		await import("esbuild");
	} catch {
		t.skip("esbuild is not installed; trusting the committed artifact");
		return;
	}
	// The script resolves its entry/outfile from import.meta.url, so the copy
	// must mirror the repo layout under a directory with a space.
	const root = path.resolve("node_modules", ".cache", "build-space-check");
	const work = path.join(root, "with space");
	mkdirSync(path.join(work, "scripts"), { recursive: true });
	mkdirSync(path.join(work, "lib"), { recursive: true });
	try {
		copyFileSync(path.resolve("scripts", "build-client.mjs"), path.join(work, "scripts", "build-client.mjs"));
		copyFileSync(path.resolve("lib", "client.js"), path.join(work, "lib", "client.js"));
		execFileSync(process.execPath, [path.join(work, "scripts", "build-client.mjs")], { cwd: work, encoding: "utf8" });
		const built = readFileSync(path.join(work, "lib", "client.min.js"), "utf8");
		assert.equal(built, readFileSync(path.resolve("lib", "client.min.js"), "utf8"), "the space-path build is byte-identical to the committed bundle");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

