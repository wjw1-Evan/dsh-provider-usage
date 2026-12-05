// The plugin no longer updates itself: DSH's plugin manager and the plugin
// market own the profile's package.json and pnpm-lock.yaml. The only semver
// logic left is the read-only "newer release on npm" hint, so it gets focused
// coverage here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isNewerVersion, parseVersion } from "../lib/version.js";

test("parseVersion accepts the version shapes the registry reports", () => {
	assert.deepEqual(parseVersion("0.15.0"), [0, 15, 0]);
	assert.deepEqual(parseVersion("v0.15.0"), [0, 15, 0]);
	assert.deepEqual(parseVersion("1.2"), [1, 2, 0]);
	assert.deepEqual(parseVersion("1.2.3-beta.4"), [1, 2, 3]);
	assert.deepEqual(parseVersion("1.2.3.4"), [1, 2, 3]);
	assert.deepEqual(parseVersion(" 2.0.1 "), [2, 0, 1]);
	assert.equal(parseVersion("not-a-version"), null);
	assert.equal(parseVersion("1.x.3"), null);
	assert.equal(parseVersion(""), null);
	assert.equal(parseVersion(null), null);
});

test("isNewerVersion only reports strictly higher releases", () => {
	assert.equal(isNewerVersion("0.15.1", "0.15.0"), true);
	assert.equal(isNewerVersion("0.16.0", "0.15.99"), true);
	assert.equal(isNewerVersion("1.0.0", "0.99.99"), true);
	assert.equal(isNewerVersion("0.15.0", "0.15.0"), false);
	assert.equal(isNewerVersion("v1.2.3", "1.2.3"), false);
	assert.equal(isNewerVersion("0.14.9", "0.15.0"), false);
	assert.equal(isNewerVersion("1.2.3-beta.1", "1.2.3"), false);
	assert.equal(isNewerVersion(null, "0.15.0"), false);
	assert.equal(isNewerVersion("0.15.1", null), false);
});
