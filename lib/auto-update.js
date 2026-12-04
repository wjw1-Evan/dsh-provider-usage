// @ts-check
/**
 * dsh-multi-provider-usage — self-update.
 *
 * Two install shapes, two strategies:
 *
 *   - `checkout` (`link:` / `file:` directory): fast-forward the git checkout,
 *     but only when it is on `main`, clean, and can fast-forward `origin/main`.
 *   - `package` (npm / market / tarball install): install only a release that
 *     at least two of npm, the npmmirror mirror and GitHub agree is the newest,
 *     download its tarball from a registry source, and verify the bytes against
 *     the integrity every confirming registry published before any file is
 *     replaced. GitHub is a discovery source only: its archives carry no
 *     published integrity to verify against. Every file is written to a temp
 *     file inside the package directory first and then renamed over the
 *     target, which keeps pnpm's hardlinked store untouched; packaged files the
 *     release no longer ships are removed so the install matches the release.
 *
 * Neither strategy restarts the Host: the running module graph is stale once
 * the files land, so the UI reports `restartRequired`. The updater never
 * touches a symlinked checkout and never runs when the install is a `link:`
 * that has local changes.
 *
 * All external effects are injectable (`fetchImpl`, `execImpl`, `readVersion`)
 * so the tests can exercise the decision and file work offline.
 */

import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative as relativePath, sep } from "node:path";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";

export const AUTO_UPDATE_REPO = "wjw1-Evan/dsh-provider-usage";
export const AUTO_UPDATE_RELEASE_URL = `https://api.github.com/repos/${AUTO_UPDATE_REPO}/releases/latest`;
/** npm registry — the canonical published package (also the `updateCheck` source). */
export const NPM_REGISTRY_URL = "https://registry.npmjs.org";
/** npmmirror mirror of the registry; reachable where npm/GitHub are not. */
export const NPM_MIRROR_URL = "https://registry.npmmirror.com";
/** Hosts a registry may name in `dist.tarball`; anything else is ignored and the canonical URL is used instead. */
const REGISTRY_TARBALL_HOSTS = new Set(["registry.npmjs.org", "registry.npmmirror.com", "cdn.npmmirror.com"]);
/** Delay before the first background check, so activation is never blocked. */
const FIRST_CHECK_DELAY_MS = 15_000;
/** Hourly tick; the configured check interval gates actual network calls. */
const TICK_MS = 3600_000;
const DEFAULT_CHECK_HOURS = 6;
/** A release seen by one source only is asked about again after this long instead of the full interval. */
const UNCONFIRMED_RETRY_MS = 3600_000;
/** Sources that must agree on a version before it is installed automatically. */
const REQUIRED_CONFIRMATIONS = 2;
/** Registry tarball redirects followed by hand (the mirror 302s to its CDN). */
const MAX_TARBALL_REDIRECTS = 5;
/** Slack added to the unconfirmed retry so the next hourly tick, not the one after, retries. */
const UNCONFIRMED_RETRY_TOLERANCE_MS = 5 * 60_000;
/** Upper bound on a release tarball, to keep a bad download out of memory. */
const MAX_TARBALL_BYTES = 25 * 1024 * 1024;
/** Inflated tarball ceiling: a gzip expanding beyond this is a bomb, not a release. */
const MAX_UNPACKED_BYTES = 4 * MAX_TARBALL_BYTES;
/** Registry manifests and GitHub release documents are small; anything larger is not metadata we want. */
const MAX_METADATA_BYTES = 2 * 1024 * 1024;
/** Files a release tarball may replace inside an installed package. */
const PACKAGED_PREFIXES = ["lib/", "docs/"];
const PACKAGED_FILES = ["package.json", "cordis.patch.yml"];

const execFileAsync = promisify(execFile);

/** Parse `v1.2.3` / `1.2.3` into numeric parts; returns null when unusable. */
export function parseVersion(value) {
	const text = String(value ?? "").trim().replace(/^v/i, "").split("-")[0];
	const parts = text.split(".").map((part) => Number(part));
	if (parts.length === 0 || parts.some((part) => !Number.isSafeInteger(part) || part < 0)) return null;
	while (parts.length < 3) parts.push(0);
	return parts.slice(0, 3);
}

/** True for a plain `vX.Y.Z` release string: no prerelease (`-rc.1`) or build (`+sha`) suffix is ever auto-installed. */
export function isReleaseVersion(value) {
	return /^v?\d+\.\d+\.\d+$/.test(String(value ?? "").trim());
}

/** True when `latest` is a strictly higher semver than `current`. */
export function isNewerVersion(latest, current) {
	const a = parseVersion(latest);
	const b = parseVersion(current);
	if (a === null || b === null) return false;
	for (let index = 0; index < 3; index += 1) {
		if (a[index] !== b[index]) return a[index] > b[index];
	}
	return false;
}

/** True when both strings denote the same release version (after `v` stripping). */
function sameVersion(a, b) {
	const pa = parseVersion(a);
	const pb = parseVersion(b);
	return pa !== null && pb !== null && pa.every((part, index) => part === pb[index]);
}

/**
 * Read a response body fully but never more than `maxBytes`: the stream is
 * cancelled as soon as the cap is exceeded instead of buffering the whole
 * body first. Works with minimal response shims that only expose
 * `arrayBuffer()`.
 * @param {Response | { body?: any, arrayBuffer?: () => Promise<ArrayBuffer>, headers?: any }} res
 * @param {number} maxBytes
 * @param {string} label
 * @returns {Promise<Buffer>}
 */
async function readBodyWithLimit(res, maxBytes, label) {
	const tooLarge = () => new Error(`${label} is larger than ${maxBytes} bytes`);
	const declared = Number(res?.headers?.get?.("content-length"));
	if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
	const body = res?.body;
	if (!body || typeof body.getReader !== "function") {
		const whole = Buffer.from(await res.arrayBuffer());
		if (whole.length > maxBytes) throw tooLarge();
		return whole;
	}
	const reader = body.getReader();
	const chunks = [];
	let total = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel().catch(() => {});
				throw tooLarge();
			}
			chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
		}
	} finally {
		reader.releaseLock?.();
	}
	return Buffer.concat(chunks, total);
}

/** Parse a bounded JSON document from a response. */
async function readJsonWithLimit(res, maxBytes, label) {
	const text = (await readBodyWithLimit(res, maxBytes, label)).toString("utf8");
	try {
		return JSON.parse(text);
	} catch {
		throw new Error(`${label} is not valid JSON`);
	}
}

/**
 * Verify tarball bytes against registry integrity metadata.
 * `integrity` is the npm Subresource Integrity string (`sha512-<base64>`); `shasum` is the legacy hex sha1.
 * @param {Buffer} body
 * @param {{ integrity?: string | null, shasum?: string | null }} expected
 * @returns {boolean}
 */
export function verifyIntegrity(body, expected) {
	const integrity = typeof expected?.integrity === "string" ? expected.integrity : "";
	const match = /^(sha512|sha384|sha256|sha1)-([A-Za-z0-9+/]+={0,2})$/.exec(integrity);
	if (match) {
		const actual = createHash(match[1]).update(body).digest("base64");
		const wanted = Buffer.from(match[2], "utf8");
		const got = Buffer.from(actual, "utf8");
		return got.length === wanted.length && timingSafeEqual(got, wanted);
	}
	const shasum = typeof expected?.shasum === "string" ? expected.shasum : "";
	if (/^[a-f0-9]{40}$/i.test(shasum)) {
		return createHash("sha1").update(body).digest("hex").toLowerCase() === shasum.toLowerCase();
	}
	return false;
}

/** Read the profile dependency spec, or null when it cannot be read. */
function profileSpec(profileDir, packageName) {
	if (typeof profileDir !== "string" || profileDir.length === 0) return null;
	try {
		const manifest = JSON.parse(readFileSync(join(profileDir, "package.json"), "utf8"));
		const spec = manifest?.dependencies?.[packageName];
		return typeof spec === "string" ? spec : null;
	} catch {
		return null;
	}
}

/** Expand `link:`/`file:` specs relative to the profile directory. */
function specPath(profileDir, spec) {
	const prefix = spec.startsWith("link:") ? "link:" : spec.startsWith("file:") ? "file:" : null;
	if (prefix === null) return null;
	const raw = spec.slice(prefix.length);
	if (raw.startsWith("/")) return raw;
	return join(profileDir, raw);
}

/**
 * Classify the running installation.
 * `checkout` means a local linked directory we may fast-forward; `package`
 * means an installed copy we update by replacing its packaged files.
 * @returns {{ kind: "checkout" | "package", checkout: string | null }}
 */
export function detectInstall({ packageDir, profileDir, packageName }) {
	const spec = profileSpec(profileDir, packageName);
	if (typeof spec === "string" && spec.startsWith("link:")) {
		const checkout = specPath(profileDir, spec);
		if (checkout !== null) return { kind: "checkout", checkout };
	}
	if (typeof spec === "string" && spec.startsWith("file:")) {
		// A file: directory can be a checkout, but a file: tarball cannot. Only
		// treat it as a checkout when the path looks like a directory.
		const path = specPath(profileDir, spec);
		if (path !== null && !path.endsWith(".tgz") && !path.endsWith(".tar.gz")) {
			return { kind: "checkout", checkout: path };
		}
	}
	return { kind: "package", checkout: null };
}

/** Format one exec failure without leaking huge output. */
function failure(result) {
	const stderr = String(result?.stderr ?? "").trim();
	return stderr.length > 0 ? stderr.slice(0, 240) : `git exited ${String(result?.code ?? "nonzero")}`;
}

/**
 * Fast-forward a clean `main` checkout to `origin/main`.
 *
 * @param {{
 *   checkout: string,
 *   execImpl?: (file: string, args: string[], options: object) => Promise<{ stdout?: string, stderr?: string }>,
 *   readVersion?: (checkout: string) => string,
 * }} input
 * @returns {Promise<{ updated: boolean, reason: string | null, version?: string }>}
 */
export async function applyCheckoutUpdate(input) {
	const { checkout, execImpl = execFileAsync, readVersion = readPackageVersion } = input;
	const run = async (args) => {
		try {
			const result = await execImpl("git", ["-C", checkout, ...args], { windowsHide: true });
			return { code: 0, stdout: String(result?.stdout ?? ""), stderr: String(result?.stderr ?? "") };
		} catch (error) {
			return {
				code: typeof error?.code === "number" ? error.code : 1,
				stdout: String(error?.stdout ?? ""),
				stderr: String(error?.stderr ?? error?.message ?? error)
			};
		}
	};

	const branch = await run(["rev-parse", "--abbrev-ref", "HEAD"]);
	if (branch.code !== 0) return { updated: false, reason: `not a git checkout: ${failure(branch)}` };
	if (branch.stdout.trim() !== "main") return { updated: false, reason: `checkout is on "${branch.stdout.trim() || "unknown"}", not main` };

	// Untracked files cannot conflict with a fast-forward (and one that stood
	// in the way would fail `merge --ff-only` safely), so they must not read
	// as "local changes" — a checkout with editor scratch files would
	// otherwise refuse to self-update forever.
	const status = await run(["status", "--porcelain", "-uno"]);
	if (status.code !== 0) return { updated: false, reason: `cannot read checkout status: ${failure(status)}` };
	if (status.stdout.trim() !== "") return { updated: false, reason: "checkout has local changes" };

	const fetched = await run(["fetch", "--quiet", "origin", "main"]);
	if (fetched.code !== 0) return { updated: false, reason: `git fetch failed: ${failure(fetched)}` };

	const ancestor = await run(["merge-base", "--is-ancestor", "HEAD", "origin/main"]);
	if (ancestor.code !== 0) return { updated: false, reason: "checkout has diverged from origin/main" };

	const merged = await run(["merge", "--ff-only", "origin/main"]);
	if (merged.code !== 0) return { updated: false, reason: `git merge failed: ${failure(merged)}` };

	const version = readVersion(checkout);
	return { updated: true, reason: null, version };
}

/** Read the version from a checkout's package.json. */
function readPackageVersion(checkout) {
	try {
		const pkg = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8"));
		return typeof pkg?.version === "string" ? pkg.version : "";
	} catch {
		return "";
	}
}

// ── release tarball handling ────────────────────────────────────────────

/** Read a NUL-padded tar header field as UTF-8. */
function headerText(header, start, length) {
	const slice = header.subarray(start, start + length);
	const end = slice.indexOf(0);
	return slice.subarray(0, end === -1 ? slice.length : end).toString("utf8");
}

/** Decode a pax extended header body into a record map. */
function parsePaxRecords(body) {
	const records = {};
	let offset = 0;
	while (offset < body.length) {
		const space = body.indexOf(0x20, offset);
		if (space === -1) break;
		const length = Number(body.subarray(offset, space).toString("utf8"));
		if (!Number.isSafeInteger(length) || length <= 0) break;
		const record = body.subarray(space + 1, offset + length - 1).toString("utf8");
		const equals = record.indexOf("=");
		if (equals > 0) records[record.slice(0, equals)] = record.slice(equals + 1);
		offset += length;
	}
	return records;
}

/** Normalize a tar path; returns null for absolute or parent-escaping paths. */
function normalizeTarPath(path) {
	const parts = String(path).replace(/\\/g, "/").split("/");
	const safe = [];
	for (const part of parts) {
		if (part === "" || part === ".") continue;
		if (part === "..") return null;
		safe.push(part);
	}
	return safe.length === 0 ? null : safe.join("/");
}

/**
 * Parse an uncompressed tar buffer into a `path → contents` map.
 * Only regular files are returned; directories and links are skipped.
 *
 * @param {Buffer} buffer
 * @returns {Map<string, Buffer>}
 */
export function parseTarball(buffer) {
	/** @type {Map<string, Buffer>} */
	const entries = new Map();
	let offset = 0;
	/** @type {string | null} */
	let pendingPath = null;
	while (offset + 512 <= buffer.length) {
		const header = buffer.subarray(offset, offset + 512);
		let blank = true;
		for (const byte of header) {
			if (byte !== 0) {
				blank = false;
				break;
			}
		}
		if (blank) break;
		const rawName = headerText(header, 0, 100);
		const prefix = headerText(header, 345, 155);
		const size = Number.parseInt(headerText(header, 124, 12).trim() || "0", 8);
		const flag = header[156];
		const name = prefix.length > 0 ? `${prefix}/${rawName}` : rawName;
		const bodyStart = offset + 512;
		const length = Number.isSafeInteger(size) && size > 0 ? size : 0;
		if (bodyStart + length > buffer.length) throw new Error("release tarball is truncated");
		const body = buffer.subarray(bodyStart, bodyStart + length);
		offset = bodyStart + Math.ceil(length / 512) * 512;
		const type = flag === 0 ? "0" : String.fromCharCode(flag);
		if (type === "x") {
			pendingPath = parsePaxRecords(body).path ?? null;
			continue;
		}
		if (type === "L") {
			// GNU long-name entry: the body is the path for the next header.
			pendingPath = body.toString("utf8").replace(/\0+$/, "") || null;
			continue;
		}
		if (type === "g") continue;
		// The override names exactly one entry: consume it for every header
		// type, so a directory (or link) sitting between the pax/GNU header and
		// a file cannot stamp that file with the wrong path.
		const path = normalizeTarPath(pendingPath ?? name);
		pendingPath = null;
		if (type === "0" && path !== null) entries.set(path, Buffer.from(body));
	}
	return entries;
}

/** True when a relative path belongs to the published package surface. */
function isPackagedFile(relative) {
	if (PACKAGED_FILES.includes(relative)) return true;
	return PACKAGED_PREFIXES.some((prefix) => relative.startsWith(prefix));
}

/** Regular files below `dir`; symlinks are never followed. */
function listFiles(dir, out = []) {
	let names;
	try {
		names = readdirSync(dir, { withFileTypes: true });
	} catch {
		return out;
	}
	for (const name of names) {
		const full = join(dir, name.name);
		try {
			const stat = lstatSync(full);
			if (stat.isSymbolicLink()) continue;
			if (stat.isDirectory()) listFiles(full, out);
			else if (stat.isFile()) out.push(full);
		} catch {
			// removed between listing and stat — nothing to do
		}
	}
	return out;
}

/**
 * Remove packaged files the release no longer ships, so the install matches
 * the release exactly instead of mixing two versions' modules. Unrelated
 * files (user data, caches) are never touched.
 * @returns {number} removed files
 */
function removeStaleFiles(packageDir, shipped) {
	// The caller's packageDir may carry a trailing separator (production passes
	// fileURLToPath(new URL("..", import.meta.url)), which does), so never
	// measure the prefix by string length: let path.relative build the key.
	const root = trimTrailingSeparators(packageDir);
	const stale = [];
	for (const prefix of PACKAGED_PREFIXES) {
		for (const file of listFiles(join(root, prefix))) {
			const key = relativePath(root, file).split("\\").join("/");
			if (!shipped.has(key)) stale.push(file);
		}
	}
	for (const name of PACKAGED_FILES) {
		const file = join(root, name);
		try {
			if (lstatSync(file).isFile() && !shipped.has(name)) stale.push(file);
		} catch {
			// absent — nothing to remove
		}
	}
	let removed = 0;
	for (const file of stale) {
		try {
			unlinkSync(file);
			removed += 1;
			removeEmptyDirs(dirname(file), root);
		} catch {
			// best effort: a stale file that cannot be removed is logged, not fatal
		}
	}
	return removed;
}

/** Drop trailing path separators so string-based path arithmetic cannot go off by one. */
function trimTrailingSeparators(dir) {
	let end = dir.length;
	while (end > 1 && (dir[end - 1] === "/" || dir[end - 1] === "\\")) end -= 1;
	// A Windows drive root (C:) must keep its separator: "C:" alone is a relative path.
	if (/^[A-Za-z]:$/.test(dir.slice(0, end))) end += 1;
	return dir.slice(0, end);
}

/** Remove directories left empty below `stop`; a non-empty one ends the walk. */
function removeEmptyDirs(dir, stop) {
	let current = dir;
	while (current.startsWith(stop + sep)) {
		try {
			rmdirSync(current);
		} catch {
			return;
		}
		current = dirname(current);
	}
}

/**
 * Replace an installed package's files with the release tarball contents.
 *
 * The package directory must be a real directory (a `link:` checkout is a
 * symlink and is refused). The download is streamed with a size cap, inflated
 * with an output cap, and must match every integrity value the confirming
 * registries published for the expected version before anything is parsed or
 * written. Files are staged next to the targets so the final `rename` is
 * atomic and never edits a pnpm store hardlink in place.
 *
 * @param {{
 *   packageDir: string,
 *   tarballUrl: string,
 *   integrityChecks?: { label: string, integrity?: string | null, shasum?: string | null }[],
 *   fetchImpl?: typeof fetch,
 *   packageName?: string | null,
 *   expectVersion?: string | null,
 *   maxBytes?: number,
 *   logger?: { info?: Function, warn?: Function },
 * }} options
 * @returns {Promise<{ updated: true, version: string, files: number }>}
 */
export async function applyPackageUpdate(options) {
	const {
		packageDir,
		tarballUrl,
		integrityChecks = [],
		fetchImpl = fetch,
		packageName = null,
		expectVersion = null,
		maxBytes = MAX_TARBALL_BYTES,
		logger = {}
	} = options;
	if (typeof packageDir !== "string" || packageDir.length === 0) throw new Error("no package directory to update");
	if (typeof tarballUrl !== "string" || !/^https:\/\//i.test(tarballUrl)) throw new Error("release has no HTTPS tarball URL");
	if (typeof expectVersion !== "string" || !isReleaseVersion(expectVersion)) throw new Error("refusing to install a version that is not a plain X.Y.Z release");
	if (!Array.isArray(integrityChecks) || integrityChecks.length === 0) {
		throw new Error("release has no registry integrity metadata; refusing to install an unverified tarball");
	}

	const stat = lstatSync(packageDir);
	if (stat.isSymbolicLink()) throw new Error(`${packageDir} is a symlink; refusing to replace a linked checkout`);

	const res = await downloadTarball(tarballUrl, fetchImpl, AbortSignal.timeout(120_000));
	const body = await readBodyWithLimit(res, maxBytes, "release tarball");
	if (body.length === 0) throw new Error("release tarball is empty");

	// Integrity is checked on the compressed bytes, exactly like npm does,
	// before anything from the archive is trusted.
	for (const check of integrityChecks) {
		if (!verifyIntegrity(body, check)) {
			throw new Error(`release tarball failed the ${check.label ?? "registry"} integrity check`);
		}
	}

	let unpacked;
	try {
		unpacked = gunzipSync(body, { maxOutputLength: MAX_UNPACKED_BYTES });
	} catch (error) {
		if (error?.code === "ERR_BUFFER_TOO_LARGE") throw new Error(`release tarball inflates beyond ${MAX_UNPACKED_BYTES} bytes`);
		throw new Error("release tarball is not a valid gzip archive");
	}
	const entries = parseTarball(unpacked);
	if (entries.size === 0) throw new Error("release tarball has no files");
	const roots = new Set([...entries.keys()].map((path) => path.split("/")[0]));
	if (roots.size !== 1) throw new Error("release tarball does not have exactly one root directory");
	const root = [...roots][0];

	const manifestBytes = entries.get(`${root}/package.json`);
	if (manifestBytes === undefined) throw new Error("release tarball has no package.json");
	/** @type {{ name?: string, version?: string }} */
	let manifest;
	try {
		manifest = JSON.parse(manifestBytes.toString("utf8"));
	} catch {
		throw new Error("release package.json is not valid JSON");
	}
	if (typeof packageName === "string" && packageName.length > 0 && manifest?.name !== packageName) {
		throw new Error(`release is package "${String(manifest?.name)}", expected "${packageName}"`);
	}
	if (typeof manifest?.version !== "string" || !isReleaseVersion(manifest.version)) throw new Error("release package.json has no usable release version");
	// Compare parsed versions, not raw strings: a registry that publishes a
	// "v"-prefixed version would otherwise never install ("v0.3.0" vs "0.3.0").
	if (!sameVersion(manifest.version, expectVersion)) {
		throw new Error(`release tarball is v${manifest.version}, expected v${expectVersion}`);
	}

	/** @type {Map<string, Buffer>} */
	const files = new Map();
	for (const [path, contents] of entries) {
		if (!path.startsWith(`${root}/`)) continue;
		const relative = path.slice(root.length + 1);
		if (relative.length === 0 || relative.includes("../")) continue;
		if (!isPackagedFile(relative)) continue;
		files.set(relative, contents);
	}
	if (!files.has("lib/index.js") || !files.has("lib/client.js")) {
		throw new Error("release tarball is missing lib/index.js or lib/client.js");
	}

	// Stage inside packageDir: a rename across filesystems would fail, and the
	// temp names are easy to clean up if the download turns out to be bad.
	const staging = join(packageDir, `.dsh-update-${process.pid}-${Date.now()}`);
	/** @type {{ temp: string, target: string }[]} */
	const staged = [];
	try {
		for (const [relative, contents] of files) {
			const temp = join(staging, relative);
			mkdirSync(dirname(temp), { recursive: true });
			writeFileSync(temp, contents, { mode: 0o644 });
			staged.push({ temp, target: join(packageDir, relative) });
		}
		for (const { temp, target } of staged) {
			mkdirSync(dirname(target), { recursive: true });
			renameSync(temp, target);
		}
	} finally {
		rmSync(staging, { recursive: true, force: true });
	}
	const removed = removeStaleFiles(packageDir, files);
	logger.info?.(`dsh-multi-provider-usage: replaced ${files.size} files in ${packageDir} with v${manifest.version}${removed > 0 ? ` (${removed} stale files removed)` : ""}`);
	return { updated: true, version: String(manifest.version), files: files.size };
}

/**
 * Download a release tarball, following registry redirects by hand.
 *
 * `redirect: "manual"` keeps fetch from silently chasing a hostile Location,
 * but the npmmirror .tgz endpoint answers 302 to its own CDN, so a bare
 * "manual" would fail every mirror download. Each hop is validated against the
 * same registry host allowlist as `dist.tarball` and the chain is capped, so a
 * redirect can never lead off the allowlisted hosts.
 *
 * @param {string} tarballUrl
 * @param {typeof fetch} fetchImpl
 * @param {AbortSignal} signal
 */
async function downloadTarball(tarballUrl, fetchImpl, signal) {
	let url = tarballUrl;
	for (let hop = 0; hop <= MAX_TARBALL_REDIRECTS; hop += 1) {
		const res = await fetchImpl(url, {
			headers: { Accept: "application/octet-stream", "User-Agent": "dsh-multi-provider-usage" },
			redirect: "manual",
			signal
		});
		const status = Number(res.status);
		const location = typeof res.headers?.get === "function" ? res.headers.get("location") : null;
		const redirected = status >= 300 && status < 400 && typeof location === "string" && location.length > 0;
		if (!redirected) {
			if (!res.ok) throw new Error(`release tarball download failed with HTTP ${res.status}`);
			return res;
		}
		let next = "";
		try {
			next = new URL(location, url).href;
		} catch {
			throw new Error(`release tarball download redirected to an unusable URL (HTTP ${status})`);
		}
		if (!isRegistryTarballUrl(next)) throw new Error("release tarball download redirected off the registry hosts");
		url = next;
	}
	throw new Error(`release tarball download exceeded ${MAX_TARBALL_REDIRECTS} redirects`);
}

/** True when a registry's `dist.tarball` points at a known registry host over HTTPS. */
function isRegistryTarballUrl(url) {
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" && parsed.username === "" && parsed.password === "" && REGISTRY_TARBALL_HOSTS.has(parsed.hostname.toLowerCase());
	} catch {
		return false;
	}
}

/** Fetch the latest GitHub release tag and page URL (discovery only — never a download source). */
async function fetchLatestRelease(fetchImpl) {
	const res = await fetchImpl(AUTO_UPDATE_RELEASE_URL, {
		headers: {
			Accept: "application/vnd.github+json",
			"User-Agent": "dsh-multi-provider-usage"
		},
		redirect: "manual",
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) {
		const body = await readBodyWithLimit(res, 64 * 1024, "GitHub release document").catch(() => Buffer.alloc(0));
		throw new Error(`GitHub release check ${res.status}: ${body.toString("utf8").slice(0, 200)}`);
	}
	const release = await readJsonWithLimit(res, MAX_METADATA_BYTES, "GitHub release document");
	const tag = typeof release?.tag_name === "string" ? release.tag_name.replace(/^v/i, "") : "";
	if (!isReleaseVersion(tag)) throw new Error("GitHub release has no usable tag");
	return {
		label: "GitHub",
		confirmed: true,
		version: tag,
		url: typeof release?.html_url === "string" ? release.html_url : null,
		publishedAt: typeof release?.published_at === "string" ? release.published_at : null
	};
}

// ── package release sources ─────────────────────────────────────────────
// An installed package updates by downloading a release tarball. npm is the
// canonical source, the npmmirror mirror serves the same packaged surface
// where npm (or GitHub) is not reachable, and GitHub publishes the release
// notes. A version is only installed once at least two of them agree it is
// the newest — a single compromised or lagging source cannot push a release
// on its own — and the bytes must match the integrity every confirming
// registry published.

/** Build the registry tarball URL for a version. */
function registryTarballUrl(baseUrl, packageName, version) {
	return `${baseUrl}/${packageName}/-/${packageName}-${version}.tgz`;
}

/** Fetch the latest published version and its integrity metadata from one npm registry endpoint. */
async function fetchLatestFromRegistry(baseUrl, packageName, fetchImpl) {
	const res = await fetchImpl(`${baseUrl}/${packageName}/latest`, {
		headers: {
			Accept: "application/vnd.npm.install-v1+json",
			"User-Agent": "dsh-multi-provider-usage"
		},
		redirect: "manual",
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new Error(`npm registry check ${res.status}`);
	const doc = await readJsonWithLimit(res, MAX_METADATA_BYTES, "npm registry manifest");
	const version = typeof doc?.version === "string" ? doc.version : "";
	if (!isReleaseVersion(version)) throw new Error("npm registry has no usable release version");
	const dist = doc?.dist ?? {};
	const integrity = typeof dist?.integrity === "string" && /^(sha512|sha384|sha256|sha1)-[A-Za-z0-9+/]+={0,2}$/.test(dist.integrity) ? dist.integrity : null;
	const shasum = typeof dist?.shasum === "string" && /^[a-f0-9]{40}$/i.test(dist.shasum) ? dist.shasum : null;
	if (integrity === null && shasum === null) throw new Error(`npm registry manifest for v${version} has no integrity metadata`);
	return {
		label: new URL(baseUrl).hostname === "registry.npmmirror.com" ? "npmmirror" : "npm",
		confirmed: true,
		version,
		integrity,
		shasum,
		tarballUrl: typeof dist?.tarball === "string" && isRegistryTarballUrl(dist.tarball)
			? dist.tarball
			: registryTarballUrl(baseUrl, packageName, version)
	};
}

/**
 * Pick the newest release the package sources agree on.
 *
 * One source lagging or failing is tolerated while any other answers, but a
 * version only one source reports is returned as `confirmed: false` so the
 * caller can wait for a second opinion instead of installing it. Among the
 * confirming registries, every published integrity value is kept: the
 * downloaded tarball must satisfy all of them, so two sources that disagree
 * about the bytes for the same version can never both be satisfied.
 */
export async function resolvePackageRelease({ packageName, fetchImpl }) {
	const candidates = [
		{ label: "npm", load: () => fetchLatestFromRegistry(NPM_REGISTRY_URL, packageName, fetchImpl) },
		{ label: "npmmirror", load: () => fetchLatestFromRegistry(NPM_MIRROR_URL, packageName, fetchImpl) },
		{ label: "GitHub", load: () => fetchLatestRelease(fetchImpl) }
	];
	const results = await Promise.allSettled(candidates.map((candidate) => candidate.load()));
	/** @type {Awaited<ReturnType<typeof fetchLatestFromRegistry | typeof fetchLatestRelease>>[]} */
	const successes = [];
	/** @type {{ label: string, error: unknown }[]} */
	const failures = [];
	results.forEach((result, index) => {
		if (result.status === "fulfilled") successes.push(result.value);
		else failures.push({ label: candidates[index].label, error: result.reason });
	});
	if (successes.length === 0) {
		throw new Error(`release check failed from all sources — ${describeFailures(failures)}`);
	}
	let best = successes[0];
	for (const candidate of successes.slice(1)) {
		if (isNewerVersion(candidate.version, best.version)) best = candidate;
	}
	const confirming = successes.filter((candidate) => sameVersion(candidate.version, best.version));
	const seenBy = confirming.map((candidate) => candidate.label);
	const page = confirming.find((candidate) => typeof candidate.url === "string")?.url ?? null;
	const registries = confirming.filter((candidate) => typeof candidate.tarballUrl === "string");
	const integrityChecks = registries
		.filter((candidate) => candidate.integrity !== null || candidate.shasum !== null)
		.map((candidate) => ({ label: candidate.label, integrity: candidate.integrity, shasum: candidate.shasum }));
	if (confirming.length < REQUIRED_CONFIRMATIONS) {
		return {
			confirmed: false,
			version: best.version,
			url: page,
			seenBy,
			reason: `release v${best.version} is reported only by ${seenBy.join(", ")}; waiting for a second source to confirm it before installing`
		};
	}
	if (integrityChecks.length === 0) {
		return {
			confirmed: false,
			version: best.version,
			url: page,
			seenBy,
			reason: `release v${best.version} has no registry integrity metadata; refusing to install an unverified tarball`
		};
	}
	return {
		confirmed: true,
		version: best.version,
		url: page,
		seenBy,
		integrityChecks,
		// Each confirming registry's tarball URL, canonical source first: a
		// registry that answered the check is also the likeliest download.
		tarballUrls: registries.map((candidate) => candidate.tarballUrl)
	};
}

/** Tarball URLs to try for a confirmed release: confirming registries first,
 * then the canonical registry URLs in case the check was partial. GitHub is
 * never a download source (no published integrity). */
function downloadCandidates(release, packageName) {
	const urls = [];
	const add = (url) => {
		if (typeof url === "string" && url.length > 0 && !urls.includes(url)) urls.push(url);
	};
	for (const url of release.tarballUrls ?? []) add(url);
	add(registryTarballUrl(NPM_REGISTRY_URL, packageName, release.version));
	add(registryTarballUrl(NPM_MIRROR_URL, packageName, release.version));
	return urls;
}

/** Short source label for a tarball URL, used in failure messages. */
function sourceLabelOf(url) {
	const text = String(url);
	if (text.includes("registry.npmjs.org")) return "npm";
	if (text.includes("registry.npmmirror.com") || text.includes("npmmirror.com")) return "npmmirror";
	return "release";
}

/** True when the failure is local, so another download source cannot help. */
function isLocalWriteError(error) {
	const code = typeof error?.code === "string" ? error.code : "";
	if (/^(EACCES|EPERM|EROFS|EXDEV|EBUSY|ENOENT|ENOTDIR|EISDIR)$/.test(code)) return true;
	return /is a symlink|permission denied|not writable/i.test(String(error?.message ?? error));
}

/** Attach an actionable hint to a filesystem-permission failure. */
function withWriteHint(error) {
	const message = String(error?.message ?? error);
	if (!/^(EACCES|EPERM|EROFS)$/.test(typeof error?.code === "string" ? error.code : "")) return message;
	return `${message} — the package directory is not writable; fix permissions or reinstall the package`;
}

/** Compact, bounded "source: error" summary for combined failure messages.
 * Per-error bounds stay loose enough that an appended hint survives. */
function describeFailures(failures) {
	return failures
		.map(({ label, error }) => `${label}: ${String(error?.message ?? error).slice(0, 240)}`)
		.join("; ")
		.slice(0, 800);
}

/**
 * Start the background checker.
 *
 * @param {{
 *   packageDir: string,
 *   profileDir: string,
 *   packageName: string,
 *   currentVersion: string,
 *   getConfig: () => { autoUpdate?: boolean, autoUpdateCheckHours?: number },
 *   fetchImpl?: typeof fetch,
 *   execImpl?: Function,
 *   now?: () => number,
 *   logger?: { info?: Function, warn?: Function },
 *   timers?: { setTimeout: Function, clearTimeout: Function, setInterval: Function, clearInterval: Function },
 *   detect?: typeof detectInstall,
 * }} options
 */
export function startAutoUpdate(options) {
	const {
		packageDir,
		profileDir,
		packageName,
		currentVersion,
		getConfig,
		fetchImpl = fetch,
		execImpl = execFileAsync,
		now = Date.now,
		logger = {},
		timers = { setTimeout, clearTimeout, setInterval, clearInterval },
		detect = detectInstall
	} = options;
	const state = {
		status: "idle",
		currentVersion,
		latestVersion: null,
		checkedAt: null,
		updatedAt: null,
		installKind: null,
		version: null,
		restartRequired: false,
		message: null,
		releaseUrl: null
	};
	let disposed = false;
	let firstTimer = null;
	let tickTimer = null;
	let inFlight = null;
	let lastCheckAt = 0;

	const patch = (next) => {
		Object.assign(state, next);
		return state;
	};
	const configuredHours = () => {
		const value = Number(getConfig()?.autoUpdateCheckHours);
		return Number.isFinite(value) && value >= 1 && value <= 168 ? value : DEFAULT_CHECK_HOURS;
	};

	const checkNow = async (force = false) => {
		if (disposed) return { ...state };
		if (inFlight !== null) return inFlight;
		const config = getConfig() ?? {};
		if (config.autoUpdate === false) {
			return patch({ status: "disabled", message: "automatic updates are disabled" });
		}
		if (currentVersion === "0.0.0" || parseVersion(currentVersion) === null) {
			return patch({ status: "skipped", message: "development version" });
		}
		if (!force && now() - lastCheckAt < configuredHours() * 3600_000) return { ...state };
		lastCheckAt = now();
		patch({ status: "checking", message: null });
		inFlight = (async () => {
			// A failed release check is an "error" (nothing new is known); a
			// release one source alone reports is "unconfirmed" (known, not
			// installed); a failed apply is "available" (known, not
			// installed). The UI toasts only the latter two.
			let phase = "check";
			try {
				const install = detect({ packageDir, profileDir, packageName });
				const release = install.kind === "checkout"
					? await fetchLatestRelease(fetchImpl)
					: await resolvePackageRelease({ packageName, fetchImpl });
				patch({
					latestVersion: release.version,
					checkedAt: now(),
					installKind: install.kind,
					releaseUrl: release.url ?? null
				});
				// `currentVersion` never changes in a running host, so a release
				// this session already applied would be re-downloaded every cycle
				// until restart. Compare against what this session applied.
				const appliedVersion = typeof state.version === "string" && parseVersion(state.version) !== null
					? state.version
					: currentVersion;
				// Freshness is decided before confirmation: a version we already have
				// (or already installed) is "up-to-date"/"updated" no matter how many
				// sources currently report it, and reporting it unconfirmed would both
				// resurrect a stale notice and clear a pending restartRequired flag.
				if (!isNewerVersion(release.version, appliedVersion)) {
					if (appliedVersion !== currentVersion) {
						// Already self-updated to this release; restore the earlier
						// "restart required" notice instead of re-applying.
						return patch({ status: "updated", restartRequired: true });
					}
					return patch({ status: "up-to-date", message: null, restartRequired: false });
				}
				if (release.confirmed === false) {
					// Ask again after UNCONFIRMED_RETRY_MS rather than the full
					// interval: a lagging mirror usually catches up within the hour.
					// The tolerance keeps the hourly tick (which drifts a few seconds
					// past its scheduled time) from slipping the retry to two hours.
					lastCheckAt = now() - Math.max(0, configuredHours() * 3600_000 - UNCONFIRMED_RETRY_MS + UNCONFIRMED_RETRY_TOLERANCE_MS);
					// Never clear a restart that an earlier apply already asked for: the
					// pending files are on disk whether or not a newer release is confirmed.
					return patch({ status: "unconfirmed", message: release.reason, restartRequired: state.restartRequired === true });
				}
				if (install.kind === "checkout" && typeof install.checkout === "string") {
					const result = await applyCheckoutUpdate({
						checkout: install.checkout,
						execImpl,
						readVersion: readPackageVersion
					});
					if (!result.updated) {
						return patch({ status: "skipped", message: result.reason, restartRequired: false });
					}
					if (!isNewerVersion(result.version, currentVersion)) {
						return patch({
							status: "skipped",
							message: `checkout is at ${result.version || "an unknown version"}; release is ${release.version}`,
							restartRequired: false
						});
					}
					logger.info?.(`dsh-multi-provider-usage: auto-updated checkout to ${result.version}; restart DSH to apply`);
					return patch({
						status: "updated",
						version: result.version,
						updatedAt: now(),
						restartRequired: true,
						message: "checkout updated; restart DSH to apply"
					});
				}
				phase = "apply";
				// Installed package (npm / market / tarball): replace the packaged
				// files in place, trying each confirming registry in turn. Every
				// candidate tarball must satisfy all published integrity values.
				// The running Host keeps the old module graph until it is
				// restarted, which the UI reports.
				/** @type {{ label: string, error: unknown }[]} */
				const failures = [];
				const candidates = downloadCandidates(release, packageName);
				for (const url of candidates) {
					const label = sourceLabelOf(url);
					try {
						const result = await applyPackageUpdate({
							packageDir,
							tarballUrl: url,
							integrityChecks: release.integrityChecks,
							fetchImpl,
							packageName,
							expectVersion: release.version,
							logger
						});
						logger.info?.(`dsh-multi-provider-usage: self-updated package to ${result.version} from ${label}; restart DSH to apply`);
						return patch({
							status: "updated",
							version: result.version,
							updatedAt: now(),
							restartRequired: true,
							message: `package files replaced from ${label}; restart DSH to apply`
						});
					} catch (error) {
						if (isLocalWriteError(error)) {
							// No other download source can fix a local filesystem problem.
							failures.push({ label, error: withWriteHint(error) });
							break;
						}
						failures.push({ label, error });
					}
				}
				const prefix = failures.length === candidates.length
					? "update download failed from all sources"
					: "update failed";
				throw new Error(`${prefix} — ${describeFailures(failures)}`);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				logger.warn?.(`dsh-multi-provider-usage: auto-update failed: ${message}`);
				return patch({ status: phase === "check" ? "error" : "available", message, restartRequired: false });
			} finally {
				inFlight = null;
			}
		})();
		return inFlight;
	};

	const start = () => {
		// Keep the schedule even while disabled: enabling the setting later must
		// start checking without a host restart.
		if (getConfig()?.autoUpdate === false) patch({ status: "disabled", message: "automatic updates are disabled" });
		firstTimer = timers.setTimeout(() => {
			void checkNow(false).catch(() => {});
		}, FIRST_CHECK_DELAY_MS);
		firstTimer?.unref?.();
		tickTimer = timers.setInterval(() => {
			void checkNow(false).catch(() => {});
		}, TICK_MS);
		tickTimer?.unref?.();
	};

	start();

	return {
		getState: () => ({ ...state }),
		checkNow,
		dispose() {
			disposed = true;
			if (firstTimer !== null) timers.clearTimeout(firstTimer);
			if (tickTimer !== null) timers.clearInterval(tickTimer);
			firstTimer = null;
			tickTimer = null;
		}
	};
}
