/**
 * Stream visibility and secret-redaction helpers.
 *
 * The engine may only discard an attempt that produced no visible output, so
 * it has to recognize visible content in raw adapter chunks as well as in
 * durable assistant-stream records. Redaction runs on everything that leaves
 * the process: health records, the status payload and log lines.
 */

function textVisible(value) {
	return typeof value === "string" && value.trim().length > 0;
}

function blockVisible(block) {
	if (block === null || typeof block !== "object") return false;
	if (block.type === "text" || block.type === "reasoning") return textVisible(block.text);
	if (block.type === "tool-call") return textVisible(block.name) || textVisible(block.arguments);
	return false;
}

/** Whether one raw stream chunk contains model-visible or protocol output. */
export function streamChunkHasVisibleContent(chunk) {
	if (chunk === null || typeof chunk !== "object") return false;
	switch (chunk.type) {
		case "text-delta":
		case "reasoning-delta":
			return textVisible(chunk.text);
		case "tool-call-delta":
			return textVisible(chunk.name) || textVisible(chunk.argumentsDelta);
		case "block-end":
			return blockVisible(chunk.block);
		default:
			return false;
	}
}

/** Whether one compact assistant-stream record contains visible output. */
export function streamRecordHasVisibleContent(record) {
	if (record === null || typeof record !== "object") return false;
	if (record.type === "text-chunks" || record.type === "reasoning-chunks") {
		return Array.isArray(record.texts) && record.texts.some(textVisible);
	}
	if (record.type === "tool-call-chunks") {
		return textVisible(record.name)
			|| (Array.isArray(record.args) && record.args.some(textVisible));
	}
	if (record.type === "chunk") return streamChunkHasVisibleContent(record.chunk);
	return false;
}

/** Whether any record of a durable assistant stream is non-empty. */
export function streamHasVisibleContent(stream) {
	return Array.isArray(stream) && stream.some(streamRecordHasVisibleContent);
}

/**
 * Decide whether the attempt for one turn/step produced any visible content.
 * Returns true for an empty attempt, false when a message or visible stream
 * exists, and null when the session has no matching event (unknown).
 *
 * Legacy helper: the engine itself decides visibility from the live stream
 * (streamChunkHasVisibleContent) and no longer calls this. It stays exported
 * for tests and external callers; the former `failoverRequireEmptyAttempt`
 * switch that gated it was dead configuration and has been removed.
 */
export function attemptIsEmpty(events, turn, step) {
	if (!Array.isArray(events)) return null;
	let matched = false;
	for (const event of events) {
		const data = event?.data ?? event;
		if (data === null || typeof data !== "object" || data.turn !== turn || data.step !== step) continue;
		if (event?.type === "assistant/message") {
			matched = true;
			return false;
		}
		if (event?.type === "assistant/attempt") {
			matched = true;
			if (streamHasVisibleContent(data.stream)) return false;
		}
	}
	return matched ? true : null;
}

export function truncate(value, limit = 300) {
	if (typeof value !== "string") return "";
	return value.length <= limit ? value : `${value.slice(0, limit)}...`;
}

const SECRET_PATTERNS = Object.freeze([
	// "Bearer <token>" in Authorization headers echoed by adapters.
	{ pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{4,}/gi, replacement: "Bearer [redacted]" },
	// OpenAI/DeepSeek-style keys and their cousins ("sk-", "sk-ant-", ...).
	{ pattern: /\bsk-[A-Za-z0-9_-]{6,}/g, replacement: "sk-[redacted]" },
	// Console OAuth tokens (`st_…`) and OpenCode service-account keys
	// (`oc_sk_…`, which the hyphen pattern above does not cover).
	{ pattern: /\b(?:st|oc_sk)_[A-Za-z0-9_-]{8,}/g, replacement: "[redacted-key]" },
	// "key=<value>" style query parameters (key, api_key, access_key) in URLs.
	{ pattern: /([?&][A-Za-z0-9_-]*key=)[^&#\s]+/gi, replacement: "$1[redacted]" }
]);

/**
 * Strip credentials from a message before it is stored, logged or rendered.
 * Error messages routinely echo request headers and URLs; the health file is
 * plain text in the profile directory and the status route serves it to the UI.
 *
 * @param {string} text
 * @returns {string}
 */
export function redactSecrets(text) {
	if (typeof text !== "string" || text.length === 0) return typeof text === "string" ? text : "";
	let result = text;
	for (const { pattern, replacement } of SECRET_PATTERNS) {
		pattern.lastIndex = 0;
		result = result.replace(pattern, replacement);
	}
	return result;
}
