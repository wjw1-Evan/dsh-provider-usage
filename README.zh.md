# DSH Quota · AI 编程用量与余额

[English](README.md) · [产品预览](https://wjw1-evan.github.io/dsh-provider-usage/?lang=zh) · [完整手册](docs/guide.zh.md) · [隐私与授权](PRIVACY.md)

在 **DeepSeek Harness 侧边栏**查看余额、已用额度和重置时间，写代码时不用来回切换服务商后台。

<img src="docs/widget.png" width="264" align="right" alt="DSH 侧边栏用量卡片">

## 快速安装

从 0.40 升级？先看 [1.0 迁移与兼容说明](docs/upgrade.md)。

需要 Node.js 22+。根据使用的 DSH 配置选择一条命令。

**桌面端** — 首次使用先打开 DeepSeek Harness Desktop 完成初始化，完全退出后再安装。

```sh
dsh plugin --profile desktop add dsh-multi-provider-usage
```

**网页端**

```sh
dsh plugin --profile web add dsh-multi-provider-usage
```

安装后**重启一次 DSH**，查看侧边栏或运行 `/provider-usage`。插件优先使用已有的受支持凭据。尚未配置的服务收在「添加服务商」下。如果已配置的卡片报错，请在插件设置中核对凭据、区域和套餐。

## 可以查看哪些数据

| 服务 | 数据 |
|---|---|
| DeepSeek | 余额、充值和赠送构成 |
| OpenCode GO、Command Code | 套餐额度、可用的控制台余额 |
| GLM | 套餐窗口、重置卡，官方站点返回可用余额时一并显示 |
| Kimi Code、MiniMax | 套餐用量、重置时间。MiniMax 按量密钥 `sk-api-` 显示余额 |
| 小米 MiMo | 账户余额、现金、赠金、冻结金额及授信明细 |
| MiMo Token Plan 个人版 | 中国、新加坡、阿姆斯特丹的计费周期积分及重置时间 |
| Moonshot 开放平台 | 国内站人民币、国际站美元余额及充值和赠送明细 |
| 千问 Token Plan 个人版 | 国内站和国际站，显示实际返回的 5 小时、日、周或月用量及重置时间 |
| 千问 Token Plan 团队版 | 北京和新加坡，按指定席位显示计费周期积分及余量 |
| GitHub Copilot | CLI 高级请求额度，或个人月度账单用量和可选的自定预算 |
| OpenRouter | 账单接口返回的已购额度减去已用金额 |
| Vercel AI Gateway | 美元余额及有效的 Token Pass 五小时窗口 |
| Codex、Claude Code | 可选的本地额度快照，带采集时间 |

点击侧边栏的「设置」，在顶部的「显示与提醒」切换极简、标准和专业模式，可按用量排序或沿用自定义顺序。极简模式每个周期一行，显示用量条、已用百分比和重置倒计时，超限或限流时优先显示状态。标准模式增加时间进度条、Token 统计、用尽预测和高峰提示（如有）。三种模式共用折叠记录，点击服务商标题即可展开或收起。

| 极简 | 标准 |
|---|---|
| ![极简模式示例](docs/compact.png) | ![标准模式示例](docs/standard.png) |

开启历史后可查看 7 天、30 天或最近 30 天内自选日期的趋势，按范围导出 CSV 和 JSON。每天按 UTC 保留最后一次有效读数，记录余额和当次各窗口的最高已用占比。服务商提供 Token 计数时会一并记录，包含可用的输入、输出与缓存明细。跨日累计值不能直接相加。充值也会改变余额，请勿把余额变化直接当成消费。

侧边栏运行时，可选择接收浏览器通知，包括低余额、已用达到 90%、恢复和 GLM 重置卡即将到期。可开启本地时间 22:00 至次日 08:00 静音。**GLM 自动用卡默认关闭**，已有开关值会保留。用卡不可撤销，升级时请核对设置。

## 设置服务商与多账号

在 DSH 设置的「服务商和账号」中，可按服务商或别名搜索。直接在账号卡片上修改别名、地区或凭据名称。切换到「显示与提醒」会保留草稿，账号修改仍需保存。

DSH、macOS 和 Windows 启动时会检查支持的服务商环境变量。DSH 还会检查宿主登录、凭据和当前模型配置的凭据引用。新服务商会自动添加并启用。首次发现千问 Token Plan、MiMo Token Plan 或 Moonshot 时，各地区的独立凭据可以同时导入。已有同一服务商的账号（包括停用账号或其他地区账号）时，保留原来的别名、地区、凭据和开关。手动移除的关联不会在重启时自动恢复。

启动检测只判断凭据是否存在。刷新额度时才向对应服务商发起查询。要添加更多账号，展开列表底部的「更多服务商和账号」。

### 千问和 Copilot 的查询授权（1.8 起）

三端启动时自动检测下表中的专用凭据。DSH 设置只填写凭据名称，凭据值先保存在 DSH 凭据管理中。独立端可在账号编辑区输入凭据值。切换地区会保留凭据，请同时确认对应账号属于目标地区。

| 服务 | 凭据名称 | 凭据值 |
|---|---|---|
| 千问个人版 | `QWEN_TOKEN_PLAN_INDIVIDUAL_CN_BILLING` 或 `QWEN_TOKEN_PLAN_INDIVIDUAL_INTL_BILLING` | `bl` 使用当前登录配置，也可指定 `bl:work`，其中 work 是已登录的百炼 CLI 配置名。也可用 `console:控制台访问令牌` |
| 千问团队版 | `QWEN_TOKEN_PLAN_TEAM_CN_BILLING` 或 `QWEN_TOKEN_PLAN_TEAM_INTL_BILLING` | `bl::席位ID` 或 `bl:work:席位ID`。也可用 `seat:席位ID:AccessKeyId:AccessKeySecret`，仅授予专用 RAM 用户 `modelstudio:GetSubscriptionSeatDetails` 读取权限 |
| GitHub Copilot | `GITHUB_COPILOT_BILLING_TOKEN` | `copilot-cli` 或个人账号的细粒度令牌（`github_pat_`），只开启 Account permissions → Plan → Read-only |

个人版可用 `npm install -g bailian-cli` 安装[百炼 CLI](https://github.com/modelstudioai/cli)，再用 `bl auth login --console --config work` 登录。国际站登录时加 `--console-site international`，并为不同账号使用不同配置名。用 `bl usage token-plan --config work --output json` 检查用量。选择 `bl` 时会跟随 CLI 当前登录账号，多账号建议指定配置名。Windows 通过 npm 全局安装目录运行 CLI。直接提供的控制台令牌过期后需要更新。

团队版可通过 `bl auth login --oauth` 登录有 OpenAPI 权限的账号，确保配置地区与席位一致。团队版需要账号支持 [GetSubscriptionSeatDetails](https://api.aliyun.com/api/ModelStudio/2026-02-10/GetSubscriptionSeatDetails)。该权限可以查询多个席位，插件仅请求指定席位。请勿使用主账号密钥。模型 API Key 无法代替查询授权。

已登录 GitHub Copilot CLI 时，填写 `copilot-cli` 可查询当前账号的高级请求用量、上限和剩余额度。此实验性接口需要 CLI 返回有限额度。无限套餐或缺少数据时不推算上限。

[GitHub 个人账单](https://docs.github.com/en/rest/billing/usage)只涵盖个人承担的用量。按 UTC 自然月汇总折扣前的用量，默认仅显示用量。在专用令牌末尾加 `|credits=1000` 或 `|requests=300` 可设自定月预算，仅在账单单位匹配时显示预算进度。预算由用户设置，与官方套餐额度分开显示。组织付费席位和没有记录的月份不会被当成零用量。不会自动读取 `GH_TOKEN` 或 `GITHUB_TOKEN`。

**小米和 Moonshot（1.7 起）**

- MiMo 普通 API 使用 `XIAOMI_API_KEY`（`sk-`）。个人版 Token Plan 使用 `tp-` 密钥，按地区设置 `XIAOMI_TOKEN_PLAN_CN_API_KEY`、`XIAOMI_TOKEN_PLAN_SGP_API_KEY` 或 `XIAOMI_TOKEN_PLAN_AMS_API_KEY`。暂不支持团队版套餐。
- Moonshot 国内站用 `MOONSHOT_CN_API_KEY`，国际站用 `MOONSHOT_INTL_API_KEY`。通用的 `MOONSHOT_API_KEY` 默认指向国内站，DSH 插件优先按模型配置识别地区。两站共用同一引用且地区冲突时，请手动选择。Kimi Code 账号单独管理。
- 修改已保存账号的地区会保留原凭据名称。若新地区使用另一把密钥，请同时更新凭据。

OpenRouter 和 Vercel AI Gateway 可识别 `OPENROUTER_API_KEY`、`AI_GATEWAY_API_KEY` 和 `VERCEL_AI_GATEWAY_API_KEY`。Codex 和 Claude Code 的本地文件只提示可能有账号，读取快照要单独开启。

| 使用入口 | 操作 |
|---|---|
| DSH 侧边栏 → 设置 | 点搜索框旁的「＋ 添加账号」，选择服务商和地区，再点「添加账号」，填写别名和凭据名称后保存。也可直接关联检测到的凭据 |
| macOS 独立面板 → 设置 → 更多服务商和账号 | 选择服务商，填写别名和密钥，点「添加账号」。每项单独保存，密钥进入钥匙串 |
| Windows 独立面板 → 设置 | 从列表或「更多服务商和账号」中选择服务商，再从账号列表选「＋ 添加账号」，填写密钥并保存。编辑时可直接修改别名、地区和启用状态，密钥留空即可保留原密钥 |

三个入口都可管理最多 16 个扩展账号，另有 Codex 和 Claude Code 独立开关。各端配置独立。Codex 需要近期本地会话，Claude Code 需先[配置状态栏](PRIVACY.md)。快照代表采集时的账号，不保证是当前登录账号。

**以两个 Kimi Code 账号为例**。先将密钥分别保存在 DSH 凭据管理中，名称为 `KIMI_WORK` 和 `KIMI_HOME`。选择对应地区的 Kimi Code，点「添加账号」，别名填 `WORK`，凭据名称填 `KIMI_WORK`。再次添加同一服务商，填写 `HOME` 和 `KIMI_HOME`，然后保存。已有本地登录时可直接编辑对应行。删除关联不会删除 DSH 凭据。请勿在凭据名称里填入密钥原文。

**直接编辑已有账号（1.4 起）**。在 DSH 修改账号卡片，macOS 点击「编辑」，Windows 在服务商的账号列表中选中原账号。修改别名或地区后保存，无需删除重建。GLM、Kimi Code、MiniMax 支持国内版和国际版切换。同一服务商、同一地区的账号请使用不同别名。

切换地区后，请求会发往新地区。若原密钥不适用，请同时替换。DSH 保留原凭据名称，即使名称包含旧地区或旧别名。独立面板的密钥留空会沿用原凭据，环境变量仍从原处读取。切换 GLM 默认账号的地区或密钥后，需要重新确认自动用卡。

[DSH 设置截图](docs/dsh-accounts.png) · [macOS 设置截图](docs/mac-accounts.png)

## DSH 环境变量兼容方式

启动时也会检查 1.0 的扩展变量。一个服务商有多个变量时，优先使用标准凭据，其他账号可在设置中手动添加。已保存的快照开关保持不变。

如需沿用环境配置，可在启动 DSH 的进程环境中设置以下变量并重启。请勿把真实密钥写入命令历史或代码库。

命名账号格式为 `DSH_QUOTA_<服务代码>_KEY_<别名>`。例如 `DSH_QUOTA_GLM_CN_KEY_WORK`。不需要别名可去掉最后的下划线和别名。

| 服务代码 | 用途 |
|---|---|
| `XIAOMI`、`MOONSHOT_CN`、`MOONSHOT_INTL` | API 余额 |
| `XIAOMI_TOKEN_PLAN_CN`、`XIAOMI_TOKEN_PLAN_SGP`、`XIAOMI_TOKEN_PLAN_AMS` | 个人套餐积分 |
| `DEEPSEEK`、`OPENROUTER`、`VERCEL` | 余额，Vercel 的 Token Pass 额度单独展示 |
| `OPENCODE_GO`、`COMMAND_CODE` | 套餐窗口，Command Code 另含可用的充值额度 |
| `GLM_CN`、`KIMI_CN`、`MINIMAX_CN` | 中国区套餐 |
| `GLM_INTL`、`KIMI_INTL`、`MINIMAX_INTL` | 国际区套餐 |

扩展账号按指定区域查询，不跨区重试，不自动使用重置卡，不读取 OpenCode 控制台。

- `DSH_QUOTA_OPENROUTER_KEY` 需要账单读取权限，受限赠金可能与后台显示不同。
- `DSH_QUOTA_DEEPSEEK_KEY_WORK`、`DSH_QUOTA_OPENROUTER_KEY_PERSONAL` 可添加不同账号。后缀为 1 至 32 位大写英文字母、数字或下划线，首位为字母或数字。合计按名称排序读取前 16 个扩展账号。
- `DSH_QUOTA_CODEX_LOCAL=1` 从近期本地会话末尾读取五小时和每周额度。数据最多保留 24 小时，可能来自上次登录的账号。
- [Claude Code 配置及数据说明](PRIVACY.md)。本地快照不参与历史统计和浏览器提醒。

## 独立桌面面板

独立面板支持上述在线服务及两种本地快照，无需启动 DSH。

**macOS 12+** 需要 Xcode 命令行工具。运行 `npx dsh-multi-provider-usage install` 安装菜单栏悬浮面板，支持登录启动和自动更新。新保存的密钥进入 macOS 钥匙串。菜单栏可开启「余额与额度提醒」，首个读数建立基线，此后跨越阈值或恢复时通知。[安装、更新与卸载](docs/guide.zh.md#macos-桌面版)

**Windows** 使用 Windows PowerShell 和 Windows Forms。可在「设置」中选择服务商保存或删除凭据，也可设置环境变量 `DEEPSEEK_API_KEY`、`OPENCODE_GO_API_KEY`、`COMMANDCODE_API_KEY`、`ZAI_API_KEY`、`KIMI_API_KEY`、`MINIMAX_API_KEY`。运行 `npx --package=dsh-multi-provider-usage dsh-quota-windows`，面板每分钟自动刷新，也可手动刷新，重置时间采用本地时区，关闭窗口即停止。需本机策略允许该脚本运行。

![侧边栏、桌面与设置预览](docs/tour.gif)

## 帮助与开发

[凭据](docs/guide.zh.md#凭据) · [配置](docs/guide.zh.md#配置) · [开发](docs/guide.zh.md#开发) · [更新日志](https://github.com/wjw1-Evan/dsh-provider-usage/releases) · [反馈问题](https://github.com/wjw1-Evan/dsh-provider-usage/issues)

反馈时请提供系统、DSH 版本和服务商名称，先移除密钥、账号和账单数据。

项目参考了 [Astervolans/dsh-opencode-go-usage](https://github.com/Astervolans/dsh-opencode-go-usage)。请认准 npm 包名 `dsh-multi-provider-usage`，不含 multi 的同名包属于其他项目。

[MIT 许可证](LICENSE)
