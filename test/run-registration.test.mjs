// Every test file must be imported by run.mjs: the single-process runner is
// what CI and `npm test` execute, so a new file that is not listed there is
// silently never run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

test("run.mjs registers every test file", () => {
	const runner = readFileSync(new URL("./run.mjs", import.meta.url), "utf8");
	const registered = new Set([...runner.matchAll(/import "\.\/([^"]+\.test\.mjs)";/g)].map((match) => match[1]));
	const files = readdirSync(new URL(".", import.meta.url)).filter((name) => name.endsWith(".test.mjs"));
	const missing = files.filter((name) => !registered.has(name));
	assert.deepEqual(missing, [], "test files missing from run.mjs");
});
