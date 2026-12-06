// The committed lib/client.min.js must always be a fresh minification of
// lib/client.js: DSH serves the file the `./client` export points to
// verbatim, and a checkout updated by DSH's plugin manager or the plugin
// market never re-runs npm install — so the built artifact travels with the
// source. Rebuilding with the same esbuild version must reproduce the
// committed bytes; esbuild is a devDependency, so a checkout whose
// devDependencies are absent (e.g. fast-forwarded in place) skips the check
// and trusts the committed artifact.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { banner, parts } from "../lib/client/index.js";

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
			// Keep in step with scripts/build-client.mjs: UTF-8 output avoids
			// six-byte escapes for every non-ASCII label.
			charset: "utf8",
			logLevel: "silent"
		});
		const fresh = readFileSync(path.join(dir, "client.min.js"), "utf8");
		const mine = readFileSync(committed, "utf8");
		assert.equal(fresh, mine, "lib/client.min.js is stale — run npm run build:client and commit the result");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("lib/client.js is a fresh concatenation of lib/client/parts/*.js", () => {
	// lib/client.js is generated: a banner plus the ordered fragments from the
	// manifest. It is committed, so it can go stale the moment a part is edited
	// without a rebuild.
	const partsDir = path.resolve("lib", "client", "parts");
	const listed = new Set(parts);
	const stray = readdirSync(partsDir)
		.filter((name) => name.endsWith(".js") && !listed.has(name))
		.sort();
	assert.deepEqual(stray, [], "lib/client/parts holds fragments missing from lib/client/index.js — add them to the manifest or delete them");
	const fresh = banner.join("\n") + parts.map((name) => readFileSync(path.join(partsDir, name), "utf8")).join("");
	const committed = readFileSync(path.resolve("lib/client.js"), "utf8");
	assert.equal(committed, fresh, "lib/client.js is stale — run npm run build:client and commit the result");
});

test("scripts/build-client.mjs rebuilds from a checkout path containing spaces", async (t) => {
	try {
		await import("esbuild");
	} catch {
		t.skip("esbuild is not installed; trusting the committed artifact");
		return;
	}
	// The script resolves its entry/outfile from import.meta.url and reads the
	// fragments through lib/client/index.js, so the copy must mirror the repo
	// layout — including lib/client/ — under a directory with a space.
	const root = path.resolve("node_modules", ".cache", "build-space-check");
	const work = path.join(root, "with space");
	mkdirSync(path.join(work, "scripts"), { recursive: true });
	mkdirSync(path.join(work, "lib"), { recursive: true });
	try {
		copyFileSync(path.resolve("scripts", "build-client.mjs"), path.join(work, "scripts", "build-client.mjs"));
		cpSync(path.resolve("lib", "client"), path.join(work, "lib", "client"), { recursive: true });
		execFileSync(process.execPath, [path.join(work, "scripts", "build-client.mjs")], { cwd: work, encoding: "utf8" });
		const built = readFileSync(path.join(work, "lib", "client.min.js"), "utf8");
		assert.equal(built, readFileSync(path.resolve("lib", "client.min.js"), "utf8"), "the space-path build is byte-identical to the committed bundle");
		assert.equal(readFileSync(path.join(work, "lib", "client.js"), "utf8"), readFileSync(path.resolve("lib", "client.js"), "utf8"), "the space-path build regenerates lib/client.js byte-identically");
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
