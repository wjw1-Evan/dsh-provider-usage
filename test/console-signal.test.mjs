// The console request signal: an 8 s timeout composed with an optional outer
// cancel signal, without `AbortSignal.any` (Node 18.0 compatibility).

import { test } from "node:test";
import assert from "node:assert/strict";
import { requestSignal } from "../lib/opencode-console/url.js";

test("requestSignal relays an outer abort into the request signal", () => {
	const outer = new AbortController();
	const signal = requestSignal(outer.signal);
	assert.equal(signal.aborted, false);
	const reason = new Error("stop");
	outer.abort(reason);
	assert.equal(signal.aborted, true);
	assert.equal(signal.reason, reason);
});

test("requestSignal keeps an already-aborted outer signal aborted", () => {
	const reason = new Error("already");
	const signal = requestSignal(AbortSignal.abort(reason));
	assert.equal(signal.aborted, true);
	assert.equal(signal.reason, reason);
});

test("requestSignal returns a live timeout signal without an outer signal", () => {
	const signal = requestSignal(undefined);
	assert.equal(signal instanceof AbortSignal, true);
	assert.equal(signal.aborted, false);
});
