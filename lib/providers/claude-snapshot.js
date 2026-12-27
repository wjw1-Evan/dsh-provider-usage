// The statusLine input includes private workspace/session metadata. Reduce
// it to an allowlist before writing, and validate it again on the host.
import { constants } from "node:fs";
import { lstat, mkdir, open, rmdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { writePrivateFileSync } from "../../desktop/lib/atomic-write.mjs";
import { desktopHome } from "../../desktop/lib/paths.mjs";
import { makeWindow, ProviderError } from "./common.js";

const fields = [
	["five_hour", "five-hour", 5 * 3600],
	["seven_day", "weekly", 7 * 86400]
];

export const claudePath = (env = process.env, home = undefined) => join(desktopHome({ env, home }), "claude-quota.json");

export function reduceClaudeLimits(limits, now = Date.now()) {
	const snapshot = { at: now };
	for (const [field, , seconds] of fields) {
		const value = limits?.[field];
		const percent = value?.used_percentage;
		const reset = value?.resets_at;
		if (!Number.isFinite(percent) || percent < 0 || percent > 100) continue;
		if (!Number.isFinite(reset) || reset * 1000 <= now || reset * 1000 > now + (seconds + 60) * 1000) continue;
		snapshot[field] = { used_percentage: percent, resets_at: reset };
	}
	return snapshot;
}

async function readFile(file) {
	if (!(await lstat(file)).isFile()) return null;
	const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size > 2048) return null;
		const bytes = Buffer.alloc(info.size);
		if ((await handle.read(bytes)).bytesRead !== bytes.length) return null;
		return JSON.parse(bytes.toString("utf8"));
	} finally {
		await handle.close();
	}
}

// A slow statusLine process may finish after a newer invocation. Serialize
// the read/compare/replace step, including explicit clears, across processes.
// An empty directory holds no session/account identifiers and cannot be
// confused with (or used to unlink) a regular file or symlink.
async function acquire(lock) {
	for (let attempt = 0; attempt < 50; attempt++) {
		try {
			await mkdir(lock, { mode: 0o700 });
			return;
		} catch (error) {
			if (error.code !== "EEXIST") throw error;
			const info = await lstat(lock).catch(() => null);
			if (info?.isDirectory() && info.mtimeMs < Date.now() - 60_000) {
				await rmdir(lock).catch(() => {});
			}
			await delay(10);
		}
	}
	throw new Error("Claude snapshot busy");
}

export async function saveClaudeSnapshot(file, limits, at) {
	// Some status updates omit quotas entirely. Do not refresh the original
	// timestamp or merge fields from potentially different accounts.
	if (limits === undefined) return null;
	const lock = file + ".lock";
	await mkdir(dirname(file), { recursive: true, mode: 0o700 });
	await acquire(lock);
	try {
		const previous = await readFile(file).catch(() => null);
		const now = Date.now();
		if (Number.isSafeInteger(previous?.at) && previous.at > at && previous.at <= now) return null;
		const snapshot = reduceClaudeLimits(limits, at);
		for (const [field] of fields) {
			if (snapshot[field]?.resets_at * 1000 <= now) delete snapshot[field];
		}
		writePrivateFileSync(file, JSON.stringify(snapshot));
		return snapshot;
	} finally {
		await rmdir(lock);
	}
}

export async function readClaudeSnapshot(file, now = Date.now()) {
	const raw = await readFile(file).catch(() => null);
	const windows = [];
	if (Number.isSafeInteger(raw?.at) && raw.at <= now && now - raw.at < 86_400_000) {
		const limits = reduceClaudeLimits(raw, raw.at);
		for (const [field, key] of fields) {
			const row = limits[field];
			if (row && row.resets_at * 1000 > now) windows.push(makeWindow(key, row.used_percentage, { resetsAt: row.resets_at }));
		}
	}
	if (!windows.length) {
		throw new ProviderError("no-snapshot", "No recent Claude Code quota. Configure dsh-quota-claude in statusLine and refresh.");
	}
	const snapshotAt = new Date(raw.at).toISOString();
	return {
		name: "Claude Code · Snapshot " + snapshotAt.slice(5, 16).replace("T", " ") + " UTC",
		status: "ok", source: "local-snapshot", windows,
		balance: null, account: null, plan: null, meta: { snapshotAt }
	};
}
