// @ts-check
/**
 * Local HTTP server behind the macOS panel.
 *
 * The Swift shell owns the window and the status item; this process owns the
 * data. It binds to loopback only, serves the standalone UI, and exposes a
 * small JSON API:
 *
 *   GET  /api/health                 liveness for the shell
 *   GET  /api/usage[?refresh=1]      provider snapshot
 *   GET  /api/discovery             local account presence only, no provider requests
 *   GET  /api/settings               redacted settings + login-item state
 *   POST /api/settings               whitelisted settings patch
 *   POST /api/accounts               named Keychain accounts and local snapshots
 *   POST /api/credentials            save or clear one provider key
 *   POST /api/launch-at-login        { enabled: boolean }
 *   GET  /api/update[?refresh=1]     app-only npm update check / job state
 *   POST /api/update                 { version, confirm: true }
 *
 * The server also keeps the reset-card schedule running: the panel stops
 * polling when it is closed, so a GLM reset card that is about to expire is
 * watched from here, with the same rules as the DSH host (lib/glm-auto-redeem.js).
 *
 * The API never returns credential values. Every /api request must carry
 * the per-launch bearer token (`Authorization: Bearer …`) that the Swift
 * shell receives on the DSH_DESKTOP_READY line and injects into the panel;
 * the server never serves it, so another local process or a web page cannot
 * read settings or trigger provider requests. POSTs additionally require
 * the custom X-DSH-Desktop header (which forces a CORS preflight from a web
 * page) and the panel's own Origin — a POST without one is refused, since
 * every browser sends Origin on POST and only a script trying to hide its
 * origin would leave it out — and every request must carry a loopback Host
 * header (the DNS-rebinding guard). Nothing is logged with a credential in
 * it, and the token appears in neither a URL nor a response.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { existsSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isVaultRef, desktopAccounts, applyDesktopSettings, DesktopSettingsError, loadDesktopConfig, publicDesktopConfig, saveDesktopConfig } from "./lib/config.mjs";
import { createDesktopVault, KeychainAccessError } from "./lib/keychain.mjs";
import { acceptsAccountKey, accountFamily as providerId, environmentExtras, detectLocalAccounts, EXTRA_KEY_REFS } from "../lib/providers/accounts.js";
import { readCommandCodeAuthFile } from "../lib/providers/command-code.js";
import { readOpencodeAuthJson, readOpencodeDbCredential, resolveOpencodeDbFile } from "../lib/opencode-console/store.js";
import { createCredentialResolver, environmentCredential } from "./lib/credentials.mjs";
import { createUsageCollector } from "./lib/usage.mjs";
import { createUpdateService } from "./lib/update.mjs";
import { disableLaunchAgent, enableLaunchAgent, launchAgentStatus } from "./lib/launch-agent.mjs";
import { writePrivateFileSync } from "./lib/atomic-write.mjs";
import { appExecutablePath, appInstallPath, desktopConfigPath, desktopLogPath, desktopRuntimePath, glmAutoRedeemJournalPath, serverStatePath } from "./lib/paths.mjs";
import { readRuntime } from "./lib/runtime.mjs";
import { createGlmAutoRedeem, createGlmAutoRedeemJournal, glmAutoRedeemBeforeMs } from "../lib/glm-auto-redeem.js";
import { DEEPSEEK_KNOWN_REFS, DEFAULT_GLM_API_KEY_ENV, GLM_KNOWN_REFS, KIMI_KNOWN_REFS, MINIMAX_KNOWN_REFS } from "../lib/providers.js";
import { isCredentialRefName, uniqueStrings } from "../lib/util.js";

const UI_DIR = fileURLToPath(new URL("./ui/", import.meta.url));
const PACKAGE_JSON = fileURLToPath(new URL("../package.json", import.meta.url));
const MAX_BODY_BYTES = 64 * 1024;
const MAX_CREDENTIAL_LENGTH = 16384;
const MIN_FORCED_REFRESH_INTERVAL_MS = 5000;
const STOP_TIMEOUT_MS = 2000;

/**
 * Provider rows with an editable key in Settings. The value maps a stable row
 * id to the configured credential reference so a rename in Settings keeps
 * working without a schema change here.
 */
const CREDENTIAL_PROVIDERS = {
	deepseek: (config) => config.deepseekApiKeyEnv,
	"opencode-go": (config) => config.opencodeGoApiKeyEnv,
	"opencode-console": (config) => config.opencodeConsoleApiKeyEnv,
	"command-code": (config) => config.commandCodeApiKeyEnv,
	glm: (config) => config.glmApiKeyEnv,
	kimi: (config) => config.kimiApiKeyEnv,
	minimax: (config) => config.minimaxApiKeyEnv
};

/**
 * The other credential names a vendor's reader falls back to, in its order.
 * A row reports the key the card really reads, so a machine that only carries
 * e.g. the China plan's `MINIMAX_CN_API_KEY` reads as configured, not missing.
 */
const CREDENTIAL_FALLBACK_REFS = {
	// The OpenCode GO reader accepts the legacy generic name too.
	"opencode-go": ["OPENCODE_API_KEY"],
	deepseek: DEEPSEEK_KNOWN_REFS,
	glm: GLM_KNOWN_REFS,
	kimi: KIMI_KNOWN_REFS,
	minimax: MINIMAX_KNOWN_REFS
};

// These adapter settings preserve the richer primary account features and
// existing environment / Keychain overrides behind the shared account editor.
const ACCOUNT_OPTIONS = {
	deepseek: ["deepseekEnabled"],
	"opencode-go": ["opencodeGoEnabled"],
	"opencode-console": ["opencodeConsoleEnabled"],
	"command-code": ["commandCodeEnabled"],
	glm: ["glmEnabled", "glmRegion", "bigmodel", "zai"],
	kimi: ["kimiEnabled", "kimiRegion", "cn", "intl"],
	minimax: ["minimaxEnabled", "minimaxRegion", "cn", "intl"]
};

function vendorFamily(vendor) {
	return typeof vendor === "string" ? providerId(vendor).toUpperCase().replaceAll("-", "_") : "";
}

function primaryVendor(provider, config) {
	const family = provider.toUpperCase().replaceAll("-", "_");
	const [, regionKey, cn, intl] = ACCOUNT_OPTIONS[provider];
	if (regionKey && !config[provider + "BaseUrl"]) {
		if (config[regionKey] === cn) return family + "_CN";
		if (config[regionKey] === intl) return family + "_INTL";
	}
	return family;
}

const MIME_TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".webp": "image/webp",
	".ico": "image/x-icon",
	".woff2": "font/woff2",
	".txt": "text/plain; charset=utf-8"
};

/** @param {unknown} value */
function isRecord(value) {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readVersion() {
	try {
		const parsed = JSON.parse(readFileSync(PACKAGE_JSON, "utf8"));
		return typeof parsed.version === "string" ? parsed.version : "0.0.0";
	} catch {
		return "0.0.0";
	}
}

/** Loopback-only Host header, with or without a port. */
function isLoopbackHost(hostHeader) {
	if (typeof hostHeader !== "string" || hostHeader === "") return false;
	return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(hostHeader);
}

/**
 * Origin check for a same-origin page served by this server. A GET may omit
 * Origin (a navigation, curl, the Swift shell's health poll); a POST may not:
 * browsers always send it, so a POST without one is not the panel.
 */
function isAllowedOrigin(origin, hostHeader) {
	if (origin === undefined) return true; // a GET/HEAD from curl or the shell; POST is checked before this
	if (typeof hostHeader !== "string" || hostHeader === "") return false;
	return origin === "http://" + hostHeader || origin === "https://" + hostHeader;
}

/** Loopback address for the bind host (IPv4, IPv6, or localhost name). */
function isLoopbackAddress(host) {
	return host === "127.0.0.1" || host === "::1" || host === "localhost" || host === "::ffff:127.0.0.1";
}

/**
 * Constant-time bearer check. Both sides are hashed so the comparison runs
 * over equal-length buffers and leaks neither the token nor its length.
 * @param {unknown} header
 * @param {string} token
 */
function isAuthorized(header, token) {
	if (typeof header !== "string") return false;
	const match = /^Bearer ([A-Za-z0-9\-_]+)$/.exec(header);
	if (match === null) return false;
	const given = createHash("sha256").update(match[1]).digest();
	const expected = createHash("sha256").update(token).digest();
	return timingSafeEqual(given, expected);
}

/** @param {import("node:http").ServerResponse} response */
function sendJson(response, status, value) {
	const body = JSON.stringify(value);
	response.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Content-Length": Buffer.byteLength(body),
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "no-referrer",
		// The API is for the panel's own document only.
		"Cross-Origin-Resource-Policy": "same-origin"
	});
	response.end(body);
}

/** @param {import("node:http").ServerResponse} response */
function sendText(response, status, value, contentType = "text/plain; charset=utf-8") {
	const body = String(value);
	response.writeHead(status, {
		"Content-Type": contentType,
		"Content-Length": Buffer.byteLength(body),
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
		"Cross-Origin-Resource-Policy": "same-origin"
	});
	response.end(body);
}

/**
 * 405 with the methods the route accepts, as HTTP requires.
 * @param {import("node:http").ServerResponse} response @param {string} allow
 */
function sendMethodNotAllowed(response, allow) {
	response.setHeader("Allow", allow);
	sendJson(response, 405, { error: "method-not-allowed", message: `this route answers ${allow} only` });
}

/**
 * Drop what a settings or key change really affects. A collector without
 * `invalidateChanged` (injected by tests) gets the coarse invalidation.
 * @param {ReturnType<typeof createUsageCollector>} collector
 * @param {any} previous
 */
function invalidateFor(collector, previous) {
	if (typeof collector.invalidateChanged === "function") collector.invalidateChanged(previous);
	else collector.invalidate();
}

/**
 * Read a small JSON request body. Returns an error string for the caller to
 * turn into a 4xx response; never throws on malformed input.
 * @param {import("node:http").IncomingMessage} request
 */
async function readJsonBody(request) {
	let total = 0;
	/** @type {Buffer[]} */
	const chunks = [];
	try {
		for await (const chunk of request) {
			total += chunk.length;
			if (total > MAX_BODY_BYTES) return { error: "body too large", status: 413 };
			chunks.push(chunk);
		}
	} catch {
		return { error: "cannot read request body", status: 400 };
	}
	// Decode only after joining: a multi-byte UTF-8 sequence can span chunks.
	const text = Buffer.concat(chunks, total).toString("utf8");
	if (text.trim() === "") return { value: {} };
	try {
		return { value: JSON.parse(text) };
	} catch {
		return { error: "invalid JSON", status: 400 };
	}
}

/**
 * @param {{
 *   home?: string,
 *   env?: NodeJS.ProcessEnv,
 *   readers?: Record<string, Function>,
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   port?: number,
 *   host?: string,
 *   parentPid?: number | null,
 *   uiDir?: string,
 *   version?: string,
 *   keychain?: typeof import("./lib/keychain.mjs").nativeKeychain,
 *   collector?: any,
 *   update?: any,
 *   autoRedeem?: any,
 *   appPath?: string,
 *   onConfigChange?: (config: any) => void,
 *   token?: string
 * }} [options]
 */
export function createDesktopServer(options = {}) {
	const home = options.home;
	const env = options.env ?? process.env;
	const uiDir = resolve(options.uiDir ?? UI_DIR);
	const version = options.version ?? readVersion();
	const host = "127.0.0.1";
	// Per-launch bearer token for the API. The Swift shell reads it from the
	// DSH_DESKTOP_READY line and injects it into the panel; it is never served.
	const token = typeof options.token === "string" && options.token.length >= 16
		? options.token
		: randomBytes(32).toString("base64url");
	const now = options.now ?? Date.now;
	const runtime = readRuntime({ home, env });
	const appPath = options.appPath ?? runtime?.appPath ?? appInstallPath({ home });
	const startedAt = Date.now();

	const { load, saveCredential } = createDesktopVault({ home, env }, options.keychain);

	/**
	 * Presence and source of each editable key, never its value. "override"
	 * means a legacy key in desktop.json; "keychain" is a migrated key; "env" means it comes from the
	 * process environment. A vendor with several documented names reports the
	 * one that answers, in the same order its reader tries them.
	 * @param {ReturnType<typeof load>["config"]} config
	 */
	function credentialStatuses(config, hidden = new Set()) {
		const resolver = createCredentialResolver({ env, overrides: config.credentials });
		/** @type {Record<string, { ref: string, configured: boolean, source: string | null }>} */
		const credentials = {};
		for (const [provider, refFor] of Object.entries(CREDENTIAL_PROVIDERS)) {
			const configured = refFor(config);
			const valid = isCredentialRefName(configured);
			// GLM's placeholder is not an explicit override. Match readGlm and
			// the auto-redeemer so edits target the actual credential in use.
			const preferred = provider === "glm" && configured === DEFAULT_GLM_API_KEY_ENV ? [] : [configured];
			const refs = valid
				? uniqueStrings([...preferred, ...(CREDENTIAL_FALLBACK_REFS[provider] ?? [])]).filter(isCredentialRefName)
				: [];
			const described = refs.length > 0 ? resolver.describe(refs) : { configured: false, ref: null, source: null };
			// A newly exported primary key must not create another active
			// account for a vendor the user already manages via named rows.
			const preference = config.environmentAccounts[provider];
			const named = config.extraAccounts.accounts.some(row => providerId(row.vendor) === provider);
			if (described.source === "env" && (preference === false ||
				(named && !preference && !config.accountAliases[provider]))) {
				hidden.add(provider);
				credentials[provider] = { ref: configured, configured: false, source: null };
				continue;
			}
			credentials[provider] = {
				// The name that answers, or the configured one when none does.
				ref: described.configured === true ? described.ref : (valid ? configured : ""),
				configured: described.configured === true,
				source: config.keychainId && described.source === "override" ? "keychain" : described.configured === true ? described.source ?? null : null
			};
		}
		return credentials;
	}

	// Resolve only the documented key names for the selected vendor. Never
	// accept a browser-provided variable or return its value to the web view.
	function environmentKey(ref) {
		return environmentCredential(env, ref);
	}

	function localRef(vendor) {
		return Object.hasOwn(EXTRA_KEY_REFS, vendor) ? EXTRA_KEY_REFS[vendor].find(ref => {
			const value = environmentKey(ref);
			return value && acceptsAccountKey(vendor, value);
		}) : undefined;
	}

	function usageConfig() {
		const config = load().config;
		const hidden = new Set();
		credentialStatuses(config, hidden);
		for (const id of hidden) config[ACCOUNT_OPTIONS[id][0]] = false;
		return config;
	}

	// Standard primary variables are already live through the built-in
	// adapters. Link only additional references, never copy a secret or
	// accept snapshot switches from the environment.
	function linkEnvironmentAccounts() {
		const candidates = Object.keys(EXTRA_KEY_REFS).flatMap(vendor => {
			const ref = localRef(vendor);
			return ref ? [{ vendor, ref, alias: "", enabled: true }] : [];
		});
		candidates.push(...environmentExtras(env).accounts);
		if (!candidates.length) return;
		const disk = loadDesktopConfig({ home, env });
		if (disk.error || disk.warnings.length) return;
		const original = disk.exists ? readFileSync(disk.file, "utf8") : null;
		const { config } = disk;
		const extra = config.extraAccounts;
		const occupied = new Set(extra.accounts.map(row => providerId(row.vendor)));
		// Freeze existing families before adding anything. A first launch can
		// link every distinct official region, but later launches cannot add
		// siblings to an already configured (even disabled) family.
		const linked = new Set();
		const before = extra.accounts.length;
		let statuses;
		for (const row of candidates) {
			if (extra.accounts.length >= 16) break;
			const id = providerId(row.vendor);
			const slot = Object.hasOwn(EXTRA_KEY_REFS, row.vendor) ? row.vendor : id;
			const key = environmentKey(row.ref);
			if (occupied.has(id) || linked.has(slot) || extra.accounts.some(existing => existing.ref === row.ref)
				|| config.environmentAccounts[id] === false || isVaultRef(row.ref) || !key || !acceptsAccountKey(row.vendor, key)) continue;
			if (Object.hasOwn(ACCOUNT_OPTIONS, id)) {
				const [flag] = ACCOUNT_OPTIONS[id];
				if (!config[flag] || config.accountAliases[id]) continue;
				if (id === "command-code" && readCommandCodeAuthFile(config.commandCodeAuthFile ||
					resolve(home ?? homedir(), ".commandcode/auth.json"))?.key?.trim()) continue;
				statuses ??= credentialStatuses(load().config);
				if (statuses[id].configured) continue;
			}
			extra.accounts.push(row);
			linked.add(slot);
		}
		if (before === extra.accounts.length) return;
		// Preserve unrelated and future settings verbatim in the document.
		// Never serialize the hydrated Keychain configuration.
		// Unlocking Keychain may have taken time. Do not overwrite a newer edit.
		if (original === null ? existsSync(disk.file) : readFileSync(disk.file, "utf8") !== original) return;
		const raw = original === null ? {} : JSON.parse(original);
		if (!isRecord(raw)) return;
		raw.extraAccounts = desktopAccounts(extra);
		writePrivateFileSync(disk.file, JSON.stringify(raw, null, 2) + "\n");
	}

	async function discoverLocal() {
		const userHome = home ?? homedir();
		const config = load().config;
		const directory = resolve(env.XDG_DATA_HOME?.trim() || resolve(userHome, ".local/share"), "opencode");
		const auth = config.opencodeConsoleAuthFile || resolve(directory, "auth.json");
		const db = config.opencodeConsoleDbFile || (home ? resolve(directory, "opencode.db") : resolveOpencodeDbFile("", directory));
		const command = config.commandCodeAuthFile || resolve(userHome, ".commandcode/auth.json");
		const [snapshots, consoleLogin] = await Promise.all([
			detectLocalAccounts(env, userHome),
			readOpencodeAuthJson(auth) || readOpencodeDbCredential(db).catch(() => null)
		]);
		return {
			codex: snapshots.codex === true, claude: snapshots.claude === true,
			commandCode: Boolean(readCommandCodeAuthFile(command)?.key?.trim()),
			opencode: Boolean(consoleLogin),
			vendors: Object.keys(EXTRA_KEY_REFS).filter(vendor => localRef(vendor) && config.environmentAccounts[providerId(vendor)] !== false)
		};
	}

	const collector = options.collector ?? createUsageCollector({
		env,
		getConfig: usageConfig,
		environmentKey,
		readers: options.readers,
		fetchImpl: options.fetchImpl,
		now: options.now,
		createResolver: options.createResolver
	});
	const update = options.update ?? createUpdateService({
		home,
		env,
		version,
		appPath,
		runtime,
		fetchImpl: options.fetchImpl,
		now: options.now
	});
	// Server output reaches desktop.log through the shell's stderr pipe.
	const note = (message) => {
		try {
			console.error("[desktop] " + message);
		} catch {
			// stderr may be closed by launchd
		}
	};
	// The reset-card schedule. It reads GLM through the same collector and
	// credential resolver as the panel, so a card is only ever spent on the
	// account whose quota the panel is showing.
	const autoRedeem = options.autoRedeem ?? createGlmAutoRedeem({
		getConfig: () => {
			const config = loadDesktopConfig({ home, env }).config;
			const lead = glmAutoRedeemBeforeMs(config.glmResetAutoUseBefore);
			return {
				enabled: config.glmResetAutoUse === true,
				glmEnabled: config.glmEnabled === true,
				beforeMs: lead.ms,
				beforeKey: lead.key
			};
		},
		readSnapshot: (force) => (typeof collector.read === "function" ? collector.read("glm", force === true) : Promise.resolve(null)),
		// What the panel's own polling left in the cache; it costs no request.
		peek: () => (typeof collector.peek === "function" ? collector.peek("glm") : null),
		resolveToken: async () => {
			const config = load().config;
			// The same order as the quota read (readGlm): the schema default is a
			// placeholder, so a configured ref leads only when it is a real choice.
			// Cards are then spent on the account whose quota the panel shows.
			const refs = uniqueStrings([
				...(config.glmApiKeyEnv !== DEFAULT_GLM_API_KEY_ENV ? [config.glmApiKeyEnv] : []),
				...GLM_KNOWN_REFS
			]).filter(isCredentialRefName);
			return createCredentialResolver({ env, overrides: config.credentials })(refs);
		},
		journal: createGlmAutoRedeemJournal(glmAutoRedeemJournalPath({ home, env }), (message) => note("reset-card auto-use: " + message)),
		logger: { info: note, warn: note },
		fetchImpl: options.fetchImpl,
		now: options.now
	});

	/** @type {import("node:http").Server | null} */
	let server = null;
	/** @type {number | null} */
	let listenerPort = null;
	/** Open sockets, so stop() can close the ones Node would keep alive. */
	const sockets = new Set();
	/** Timestamp of the last forced usage refresh (throttled). */
	let lastForcedRefreshAt = 0;

	function loginState() {
		const status = launchAgentStatus({ home, appPath });
		return {
			enabled: status.enabled,
			label: "com.dsh.provider-usage.desktop",
			path: status.path,
			appPath: status.appPath,
			appInstalled: status.appInstalled,
			executableExists: status.executableExists
		};
	}

	function settingsPayload() {
		const state = load();
		return {
			config: publicDesktopConfig(state.config),
			credentials: credentialStatuses(state.config),
			file: state.file,
			exists: state.exists,
			error: state.error,
			// Hand-edited values the schema refused (see config.mjs).
			warnings: state.warnings ?? [],
			launchAtLogin: loginState(),
			app: {
				version,
				installed: existsSync(appPath),
				path: appPath,
				configPath: desktopConfigPath({ home, env }),
				logPath: desktopLogPath({ home, env }),
				runtimePath: desktopRuntimePath({ home, env }),
				nodePath: runtime?.nodePath ?? process.execPath,
				nodeKind: runtime?.nodeKind ?? (process.versions.electron ? "electron" : "node"),
				bundleVersion: runtime?.version ?? null,
				serverPid: process.pid,
				node: process.version,
				platform: process.platform
			}
		};
	}

	function setLaunchAtLogin(enabled) {
		if (enabled) {
			if (!existsSync(appPath) || !existsSync(appExecutablePath(appPath))) {
				return {
					status: 409,
					body: {
						error: "app-not-installed",
						message: "Install the menu-bar app first, then turn on launch at login.",
						appPath
					}
				};
			}
			enableLaunchAgent({ home, appPath, logPath: desktopLogPath({ home, env }) });
		} else {
			disableLaunchAgent({ home });
		}
		return { status: 200, body: { launchAtLogin: loginState() } };
	}

	function serveStatic(request, response, pathname) {
		let relativePath;
		try {
			relativePath = decodeURIComponent(pathname);
		} catch {
			sendText(response, 400, "bad path");
			return;
		}
		if (relativePath === "/" || relativePath === "") relativePath = "/index.html";
		// No dotfiles, no traversal, no query strings here (URL parsing did that).
		if (relativePath.includes("\0") || relativePath.split("/").some((part) => part === ".." || part.startsWith("."))) {
			sendText(response, 404, "not found");
			return;
		}
		const filePath = resolve(uiDir, "." + normalize(relativePath));
		if (filePath !== uiDir && !filePath.startsWith(uiDir + sep)) {
			sendText(response, 404, "not found");
			return;
		}
		let stat;
		try {
			stat = statSync(filePath);
		} catch {
			sendText(response, 404, "not found");
			return;
		}
		if (!stat.isFile()) {
			sendText(response, 404, "not found");
			return;
		}
		let body;
		try {
			body = readFileSync(filePath);
		} catch {
			sendText(response, 500, "cannot read file");
			return;
		}
		const type = MIME_TYPES[extname(filePath).toLowerCase()] ?? "application/octet-stream";
		response.writeHead(200, {
			"Content-Type": type,
			"Content-Length": body.length,
			"Cache-Control": "no-cache",
			"X-Content-Type-Options": "nosniff",
			"Referrer-Policy": "no-referrer",
			// Another site's page must not keep a window handle on the panel,
			// and the panel's files are for the panel only.
			"Cross-Origin-Opener-Policy": "same-origin",
			"Cross-Origin-Resource-Policy": "same-origin",
			// The panel is local-only; keep it out of frames and away from
			// network APIs it does not need.
			"Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
			"X-Frame-Options": "DENY"
		});
		if (request.method === "HEAD") response.end();
		else response.end(body);
	}

	/** @param {import("node:http").IncomingMessage} request @param {import("node:http").ServerResponse} response */
	async function handle(request, response) {
		if (!isLoopbackHost(request.headers.host)) {
			sendJson(response, 403, { error: "forbidden-host" });
			return;
		}
		const method = request.method;
		if (method !== "GET" && method !== "HEAD" && method !== "POST") {
			sendMethodNotAllowed(response, "GET, HEAD, POST");
			return;
		}
		if (method === "POST" && request.headers.origin === undefined) {
			sendJson(response, 403, { error: "forbidden-origin", message: "POST requests must carry the panel's Origin header." });
			return;
		}
		if (!isAllowedOrigin(request.headers.origin, request.headers.host)) {
			sendJson(response, 403, { error: "forbidden-origin" });
			return;
		}

		/** @type {URL} */
		let url;
		try {
			url = new URL(request.url ?? "/", "http://" + (request.headers.host ?? "127.0.0.1"));
		} catch {
			sendJson(response, 400, { error: "bad-url" });
			return;
		}
		const pathname = url.pathname;
		const isApi = pathname.startsWith("/api/");

		if (isApi && !isAuthorized(request.headers.authorization, token)) {
		response.setHeader("WWW-Authenticate", "Bearer");
		sendJson(response, 401, { error: "unauthorized", message: "The panel request is missing its per-launch token." });
		return;
		}

		const postGuard = () => {
			if (request.headers["x-dsh-desktop"] !== "1") {
				sendJson(response, 403, { error: "missing-desktop-header" });
				return false;
			}
			return true;
		};

		if (pathname === "/api/health") {
			if (method !== "GET" && method !== "HEAD") {
				sendMethodNotAllowed(response, "GET, HEAD");
				return;
			}
			sendJson(response, 200, {
				ok: true,
				service: "dsh-provider-usage-desktop",
				version,
				pid: process.pid,
				port: listenerPort,
				uptimeMs: Date.now() - startedAt,
				platform: process.platform
			});
			return;
		}

		if (pathname === "/api/discovery") {
			if (method !== "GET") return sendMethodNotAllowed(response, "GET");
			sendJson(response, 200, await discoverLocal());
			return;
		}

		if (pathname === "/api/settings") {
			if (request.method === "GET") {
				sendJson(response, 200, settingsPayload());
				return;
			}
			// HEAD reaches here too: answer instead of leaving the request hanging.
			if (method !== "POST") {
				sendMethodNotAllowed(response, "GET, HEAD, POST");
				return;
			}
			if (!postGuard()) return;
			const body = await readJsonBody(request);
			if (body.error !== undefined) {
				sendJson(response, body.status ?? 400, { error: body.error });
				return;
			}
			if (!isRecord(body.value)) {
				sendJson(response, 400, { error: "settings-must-be-an-object" });
				return;
			}
			const previous = load().config;
			try {
				// Read the unhydrated document: previous also holds Keychain values.
				const next = applyDesktopSettings(loadDesktopConfig({ home, env }).config, body.value);
				if (next.glmRegion !== previous.glmRegion || next.glmBaseUrl !== previous.glmBaseUrl) next.glmResetAutoUse = false;
				saveDesktopConfig(next, { home, env });
				// Only providers whose identity changed lose their numbers;
				// a language or cadence change keeps every card as it is.
				invalidateFor(collector, previous);
				// A changed switch or lead must reach the schedule before its next
				// quiet check, not a minute later.
				autoRedeem.invalidateConfig?.();
				if (typeof options.onConfigChange === "function") options.onConfigChange(next);
				sendJson(response, 200, settingsPayload());
			} catch (error) {
				if (error instanceof DesktopSettingsError) {
					// The field and its rule, so the settings page can mark it.
					sendJson(response, 400, { error: error.code, field: error.field, message: error.message });
					return;
				}
				sendJson(response, 500, { error: "cannot-save-settings", message: error instanceof Error ? error.message : String(error) });
			}
			return;
		}

		if (pathname === "/api/accounts") {
			if (method !== "POST") return sendMethodNotAllowed(response, "POST");
			if (!postGuard()) return;
			const body = await readJsonBody(request);
			if (body.error !== undefined) return sendJson(response, body.status ?? 400, { error: body.error });
			let edit = body.value;
			const invalid = () => sendJson(response, 400, { error: "invalid-account" });
			if (!isRecord(edit)) return invalid();
			if (edit.action === "import") {
				if (typeof edit.vendor !== "string") return invalid();
				const ref = localRef(edit.vendor);
				const value = ref && environmentKey(ref);
				if (!value) return invalid();
				edit = { action: "add", vendor: edit.vendor, alias: "", enabled: true, value };
			}
			const disk = loadDesktopConfig({ home, env });
			if (disk.error) return sendJson(response, 409, { error: "repair-settings" });
			const extra = disk.config.extraAccounts;
			const environmentAccounts = { ...disk.config.environmentAccounts };
			let writeKey;
			if (edit.action === "snapshots") {
				if (typeof edit.codex !== "boolean" || typeof edit.claude !== "boolean") return invalid();
				extra.codex = edit.codex;
				extra.claude = edit.claude;
			} else {
				const index = extra.accounts.findIndex(row => row.ref === edit.ref);
				const existing = extra.accounts[index];
				if (edit.action === "delete") {
					if (!existing) return invalid();
					extra.accounts.splice(index, 1);
					const id = providerId(existing.vendor);
					if (environmentAccounts[id] !== true) environmentAccounts[id] = false;
					if (isVaultRef(existing.ref)) writeKey = { ref: existing.ref, value: "" };
				} else {
					const add = edit.action === "add";
					if (add ? edit.ref !== undefined : edit.action !== "edit" || !existing || vendorFamily(existing.vendor) !== vendorFamily(edit.vendor)) return invalid();
					if (typeof edit.vendor !== "string" || typeof edit.alias !== "string" || typeof edit.enabled !== "boolean") return invalid();
					if (typeof edit.value !== "string" || edit.value.length > MAX_CREDENTIAL_LENGTH || /[\x00-\x1f\x7f]/.test(edit.value)) return invalid();
					const value = edit.value.trim();
					if (value ? !acceptsAccountKey(edit.vendor, value) : add) return invalid();
					const moving = existing && existing.vendor !== edit.vendor;
					const primary = providerId(edit.vendor);
					const status = Object.hasOwn(ACCOUNT_OPTIONS, primary) && credentialStatuses(load().config)[primary];
					if (status?.source === "env") environmentAccounts[primary] = true;
					if (Object.hasOwn(ACCOUNT_OPTIONS, primary) && primaryVendor(primary, disk.config) === edit.vendor
						&& (disk.config.accountAliases[primary] || "") === edit.alias && status.configured
						&& (add || moving || existing.alias !== edit.alias)) return invalid();
					const ref = existing && (!value || isVaultRef(existing.ref)) ? existing.ref : "DSH_QUOTA_" + edit.vendor + "_KEY_" + randomBytes(16).toString("hex").toUpperCase();
					const row = { vendor: edit.vendor, alias: edit.alias, enabled: edit.enabled, ref };
					if (add) extra.accounts.push(row);
					else extra.accounts[index] = row;
					if (value) writeKey = { ref, value };
				}
			}
			let next;
			try { next = desktopAccounts(extra); }
			catch { return invalid(); }
			try {
				// Keychain verification and metadata persistence share one rollback
				// boundary. The generic settings endpoint cannot change references.
				if (writeKey) saveCredential(writeKey.ref, writeKey.value, next, { environmentAccounts });
				else saveDesktopConfig({ ...disk.config, environmentAccounts, extraAccounts: next }, { home, env });
				sendJson(response, 200, { extraAccounts: next });
			} catch {
				sendJson(response, 500, { error: "cannot-save-account" });
			}
			return;
		}

		if (pathname === "/api/credentials") {
			// HEAD reaches here too: answer instead of leaving the request hanging.
			if (method !== "POST") {
				sendMethodNotAllowed(response, "GET, HEAD, POST");
				return;
			}
			if (!postGuard()) return;
			const body = await readJsonBody(request);
			if (body.error !== undefined) {
				sendJson(response, body.status ?? 400, { error: body.error });
				return;
			}
			if (!isRecord(body.value)) {
				sendJson(response, 400, { error: "credential-must-be-an-object" });
				return;
			}
			const provider = typeof body.value.provider === "string" ? body.value.provider : "";
			if (!Object.prototype.hasOwnProperty.call(CREDENTIAL_PROVIDERS, provider)) {
				sendJson(response, 400, { error: "unknown-credential-provider" });
				return;
			}
			if (typeof body.value.value !== "string") {
				sendJson(response, 400, { error: "credential-must-be-a-string" });
				return;
			}
			// An empty value clears the saved key. Reject control characters so a
			// pasted header block cannot smuggle newlines into the JSON file.
			const value = body.value.value.trim();
			if (value.length > MAX_CREDENTIAL_LENGTH || /[\u0000-\u001f\u007f]/.test(value)) {
				sendJson(response, 400, { error: "invalid-credential" });
				return;
			}
			const current = load().config;
			const edit = body.value;
			const status = credentialStatuses(current)[provider];
			const managed = edit.action !== undefined;
			const ref = managed && status.configured ? status.ref : CREDENTIAL_PROVIDERS[provider](current);
			let patch;
			if (managed) {
				const [flag, regionKey, cn, intl] = ACCOUNT_OPTIONS[provider];
				const invalid = () => sendJson(response, 400, { error: "invalid-account" });
				if (typeof edit.alias !== "string" || !/^(?:[A-Z0-9][A-Z0-9_]{0,31})?$/.test(edit.alias)
					|| typeof edit.enabled !== "boolean" || !["add", "edit", "delete"].includes(edit.action)) return invalid();
				if (edit.action === "add" && (status.configured || !value)) return invalid();
				if (edit.action === "delete" && (value || !["override", "keychain"].includes(status.source))) return invalid();
				const accountAliases = { ...current.accountAliases, [provider]: edit.action === "delete" ? "" : edit.alias };
				patch = { accountAliases, [flag]: edit.enabled };
				if (edit.action === "delete" || status.source === "env") {
					patch.environmentAccounts = { ...current.environmentAccounts, [provider]: edit.action !== "delete" };
				}
				const before = primaryVendor(provider, current);
				if (edit.vendor !== undefined && vendorFamily(edit.vendor) !== vendorFamily(before)) return invalid();
				if (edit.region !== undefined && (!regionKey || !["CN", "INTL"].includes(edit.region))) return invalid();
				if (edit.action === "add" && regionKey && !edit.region) return invalid();
				if (edit.region) {
					if (edit.action === "delete" || edit.vendor !== vendorFamily(before) + "_" + edit.region) return invalid();
					patch[regionKey] = edit.region === "CN" ? cn : intl;
					// An explicit base URL overrides a region. Drop it only when
					// the user selects an official host, never on a rename.
					patch[provider + "BaseUrl"] = "";
				}
				const after = primaryVendor(provider, { ...current, ...patch });
				if (edit.vendor !== undefined && edit.vendor !== after) return invalid();
				if (edit.action !== "delete" && (edit.action === "add" || before !== after || edit.alias !== (current.accountAliases[provider] || ""))
					&& current.extraAccounts.accounts.some(row => row.vendor === after && row.alias === edit.alias)) return invalid();
				// Never carry an automatic spend authorization to another key or host.
				if (provider === "glm" && (value || edit.action === "delete" || before !== after)) patch.glmResetAutoUse = false;
			}
			if (!isCredentialRefName(ref)) {
				sendJson(response, 400, { error: "invalid-credential-ref" });
				return;
			}
			try {
				if (managed && edit.action === "edit" && !value) {
					const disk = loadDesktopConfig({ home, env });
					if (disk.error) return sendJson(response, 409, { error: "repair-settings" });
					saveDesktopConfig({ ...disk.config, ...patch }, { home, env });
				} else {
					saveCredential(ref, value, undefined, patch);
				}
				const config = load().config;
				invalidateFor(collector, current);
				autoRedeem.invalidateConfig?.();
				sendJson(response, 200, { credentials: credentialStatuses(config), ...(managed ? { config: publicDesktopConfig(config) } : {}) });
			} catch (error) {
				sendJson(response, 500, {
					error: "cannot-save-credential",
					message: "Could not save credentials. Check macOS Keychain access and desktop.json."
				});
			}
			return;
		}

		if (pathname === "/api/launch-at-login") {
			// HEAD reaches here too: answer instead of leaving the request hanging.
			if (method !== "POST") {
				sendMethodNotAllowed(response, "GET, HEAD, POST");
				return;
			}
			if (!postGuard()) return;
			const body = await readJsonBody(request);
			if (body.error !== undefined) {
				sendJson(response, body.status ?? 400, { error: body.error });
				return;
			}
			const enabled = isRecord(body.value) ? body.value.enabled : undefined;
			if (typeof enabled !== "boolean") {
				sendJson(response, 400, { error: "enabled-must-be-a-boolean" });
				return;
			}
			try {
				const result = setLaunchAtLogin(enabled);
				sendJson(response, result.status, result.body);
			} catch (error) {
				sendJson(response, 500, { error: "cannot-update-login-item", message: error instanceof Error ? error.message : String(error) });
			}
			return;
		}

		if (pathname === "/api/usage") {
			if (method !== "GET") {
				sendMethodNotAllowed(response, "GET");
				return;
			}
			let force = url.searchParams.get("refresh") === "1" || url.searchParams.get("force") === "1";
			// A forced refresh hits every provider; repeated clicks (or a page that
			// retries on error) must not turn into a request storm against them.
			if (force && now() - lastForcedRefreshAt < MIN_FORCED_REFRESH_INTERVAL_MS) force = false;
			else if (force) lastForcedRefreshAt = now();
			try {
				const result = await collector.collect(force);
				// The reset-card view is attached per response, so it reports a
				// card spent since the last poll without a fresh quota read.
				sendJson(response, 200, typeof autoRedeem.decorateUsage === "function" ? autoRedeem.decorateUsage(result) : result);
			} catch (error) {
				sendJson(response, 500, {
					error: "usage-read-failed",
					message: error instanceof Error ? error.message : String(error),
					providers: []
				});
			}
			return;
		}

		if (pathname === "/api/update") {
			if (method === "GET") {
				const force = url.searchParams.get("refresh") === "1";
				// A panel that stays open for days still learns about a release:
				// the check repeats once its cache is older than the interval.
				if (force || !update.hasChecked() || update.isStale?.() === true) await update.check(force);
				sendJson(response, 200, update.status());
				return;
			}
			// HEAD reaches here too: answer instead of leaving the request hanging.
			if (method !== "POST") {
				sendMethodNotAllowed(response, "GET, HEAD, POST");
				return;
			}
			if (!postGuard()) return;
			const body = await readJsonBody(request);
			if (body.error !== undefined) {
				sendJson(response, body.status ?? 400, { error: body.error });
				return;
			}
			if (!isRecord(body.value) || typeof body.value.version !== "string" || body.value.confirm !== true) {
				sendJson(response, 400, { error: "update-confirm-required", message: "The update request needs a version and explicit confirmation." });
				return;
			}
			try {
				const result = await update.apply(body.value.version);
				sendJson(response, 202, result);
			} catch (error) {
				const status = Number.isInteger(error?.status) ? error.status : 500;
				const code = typeof error?.code === "string" ? error.code : "update-failed";
				const details = isRecord(error?.details) ? error.details : {};
				sendJson(response, status, {
					error: code,
					message: error instanceof Error ? error.message : String(error),
					...details
				});
			}
			return;
		}

		if (isApi) {
			sendJson(response, 404, { error: "not-found" });
			return;
		}
		if (method === "POST") {
			sendJson(response, 404, { error: "not-found" });
			return;
		}
		serveStatic(request, response, pathname);
	}

	server = createServer((request, response) => {
		handle(request, response).catch((error) => {
			// Never leak a stack to the panel; the log line is enough to debug.
			try {
				console.error("[desktop] request failed:", error instanceof Error ? error.message : error);
			} catch {
				// stderr may be closed by launchd
			}
			if (!response.headersSent) {
				if (error instanceof KeychainAccessError) {
					sendJson(response, 503, { error: "keychain-unavailable", message: error.message });
				} else {
					sendJson(response, 500, { error: "internal-error" });
				}
			} else {
				response.destroy();
			}
		});
	});
	server.on("connection", (socket) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
	});

	/**
	 * The running server's own record for the CLI and the update runner
	 * (pid, port, version, start time — never the token). Best effort: a
	 * read-only home only loses the diagnostics.
	 * @param {number | null} port
	 */
	function writeServerState(port) {
		try {
			writePrivateFileSync(serverStatePath({ home, env }), `${JSON.stringify({
				pid: process.pid,
				port: port ?? 0,
				version,
				appPath,
				startedAt: new Date(startedAt).toISOString()
			}, null, 2)}\n`);
		} catch (error) {
			note("could not write the server state file: " + (error instanceof Error ? error.message : String(error)));
		}
	}

	/** Remove the record on a clean stop; a killed server leaves it, and readers check the pid. */
	function removeServerState() {
		const file = serverStatePath({ home, env });
		try {
			if (JSON.parse(readFileSync(file, "utf8"))?.pid === process.pid) rmSync(file, { force: true });
		} catch {
			// No record, or not ours: nothing to do.
		}
	}

	/**
	 * @param {{ port?: number, host?: string }} [startOptions]
	 */
	function start(startOptions = {}) {
		const port = startOptions.port ?? options.port ?? 0;
		const bindHost = startOptions.host ?? options.host ?? host;
		return new Promise((resolvePromise, rejectPromise) => {
			if (server === null) {
				rejectPromise(new Error("server is closed"));
				return;
			}
			const onError = (error) => {
				server?.off("listening", onListening);
				rejectPromise(error);
			};
			const onListening = () => {
				server?.off("error", onError);
				const address = server?.address();
				listenerPort = address !== null && typeof address === "object" ? address.port : null;
				writeServerState(listenerPort);
				try { linkEnvironmentAccounts(); }
				catch { note("Could not link environment accounts. Existing settings have been kept."); }
				// The panel stops polling when it is closed; the reset-card
				// schedule runs for as long as the server does.
				autoRedeem.start?.();
				resolvePromise({ port: listenerPort, host: bindHost });
			};
			server.once("error", onError);
			server.once("listening", onListening);
			server.listen(port, bindHost);
		});
	}

	function stop() {
		autoRedeem.stop?.();
		removeServerState();
		return new Promise((resolvePromise) => {
			if (server === null || !server.listening) {
				resolvePromise();
				return;
			}
			let finished = false;
			const done = () => {
				if (finished) return;
				finished = true;
				resolvePromise();
			};
			// Never hang on a stuck socket: resolve once every connection is gone
			// or after STOP_TIMEOUT_MS, whichever comes first.
			const timer = setTimeout(done, STOP_TIMEOUT_MS);
			server.close(() => {
				clearTimeout(timer);
				done();
			});
			// close() waits for keep-alive sockets; the panel has one idle one.
			server.closeIdleConnections?.();
			server.closeAllConnections?.();
			// Node < 18.2 has neither helper: destroy the tracked sockets ourselves.
			for (const socket of sockets) socket.destroy();
		});
	}

	function url() {
		return listenerPort === null ? null : "http://127.0.0.1:" + listenerPort;
	}

	return { server, start, stop, url, token, collector, update, autoRedeem, settingsPayload, loginState };
}

/**
 * Start the server and keep it alive until SIGINT/SIGTERM or the parent exits.
 * @param {string[]} [argv]
 */
export async function main(argv = process.argv.slice(2)) {
	let port = 0;
	let parentPid = null;
	let host = "127.0.0.1";
	for (let index = 0; index < argv.length; index += 1) {
		const argument = argv[index];
		if (argument === "--port") port = Number(argv[++index]);
		else if (argument === "--host") host = String(argv[++index]);
		else if (argument === "--parent-pid") parentPid = Number(argv[++index]);
	}
	if (!Number.isInteger(port) || port < 0 || port > 65535) {
		console.error("[desktop] invalid --port");
		process.exitCode = 2;
		return;
	}
	if (parentPid !== null && (!Number.isInteger(parentPid) || parentPid <= 0)) parentPid = null;

	const instance = createDesktopServer({ port, host, parentPid });
	let stopping = false;
	const shutdown = async (signal) => {
		if (stopping) return;
		stopping = true;
		try {
			await instance.stop();
		} finally {
			process.exit(0);
		}
	};
	process.on("SIGINT", () => { void shutdown("SIGINT"); });
	process.on("SIGTERM", () => { void shutdown("SIGTERM"); });

	let watchdog = null;
	if (parentPid !== null) {
		watchdog = setInterval(() => {
			try {
				process.kill(parentPid, 0);
			} catch {
				void shutdown("SIGTERM");
			}
		}, 2000);
		watchdog.unref();
	}

	try {
		const address = await instance.start();
		// One machine-readable line for the Swift shell, followed by a human one
		// in the log. Swift polls /api/health anyway, so neither is required.
		if (!isLoopbackAddress(address.host)) {
			console.error("[desktop] WARNING: listening on " + address.host + " (non-loopback); the token-protected API is reachable from the network");
		}
		// The token rides only on this line: the Swift shell reads it from the pipe.
		console.log("DSH_DESKTOP_READY " + JSON.stringify({ port: address.port, pid: process.pid, version: readVersion(), token: instance.token }));
		console.log("[desktop] listening on " + instance.url());
	} catch (error) {
		console.error("[desktop] cannot listen:", error instanceof Error ? error.message : error);
		process.exitCode = 1;
		if (watchdog !== null) clearInterval(watchdog);
	}
}

/** A path as the filesystem spells it, for comparing two names of one file. */
function realPath(file) {
	try {
		return realpathSync.native(file);
	} catch {
		return resolve(file);
	}
}

// The entry module always has its real path, while `process.argv[1]` keeps the
// symlinks it was launched with. A launch through a symlinked directory (/tmp,
// a linked home) used to fail this comparison and exit 0 without a word.
const invokedDirectly = process.argv[1] !== undefined && realPath(fileURLToPath(import.meta.url)) === realPath(resolve(process.argv[1]));
if (invokedDirectly) {
	void main();
}
