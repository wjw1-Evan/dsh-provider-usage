import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { accountPartition } from "../lib/host/account-scope.js";

test("opaque history partitions separate credentials, aliases and profiles", async t => {
	const home = mkdtempSync(join(tmpdir(), "quota-identity-"));
	const prior = process.env.DSH_PROFILE_DIR;
	t.after(() => {
		if (prior === undefined) delete process.env.DSH_PROFILE_DIR;
		else process.env.DSH_PROFILE_DIR = prior;
		rmSync(home, { recursive: true, force: true });
	});
	const scope = async (value, id="glm") => {
		const state = accountPartition({}, id, async () => ({ value }), null);
		assert.equal(state.scope(), undefined);
		assert.deepEqual(await state.resolve([]), {value});
		return state.scope();
	};
	process.env.DSH_PROFILE_DIR = home;
	const a = await scope("one-private-token");
	assert.doesNotMatch(a, /private-token/);
	assert.equal(a, await scope("one-private-token"));
	assert.notEqual(a, await scope("two-private-token"));
	assert.notEqual(a, await scope("one-private-token", "glm:WORK"));
	if (process.platform !== "win32") assert.equal(statSync(join(home, ".dsh-quota-history-key")).mode & 0o777, 0o600);
	process.env.DSH_PROFILE_DIR = join(home, "missing");
	assert.notEqual(a, await scope("one-private-token"));
});
