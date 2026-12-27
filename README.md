# DSH Quota · dsh-multi-provider-usage

[简体中文](README.zh.md) · [Live preview](https://wjw1-evan.github.io/dsh-provider-usage/?lang=en) · [Reference](docs/guide.md) · [Privacy](PRIVACY.md)

![npm](https://img.shields.io/npm/v/dsh-multi-provider-usage) ![Downloads](https://img.shields.io/npm/dm/dsh-multi-provider-usage) ![Tests](https://github.com/wjw1-Evan/dsh-provider-usage/actions/workflows/test.yml/badge.svg) ![MIT](https://img.shields.io/badge/license-MIT-08765a)

See AI coding balances, quota windows and reset times in the **DeepSeek Harness sidebar**. Check usage without leaving your current conversation.

<img src="docs/widget.png" width="264" align="right" alt="DSH sidebar with five subscription cards">

## Quick start

[Upgrading from 0.40? Read the 1.0 migration notes](docs/upgrade.md#english).

Use Node.js 22+ and choose your DSH profile.

**Desktop** — open DeepSeek Harness Desktop once, then quit it before installing.

```sh
dsh plugin --profile desktop add dsh-multi-provider-usage
```

**Web**

```sh
dsh plugin --profile web add dsh-multi-provider-usage
```

**Restart DSH once.** Open the sidebar or run `/provider-usage`. Existing supported DSH credentials are used automatically. Use **Add provider** for missing keys. If a configured card reports an error, check the selected region, credential and plan in Plugins → DSH Quota.

## What you can track

| Service | Reading |
|---|---|
| DeepSeek | Balance, top-ups and grants |
| OpenCode GO · Command Code | Quotas and available console balances |
| GLM | Quota windows, reset cards and available balance when reported by the official site |
| Kimi Code · MiniMax | Plan usage and reset times. MiniMax pay-as-you-go keys starting with `sk-api-` show wallet balance |
| Xiaomi MiMo | Account balance, cash, gifts, frozen funds and credit |
| MiMo personal Token Plan | Billing period credits and reset time in China, Singapore and Amsterdam |
| Moonshot API | CNY in China or USD internationally, including cash and voucher details |
| Qwen Token Plan Individual | China and international usage windows and resets, when reported |
| Qwen Token Plan Team | Beijing and Singapore seat credits and reset times |
| GitHub Copilot | CLI premium request quota or personal monthly usage with an optional budget |
| OpenRouter | Remaining credits via the billing API |
| Vercel AI Gateway | USD balance and active five-hour Token Pass window |
| Codex · Claude Code | Optional local snapshots with timestamps |

In **Settings → Display & alerts**, select **Compact**, **Standard** or **Pro**. Compact shows one line per quota window with usage and time to reset. Limit warnings take priority. Standard adds time bars, token counts, forecasts and peak hours when available. All three modes remember the same expanded and collapsed cards. Click a provider heading to toggle it. Sort by usage or keep your configured order.

| Compact | Standard |
|---|---|
| ![Compact example](docs/compact.png) | ![Standard example](docs/standard.png) |

Turn on history for 7/30-day charts, custom UTC ranges within 30 days and filtered CSV or JSON exports. Each UTC day retains the last fresh balance and highest used percentage across windows at that reading. Reported token counts include input, output and cache details when available. Do not sum cumulative period totals across days. Changes in balance include top-ups and do not measure spend.

Browser notifications are optional. While the widget is active, it can warn about low balances, 90% usage, recovery and expiring GLM cards. Optional quiet hours run from 22:00 to 08:00 local time. GLM auto-use defaults to **off**. Review any previously saved switch before upgrading. Spending a reset card is irreversible.

## Account settings

In DSH Settings, search **Providers and accounts** by provider or alias. Edit the alias, region or credential name directly on the account card. Switching to **Display & alerts** keeps your draft. Save account changes before leaving Settings.

DSH, macOS and Windows check supported provider environment variables at launch. DSH also checks supported logins, credentials and credential references in the active model configuration. New providers are enabled automatically. First-time discovery can import distinct regions together for Qwen Token Plan, MiMo Token Plan and Moonshot. Existing providers keep their aliases, regions, credentials and switches, even when disabled or configured for another region. Removing a link prevents automatic relinking on restart.

Discovery checks for credentials locally. Usage refreshes query the provider. Expand **More providers and accounts** below the list to link additional accounts.

### Qwen and Copilot billing access (1.8+)

All three clients detect dedicated billing variables at startup. Save the value in DSH Credentials and enter only its name in DSH settings. Standalone panels also accept values in the account editor. Region edits retain the credential, so check that it belongs to the new region.

| Service | Credential name | Value |
|---|---|---|
| Qwen Individual | `QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING` or `QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING` | Use `bl` for the active login or `bl:work` for a signed-in Bailian CLI profile. Alternatively use `console:accessToken` |
| Qwen Team | `QWEN_TOKEN_PLAN_TEAM_CN_BILLING` or `QWEN_TOKEN_PLAN_TEAM_INTL_BILLING` | `bl::seatId` or `bl:work:seatId`. Alternatively use `seat:seatId:AccessKeyId:AccessKeySecret` for a dedicated RAM user with only `modelstudio:GetSubscriptionSeatDetails` |
| GitHub Copilot | `GITHUB_COPILOT_BILLING_TOKEN` | `copilot-cli` or a fine-grained personal access token (`github_pat_`) with Account permissions → Plan → Read-only |

For personal plans, install [Bailian CLI](https://github.com/modelstudioai/cli) with `npm install -g bailian-cli` and run `bl auth login --console --config work`. Add `--console-site international` for international logins. Use a separate profile per account. Check with `bl usage token-plan --config work --output json`. Use named profiles for multiple accounts. The `bl` shortcut follows the current login. Windows uses the global npm installation. Replace direct console tokens when they expire.

For teams, use `bl auth login --oauth` with an OpenAPI-enabled profile in the seat’s region. Team plans require [GetSubscriptionSeatDetails](https://api.aliyun.com/api/ModelStudio/2026-02-10/GetSubscriptionSeatDetails) access. This permission can cover multiple seats. The plugin queries only the selected seat. Avoid root credentials. Model API keys cannot authorize billing.

With a signed-in GitHub Copilot CLI, enter `copilot-cli` to see premium requests used, total and remaining. This experimental interface requires a finite quota from the CLI. Unlimited or absent quotas have no estimated cap.

[GitHub billing](https://docs.github.com/en/rest/billing/usage) reports gross consumption for the current UTC month without a plan cap. Append `|credits=1000` or `|requests=300` to the dedicated token for a custom monthly budget. Its progress appears only when units match. This limit is user-defined. Organization-billed seats and missing personal reports do not count as zero. General `GH_TOKEN` and `GITHUB_TOKEN` credentials are ignored.

**MiMo and Moonshot (since 1.7)**

- Use `XIAOMI_API_KEY` for standard MiMo keys (`sk-`). For personal Token Plan keys (`tp-`), use `XIAOMI_TOKEN_PLAN_CN_API_KEY`, `XIAOMI_TOKEN_PLAN_SGP_API_KEY` or `XIAOMI_TOKEN_PLAN_AMS_API_KEY`. Team plans are unsupported.
- Use `MOONSHOT_CN_API_KEY` for China and `MOONSHOT_INTL_API_KEY` internationally. The generic `MOONSHOT_API_KEY` defaults to China. The DSH plugin prioritizes the configured model route and skips conflicting assignments. Manage Kimi Code separately.
- Region edits retain the saved credential name. Update the credential too if the new region requires a different key.

OpenRouter and Vercel AI Gateway recognize `OPENROUTER_API_KEY`, `AI_GATEWAY_API_KEY` and `VERCEL_AI_GATEWAY_API_KEY`. Local files can suggest Codex or Claude Code without enabling snapshot reads.

| App | Where to configure |
|---|---|
| DSH | Choose **+ Add account** beside the search box in Settings. Select a provider and region, choose Add account, enter an alias and credential name, then save |
| macOS | Settings → More providers and accounts. Choose a provider and region, enter an alias and key, then add the account. Each edit saves separately in Keychain |
| Windows | Settings → select a provider → Add account. Save a key, replace it, disable or delete the account. Edit the alias or region directly and leave the key blank to keep it |

Each app independently supports 16 additional accounts plus two local snapshot switches. Codex requires a recent session. [Claude Code requires status line setup](PRIVACY.md). Snapshots may reflect a previous login.

**Two Kimi Code accounts in DSH**. Store separate keys as `KIMI_WORK` and `KIMI_HOME` in DSH Credentials. Select the Kimi Code region, click Add account, and enter alias `WORK` and reference `KIMI_WORK`. Repeat with `HOME` and `KIMI_HOME`, then save. You can also edit a detected account directly. Removing the association leaves the DSH credential intact. Never paste an API key in the reference field.

**Editing saved accounts (1.4+)**. Edit the card in DSH, click Edit on macOS, or select the existing account under its provider on Windows. Change its alias or region and save. GLM, Kimi Code and MiniMax support China and international regions. Use unique aliases within each provider and region.

Requests go to the chosen region. Replace the key if the current one is not valid there. DSH keeps the original credential reference, even if its name contains the old region or alias. Leave the key blank in either desktop panel to keep its current source. Changing the default GLM region or key clears automatic reset-card permission.

[DSH settings](docs/dsh-accounts.png) · [Mac settings](docs/mac-accounts.png)

## DSH environment compatibility

Startup also checks version 1.0 environment variables. Standard credentials take priority. Add other accounts manually in Settings. Saved snapshot switches are preserved.

Set these in the environment of the DSH process and restart. Keep real keys out of shell history and Git.

Use `DSH_QUOTA_<CODE>_KEY_<ALIAS>`, e.g. `DSH_QUOTA_GLM_CN_KEY_WORK`. The suffix (including the underscore) is optional.

| Code | Additional account data |
|---|---|
| `XIAOMI`, `MOONSHOT_CN`, `MOONSHOT_INTL` | API balances |
| `XIAOMI_TOKEN_PLAN_CN`, `XIAOMI_TOKEN_PLAN_SGP`, `XIAOMI_TOKEN_PLAN_AMS` | Personal plan credits |
| `DEEPSEEK`, `OPENROUTER`, `VERCEL` | Balance with Token Pass separate for Vercel |
| `OPENCODE_GO`, `COMMAND_CODE` | Quota windows and available Command Code top-ups |
| `GLM_CN`, `KIMI_CN`, `MINIMAX_CN` | Mainland China plan |
| `GLM_INTL`, `KIMI_INTL`, `MINIMAX_INTL` | International plan |

Extra accounts stay in their selected region and skip reset-card redemption and OpenCode console access.

- `DSH_QUOTA_OPENROUTER_KEY` requires access to billing data. Credits reflect purchased credits less usage. Restricted grants may differ.
- Use `DSH_QUOTA_DEEPSEEK_KEY_WORK` or `DSH_QUOTA_OPENROUTER_KEY_PERSONAL` for named accounts. The suffix is 1–32 uppercase letters, digits or underscores starting with a letter or digit. The first 16 keys in alphabetical order are read.
- `DSH_QUOTA_CODEX_LOCAL=1` reads recent local session tails for five-hour and weekly limits. A snapshot can belong to a previous login. It expires within 24 hours.
- [Claude Code setup and data handling](PRIVACY.md). Local snapshots are excluded from browser history and alerts.

## Standalone panels

The panels support the online services above and two local snapshot sources. DSH is optional.

**macOS 12+** requires Xcode Command Line Tools. Run `npx dsh-multi-provider-usage install` for the floating menu bar panel with login startup and automatic updates. Keys saved in Settings use macOS Keychain. Enable Balance & Quota Alerts in the menu bar for threshold and recovery notifications after the first reading. [Installation, updates and removal](docs/guide.md#macos-desktop-companion).

**Windows** uses Windows PowerShell and Windows Forms. Save or delete a credential under Settings, or set one or more of `DEEPSEEK_API_KEY`, `OPENCODE_GO_API_KEY`, `COMMANDCODE_API_KEY`, `ZAI_API_KEY`, `KIMI_API_KEY`, `MINIMAX_API_KEY` in the launching environment. Run `npx --package=dsh-multi-provider-usage dsh-quota-windows` for a panel with manual refresh, 60-second polling and local reset times. Requires local policy to allow the script. Close the window to stop.

![Product tour with sidebar, desktop and settings previews](docs/tour.gif)

## Help and development

- [Credentials](docs/guide.md#credentials) · [Configuration](docs/guide.md#configuration) · [API](docs/guide.md#http-api) · [Tests](docs/guide.md#development) · [Releases](https://github.com/wjw1-Evan/dsh-provider-usage/releases)
- [Report an issue](https://github.com/wjw1-Evan/dsh-provider-usage/issues). Include your OS, DSH version and provider. Remove account details, tokens and billing data.
- Inspired by [Astervolans/dsh-opencode-go-usage](https://github.com/Astervolans/dsh-opencode-go-usage). The npm package is `dsh-multi-provider-usage`. The shorter npm name belongs to a different project.

## Plugin marketplace

Category: UI & Experience (Status bar & widgets).

This project authorizes [DSH Plugin](https://dsh-plugin.org/) to list this repository and display its plugin information.

[MIT License](LICENSE)
