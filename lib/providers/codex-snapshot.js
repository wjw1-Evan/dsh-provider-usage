// Local-only Codex rollout snapshots. A session is not proof of the current
// login. Only a timestamp and quota windows may cross the host boundary.
import { constants } from "node:fs";
import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { ProviderError, makeWindow } from "./common.js";

const DAY = 86_400_000;
const TAIL = 256 * 1024;

function parseRecord(line, now) {
	if (!line.includes('"rate_limits"') || !line.includes('"token_count"')) return null;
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
		if (!Number.isFinite(percent) || percent < 0
			|| !(reset > now && reset <= at + minutes * 60000 + 60000)) continue;
		windows.push(makeWindow(key, percent, { resetsAt: reset }));
	}
	// An expired newest snapshot must not bring an older account back.
	return { at, windows };
}

async function tail(file) {
	const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		const info = await handle.stat();
		if (!info.isFile()) return [];
		const start = Math.max(0, info.size - TAIL);
		const bytes = Buffer.alloc(info.size - start);
		const { bytesRead } = await handle.read(bytes, 0, bytes.length, start);
		return bytes.toString("utf8", 0, bytesRead).split("\n").slice(start ? 1 : 0);
	} finally {
		await handle.close();
	}
}

async function sessionCandidates(home, now) {
	// Check local and UTC folders on both sides of midnight. Limit directory
	// work and read at most eight 256 KiB tails from the most active sessions.
	const days = new Set();
	for (const date of [new Date(now), new Date(now - DAY)]) {
		days.add(date.toISOString().slice(0, 10));
		days.add([date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-"));
	}
	const candidates = [];
	for (const day of days) {
		const dir = join(home, "sessions", ...day.split("-"));
		const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
		const files = entries.filter(e => e.isFile() && /^rollout-[\w.-]+\.jsonl$/.test(e.name))
			.map(e => join(dir, e.name)).sort().slice(-32);
		for (const file of files) {
			const info = await stat(file).catch(() => null);
			if (info?.isFile()) candidates.push({ file, modified: info.mtimeMs });
		}
	}
	return candidates;
}

// A settings hint must not open session contents before the user opts in.
export async function hasRecentSession(home, now = Date.now()) {
	return (await sessionCandidates(home, now)).some(row => row.modified >= now - DAY);
}

export async function readCodexSnapshot(home, now = Date.now()) {
	const candidates = await sessionCandidates(home, now);
	let latest = null;
	for (const {file} of candidates.sort((a, b) => b.modified - a.modified).slice(0, 8)) {
		for (const line of await tail(file).catch(() => [])) {
			const sample = parseRecord(line, now);
			if (sample && (!latest || sample.at > latest.at)) latest = sample;
		}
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
