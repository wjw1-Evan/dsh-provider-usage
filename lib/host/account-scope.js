// Opaque local partition for history. A keyed digest prevents the public
// response from exposing a credential or a reusable unkeyed fingerprint.
import { createHmac, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

const secrets = new Map();
function profileSecret(dir) {
	if (secrets.has(dir)) return secrets.get(dir);
	let key = randomBytes(32);
	if (dir) {
		const file = join(dir, ".dsh-quota-history-key");
		try {
			writeFileSync(file, key, { flag: "wx", mode: 0o600 });
		} catch (error) {
			if (error.code === "EEXIST") {
				let fd;
				try {
					fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
					const stat = fstatSync(fd);
					if (stat.isFile() && stat.size === 32 && (process.platform === "win32" || !(stat.mode & 0o077))) {
						const saved = readFileSync(fd);
						if (saved.length === 32) key = saved;
					}
				} catch { /* read-only or unusable profile: use a session-local partition */ }
				finally { if (fd !== undefined) closeSync(fd); }
			}
		}
	}
	secrets.set(dir, key);
	return key;
}

export function accountPartition(ctx, id, resolve, account) {
	const dir = process.env.DSH_PROFILE_DIR || ctx?.profileContext?.dir;
	const secret = profileSecret(typeof dir === "string" && isAbsolute(dir) ? dir : "");
	const tag = value => createHmac("sha256", secret).update(value).digest("base64url");
	const identities = new Set();
	if (account && !account.localSnapshot) identities.add(tag(account.key));
	return {
		async resolve(refs) {
			const hit = await resolve(refs);
			if (hit) identities.add(tag(hit.value));
			return hit;
		},
		scope() {
			return identities.size ? tag(JSON.stringify([id, [...identities].sort()])) : undefined;
		}
	};
}
