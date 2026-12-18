// @ts-check
/**
 * dsh-multi-provider-usage — runtime `x-opencode-session` injection (host half).
 *
 * The OpenCode GO gateway rejects chat-completion requests without the
 * `x-opencode-session` header (HTTP 400 `{"type":"MissingSessionID"}`), and
 * DSH's `llm-pi-ai` adapter never sends it. Instead of patching DSH's installed
 * files (wiped by every upgrade), this module injects the header at runtime:
 *
 *   1. `patchFetch()` wraps `globalThis.fetch` once. A request receives the
 *      header only when the AsyncLocalStorage context carries a session AND the
 *      request URL starts with that call's gateway base.
 *   2. `withSession()` runs a stream inside that context. Standing on DSH's
 *      official `llm/stream` waterfall event, the host captures the per-call
 *      `options.sessionId` and resolves the wire base from
 *      `llm-pi-ai.providers.<route>.baseURL`, falling back to this plugin's
 *      configured OpenCode GO base.
 *
 * The header value is the real per-conversation harness session id — never a
 * fixed fake — and only requests to the configured gateway base of the call
 * being streamed ever receive it.
 */

import { AsyncLocalStorage } from "node:async_hooks";

/** Marks `globalThis.fetch` as already wrapped by this module (HMR-safe). */
const FETCH_WRAPPED = Symbol.for("dsh-multi-provider-usage:fetch-wrapped");

/**
 * Process-global session state: the AsyncLocalStorage bridging an LLM call to
 * its wire fetch, plus the observability counters.
 *
 * It lives on `globalThis` rather than in module scope on purpose. The wrapper
 * and the module generation that installed it can diverge: DSH's HMR clears the
 * ESM cache and re-imports the plugin, producing a NEW module instance whose
 * `patchFetch()` no-ops (the process-wide marker is already set) while its
 * `withSession()` would write a store the surviving wrapper never reads. One
 * shared object keeps every generation — and the wrapper — on the same store,
 * so `x-opencode-session` injection survives a live reload.
 */
const SESSION_STATE = Symbol.for("dsh-multi-provider-usage:session-state");
const state = (() => {
	const shared = globalThis[SESSION_STATE];
	if (shared !== undefined && shared !== null && typeof shared === "object" && shared.store !== undefined) return shared;
	const created = {
		store: new AsyncLocalStorage(),
		/**
		 * The wrapper this process installed on `globalThis.fetch`, or null.
		 * `sessionDiag()` compares it with the current `globalThis.fetch` to tell
		 * whether injection is still active: another plugin that replaces fetch
		 * silently bypasses the header, and the UI must not claim otherwise.
		 * @type {typeof fetch | null}
		 */
		wrapper: null,
		/** How many OpenCode gateway requests actually received the session header. */
		count: 0,
		diag: {
			streamSeen: 0,
			/** @type {{ at: number, provider: string | null, hasSessionId: boolean, base: string | null, baseFrom: "settings" | "config" | null } | null} */
			lastStream: null,
			requests: 0,
			injected: 0,
			missed: 0,
			/** Requests to the gateway base whose session id was unusable as a header value. */
			skipped: 0
		}
	};
	globalThis[SESSION_STATE] = created;
	return created;
})();

/**
 * Per-process AsyncLocalStorage bridging the LLM call to the wire fetch.
 * Store shape: `{ sessionId: string, base: string }`.
 */
const sessionStore = state.store;

/**
 * Runtime observability: the waterfall handler records every `llm/stream` it
 * sees, and the fetch wrapper counts wire calls that carried the context
 * (`requests`), got the header (`injected`), or fell through because the URL
 * did not match that call's base (`missed`).
 */
const diag = state.diag;

/** @returns {number} count of requests that got `x-opencode-session`. */
export function sessionHeaderCount() {
	return state.count;
}

/** Record one `llm/stream` observation. */
export function recordStream(info) {
	diag.streamSeen += 1;
	diag.lastStream = { at: Date.now(), ...info };
}

/**
 * Snapshot of the runtime diagnostics (safe for JSON responses).
 *
 * `active` says whether `x-opencode-session` injection currently works: the
 * wrapper is installed AND is still `globalThis.fetch`. `reason` names why not
 * (`"not-installed"` before `patchFetch()`, `"fetch-replaced"` when another
 * module overwrote `globalThis.fetch` afterwards); null while active.
 */
export function sessionDiag() {
	const active = state.wrapper !== null && globalThis.fetch === state.wrapper;
	return {
		...diag,
		active,
		reason: active ? null : state.wrapper === null ? "not-installed" : "fetch-replaced",
		lastStream: diag.lastStream === null ? null : { ...diag.lastStream }
	};
}

/** Longest session id forwarded in `x-opencode-session`. */
export const MAX_SESSION_ID_LENGTH = 128;

/** Printable ASCII only: no CR/LF (which `Headers` rejects or splits into a
 * second header), no non-Latin-1 bytes, no other control characters. */
const PRINTABLE_ASCII = /^[\x20-\x7E]+$/;

/**
 * The header-safe form of a harness session id — printable ASCII, 1 to
 * `MAX_SESSION_ID_LENGTH` characters, no leading/trailing whitespace (`Headers`
 * would trim it, so the gateway would see a different id) — or null, in which
 * case the header is skipped rather than failing the model call with a
 * `TypeError` from `Headers`.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
export function sanitizeSessionId(value) {
	if (typeof value !== "string") return null;
	if (value.length === 0 || value.length > MAX_SESSION_ID_LENGTH || !PRINTABLE_ASCII.test(value)) return null;
	return value.trim() === value ? value : null;
}

/**
 * Wrap `globalThis.fetch` once. Requests whose URL starts with the gateway
 * base carried in the ALS context get `x-opencode-session` added — unless the
 * session id is not usable as a header value (`sanitizeSessionId`), in which
 * case the request goes out unchanged and `diag.skipped` is counted. Idempotent.
 */
export function patchFetch() {
	if (globalThis[FETCH_WRAPPED]) return;
	const nativeFetch = globalThis.fetch;
	globalThis[FETCH_WRAPPED] = true;
	const sessionFetch = function (input, init) {
		const meta = sessionStore.getStore();
		if (meta?.sessionId !== undefined) {
			const sessionId = sanitizeSessionId(meta.sessionId);
			if (matchesBase(input, meta.base)) {
				if (sessionId === null) {
					diag.skipped += 1;
				} else {
					// When the caller passed a Request, its own headers are the base:
					// per the fetch spec an `init.headers` would otherwise replace them
					// wholesale and drop e.g. Authorization.
					const base = init?.headers ?? (input !== null && typeof input === "object" && input.headers !== null && typeof input.headers === "object" ? input.headers : undefined);
					const headers = new Headers(base);
					if (!headers.has("x-opencode-session")) {
						headers.set("x-opencode-session", sessionId);
						state.count += 1;
					}
					init = { ...init, headers };
					diag.injected += 1;
				}
			} else {
				diag.missed += 1;
			}
			diag.requests += 1;
		}
		return nativeFetch.call(this, input, init);
	};
	state.wrapper = sessionFetch;
	globalThis.fetch = sessionFetch;
}

/**
 * True when the request URL targets the given gateway base (trailing slashes
 * ignored; the base itself or `base/...` both match).
 *
 * The plain prefix check runs first; failing that, both sides are compared as
 * parsed URLs. The adapter's request URL comes out of the URL parser (host
 * lowercased, default port dropped), while the base is verbatim settings text:
 * `https://OpenCode.ai/inference/go` or `https://opencode.ai:443/…` would
 * otherwise never match and the gateway would reject the call.
 * @param {RequestInfo | URL} input
 * @param {string} base
 */
function matchesBase(input, base) {
	const url = typeof input === "string"
		? input
		: input instanceof URL
			? input.href
			: typeof input?.url === "string" ? input.url : String(input);
	const normalized = String(base ?? "").replace(/\/+$/, "");
	if (normalized.length === 0) return false;
	if (url === normalized || url.startsWith(normalized + "/")) return true;
	let target;
	let origin;
	try {
		target = new URL(url);
		origin = new URL(normalized);
	} catch {
		return false;
	}
	if (target.origin !== origin.origin) return false;
	const basePath = origin.pathname.replace(/\/+$/, "");
	return target.pathname === basePath || target.pathname.startsWith(`${basePath}/`);
}

/**
 * Run a stream's iteration inside the given session context, so async work
 * created while the adapter pulls chunks resolves the context from the ALS
 * store. Implements the async-iterator protocol.
 * @template T
 * @param {AsyncIterable<T>} stream
 * @param {{ sessionId: string, base: string }} meta
 * @returns {AsyncIterable<T>}
 */
export function withSession(stream, meta) {
	const iterator = stream[Symbol.asyncIterator]();
	const run = (method, args) => {
		const fn = iterator[method];
		if (typeof fn !== "function") {
			// Implements the async-iterator protocol: a missing `return` closes
			// the iteration, while a missing `throw` must propagate the error
			// instead of pretending the stream ended normally.
			return method === "throw"
				? Promise.reject(args[0] instanceof Error ? args[0] : new Error(String(args[0])))
				: Promise.resolve({ done: true, value: void 0 });
		}
		return sessionStore.run(meta, () => Promise.resolve(fn.call(iterator, ...args)));
	};
	return {
		[Symbol.asyncIterator]() { return this; },
		next: (...args) => run("next", args),
		return: (...args) => run("return", args),
		throw: (...args) => run("throw", args)
	};
}
