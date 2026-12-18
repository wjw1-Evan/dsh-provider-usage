// @ts-check
/**
 * OpenCode console constants: the default credential ref, the public console
 * origin and the balance-read error type (a stable `code`, never a token).
 * Split out of lib/opencode-console.js; behaviour is unchanged.
 */

/** Default credential ref for a manually supplied console token. */
export const DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV = "OPENCODE_CONSOLE_TOKEN";
/** Default OpenCode console origin. */
export const DEFAULT_OPENCODE_CONSOLE_BASE_URL = "https://opencode.ai";

/**
 * A balance read failure with a stable code (no token in the message).
 * `status` carries the console HTTP status when there was one; `retryAfterMs`
 * is the wait a 429/503 `Retry-After` header asked for (RFC 9110), or null.
 */
export class ConsoleError extends Error {
	constructor(code, message, status = null, retryAfterMs = null) {
		super(message);
		this.name = "ConsoleError";
		this.code = code;
		this.status = status;
		this.retryAfterMs = retryAfterMs;
	}
}
