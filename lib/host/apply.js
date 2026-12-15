// @ts-check
/**
 * dsh-multi-provider-usage - host half: the cordis plugin body (apply):
 * failover wiring, the LLM session-header fix, the npm update check, route
 * registration and the /provider-usage chat command. Split out of
 * lib/index.js; behaviour is unchanged.
 */

import { readJsonWithLimit } from "../providers.js";
import { patchFetch, recordStream, withSession } from "../opencode-session.js";
import { installFailover } from "../failover.js";
import { createDeepseekAccountGate } from "../deepseek-account.js";
import { createFailoverHealthStore } from "../failover-health-store.js";
import {
	COMMAND_NAME,
	CURRENT_VERSION,
	FAILOVER_ROUTE_PATH,
	NPM_PACKAGE,
	PI_AI_ENTRY_SOURCES,
	SETTINGS_ROUTE_PATH,
	UPDATE_CHECK_INTERVAL_MS,
	UPDATE_RETRY_MS,
	USAGE_ROUTE_PATH,
	isEnglishLocale,
	unwrap
} from "./common.js";
import { liveEntryConfig, makeConfigReader, modelRoutes, readDeepseekAccountBalance, usageAliasesFromRoutes } from "./probe.js";
import { PROVIDER_REGISTRY } from "./registry.js";
import { createHostAutoRedeem } from "./auto-redeem.js";
import { collectUsage } from "./usage.js";
import { renderFailoverDetails, renderUsageText } from "./render.js";
import { createRoutes } from "./routes.js";
import { buildUpdateInfo, classifyInstallSpec, readPackageVersion, readProfileInstallSpec } from "./update-info.js";

/**
 * Migration shim: delete a route row this plugin owns but an older build
 * leaked past its fiber. `webServer.register()` returns a disposer rather than
 * owning the row, so a registration made outside `ctx.effect` can outlive a
 * reload and make the next apply fail with a duplicate-route error.
 */
export function dropStaleRoute(ctx, path) {
	try {
		for (const table of [ctx.webServer?.exact, ctx.webServer?.prefixes]) {
			if (table instanceof Map) table.delete(path);
		}
	} catch {
		// fall through: the duplicate-route error is still actionable
	}
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {Record<string, unknown>} config - the resolved plugin config.
 */
export function apply(ctx, config = {}) {
	const readConfig = makeConfigReader(ctx, config);
	const profileDir = typeof process.env.DSH_PROFILE_DIR === "string" && process.env.DSH_PROFILE_DIR.length > 0
		? process.env.DSH_PROFILE_DIR
		: typeof ctx.profileContext?.dir === "string" ? ctx.profileContext.dir : "";

	// Host-side cache: one in-flight promise + a TTL per provider, so several
	// open tabs or the command never hammer the vendor APIs. The key includes
	// the resolved source and the active dsh-opencode-go account, so a settings
	// switch or an account auto-switch never serves the previous account.
	/** @type {Map<string, { at: number, key: string, promise: Promise<any>, pending: boolean, value: any, lastGood?: any }>} */
	const providerCache = new Map();

	/**
	 * Drop the cached reads so the next poll re-reads upstream with the saved
	 * settings, while keeping each provider's last good read: an upstream blip
	 * right after a save must still have numbers to show. The identity check in
	 * `readProvider` keeps a changed account/source from being served the old
	 * account's data.
	 */
	const invalidateProviderCache = () => {
		for (const [id, entry] of providerCache) {
			providerCache.set(id, { at: 0, key: entry.key, promise: undefined, pending: false, value: undefined, lastGood: entry.lastGood });
		}
	};

	// ── automatic failover ─────────────────────────────────────────────────
	// The model-request hook may not await the quota endpoints: it reads the
	// latest snapshot synchronously and only asks for a background refresh when
	// that snapshot is stale. The widget route and the command feed the same
	// snapshot, so a visible widget also keeps failover current.
	/** @type {{ at: number, data: any } | null} */
	let latestUsage = null;
	/** @type {Promise<any> | null} */
	let usageRefresh = null;
	const collectUsageForRuntime = async (force, config = readConfig()) => {
		// One config snapshot per collection: the route already resolved it, and
		// re-reading the loader once per provider made a single poll scan every
		// entry four extra times (and could mix two snapshots in one document).
		const data = await collectUsage(ctx, readConfig, providerCache, force, config);
		latestUsage = { at: Date.now(), data };
		return data;
	};
	const usageSnapshot = () => latestUsage;
	const refreshUsageForRuntime = () => {
		if (usageRefresh !== null) return usageRefresh;
		usageRefresh = collectUsageForRuntime(false).finally(() => {
			usageRefresh = null;
		});
		return usageRefresh;
	};
	// Model-selection write-back: an automatic switch appends a
	// `model/selection` event to the session, so the composer's model picker
	// follows the fallback (and switches back when the primary recovers). Only
	// this session's selection moves — the profile's default model is untouched,
	// and a selection the user picks by hand is never overwritten (the engine
	// listens for those events and stops auto-syncing that session).
	const syncSessionSelection = (sessionId, route, reasoningEffort) => {
		try {
			const agent = ctx.agents?.get?.(sessionId);
			if (agent === null || typeof agent !== "object") return null;
			const session = agent.session;
			if (session === null || typeof session !== "object" || typeof session.append !== "function") return null;
			const selection = { provider: route.provider, model: route.model };
			if (typeof reasoningEffort === "string" && reasoningEffort.length > 0) selection.reasoningEffort = reasoningEffort;
			const event = session.append("model/selection", selection);
			return typeof event?.seq === "number" ? event.seq : null;
		} catch (error) {
			try {
				ctx.logger?.warn?.(`dsh-multi-provider-usage: failover: cannot sync model selection: ${error instanceof Error ? error.message : String(error)}`);
			} catch {
				// logging is best-effort
			}
			return null;
		}
	};
	// The DeepSeek account is pay-as-you-go: a spent wallet reports no usage
	// window, so failover would keep offering it. The gate caches the wallet
	// balance and lets routing skip a known-empty account; the account service
	// is optional, and unknown/failed reads never block anything.
	const deepseekAccountGate = createDeepseekAccountGate({
		logger: ctx.logger,
		readBalance: () => readDeepseekAccountBalance(ctx)
	});
	try {
		const current = readConfig();
		if (current?.failoverEnabled !== false && current?.failoverProactive !== false) {
			void deepseekAccountGate.refresh().catch(() => {});
		}
	} catch {
		// an unreadable config just skips the prewarm; requests refresh later
	}
	let failover = null;
	try {
		// A model-route provider id is user-chosen; the endpoint is not. Map
		// known gateways onto the subscription they bill so a renamed
		// Command Code / GLM / Kimi / MiniMax route still shares quota and
		// health with its usage card.
		const usageAliases = usageAliasesFromRoutes(modelRoutes(ctx));
		failover = installFailover(ctx, {
			readConfig,
			usageAliases,
			// A real probe catches a candidate that is listed but cannot serve
			// a request; it is bounded, cached and marked internal.
			probeCandidates: true,
			accountGate: deepseekAccountGate,
			// Provider ids this host registers; the allowlist drops unknown ids.
			knownProviders: Object.keys(PROVIDER_REGISTRY),
			getUsageSnapshot: usageSnapshot,
			refreshUsage: refreshUsageForRuntime,
			syncSelection: syncSessionSelection,
			// Persist cooldowns next to the profile so a restart does not send
			// the first request into a subscription that is still exhausted.
			healthStore: createFailoverHealthStore(profileDir, ctx.logger),
			logger: ctx.logger
		});
		ctx.effect(() => () => failover.dispose(), "dsh-multi-provider-usage: failover");
	} catch (error) {
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: failover unavailable: ${error instanceof Error ? error.message : String(error)}`);
		} catch {
			// logging is best-effort
		}
	}
	const failoverStatus = () => {
		try {
			return failover?.getStatus?.() ?? { enabled: false };
		} catch {
			return { enabled: false };
		}
	};

	// ── runtime x-opencode-session injection ───────────────────────────────
	// The GO gateway rejects chat-completion requests without
	// `x-opencode-session`. Wrap globalThis.fetch once and stand on the
	// official `llm/stream` waterfall to learn the per-call harness session id.
	// The listener is always registered and re-reads the config on every call,
	// so toggling `injectSessionHeader` hot-applies instead of needing a restart.
	patchFetch();
	try {
		ctx.effect(() => ctx.on("llm/stream", (options, next) => {
			const config = readConfig();
			if (!config.injectSessionHeader) return next();
			const info = {
				provider: options.provider ?? null,
				hasSessionId: options.sessionId !== void 0,
				base: null,
				baseFrom: /** @type {"settings" | "config" | null} */ (null)
			};
			if (options.sessionId === void 0) {
				recordStream(info);
				return next();
			}
			const providers = unwrap(liveEntryConfig(ctx, PI_AI_ENTRY_SOURCES)?.providers);
			const configured = providers?.[options.provider]?.baseURL;
			const fallback = config.opencodeGoBaseUrl;
			const base = typeof configured === "string" && configured.length > 0 ? configured : fallback;
			info.base = typeof base === "string" ? base : null;
			info.baseFrom = typeof configured === "string" && configured.length > 0 ? "settings" : "config";
			recordStream(info);
			if (typeof base !== "string" || base.length === 0) return next();
			return withSession(next(), { sessionId: String(options.sessionId), base });
		}), "dsh-multi-provider-usage: session header");
	} catch {
		// A composition without the llm/stream waterfall still gets the widget
		// and the quota routes; only this optional chat-header fix is lost.
	}

	// ── update check (npm) ─────────────────────────────────────────────────
	// Checks the registry at most once per UPDATE_CHECK_INTERVAL_MS; failures
	// are silent. The plugin only reports — upgrading stays a user action.
	/** @type {{ at: number, latest: string | null, ok: boolean } | null} */
	let updateState = null;
	const checkForUpdate = async (config) => {
		if (!config.updateCheck) return null;
		const now = Date.now();
		// A successful answer is fresh for a day; a failed one (offline, registry
		// down) is retried after an hour instead of hiding behind the daily window.
		if (updateState !== null && now - updateState.at < (updateState.ok ? UPDATE_CHECK_INTERVAL_MS : UPDATE_RETRY_MS)) return updateState;
		const snapshot = { at: now, latest: null, ok: false };
		try {
			const res = await fetch(`https://registry.npmjs.org/${NPM_PACKAGE}/latest`, {
				signal: AbortSignal.timeout(10_000)
			});
			if (res.ok) {
				const json = await readJsonWithLimit(res);
				snapshot.ok = true;
				// Keep the registry's answer as-is: whether it is an update depends
				// on both the running host and the on-disk copy, which
				// `updateInfoOf` compares (a link: checkout can be ahead of DSH).
				if (typeof json?.version === "string") snapshot.latest = json.version;
			}
		} catch {
			// offline / registry hiccup — keep the previous result, refresh later
			snapshot.latest = updateState?.latest ?? null;
		}
		updateState = snapshot;
		return snapshot;
	};
	/**
	 * The install source decides what the badge may offer: DSH's plugin manager
	 * can replace registry and pinned-Git copies, but refuses a `link:`/`file:`
	 * checkout. Read it per request so reinstalling without a restart still
	 * shows up.
	 */
	const updateInfoOf = (config) => {
		const kind = classifyInstallSpec(readProfileInstallSpec(profileDir, NPM_PACKAGE) ?? "");
		return buildUpdateInfo({
			current: CURRENT_VERSION,
			installed: kind === "local" ? readPackageVersion() : CURRENT_VERSION,
			latest: updateState?.latest ?? null,
			kind,
			enabled: Boolean(config.updateCheck)
		});
	};

	// Kick off the first check shortly after boot (non-blocking).
	void checkForUpdate(readConfig()).catch(() => {});

	// ── reset cards that are about to expire ─────────────────────────────────
	// A card nobody uses before its expiry is lost, so the host keeps its own
	// schedule: the widget stops polling in a hidden tab, and this must not
	// depend on anybody looking at the numbers. The heartbeat is owned by this
	// fiber, so a plugin reload stops it with everything else.
	const autoRedeem = createHostAutoRedeem({ ctx, readConfig, providerCache, profileDir });
	try {
		ctx.effect(() => {
			autoRedeem.start();
			return () => autoRedeem.stop();
		}, "dsh-multi-provider-usage: reset-card auto-use");
	} catch (error) {
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: reset-card auto-use unavailable: ${error instanceof Error ? error.message : String(error)}`);
		} catch {
			// logging is best-effort
		}
	}

	// The HTTP handlers live in routes.js; they only see the state above
	// through this explicit dependency object.
	const { handleUsage, handleSettings, handleFailover } = createRoutes({
		ctx,
		readConfig,
		collectUsageForRuntime,
		failover,
		failoverStatus,
		checkForUpdate,
		updateInfoOf,
		invalidateProviderCache,
		autoRedeem
	});

	// Same-origin routes the browser widget and settings page use. Registered
	// through `ctx.effect` so a live plugin reload disposes the previous
	// registrations before the next apply.
	ctx.effect(() => {
		dropStaleRoute(ctx, USAGE_ROUTE_PATH);
		dropStaleRoute(ctx, SETTINGS_ROUTE_PATH);
		dropStaleRoute(ctx, FAILOVER_ROUTE_PATH);
		const owned = [
			{ kind: "exact", path: USAGE_ROUTE_PATH, handler: handleUsage },
			{ kind: "exact", path: SETTINGS_ROUTE_PATH, handler: handleSettings },
			{ kind: "exact", path: FAILOVER_ROUTE_PATH, handler: handleFailover }
		].map((route) => ({
			route,
			dispose: ctx.webServer.register(route)
		}));
		return () => {
			for (const { route, dispose } of owned) {
				// A newer fiber may already own this path. Releasing it only when
				// ours is still current keeps an overlapping reload from deleting
				// the replacement's route.
				try {
					const table = route.kind === "exact" ? ctx.webServer?.exact : ctx.webServer?.prefixes;
					if (table instanceof Map && table.get(route.path) !== route) continue;
				} catch {
					// no introspectable table: fall through to the normal disposer
				}
				if (typeof dispose === "function") dispose();
			}
		};
	}, "dsh-multi-provider-usage: routes");

	// Chat command so the numbers are reachable from a conversation too. Owned
	// by this fiber; a duplicate left by an older build only warns.
	try {
		ctx.effect(
			() => ctx.commands.register({
				name: COMMAND_NAME,
				description: "show OpenCode GO / Command Code / GLM Code Plan / Kimi Code / MiniMax quota windows",
				handler: async (invocation) => {
					try {
						const config = readConfig();
						const words = String(invocation?.rawInput ?? "").trim().split(/\s+/).filter(Boolean);
						if (words[0] === "failover") {
							if (words[1] === "reset") {
								failover?.resetHealth?.();
								return {
									kind: "success",
									text: isEnglishLocale(config.locale) ? "Failover health reset." : "自动切换健康状态已重置。"
								};
							}
							return { kind: "success", text: renderFailoverDetails(failoverStatus(), config.locale) };
						}
						const data = await collectUsageForRuntime(false);
						data.failover = failoverStatus();
						let text = renderUsageText(data, config.locale);
						const update = updateInfoOf(config);
						if (update.restartRequired) {
							// A linked checkout already has the newer code: DSH only needs
							// to reload it, and the plugin manager cannot help.
							text += isEnglishLocale(config.locale)
								? `\n\nThe local checkout is at v${update.installed} (running v${update.current}); restart DSH to load it.`
								: `\n\n本地检出版本已是 v${update.installed}（运行中 v${update.current}）；重启 DSH 后加载。`;
						}
						if (update.available && update.latest !== null) {
							text += isEnglishLocale(config.locale)
								? update.managed === false
									? `\n\nNewer release v${update.latest} — this copy is linked from a local checkout. Update the checkout and restart DSH.`
									: `\n\nUpdate available: v${update.latest} — update it from DSH's plugin manager or the plugin market (or run \`dsh plugin --profile <profile> add ${NPM_PACKAGE}@latest\`).`
								: update.managed === false
									? `\n\n发现新版本 v${update.latest} — 当前是本地链接安装，请在检出目录更新后重启 DSH。`
									: `\n\n发现新版本 v${update.latest} — 请在 DSH 插件管理器或插件市场中更新（也可执行 \`dsh plugin --profile <profile> add ${NPM_PACKAGE}@latest\`）。`;
						}
						return { kind: data.ok ? "success" : "error", text };
					} catch (error) {
						return { kind: "error", text: error instanceof Error ? error.message : String(error) };
					}
				}
			}),
			"dsh-multi-provider-usage: command"
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (!/already registered/i.test(message)) throw error;
		try {
			ctx.logger?.warn?.(`dsh-multi-provider-usage: /${COMMAND_NAME} is still owned by a previous instance; the widget keeps working and a restart restores the command`);
		} catch {
			// logging is best-effort
		}
	}
}
