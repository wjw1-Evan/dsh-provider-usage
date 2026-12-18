// @ts-check
/**
 * dsh-multi-provider-usage — OpenCode console helper (balance and token usage).
 *
 * OpenCode GO quota, OpenCode Zen's prepaid balance and the account's token
 * usage are served by different APIs:
 *
 *   - `GET {gateway}/v1/usage`          — GO plan windows (already used above);
 *   - `GET https://opencode.ai/console/api/billing/status` — the account's
 *     prepaid / top-up balance (`balanceMicroCents` / `availableMicroCents`);
 *   - `GET https://opencode.ai/console/api/v2/usage/export?range=90d` — the
 *     daily CSV export, filtered to the plan period, which supplies the GO
 *     card's monthly token total.
 *
 * The console endpoint needs the OpenCode **console** OAuth token, not the GO
 * API key. This module resolves that token, in priority order:
 *
 *   1. a DSH credential ref (`opencodeConsoleApiKeyEnv`);
 *   2. OpenCode's local database (`opencode.db`, `credential` table), which is
 *      where current OpenCode releases keep the OAuth grant;
 *   3. OpenCode's legacy `auth.json` (`~/.local/share/opencode/auth.json`, or
 *      `$XDG_DATA_HOME/opencode/auth.json`).
 *
 * Older releases wrote `auth.json`; current releases migrated the grant into
 * the database but often leave the old file behind. The database is therefore
 * preferred, and every usable candidate is tried in turn: a stale
 * `auth.json` token must not shadow the live database grant. API-key logins
 * (`oc_sk_…`, method "API key (service account)") are reported as "not a
 * console session" instead of being sent to the billing endpoint, which only
 * answers 403 for them.
 *
 * Reading the local OpenCode store is optional and can be disabled with
 * `opencodeConsoleEnabled: false`. Values never leave the host process; the
 * settings/detection payload reports only the source, org id and whether a
 * credential was found. `node:sqlite` is used opportunistically (Node 22.5+)
 * and a runtime without it simply falls through to the auth file.
 */

// The implementation lives in ./opencode-console/ and is split by concern:
// constants, the shared upstream-HTTP helpers, base-URL policy, the local
// OpenCode store, credential resolution, the detection report and the two
// network readers (balance and token usage). This barrel keeps the module's
// published surface stable for lib/providers.js and the host half.

export {
	ConsoleError,
	DEFAULT_OPENCODE_CONSOLE_API_KEY_ENV,
	DEFAULT_OPENCODE_CONSOLE_BASE_URL,
} from "./opencode-console/constants.js";

export {
	MAX_ERROR_SUMMARY_CHARS,
	MAX_RESPONSE_BYTES,
	ResponseTooLargeError,
	readJsonWithLimit,
	readTextWithLimit,
	retryAfterMs,
	summarizeErrorBody,
} from "./opencode-console/http.js";

export { baseUrlLabel, isLoopbackHost, isValidBaseUrl } from "./opencode-console/url.js";

export {
	defaultOpencodeAuthFile,
	defaultOpencodeDbFile,
	opencodeDataDir,
	readOpencodeAuthJson,
	readOpencodeDbCredential,
	readOpencodeDbCredentials,
	readRegularFileSync,
	resolveOpencodeDbFile,
} from "./opencode-console/store.js";

export {
	resolveOpencodeConsoleCredential,
	resolveOpencodeConsoleCredentials,
} from "./opencode-console/credentials.js";

export { opencodeConsoleStatus } from "./opencode-console/status.js";

export { readOpencodeBalance } from "./opencode-console/balance.js";

export { readOpencodeUsage } from "./opencode-console/usage.js";
