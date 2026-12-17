// Bundle manifest contract: the package ships the companion element-reference
// plugin, and one bundle patch activates both rows. DSH binds an inserted row
// to a bundle only when that bundle declares the package in `dependencies`
// (peer and dev dependencies are ignored), so the dependency and the patch row
// are one contract and are checked together.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const patch = readFileSync(new URL("../cordis.patch.yml", import.meta.url), "utf8");

test("the bundle declares dsh-element-ref as its own dependency", () => {
	const range = pkg.dependencies?.["dsh-element-ref"];
	assert.equal(typeof range, "string", "dsh-element-ref is a runtime dependency");
	assert.match(range, /^\^?\d+\.\d+\.\d+/, "the declared range is a concrete semver range");
});

test("one bundle patch inserts both the widget and dsh-element-ref", () => {
	const ids = [...patch.matchAll(/^\s*-\s*id:\s*(\S+)\s*$/gm)].map((match) => match[1]);
	assert.deepEqual(ids, ["dsh-multi-provider-usage", "dsh-element-ref"]);

	const names = [...patch.matchAll(/^\s*name:\s*["']?([^"'\s]+)["']?\s*$/gm)].map((match) => match[1]);
	assert.deepEqual(names, ["dsh-multi-provider-usage", "dsh-element-ref"]);
});
