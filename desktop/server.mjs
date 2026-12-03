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
 *   GET  /api/settings               redacted settings + login-item state
 *   POST /api/settings               whitelisted settings patch
 *   POST /api/launch-at-login        { enabled: boolean }
 *
 * The API never returns credential values. POSTs require the custom
 * X-DSH-Desktop header (which forces a CORS preflight from a web page) and a
 * loopback Origin, and every request must carry a loopback Host header.
 */

import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { applyDesktopSettings, loadDesktopConfig, publicDesktopConfig, saveDesktopConfig } from "./lib/config.mjs";
import { createUsageCollector } from "./lib/usage.mjs";
import { disableLaunchAgent, enableLaunchAgent, launchAgentStatus } from "./lib/launch-agent.mjs";
import { appExecutablePath, appInstallPath, desktopConfigPath, desktopLogPath } from "./lib/paths.mjs";
import { readRuntime } from "./lib/runtime.mjs";

const UI_DIR = fileURLToPath(new URL("./ui/", import.meta.url));
const PACKAGE_JSON = fileURLToPath(new URL("../package.json", import.meta.url));
const MAX_BODY_BYTES = 64 * 1024;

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

/** Origin check for a same-origin page served by this server. */
function isAllowedOrigin(origin, hostHeader) {
	if (origin === undefined) return true; // curl / native callers
	if (typeof hostHeader !== "string" || hostHeader === "") return false;
	return origin === "http://" + hostHeader || origin === "https://" + hostHeader;
}

/** @param {import("node:http").ServerResponse} response */
function sendJson(response, status, value) {
	const body = JSON.stringify(value);
	response.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Content-Length": Buffer.byteLength(body),
		"Cache-Control": "no-store",
		"X-Content-Type-Options": "nosniff",
		"Referrer-Policy": "no-referrer"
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
		"X-Content-Type-Options": "nosniff"
	});
	response.end(body);
}

/**
 * Read a small JSON request body. Returns an error string for the caller to
 * turn into a 4xx response; never throws on malformed input.
 * @param {import("node:http").IncomingMessage} request
 */
async function readJsonBody(request) {
	let total = 0;
	let text = "";
	try {
		for await (const chunk of request) {
			total += chunk.length;
			if (total > MAX_BODY_BYTES) return { error: "body too large", status: 413 };
			text += chunk;
		}
	} catch {
		return { error: "cannot read request body", status: 400 };
	}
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
 *   collector?: any,
 *   appPath?: string,
 *   onConfigChange?: (config: any) => void
 * }} [options]
 */
export function createDesktopServer(options = {}) {
	const home = options.home;
	const env = options.env ?? process.env;
	const uiDir = resolve(options.uiDir ?? UI_DIR);
	const version = options.version ?? readVersion();
	const host = "127.0.0.1";
	const runtime = readRuntime({ home, env });
	const appPath = options.appPath ?? runtime?.appPath ?? appInstallPath({ home });
	const startedAt = Date.now();

	const load = () => loadDesktopConfig({ home, env });
	const collector = options.collector ?? createUsageCollector({
		home,
		env,
		getConfig: () => load().config,
		readers: options.readers,
		fetchImpl: options.fetchImpl,
		now: options.now,
		createResolver: options.createResolver
	});

	/** @type {import("node:http").Server | null} */
	let server = null;
	/** @type {number | null} */
	let listenerPort = null;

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
			file: state.file,
			exists: state.exists,
			error: state.error,
			launchAtLogin: loginState(),
			app: {
				version,
				installed: existsSync(appPath),
				path: appPath,
				configPath: desktopConfigPath({ home, env }),
				logPath: desktopLogPath({ home, env }),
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
		if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") {
			response.setHeader("Allow", "GET, HEAD, POST");
			sendJson(response, 405, { error: "method-not-allowed" });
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

		const postGuard = () => {
			if (request.headers["x-dsh-desktop"] !== "1") {
				sendJson(response, 403, { error: "missing-desktop-header" });
				return false;
			}
			return true;
		};

		if (pathname === "/api/health") {
			if (request.method !== "GET" && request.method !== "HEAD") {
				sendJson(response, 405, { error: "method-not-allowed" });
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

		if (pathname === "/api/settings") {
			if (request.method === "GET") {
				sendJson(response, 200, settingsPayload());
				return;
			}
			if (request.method !== "POST" || !postGuard()) return;
			const body = await readJsonBody(request);
			if (body.error !== undefined) {
				sendJson(response, body.status ?? 400, { error: body.error });
				return;
			}
			if (!isRecord(body.value)) {
				sendJson(response, 400, { error: "settings-must-be-an-object" });
				return;
			}
			try {
				const next = applyDesktopSettings(load().config, body.value);
				saveDesktopConfig(next, { home, env });
				collector.invalidate();
				if (typeof options.onConfigChange === "function") options.onConfigChange(next);
				sendJson(response, 200, settingsPayload());
			} catch (error) {
				sendJson(response, 500, { error: "cannot-save-settings", message: error instanceof Error ? error.message : String(error) });
			}
			return;
		}

		if (pathname === "/api/launch-at-login") {
			if (request.method !== "POST" || !postGuard()) return;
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
			if (request.method !== "GET") {
				sendJson(response, 405, { error: "method-not-allowed" });
				return;
			}
			const force = url.searchParams.get("refresh") === "1" || url.searchParams.get("force") === "1";
			try {
				const result = await collector.collect(force);
				sendJson(response, 200, result);
			} catch (error) {
				sendJson(response, 500, {
					error: "usage-read-failed",
					message: error instanceof Error ? error.message : String(error),
					providers: []
				});
			}
			return;
		}

		if (isApi) {
			sendJson(response, 404, { error: "not-found" });
			return;
		}
		if (request.method === "POST") {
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
				sendJson(response, 500, { error: "internal-error" });
			} else {
				response.destroy();
			}
		});
	});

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
				resolvePromise({ port: listenerPort, host: bindHost });
			};
			server.once("error", onError);
			server.once("listening", onListening);
			server.listen(port, bindHost);
		});
	}

	function stop() {
		return new Promise((resolvePromise) => {
			if (server === null || !server.listening) {
				resolvePromise();
				return;
			}
			server.close(() => resolvePromise());
			// close() waits for keep-alive sockets; the panel has one idle one.
			server.closeIdleConnections?.();
		});
	}

	function url() {
		return listenerPort === null ? null : "http://127.0.0.1:" + listenerPort;
	}

	return { server, start, stop, url, collector, settingsPayload, loginState };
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
			process.exit(signal === "SIGTERM" ? 0 : 0);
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
		console.log("DSH_DESKTOP_READY " + JSON.stringify({ port: address.port, pid: process.pid, version: readVersion() }));
		console.log("[desktop] listening on " + instance.url());
	} catch (error) {
		console.error("[desktop] cannot listen:", error instanceof Error ? error.message : error);
		process.exitCode = 1;
		if (watchdog !== null) clearInterval(watchdog);
	}
}

const invokedDirectly = process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (invokedDirectly) {
	void main();
}
