// @ts-check
/**
 * Durable storage for automatic-failover health.
 *
 * Health is a tiny map of provider -> cooldown record. It lives next to the
 * profile so a DSH restart does not immediately send a request into a
 * subscription that is still exhausted: without the file every restart would
 * forget the cooldown and the first request would fail against the same quota
 * again.
 *
 * The store is deliberately synchronous and failure-tolerant. A missing,
 * unreadable or corrupt file is treated as "no records", and a write failure is
 * reported once through the plugin logger instead of breaking the request that
 * triggered it.
 */

import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from "node:fs";
import { join } from "node:path";

export const FAILOVER_HEALTH_FILE = "failover-health.json";
export const FAILOVER_HEALTH_VERSION = 1;

function errorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Create the profile-backed health store, or null when no profile directory is
 * available (tests, embedded use).
 *
 * @param {unknown} profileDir
 * @param {{ warn?: (message: string) => void } | null | undefined} [logger]
 * @returns {{
 *   file: string,
 *   load: () => any[],
 *   loadSessions: () => any[],
 *   save: (records: any[], sessions?: any[]) => boolean
 * } | null}
 */
export function createFailoverHealthStore(profileDir, logger) {
	if (typeof profileDir !== "string" || profileDir.trim().length === 0) return null;
	const dir = profileDir.trim();
	const file = join(dir, FAILOVER_HEALTH_FILE);
	let warned = false;
	const warn = (message) => {
		if (warned) return;
		warned = true;
		try {
			logger?.warn?.("dsh-multi-provider-usage: failover health: " + message);
		} catch {
			// logging is best-effort
		}
	};
	let sequence = 0;

	return {
		file,
		/** @returns {any[]} */
		load() {
			let text;
			try {
				text = readFileSync(file, "utf8");
			} catch (error) {
				// A missing file is the normal first-run state, not a problem.
				if (error?.code !== "ENOENT") {
					warn("cannot read " + file + ": " + errorMessage(error));
				}
				return [];
			}
			try {
				const parsed = JSON.parse(text);
				const records = Array.isArray(parsed) ? parsed : parsed?.health;
				if (!Array.isArray(records)) {
					warn("ignoring " + file + ": no health array");
					return [];
				}
				// Keep the store dumb: shape validation belongs to the failover
				// engine, which knows the current cooldown policy.
				return records.filter((record) => record !== null && typeof record === "object" && !Array.isArray(record));
			} catch (error) {
				warn("ignoring corrupt " + file + ": " + errorMessage(error));
				return [];
			}
		},
		/**
		 * Load the per-session model-selection write-back state saved next to
		 * the health records. An old file without a sessions array, or a file
		 * written before this field existed, simply yields an empty list, so
		 * the engine treats it as "nothing to restore".
		 *
		 * @returns {any[]}
		 */
		loadSessions() {
			let text;
			try {
				text = readFileSync(file, "utf8");
			} catch {
				return [];
			}
			try {
				const parsed = JSON.parse(text);
				const sessions = parsed?.sessions;
				if (!Array.isArray(sessions)) return [];
				return sessions.filter((entry) => entry !== null && typeof entry === "object" && !Array.isArray(entry));
			} catch {
				return [];
			}
		},
		/**
		 * Persist records durably: the payload is written to a fresh temporary
		 * file, flushed to disk (fsync) and only then renamed over the real
		 * file. A crash mid-write therefore never leaves a truncated JSON file
		 * that the next startup would silently treat as empty, and a crash
		 * right after the rename never loses a file the process believed saved.
		 * The temporary file is removed on any failure.
		 *
		 * @param {any[]} records
		 * @param {any[]} [sessions] per-session selection write-back state
		 * @returns {boolean}
		 */
		save(records, sessions) {
			let temp = null;
			let fd = null;
			try {
				mkdirSync(dir, { recursive: true });
				sequence += 1;
				temp = file + "." + process.pid + "." + sequence + ".tmp";
				const payload = JSON.stringify({
					version: FAILOVER_HEALTH_VERSION,
					savedAt: Date.now(),
					health: Array.isArray(records) ? records : [],
					// Additive field: an older engine reading this file looks at
					// "health" only and ignores the extra array.
					sessions: Array.isArray(sessions) && sessions.length > 0 ? sessions : []
				});
				// "wx": never follow a stale temp file (or a symlink planted at
				// that name) left behind by an earlier crash.
				fd = openSync(temp, "wx", 0o600);
				writeSync(fd, payload, "utf8");
				fsyncSync(fd);
				closeSync(fd);
				fd = null;
				renameSync(temp, file);
				temp = null;
				return true;
			} catch (error) {
				if (fd !== null) {
					try {
						closeSync(fd);
					} catch {
						// the descriptor is already unusable
					}
				}
				if (temp !== null) {
					try {
						rmSync(temp, { force: true });
					} catch {
						// nothing more can be done about a stray temp file
					}
				}
				warn("cannot write " + file + ": " + errorMessage(error));
				return false;
			}
		}
	};
}
