/**
 * dsh-multi-provider-usage - failover install half: the transport listeners the engine subscribes.
 *
 * Split out of lib/failover/install.js; behaviour is unchanged.
 */

import { messageForStorage } from "../health.js";
import {
	failureCode,
	isAbortFailure,
} from "../model-info.js";

/**
 * Wire the the transport listeners the engine subscribes.
 *
 * Every closure is defined on the shared runtime object `rt`, so the pieces
 * keep the single-closure state of the original installFailover body.
 */
export function createListeners(ctx, rt) {
	/**
	 * Record a terminal failure that the transport listener did not already
	 * record (for example a finish error that surfaced before this plugin's
	 * stream wrapper observed it, or a request that bypassed the wrapper). This
	 * listener never retries: the agent's fixed selection cannot change, so the
	 * failure is surfaced normally and only the next request benefits.
	 */
	rt.recordRequestFailure = (payload, config, failure, signal) => {
		try {
			if (failure === null || typeof failure !== "object") return;
			if (isAbortFailure(failure, signal)) return;
			const code = failureCode(failure);
			if (!config.onCodes.includes(code)) return;
			const provider = typeof payload?.provider === "string" ? payload.provider : "";
			if (provider.length === 0) return;
			// The stream wrapper records terminal failures on the route that really
			// failed and remembers the failure object and the request's abort
			// signal. The event payload only names the selected provider, so
			// recording an already handled attempt would penalize the primary for
			// a fallback's failure. Identity, not a time window, tells a duplicate
			// from a new failure: concurrent requests never collide.
			if (rt.failureAlreadySeen(failure, signal)) return;
			rt.noteFailure({ provider, model: "" }, failure, config);
		} catch (error) {
			rt.lastError = { at: rt.now(), message: messageForStorage(error) };
			rt.log(rt.lastError.message);
		}
	};

	rt.onRequestError = async (payload, next) => {
		const config = rt.configNow();
		// Capture the failure and the request's abort signal before awaiting
		// downstream listeners: they may replace the payload, and the recorder
		// must compare the very object the stream wrapper observed.
		const failure = payload?.failure ?? null;
		const signal = payload?.signal ?? null;
		let downstream;
		try {
			downstream = await next();
		} catch (error) {
			// A downstream listener rejected after the terminal failure. The
			// failure itself is real and must still be recorded before the
			// error propagates to the caller.
			if (config.enabled) rt.recordRequestFailure(payload, config, failure, signal);
			throw error;
		}
		if (!config.enabled) return downstream;
		if (downstream !== null && typeof downstream === "object" && downstream.kind === "retry") return downstream;
		rt.recordRequestFailure(payload, config, failure, signal);
		return downstream;
	};

	rt.onDisposed = (payload) => {
		const sessionId = payload?.agent?.session?.id;
		if (typeof sessionId === "string" && sessionId.length > 0) rt.states.delete(sessionId);
	};

	rt.listen = (name, callback, optionsForListener) => {
		try {
			if (typeof ctx?.on !== "function") return;
			const dispose = ctx.on(name, callback, optionsForListener);
			if (typeof dispose === "function") rt.disposers.push(dispose);
		} catch (error) {
			rt.lastError = { at: rt.now(), message: messageForStorage(error) };
		}
	};
	return rt;
}
