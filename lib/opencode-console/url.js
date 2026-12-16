// @ts-check
/**
 * Base-URL policy and request plumbing: which origin a bearer token may be
 * sent to (`isValidBaseUrl`), the label used in messages, the per-request
 * timeout signal and the console origin resolver.
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

import { DEFAULT_OPENCODE_CONSOLE_BASE_URL } from "./constants.js";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Whether `hostname` (a WHATWG `URL#hostname`, IPv6 kept in brackets) is loopback. */
export function isLoopbackHost(hostname) {
	return LOOPBACK_HOSTS.has(hostname);
}

/**
 * Whether `value` is a base URL credentials may be sent to: it must parse, use
 * `https:` (`http:` only for a loopback host), and carry no user info, query or
 * fragment. The empty string is not a valid URL — callers that treat empty as
 * "use the default" must check for it first.
 *
 * @param {unknown} value
 * @returns {value is string}
 */
export function isValidBaseUrl(value) {
	if (typeof value !== "string") return false;
	const text = value.trim();
	// Whitespace or control characters inside the URL would be silently
	// stripped or percent-encoded by the parser; refuse them instead.
	if (text === "" || /[\u0000-\u0020\u007f]/.test(text)) return false;
	let url;
	try {
		url = new URL(text);
	} catch {
		return false;
	}
	if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopbackHost(url.hostname))) return false;
	if (url.username !== "" || url.password !== "") return false;
	if (url.search !== "" || url.hash !== "") return false;
	return true;
}

/** A credential-free label for an untrusted base URL (origin only, never user info). */
export function baseUrlLabel(value) {
	try {
		const url = new URL(String(value));
		return `${url.protocol}//${url.host}`;
	} catch {
		return "(unparseable URL)";
	}
}

/** The per-request timeout signal, honouring an outer cancel signal when given. */
export function requestSignal(signal) {
	const timeout = AbortSignal.timeout(8_000);
	if (!(signal instanceof AbortSignal)) return timeout;
	// `AbortSignal.any` only exists from Node 18.17, while the package supports
	// Node 18.0: relay both signals into one controller instead of composing
	// them. The timeout's own reason is forwarded, so a caller still sees the
	// same TimeoutError it would get from `AbortSignal.any`.
	const controller = new AbortController();
	const forward = () => controller.abort(signal.reason);
	if (signal.aborted) forward();
	else signal.addEventListener("abort", forward, { once: true });
	timeout.addEventListener("abort", () => controller.abort(timeout.reason), { once: true });
	controller.signal.addEventListener("abort", () => signal.removeEventListener("abort", forward), { once: true });
	return controller.signal;
}
/**
 * The console origin for a credential: an explicit override wins, then the
 * server recorded in the grant (`https://opencode.ai/console` or a
 * self-hosted console), then the public default.
 *
 * Both the override and the grant-recorded server are file/settings
 * controlled, so both must pass `isValidBaseUrl` before a bearer token is sent
 * there; an invalid value is reported through `warn` and ignored.
 *
 * @param {{ baseUrl?: string }} config
 * @param {{ server?: string, source: string }} credential
 * @param {((message: string) => void) | null} warn
 */
export function consoleBaseUrl(config, credential, warn = null) {
	const configured = typeof config.baseUrl === "string" ? config.baseUrl.trim().replace(/\/+$/, "") : "";
	// The config carries the public default even when the user never touched it,
	// so an explicit non-default override wins while the default still lets a
	// self-hosted `metadata.server` grant pick its own origin.
	if (configured !== "" && configured !== DEFAULT_OPENCODE_CONSOLE_BASE_URL) {
		if (isValidBaseUrl(configured)) return configured;
		warn?.(`opencodeConsoleBaseUrl ${baseUrlLabel(configured)} is not a valid base URL (https only, or http on a loopback host; no user info, query or fragment) — using the console origin recorded in the OpenCode grant instead`);
	}
	const server = typeof credential.server === "string" && credential.server.trim() !== ""
		? credential.server.trim()
		: DEFAULT_OPENCODE_CONSOLE_BASE_URL;
	if (!isValidBaseUrl(server)) {
		warn?.(`ignoring the console server recorded by ${credential.source} (${baseUrlLabel(server)} is not a valid https base URL) — using ${DEFAULT_OPENCODE_CONSOLE_BASE_URL}`);
		return DEFAULT_OPENCODE_CONSOLE_BASE_URL;
	}
	return new URL(server).origin;
}
