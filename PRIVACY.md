# DSH Quota · 隐私与授权 / Privacy

## 中文

- 选择 bl 或指定配置名后，插件调用百炼 CLI 查询个人用量或指定团队席位，使用当前或指定的登录账号。直接配置控制台令牌时，令牌只发送至所选站点的百炼控制台。团队版也可用专用密钥在本地签名，向 ModelStudio 请求指定席位的额度。选择 copilot-cli 后，插件通过本机 Copilot CLI 查询当前登录账号的额度，CLI 可能连接 GitHub，不发起对话。选择个人账单时用专用令牌获取登录名并查询个人月度账单。插件丢弃登录名和席位成员信息。

- 启动时检查支持的环境变量，DSH 还会读取当前模型配置中的凭据名称和支持的登录状态。新发现的在线服务商会自动启用，刷新时会向对应服务商查询额度。自动关联只保存凭据引用，不复制密钥。可在设置中停用或移除账号。

- DSH 端通过宿主的凭据引用和支持的本地登录读取额度。使用哪个接口、地区、文件和环境变量见[凭据说明](docs/guide.zh.md#凭据)。请求会把适用的凭据交给对应服务商。请只使用可信的自定义地址。DSH 命名账号使用设置中指定的同服务商凭据引用，兼容 1.0 扩展变量，别名会出现在界面和导出中，避免使用个人信息。
- 用量、套餐、重置时间和部分账号信息会由本机服务返回到 DSH 客户端。仅在受信任的 DSH 实例中使用。此版本没有新增分析上报。更新检查访问 npm，macOS 端支持启动时自动更新。
- 浏览器历史和通知默认关闭。开启历史后，同源页面可访问浏览器本地存储中的每日余额、币种、最高用量百分比、日期、可用的 Token 计数及本地账号摘要。账号隔离依赖可识别的凭据或账号信息，换账号沿用同一标识前请先在「设置 → 显示与提醒」清除记录。导出文件需自行删除。停止记录后应手动清除旧数据。通知可能在锁屏显示。
- GLM 自动用卡默认关闭，已保存的开关值会保留。使用重置卡会改变服务商账户状态，无法撤销。请在 DSH 和独立面板分别核对设置。
- macOS 新保存密钥进入系统钥匙串。旧版 desktop.json 中的密钥会在下次保存密钥并回读验证后迁移。迁移前旧文件仍含密钥，旧备份需自行保护或清理。卸载时加 `--purge` 会删除本地设置和对应钥匙串条目。Windows 面板将新密钥保存在当前用户的 Windows 凭据管理器。密钥通过本地进程管道传递。
- 打开设置时，本地检测检查受支持的凭据、登录状态，以及 Codex 和 Claude Code 的登录文件、近期会话或快照文件是否存在。仅检测文件时不读取会话正文或登录令牌，不会开启快照，也不验证密钥是否有效。
- 在设置中启用 Codex 或沿用 `DSH_QUOTA_CODEX_LOCAL=1` 时，插件读取 `$CODEX_HOME/sessions`（默认 `~/.codex/sessions`）近期最多 8 个会话文件各末尾 256 KiB（未找到额度事件时扩大到最多 1 MiB），在本地解析额度事件。Claude Code 使用下方状态栏命令。两者不上传会话正文，仅读取最近 24 小时内未重置的窗口，可能来自之前的登录。在所在应用的账号设置中关闭对应开关即可停用；沿用环境配置时也可移除对应环境变量并重启 DSH。

## Claude Code

如需启用，请运行 `npm install -g dsh-multi-provider-usage`，确保 Claude Code 能找到 `dsh-quota-claude`。将下方字段合并进个人 Claude Code 设置。已有状态栏时请保留原命令，按需将同一份标准输入另传给 `dsh-quota-claude --quiet`。在插件或独立面板的账号设置中开启 Claude Code。Claude Code 需在状态栏输入中提供额度数据。

Install the command with `npm install -g dsh-multi-provider-usage`. Merge this field into your [Claude Code status line settings](https://code.claude.com/docs/en/statusline) only if you want to use this status line. To keep an existing command, pipe a copy of the input to `dsh-quota-claude --quiet` instead. Enable Claude Code in the account settings of each app you use. Availability depends on Claude Code supplying rate limits.

```json
{ "statusLine": { "type": "command", "command": "dsh-quota-claude" } }
```

命令只保存时间戳、百分比和重置时间。停用后可移除状态栏命令并删除快照。The command stores only the timestamp, percentages and resets in `~/.dsh-provider-usage/claude-quota.json` (base directory overridable with `DSH_PROVIDER_USAGE_HOME`). Remove the command and delete the snapshot to stop recording.

## English

- Selecting bl or a named profile runs Bailian CLI for individual usage or the chosen team seat using the active or named login. Direct console tokens go to the selected Bailian site. Direct team requests are signed locally for a single ModelStudio seat. Selecting copilot-cli requests quota from the signed-in Copilot CLI, which may contact GitHub. No chat is started. Personal billing uses a dedicated token to resolve the GitHub login and read personal monthly billing. Login names and seat member details are discarded.

- Startup checks supported environment variables. DSH also checks model credential names and supported sign-ins. Newly discovered online providers are enabled automatically and receive usage requests on refresh. Automatic links store references only. Disable or remove accounts in Settings.
- [Credential sources and endpoints](docs/guide.md#credentials) include DSH credential references and supported local sign-ins. Corresponding providers receive authentication when queried. Trust custom endpoints before use. Named accounts use vendor-specific credential references or legacy environment variables. Keep aliases non-sensitive as they appear in the UI and exports.
- Use trusted DSH hosts only. Clients can see quotas, plans, resets and some account information. No new analytics reporting is added. Update checks contact npm. The Mac app can auto-update on launch.
- Browser history and notifications are opt-in. Same-origin pages can access local daily balances, currency, peak window percentage, date, optional token counts and a local account digest. Use Clear History before reusing an ID for another account. Turning recording off does not erase stored rows. Delete exports separately. Alerts may appear on the lock screen.
- GLM auto-use is off by default. Existing stored values persist. Review both app and plugin settings. Redeeming a card changes the account irreversibly.
- New Mac credential saves use Keychain. Existing plaintext credentials migrate on the next verified credential save. Protect any old copies and backups. Uninstall with `--purge` removes settings and the associated item. Windows stores saved keys in the current user’s Credential Manager and passes them through a local process pipe.
- Settings checks supported credentials and local logins. Codex and Claude Code hints use file metadata only. Discovery does not open their login tokens or session contents, enable snapshots or verify API keys.
- When enabled in settings or through `DSH_QUOTA_CODEX_LOCAL=1`, the local reader inspects the last 256 KiB (up to 1 MiB if no quota event is found) of up to eight recent files under `$CODEX_HOME/sessions` (default `~/.codex/sessions`). Neither snapshot integration transmits conversation text. Windows that have reset and snapshots older than 24 hours are excluded. Results may belong to a prior login. Turn off either reader in each app’s account settings. In legacy environment mode you can also unset the variables and restart DSH.

## 1.0 账号隔离 / History isolation

DSH 在可写的配置目录生成随机文件 `.dsh-quota-history-key`。它不包含 API Key。凭据的本地带密钥摘要用于区分账号，浏览器再使用独立随机值派生历史标识。请勿分享此文件。只读配置下重启可能导致历史分组改变。已开启提醒时，浏览器最多保留 100 个账号最近一天的提醒状态用于去重。旧版历史可单独导出或清除。

DSH creates a random `.dsh-quota-history-key` under a writable profile. It contains no API keys. Keep it private. A keyed digest distinguishes credentials. The browser adds its own salt for history. A read-only profile may start a new partition after restart. With alerts enabled, the browser uses up to 100 recent account states for one-day deduplication. Legacy history can be exported separately or cleared.
