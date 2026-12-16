/**
 * Candidate selection: which route may serve this request.
 *
 * The order of a request's candidates is fixed once per request (primary,
 * sticky fallback, then the frozen chain), and a candidate is only attempted
 * when no health record, quota block or capability mismatch rules it out.
 * The balance policy adds one second pass for pay-as-you-go top-ups.
 *
 * All functions are pure: they take the state, the config, the snapshot, the
 * health map and the model-info cache as arguments and return a decision.
 */

import { cachedModelInfo } from "./constants.js";
import {
	providerAllowed,
	routeKey,
	sameRoute,
	usageIdFor,
} from "./routes.js";
import {
	accountBlocked,
	balanceUsable,
	healthBlock,
	subscriptionBlock,
} from "./health.js";

/**
 * Estimate the bytes a request will place in the prompt, and whether it
 * carries an image. Missing message data returns null, which disables the
 * capability filter for that request instead of guessing.
 */
export function messagesNeed(messages) {
	if (!Array.isArray(messages)) return null;
	let characters = 0;
	let images = 0;
	let blocks = 0;
	// Request-shape facts a candidate must understand: a system prompt that
	// changes mid-conversation and tool declarations that are added or removed
	// after the leading declaration.
	let systemAfterStart = false;
	let toolAdditions = 0;
	let toolRemovals = 0;
	// ASCII tokenizes near four characters per token, but CJK text (this
	// plugin's main audience) is closer to one token per character: counting
	// it with the ASCII ratio underestimates a Chinese prompt two to four
	// times and lets a too-small candidate reach context compaction.
	let wideCharacters = 0;
	const addText = (text) => {
		characters += text.length;
		for (let index = 0; index < text.length; index += 1) {
			if (text.charCodeAt(index) > 0x7f) wideCharacters += 1;
		}
	};
	const visit = (content, depth) => {
		if (depth > 3 || blocks > 20_000) return;
		if (typeof content === "string") {
			addText(content);
			blocks += 1;
			return;
		}
		if (!Array.isArray(content)) return;
		for (const block of content) {
			if (block === null || typeof block !== "object") continue;
			blocks += 1;
			if (block.type === "image") images += 1;
			if (block.type === "tool-addition") toolAdditions += 1;
			if (block.type === "tool-removal") toolRemovals += 1;
			if (typeof block.text === "string") addText(block.text);
			if (block.content !== undefined) visit(block.content, depth + 1);
		}
	};
	for (const [index, message] of messages.entries()) {
		if (message === null || typeof message !== "object") continue;
		if (index > 0 && message.role === "system") systemAfterStart = true;
		visit(message.content, 0);
	}
	// ~4 characters per token, plus a fixed reserve for the model's output and
	// tool schemas. The estimate only needs to reject routes that are clearly
	// too small; it is never used to choose the largest window.
	return {
		images,
		estimatedTokens: Math.ceil((characters - wideCharacters) / 4) + wideCharacters + images * 1_600 + 4_096,
		systemAfterStart,
		toolAdditions,
		toolRemovals
	};
}

/**
 * Reject a route whose advertised capabilities contradict the request.
 *
 * `reservedTokens` is the effective output reservation of this request (the
 * call's maxTokens, or the adapter default when it is omitted). A model whose
 * whole context window is reserved for completion has no room for messages:
 * switching to it would only fail in context compaction, so it is not a
 * candidate at all.
 */
export function routeFits(info, needs, reservedTokens = 0, primary = false) {
	if (info === null || info === undefined) return true;
	const modalities = Array.isArray(info.inputModalities) ? info.inputModalities : null;
	if (needs !== null && needs.images > 0 && modalities !== null && !modalities.includes("image")) return false;
	// Mid-conversation updates: absent metadata means the adapter only reads
	// the leading system message / the complete tool list, so a request that
	// relies on updates would reach the candidate in the wrong shape. The
	// primary is exempt: DSH assembled the request for it, so its own shape is
	// by construction the one the primary adapter expects.
	if (!primary) {
		if (needs !== null && needs.systemAfterStart === true && info.systemPromptUpdate !== "in-history") return false;
		if (needs !== null && needs.toolAdditions > 0 && info.toolUpdate === undefined) return false;
		if (needs !== null && needs.toolRemovals > 0 && info.toolUpdate !== "in-history") return false;
	}
	const window = typeof info.context?.contextWindow === "number"
		? info.context.contextWindow
		: typeof info.contextWindow === "number" ? info.contextWindow : null;
	if (window === null || !Number.isFinite(window) || window <= 0) return true;
	if (needs !== null && needs.estimatedTokens > window) return false;
	const reserved = typeof reservedTokens === "number" && Number.isFinite(reservedTokens) && reservedTokens > 0
		? reservedTokens
		: typeof info.defaultMaxTokens === "number" && Number.isFinite(info.defaultMaxTokens)
			? info.defaultMaxTokens
			: 0;
	if (reserved > 0 && window - reserved <= 0) return false;
	return true;
}

function routeSequence(state, resolved, config, chain = config.chain) {
	const routes = [];
	// A route the engine itself synced into the selection is automatic too:
	// only a route the user picked may bypass the allowlist. A synced route
	// that is also the primary is the user's own model (recovery write-back),
	// so it keeps the exemption.
	const synced = state.autoRoute !== null
		&& sameRoute(resolved, state.autoRoute)
		&& !sameRoute(resolved, state.primary);
	const add = (route) => {
		if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return;
		if (route.provider.length === 0 || route.model.length === 0) return;
		// F-M3: only the route the user selected may bypass the allowlist. A
		// sticky fallback, a configured chain entry and a discovered route are
		// all automatic choices and must be on it (empty list = all allowed).
		if ((!sameRoute(route, resolved) || synced) && !providerAllowed(route, config)) return;
		if (!routes.some((entry) => sameRoute(entry, route))) routes.push(route);
	};
	// A resolved route equal to the active fallback means the user selected it
	// manually — unless the engine wrote that selection itself (synced
	// automatic switch): DSH fixes model selection before every step and never
	// persists a fallback route on its own, so a synced route stays automatic
	// and the primary may recover over it, while a manual pick stays sticky
	// until it is blocked instead of bouncing back to the primary.
	if (state.active && sameRoute(resolved, state.active) && !sameRoute(state.autoRoute, state.active)) {
		add(state.active);
		add(state.primary);
	} else {
		add(state.primary);
		add(state.active);
	}
	for (const route of chain) add(route);
	return routes;
}

/**
 * Whether a route can serve this request. A null cache entry means exact-model
 * resolution failed: the primary is still allowed (the core already prepared
 * it), while a fallback route is skipped instead of wasting an attempt.
 */
export function routeSelectable(route, resolved, infoCache, needs, time, reservedTokens = 0) {
	const info = cachedModelInfo(infoCache, routeKey(route), time);
	if (info === undefined) return true;
	if (info === null) return sameRoute(route, resolved);
	return routeFits(info, needs, reservedTokens, sameRoute(route, resolved));
}

export function selectCandidate(state, resolved, config, snapshot, now, health, needs, infoCache, chain = config.chain, tried, gate = null, reservedTokens = 0, routeHealth = null) {
	const routes = routeSequence(state, resolved, config, chain);
	for (const route of routes) {
		if (tried.has(routeKey(route))) continue;
		if (!routeSelectable(route, resolved, infoCache, needs, now, reservedTokens)) continue;
		if (healthBlock(health.get(usageIdFor(route, config)), now) !== null) continue;
		if (healthBlock(routeHealth?.get(routeKey(route)), now) !== null) continue;
		// The active balance route is deliberately allowed past a subscription
		// block: a top-up is exactly what makes it usable after the plan ends.
		// Revalidate it on every request: the policy may have changed and the
		// balance may have been spent since the route was selected.
		const activeBalance = state.activeBalance === true
			&& config.balancePolicy === "when-all-blocked"
			&& state.active !== null
			&& sameRoute(route, state.active)
			&& balanceUsable(route, snapshot, config, now);
		// A balance route may bypass a spent plan, never an empty wallet.
		if (!activeBalance && subscriptionBlock(route, snapshot, config, now) !== null) continue;
		if (accountBlocked(route, config, gate)) continue;
		return { route, balance: activeBalance };
	}
	if (config.balancePolicy !== "when-all-blocked") return null;
	for (const route of routes) {
		const key = `${routeKey(route)}#balance`;
		// A route that already failed normally in this request is not handed
		// back as a "balance" variant: the flag changes no request field, so it
		// would just replay the same failure and spend another attempt.
		if (tried.has(routeKey(route)) || tried.has(key)) continue;
		if (!routeSelectable(route, resolved, infoCache, needs, now, reservedTokens)) continue;
		if (healthBlock(routeHealth?.get(routeKey(route)), now) !== null) continue;
		const block = healthBlock(health.get(usageIdFor(route, config)), now);
		// A balance top-up can bypass a quota block, never a bad credential,
		// another failure code, or an in-flight half-open probe.
		if (block !== null && (block.kind === "probe"
			|| (block.code !== "QUOTA" && block.code !== "ACCOUNT_QUOTA"))) continue;
		if (!balanceUsable(route, snapshot, config, now) || accountBlocked(route, config, gate)) continue;
		return { route, balance: true };
	}
	return null;
}
