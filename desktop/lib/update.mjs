// @ts-check
/**
 * App-only update support for the standalone macOS panel.
 *
 * This module never touches the DSH plugin. It checks the npm registry for a
 * newer `dsh-multi-provider-usage`, journals an update job, and starts a
 * detached runner that downloads the published package and invokes its own
 * `desktop/cli.mjs install`. The installed app bundle deliberately does not
 * contain the installer, so the runner must fetch the npm tarball first.
 */

import { execFileSync, spawn } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { appExecutablePath, appInstallPath, desktopHome, desktopLogPath } from "./paths.mjs";
import { launchAgentStatus } from "./launch-agent.mjs";
import { readRuntime } from "./runtime.mjs";

export const UPDATE_PACKAGE = "dsh-multi-provider-usage";
export const UPDATE_REGISTRY_URL = "https://registry.npmjs.org/dsh-multi-provider-usage/latest";
export const UPDATE_CHECK_OK_MS = 24 * 60 * 60 * 1000;
export const UPDATE_CHECK_FAIL_MS = 60 * 60 * 1000;
const UPDATE_FETCH_TIMEOUT_MS = 10_000;
const UPDATE_METADATA_MAX_BYTES = 256 * 1024;
const UPDATE_STALE_JOB_MS = 10 * 60 * 1000;
const BUILD_TOOLS_CACHE_MS = 60 * 1000;

/** @param {unknown} value */
function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A user-facing update failure with an HTTP status and stable code. */
export class UpdateError extends Error {
	/**
	 * @param {string} code
	 * @param {string} message
	 * @param {number} [status]
	 * @param {Record<string, unknown> | null} [details]
	 */
	constructor(code, message, status = 400, details = null) {
		super(message);
		this.name = "UpdateError";
		this.code = code;
		this.status = status;
		this.details = details;
	}
}

/** Parse `v1.2.3` / `1.2.3` into numeric parts; null when unusable. */
export function parseVersion(value) {
	const text = String(value ?? "").trim().replace(/^v/i, "").split("-")[0];
	if (text === "") return null;
	const parts = text.split(".").map((part) => Number(part));
	if (parts.length === 0 || parts.some((part) => !Number.isSafeInteger(part) || part < 0)) return null;
	while (parts.length < 3) parts.push(0);
	return parts.slice(0, 3);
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

/** A version string accepted by the apply route. */
export function isUpdateVersion(value) {
	return typeof value === "string" && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(value.trim());
}

/** The npm tarball URL must stay on the public npm registry. */
function isRegistryTarball(value) {
	if (typeof value !== "string") return false;
	let url;
	try {
		url = new URL(value);
	} catch {
		return false;
	}
	return url.protocol === "https:"
		&& url.hostname === "registry.npmjs.org"
		&& url.pathname.startsWith("/dsh-multi-provider-usage/-/");
}

function integrityValue(value) {
	if (typeof value !== "string") return "";
	const match = /^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(value.trim());
	return match === null ? "" : match[1];
}

async function readJsonLimited(response, maxBytes) {
	const length = Number(response.headers.get("content-length"));
	if (Number.isFinite(length) && length > maxBytes) {
		throw new Error("registry response is too large");
	}
	const buffer = Buffer.from(await response.arrayBuffer());
	if (buffer.length > maxBytes) throw new Error("registry response is too large");
	return JSON.parse(buffer.toString("utf8"));
}

function defaultBuildTools() {
	if (process.platform !== "darwin") return false;
	try {
		execFileSync("xcrun", ["--find", "swiftc"], { stdio: "ignore", timeout: 3000 });
		return true;
	} catch {
		return false;
	}
}

/**
 * @param {{
 *   home?: string,
 *   env?: NodeJS.ProcessEnv,
 *   version?: string,
 *   appPath?: string,
 *   runtime?: ReturnType<typeof readRuntime> | null,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   platform?: string,
 *   buildTools?: () => boolean,
 *   spawnImpl?: typeof spawn,
 *   loginEnabled?: boolean | (() => boolean)
 * }} [options]
 */
export function createUpdateService(options = {}) {
	const home = options.home ?? homedir();
	const env = options.env ?? process.env;
	const now = options.now ?? Date.now;
	const fetchImpl = options.fetchImpl ?? globalThis.fetch;
	const currentVersion = String(options.version ?? "0.0.0").trim();
	const appPath = resolve(options.appPath ?? appInstallPath({ home }));
	const expectedAppPath = resolve(appInstallPath({ home }));
	const runtime = options.runtime ?? readRuntime({ home, env });
	const platform = options.platform ?? process.platform;
	const buildTools = options.buildTools ?? defaultBuildTools;
	const spawnImpl = options.spawnImpl ?? spawn;
	const loginEnabled = typeof options.loginEnabled === "function"
		? options.loginEnabled
		: () => options.loginEnabled ?? launchAgentStatus({ home, appPath }).enabled;
	const desktopRoot = desktopHome({ home, env });
	const updatesRoot = join(desktopRoot, "updates");
	const stateFile = join(desktopRoot, "update-state.json");
	const logPath = desktopLogPath({ home, env });
	const runnerSource = new URL("./update-runner.mjs", import.meta.url);

	/** @type {{ at: number, ok: boolean, result: any } | null} */
	let cache = null;
	let applying = false;
	let buildToolsCheckedAt = 0;
	let buildToolsReady = false;

	function readState() {
		try {
			const parsed = JSON.parse(readFileSync(stateFile, "utf8"));
			return isRecord(parsed) ? parsed : null;
		} catch {
			return null;
		}
	}

	function writeState(state) {
		mkdirSync(dirname(stateFile), { recursive: true, mode: 0o700 });
		const temporary = `${stateFile}.${process.pid}.${Date.now()}.tmp`;
		writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
		chmodSync(temporary, 0o600);
		renameSync(temporary, stateFile);
	}

	function runningState(state) {
		if (state === null) return null;
		const phase = typeof state.phase === "string" ? state.phase : "";
		if (!["starting", "downloading", "verifying", "extracting", "installing"].includes(phase)) return null;
		// The runner refreshes updatedAt on every phase, so a long build is not
		// mistaken for a dead job just because it started long ago.
		const touched = Date.parse(typeof state.updatedAt === "string"
			? state.updatedAt
			: typeof state.startedAt === "string" ? state.startedAt : "");
		if (!Number.isFinite(touched) || now() - touched > UPDATE_STALE_JOB_MS) return null;
		return state;
	}

	function buildToolsAvailable() {
		if (now() - buildToolsCheckedAt < BUILD_TOOLS_CACHE_MS) return buildToolsReady;
		buildToolsReady = buildTools();
		buildToolsCheckedAt = now();
		return buildToolsReady;
	}

	function support() {
		if (platform !== "darwin") return { canApply: false, reason: "unsupported-platform" };
		if (appPath !== expectedAppPath) return { canApply: false, reason: "development-build" };
		if (!existsSync(appExecutablePath(appPath))) return { canApply: false, reason: "app-not-installed" };
		if (runtime !== null && typeof runtime.version === "string" && runtime.version !== "" && runtime.version !== currentVersion) {
			return { canApply: false, reason: "bundle-version-mismatch" };
		}
		if (!buildToolsAvailable()) return { canApply: false, reason: "build-tools-missing" };
		const state = readState();
		if (applying || runningState(state) !== null) return { canApply: false, reason: "update-in-progress" };
		return { canApply: true, reason: null };
	}

	// A completed job from the previous app launch is stale once the new app
	// reports the installed version. Keep a failed job so the UI can show why.
	const initial = readState();
	if (initial !== null && initial.phase === "installed") {
		try {
			rmSync(stateFile, { force: true });
		} catch {
			// A read-only home only loses the stale journal.
		}
	}

	/**
	 * Check npm for the latest version. A forced check bypasses the cache.
	 * Registry failures are recorded and cached for an hour; they never throw.
	 */
	async function check(force = false) {
		if (!force && cache !== null) {
			const ttl = cache.ok ? UPDATE_CHECK_OK_MS : UPDATE_CHECK_FAIL_MS;
			if (now() - cache.at < ttl) return cache.result;
		}
		const checkedAt = new Date(now()).toISOString();
		try {
			if (typeof fetchImpl !== "function") throw new Error("fetch is unavailable");
			const response = await fetchImpl(UPDATE_REGISTRY_URL, {
				headers: { Accept: "application/json" },
				redirect: "error",
				signal: AbortSignal.timeout(UPDATE_FETCH_TIMEOUT_MS)
			});
			if (!response.ok) throw new Error(`registry answered HTTP ${response.status}`);
			const metadata = await readJsonLimited(response, UPDATE_METADATA_MAX_BYTES);
			const latest = typeof metadata.version === "string" ? metadata.version.trim() : "";
			const dist = isRecord(metadata.dist) ? metadata.dist : null;
			if (parseVersion(latest) === null) throw new Error("registry returned an invalid version");
			if (dist === null || !isRegistryTarball(dist.tarball) || integrityValue(dist.integrity) === "") {
				throw new Error("registry returned an invalid tarball");
			}
			const info = support();
			const result = {
				current: currentVersion,
				latest,
				available: isNewerVersion(latest, currentVersion),
				checkedAt,
				error: null,
				canApply: info.canApply,
				reason: info.reason
			};
			cache = { at: now(), ok: true, result };
			return result;
		} catch (error) {
			const result = {
				current: currentVersion,
				latest: null,
				available: false,
				checkedAt,
				error: {
					code: "update-check-failed",
					message: error instanceof Error ? error.message : String(error)
				},
				canApply: false,
				reason: null
			};
			cache = { at: now(), ok: false, result };
			return result;
		}
	}

	function status() {
		const state = readState();
		if (state !== null && state.phase === "failed") applying = false;
		const supportInfo = support();
		const job = runningState(state) ?? (state !== null && state.phase === "failed" ? state : null);
		const base = cache === null
			? { current: currentVersion, latest: null, available: false, checkedAt: null, error: null }
			: cache.result;
		return {
			...base,
			current: currentVersion,
			canApply: supportInfo.canApply,
			reason: supportInfo.reason,
			job
		};
	}

	function hasChecked() {
		return cache !== null;
	}

	function updaterEnvironment() {
		/** @type {Record<string, string>} */
		const childEnv = {
			HOME: home,
			PATH: [
				process.env.PATH,
				"/opt/homebrew/bin",
				"/usr/local/bin",
				"/usr/bin",
				"/bin",
				"/usr/sbin",
				"/sbin"
			].filter((value) => typeof value === "string" && value !== "").join(":"),
			DSH_PROVIDER_USAGE_DESKTOP: "1"
		};
		for (const key of ["TMPDIR", "LANG", "LC_ALL", "USER", "LOGNAME", "DSH_PROVIDER_USAGE_NODE", "DSH_PROVIDER_USAGE_HOME", "DEVELOPER_DIR", "SDKROOT"]) {
			const value = process.env[key];
			if (typeof value === "string" && value !== "") childEnv[key] = value;
		}
		if (process.versions.electron) childEnv.ELECTRON_RUN_AS_NODE = "1";
		return childEnv;
	}

	/**
	 * Validate the requested version and start the detached runner. The runner
	 * downloads/verifies the package, backs up the current app, and invokes the
	 * published installer.
	 */
	async function apply(targetVersion) {
		const version = typeof targetVersion === "string" ? targetVersion.trim() : "";
		if (!isUpdateVersion(version)) throw new UpdateError("version-invalid", "update version is not valid", 400);
		if (applying) throw new UpdateError("update-in-progress", "an update is already running", 409);
		const state = readState();
		if (runningState(state) !== null) throw new UpdateError("update-in-progress", "an update is already running", 409, { job: state });
		if (cache === null || cache.result.latest !== version || !cache.result.available || now() - cache.at > UPDATE_CHECK_OK_MS) {
			await check(false);
		}
		if (cache === null || cache.result.latest !== version || !cache.result.available) {
			throw new UpdateError("update-not-available", `version ${version} is not the latest available update`, 409, {
				current: currentVersion,
				latest: cache === null ? null : cache.result.latest
			});
		}
		const supportInfo = support();
		if (!supportInfo.canApply) {
			throw new UpdateError("update-unsupported", `this installation cannot update automatically (${supportInfo.reason})`, 409, { reason: supportInfo.reason });
		}

		const directory = join(updatesRoot, version);
		try {
			rmSync(directory, { recursive: true, force: true });
			mkdirSync(directory, { recursive: true, mode: 0o700 });
			const runnerPath = join(directory, "update-runner.mjs");
			copyFileSync(runnerSource, runnerPath);
			chmodSync(runnerPath, 0o600);
			const startedAt = new Date(now()).toISOString();
			writeState({ phase: "starting", version, startedAt });
			const login = loginEnabled();
			const args = [
				runnerPath,
				"--version", version,
				"--app", appPath,
				"--desktop-home", desktopRoot,
				"--log", logPath,
				"--login", login ? "1" : "0"
			];
			const logFd = openSync(logPath, "a", 0o600);
			let child;
			try {
				child = spawnImpl(process.execPath, args, {
					detached: true,
					stdio: ["ignore", logFd, logFd],
					env: updaterEnvironment(),
					cwd: directory
				});
			} finally {
				closeSync(logFd);
			}
			if (!child || typeof child.unref !== "function") throw new Error("could not start the update runner");
			child.once("error", (error) => {
				applying = false;
				try {
					writeState({
						phase: "failed",
						version,
						startedAt,
						finishedAt: new Date(now()).toISOString(),
						message: error instanceof Error ? error.message : String(error)
					});
				} catch {
					// The journal is best effort.
				}
			});
			child.once("exit", (code, signal) => {
				applying = false;
				const state = readState();
				// A runner that died before recording a result (killed, crashed)
				// would otherwise keep its running phase blocking updates for
				// UPDATE_STALE_JOB_MS. It is gone, so record the failure now.
				if (state === null || runningState(state) === null) return;
				try {
					writeState({
						...state,
						phase: "failed",
						finishedAt: new Date(now()).toISOString(),
						message: `update runner exited (${code ?? signal ?? "unknown"})`
					});
				} catch {
					// The journal is best effort.
				}
			});
			child.unref();
			applying = true;
			return { ok: true, phase: "starting", version };
		} catch (error) {
			applying = false;
			try {
				writeState({
					phase: "failed",
					version,
					startedAt: new Date(now()).toISOString(),
					finishedAt: new Date(now()).toISOString(),
					message: error instanceof Error ? error.message : String(error)
				});
			} catch {
				// The journal is best effort.
			}
			if (error instanceof UpdateError) throw error;
			throw new UpdateError("update-failed", error instanceof Error ? error.message : String(error), 500);
		}
	}

	return { check, status, apply, hasChecked, stateFile, logPath, updatesRoot };
}
