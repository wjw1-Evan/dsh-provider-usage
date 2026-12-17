// Runtime session-header fix: the fetch wrapper adds x-opencode-session only
// when the AsyncLocalStorage context's gateway base matches the request URL.
// The wrapper is process-global, so this file runs last in test/run.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHost } from "./support/harness.mjs";

// Load the module through the host's package graph (the loader hook is active).
const session = await import("../lib/opencode-session.js");
const host = await loadHost();

test("withSession runs an async iterator inside the session context", async () => {
	const seen = [];
	async function* source() {
		seen.push("a");
		yield 1;
		seen.push("b");
		yield 2;
	}
	const wrapped = session.withSession(source(), { sessionId: "s", base: "https://opencode.ai/inference/go" });
	const values = [];
	for await (const value of wrapped) values.push(value);
	assert.deepEqual(values, [1, 2]);
	assert.deepEqual(seen, ["a", "b"]);
});

test("withSession keeps the iterator protocol when return and throw are missing", async () => {
	const iterator = {
		index: 0,
		next() {
			this.index += 1;
			return Promise.resolve(this.index <= 2 ? { done: false, value: this.index } : { done: true, value: void 0 });
		}
	};
	const wrapped = session.withSession({ [Symbol.asyncIterator]() { return iterator; } }, { sessionId: "s", base: "https://opencode.ai/inference/go" });
	assert.deepEqual(await wrapped.next(), { done: false, value: 1 });
	assert.deepEqual(await wrapped.return(), { done: true, value: void 0 });
	await assert.rejects(wrapped.throw(new Error("boom")), /boom/);
});

test("recordStream and sessionDiag expose the last llm/stream observation", () => {
	const before = session.sessionDiag().streamSeen;
	session.recordStream({ provider: "opencode-go", hasSessionId: true, base: "https://opencode.ai/inference/go", baseFrom: "settings" });
	const diag = session.sessionDiag();
	assert.equal(diag.streamSeen, before + 1);
	assert.equal(diag.lastStream.provider, "opencode-go");
	assert.equal(diag.lastStream.hasSessionId, true);
	assert.equal(diag.lastStream.baseFrom, "settings");
});

test("the fetch wrapper injects the header only for the matching gateway base", async () => {
	const requests = [];
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		requests.push({ url: String(input), headers: new Headers(init?.headers) });
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	};
	// Re-wrap the fresh fake even if another test already installed the wrapper.
	delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	session.patchFetch();

	try {
		async function* matching() {
			await fetch("https://opencode.ai/inference/go/v1/chat/completions", { method: "POST" });
			yield 1;
		}
		async function* other() {
			await fetch("https://example.com/other", { method: "POST" });
			yield 2;
		}
		const before = session.sessionHeaderCount();
		for await (const _ of session.withSession(matching(), { sessionId: "session-123", base: "https://opencode.ai/inference/go" })) {
			// consume
		}
		for await (const _ of session.withSession(other(), { sessionId: "session-123", base: "https://opencode.ai/inference/go" })) {
			// consume
		}
		assert.equal(requests.length, 2);
		assert.equal(requests[0].headers.get("x-opencode-session"), "session-123");
		assert.equal(requests[1].headers.get("x-opencode-session"), null);
		assert.equal(session.sessionHeaderCount(), before + 1);
	} finally {
		globalThis.fetch = originalFetch;
		delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	}
});

test("the fetch wrapper keeps a Request object's own headers", async () => {
	const requests = [];
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		requests.push({ url: String(input?.url ?? input), headers: new Headers(init?.headers ?? input?.headers) });
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	};
	// Re-wrap the fresh fake even if another test already installed the wrapper.
	delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	session.patchFetch();

	try {
		async function* stream() {
			const request = new Request("https://opencode.ai/inference/go/v1/chat/completions", {
				method: "POST",
				headers: { Authorization: "Bearer go-key" }
			});
			await fetch(request);
			yield 1;
		}
		for await (const _ of session.withSession(stream(), { sessionId: "session-456", base: "https://opencode.ai/inference/go" })) {
			// consume
		}
		assert.equal(requests.length, 1);
		assert.equal(requests[0].headers.get("authorization"), "Bearer go-key", "the Request's own headers survive the injection");
		assert.equal(requests[0].headers.get("x-opencode-session"), "session-456");
	} finally {
		globalThis.fetch = originalFetch;
		delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	}
});

test("the host registers the llm/stream listener when the fix is enabled", () => {
	assert.equal(host.Config.dict.injectSessionHeader.meta.default, true);
});

test("a re-imported module generation still injects the session header", async () => {
	// DSH's HMR clears the ESM cache and re-imports the plugin, which produces a
	// second module instance for this file. The process-global marker would make
	// that generation's `patchFetch()` a no-op, so the state it shares with the
	// surviving wrapper (the AsyncLocalStorage and the counters) has to live on
	// `globalThis` too — otherwise `withSession()` writes a store nobody reads.
	const { pathToFileURL } = await import("node:url");
	const { join } = await import("node:path");
	const { REPO_ROOT } = await import("./support/harness.mjs");
	const gen2 = await import(`${pathToFileURL(join(REPO_ROOT, "lib", "opencode-session.js")).href}?generation=2`);
	assert.notEqual(gen2, session, "the second import is a distinct module instance");

	const requests = [];
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		requests.push({ url: String(input), headers: new Headers(init?.headers) });
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	};
	delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	session.patchFetch(); // generation 1 installed the wrapper
	gen2.patchFetch(); // generation 2 activates after the reload: must stay a no-op

	try {
		const before = gen2.sessionHeaderCount();
		async function* source() {
			await fetch("https://opencode.ai/inference/go/v1/chat/completions", { method: "POST" });
			yield 1;
		}
		for await (const _ of gen2.withSession(source(), { sessionId: "session-gen2", base: "https://opencode.ai/inference/go" })) {
			// consume
		}
		assert.equal(requests.length, 1);
		assert.equal(requests[0].headers.get("x-opencode-session"), "session-gen2", "the surviving wrapper reads the shared store");
		assert.equal(gen2.sessionHeaderCount(), before + 1);
		assert.equal(session.sessionHeaderCount(), gen2.sessionHeaderCount(), "both generations count into one shared state");
	} finally {
		globalThis.fetch = originalFetch;
		delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	}
});

// ── Security audit regressions (audits/2026-12-04-security-audit.md, "providers" P-L9 / P-L10) ──

test("P-L10 sanitizeSessionId accepts only printable ASCII of 1 to 128 characters", () => {
	assert.equal(session.MAX_SESSION_ID_LENGTH, 128);
	const accepted = ["session-123", "s".repeat(128), "a b/c:d?e&f=%20", "!#$%&'()*+,-./:;<=>?@[\\]^_`{|}~"];
	for (const value of accepted) assert.equal(session.sanitizeSessionId(value), value, JSON.stringify(value));
	const rejected = [
		"s".repeat(129), // longer than the bound
		"bad\r\nx-injected: 1", "bad\nid", "bad\rid", // CR/LF would split or forge a header line
		"bad\tid", "bad\0id", "bad\u007fid", // other control characters
		"会话-123", "session\u2011id", // non-ASCII
		"", " lead", "trail ", "both " // Headers would trim these: the gateway would see another id
	];
	for (const value of rejected) assert.equal(session.sanitizeSessionId(value), null, JSON.stringify(value));
	for (const value of [undefined, null, 42, {}, Symbol("session")]) assert.equal(session.sanitizeSessionId(value), null, typeof value);
});

test("P-L10 a session id that cannot be a header value is skipped, never fails the model call", async () => {
	const requests = [];
	const originalFetch = globalThis.fetch;
	globalThis.fetch = async (input, init) => {
		requests.push({ url: String(input), headers: new Headers(init?.headers) });
		return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	};
	delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	session.patchFetch();
	try {
		const unusable = ["bad\r\nx-injected: 1", "bad\nid", "x".repeat(129), "会话-123", ""];
		const beforeCount = session.sessionHeaderCount();
		const before = session.sessionDiag();
		for (const [index, sessionId] of unusable.entries()) {
			async function* source() {
				await fetch(`https://opencode.ai/inference/go/v1/chat/completions?case=${index}`, { method: "POST" });
				yield 1;
			}
			for await (const _ of session.withSession(source(), { sessionId, base: "https://opencode.ai/inference/go" })) {
				// consume
			}
		}
		assert.equal(requests.length, unusable.length, "every request still went out");
		for (const request of requests) assert.equal(request.headers.get("x-opencode-session"), null, request.url);
		const after = session.sessionDiag();
		assert.equal(after.skipped, before.skipped + unusable.length, "each unusable id is counted");
		assert.equal(after.injected, before.injected, "nothing was injected");
		assert.equal(session.sessionHeaderCount(), beforeCount, "the counter did not move");

		// The longest acceptable id is forwarded intact.
		const longest = "s".repeat(session.MAX_SESSION_ID_LENGTH);
		async function* source() {
			await fetch("https://opencode.ai/inference/go/v1/chat/completions", { method: "POST" });
			yield 1;
		}
		for await (const _ of session.withSession(source(), { sessionId: longest, base: "https://opencode.ai/inference/go" })) {
			// consume
		}
		assert.equal(requests.at(-1).headers.get("x-opencode-session"), longest);
		assert.equal(session.sessionHeaderCount(), beforeCount + 1);
	} finally {
		globalThis.fetch = originalFetch;
		delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	}
});

test("P-L9 sessionDiag says inactive, with a reason, once another module replaces globalThis.fetch", async () => {
	const originalFetch = globalThis.fetch;
	const fake = async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
	globalThis.fetch = fake;
	delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	session.patchFetch();
	try {
		const installed = globalThis.fetch;
		assert.equal(typeof installed, "function");
		const verdict = () => {
			const diag = session.sessionDiag();
			return { active: diag.active, reason: diag.reason };
		};
		assert.deepEqual(verdict(), { active: true, reason: null }, "active right after patchFetch()");

		// Another plugin replaces fetch after us: the header is bypassed silently,
		// and the diagnostics must not keep claiming injection works.
		globalThis.fetch = fake;
		assert.deepEqual(verdict(), { active: false, reason: "fetch-replaced" });
		// The module does not fight over fetch: the marker keeps patchFetch() a no-op.
		session.patchFetch();
		assert.equal(globalThis.fetch, fake, "patchFetch() does not re-wrap behind the replacement's back");
		assert.deepEqual(verdict(), { active: false, reason: "fetch-replaced" });

		// Putting our wrapper back restores the verdict — nothing was lost.
		globalThis.fetch = installed;
		assert.deepEqual(verdict(), { active: true, reason: null });
	} finally {
		globalThis.fetch = originalFetch;
		delete globalThis[Symbol.for("dsh-multi-provider-usage:fetch-wrapped")];
	}
});

test("P-L9 a fresh process reports the injection as not installed", async () => {
	const { execFileSync } = await import("node:child_process");
	const { REPO_ROOT } = await import("./support/harness.mjs");
	const script = [
		"const session = await import('./lib/opencode-session.js');",
		"const diag = session.sessionDiag();",
		"console.log(JSON.stringify({ active: diag.active, reason: diag.reason, injected: diag.injected, skipped: diag.skipped }));"
	].join("\n");
	const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: REPO_ROOT, encoding: "utf8" });
	assert.deepEqual(JSON.parse(stdout.trim().split("\n").at(-1)), { active: false, reason: "not-installed", injected: 0, skipped: 0 });
});
