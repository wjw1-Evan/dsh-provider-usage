// @ts-check
/**
 * dsh-multi-provider-usage - host half: the same-origin HTTP routes (usage,
 * settings + detection) and their Host/Origin fence. Split out of lib/index.js;
 * behaviour is unchanged.
 */

import { createHash } from "node:crypto";
import {
	DEFAULT_DEEPSEEK_BASE_URL,
	GLM_BIGMODEL_BASE_URL,
	GLM_ZAI_BASE_URL,
	KIMI_HOSTS,
	KIMI_REGIONS,
	MINIMAX_HOSTS,
	MINIMAX_REGIONS,
	PROVIDER_IDS,
	isValidApiKeyEnvName,
	isValidBaseUrl,
	providerInfo,
	readCommandCodeAuthFile
} from "../providers.js";
import { opencodeConsoleStatus } from "../opencode-console.js";
import { sessionDiag, sessionHeaderCount } from "../opencode-session.js";
import { USAGE_ROUTE_PATH, namespace } from "./common.js";
import { GLM_REGIONS, GLM_RESET_AUTO_USE_LEADS, balanceThresholds, normalizePrimaryAccounts, normalizeProviderOrder } from "./normalize.js";
import {
	deepseekAccountService,
	glmCredentialRefs,
	glmModelRouteRefs,
	glmRegionHintFor,
	kimiCredentialRefs,
	kimiModelRouteRefs,
	kimiRegionHintFor,
	makeCredentialResolver,
	makeWarn,
	minimaxCredentialRefs,
	minimaxModelRouteRefs,
	minimaxRegionHintFor,
	opencodeGoProbe,
	opencodeGoVersion,
	publicOpencodeGoProbe
} from "./probe.js";
import { detectExtras, discoveryTimeout, effectiveExtras, hostExtras } from "./extra-settings.js";
import { credentialRefsFor, providerEnabled } from "./registry.js";
import { accountFamily } from "../providers/accounts.js";
import { startupPatch } from "./startup.js";
import { truncateErrorText } from "./usage.js";

/**
 * Build the HTTP handlers for one apply() call.
 *
 * Every value a handler closes over is passed in, so this module never has to
 * import apply.js (the host import graph stays acyclic).
 * @param {{
 *   ctx: any,
 *   readConfig: () => Record<string, any>,
 *   collectUsageForRuntime: (force: boolean) => Promise<any>,
 *   checkForUpdate: (config: Record<string, any>) => Promise<any>,
 *   updateInfoOf: (config: Record<string, any>) => {
 *     current: string,
 *     installed: string,
 *     available: boolean,
 *     latest: string | null,
 *     managed: boolean | null,
 *     restartRequired: boolean
 *   },
 *   invalidateProviderCache: () => void,
 *   autoRedeem?: { decorate: (providers: any) => any, invalidateConfig?: () => void } | null
 * }} deps
 */
export function createRoutes({
	ctx,
	readConfig,
	collectUsageForRuntime,
	checkForUpdate,
	updateInfoOf,
	invalidateProviderCache,
	autoRedeem = null
}) {
	/** JSON response helper shared by the usage and settings routes. */
	const sendJson = (res, statusCode, body) => {
		res.statusCode = statusCode;
		res.setHeader("content-type", "application/json; charset=utf-8");
		res.setHeader("cache-control", "no-store");
		res.end(JSON.stringify(body));
	};

	/** RFC 7232 If-None-Match comparison: any listed tag equal to ours counts. */
	const etagMatches = (header, etag) => {
		if (typeof header !== "string" || header.length === 0) return false;
		return header.split(",").some((part) => {
			const tag = part.trim();
			return tag === etag || tag === `W/${etag}` || tag === "*";
		});
	};

	// ── same-origin / Host fence ───────────────────────────────────────────
	// Both routes are registered on the root web server, outside DSH's `/api`
	// transport, so they do not inherit its Host/Origin fence. This mirrors that
	// fence (`isTrustedApiRequest` in @deepseek-ai/dsh-client-connection): the
	// Host must be ours — loopback, or an authority the deployment declares —
	// `sec-fetch-site: cross-site` is refused, and an attached Origin must name
	// the same authority as the Host. The Host allow-list is what closes DNS
	// rebinding (a rebound page forges Host and Origin together); the Origin
	// agreement is what closes a plain cross-site request.
	//
	// `trustedHosts` is the connection service's list (the Web composition puts
	// the LAN IP literals there). Without that service the list is simply empty
	// — never skipped: DSH's own fence (`isTrustedApiRequest`) admits loopback,
	// the listener's bind address and the declared authorities whether or not
	// the service is mounted, and a rebound page that forges Host and Origin
	// together must not gain the settings route only because a composition
	// omits the service. The bind address (`webServer.host`) is admitted on any
	// port exactly like DSH admits it: a browser dialing that literal sends it
	// as Host, and the literal is no rebinding target.
	const connectionTrustedHosts = () => {
		try {
			const connection = typeof ctx.get === "function" ? ctx.get("connection") : null;
			const hosts = connection?.trustedHosts;
			return Array.isArray(hosts) ? hosts.filter((host) => typeof host === "string" && host.length > 0) : null;
		} catch {
			return null;
		}
	};
	/** The listener's own bind address, when the web server declares one. */
	const bindHost = () => {
		try {
			const host = ctx.webServer?.host;
			return typeof host === "string" && host.trim() !== "" ? host.trim() : undefined;
		} catch {
			return undefined;
		}
	};
	const isLoopbackHostname = (hostname) => {
		if (hostname === "localhost" || hostname === "[::1]") return true;
		const parts = hostname.split(".");
		return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
	};
	const matchesTrustedHost = (hostUrl, trustedHosts) => trustedHosts.some((entry) => {
		let entryUrl;
		try {
			entryUrl = new URL(`http://${entry}`);
		} catch {
			return false;
		}
		// An entry with an explicit port matches that exact authority; a
		// port-less entry matches the hostname on any port (the shape the CLI
		// derives for LAN serving, where the port may be OS-assigned).
		return entryUrl.port === "" ? entryUrl.hostname === hostUrl.hostname : entryUrl.host === hostUrl.host;
	});
	/** Whether the Host names the listener's own bind address (any port, any `%zone` id). */
	const isBindAddress = (hostUrl, bind) => {
		if (bind === undefined) return false;
		const zoneAt = bind.indexOf("%");
		const address = zoneAt === -1 ? bind : bind.slice(0, zoneAt);
		try {
			return new URL(`http://${address.includes(":") ? `[${address}]` : address}`).hostname === hostUrl.hostname;
		} catch {
			return false;
		}
	};
	const sameOrigin = (req) => {
		const host = req.headers?.host;
		if (typeof host !== "string" || host.length === 0) return false;
		let hostUrl;
		try {
			hostUrl = new URL(`http://${host}`);
		} catch {
			return false;
		}
		const trustedHosts = connectionTrustedHosts() ?? [];
		if (!isLoopbackHostname(hostUrl.hostname) && !matchesTrustedHost(hostUrl, trustedHosts) && !isBindAddress(hostUrl, bindHost())) return false;
		if (req.headers?.["sec-fetch-site"] === "cross-site") return false;
		const origin = req.headers?.origin;
		if (typeof origin !== "string" || origin.length === 0) return true;
		try {
			return new URL(origin).host === hostUrl.host;
		} catch {
			return false;
		}
	};
	const refuseCrossOrigin = (res) => sendJson(res, 403, { ok: false, error: "cross-origin request refused" });

	const handleUsage = async (req, res) => {
		try {
			if (req.method !== "GET" && req.method !== "HEAD") {
				sendJson(res, 405, { ok: false, error: "method not allowed" });
				return;
			}
			if (!sameOrigin(req)) {
				refuseCrossOrigin(res);
				return;
			}
			const config = readConfig();
			const url = new URL(req.url ?? USAGE_ROUTE_PATH, "http://127.0.0.1");
			const force = url.searchParams.get("refresh") === "1" || url.searchParams.get("force") === "1";
			void checkForUpdate(config).catch(() => {});
			const data = await collectUsageForRuntime(force, config);
			// The reset-card view is attached per response: it changes when a card
			// is spent, not when the quota was read, and the cached objects stay
			// as the collectors wrote them.
			const providers = autoRedeem !== null ? autoRedeem.decorate(data.providers) : data.providers;
			// An empty provider list is the configured "nothing enabled" state,
			// not a failure: it answers 200 so the widget renders its own
			// localized empty hint instead of an error line.
			const status = providers.length === 0 || data.ok || providers.some((provider) => provider.status === "ok") ? 200 : 502;
			// One diagnostics snapshot for the whole payload: `sessionDiag()`
			// copies the last stream observation and is otherwise identical across
			// the three places this response reports it.
			const diag = sessionDiag();
			const payload = {
				...data,
				providers,
				providerOrder: config.providerOrder,
				// The client paints the low-balance tone with these; they are
				// settings, so they travel with every usage document.
				thresholds: balanceThresholds(config),
				update: updateInfoOf(config),
				// `active` also reflects whether the fetch wrapper is still installed:
				// a later plugin that replaces globalThis.fetch silently disables it.
				sessionHeader: {
					active: config.injectSessionHeader,
					// Whether the fetch wrapper is still the installed globalThis.fetch: a
					// later plugin that replaces fetch silently disables the injection.
					installed: diag.active === true,
					installReason: diag.reason ?? null,
					count: sessionHeaderCount(),
					diag
					}
			};
			if (status !== 200) {
				sendJson(res, status, payload);
				return;
			}
			// Negotiated caching: an unchanged document answers 304 with no body,
			// so idle and multi-tab clients stop re-downloading the same JSON.
			// The tag covers the quota document only: the live session-header
			// counters (count / diag / lastStream) move on their own schedule, and
			// folding them in would invalidate the document on every chat turn —
			// defeating both the 304 and the idle poll backoff built on it. The
			// response body still carries them.
			const body = JSON.stringify(payload);
			// Derived estimates move on their own clock (elapsedDays and
			// runsOutInDays are floats recomputed from Date.now()), so they are
			// left out of the tag too: otherwise every Command Code poll is a
			// fresh document and the 304 can never hit.
			const tagSource = JSON.stringify({
				...payload,
				providers: payload.providers.map((provider) => {
					if (provider === null || typeof provider !== "object") return provider;
					if (provider.meta === null || typeof provider.meta !== "object") return provider;
					const { projection: _projection, ...stableMeta } = provider.meta;
					return { ...provider, meta: stableMeta };
				}),
				sessionHeader: { active: payload.sessionHeader.active }
			});
			const etag = `"${createHash("sha1").update(tagSource).digest("hex")}"`;
			if (etagMatches(req.headers?.["if-none-match"], etag)) {
				res.statusCode = 304;
				res.setHeader("etag", etag);
				res.end();
				return;
			}
			res.statusCode = 200;
			res.setHeader("content-type", "application/json; charset=utf-8");
			res.setHeader("cache-control", "no-store");
			res.setHeader("etag", etag);
			res.end(body);
		} catch (error) {
			// The catch exists to always answer, so a second config failure must
			// not turn into a rejected handler (the request would never be answered).
			let providerOrder = [];
			try {
				providerOrder = readConfig().providerOrder;
			} catch {
				// the config read itself failed: answer the error document anyway
			}
			sendJson(res, 502, {
				ok: false,
				error: truncateErrorText(error instanceof Error ? error.message : String(error)),
				providers: [],
				enabled: [],
				providerOrder,
				fallback: error?.fallback ?? null
			});
		}
	};

	// ── settings page support ──────────────────────────────────────────────
	// DSH 2.x keys a plugin's settings page by its profile entry id and only
	// exposes volatile fields through `settings.describe()`. The custom page
	// persists through this route, so it works even when the auto-generated
	// "Plugin configuration" form is the only other view.
	const settingsServiceNow = () => {
		try {
			return typeof ctx.get === "function" ? ctx.get("settings") : null;
		} catch {
			return null;
		}
	};
	const settingsNamespaceNow = () => {
		try {
			const id = ctx?.fiber?.entry?.options?.id;
			if (typeof id === "string" && id.length > 0) return id;
		} catch {
			// a fiber with no owning entry falls back to the exported namespace
		}
		return namespace;
	};
	const settingsDescriptorNow = (settings, ns) => {
		try {
			return (settings.describe({ redactSecrets: true }) ?? []).find((entry) => entry.ns === ns) ?? null;
		} catch {
			return null;
		}
	};

	/**
	 * The vendors that sell one plan on two hosts (GLM, Kimi Code, MiniMax) and
	 * where their detection reads each setting.
	 */
	const TWO_HOST_PROVIDERS = Object.freeze({
		glm: {
			enabledKey: "glmEnabled",
			field: "glmApiKeyEnv",
			regionKey: "glmRegion",
			baseUrlKey: "glmBaseUrl",
			refs: glmCredentialRefs,
			routeRefs: glmModelRouteRefs,
			regionHintFor: glmRegionHintFor,
			hosts: { zai: GLM_ZAI_BASE_URL, bigmodel: GLM_BIGMODEL_BASE_URL }
		},
		kimi: {
			enabledKey: "kimiEnabled",
			field: "kimiApiKeyEnv",
			regionKey: "kimiRegion",
			baseUrlKey: "kimiBaseUrl",
			refs: kimiCredentialRefs,
			routeRefs: kimiModelRouteRefs,
			regionHintFor: kimiRegionHintFor,
			hosts: { ...KIMI_HOSTS }
		},
		minimax: {
			enabledKey: "minimaxEnabled",
			field: "minimaxApiKeyEnv",
			regionKey: "minimaxRegion",
			baseUrlKey: "minimaxBaseUrl",
			refs: minimaxCredentialRefs,
			routeRefs: minimaxModelRouteRefs,
			regionHintFor: minimaxRegionHintFor,
			hosts: { ...MINIMAX_HOSTS }
		}
	});

	/**
	 * Detection for one two-host vendor: which credential answers, where it
	 * came from, and which host the region setting — or, in auto mode, the
	 * model route configured in Models — asks first. Both are reported so the
	 * settings page can say more than a bare "auto-detect" on a machine that
	 * carries two keys.
	 */
	const detectTwoHost = async (id, config, spec) => {
		const resolver = makeCredentialResolver(ctx);
		const refs = spec.refs(ctx, config);
		const credential = await resolver(refs);
		const routed = spec.routeRefs(ctx);
		const pinned = config[spec.field + "Chosen"] === true && credential !== null && credential.ref === config[spec.field];
		const credentialSource = credential === null ? null : pinned ? "configured" : routed.includes(credential.ref) ? "route" : "fallback";
		const hint = credential === null ? null : spec.regionHintFor(ctx, credential.ref);
		const region = config[spec.regionKey];
		return {
			id,
			name: providerInfo(id).name,
			enabled: config[spec.enabledKey],
			configured: credential !== null,
			credentialRef: credential?.ref ?? refs[0] ?? "",
			source: credential === null ? null : `credential:${credential.ref}`,
			region,
			baseUrl: config[spec.baseUrlKey] || spec.hosts[region] || null,
			...(credentialSource === null ? {} : { credentialSource }),
			...(hint === null ? {} : { regionHint: hint.kind, regionHintFrom: hint.source })
		};
	};

	/**
	 * Non-network detection snapshot for the settings page and diagnostics.
	 * It resolves credentials only to answer "is this provider configured?";
	 * values never leave this function.
	 */
	const detectProvider = async (id, config) => {
		const resolver = makeCredentialResolver(ctx);
		if (id === "opencode-go") {
			const { info, service, probe } = opencodeGoProbe(ctx);
			const refs = credentialRefsFor(id, config, info, ctx);
			const credential = await resolver(refs);
			const integration = config.opencodeGoSource === "opencode-go"
				? (info.found && info.enabled !== false && service !== null)
				: false;
			const fallback = config.opencodeGoSource === "opencode-go" && !integration
				? {
					from: "opencode-go",
					reason: !info.found ? "not-installed" : info.enabled === false ? "entry-disabled" : "service-unavailable",
					message: !info.found
						? "dsh-opencode-go is not installed, or its profile entry is inactive"
						: info.enabled === false
							? "dsh-opencode-go is installed but disabled in this profile"
							: "dsh-opencode-go does not expose the opencodeGoUsage service (unsupported version)"
				}
				: null;
			let consoleInfo = { enabled: config.opencodeConsoleEnabled, configured: false, source: null, orgId: null, error: null };
			try {
				consoleInfo = await opencodeConsoleStatus({
					warn: makeWarn(ctx),
					config: {
						enabled: config.opencodeConsoleEnabled,
						apiKeyEnv: config.opencodeConsoleApiKeyEnv,
						orgId: config.opencodeConsoleOrgId,
						authFile: config.opencodeConsoleAuthFile,
						dbFile: config.opencodeConsoleDbFile
					},
					resolveCredential: resolver
				});
			} catch (error) {
				consoleInfo = {
					enabled: config.opencodeConsoleEnabled,
					configured: false,
					source: null,
					orgId: null,
					error: error instanceof Error ? error.message : String(error)
				};
			}
			return {
				id,
				name: providerInfo(id).name,
				enabled: config.opencodeGoEnabled,
				configured: integration || credential !== null,
				credentialRef: credential?.ref ?? refs[0] ?? null,
				source: integration ? "opencode-go" : "builtin",
				requested: config.opencodeGoSource,
				account: info.account,
				accounts: info.accounts,
				version: opencodeGoVersion(),
				entryFound: info.found,
				entryEnabled: info.enabled,
				service: service !== null,
				compatible: integration,
				fallback,
				console: consoleInfo,
				opencodeGo: {
					...publicOpencodeGoProbe(probe),
					service: service !== null,
					compatible: integration,
					account: info.account,
					accounts: info.accounts
				}
			};
		}
		if (id === "command-code") {
			const credential = await resolver(credentialRefsFor(id, config, null, ctx));
			const authFile = readCommandCodeAuthFile(config.commandCodeAuthFile);
			return {
				id,
				name: providerInfo(id).name,
				enabled: config.commandCodeEnabled,
				configured: credential !== null || authFile !== null,
				credentialRef: credential?.ref ?? config.commandCodeApiKeyEnv,
				source: credential !== null ? "credential" : authFile !== null ? "auth-file" : null,
				authFile: authFile?.path ?? null,
				account: authFile?.userName ? { ref: authFile.path, id: null, name: authFile.userName } : null
			};
		}
		if (id === "deepseek") {
			// The DSH account (Platform grant) is what the harness's own account
			// page shows; an API key is only the fallback for hosts without it.
			const service = deepseekAccountService(ctx);
			let accountState = null;
			if (service !== null && typeof service.getState === "function") {
				try {
					accountState = await service.getState();
				} catch {
					accountState = null;
				}
			}
			const signedIn = accountState !== null && accountState.status === "credential-stored";
			const credential = await resolver(credentialRefsFor(id, config, null, ctx));
			return {
				id,
				name: providerInfo(id).name,
				enabled: config.deepseekEnabled,
				configured: signedIn || credential !== null,
				credentialRef: signedIn ? "deepseek-account" : credential?.ref ?? config.deepseekApiKeyEnv,
				source: signedIn ? "account" : credential === null ? null : "credential",
				baseUrl: config.deepseekBaseUrl || DEFAULT_DEEPSEEK_BASE_URL
			};
		}
		return detectTwoHost(id, config, TWO_HOST_PROVIDERS[id]);
	};

	const detectionPayload = async () => {
		const config = readConfig();
		const extras = detectExtras(ctx).catch(() => null);
		const entries = await Promise.all(PROVIDER_IDS.map(async (id) => {
			try {
				return [id, await discoveryTimeout(detectProvider(id, config))];
			} catch (error) {
				return [id, {
					id,
					name: providerInfo(id).name,
					enabled: providerEnabled(id, config),
					configured: false,
					error: error instanceof Error ? error.message : String(error)
				}];
			}
		}));
		return {
			providerOrder: config.providerOrder,
			providers: Object.fromEntries(entries),
			extras: await extras,
			enabled: PROVIDER_IDS.filter((id) => providerEnabled(id, config)),
			locale: config.locale
		};
	};

	/** Hard cap on one settings request body, in bytes (not UTF-16 code units). */
	const MAX_REQUEST_BODY_BYTES = 64_000;
	const readRequestBody = async (req) => {
		const chunks = [];
		let bytes = 0;
		for await (const chunk of req) {
			// Keep the raw bytes: decoding each chunk on its own corrupts a
			// multi-byte character split across two chunks.
			const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
			bytes += buffer.length;
			if (bytes > MAX_REQUEST_BODY_BYTES) {
				const error = new Error("request body too large");
				// The settings handler maps this to 413 instead of "invalid JSON".
				error.status = 413;
				throw error;
			}
			chunks.push(buffer);
		}
		return Buffer.concat(chunks).toString("utf8");
	};

	/** Validate and whitelist a settings patch; returns null when nothing valid is present. */
	const cleanSettingsPatch = (input) => {
		if (input === null || typeof input !== "object" || Array.isArray(input)) return null;
		const patch = {};
		const bools = ["deepseekEnabled", "opencodeGoEnabled", "opencodeConsoleEnabled", "commandCodeEnabled", "glmEnabled", "glmResetAutoUse", "kimiEnabled", "minimaxEnabled", "updateCheck", "injectSessionHeader"];
		for (const key of bools) {
			if (typeof input[key] === "boolean") patch[key] = input[key];
		}
		if (input.opencodeGoSource === "opencode-go" || input.opencodeGoSource === "builtin") {
			patch.opencodeGoSource = input.opencodeGoSource;
		}
		if (Array.isArray(input.providerOrder)) patch.providerOrder = normalizeProviderOrder(input.providerOrder);
		if (GLM_REGIONS.includes(input.glmRegion)) patch.glmRegion = input.glmRegion;
		if (KIMI_REGIONS.includes(input.kimiRegion)) patch.kimiRegion = input.kimiRegion;
		if (MINIMAX_REGIONS.includes(input.minimaxRegion)) patch.minimaxRegion = input.minimaxRegion;
		if (GLM_RESET_AUTO_USE_LEADS.includes(input.glmResetAutoUseBefore)) patch.glmResetAutoUseBefore = input.glmResetAutoUseBefore;
		const strings = [
			"deepseekApiKeyEnv",
			"deepseekBaseUrl",
			"opencodeGoApiKeyEnv",
			"opencodeGoBaseUrl",
			"opencodeConsoleApiKeyEnv",
			"opencodeConsoleOrgId",
			"opencodeConsoleAuthFile",
			"opencodeConsoleDbFile",
			"opencodeConsoleBaseUrl",
			"commandCodeApiKeyEnv",
			"commandCodeBaseUrl",
			"commandCodeAuthFile",
			"glmApiKeyEnv",
			"glmBaseUrl",
			"kimiApiKeyEnv",
			"kimiBaseUrl",
			"minimaxApiKeyEnv",
			"minimaxBaseUrl"
		];
		// Where credentials end up is a security setting, not a free-text one: a
		// base URL must be https (or a loopback http) without user info, query or
		// fragment, and an env name must be a plain identifier. Anything else is
		// dropped from the patch rather than normalized into something else.
		// The empty string is a real value, not an invalid one: it unsets the
		// override so the automatic choice applies again (the schema default for
		// a credential ref, the region/route default for a base URL). The settings
		// page clears a credential field exactly that way, so rejecting "" here
		// would make "back to auto" unsaveable.
		const baseUrlKeys = new Set(["deepseekBaseUrl", "opencodeGoBaseUrl", "opencodeConsoleBaseUrl", "commandCodeBaseUrl", "glmBaseUrl", "kimiBaseUrl", "minimaxBaseUrl"]);
		const apiKeyEnvKeys = new Set(["deepseekApiKeyEnv", "opencodeGoApiKeyEnv", "opencodeConsoleApiKeyEnv", "commandCodeApiKeyEnv", "glmApiKeyEnv", "kimiApiKeyEnv", "minimaxApiKeyEnv"]);
		for (const key of strings) {
			const value = input[key];
			if (typeof value !== "string" || value.length > 500 || /[\r\n]/.test(value)) continue;
			const trimmed = value.trim();
			const unset = trimmed === "";
			if (baseUrlKeys.has(key) && !unset && !isValidBaseUrl(trimmed)) continue;
			if (apiKeyEnvKeys.has(key) && !unset && !isValidApiKeyEnvName(trimmed)) continue;
			patch[key] = trimmed;
		}
		if (typeof input.cacheMs === "number" && Number.isFinite(input.cacheMs) && input.cacheMs >= 0 && input.cacheMs <= 3_600_000) {
			patch.cacheMs = Math.round(input.cacheMs);
		}
		return Object.keys(patch).length === 0 ? null : patch;
	};

	const handleSettings = async (req, res) => {
		const method = req.method ?? "GET";
		if (method !== "GET" && method !== "POST") {
			res.statusCode = 405;
			res.end();
			return;
		}
		// The read side exposes the settings document and the detect snapshot
		// (credential refs, account names, auth-file paths), so it is fenced
		// exactly like the write side.
		if (!sameOrigin(req)) {
			refuseCrossOrigin(res);
			return;
		}
		const settings = settingsServiceNow();
		if (settings === null) {
			sendJson(res, 503, { ok: false, error: "the settings service is not available in this composition" });
			return;
		}
		const ns = settingsNamespaceNow();
		const descriptor = settingsDescriptorNow(settings, ns);
		if (descriptor === null) {
			sendJson(res, 503, {
				ok: false,
				namespace: ns,
				error: `settings namespace "${ns}" is not registered`,
				hint: "DSH derives this page from the plugin's exported Config; it must be active and declare at least one volatile field. Restart DSH after upgrading, and check that the profile entry id matches."
			});
			return;
		}
		if (method === "GET") {
			let detection = null;
			try {
				detection = await detectionPayload();
			} catch {
				detection = null;
			}
			sendJson(res, 200, {
				ok: true,
				namespace: descriptor.ns,
				revision: descriptor.revision ?? 0,
				extraAccounts: effectiveExtras(descriptor.value?.extraAccounts ?? readConfig().extraAccounts),
				value: descriptor.value ?? {},
				base: descriptor.base ?? {},
				user: descriptor.user ?? {},
				detection
			});
			return;
		}

		let rawBody;
		try {
			rawBody = await readRequestBody(req);
		} catch (error) {
			if (error?.status === 413) {
				sendJson(res, 413, { ok: false, error: "request body too large" });
				return;
			}
			sendJson(res, 400, { ok: false, error: "could not read request body" });
			return;
		}
		let body;
		try {
			body = JSON.parse(rawBody || "{}");
		} catch {
			sendJson(res, 400, { ok: false, error: "invalid JSON body" });
			return;
		}
		const requestedRevision = body?.expectedRevision;
		if (requestedRevision !== undefined && requestedRevision !== null
			&& !(Number.isInteger(requestedRevision) && requestedRevision >= 0)) {
			sendJson(res, 400, { ok: false, error: "expectedRevision must be a non-negative integer" });
			return;
		}
		const expectedRevision = requestedRevision === null || requestedRevision === undefined ? undefined : requestedRevision;
		let patch = cleanSettingsPatch(body?.patch);
		if (body?.patch && Object.hasOwn(body.patch, "primaryAccounts")) {
			try { patch = { ...patch, primaryAccounts: normalizePrimaryAccounts(body.patch.primaryAccounts) }; }
			catch (error) {
				sendJson(res, 400, { ok: false, error: error.message });
				return;
			}
		}
		if (body?.patch && Object.hasOwn(body.patch, "extraAccounts")) {
			try {
				const extraAccounts = hostExtras(body.patch.extraAccounts);
				patch = { ...patch, extraAccounts };
				const previous = effectiveExtras(descriptor.value?.extraAccounts ?? readConfig().extraAccounts);
				const ignored = new Set(descriptor.value?.ignoredProviders ?? []);
				for (const row of previous.accounts) ignored.add(accountFamily(row.vendor));
				for (const row of extraAccounts.accounts) ignored.delete(accountFamily(row.vendor));
				if (ignored.size || descriptor.value?.ignoredProviders?.length) patch.ignoredProviders = [...ignored];
			}
			catch (error) {
				sendJson(res, 400, { ok: false, error: error.message });
				return;
			}
		}
		if (patch === null) {
			sendJson(res, 400, { ok: false, error: "missing or invalid patch object" });
			return;
		}
		try {
			await settings.update(ns, patch, expectedRevision);
			invalidateProviderCache();
			// A changed switch or lead must reach the schedule before its next
			// quiet check, not a minute later.
			autoRedeem?.invalidateConfig?.();
			const next = settingsDescriptorNow(settings, ns);
			let detection = null;
			try {
				detection = await detectionPayload();
			} catch {
				detection = null;
			}
			sendJson(res, 200, { ok: true, revision: next?.revision ?? 0, detection });
		} catch (error) {
			if (error?.code === "SETTINGS_CONFLICT" || error?.name === "SettingsConflictError") {
				sendJson(res, 409, {
					ok: false,
					conflict: true,
					currentRevision: error.actual,
					error: "设置已被其他会话修改，请重新加载后再保存。"
				});
				return;
			}
			sendJson(res, 400, { ok: false, error: String(error?.message ?? error).slice(0, 500) });
		}
	};

	const discover = async active => {
		const settings = settingsServiceNow();
		const ns = settingsNamespaceNow();
		const descriptor = settings && settingsDescriptorNow(settings, ns);
		if (!descriptor || descriptor.revision == null) return;
		const patch = await startupPatch(ctx, descriptor, readConfig(), detectProvider);
		if (active() && Object.keys(patch).length) await settings.update(ns, patch, descriptor.revision);
	};
	return { handleUsage, handleSettings, discover };
}
