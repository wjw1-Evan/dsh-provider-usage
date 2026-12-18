// Semver helpers for the update hint: full 2.0.0 precedence, the shape the
// widget and the desktop updater consume, and what is not a version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, isNewerVersion, isPrereleaseVersion, isSameRelease, parseVersion } from "../lib/version.js";

test("parseVersion accepts the version shapes the registry reports", () => {
	// A plain release keeps the three-number shape older consumers rely on.
	assert.deepEqual(parseVersion("0.15.0"), [0, 15, 0]);
	assert.deepEqual(parseVersion("v0.15.0"), [0, 15, 0]);
	assert.deepEqual(parseVersion("1.2"), [1, 2, 0]);
	assert.deepEqual(parseVersion("1.2.3.4"), [1, 2, 3], "a fourth numeric part is ignored, as before");
	assert.deepEqual(parseVersion(" 2.0.1 "), [2, 0, 1]);
	// Build metadata is validated and carries no precedence.
	assert.deepEqual(parseVersion("1.2.3+build.5"), [1, 2, 3]);
	assert.deepEqual(parseVersion("1.2.3-rc.1+build.5"), [1, 2, 3, "rc", 1]);
	assert.deepEqual(parseVersion("1.2.3+build-x.7"), [1, 2, 3]);
	// A prerelease keeps its identifiers, numeric ones as numbers.
	assert.deepEqual(parseVersion("1.2.3-beta.4"), [1, 2, 3, "beta", 4]);
	assert.deepEqual(parseVersion("1.2.3-0.3.7"), [1, 2, 3, 0, 3, 7]);
	assert.deepEqual(parseVersion("1.2.3-x.7.z.92"), [1, 2, 3, "x", 7, "z", 92]);
	assert.deepEqual(parseVersion("1.2.3-alpha-1"), [1, 2, 3, "alpha-1"], "a hyphen may sit inside one identifier");
	assert.deepEqual(parseVersion("v1.2.3-rc.1"), [1, 2, 3, "rc", 1]);
});

test("parseVersion refuses what semver refuses, and what it used to mis-parse", () => {
	for (const text of [
		"not-a-version", "1.x.3", "", null, undefined, "^1.2.3", "=1.2.3", "latest",
		"1..3", "1.2.3.", ".1.2.3", "-1.2.3", "1.2.-3",
		"1.2.3-", "1.2.3-rc..1", "1.2.3-rc.", "1.2.3-.rc",
		"1.2.3+", "1.2.3+a+b", "1.2.3+a..b", "1.2.3+å",
		"1.2.3-rc.1+build+more"
	]) {
		assert.equal(parseVersion(text), null, JSON.stringify(text));
	}
});

test("isNewerVersion applies semver precedence, prereleases included", () => {
	// The ordering from semver.org §11.
	const ladder = [
		"1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2",
		"1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "2.0.0", "2.1.0", "2.1.1"
	];
	for (let left = 0; left < ladder.length; left += 1) {
		for (let right = 0; right < ladder.length; right += 1) {
			const expected = left < right;
			assert.equal(isNewerVersion(ladder[right], ladder[left]), expected, `${ladder[right]} > ${ladder[left]}`);
			const compared = compareVersions(ladder[right], ladder[left]);
			assert.equal(compared > 0, expected, `compare(${ladder[right]}, ${ladder[left]}) > 0`);
			assert.equal(compared < 0, left > right, `compare(${ladder[right]}, ${ladder[left]}) < 0`);
			assert.equal(compared === 0, left === right, `compare(${ladder[right]}, ${ladder[left]}) === 0`);
		}
	}
	// Build metadata never decides; numeric identifiers compare numerically and
	// rank below alphanumeric ones; a longer prerelease ranks higher.
	assert.equal(isNewerVersion("1.0.0+build.2", "1.0.0+build.1"), false);
	assert.equal(isNewerVersion("1.0.0+build.1", "1.0.0"), false);
	assert.equal(isNewerVersion("1.0.0-2", "1.0.0-1"), true);
	assert.equal(isNewerVersion("1.0.0-alpha", "1.0.0-1"), true);
	assert.equal(isNewerVersion("1.0.0-alpha.1", "1.0.0-alpha"), true);
	assert.equal(isNewerVersion("1.0.0-beta", "1.0.0-alpha.1"), true, "alphanumeric identifiers sort lexically");
	assert.equal(isNewerVersion("1.0.0-Alpha", "1.0.0-alpha"), false, "ASCII order: uppercase sorts first");
	assert.equal(isNewerVersion("1.0.0", "1.0.0-rc.1"), true, "the release outranks its own prerelease (used to be false)");
	assert.equal(isNewerVersion("1.0.0-rc.1", "1.0.0"), false);
	// The ordinary cases, unchanged.
	assert.equal(isNewerVersion("0.15.1", "0.15.0"), true);
	assert.equal(isNewerVersion("1.0.0", "0.99.99"), true);
	assert.equal(isNewerVersion("0.15.0", "0.15.0"), false);
	assert.equal(isNewerVersion("v1.2.3", "1.2.3"), false);
	assert.equal(isNewerVersion("0.14.9", "0.15.0"), false);
	assert.equal(isNewerVersion(null, "0.15.0"), false);
	assert.equal(isNewerVersion("0.15.1", null), false);
	assert.equal(isNewerVersion("1.2.3+build", "not-a-version"), false);
	assert.equal(compareVersions("nope", "1.0.0"), null);
});

test("prerelease and release predicates name what the update policy needs", () => {
	assert.equal(isPrereleaseVersion("0.39.0-rc.1"), true);
	assert.equal(isPrereleaseVersion("0.39.0+build.1"), false, "build metadata is not a prerelease");
	assert.equal(isPrereleaseVersion("0.39.0"), false);
	assert.equal(isPrereleaseVersion("nope"), false);
	assert.equal(isSameRelease("0.39.0-rc.2", "0.39.0-rc.1"), true);
	assert.equal(isSameRelease("0.39.0", "0.39.0-rc.1"), true);
	assert.equal(isSameRelease("0.39.1", "0.39.0"), false);
	assert.equal(isSameRelease("0.39.0+build", "0.39.0"), true);
	assert.equal(isSameRelease("nope", "0.39.0"), false);
});
