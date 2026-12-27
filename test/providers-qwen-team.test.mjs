import { test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { readTeam } from "../lib/providers/qwen-team.js";

const key = "seat:seat-123:DemoId:synthetic-secret";
const quota = {
	EquityType: "CREDITS", CycleTotalValue: 100, CycleSurplusValue: 33,
	CycleStartTime: 1798761600, CycleEndTime: 1801440000000
};
const seat = {
	SeatId: "seat-123", AccountEmail: "private-profile", AccountName: "private-user",
	EquityList: [{ EquityType: "SPN" }, quota]
};
const response = (...rows) => Response.json({ Success: true, Data: { Items: rows } });

test("Qwen team signs an exact read-only ModelStudio seat request on each selected region", async () => {
	const nonces = new Set();
	for (const intl of [false, true]) {
		let request;
		const row = await readTeam(key, intl, async (url, init) => {
			request = { url, init };
			return response({ ...seat, SeatId: "other", EquityList: [] }, seat);
		});
		const host = intl ? "modelstudio.ap-southeast-1.aliyuncs.com" : "modelstudio.cn-beijing.aliyuncs.com";
		const { url, init } = request;
		assert.equal(url, "https://" + host + "/tokenplan/subscription/seat-detail?SeatId=seat-123");
		assert.equal(init.method, "GET");
		assert.equal(init.redirect, "manual");
		assert.equal(init.body, undefined);
		assert.doesNotMatch(JSON.stringify(request), /synthetic-secret/);
		const headers = new Headers(init.headers);
		const date = headers.get("x-acs-date");
		const nonce = headers.get("x-acs-signature-nonce");
		assert.match(date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
		assert.match(nonce, /^[0-9a-f]{32}$/);
		nonces.add(nonce);
		assert.equal(headers.get("host"), host);
		assert.equal(headers.get("x-acs-action"), "GetSubscriptionSeatDetails");
		assert.equal(headers.get("x-acs-version"), "2026-02-10");
		const emptyHash = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
		assert.equal(headers.get("x-acs-content-sha256"), emptyHash);
		const names = "host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version";
		const canonical = [
			"GET", "/tokenplan/subscription/seat-detail", "SeatId=seat-123",
			"host:" + host, "x-acs-action:GetSubscriptionSeatDetails", "x-acs-content-sha256:" + emptyHash,
			"x-acs-date:" + date, "x-acs-signature-nonce:" + nonce, "x-acs-version:2026-02-10", "", names, emptyHash
		].join("\n");
		// Independent verification using the browser-compatible WebCrypto API.
		const encode = value => new TextEncoder().encode(value);
		const hex = bytes => Buffer.from(bytes).toString("hex");
		const hash = hex(await webcrypto.subtle.digest("SHA-256", encode(canonical)));
		const hmac = await webcrypto.subtle.importKey("raw", encode("synthetic-secret"),
			{ name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
		const expected = hex(await webcrypto.subtle.sign("HMAC", hmac, encode("ACS3-HMAC-SHA256\n" + hash)));
		assert.equal(headers.get("authorization"), "ACS3-HMAC-SHA256 Credential=DemoId,SignedHeaders=" + names + ",Signature=" + expected);
		assert.equal(row.status, "ok");
		assert.equal(row.balance, null);
		assert.equal(row.windows.length, 1);
		const [window] = row.windows;
		assert.equal(window.key, "billing-period");
		assert.equal(window.labelKey, "window.billing-period");
		assert.equal(window.percent, 67);
		assert.equal(window.used, 67);
		assert.equal(window.remaining, 33);
		assert.equal(window.cap, 100);
		assert.equal(window.unit, "credits");
		assert.equal(window.resetsAt, "2027-02-01T00:00:00.000Z");
		assert.equal(window.windowMs, 31 * 86400000);
		assert.doesNotMatch(JSON.stringify(row), /seat-123|private-|DemoId|synthetic-secret/);
	}
	assert.equal(nonces.size, 2);
});

test("Qwen team rejects malformed credentials before making any request", async () => {
	let requests = 0;
	for (const bad of [null, "", "sk-secret", "seat:a/b:user:key", "seat:x:a:b:c", "seat:seat-1:user:s\necret"]) {
		await assert.rejects(readTeam(bad, false, async () => { requests++; }), { code: "invalid-credential" });
	}
	assert.equal(requests, 0);
});

test("Qwen team never borrows another seat, adds duplicate credit pools or invents a quota", async () => {
	for (const rows of [
		[], [{ ...seat, SeatId: "other" }], [seat, seat],
		[{ ...seat, EquityList: [quota, quota] }], [{ ...seat, EquityList: [] }],
		[{ ...seat, EquityList: [{ ...quota, CycleTotalValue: 0 }] }],
		[{ ...seat, EquityList: [{ ...quota, CycleSurplusValue: null }] }],
		[{ ...seat, EquityList: [{ ...quota, CycleSurplusValue: 101 }] }]
	]) {
		await assert.rejects(readTeam(key, false, async () => response(...rows)), /seat|credits/);
	}
	const row = await readTeam(key, false, async () => response({
		...seat, EquityList: [{ ...quota, CycleTotalValue: "30.50", CycleSurplusValue: "0" }]
	}));
	assert.equal(row.windows[0].status, "exceeded");
	assert.equal(row.windows[0].percent, 100);
});

test("Qwen team suppresses raw authentication errors without regional fallback", async () => {
	for (const status of [200, 302, 401, 403, 429, 500, null]) {
		let calls = 0;
		const fetchImpl = async () => {
			calls++;
			if (!status) throw new Error(key);
			return Response.json({ Success: false, Message: key, Data: { Items: [seat] } }, { status });
		};
		await assert.rejects(readTeam(key, true, fetchImpl), error => {
			assert.doesNotMatch(String(error) + JSON.stringify(error), /DemoId|synthetic-secret|seat-123|private-/);
			if (status === 429 || status === 500 || !status) assert.equal(error.transient, true);
			return true;
		});
		assert.equal(calls, 1);
	}
});
