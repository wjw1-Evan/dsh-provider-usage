// @ts-check
/**
 * Shared upstream-HTTP helpers: the response byte cap, the bounded body
 * readers and the error-body summary. lib/providers.js imports this module,
 * so the generic helpers every provider needs live here (util.js stays
 * dependency-free and the import graph stays acyclic).
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

// ─── Shared upstream-HTTP helpers ─────────────────────────────────────────────
// providers.js imports this module, so the generic helpers both modules need
// live here (util.js stays dependency-free and the import graph stays acyclic);
// providers.js re-exports them for its callers.

/** Default cap for one upstream response body (quota payloads are a few KiB). */
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

/** Cap for the excerpt of an upstream error body that reaches a message. */
export const MAX_ERROR_SUMMARY_CHARS = 200;

/** An upstream response body exceeded the byte cap (see `readTextWithLimit`). */
export class ResponseTooLargeError extends Error {
	constructor(limit) {
		super(`response body exceeds ${limit} bytes`);
		this.name = "ResponseTooLargeError";
		this.limit = limit;
	}
}

/**
 * Read a `Response` body as text while refusing bodies larger than `maxBytes`.
 *
 * The body is streamed chunk by chunk, the download is cancelled as soon as the
 * cap is exceeded and a `ResponseTooLargeError` is thrown; a declared
 * `Content-Length` above the cap is rejected before any byte is read.
 *
 * @param {Response} res
 * @param {number} maxBytes
 * @returns {Promise<string>}
 */
export async function readTextWithLimit(res, maxBytes = MAX_RESPONSE_BYTES) {
	if (!Number.isFinite(maxBytes) || maxBytes < 0) throw new TypeError("maxBytes must be a non-negative finite number");
	const declared = Number(res.headers?.get?.("content-length") ?? NaN);
	if (Number.isFinite(declared) && declared > maxBytes) {
		await res.body?.cancel?.().catch(() => {});
		throw new ResponseTooLargeError(maxBytes);
	}
	const body = res.body;
	if (!body || typeof body.getReader !== "function") return "";
	const reader = body.getReader();
	const chunks = [];
	let received = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!(value instanceof Uint8Array)) continue;
			received += value.byteLength;
			if (received > maxBytes) {
				await reader.cancel().catch(() => {});
				throw new ResponseTooLargeError(maxBytes);
			}
			chunks.push(value);
		}
	} finally {
		reader.releaseLock();
	}
	const bytes = new Uint8Array(received);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return new TextDecoder("utf-8").decode(bytes);
}

/**
 * Read a JSON `Response` body under the byte cap. Rejects with a
 * `ResponseTooLargeError` when the body is too large and with a `SyntaxError`
 * when it is not JSON.
 *
 * @param {Response} res
 * @param {number} maxBytes
 * @returns {Promise<any>}
 */
export async function readJsonWithLimit(res, maxBytes = MAX_RESPONSE_BYTES) {
	return JSON.parse(await readTextWithLimit(res, maxBytes));
}

/**
 * Read the excerpt of an error body that may appear in a message. Falls back to
 * the HTTP reason phrase when the body has no message-shaped field, and to
 * `""` when nothing could be read.
 *
 * `secrets` are credential values the caller already holds (the bearer token
 * it sent): every occurrence is removed exactly, whatever its shape, so a
 * vendor that echoes the credential back in an unusual format cannot leak it.
 * @param {Response} res
 * @param {Iterable<string>} [secrets]
 * @returns {Promise<string>}
 */
export async function readErrorSummary(res, secrets = []) {
	return summarizeErrorBody(await readTextWithLimit(res).catch(() => ""), MAX_ERROR_SUMMARY_CHARS, secrets) || res.statusText || "";
}

/** Secret-shaped fragments that must never reach a message. */
const REDACTIONS = [
	[/\bBearer\s+[^\s"'<>,;)]+/gi, "Bearer [redacted]"],
	[/\b(?:oc_)?sk-[A-Za-z0-9_-]{4,}/g, "[redacted-key]"],
	// The two token shapes this plugin handles: console OAuth (`st_…`) and
	// OpenCode service-account keys (`oc_sk_…`, an underscore after `sk`).
	[/\b(?:st|oc_sk)_[A-Za-z0-9_-]{8,}/g, "[redacted-key]"],
	// Signed JWTs (`eyJ` header and payload, any signature length).
	[/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[redacted-key]"],
	// Dotted `<id>.<secret>` keys (Zhipu, some self-hosted gateways): two long
	// alphanumeric runs joined by a dot do not occur in prose.
	[/\b[A-Za-z0-9]{16,}\.[A-Za-z0-9]{16,}\b/g, "[redacted-key]"],
	// Google-style API keys (`AIza` prefix, 39 characters).
	[/\bAIza[0-9A-Za-z_-]{35}/g, "[redacted-key]"],
	[/\b(key|token|api_key|apikey|access_token|secret)=([^\s&"'<>,;)]+)/gi, "$1=[redacted]"],
	// The same names as JSON fields inside an echoed body.
	[/(")(key|token|api_key|apikey|access_token|secret|password)(")\s*:\s*"[^"]*"/gi, "$1$2$3: [redacted]"]
];

function pickErrorField(value, withType) {
	if (typeof value === "string") return value.trim();
	if (value === null || typeof value !== "object" || Array.isArray(value)) return "";
	// A nested `error` object is the message; the envelope around it is noise.
	if (!withType && value.error !== undefined) {
		const nested = pickErrorField(value.error, true);
		if (nested !== "") return nested;
	}
	const parts = [];
	for (const key of withType ? ["type", "error_type", "message", "msg", "detail"] : ["message", "msg", "detail"]) {
		const field = value[key];
		if (typeof field === "string" && field.trim() !== "") parts.push(field);
	}
	return parts.join(": ");
}

/**
 * Reduce an upstream error body to a short, credential-free excerpt: a JSON
 * body contributes only its `error`/`message`/`msg`/`detail` fields, any other
 * body contributes a tag-stripped line; secrets are redacted, whitespace is
 * collapsed and the result is truncated to `maxChars`. Besides the
 * secret-shaped patterns, every value in `secrets` (a credential the caller
 * sent) is removed exactly, before truncation.
 *
 * @param {string} text
 * @param {number} maxChars
 * @param {Iterable<string>} [secrets]
 * @returns {string}
 */
export function summarizeErrorBody(text, maxChars = MAX_ERROR_SUMMARY_CHARS, secrets = []) {
	let summary = "";
	if (typeof text === "string" && text.trim() !== "") {
		try {
			const payload = JSON.parse(text);
			summary = pickErrorField(payload, false);
		} catch {
			summary = text.replace(/<[^>]*>/g, " ");
		}
	}
	summary = summary.replace(/\s+/g, " ").trim();
	// The exact credential values the caller sent go first, whatever their
	// shape; a value under 8 characters is too short to be a secret worth
	// matching (it could blank an ordinary word of the message).
	if (secrets !== null && typeof secrets[Symbol.iterator] === "function") {
		for (const secret of secrets) {
			if (typeof secret === "string" && secret.length >= 8) summary = summary.split(secret).join("[redacted]");
		}
	}
	for (const [pattern, replacement] of REDACTIONS) summary = summary.replace(pattern, replacement);
	if (summary.length > maxChars) summary = `${summary.slice(0, Math.max(0, maxChars - 1))}…`;
	return summary;
}

/**
 * The wait a `Retry-After` response header asks for, in milliseconds from
 * `now`, or null when the header is absent or unusable. Accepts both forms of
 * RFC 9110 section 10.2.3: delay-seconds and an HTTP-date. A date in the past
 * reads as 0 (retry now) and a malformed value as null (no wait requested).
 * @param {unknown} header
 * @param {number} [now]
 * @returns {number | null}
 */
export function retryAfterMs(header, now = Date.now()) {
	if (typeof header !== "string") return null;
	const text = header.trim();
	if (text === "") return null;
	if (/^\d+$/.test(text)) return Number(text) * 1000;
	// Only a date-shaped value (an HTTP-date names a month or a zone) goes to
	// the date parser: left to itself it accepts "-5" as the year 5 BCE.
	if (!/[A-Za-z]/.test(text)) return null;
	const at = Date.parse(text);
	return Number.isFinite(at) ? Math.max(0, at - now) : null;
}
