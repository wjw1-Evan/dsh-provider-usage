// @ts-check
/**
 * dsh-multi-provider-usage — host half.
 *
 * One DSH plugin that watches the quotas of five coding-plan providers:
 *
 *   - OpenCode GO      — official `/v1/usage` endpoint, or the live
 *                        `dsh-opencode-go` service when it is available;
 *   - Command Code     — `/alpha/billing/*` and `/alpha/usage/summary`;
 *   - GLM Code Plan    — Z.ai / BigModel `/api/monitor/usage/quota/limit`;
 *   - Kimi Code        — kimi.com / kimi.ai `/coding/v1/usages`;
 *   - MiniMax          — minimax.io / minimaxi.com / minimax.cn
 *                        `/backend/account/token_plan/remains_percent`.
 *
 * The host exposes same-origin routes so the browser widget never sees an API
 * key and no CORS is involved:
 *
 *   - `GET  /provider-usage/usage`     — all enabled providers, canonical shape.
 *   - `GET  /provider-usage/settings`  — redacted settings + non-network detection.
 *   - `POST /provider-usage/settings`  — whitelisted settings updates.
 *
 * It also registers the `/provider-usage` chat command, the sidebar widget
 * (through the official `sidebar.footer.action` slot) and a bundle settings
 * page (`plugins.bundle.config`), mirroring dsh-opencode-go-usage.
 *
 * Installation / configuration (official DSH flows):
 *   - Install: `dsh plugin --profile web add dsh-multi-provider-usage` — the
 *     `dsh.bundle.patch` declaration makes the CLI reconcile this package into
 *     the profile's bundle layer stack automatically (no manual patch edits).
 *   - Configure: the loader picks the exported `Config` schema up by itself.
 *     Every field is `.volatile()`, so Settings → Plugins → Plugin
 *     configuration exposes it and edits hot-apply. The API keys themselves
 *     live in the credentials domain (credential refs), never in settings.
 *
 * Credential discovery is deliberately forgiving:
 *   - OpenCode GO: configured ref, then the dsh-opencode-go active account ref,
 *     then OPENCODE_GO_API_KEY / OPENCODE_API_KEY.
 *   - Command Code: configured ref, then COMMANDCODE_API_KEY, then
 *     `~/.commandcode/auth.json` written by the Command Code CLI.
 *   - GLM: an explicitly configured ref, then the credential of the configured
 *     GLM model route (so a China and an international key can coexist), then
 *     ZAI_CODING_CN_API_KEY / ZAI_API_KEY / ZHIPU_API_KEY / GLM_API_KEY /
 *     BIGMODEL_API_KEY.
 *   - Kimi Code: an explicitly configured ref, then the credential of the
 *     configured `kimi-coding` model route, then KIMI_API_KEY.
 *   - MiniMax: an explicitly configured ref, then the credential of the
 *     configured `minimax` / `minimax-cn` model routes, then MINIMAX_API_KEY /
 *     MINIMAX_CN_API_KEY.
 */

import { PROVIDERS, PROVIDER_IDS } from "./providers.js";
import {
	COMMAND_NAME,
	CURRENT_VERSION,
	SETTINGS_ROUTE_PATH,
	USAGE_ROUTE_PATH
} from "./host/common.js";

// The public surface is exactly the names the loader, the client half and the
// tests consume; the implementation now lives under lib/host/.
export { name, inject, namespace } from "./host/common.js";
export {
	GLM_REGIONS,
	GLM_RESET_AUTO_USE_LEADS,
	KIMI_REGIONS,
	MINIMAX_REGIONS,
	OPENCODE_GO_SOURCES,
	Config,
	normalizeGlmRegion,
	normalizeGlmResetAutoUseBefore,
	normalizeKimiRegion,
	normalizeMinimaxRegion,
	normalizeOpencodeGoSource,
	normalizeProviderOrder
} from "./host/normalize.js";
export { PROVIDER_REGISTRY } from "./host/registry.js";
export { apply } from "./host/apply.js";

/** Exposed for tests and diagnostics. */
export const PROVIDER_USAGE_INFO = {
	providers: PROVIDERS,
	providerIds: PROVIDER_IDS,
	usageRoute: USAGE_ROUTE_PATH,
	settingsRoute: SETTINGS_ROUTE_PATH,
	commandName: COMMAND_NAME,
	currentVersion: CURRENT_VERSION
};
