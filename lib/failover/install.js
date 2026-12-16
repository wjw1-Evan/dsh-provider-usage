/**
 * The failover engine: listeners, per-session state, dispatch and health writes.
 *
 * Failover runs inside the `llm/stream` waterfall. That is the only layer that
 * may change the provider/model of one attempt on DSH 0.2.2: the agent fixes
 * its model selection before `agent/request` and forbids a later route change
 * there.
 *
 * Two layers cooperate:
 *   1. a proactive check of the last usage snapshot decides which provider is
 *      already exhausted before a request reaches an adapter;
 *   2. a terminal quota/auth failure with no visible output causes the
 *      transport listener to discard that attempt and replay the same request
 *      on the next legal route.
 *
 * This module deliberately depends on no DSH package: it only uses the event
 * names and payload shapes documented by dsh-agent and dsh-llm. That keeps
 * the plugin installable with its existing peer dependency and makes the
 * state machine testable with a tiny fake context.
 */

import { modelInfoFor } from "./model-info.js";
import { createRuntime } from "./install/state.js";
import { createSession } from "./install/session.js";
import { createHealthWrites } from "./install/health-writes.js";
import { createDiscovery } from "./install/discovery.js";
import { createProbe } from "./install/probe.js";
import { createStream } from "./install/stream.js";
import { createListeners } from "./install/listeners.js";
import { createStatus } from "./install/status.js";

/**
 * Install failover listeners on the root context.
 *
 * @param {any} ctx
 * @param {{
 *   readConfig?: () => any,
 *   getUsageSnapshot?: () => any,
 *   refreshUsage?: () => any,
 *   healthStore?: { load?: () => any[], save?: (records: any[]) => any } | null,
 *   logger?: any,
 *   now?: () => number,
 *   knownProviders?: Iterable<string>,
 *   discoveryTimeoutMs?: number,
 *   modelInfoTimeoutMs?: number,
 *   probeCandidates?: boolean,
 *   probeTimeoutMs?: number,
 *   accountGate?: { blocked?: (providerId: any) => boolean, refresh?: (options?: any) => any } | null
 * }} options
 */
export function installFailover(ctx, options = {}) {
	const rt = createRuntime(ctx, options);
	createSession(ctx, rt);
	createHealthWrites(rt);
	createDiscovery(ctx, rt);
	createProbe(rt);
	createStream(ctx, rt);
	createListeners(ctx, rt);
	const status = createStatus(rt);

	// Restore before any listener can route a request: a provider that was
	// blocked when the previous process exited must be skipped immediately.
	rt.restoreHealth();
	rt.restoreSelections();
	const initialConfig = rt.configNow();
	for (const route of initialConfig.chain) {
		modelInfoFor(ctx, route, rt.modelInfo, rt.modelPending, rt.now(), rt.modelInfoTimeoutMs, rt.schedule, null, rt.now);
	}
	rt.listen("llm/stream", rt.onLlmStream, { global: true });
	rt.listen("agent/request-error", rt.onRequestError, { prepend: true });
	rt.listen("agent/disposed", rt.onDisposed, { global: true });

	return status;
}
