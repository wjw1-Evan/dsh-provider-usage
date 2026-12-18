// Update surface: what the host may offer depends on how this copy was
// installed. DSH's plugin manager replaces registry copies and pinned-Git
// copies, but refuses a local `link:`/`file:` checkout; a checkout can also
// move ahead of the running host, which only needs a DSH restart.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
	buildUpdateInfo,
	classifyInstallSpec,
	readPackageVersion,
	readProfileInstallSpec
} from "../lib/host/update-info.js";

test("install specs are classified the way DSH's plugin manager treats them", () => {
	assert.equal(classifyInstallSpec("link:/Users/Shared/Projects/dsh-provider-usage"), "local");
	assert.equal(classifyInstallSpec("link:../checkout"), "local");
	assert.equal(classifyInstallSpec("file:/tmp/pkg"), "local");
	assert.equal(classifyInstallSpec("workspace:*"), "local");
	assert.equal(classifyInstallSpec("portal:/tmp/pkg"), "local");
	assert.equal(classifyInstallSpec("./checkout"), "local");
	assert.equal(classifyInstallSpec("/abs/checkout"), "local");
	assert.equal(classifyInstallSpec("^0.25.0"), "registry");
	assert.equal(classifyInstallSpec("0.25.0"), "registry");
	assert.equal(classifyInstallSpec("latest"), "registry");
	assert.equal(classifyInstallSpec("*"), "registry");
	assert.equal(classifyInstallSpec("git+https://github.com/wjw1-Evan/dsh-provider-usage.git#0123456789abcdef0123456789abcdef01234567"), "git");
	assert.equal(classifyInstallSpec("git+https://github.com/wjw1-Evan/dsh-provider-usage.git#0123456789abcdef0123456789abcdef01234567&path:packages/plugin"), "git");
	assert.equal(classifyInstallSpec("git@github.com:wjw1-Evan/dsh-provider-usage.git#0123456789abcdef0123456789abcdef01234567"), "git");
	assert.equal(classifyInstallSpec("github:wjw1-Evan/dsh-provider-usage#0123456789abcdef0123456789abcdef01234567"), "git");
	assert.equal(classifyInstallSpec("git+https://github.com/wjw1-Evan/dsh-provider-usage.git#main"), "git-unpinned");
	assert.equal(classifyInstallSpec("npm:@scope/pkg@1.0.0"), "unknown");
	assert.equal(classifyInstallSpec(""), "unknown");
	assert.equal(classifyInstallSpec(null), "unknown");
});

test("a registry install keeps the DSH-managed update flow", () => {
	const info = buildUpdateInfo({ current: "0.24.0", installed: "0.24.0", latest: "0.25.0", kind: "registry" });
	assert.deepEqual(info, {
		current: "0.24.0",
		installed: "0.24.0",
		available: true,
		latest: "0.25.0",
		managed: true,
		restartRequired: false
	});
	const equal = buildUpdateInfo({ current: "0.25.0", installed: "0.25.0", latest: "0.25.0", kind: "registry" });
	assert.equal(equal.available, false);
	assert.equal(equal.latest, null);
});

test("a linked checkout behind npm is reported as a manual update", () => {
	const info = buildUpdateInfo({ current: "0.24.0", installed: "0.24.0", latest: "0.25.0", kind: "local" });
	assert.equal(info.available, true);
	assert.equal(info.latest, "0.25.0");
	assert.equal(info.managed, false, "DSH cannot replace a link: copy");
	assert.equal(info.restartRequired, false);
});

test("a checkout that already moved ahead only needs a DSH restart", () => {
	// The host loaded 0.24.0; the checkout was switched to 0.25.0 while DSH ran.
	const info = buildUpdateInfo({ current: "0.24.0", installed: "0.25.0", latest: "0.25.0", kind: "local" });
	assert.equal(info.restartRequired, true);
	assert.equal(info.available, false, "the checkout already contains the release");
	assert.equal(info.latest, null);
	assert.equal(info.installed, "0.25.0");
	// A release newer than the checkout is a manual update after the restart.
	const next = buildUpdateInfo({ current: "0.24.0", installed: "0.25.0", latest: "0.26.0", kind: "local" });
	assert.equal(next.restartRequired, true);
	assert.equal(next.available, true);
	assert.equal(next.latest, "0.26.0");
});

test("a checkout ahead of npm is not an update, and unpinned Git is not managed", () => {
	const ahead = buildUpdateInfo({ current: "0.26.0", installed: "0.26.0", latest: "0.25.0", kind: "local" });
	assert.equal(ahead.available, false);
	assert.equal(ahead.restartRequired, false);
	const unpinned = buildUpdateInfo({ current: "0.24.0", installed: "0.24.0", latest: "0.25.0", kind: "git-unpinned" });
	assert.equal(unpinned.managed, false, "DSH needs a full commit SHA to update a Git copy");
});

test("an unreadable install source keeps the pre-fix behavior", () => {
	const info = buildUpdateInfo({ current: "0.24.0", installed: "0.24.0", latest: "0.25.0", kind: "unknown" });
	assert.equal(info.managed, null, "unknown is not a refusal: the old flow stays");
	assert.equal(info.available, true);
	assert.equal(info.restartRequired, false);
});

test("updateCheck off hides the npm release but not the local restart hint", () => {
	const info = buildUpdateInfo({ current: "0.24.0", installed: "0.25.0", latest: "0.26.0", kind: "local", enabled: false });
	assert.equal(info.available, false);
	assert.equal(info.latest, null);
	assert.equal(info.restartRequired, true);
});

test("the profile manifest supplies the saved dependency spec", () => {
	const dir = mkdtempSync(join(tmpdir(), "dpu-update-info-"));
	try {
		writeFileSync(join(dir, "package.json"), JSON.stringify({
			dependencies: { "dsh-multi-provider-usage": "link:/Users/Shared/Projects/dsh-provider-usage" }
		}));
		assert.equal(readProfileInstallSpec(dir, "dsh-multi-provider-usage"), "link:/Users/Shared/Projects/dsh-provider-usage");
		assert.equal(readProfileInstallSpec(dir, "another-package"), null);
		assert.equal(readProfileInstallSpec(join(dir, "missing"), "dsh-multi-provider-usage"), null);
		assert.equal(readProfileInstallSpec("", "dsh-multi-provider-usage"), null);
		writeFileSync(join(dir, "broken.json"), "{");
		assert.equal(readPackageVersion(join(dir, "broken.json")), "");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("readPackageVersion returns the declared version", () => {
	const dir = mkdtempSync(join(tmpdir(), "dpu-version-"));
	try {
		mkdirSync(join(dir, "nested"));
		writeFileSync(join(dir, "nested", "package.json"), JSON.stringify({ version: "1.2.3" }));
		assert.equal(readPackageVersion(pathToFileURL(join(dir, "nested", "package.json"))), "1.2.3");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a prerelease release is offered only to somebody already on that prerelease", () => {
	// The rule of every semver range (`^x.y.z`): a release never moves to a
	// prerelease, a prerelease moves within its own x.y.z or to a release. A
	// `next` tag that reached `latest` by mistake therefore never offers a
	// release candidate to users on a release.
	const offered = (current, latest) => buildUpdateInfo({ current, installed: current, latest, kind: "registry" });
	assert.equal(offered("0.38.2", "0.39.0-rc.1").available, false);
	assert.equal(offered("0.38.2", "0.39.0-rc.1").latest, null);
	assert.equal(offered("0.38.2", "0.39.0+build.7").available, true, "build metadata is not a prerelease");
	assert.equal(offered("0.38.2", "0.39.0+build.7").latest, "0.39.0+build.7");
	assert.equal(offered("0.39.0-rc.1", "0.39.0-rc.2").available, true, "the same x.y.z moves to its next prerelease");
	assert.equal(offered("0.39.0-rc.1", "0.39.0").available, true, "and to its release");
	assert.equal(offered("0.39.0-rc.1", "0.40.0-beta.1").available, false, "but not to another x.y.z's prerelease");
	assert.equal(offered("0.39.0-rc.2", "0.39.0-rc.1").available, false);
	assert.equal(offered("1.0.0", "1.0.0-rc.1").available, false, "the release outranks its prerelease");
	assert.equal(offered("1.0.0-rc.1", "1.0.0").available, true);
	// A linked checkout follows the same rule for the manual-update hint.
	const local = buildUpdateInfo({ current: "0.38.2", installed: "0.38.2", latest: "0.39.0-rc.1", kind: "local" });
	assert.equal(local.available, false);
	const devRestart = buildUpdateInfo({ current: "0.39.0-rc.1", installed: "0.39.0-rc.2", latest: null, kind: "local" });
	assert.equal(devRestart.restartRequired, true, "a checkout's own prerelease step still only needs a restart");
});
