# dsh-multi-provider-usage

**DeepSeek balance plus OpenCode GO, Command Code, GLM Code Plan, Kimi Code and
MiniMax quotas in one view — as a
[DSH](https://github.com/deepseek-ai/deepseek-harness) sidebar widget and as a
standalone macOS panel that floats above other windows or sits on the desktop.**

![DSH Quota panel showing the provider cards](docs/desktop.png)

The DSH plugin stacks every provider in one sidebar widget. It is modelled
on
[`@astervolans/dsh-opencode-go-usage`](https://github.com/Astervolans/dsh-opencode-go-usage)
— same dual-half package, same-origin proxy, same sidebar slot, same Plugins
panel settings page — extended from one provider to six.

> The package name is `dsh-multi-provider-usage` because the unscoped
> `dsh-provider-usage` name is already taken on npm by a different plugin. The
> HTTP routes (`/provider-usage/*`) and chat command (`/provider-usage`) stay
> short and stable.

The package ships both surfaces: install the DSH plugin, the macOS app, or both.
The macOS panel starts at login and keeps refreshing when DSH is closed; it
reads keys from `~/.dsh-provider-usage/desktop.json` or its own environment
(no DSH process or credential store involved; see
[macOS desktop companion](#macos-desktop-companion)). The same numbers stay in
the DSH sidebar:

![Sidebar widget with the stacked providers](docs/widget.png)

## Features


- **Every provider, one column.** All enabled providers are stacked vertically;
  each header carries the busiest window's percentage and the provider's top-up
  balance, and the provider's mark greys out when that provider is unavailable
  (error, disabled or unknown). Click a provider header to collapse/expand that
  provider's plan windows, quota bars and time bars; the collapse state is
  remembered locally, so any subset can stay folded.
- **DeepSeek balance** — the account balance
  (`GET https://api.deepseek.com/user/balance`) is the first card: a balance
  chip in its header and one line splitting **topped up / granted** below it.
  DeepSeek is pay-as-you-go and has no 5-hour / weekly / monthly windows, so
  the card has no progress bars and costs one row; the chip turns amber at
  ≤ 5 and red at ≤ 1, and `is_available: false` (the vendor's "cannot pay for
  calls") is called out directly; a zero balance (no currency row and
  `is_available: false`) shows ¥0.00 with the "balance insufficient" hint
  instead of an error card. `deepseekBaseUrl` may point at `/v1` or a full
  `/chat/completions` URL (only the origin is used). Shown by default; turn it
  off with `deepseekEnabled`.
- **OpenCode GO** — 5-hour, weekly and monthly windows (the API calls the 5-hour field `rolling`). Prefers the live
  `dsh-opencode-go` plugin's active account through its `opencodeGoUsage`
  host service, then falls back to the official `GET /v1/usage` endpoint. When
  the OpenCode console sign-in is available, the card's bottom summary line
  shows the plan period's token consumption (`Token: …`, input + output + cache,
  since 0.8.13) from the console's v2 `/console/api/v2/usage/export` CSV, and
  its tooltip adds the billing period, console workspace, cache hit rate, top
  models and request count. The CSV export is capped at 8 MiB, an invalid
  period (empty or inverted) hides the `Token:` line instead of showing 0, and
  the billing period length is assumed to be 30 days (a 31-day month loses its
  first day; February counts 2 days of the previous period). When the current
  pace would exhaust a weekly or monthly window before it resets, the row also
  shows a linear run-out date.
  The card also names the DeepSeek peak windows (Mon–Fri 09:00–12:00 and
  14:00–18:00, UTC+8; since 0.29.0) with a live **Peak** / **Off-peak** chip:
  only DeepSeek V4.1 Flash and V4 Pro bill at twice the off-peak price inside
  those hours, so peak usage drains the allowance twice as fast — every other
  Go model is flat. Hovering shows the Beijing clock and the countdown to the
  next switch.
- **Command Code** — monthly credit pool, 5-hour window and weekly window from
  the official billing/usage endpoints (`/v1/billing/*`,
  `/v1/usage/summary`). Billing queries use the organization ID from `/v1/whoami` when available. Only a 404 or 410 from that endpoint switches the entire read to `/alpha/`.
  The 5-hour and weekly rows carry their absolute
  used/cap plan credits; the monthly token total sits in the same bottom
  summary line, and its tooltip adds the billing period and the plan credits
  left. Its card also names the DeepSeek peak windows
  (Mon–Fri 09:00–12:00 and 14:00–18:00, UTC+8; since 0.8.11) with a live
  **Peak** / **Off-peak** chip; DeepSeek costs full price at peak and half price otherwise
  (weekends are off-peak all day), so peak hours drain the credit-based windows
  about twice as fast. Hovering shows the Beijing clock and the countdown to the
  next switch.
- **GLM Code Plan, international and China** — 5-hour token window, weekly
  token window and monthly MCP tool limit, read from the international Z.ai
  host (`api.z.ai`) or the China BigModel host (`open.bigmodel.cn`) at
  `/api/monitor/usage/quota/limit`. One key is often answered by both hosts, so
  `auto` asks the version implied by the GLM model route configured under
  Models first: a `zai-coding-cn` route means China, `zai` means
  international, and the route must authenticate with the same credential the
  quota read uses; without a matching route the credential name
  (`ZAI_CODING_CN_API_KEY`, `BIGMODEL_API_KEY`, …) decides. The other host
  stays the fallback, the GLM card badges the version that answered
  (**International** / **China**), and the plugin settings can pin one version
  (or a custom endpoint). When neither version answers, the failure names each
  version's result instead of only the last probe. Only a `success:false`
  that says the site does not know the key or has no plan switches hosts;
  throttling and system errors keep the previous data, and other states (for
  example arrears) are a hard error. Under the numbers the GLM
  card names the plan's peak hours (Mon–Fri 14:00–18:00, UTC+8; since 0.8.10)
  with a live **Peak** / **Off-peak** chip; hovering shows the Beijing clock and
  the countdown to the next switch. The hint explains the schedule only — it
  never changes the reported percentages. Credit-based plans (`CREDIT_LIMIT`)
  show the absolute credits used / cap and the remaining pool per window, and
  the card's first layer shows only the subscription-period total token count in the same
  `Token: …` wording as the other cards' bottom summary; the subscription-period
  range, cache hit rate
  and off-peak usage share live in the popover, which also splits the total into
  input, output and cached tokens (`meta.usage.totals`) and names the top models. When the account
  holds available reset cards, a reset-card segment on the same row shows the
  5-hour/weekly card counts and the earliest expiry; the row keeps both segments
  side by side when the card is wide enough and wraps the second one onto its
  own line when it is not (since 0.15.0). Hovering or clicking the segment lists
  each card's grant type and expiry (Beijing time, UTC+8). The plan badge
  tooltip adds the subscription product, billing cycle and next renewal, and
  `TIME_LIMIT` plans list the per-tool MCP breakdown in the tool quota's
  tooltip.
- **Kimi Code, China and international** — 5-hour, weekly and monthly windows
  read from `GET /coding/v1/usages` on the China host (`api.kimi.com`) or the
  international one (`api.kimi.ai`). The payload's ratio pools
  (`limit_5h`, `limit_7d`, `limit_month_total`) are authoritative; where the
  legacy counters of the same window disagree, the reading that shows more
  usage wins. Kimi Code's share of the monthly pool (`limit_month_code`) is a
  part of that pool, not a fourth window. Plans sold since the membership was
  renamed have no weekly quota, so the card simply shows no weekly window for
  them. The card badges the plan (`Allegretto`, `Plus`, …) and the version that
  answered (**China** / **International**); the same two-host rules as GLM
  decide which host is asked first (see
  [Credentials](#credentials)), and only a key the first host *refused* is sent
  to the other one.
- **MiniMax Coding Plan / Token Plan, international and China** — 5-hour and
  weekly windows read from the documented
  `GET /backend/account/token_plan/remains_percent` (used/total percentages and
  each window's reset time). The
  text lane (`general`, or the plan's text model) is the one coding requests
  drain; a window the vendor marks as excluded or unlimited is not shown. The
  card badges the subscription title and the version that answered
  (**International** / **China**) on the international host (`api.minimax.io`)
  or a China one (`api.minimaxi.com`, or `api.minimax.cn` as the docs name it).
- **Automatic reset-card use (since 0.27.0)** — a GLM reset card that is about
  to expire is used instead of being lost. Once no more than the configured
  lead remains (5 minutes by default; 5 minutes, 1 hour, 6 hours, 24 hours or
  3 days), the card that expires first is used — at most one per check, and a
  weekly card before a five-hour card when both expire together — and only
  while GLM is enabled and the switch is on (on by default; the GLM card of the
  plugin settings and the panel's settings both carry the switch and the lead).
  The check runs every 30
  seconds and only touches the network once a card is due or an hour has
  passed (a fresh UI read counts as this hour's inventory refresh); the first
  inventory read after start happens 30 seconds later. The inventory is
  re-read right before a use, and a card is always addressed by its record id,
  so the same card is never used twice even when the widget and the macOS
  panel both run. Both surfaces share one journal,
  `~/.dsh-provider-usage/glm-auto-redeem.json` (mode 0600; the DSH host no
  longer writes the profile directory, `DSH_PROVIDER_USAGE_HOME` relocates it,
  and both sides must set it). A lock file next to it,
  `glm-auto-redeem.lock` (mode 0600, holding the holder's pid and time),
  serializes re-read inventory → pick → use → verify: the other surface skips
  its turn while the lock is held and looks again after 30 seconds, and a lock
  whose holder is gone or older than 3 minutes is taken over. Without a usable
  lock (an unwritable directory) it falls back to no lock and warns once. The
  reset-card segment then counts
  down to the use in place of the expiry date and counts the cards used in the
  last 24 hours, and a failed use is named on the line itself — which also keeps the
  segment for a day when a card expired while the schedule kept failing; its
  popover marks the waiting card and states the rule, the last use and the
  last failure. A refused use is retried with growing delays, five times at
  most, and every attempt is journaled, so one card's 5-attempt budget is
  shared between both surfaces. The Mac must be awake, with
  DSH or the panel running, during the lead or the card still expires — raise
  the lead to leave more room.
- **Top-up balances** — OpenCode GO shows the OpenCode Zen prepaid balance and
  Command Code shows its purchased + free "Extra Credits" balance, both as a
  badge next to the account/plan and in the `/provider-usage` text. The OpenCode
  console token is auto-discovered from `OPENCODE_CONSOLE_TOKEN`, the local
  `opencode.db`, or the legacy `auth.json`; the token never leaves the host.
  When that token is missing, the balance slot becomes a clickable "Set up" chip
  that opens the plugin settings, where the OpenCode GO card renders a
  step-by-step setup guide, instead of silently showing nothing. Command
  Code's tooltip breaks its amount into purchased + free credits; a credits
  response without either pool renders a muted **No top-up** badge.
- **Freshness indicator** — when the host answers with its last good document
  while a refresh is still in flight, the widget header shows a small **Cached**
  chip that names the lagging providers and their times; "last updated" only
  counts fresh cards, and a failed read keeps the previous document and shows
  the **Cached** badge plus the error line. The refresh button's tooltip names
  the last fresh update time, so stale numbers are never mistaken for a fresh
  read.
- **Update badge, DSH does the update** — when the npm registry lists a higher
  version, the widget header shows a **vX available** badge. One click arms the
  confirmation, the next calls DSH's plugin manager `updateBundle` (showing
  check/remove/install/rollback steps); success asks for a page reload and a
  restart-needing update says "restart to apply" as a hint chip (not a
  button) that survives a page reload. The plugin settings page has an update
  row with a release-notes link and **skip this version** / **restore prompt**.
  The plugin itself never
  downloads or replaces files: DSH's plugin manager or the plugin market stays
  the single writer, which avoids version ping-pong, installs rolled back as
  `unexpected-package`, and stale modules running against new files. When this
  DSH build exposes no update API the badge opens the official Plugins detail
  page instead, then falls back to the npm package page. A local `link:`
  checkout (development mode) is never offered that update — DSH's plugin
  manager refuses it — so the badge shows **restart to apply** when the
  checkout already moved ahead of the running host, or **vX · manual update**
  when npm is ahead of the checkout; the instant, click-pinnable tooltip and
  `/provider-usage` carry the same instruction. When the host does not report
  the install source (older plugin host, or an unreadable profile) the badge
  reads **vX · update in Plugins** instead of offering a button, and an
  unanswered `updateBundle` (the host restarted or the module reloaded
  mid-call) settles as **update failed: the plugin manager did not answer**
  after three minutes instead of spinning at "Updating…" forever.
- **Balance-change animation** — the widget polls on its normal interval; when
  a provider's balance differs from the previous poll, the number counts from
  the old value to the refreshed one while a red/green delta chip (for example
  `-0.1`) floats up and fades away. There is no popup and no turn-event
  tracking, so the animation may appear up to one poll interval later. It
  honours the system reduce-motion setting, and screen readers announce only
  the final value.
- **Low-balance tone** — a balance at or below 5 renders amber and at or below 1
  renders red by default (`lowBalanceWarn` / `lowBalanceCritical` change both;
  the thresholds are in the currency unit and apply to USD and CNY plans
  alike), in the sidebar, the settings page's live-usage sections and the
  macOS panel.
- **Click-to-retry failures** — an error line in the widget is itself clickable
  (and keyboard-activatable, with a visible focus ring) and forces one fresh
  upstream read.
- **Network blips never wipe the card** — a refresh that fails only on the wire
  (`fetch failed`, a timeout, HTTP `5xx`/`429`) answers with the last successful
  read (`servedStale: true`, carrying `staleSince`: the time of that read)
  instead of an error, so the widget keeps its numbers while the host retries
  in the background; polls during a background revalidation are answered
  immediately too. After 24 hours of continuous failure the error card
  replaces it and names `lastGoodAt`, and a persistently failing upstream is
  retried with exponential backoff from 1 s up to 5 min (a manual refresh is
  unaffected). A cached error card is never marked as cached. Actionable
  failures — a missing or rejected key, a vendor `{ success: false }` — still
  render their error card and invalidate the remembered read.
- **Same-origin proxy** — the browser only talks to `/provider-usage/usage` and
  `/provider-usage/settings`; API keys stay in the host process. Both routes
  enforce a Host allow-list of loopback plus the `webServer.host` bind address
  (and the connection service's trusted hosts when it is mounted); without
  that service the list is never skipped.
- **Failure isolation** — one broken provider never hides the others. The
  route answers `200` while any provider succeeds and `502` only when all
  enabled providers fail. Partial endpoint failures that need attention keep
  the provider's numbers but name the failed calls in the tooltip; transient ones
  are suppressed (see above). Error summaries are redacted too: JWTs, dotted
  keys, JSON-shaped secrets and the current token itself never reach the
  widget, and a 429's `Retry-After` is parsed so the host backs off
  accordingly.
- **Settings shortcut** — the widget header's **Settings** button opens this
  bundle's page in the sidebar **Plugins** panel, directly on the configuration
  page below.
- **Bundle settings page** — sidebar **Plugins** panel → this bundle's card:
  enable/disable each provider, edit credential refs and endpoints, choose the
  GLM, Kimi Code and MiniMax version (auto-detect names the inferred version,
  e.g. "auto-detect · China"),
  and see non-network detection status. Credential refs are validated inline
  (letters, digits and underscore, not starting with a digit, at most 128
  characters; empty means automatic) and Save is disabled while one is
  invalid; typing is not rolled back during a save. Save applies immediately.
  Each provider card embeds a **live usage** section — quota windows with
  percentages, time-to-reset and the top-up balance, from the same canonical
  snapshot the widget renders. Every window mirrors the sidebar widget:
  actual usage above the gray/blue elapsed/remaining time track (when the
  vendor reports a reset), and while the page is open it follows the widget:
  a 60-second poll (when the tab is visible) plus an "Updated HH:MM" stamp
  that only marks fresh data (stale data shows the **Cached** chip); the
  60-second background refresh no longer flickers the button. A
  **Refresh usage** control forces a re-read, and every save re-reads with
  `refresh=1`, so a changed credential ref shows its own numbers immediately.
  The GLM card also carries the **referral link** (BigModel's GLM Coding Plan)
  as a clickable, copyable row. The URL is a bundle constant: it never
  goes through the settings route and a settings save cannot overwrite it.
- **`/provider-usage` chat command** — prints every enabled provider's numbers
  as text, and like the route it carries the reset-card view, cache marks and
  relative countdowns.
- **Time bars** — under each quota bar, gray is time already elapsed and blue is
  time remaining, matching the reference widget's geometry. Each window also
  counts down to its reset on the right; an exhausted window keeps that
  countdown and gains a small **exceeded**/**rate-limited** chip right after the
  percentage, whose hover title also carries the absolute reset time.
- **`x-opencode-session` fix** — injects the real per-conversation harness
  session id into OpenCode GO chat requests at runtime, without patching DSH.
  Base matching parses both URLs, so host case and a default port do not
  matter.
- **Chinese and English UI** through the DSH locale service; time formats
  follow the DSH language, not the browser language.
- **Standalone macOS panel** — the same numbers in a menu-bar app that floats
  above other windows or sits on the desktop, can start at login, and keeps
  refreshing when DSH is closed. Keys entered in Settings are saved in
  `desktop.json` (mode 0600), with the process environment as fallback, and
  the panel mirrors the widget's card details (the header percentage and
  low-balance-toned balance, absolute used/cap or token totals, projected
  run-out dates, GLM subscription-period stats and reset cards, live peak/off-peak chips,
  folding, and instant click-pinnable tooltips). The panel has its own app-only
  updater; the plugin's own update badge stays in the plugin. See
  [macOS desktop companion](#macos-desktop-companion).

## Install

From npm:

```bash
dsh plugin --profile desktop add dsh-multi-provider-usage
```

or, for the web profile:

```bash
dsh plugin --profile web add dsh-multi-provider-usage
```

From a checkout (for development):

```bash
dsh plugin --profile desktop add /path/to/dsh-provider-usage
```

The package declares `dsh.bundle.patch`, so the CLI reconciles it into the
profile's bundle layer stack automatically. The widget and client bundle are
part of the profile's client-modules graph, so **restart DSH once** after
installing (a running host does not rebuild its `window.__DSH_BOOT__` manifest
for a newly linked package).

For a local `link:` dependency pnpm prints a peer-dependency warning
(`@deepseek-ai/schemastery`, `@deepseek-ai/dsh`). That is expected: the linked
checkout resolves schemastery from its own `node_modules` in development; a
normal npm install resolves the peers from the DSH runtime.

## macOS desktop companion

The desktop companion puts the same usage snapshot in a menu-bar app that does
not need DSH to be running. A native AppKit shell hosts a borderless panel and
starts a small local Node server on a random loopback port; that server serves
the panel UI and calls the vendor adapters in `lib/providers.js` directly. The
panel is separate from the DSH plugin: installing one does not install the other.

**Requirements** — macOS 12 or newer and Node.js 22 or newer. Xcode Command
Line Tools are required to install or update the app: every install compiles
the Swift shell locally (run `xcode-select --install` if `swiftc` is missing).
The installer prefers a standalone Node (`PATH`, Homebrew, `/usr/local`,
`/usr/bin`) and only falls back to the Electron binary inside DSH. Set
`DSH_PROVIDER_USAGE_NODE=/path/to/node` to pin a specific runtime.

**Install**

From a checkout:

```bash
npm run desktop:install
```

or, once the package is available from npm:

```bash
npx dsh-multi-provider-usage install
```

The installer compiles and ad-hoc signs the app, installs it to
`~/Applications/DSH Provider Usage.app`, enables the login item, and opens it.
Pass `--no-login` or `--no-open` to skip either step. The panel has no runtime
npm dependencies.

The app appears as **DSH Quota** in Finder and the About window (localized to
**DSH 额度** on Chinese systems). The on-disk bundle keeps the
`DSH Provider Usage.app` filename so the login item and the updater keep
addressing the same copy across releases.

| Path | Purpose |
|---|---|
| `~/Applications/DSH Provider Usage.app` | the app bundle |
| `~/.dsh-provider-usage/desktop.json` | panel settings (mode 0600) |
| `~/.dsh-provider-usage/desktop.json.bak` | an unparseable settings file, kept aside before it is replaced |
| `~/.dsh-provider-usage/glm-auto-redeem.json` | journal of reset cards used automatically (mode 0600) |
| `~/.dsh-provider-usage/server.json` | running service record (pid, port, version, start time; never the token) |
| `~/.dsh-provider-usage/runtime.json` | Node/server/app paths recorded by the installer (0600) |
| `~/.dsh-provider-usage/updates/` | staged package and the backup of the previous app |
| `~/.dsh-provider-usage/desktop.log` | app and server output |
| `~/.dsh-provider-usage/desktop-launchd.log` | stdio captured by launchd for the login item (kept out of the rotating `desktop.log`) |
| `~/Library/LaunchAgents/com.dsh.provider-usage.desktop.plist` | login item |

**Using the panel**

The menu-bar gauge opens the panel and exposes **Show/Hide Panel**, **Refresh
Usage** (`Cmd-R`), **Settings…** (`Cmd-,`), **Restart Server**, and **Quit**.
Launching the app a second time reveals the existing panel instead of starting
another copy. Drag the top strip to move the panel;
its position is remembered. Drag the bottom-right grip to resize it (300×280
minimum, capped to the visible screen and to the height at which the content is
fully visible, so it cannot grow past the content), or double-click the grip /
choose **Reset Window Size** to return to the default 384 px width and a
content-sized height; size and position persist.

The default panel position is **Floating**: it stays above normal windows and
follows you across Spaces, including alongside full-screen apps. **Settings →
Appearance → Panel position → On the desktop** puts the panel at the
desktop-icon level instead — behind normal windows and above the wallpaper. The
same settings
surface controls provider visibility, refresh cadence, cache lifetime, balance
display, language, and the launch-at-login item; changes
apply immediately and
are stored in `desktop.json` (mode 0600). **Settings → GLM reset cards** holds
the switch for using a reset card before it expires (on by default) and its
lead; the same schedule as the widget runs in the panel's server against the
same account, and a card it uses while the panel is open is announced with a
toast. Each quota window shows two bars: the
upper one is actual usage, and the lower one is a time track with elapsed time
in gray and expected remaining in blue based on the time left in that window;
hover to compare them, and see the footer legend for the colors. The reset
countdown sits before the percentage on the same right-aligned line, and both
bars span the full row width. The cards
mirror the sidebar widget: click a provider header to fold its rows (remembered
across launches), read the header percentage from the busiest window, the
absolute used/cap pair beside each label, and the month's token total in a
summary line at the bottom of the card (like GLM's subscription-period total); hover
or click a metric for an instant, pinnable breakdown (billing period,
in/out/cache split, cache hit rate, top models, requests, GLM reset cards and
subscription-period stats). A low balance turns amber at 5 and red at 1, a changed balance
counts to its new value with a floating delta, and GLM, Command Code and
OpenCode GO cards carry a live peak-hours chip computed on the Beijing clock
(the Go chip covers its DeepSeek models only).

**Updates** — at launch the app checks the npm registry for a newer
`dsh-multi-provider-usage` and, when one exists, **installs it automatically**:
it downloads the published npm tarball, verifies its SHA-512 integrity, stages
the package, backs up the current app, and runs the published
`desktop/cli.mjs install` to rebuild and replace the bundle; the new app opens
automatically. A pre-release on the registry is not offered to a stable
install (only an install that is itself a prerelease tracks prereleases). No
click is needed, and there is no switch to turn it off. While the panel stays
open it re-checks every six hours (skipped while hidden); such a background
check only raises the badge instead of installing and restarting under you,
and clicking the badge installs it.
**Settings → Updates → Check and update** only triggers one check on demand; a
discovered update installs immediately. The previous app is backed up and the
backup is kept until the new app's service confirms it started (at most 45 s);
otherwise the update rolls back automatically. After a failure, clicking the
badge retries, and the update journal records the `attempts`. This is an
app-only path: it never
installs or changes the DSH plugin. The build uses
the same Node 22+ and Xcode Command Line Tools requirements as `desktop:install`;
if they are missing the app reports it and leaves the current app running.
There are no prebuilt app assets in this version; updates are still built
locally.

<img src="docs/settings.png" alt="Desktop settings: providers, panel position, launch at login" width="420">

**Credentials** — the panel is standalone and never starts or reads DSH. Open
**Settings → Credentials** to enter a key for OpenCode GO, its console token,
Command Code, GLM, Kimi Code, or MiniMax. Saved keys are written to
`~/.dsh-provider-usage/desktop.json` (mode 0600; the panel tightens the file on
read) and take precedence over the panel's own environment variables; clear a
key to fall back to the environment. A provider switch (Settings → Providers)
turns each provider off without deleting its key, so a provider you do not use
shows no card; a key saved in Settings goes under that provider's configured
ref, and a vendor with several documented names reports the one that answers
(e.g. `Currently from environment variable MINIMAX_CN_API_KEY`).
For GLM the panel follows the host's order: without an explicit choice
`GLM_KNOWN_REFS` applies (the China-named key first), while a ref chosen
explicitly in the desktop settings still leads.
`DSH_PROVIDER_USAGE_HOME` relocates the
app's settings and log. A login item started by launchd reads the same file, so
saved keys are available at login.

<img src="docs/settings-keys.png" alt="Desktop settings: editable provider keys and the settings file" width="420">

**Settings API** — `GET /api/settings` returns the panel's settings plus
`warnings` (`string[]`) for values that a hand-edited `desktop.json` set and
that were ignored (they fell back to the default). `POST /api/settings` rejects an invalid value with
`400 { "error": "invalid-setting", "field", "message" }` instead of silently
dropping it: a credential name must be the vendor's documented name (or carry
the vendor's prefix), a base URL must be on the vendor's official host, and a
credential/database file must be the provider's default location (an empty
value). `customEndpoints: true` in `desktop.json` relaxes all three; it is
hand-edit only (the API cannot set it). The file's schema version is 2.

**Local API and security** — the server binds only to `127.0.0.1` on a random
port. Every `/api/*` request, including `/api/health`, must carry the
per-launch bearer token (`Authorization: Bearer …`): the shell creates it at
startup, hands it to the native app over a pipe, and injects it into the panel,
so another local process or a web page cannot read settings or trigger provider
requests. The token never appears in an API response, the log or the app's
argv. The server also rejects non-loopback `Host` headers and cross-origin
mutations; mutating `POST` requests must carry `X-DSH-Desktop: 1` and a matching
`Origin` (a `POST` without an `Origin` header is refused with `403`). Static
panel files are public but contain no data, and credential
values are never returned by the API. A browser tab has no token, so the panel
is only usable inside the app. The app-only `GET /api/update` and
`POST /api/update` routes use the same bearer/POST checks; the apply body only
accepts an exact published version and an explicit confirmation. The launch
auto-update sends that confirmation itself once the check reports a supported
install.

**CLI**

```bash
node desktop/cli.mjs status [--json]
node desktop/cli.mjs login on|off
node desktop/cli.mjs open
node desktop/cli.mjs stop
node desktop/cli.mjs uninstall [--purge]
node desktop/cli.mjs --version
```

`status` prints the app, runtime and login-item state plus a `Running:` line
with the server URL and pid (or `not running`). Exit codes are `0` for
success, `1` for a failure and `2` for a usage error (an unknown command or a
missing argument); `--json` (where accepted) switches to machine-readable
output, and an error under `--json` is a JSON object. `uninstall` removes the
app and the login item but keeps `~/.dsh-provider-usage` (settings, log,
runtime) unless `--purge` is given; it says so when nothing was installed,
and `--purge` also removes the app's preferences and saved window state. It
does not remove the DSH plugin. `--version` prints the package version.

**Build and run from source**

```bash
npm run desktop:build          # staging bundle in desktop/build
node desktop/cli.mjs run       # build and launch with an isolated app home
```

`desktop:build` produces an ad-hoc-signed bundle for the current architecture.
The desktop tests run on any platform and use temporary homes and injected
readers; they never call macOS APIs.

## Credentials

For the DSH plugin, all values are resolved through the DSH credentials domain
(the process environment, `$DSH_HOME/.credentials.yaml` and `.env` layers).
The standalone macOS panel does not use that domain: it reads its own settings
file and process environment. Values are never
returned by the settings route and never reach the browser.

| Provider | Default ref | Resolution order | Fallback source |
|---|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseekApiKeyEnv`, `DEEPSEEK_API_KEY` | — |
| OpenCode GO | `OPENCODE_GO_API_KEY` | `opencodeGoApiKeyEnv`, the `dsh-opencode-go` active-account ref (only when that entry is enabled), `OPENCODE_GO_API_KEY`, `OPENCODE_API_KEY` | `GET {baseUrl}/v1/usage` |
| Command Code | `COMMANDCODE_API_KEY` | `commandCodeApiKeyEnv`, `COMMANDCODE_API_KEY`, then the CLI auth file | `~/.commandcode/auth.json` (`apiKey`) |
| GLM Code Plan | `ZAI_API_KEY` | `glmApiKeyEnv`, `ZAI_CODING_CN_API_KEY`, `ZAI_API_KEY`, `ZHIPU_API_KEY`, `GLM_API_KEY`, `BIGMODEL_API_KEY` | — |
| Kimi Code | `KIMI_API_KEY` | `kimiApiKeyEnv`, `KIMI_API_KEY` | — |
| MiniMax Coding Plan | `MINIMAX_API_KEY` | `minimaxApiKeyEnv`, `MINIMAX_API_KEY`, `MINIMAX_CN_API_KEY`, `MINIMAX_API_TOKEN` | — |

**Both Code Plan keys on one machine**: the default `glmApiKeyEnv` is only a
placeholder. The plugin first uses the credential of the configured GLM model
route (`zai-coding-cn` → China, `zai` → international), then the China-first
order above; only a ref explicitly pinned in settings outranks the model route.
The settings page appends "from model route" to the credential ref so you can
tell which key answered.

**Kimi Code and MiniMax** follow the same rule for their own routes
(`kimi-coding` → the China host `api.kimi.com`; `minimax` → the international
host `api.minimax.io`, `minimax-cn` → `api.minimaxi.com`): the credential of the
configured model route goes first, a ref pinned in settings outranks it, and the
documented names above are the last resort. Both plans are sold on a China and
an international host whose keys the other host refuses, so `auto` asks the host
the model route (or, without one, the credential's name) implies first, and
**only a key that host refused** (`401`/`403`) is sent to the other one — a
host that failed on the wire or answered without quota ends the read, because
the key was never properly asked. `kimiRegion` / `minimaxRegion` pin one host
(`intl`, `cn`) so the other is never contacted. Kimi Code is read with an API
key only: the Kimi CLI's login file holds a short-lived OAuth token that would
have to be refreshed and written back, so the plugin never reads or touches it.

Set a ref in **Plugins → dsh-multi-provider-usage → settings** (or in the
auto-generated **Settings → Plugins → Plugin configuration** form). A ref is a
name such as `OPENCODE_GO_API_KEY`; the secret itself lives in DSH's credential
store.

### DeepSeek balance

DeepSeek is pay-as-you-go: the balance is its only metric.
`GET {deepseekBaseUrl}/user/balance` authenticates with
`Authorization: Bearer <API key>` and answers `is_available` plus
`balance_infos[]` (`currency`, `total_balance`, `granted_balance`,
`topped_up_balance`; amounts are strings, and the first usable row wins when the
vendor sends several currencies). The credential defaults to
`DEEPSEEK_API_KEY` (rename it with `deepseekApiKeyEnv`) — the same name DSH's
`deepseek` model route reads. Without a key the card is an error that names the
ref to set, not an empty card. `deepseekBaseUrl` overrides the endpoint (for a
proxy, for example); it may point at `/v1` or a full `/chat/completions` URL,
since only the origin is used.

### OpenCode console balance

The GO quota API does not include the account's prepaid balance. That comes from
`GET https://opencode.ai/console/api/billing/status`, which needs the OpenCode
**console** OAuth token (the GO API key returns 403 there). The host resolves it
in this order:

Console v2 has no balance endpoint, so this legacy read is kept for the balance
while token usage uses the v2 export.

1. `opencodeConsoleApiKeyEnv` (`OPENCODE_CONSOLE_TOKEN` by default), resolved
   through DSH credentials;
2. the `credential` table of `~/.local/share/opencode/opencode.db` (read via
   `node:sqlite` when available; this is where current OpenCode releases keep
   the OAuth grant and rotate it);
3. `~/.local/share/opencode/auth.json` (`$XDG_DATA_HOME/opencode/auth.json` when
   set), provider `opencode` — the legacy location kept by older releases.

The database is preferred deliberately: OpenCode migrated its grant there but
often leaves the old `auth.json` behind, and that stale token returns 401. Every
usable OAuth candidate is tried in turn (at most four), so one expired store
cannot hide the live one. Channel builds (`opencode-beta.db`, `opencode-dev.db`,
…) and `$OPENCODE_DB` are discovered too. The billing host comes from the grant's
`metadata.server` (so a self-hosted console works), falling back to the public
origin; `opencodeConsoleBaseUrl` overrides it.

An OpenCode **API-key** login (`oc_sk_…`, the service-account method) carries no
console session and is never sent to the billing endpoint. Such a login, a
missing token, or an expired/revoked grant renders a clickable **Set up** chip
(instead of a mute dash) that opens this bundle's page in the Plugins panel and
names the fix: run `opencode auth login` and choose the **OpenCode Console
account**, or store a console token as `OPENCODE_CONSOLE_TOKEN`.

When the balance is not configured (or the console login is fixable), the
OpenCode GO card in the plugin settings renders a step-by-step **setup guide**
in place of the static hint. The lead-in names the state-specific fix (nothing
configured, an API-key login, or an expired sign-in). Step ① shows the
`opencode auth login` CLI command with a **Copy command** button; step ② offers
a **Re-check** button that re-reads the sign-in state and forces one upstream
usage read, so a fresh login shows the balance without restarting DSH (unsaved
form edits are never discarded by the re-check). The `/provider-usage` command
gives the same state-specific guidance as text for all three fixable states.

The optional `opencodeConsoleAuthFile` overrides the auth file (and its
directory is used to locate `opencode.db`), `opencodeConsoleOrgId` supplies the
`x-org-id` header, and `opencodeConsoleEnabled: false` turns the whole balance
read off. Balance failures never hide the GO quota: the provider stays `ok` with
`balance: null` and a `meta.balanceError` (plus `meta.balanceSetup` when the
user can fix it). Any other balance failure renders a muted **Balance —** badge
whose tooltip carries the error. A balance call that only failed on the wire
(`fetch failed`, a timeout, HTTP `5xx`/`429`) is not shown at all: it sets
`meta.balanceTransient` and the host keeps the last known balance, so an
auxiliary blip never blanks the slot or prints an error next to the quota.

### Command Code balance

Command Code's quota and balance share one API key and one billing family, so
they cannot diverge the way OpenCode's do: a missing key (`COMMANDCODE_API_KEY`
or `~/.commandcode/auth.json`) fails the whole provider with an explicit
`no API key` message rather than blanking only the balance. Two narrower gaps
are reported instead of hidden:

- when `/v1/billing/credits` fails, that request carries every window, so the
  provider errors as well unless a previous successful read can stand in (see
  the stale fallback below); its message now includes the underlying interface
  and status instead of only "no usable quota windows", and `meta.balanceError`
  lets the header show a muted **Balance —** badge carrying the cause;
- when the credits response succeeds but carries neither `purchasedCredits` nor
  `freeCredits`, `balance` stays `null` with `meta.balanceMissing: true` and the
  header shows a muted **No top-up** badge (a real `0` still renders `$0.00`).

**Interface failures and billing period (since 0.8.7)**: Command Code reports
rate-limit/permission failures as HTTP 200 with a `{ success: false }` envelope;
those are now treated as errors and the envelope's reason reaches the message
(previously the response was parsed as data and only
`no usable quota windows` survived). When `/v1/billing/subscriptions` fails,
the billing period comes from the summary's own `periodStart` / `periodBasis`,
and only period-scoped data feeds the monthly window.

**Silent stale fallback (since 0.8.7)**: a refresh that fails only on the wire —
`fetch failed`, a timeout, HTTP `5xx` or `429` — no longer replaces a provider
with an error card. When the host already holds a successful read for the same
account, it answers with that read (`servedStale: true`) and retries on the next
refresh, so the sidebar keeps its last known numbers instead of
`Command Code: Command Code /v1/whoami: fetch failed; …`. The rule is
provider-wide, not Command Code-only. A transient *partial* failure is left out
of `meta.errors` as well, so the tooltip stays quiet. Genuine
failures are never hidden: a missing key, a `401`/`403`, a vendor
`{ success: false }` envelope, or any provider with no successful read yet still
renders its error card (and a real failure also invalidates the remembered
read); a failed DSH account balance query and a Command Code `success:false`
envelope that reports throttling or a server error are transient instead and
keep the previous data, while every other envelope stays a hard error. The
classification follows each vendor's own status code — a rejected
OpenCode GO or GLM key is never mistaken for a blip even though those reads
re-wrap the original error — and it applies to the auxiliary OpenCode console
balance read too, where a wire failure keeps the previous balance instead of
showing **Balance —**.

**Defensive GLM parsing (since 0.8.7)**: `percentage` accepts numeric strings
(common in the China deployment); a `TIME_LIMIT` without `percentage` derives it
from `currentValue / usage`; duplicate limits of the same type are suffixed with
`-2` but keep the base window's label, hint and time-bar length (instead of
becoming an "Other window").

**Credit-based GLM plans (since 0.8.10)**: a `CREDIT_LIMIT` maps to the 5-hour /
weekly window by its `unit` — the same windows as `TOKENS_LIMIT`, including
plans that omit `number` — instead of rendering as an
"Other window · CREDIT_LIMIT".

### OpenCode GO integration and fallback

When `opencodeGoSource` is `opencode-go` (the default), the host probes:

1. a live loader entry named `opencode-go` / `dsh-opencode-go`;
2. that entry is not disabled;
3. `ctx.get("opencodeGoUsage")` exposes `read()`;
4. `read()` returns valid `rolling` / `weekly` / `monthly` data;
5. the active account is read from that entry's `apiKeyEnv` + `accounts[]`.

If any step fails, the host reads the built-in endpoint and reports a `fallback`
object with one of: `not-installed`, `entry-disabled`, `service-unavailable`,
`read-failed`, `invalid-response`. After the service read times out, the
built-in endpoint is used directly for 5 minutes; the fallback reason is
`read-failed` and its message says how long is left to skip the service. The
service read budget is 5 s, which together with the fallback's 15 s fits the
host's 20 s read budget. The widget shows a **Built-in** badge with the
reason and message in its tooltip. `opencodeGoSource: "builtin"` pins the HTTP
path and never touches the other plugin.

**No subscription (since 0.8.8)**: a `401`/`403` from `/v1/usage` whose body is
OpenCode's `EntitlementError` (for example `OpenCode Go subscription required.`)
is classified as `no-subscription`: the key itself was accepted, but its account
has no OpenCode GO subscription. The widget and the settings page show a
localized "check the subscription or disable the provider" line instead of the
gateway's raw JSON, and the unrelated
`dsh-opencode-go: not-installed` fallback note is no longer appended to it (the
fallback still travels in `fallback` / `meta` for diagnostics). The state is not
transient, so stale numbers never hide it.

## Plan windows

| Provider | Windows | Window length |
|---|---|---|
| DeepSeek | — (balance only) | no plan windows |
| OpenCode GO | `rolling`, `weekly`, `monthly` | 5 h, 7 d, ~30 d |
| Command Code | `five-hour`, `weekly`, `monthly` | 5 h, 7 d, real billing period |
| GLM Code Plan | `five-hour`, `weekly`, `mcp` | 5 h, 7 d, monthly |
| Kimi Code | `five-hour`, `weekly`, `monthly` | 5 h, 7 d, ~30 d |
| MiniMax Coding Plan | `five-hour`, `weekly` | 5 h, 7 d |

Percentages are **used** percentages and are clamped to `[0, 100]` for display.
Command Code's monthly bar tracks the **plan credit pool only**:
`summary.totalMonthlyCredits / plan total` (falling back to
`planUsed + monthlyCredits` when the plan total is unknown).
`summary.totalCost` also includes purchased and free credit spend
(`totalCost = totalMonthlyCredits + totalPurchasedCredits + totalFreeCredits`),
so it is no longer part of the plan bar — top-up credits only show up in
`meta.monthly` (`used`, `purchased`, `free`, `extra`) and the top-up balance
(`balance.extra`), and `meta.monthly.planUsed` carries the plan-scoped usage.
The 5-hour/weekly bars use `windowLimits.fiveHour` / `weekly` (`used`, `cap`,
`resetAt`, `exceeded`).

**Tiny usage (since 0.8.6)**: right after a 5-hour/weekly window resets, usage is
often below 0.05%, which is under one pixel of bar width — the green fill
disappeared entirely, making the card look like it had a single (blue time) bar
or like usage was zero. Now:

- a non-zero percentage that rounds to zero renders as `<0.1%` instead of `0%`;
- any non-zero usage keeps at least a `2px` fill, so only a real `0%` is an empty bar;
- the usage track keeps a 1px inset ring so it still reads as a bar on the light sidebar.

Command Code's card therefore always shows two bars per row (green usage + blue
time) for the 5-hour, weekly and monthly windows; a just-reset window only has a
very thin green part, rather than a missing bar.

**Token usage on a window row (since 0.8.2)**: a window may carry `tokensUsed`,
the vendor's absolute token count for that window, and the widget renders it as
`Token: <number>` right after the window label, with a compact unit (亿/万 with
a Chinese locale, B/M/K otherwise; full grouped digits below the smallest unit).
Only Command Code and OpenCode GO provide one today, and each card shows the
vendor's own monthly number rather than a metric normalized across providers.
Command Code's billing-period `summary.totalTokens` rides on the `monthly`
window (falling back to `totalTokensIn + totalTokensOut` when the vendor omits
the combined field); its API reports input + output and exposes no cache
fields. OpenCode GO's monthly row sums the console's
`/console/api/v2/usage/export` CSV for the current plan period
(`provider: "opencode-go"` rows only, input + output + cache reads/writes;
since 0.8.13), which is the console's own consumption total, not all-time
usage. No vendor reports tokens for the 5-hour or weekly windows
(Command Code's `windowLimits.used`/`cap` count credits, not tokens), so those
rows show no token count.

**Billing context (since 0.8.3)**: the monthly token count's tooltip carries
the billing period (`meta.period`), the billing-period in/out split
(`meta.totals.tokensIn` / `tokensOut`) and the request totals with success rate
(`meta.totals.requests` / `successRate`). OpenCode GO adds the console
workspace (`meta.opencodeUsage.orgName`), the cache hit rate
(`meta.totals.cacheHitRate` = cached / (cached + input)) and its top models
with token shares (`meta.models`); its split also names cached tokens
(`meta.totals.tokensCached`), which are part of the vendor's headline total.
Command Code adds the plan credits left (`meta.monthly.remaining` / `cap`). The
run-out projection renders right after the window's metric: OpenCode GO ships
per-window projections (`meta.projections`) for the weekly and monthly rows
when the current pace would exhaust the window before it resets; Command
Code's legacy monthly projection (`meta.projection.runsOutInDays`) still
applies. The count's detail opens on hover or keyboard focus immediately (no
native-title delay); clicking it (or Enter/Space) pins the popover so it
survives mouse-out, and Escape or a click outside closes it — touch and
keyboard users get the same detail.
**MCP tool calls (since 0.8.3)**: GLM's monthly `TIME_LIMIT`
counts ride on the `mcp` window as `used`/`cap` and render as "123 / 1,000"
after its label; the tooltip lists each tool's count from `usageDetails`.
**Rolling credit windows**: Command Code's 5-hour and weekly
rows carry their used/cap credit pair with a "plan credits" tooltip instead of
looking like token counts. **GLM credit plans and usage stats (since 0.8.13)**:
`CREDIT_LIMIT` windows carry `used` / `cap` / `remaining` credits (unit
`credits`), so the row shows the absolute pool and the tooltip adds the
remainder. The card's first layer shows only the `meta.usage` subscription-period total in
the other cards' bottom-summary `Token: …` wording (K/M/B or 万/亿); the range,
cache hit rate
and off-peak share live in the instant popover, which also adds the
input/output/cached split (`meta.usage.totals`, summed from each model's usage
series) and the top models; available reset cards add a segment on that row (5-hour/weekly
counts and the earliest expiry, one tooltip line per card; it wraps onto a
second line only when the card is too narrow), and `meta.resetCards` carries
only the cards currently available (grant type and expiry).
**Automatic use (since 0.27.0)**: `meta.resetCards.auto` is the schedule's own
view — `{ enabled, before, next, used, error }`. `enabled` and `before` are the
switch and its lead; `next` is the card that will be used next
(`{ kind, recordId, expireTime, expireAt }`, or `null` while none is due), in
which case the segment counts down to it instead of showing the expiry date;
`used` counts the cards used in the last 24 hours (`{ count, last: { at, kind } }`)
and keeps the segment alive for a day after the last card is gone; `error`
(`{ at, message, recordId }`) is the last failure, named on the segment as
well. All times are absolute, so
a countdown never changes the document or its ETag. The stats window
follows the running subscription period: `meta.subscription.currentRenewTime`
through `nextRenewTime` on the vendor's UTC+8 calendar (capped at the vendor's
31-day limit and never later than today), so `meta.usage.rangeStart`/`rangeEnd`
name that period; only
when the subscription cannot be read does it fall back to the last seven days.
`meta.subscription` (product, billing cycle, current and next renewal) enriches
the plan badge tooltip.
**Recharge link (since 0.8.3)**: a low OpenCode
prepaid balance that the console marks purchasable links straight to
[opencode.ai/console](https://opencode.ai/console) from the badge.

A GLM account without a Coding Plan answers HTTP 200 with
`{ "success": false, "msg": ... }`; the adapter surfaces that message and the
widget shows the provider in an error state.

## Configuration

The loader reads the exported `Config` schema; every field is `.volatile()`, so
the settings page and the auto-generated form hot-apply.

| Field | Default | Meaning |
|---|---|---|
| `deepseekEnabled` | `true` | Show the DeepSeek balance |
| `deepseekApiKeyEnv` | `"DEEPSEEK_API_KEY"` | Credential ref |
| `deepseekBaseUrl` | `""` | Optional base override; empty = `https://api.deepseek.com` |
| `opencodeGoEnabled` | `true` | Show OpenCode GO |
| `opencodeGoSource` | `"opencode-go"` | `opencode-go` or `builtin` |
| `opencodeGoApiKeyEnv` | `"OPENCODE_GO_API_KEY"` | Credential ref |
| `opencodeGoBaseUrl` | `"https://opencode.ai/inference/go"` | Gateway base |
| `opencodeConsoleEnabled` | `true` | Read the Zen prepaid balance |
| `opencodeConsoleApiKeyEnv` | `"OPENCODE_CONSOLE_TOKEN"` | Console token ref |
| `opencodeConsoleOrgId` | `""` | Optional `x-org-id` |
| `opencodeConsoleAuthFile` | `""` | Optional auth.json path; empty auto-discovers |
| `opencodeConsoleDbFile` | `""` | Optional opencode.db path; empty derives it |
| `opencodeConsoleBaseUrl` | `"https://opencode.ai"` | Console origin |
| `commandCodeEnabled` | `true` | Show Command Code |
| `commandCodeApiKeyEnv` | `"COMMANDCODE_API_KEY"` | Credential ref |
| `commandCodeBaseUrl` | `"https://api.commandcode.ai"` | API base |
| `commandCodeAuthFile` | `""` | Empty = `~/.commandcode/auth.json` |
| `glmEnabled` | `true` | Show GLM Code Plan |
| `glmApiKeyEnv` | `"ZAI_API_KEY"` | Credential ref |
| `glmBaseUrl` | `""` | Optional base override |
| `glmRegion` | `"auto"` | `auto`, `zai`, `bigmodel`, `custom` |
| `glmResetAutoUse` | `true` | Use a GLM reset card before it expires |
| `glmResetAutoUseBefore` | `"5m"` | How long before its expiry a card is used: `5m`, `1h`, `6h`, `24h`, `72h` |
| `kimiEnabled` | `true` | Show Kimi Code |
| `kimiApiKeyEnv` | `"KIMI_API_KEY"` | Credential ref |
| `kimiBaseUrl` | `""` | Optional base override: the host, `/coding` or `/coding/v1`; a path still badges the actual China/international version, not "custom" |
| `kimiRegion` | `"auto"` | `auto`, `intl`, `cn`, `custom` |
| `minimaxEnabled` | `true` | Show MiniMax Coding Plan |
| `minimaxApiKeyEnv` | `"MINIMAX_API_KEY"` | Credential ref |
| `minimaxBaseUrl` | `""` | Optional base override: the host, optionally ending in `/v1`; a path still badges the actual China/international version, not "custom" |
| `minimaxRegion` | `"auto"` | `auto`, `intl`, `cn`, `custom` |
| `cacheMs` | `30000` | Per-provider host cache TTL |
| `lowBalanceWarn` | `5` | A balance at or below this turns amber (currency unit) |
| `lowBalanceCritical` | `1` | A balance at or below this turns red; clamped to `lowBalanceWarn` |
| `updateCheck` | `true` | npm newer-version hint (24 h): a release never moves to a prerelease, a prerelease only moves within the same x.y.z |
| `injectSessionHeader` | `true` | OpenCode GO session-header fix |
| `providerOrder` | every provider id | Provider display order in the widget; drag the cards in the plugin settings to reorder |

`glmRegion: "custom"` requires `glmBaseUrl`; `auto` probes the version the
GLM model route configured under Models targets (`zai-coding-cn` →
`https://open.bigmodel.cn`, `zai` → `https://api.z.ai`) first, falls back to
the other host, and the widget badges the version that answered.

`kimiRegion` and `minimaxRegion` work the same way with `intl` / `cn` instead
of `zai` / `bigmodel`: `auto` asks the host the vendor's model route implies
(`kimi-coding` → `api.kimi.com`, `minimax` → `api.minimax.io`, `minimax-cn` →
`api.minimaxi.com`), a pinned region asks that host alone, and `custom` needs
`kimiBaseUrl` / `minimaxBaseUrl`. Both providers are on by default and show a
card that names the missing key (`Kimi Code: no API key (set KIMI_API_KEY)`)
until a key is configured or the provider is switched off.

## HTTP API

### `GET /provider-usage/usage`

`?refresh=1` (or `?force=1`) bypasses the host cache.

A **200** with `providers: []` and `enabled: []` means every provider is
disabled (a configuration state — the widget shows its localized hint); a
**502** means providers exist but every one of them failed, and the body still
carries each provider's error.

```json
{
  "ok": true,
  "enabled": ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"],
  "providerOrder": ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"],
  "providers": [
    {
      "id": "opencode-go",
      "name": "OpenCode GO",
      "short": "GO",
      "status": "ok",
      "account": { "ref": "OPENCODE_GO_API_KEY", "id": null, "name": "" },
      "plan": null,
      "source": "builtin",
      "requested": "opencode-go",
      "fallback": {
        "from": "opencode-go",
        "reason": "not-installed",
        "message": "dsh-opencode-go is not installed, or its profile entry is inactive"
      },
      "balance": {
        "amount": 5.01495352,
        "currency": "USD",
        "labelKey": "balance.zen",
        "source": "opencode-db",
        "details": { "billingMode": "prepaid", "mode": "pay-as-you-go" }
      },
      "windows": [
        {
          "key": "rolling",
          "labelKey": "window.five-hour",
          "hintKey": "window.five-hour.hint",
          "percent": 0,
          "status": "ok",
          "resetsAt": "2026-11-05T13:50:46.363Z",
          "windowMs": 18000000
        }
      ],
      "meta": {}
    }
  ],
  "update": { "current": "0.1.0", "available": false, "latest": null },
  "sessionHeader": { "active": true, "count": 0, "diag": {} }
}
```

Failed providers have `"status": "error"`, `code`, `error` and `windows: []`;
their siblings are still returned. A body with `providers: []` means no provider
is enabled. `meta.balanceError` carries a tolerated balance failure (the
provider still answers `ok`); `meta.balanceSetup` (`no-credential`, `api-key` or
`expired`) marks a failure the user can fix by signing in again;
`meta.balanceMissing` marks a Command Code credits response without
purchased/free pools. `meta.errors` lists partial Command Code endpoint
failures worth showing: the numbers stay and the tooltip names the failed calls (transient ones — timeout, `5xx`, `429` — are
not listed; see the stale fallback above). Error cards keep the plan they
already resolved. A stale answer carries `staleSince` (milliseconds) on each
affected provider and at the top level (the earliest); an error card that
replaced aged-out data carries `lastGoodAt`, and a transient error object may
carry `retryAfterMs` (from the vendor's `Retry-After`). GLM's
`plan.periodStart` / `plan.periodEnd` now carry the subscription period.

Kimi Code and MiniMax cards carry `meta.region` (the host that answered),
`meta.regionKind` (`cn`, `intl` or `custom`) and — when `auto` mode was told
which plan to ask first — `meta.regionHint` with `meta.regionHintFrom`
(`route:kimi-coding`, `credential`, …); MiniMax also names
`meta.quotaEndpoint` (`token-plan-percent`). When both hosts refuse
the key, the card's error names each host's answer and `meta.attempts` lists
them; when the first host asked failed on the wire, the error is `transient`
and no second host was contacted.

**Caching and refresh semantics (since 0.8.1)**: the host keeps a TTL cache per
provider (`cacheMs`, default 30 s). Once a provider's entry has expired, the
next request **answers instantly with the last-known value** (top-level and
per-provider `servedStale: true`) while a background read refreshes upstream —
a slow provider (up to its 20 s fetch timeout) can no longer stall the sidebar
widget or the `/provider-usage` command; the widget follows up automatically a
few seconds later. `?refresh=1` still blocks on a fresh read (manual refresh
and post-save behavior are unchanged); an account/source switch never serves
the previous account's data. A read that fails only on the wire answers with
the last good value instead of an error (see the stale fallback above), and a
failed background refresh never replaces a good document with an error one. A
persistently failing upstream is retried with exponential backoff (1 s
doubling up to 5 min) and its last good document is served for at most 24 h,
after which the error card with `lastGoodAt` replaces it; polls that arrive
during a background revalidation are answered immediately. A
settings save drops the cached reads (so the next poll re-reads with the saved
values) but keeps each provider's last good read as that fallback.
Responses carry an `ETag`; a request with `If-None-Match` gets `304` with no
body while the document is unchanged. The sidebar widget stretches its poll gap
while nothing changes (from 30 s up to 2 min).

### `GET /provider-usage/settings`

Returns the settings descriptor (`namespace`, `revision`, `value`, `base`,
`user`) plus a non-network `detection` report:

```json
{
  "ok": true,
  "namespace": "dsh-multi-provider-usage",
  "revision": 0,
  "value": { "opencodeGoEnabled": true },
  "detection": {
    "providerOrder": ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"],
    "enabled": ["deepseek", "opencode-go", "command-code", "glm", "kimi", "minimax"],
    "providers": {
      "opencode-go": { "configured": true, "entryFound": false, "fallback": { "...": "..." } },
      "command-code": { "configured": true, "source": "auth-file" },
      "glm": { "configured": true, "region": "auto", "regionHint": "bigmodel", "regionHintFrom": "route:zai-coding-cn" },
      "kimi": { "configured": false, "credentialRef": "KIMI_API_KEY", "region": "auto" },
      "minimax": { "configured": true, "credentialRef": "MINIMAX_CN_API_KEY", "credentialSource": "route", "region": "auto", "regionHint": "cn", "regionHintFrom": "route:minimax-cn" }
    }
  }
}
```

`503` means the host has no settings service or the entry has no volatile
fields; the settings page explains how to fix it.

### `POST /provider-usage/settings`

Only the fields in the table above are accepted; anything else is ignored.
`expectedRevision` gets `409` on a concurrent change. A `providerOrder` that
names some providers keeps them first and appends the others, so a patch saved
before Kimi Code and MiniMax existed still lists every provider.

```json
{
  "patch": { "commandCodeEnabled": false, "providerOrder": ["glm", "opencode-go", "command-code"] },
  "expectedRevision": 0
}
```

Cross-origin writes are refused with `403`. The usage route is read-only.

## How it is put together

| Half | File | Role |
|---|---|---|
| host (Node) | `lib/index.js` | Public entry; re-exports the config schema and registry, delegates to the modules in `lib/host/*` (common, normalize, probe, registry, usage, render, routes, apply, auto-redeem, update-info) |
| host adapters | `lib/providers.js` | Canonical window shape and the six vendor adapters; barrel over `lib/providers/*` (catalog, common, dual-host, registry, deepseek, opencode-go, command-code, kimi, minimax) and `lib/providers/glm/*` (bases, regions, messages, limits, monitor, account, read, constants). `dual-host.js` owns the two-host read GLM, Kimi Code and MiniMax share: which host is asked first, and that only a refused key moves on to the other one |
| console balance | `lib/opencode-console.js` | OpenCode console token discovery + billing status; barrel over `lib/opencode-console/*` (constants, http, url, numeric, store, credentials, status, balance, usage) |
| session fix | `lib/opencode-session.js` | `globalThis.fetch` wrapper + `llm/stream` ALS context |
| browser | `lib/client.js` (generated) | Hand-authored `window.__ModuleLoader__.load({ id, factory })` bundle: widget, settings page, locale dictionaries. Generated by `scripts/build-client.mjs` from the ordered fragments in `lib/client/parts/*.js` (manifest: `lib/client/index.js`) |
| bundle patch | `cordis.patch.yml` | Inserts the profile entry |
| desktop shell | `desktop/macos/*.swift` | AppKit status item, floating panel, WebKit host; spawns and watches the local server. `main.swift` holds the entry point, the rest is split by role (app-delegate, launch-plan, status-item, panel-window, panel-resize, web-view, token-bridge, server-process, shell-support) and compiled by `desktop/build.mjs` as one module |
| desktop host | `desktop/server.mjs` | Loopback JSON API and static panel UI; reuses the provider adapters |
| desktop helpers | `desktop/lib/*.mjs` | Paths, settings, credentials, login item, runtime, standalone usage cache, app-only updater |
| desktop build/install | `desktop/build.mjs`, `desktop/install.mjs`, `desktop/cli.mjs` | Swift build, app bundle install, LaunchAgent, CLI |
| desktop UI | `desktop/ui/*` | Framework-free HTML/CSS/JS panel; `app.js` and `style.css` are generated by `scripts/build-desktop-ui.mjs` from the ordered parts in `desktop/ui/app-parts/*` and `desktop/ui/style-parts/*` |

The desktop server shares only `lib/providers.js`, `lib/glm-auto-redeem.js` (including the shared
journal and lock) and `lib/version.js` with the plugin; its credentials, UI, cache, and settings
are standalone.

The browser bundle is composed by DSH's official client-modules scan from
`dsh.client` + `exports["./client"]`; it registers into
`sidebar.footer.action` and `plugins.bundle.config`, exactly like the reference
plugin.

The session fix wraps `globalThis.fetch` once and only adds
`x-opencode-session` when the request URL starts with the gateway base carried
by the current `llm/stream` call. The base comes from
`llm-pi-ai.providers.<route>.baseURL`, falling back to `opencodeGoBaseUrl`.

## Compatibility

- DSH `0.1.7` and above, with no upper bound (future DSH lines included); verified on `0.2.1-rc.5`.
- `@deepseek-ai/schemastery` `^3.18.4` (volatile fields / settings page).
- Node.js ≥ 22 (`engines` in `package.json`; global `fetch`, `AbortSignal.timeout`, and `node:sqlite` in the tests need 22.5+).
- `dsh-opencode-go` is optional; its absence is a normal fallback.
- Command Code's CLI auth file is optional if `COMMANDCODE_API_KEY` is set.
- The macOS desktop companion needs macOS 12+, Node.js 22+ and the Xcode
  Command Line Tools (the app is compiled during install/update);
  `desktop:build` targets the architecture of the Mac that runs it.
- A DSH runtime that does not expose `plugins.bundle.config` loses only the
  settings page; the sidebar widget and `/provider-usage` keep working. Set the
  config fields in the profile patch or the auto-generated form instead.

## Development

```bash
npm install
npm test
npm run desktop:build          # macOS + Xcode Command Line Tools
node desktop/cli.mjs run       # development launch with an isolated home
```

The tests are hermetic: a fake `globalThis.fetch` and a stub Cordis context, no
network and no real keys. They cover the schema, every adapter, OpenCode
GO service integration/fallback, aggregation and error isolation, caching,
forced refresh, the transient-failure stale fallback and balance carry-over,
settings conflicts/whitelisting, the client bundle contract, top-up balance
discovery (credential, local opencode.db and legacy auth.json) and failure isolation, and the
session-header injection. The desktop suite adds settings/credential/login-item
handling, the standalone cache, the loopback API guards, and Node resolution;
it uses temporary homes and never calls macOS APIs. 711 tests, all offline.
The suite itself needs Node.js 22.5+ (`node:sqlite`); the published plugin
runs on Node 22+.

Releasing is automated: publishing a GitHub Release triggers
[`.github/workflows/publish.yml`](.github/workflows/publish.yml), which runs the
tests and publishes to npm via trusted publishing — no local npm login needed.
The full chain and verification steps are in [docs/release.md](docs/release.md).

## License

MIT.

## Plugin marketplace

Category: UI & Experience (Status bar & widgets).

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.
