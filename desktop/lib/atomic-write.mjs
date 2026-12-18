// @ts-check
/**
 * Atomic, private writes for the desktop companion's own state
 * (desktop.json, runtime.json, the login-item plist, the update journal).
 *
 * The text lands in a freshly created temporary next to the target and is
 * renamed over it. The temporary is opened with O_EXCL, so a symlink planted
 * at that name is an error rather than something written through, and the
 * rename replaces a symlink at the target instead of following it: only the
 * final file must be real. The directory itself may be a symlink (a
 * relocated `~/.dsh-provider-usage`), which is a legitimate layout.
 *
 * A reader never sees a half-written file: it sees either the previous
 * content or the next one.
 */

import { chmodSync, closeSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import { dirname } from "node:path";

/**
 * @param {string} file absolute path of the file to replace
 * @param {string} contents the complete new content
 * @param {{ mode?: number }} [options]
 */
export function writePrivateFileSync(file, contents, { mode = 0o600 } = {}) {
	mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
	const suffix = Math.random().toString(36).slice(2, 8);
	const temporary = `${file}.${process.pid}.${Date.now()}.${suffix}.tmp`;
	let fd = null;
	try {
		// "wx" is O_WRONLY | O_CREAT | O_EXCL: an existing entry (file or
		// symlink) at the temporary name makes the open fail instead of being
		// reused or followed.
		fd = openSync(temporary, "wx", mode);
		writeSync(fd, contents);
		// The rename below must not be reordered ahead of the data on a
		// crash; this file can hold credentials entered in Settings.
		fsyncSync(fd);
		closeSync(fd);
		fd = null;
		// open() masks the mode with the umask; the file is exactly `mode`.
		chmodSync(temporary, mode);
		renameSync(temporary, file);
	} catch (error) {
		if (fd !== null) {
			try {
				closeSync(fd);
			} catch {
				// The close error would only hide the real one.
			}
		}
		rmSync(temporary, { force: true });
		throw error;
	}
}
