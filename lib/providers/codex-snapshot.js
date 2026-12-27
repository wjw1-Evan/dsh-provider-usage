// Local-only Codex rollout snapshots. A session is not proof of the current
// login. Only a timestamp and quota windows may cross the host boundary.
import { constants } from "node:fs";
import { lstat, open, opendir } from "node:fs/promises";
import { join } from "node:path";
import { ProviderError, makeWindow } from "./common.js";

const DAY = 86_400_000;
const TAIL = 256 * 1024;
const MAX_TAIL = 4 * TAIL;
const DAYS = 31;
const MAX_FILES = 8;
const MAX_ENTRIES_PER_DAY = 256;
const MAX_ENTRIES = 4096;

function parseRecord(line, now) {
	let record;
	try { record = JSON.parse(line); } catch { return null; }
	const { payload, timestamp, type } = record ?? {};
	if (type !== "event_msg" || payload?.type !== "token_count" || typeof timestamp !== "string") return null;
	const at = Date.parse(timestamp);
	const limits = payload.rate_limits;
	if (!(at <= now && now - at < DAY) || !limits || (limits.limit_id && limits.limit_id !== "codex")) return null;
	const windows = [];
	for (const item of [limits.primary, limits.secondary]) {
		const minutes = item?.window_minutes;
		const key = minutes === 300 ? "five-hour" : minutes === 10080 ? "weekly" : null;
		if (!key || windows.some(w => w.key === key) || !Number.isFinite(item.resets_at)) continue;
		const percent = item.used_percent;
		const reset = item.resets_at * 1000;
		if (!Number.isFinite(percent) || percent < 0 || percent > 100
			|| !(reset > now && reset <= at + minutes * 60000 + 60000)) continue;
		windows.push(makeWindow(key, percent, { resetsAt: reset }));
	}
	// An expired newest snapshot must not bring an older account back.
	return { at, windows };
}

function latestRecord(bytes, offset, now) {
	let latest = null;
	// Never parse a fragment from the start of a bounded tail. A trailing
	// incomplete write is harmless; a complete last line needs no newline.
	const first = offset ? bytes.indexOf(10) + 1 : 0;
	if (offset && !first) return null;
	for (let start = first; start < bytes.length;) {
		const end = bytes.indexOf(10, start);
		const line = bytes.subarray(start, end === -1 ? bytes.length : end);
		if (line.includes('"rate_limits"') && line.includes('"token_count"')) {
			const sample = parseRecord(line.toString("utf8"), now);
			if (sample && (!latest || sample.at >= latest.at)) latest = sample;
		}
		if (end === -1) break;
		start = end + 1;
	}
	return latest;
}

async function tail(file, now) {
	const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.mtimeMs < now - DAY) return null;
		const length = Math.min(info.size, MAX_TAIL);
		const start = info.size - length;
		const split = Math.max(0, length - TAIL);
		const bytes = Buffer.alloc(length);
		const last = await handle.read(bytes, split, length - split, start + split);
		if (last.bytesRead !== length - split) return null;
		const recent = latestRecord(bytes.subarray(split), start + split, now);
		// Large tool outputs can push the latest quota out of the usual tail.
		// Only extend when absent; never replace an expired event with older data.
		if (recent || !split) return recent;
		const earlier = await handle.read(bytes, 0, split, start);
		return earlier.bytesRead === split ? latestRecord(bytes, start, now) : null;
	} finally {
		await handle.close();
	}
}

async function sessionCandidates(home, now, firstOnly = false) {
	// Rollouts stay in their start-date directory when a session continues
	// for days. Follow activity time rather than lexical session filenames.
	const days = new Set();
	for (let i = 0; i < DAYS; i++) {
		const date = new Date(now - i * DAY);
		days.add(date.toISOString().slice(0, 10));
		days.add([date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-"));
	}
	const candidates = [];
	const directories = new Map();
	let remaining = MAX_ENTRIES;
	for (const day of days) {
		if (!remaining) break;
		let dir = home;
		const files = [];
		try {
			// Do not traverse a symlinked sessions tree, month or day.
			for (const component of ["sessions", ...day.split("-")]) {
				dir = join(dir, component);
				if (!directories.has(dir)) directories.set(dir, (await lstat(dir)).isDirectory());
				if (!directories.get(dir)) break;
			}
			if (!directories.get(dir)) continue;
			let count = 0;
			for await (const entry of await opendir(dir)) {
				if (entry.isFile() && /^rollout-[\w.-]+\.jsonl$/.test(entry.name)) files.push(join(dir, entry.name));
				remaining--;
				count++;
				if (!remaining || count >= MAX_ENTRIES_PER_DAY) break;
			}
		} catch { continue; }
		await Promise.all(files.map(async file => {
			const info = await lstat(file).catch(() => null);
			if (info?.isFile() && info.mtimeMs >= now - DAY) candidates.push({ file, modified: info.mtimeMs });
		}));
		if (firstOnly && candidates.length) break;
	}
	return candidates;
}

// A settings hint must not open session contents before the user opts in.
export async function hasRecentSession(home, now = Date.now()) {
	return (await sessionCandidates(home, now, true)).length > 0;
}

export async function readCodexSnapshot(home, now = Date.now()) {
	const candidates = await sessionCandidates(home, now);
	let latest = null;
	for (const { file } of candidates.sort((a, b) => b.modified - a.modified).slice(0, MAX_FILES)) {
		const sample = await tail(file, now).catch(() => null);
		if (sample && (!latest || sample.at > latest.at)) latest = sample;
	}
	if (!latest?.windows.length) {
		throw new ProviderError("no-snapshot", "No recent Codex quota snapshot. Use Codex locally and refresh.");
	}
	const snapshotAt = new Date(latest.at).toISOString();
	return {
		name: "Codex · Snapshot " + snapshotAt.slice(5, 16).replace("T", " ") + " UTC",
		status: "ok", source: "local-snapshot", windows: latest.windows,
		balance: null, account: null, plan: null, meta: { snapshotAt }
	};
}
