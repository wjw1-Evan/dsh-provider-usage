// The statusLine input includes private workspace/session metadata. Reduce
// it to an allowlist before writing, and validate it again on the host.
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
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
	const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		const info = await handle.stat();
		if (!info.isFile() || info.size > 2048) return null;
		const bytes = Buffer.alloc(info.size);
		await handle.read(bytes);
		return JSON.parse(bytes.toString("utf8"));
	} finally {
		await handle.close();
	}
}

export async function readClaudeSnapshot(file, now = Date.now()) {
	const raw = await readFile(file).catch(() => null);
	const windows = [];
	if (Number.isSafeInteger(raw?.at) && raw.at <= now && now - raw.at < 86_400_000) {
		const limits = reduceClaudeLimits(raw, now);
		for (const [field, key] of fields) {
			const row = limits[field];
			if (row) windows.push(makeWindow(key, row.used_percentage, { resetsAt: row.resets_at }));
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
