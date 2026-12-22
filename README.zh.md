# dsh-multi-provider-usage

**一屏查看 DeepSeek 余额与 OpenCode GO、Command Code、GLM Code Plan、Kimi Code、
MiniMax 的套餐用量——既是
[DSH](https://github.com/deepseek-ai/deepseek-harness) 侧边栏组件，也是独立的
macOS 面板，可悬浮在窗口上方或贴在桌面。**

![macOS 桌面面板：套餐一屏掌握](docs/desktop.png)

这个 DSH 插件把所有服务商堆叠在同一个侧边栏组件里。它以
[`@astervolans/dsh-opencode-go-usage`](https://github.com/Astervolans/dsh-opencode-go-usage)
为蓝本——同样的双端包结构、同源代理、侧边栏插槽和 Plugins 面板设置页——从单一
服务商扩展到六个。

> npm 上 `dsh-provider-usage` 已被另一个插件占用，所以包名使用
> `dsh-multi-provider-usage`。HTTP 路由（`/provider-usage/*`）和聊天命令
> （`/provider-usage`）仍保持简短。

本包同时提供两种形态：可只装 DSH 插件、只装 macOS App，或两者都装。
macOS 面板可登录时自动启动，DSH 关闭后仍会刷新；它从
`~/.dsh-provider-usage/desktop.json` 或自身环境变量读取密钥，不依赖 DSH 进程
或凭据库（见 [macOS 桌面版](#macos-桌面版)）。同样的数字也留在 DSH 侧边栏：

![侧边栏组件：服务商堆叠显示](docs/widget.png)

## 功能


- **一个组件，一列显示所有服务商。** 所有启用的服务商纵向排列；每家标题带最满窗口的
  百分比和充值余额，服务商图标在不可用（报错、禁用或状态未知）时变灰。点击某一家标题
  即可折叠/展开该家的套餐窗口、
  额度条和时间条；折叠状态本地保存，可长期只展开需要看的几家。
- **DeepSeek 余额** — 账户余额（`GET https://api.deepseek.com/user/balance`）作为第一
  张卡显示，上方是余额徽章，下方一行标出「充值 / 赠送」的构成。DeepSeek 是按量付费、
  没有 5 小时 / 周 / 月窗口，所以这张卡没有进度条，只占一行；余额 ≤ 5 时徽章转黄、
  ≤ 1 转红，接口返回 `is_available: false`（余额不足以调用）时直接给出提示。余额为 0
  时接口不返回币种行、只带 `is_available: false`，卡片显示 ¥0.00 与「余额不足」提示，
  而不是一张错误卡。默认显示，可用 `deepseekEnabled` 关闭；`deepseekBaseUrl` 可填到
  `/v1`，也可填完整的 `/chat/completions` 地址。
- **OpenCode GO** — 5 小时窗口、周窗口、月窗口（API 中 5 小时字段名为 `rolling`）。优先读取
  `dsh-opencode-go` 插件当前账号的 `opencodeGoUsage` 宿主服务，失败时回退到官方
  `GET /v1/usage`。有 OpenCode 控制台登录时，卡片底部汇总行会显示当前套餐周期的
  token 消耗（`Token: …`，输入 + 输出 + 缓存，0.8.13 起），数据来自控制台的
  `/console/api/v2/usage/export` CSV；tooltip 还会带上账单周期、控制台工作区、缓存
  命中率、主要模型及请求数。CSV 导出上限 8 MiB；周期无效（空或倒置）时不显示 Token
  行而不是显示 0；周期长度按 30 天推定，所以 31 天的月会少算首日、2 月会多算上期
  2 天。按当前速度会在重置前耗尽周/月窗口时，该行会显示线性推算的用尽日期。卡片底部
  还会标出 DeepSeek 模型的峰谷时段（工作日 09:00–12:00、
  14:00–18:00，UTC+8；0.29.0 起），并用「高峰中 / 非高峰」小标签实时显示状态：只有
  DeepSeek V4.1 Flash / V4 Pro 在高峰按低谷价 2 倍计费、额度也按 2 倍消耗，其他
  模型不分峰谷；悬停可看到北京时间与距离下次切换的倒计时。
- **Command Code** — 月度额度池、5 小时窗口、周窗口，数据来自官方
  `/v1/billing/*` 与 `/v1/usage/summary`。账单查询会携带 `/v1/whoami` 返回的组织 ID。仅当该接口返回 404 或 410 时，整组请求才回退到 `/alpha/`。
  5 小时/周窗口直接显示已用/上限积分；
  月窗口 token 总量放在卡片底部汇总行，其 tooltip 带上账单周期与套餐剩余积分。卡片底部同样标出 DeepSeek 模型的
  峰谷时段（工作日 09:00–12:00、14:00–18:00，UTC+8；0.8.11 起），并用「高峰中 / 非高峰」小
  标签实时显示当前状态；DeepSeek 高峰全价、其余时间与周末半价，所以高峰跑 DeepSeek
  时同样多的额度大约只能买一半请求量，悬停可看到北京时间与距离下次切换的倒计时。
- **GLM Code Plan（国际版 / 国内版）** — 5 小时 Token 窗口、周 Token 窗口、
  月度 MCP 工具额度，国际版读 `api.z.ai`、国内版读 `open.bigmodel.cn` 的
  `/api/monitor/usage/quota/limit`。同一个 Key 往往两个站点都能答，所以默认
  `auto` 先按 Models 里配置的 GLM 模型线路判断买的哪个版本：`zai-coding-cn`
  线路是国内版，`zai` 线路是国际版，且线路凭据必须与配额 Key 相同才采信；没有
  匹配线路时按凭据名（`ZAI_CODING_CN_API_KEY`、`BIGMODEL_API_KEY` 等）判断。
  插件先问推断出的版本，再用另一个版本兜底；组件在账号旁用「国际版 / 国内版」小
  标签标出实际回答的版本，插件设置页可选择自动 / 国际版 / 国内版 / 自定义接口。
  两个版本都失败时，错误信息分别列出各自的返回，而不是只报最后一次探测。只有
  「本站不认识 Key / 本站没有套餐」的 `success: false` 才会换站；限流与系统错误
  沿用上次数据；欠费等其它状态直接报错。GLM 卡片
  底部还会标出 Z.ai 的高峰时段（周一至周五 14:00–18:00，UTC+8；0.8.10 起），并用「高峰中 /
  非高峰」小标签实时显示当前状态；悬停可看到北京时间与距离下次切换的倒计时。该提示
  只解释时段，不改变接口返回的配额百分比。Credit 制套餐（`CREDIT_LIMIT`）直接显示
  已用/上限积分与剩余积分；卡片第一层只显示本订阅周期总 token（与其他卡片底部汇总行同款
  `Token：<数字>`，万/亿紧凑格式），悬停/点击可看到「本订阅周期」范围、缓存命中率、
  非高峰占比、输入/输出/缓存细分与主要模型。账号还有可用重置卡时，同一行会多出一段「重置卡」
  （0.15.0 起）：显示 5 小时卡/周卡的数量与最早到期日；空间足够时两段并排，空间不足时
  「重置卡」自动换到第二行。悬停或点击可逐张查看授予方式与到期时刻（北京时间，UTC+8）。
  套餐徽章的 tooltip 会带上订阅产品名、计费周期和下次续费日；`TIME_LIMIT` 套餐的
  工具额度 tooltip 会列出各 MCP 工具的分项用量。
- **Kimi Code（国内版 / 国际版）** — 5 小时、周、月三个窗口，数据来自国内站
  （`api.kimi.com`）或国际站（`api.kimi.ai`）的 `GET /coding/v1/usages`。以接口的
  比例池（`limit_5h`、`limit_7d`、`limit_month_total`）为准；同一窗口的旧版计数器与
  比例池不一致时，取用量更大的那个读数。Kimi Code 在月度池里的份额
  （`limit_month_code`）只是该池的一部分，不单独成窗。会员改版后出售的套餐没有周额度，
  这些账号的卡片就不显示周窗口。卡片标出套餐名（`Allegretto`、`Plus` 等）和实际
  回答的版本（「国内版 / 国际版」）；先问哪个站点与 GLM 遵循同一套双站点规则（见
  [凭据](#凭据)），且只有被前一个站点**拒绝**的 Key 才会发给另一个站点。
- **MiniMax Coding Plan / Token Plan（国际版 / 国内版）** — 5 小时与周两个窗口，数据
  来自官方文档的 `GET /backend/account/token_plan/remains_percent`（已用/总额百分比与
  各窗口重置时间）。
  只看文本通道（`general` 或套餐的文本模型），也就是编码请求实际消耗的那一路；厂商标为不包含或
  不限量的窗口不显示。卡片标出订阅名称和实际回答的版本（「国际版 / 国内版」），站点为
  国际版 `api.minimax.io`，或国内版 `api.minimaxi.com` / 文档所称的 `api.minimax.cn`。
- **重置卡到期前自动使用（0.27.0 起）** — GLM 重置卡快到期时由插件自动用掉，不再白白
  过期。距到期不超过设定的提前量（默认 5 分钟，可选 5 分钟 / 1 小时 / 6 小时 /
  24 小时 / 3 天）时，使用到期最早的一张——每次检查最多用一张，同时到期时周卡优先——
  且仅在 GLM 已启用、开关打开时进行（默认开启；插件设置页的 GLM 卡片和面板设置页的
  「GLM 重置卡」里都有开关和提前量）。
  检查每 30 秒一次，只在有卡进入提前量或满一小时时才访问网络；启动后首次库存读取在
  30 秒后，UI 的新鲜读取算作本小时的库存刷新。用卡前会重新读取库存，并且始终按
  record id 指定要用的卡；「重新读取库存 → 选卡 → 用卡 → 验证」整段由
  `~/.dsh-provider-usage/glm-auto-redeem.lock`（0600，含 pid 与时间）串行化，另一端
  遇到锁时本次跳过、30 秒后再看，所以即使小组件与 macOS 面板同时运行，同一张卡也
  不会被用两次。持有者进程消失或锁超过 3 分钟即被接管；锁不可用时退回无锁并记录一次
  警告。此时「重置卡」一段不再显示到期日，而是显示距自动使用的倒计时，并统计
  最近 24 小时自动用掉的张数；用卡失败会直接显示在这一段上，所以卡在反复失败中过期时，这一段
  仍会保留一天。悬停/点击会标出等待使用的那张卡，并说明规则、最近一次用卡和最近一次失败。
  用卡被拒绝时按递增间隔重试，最多 5 次（同一张卡的 5 次预算两端共享）；每次尝试都写入
  两端共用的 `~/.dsh-provider-usage/glm-auto-redeem.json`（0600；DSH 宿主不再写 profile
  目录，`DSH_PROVIDER_USAGE_HOME` 可重定位该目录，两端须同时设置）。
  提前量内这台 Mac 必须保持唤醒，且 DSH 或面板至少有一个在运行，否则卡仍会过期——
  可以把提前量调大留出余量。
- **订阅外充值余额** — OpenCode GO 显示 OpenCode Zen 预付费余额，Command Code 显示
  购买额度 + 免费额度的 “Extra Credits” 余额；两者都显示在账号/套餐旁，并出现在
  `/provider-usage` 文本中。OpenCode 控制台令牌依次从 `OPENCODE_CONSOLE_TOKEN`、
  本机 `opencode.db`、旧版 auth.json 自动发现，令牌不会离开宿主进程。
  没找到控制台令牌时，余额位置显示可点击的「配置余额」，点击直接打开本插件设置页；
  设置页内为分步引导：可复制的登录命令、控制台网页链接与「重新检测」按钮。
  Command Code 的悬停提示会拆成「购买 + 免费」；credits 响应没有这两个池时显示
  灰色「无充值额度」。
- **数据新鲜度** — 宿主在后台刷新、先用上次成功数据应答时，组件标题栏显示小的
  「缓存」标签，徽标会点名落后的服务商及各自时间；「上次更新」只统计新鲜卡片，
  避免把旧数字当成新读取。读取失败时组件保留上次数据，并显示「缓存」与错误行。
- **新版本提示与 DSH 更新** — npm registry 上出现更高版本时，组件标题栏显示
  「新版本 vX」徽标；点击一次进入确认态，再点一次就通过 DSH 插件管理器的
  `updateBundle` 接口执行更新（显示检查/移除/安装/回滚步骤），成功后提示刷新页面，
  需要重启时显示「重启后生效」提示 chip（不是按钮）。插件本身不下载、不替换任何
  文件——安装始终由 DSH 插件管理器/插件市场这一个写者完成，避免版本回弹、
  `unexpected-package` 回滚
  以及运行中旧模块与磁盘新文件混版。当前 DSH 不支持该接口时，徽标改开官方插件
  详情页，再退回 npm 包页面。本地 `link:` 检出（开发模式）不会被提供这种更新——
  DSH 插件管理器会拒绝它——因此徽标在检出目录已领先运行中的宿主时显示
  「重启生效」，在 npm 领先于检出目录时显示「vX 手动更新」；即时、可点击固定的
  tooltip 与 `/provider-usage` 命令给出同样的说明。宿主没有报告安装来源（旧版插件
  宿主，或 profile 不可读）时显示「vX · 插件面板更新」而不是可点的按钮；
  `updateBundle` 超过三分钟没有回包（宿主重启、模块重载会丢掉回包）按超时处理，
  落到「更新失败：插件管理器没有回应」，不会一直停在「更新中」。
  插件设置页新增更新行：显示版本与发行说明链接，可「跳过此版本」或「恢复提示」。
  需要重启的更新在刷新页面后仍显示「重启生效」。
- **余额变化动画** — 组件按正常轮询周期刷新；某个服务商的余额相比上一次轮询
  发生变化时，数字会从旧值滚动到新值，同时一个红色/绿色差值（例如 `-0.1`）
  向上飘走并淡出。动画遵守系统「减弱动态效果」设置，读屏只播报最终值。没有弹窗，
  也不依赖对话轮次事件；动画最多可能晚一个轮询周期。
- **余额低额预警** — 余额 ≤ 5 时余额徽章转黄、≤ 1 转红（默认值，可用
  `lowBalanceWarn` / `lowBalanceCritical` 调整；货币单位通用），侧边栏、设置页的
  「实时用量」和 macOS 面板一致生效，不用点开卡片也能一眼看到余额告急。
- **失败可一键重试** — 读取失败时，组件里的错误文字本身可点击（也支持键盘
  Enter/空格，并带可见的键盘焦点环），立即强制重新读取。
- **网络抖动不会清空卡片** — 只在网络层失败的刷新（`fetch failed`、超时、HTTP
  `5xx`/`429`）直接返回上一次成功读取的结果（`servedStale: true`），不显示错误，
  组件继续显示旧数字，宿主在后台重试。这样的旧文档带 `staleSince`（上次成功读取
  的时间）；连续失败超过 24 小时后改为错误卡片并带 `lastGoodAt`，不再无限供给过期
  数字。后台重验证期间的普通轮询同样立即返回旧值（`?refresh=1` 仍等待新读取）；
  缓存的错误卡片不会再被标成「缓存」数据。上游持续失败时按 1 秒 → 5 分钟的指数
  退避重试，手动刷新不受影响。真正的失败——密钥缺失或被拒、供应商
  `{ success: false }` 的硬错误信封（限流/服务端错误除外，见「凭据」）——仍会显示
  错误卡片，并让记住的旧数据失效。
- **同源代理** — 浏览器只访问 `/provider-usage/usage` 和
  `/provider-usage/settings`，API Key 始终留在宿主进程；没有 `connection` 服务时，
  Host 白名单为「回环 + `webServer.host` 监听地址」，不会跳过检查。
- **故障隔离** — 一个服务商失败不会影响其他服务商；只要还有服务商成功，路由就返回
  `200`，全部失败才返回 `502`。部分接口失败时数字照常显示，但健康点变黄，悬停
  列出失败的那几个接口（瞬时失败不再列出，见上）。错误摘要会额外脱敏 JWT、点分 Key、
  JSON 字段形密钥与当前令牌本身；`429`/`503` 的 `Retry-After` 已解析，宿主据此退避。
- **设置快捷入口** — 组件标题栏的「设置」按钮直接打开侧边栏「插件」中的本插件
  页面，并定位到下面的配置页。
- **插件设置页** — 侧边栏「插件」→ 本插件卡片：启用/禁用服务商、编辑凭据引用
  （字母/数字/下划线，不以数字开头，最多 128 字符，留空为自动；非法时字段下内联
  说明且保存按钮禁用）和接口地址、选择 GLM、Kimi Code 与 MiniMax 的版本（自动识别时
  显示推断出的版本，例如「自动识别 · 国内版」），并查看无网络请求的检测状态。保存后
  立即生效；保存期间继续输入的内容不会被重读回滚。每个服务商卡片内嵌「实时用量」：
  显示各额度窗口的百分比、剩余重置时间与订阅外充值余额（与侧边栏组件同一份数据）；
  每个窗口与侧边栏一样：实际用量条，以及（供应商提供
  重置时间时）灰色已流逝、蓝色预计剩余的时间轨道；页面打开期间每 60 秒自动跟随刷新
  （按钮不再随之闪烁），只对新鲜数据显示「更新于 HH:MM」，陈旧数据显示「缓存」chip；
  「刷新用量」按钮强制读取；保存设置（例如换了 apiKeyEnv 凭据引用）后会以
  `refresh=1` 立即重新读取，马上反映新凭据的用量与余额。
  GLM 卡片底部还有一条**推广链接**（Z.ai「邀请好友得积分」），可点击打开或一键复制；
  链接是写死的常量，不经过设置接口，也不会被保存的表单覆盖。
- **`/provider-usage` 聊天命令** — 在对话中打印所有启用服务商的用量文本；与 HTTP
  路由一样带重置卡视图、缓存标记和相对倒计时。
- **时间条** — 额度条下方，灰色是窗口已流逝时间，蓝色是剩余时间，几何尺寸与参考
  组件一致。每个窗口右侧显示距重置的剩余时间；窗口用尽时百分比后会多一个
  「已超限」小标签（限流时是「限流中」），倒计时照常显示，悬停还能看到绝对重置时刻。
- **`x-opencode-session` 修复** — 运行时为 OpenCode GO 聊天请求注入真实的会话 id，
  不修改 DSH 安装文件；网关 base 匹配按 URL 解析，主机大小写与默认端口不影响匹配。
- **中英文 UI** — 通过 DSH locale 服务；时间格式跟随 DSH 语言，而不是浏览器语言。
- **独立的 macOS 桌面面板** — 同一个用量视图也能作为菜单栏应用悬浮在其他窗口之上或贴在桌面上，可随登录启动，DSH 关闭时仍持续刷新。设置页输入的密钥保存在 `desktop.json`（0600），并以环境变量兜底（不依赖 DSH 凭据库），并镜像侧边栏组件的卡片细节（头部百分比与按低余额变色的余额、绝对已用/上限或 Token 总量、预计用尽日期、GLM 订阅周期统计与重置卡、实时峰谷标记（OpenCode GO 只针对其 DeepSeek 模型）、折叠、即时且可点击固定的提示）；插件自身的更新徽章仍留在插件中，macOS 面板有自己的 app 更新器。见 [macOS 桌面版](#macos-桌面版)。

## 安装

从 npm 安装：

```bash
dsh plugin --profile desktop add dsh-multi-provider-usage
```

开发时也可以直接从本地 checkout 安装：

```bash
dsh plugin --profile desktop add /path/to/dsh-provider-usage
```

或安装到 web profile：

```bash
dsh plugin --profile web add /path/to/dsh-provider-usage
```

包内声明了 `dsh.bundle.patch`，CLI 会自动把它合并进 profile 的 bundle 层。
客户端 bundle 属于 profile 的 client-modules 启动图，因此**安装后重启一次 DSH**；
运行中的宿主不会为新链接的包重建 `window.__DSH_BOOT__` 清单。

使用本地 `link:` 依赖时 pnpm 会提示 `@deepseek-ai/schemastery` /
`@deepseek-ai/dsh` 的 peer 依赖警告。这是预期现象：开发时 checkout 从自己的
`node_modules` 解析 schemastery；正式 npm 安装时 peer 由 DSH 运行时提供。

## macOS 桌面版

桌面版把同一份用量快照放进一个不依赖 DSH 进程的菜单栏应用。原生 AppKit 外壳
承载无边框面板，并在随机回环端口启动一个本地 Node 服务；该服务提供面板 UI，
并直接调用 `lib/providers.js` 里的服务商适配器。桌面版与 DSH 插件相互独立：
安装其中一个不会安装另一个。

**环境要求** — macOS 12 及以上、Node.js 22 及以上。安装或更新 app 都需要
Xcode Command Line Tools：每次安装都会在本机编译 Swift 外壳（缺少 `swiftc` 时
先运行 `xcode-select --install`）。安装器优先选择独立的 Node（`PATH`、Homebrew、
`/usr/local`、`/usr/bin`），都找不到时才回退到 DSH 内置的 Electron。可用
`DSH_PROVIDER_USAGE_NODE=/path/to/node` 固定运行时。

**安装**

在源码目录：

```bash
npm run desktop:install
```

包发布到 npm 后也可以：

```bash
npx dsh-multi-provider-usage install
```

安装器会编译并做 ad-hoc 签名，把应用装到
`~/Applications/DSH Provider Usage.app`，启用登录项并打开。`--no-login` /
`--no-open` 可跳过对应步骤。面板没有运行时 npm 依赖。

应用在 Finder 和「关于」里显示为 **DSH 额度**（英文系统为 **DSH Quota**）。
磁盘上的 bundle 仍保留 `DSH Provider Usage.app` 这个文件名，好让登录项和
自动更新在升级前后始终指向同一份应用。

| 路径 | 用途 |
|---|---|
| `~/Applications/DSH Provider Usage.app` | 应用本体 |
| `~/.dsh-provider-usage/desktop.json` | 面板设置（0600） |
| `~/.dsh-provider-usage/desktop.json.bak` | 被替换前保留的不可解析设置文件（0600） |
| `~/.dsh-provider-usage/server.json` | 运行中服务的记录（pid、端口、版本、启动时间；不含 token） |
| `~/.dsh-provider-usage/updates/` | 更新暂存包与旧版备份 |
| `~/.dsh-provider-usage/glm-auto-redeem.json` | 自动使用重置卡的共享记录（0600，DSH 插件与面板共用） |
| `~/.dsh-provider-usage/glm-auto-redeem.lock` | 跨进程用卡锁（0600，含 pid 与时间） |
| `~/.dsh-provider-usage/runtime.json` | 安装器记录的 Node / 服务 / 应用路径（0600） |
| `~/.dsh-provider-usage/desktop.log` | 应用与服务输出 |
| `~/.dsh-provider-usage/desktop-launchd.log` | 登录项由 launchd 捕获的 stdio（与轮转的 `desktop.log` 分开） |
| `~/Library/LaunchAgents/com.dsh.provider-usage.desktop.plist` | 登录项 |

**使用面板**

菜单栏的仪表图标可打开面板，菜单包含显示/隐藏面板、刷新用量（`Cmd-R`）、
设置…（`Cmd-,`）、重启服务和退出。再次启动应用不会新开一份，
而是显示已有面板。拖动顶部区域可移动面板，位置会被记住；拖动右下角握柄可调整
面板宽高（最小 300×280，最大不超过当前屏幕，高度还会在内容完整显示处停止，
不会再继续变高），双击握柄或选择菜单「恢复默认大小」
恢复默认的 384 px 宽、按内容自适应的高度，尺寸和位置都会保存。

默认面板位置是「悬浮在窗口上方」：始终位于普通窗口之上，跟随切换 Space，也能
显示在全屏应用的 Space 上。**设置 → 外观 → 面板位置 → 贴在桌面上**会把面板
放到桌面图标层：位于普通窗口之后、壁纸之上。设置面板还可切换服务商、刷新频率、
缓存时长、余额显示、语言和登录启动；改动立即生效，并保存在 `desktop.json`
（0600）里。**设置 → GLM 重置卡**里有「到期前自动使用」的开关（默认开启）和提前量；
面板的服务里跑着与小组件相同的调度，针对同一个账号，面板开着时用掉的卡会用 toast
提示。每个配额窗口显示两条进度条：上方是实际用量，下方是时间轨道——
灰色为已流逝，蓝色为按该窗口剩余时间计算的预计剩余；悬停可对比两者，
页脚图例标明了颜色。重置倒计时位于百分比前面，二者共用右侧一行；
两条进度条占满整行宽度。卡片与侧边栏组件保持一致：点击服务商标题可折叠该卡
（下次启动仍记住），头部百分比取当前最满的窗口；标签旁显示绝对的已用/上限，
当月 Token 总量则放在卡片底部的汇总行（与 GLM 的订阅周期总量同位置）；
悬停或点击指标会立即弹出可固定的明细（计费周期、
输入/输出/缓存拆分、缓存命中率、主要模型、请求数、GLM 重置卡与订阅周期统计）。
余额低于或等于 5 时变琥珀色、低于或等于 1 时变红；余额变化会从旧值滚动到
新值并浮出增减标记；GLM、Command Code 与 OpenCode GO 卡片还带一个按北京时间计算的
实时高峰/非高峰标记（OpenCode GO 仅覆盖其 DeepSeek 模型）。

**自动更新** — app 启动时会检查 npm 上是否有更新的
`dsh-multi-provider-usage`，发现新版本后**直接自动安装**：下载已发布的 npm
tarball、校验 SHA-512、解包并备份当前 app，再运行新版包内的
`desktop/cli.mjs install` 重新构建和替换，最后自动重新打开新 app（无需点击）。
registry 上的预发布版本不会提供给稳定版安装，只有本身是预发布版的安装才跟踪
预发布。旧 app 会备份，备份保留到新 app 的服务确认启动（最多 45 秒）后才删除，
否则自动回滚到旧版；更新失败后点徽标即可重试，更新 journal（`update-state.json`）
记录同一版本的 `attempts`。更新是常开的，没有开关；面板运行期间每 6 小时还会再
检查一次（页面隐藏时跳过），这种后台检查发现新版本时只点亮徽标，不会在你正看着
面板时自动安装并重启，点徽标即可安装；**设置 → 更新 → 检查并更新**
只是手动触发一次检查，发现新版本后同样直接安装。这条路径只更新 app，不会安装或
修改 DSH 插件。构建仍需要 Node 22+ 与 Xcode Command Line Tools；缺少时 app 会
提示并保持当前版本运行。当前版本不包含预构建 app 资产，更新仍需在本机构建。

<img src="docs/settings.png" alt="桌面设置：服务商、面板位置、登录时启动" width="420">

**凭据** — 面板完全独立，不启动也不读取 DSH。在**设置 → 密钥**里为 OpenCode GO、
其控制台令牌、Command Code、GLM、Kimi Code 或 MiniMax 输入密钥。保存的密钥写入
`~/.dsh-provider-usage/desktop.json`（0600；面板读取时会收紧权限），并优先于
面板自身进程的环境变量；清除后回退到环境变量。**设置 → 服务商**里的开关只隐藏
卡片、不删除密钥；设置页保存的密钥写在该服务商配置的引用名下，而有多个约定变量名
的服务商会标出实际生效的那一个（例如「当前来自环境变量 MINIMAX_CN_API_KEY」）。可用
`DSH_PROVIDER_USAGE_HOME` 迁移面板的设置与日志。登录项由 launchd 启动，读取
同一个文件，因此保存的密钥在登录后可用。

<img src="docs/settings-keys.png" alt="桌面设置：可编辑的服务商密钥与设置文件" width="420">

**本地接口与安全** — 服务只绑定 `127.0.0.1` 的随机端口。所有 `/api/*` 请求
（包括 `/api/health`）都必须携带每次启动随机生成的 Bearer token：外壳启动时
创建 token，经管道交给原生应用，再注入面板，因此本机其他进程或网页无法读取设置
或触发服务商请求。token 不会出现在接口响应、日志或应用 argv 中。服务还拒绝
非回环 `Host`，也拒绝跨源写入；修改类 `POST` 必须带 `X-DSH-Desktop: 1` 和匹配的
`Origin`，不带 `Origin` 的 `POST` 一律 `403`。静态面板文件公开但不含数据，接口永远
不会返回凭据值。浏览器标签页拿不到 token，因此面板只能在应用内使用。

**设置接口** — `GET /api/settings` 返回当前配置、凭据状态与 `warnings`
（`string[]`：手改的 `desktop.json` 里被规则拒绝并回退默认值的字段说明）；
`desktop.json` 的 schema 版本为 2。`POST /api/settings` 对非法值返回
`400 { "error": "invalid-setting", "field", "message" }`，不再静默丢弃。没有
`customEndpoints: true` 时：凭据名必须是该厂商文档里的变量名或以厂商前缀开头，
接口地址必须在该厂商的官方域，凭据/数据库文件必须使用服务商默认位置。
`customEndpoints: true` 只能手改 `desktop.json` 打开（API 不能写入它），并同时放开
这三项。

**CLI**

```bash
node desktop/cli.mjs --version
node desktop/cli.mjs status [--json]
node desktop/cli.mjs login on|off
node desktop/cli.mjs open
node desktop/cli.mjs stop
node desktop/cli.mjs uninstall [--purge]
```

退出码为 `0`（成功）、`1`（运行失败）或 `2`（用法错误，例如未知命令或缺参数）；
`--json` 下错误也以 JSON 写到 stderr（`{ "error": "command-failed", "command",
"message" }`）。`status` 的 `Running:` 行给出服务地址与 pid（未运行时为
`Running: not running`）。

`uninstall` 会删除应用和登录项，但保留 `~/.dsh-provider-usage`（设置、日志、
运行时记录），除非传入 `--purge`；未安装时提示
`<path> was not installed; removed the login item`。`--purge` 还会清除面板的偏好
设置与已保存的窗口状态。它不会卸载 DSH 插件。

**从源码构建与运行**

```bash
npm run desktop:build          # 构建到 desktop/build
node desktop/cli.mjs run       # 构建并用独立的设置目录启动
```

`desktop:build` 为当前架构生成 ad-hoc 签名的应用。桌面版测试可在任意平台运行，
使用临时目录和注入的读取函数，不会调用 macOS API。

## 凭据

插件的所有凭据都通过 DSH 凭据域解析（进程环境变量、`$DSH_HOME/.credentials.yaml`、
`.env` 层）。桌面版不使用这个域：它读自身的设置文件和进程环境变量。设置路由不会
返回值，浏览器也永远拿不到。

| 服务商 | 默认引用 | 解析顺序 | 回退来源 |
|---|---|---|---|
| OpenCode GO | `OPENCODE_GO_API_KEY` | `opencodeGoApiKeyEnv` → `dsh-opencode-go` 当前账号引用（仅当该条目启用）→ `OPENCODE_GO_API_KEY` → `OPENCODE_API_KEY` | `GET {baseUrl}/v1/usage` |
| Command Code | `COMMANDCODE_API_KEY` | `commandCodeApiKeyEnv` → `COMMANDCODE_API_KEY` → CLI 登录文件 | `~/.commandcode/auth.json` 中的 `apiKey` |
| GLM Code Plan | `ZAI_API_KEY` | `glmApiKeyEnv` → `ZAI_CODING_CN_API_KEY` → `ZAI_API_KEY` → `ZHIPU_API_KEY` → `GLM_API_KEY` → `BIGMODEL_API_KEY` | — |
| Kimi Code | `KIMI_API_KEY` | `kimiApiKeyEnv` → `KIMI_API_KEY` | — |
| MiniMax Coding Plan | `MINIMAX_API_KEY` | `minimaxApiKeyEnv` → `MINIMAX_API_KEY` → `MINIMAX_CN_API_KEY` → `MINIMAX_API_TOKEN` | — |

**国内 / 国际 Key 同时存在时**：默认的 `glmApiKeyEnv` 只是占位，插件优先使用
Models 里 GLM 模型线路所用的凭据（`zai-coding-cn` → 国内版，`zai` → 国际版），
再按上表的国内优先顺序解析；只有在设置里显式指定的引用名才优先于模型线路。设置页
会在凭据名后标出「跟随模型线路」，便于确认这次读到的是哪一把 Key。桌面版没有模型
线路，解析顺序与宿主一致：未显式指定时按 `GLM_KNOWN_REFS`（国内命名的 Key 优先）；
桌面设置里显式选择的引用名仍排最前。

**Kimi Code 与 MiniMax** 对各自的线路遵循同一规则（`kimi-coding` → 国内站
`api.kimi.com`；`minimax` → 国际站 `api.minimax.io`，`minimax-cn` → 国内站
`api.minimaxi.com`）：模型线路所用的凭据优先，设置里显式指定的引用名更优先，上表
里的约定变量名是最后兜底。两家的套餐都分国内站与国际站，一边签发的 Key 会被另一边
拒绝，所以 `auto` 先问模型线路（没有线路时按凭据名）指向的那个站点，并且**只有被该
站点拒绝**（`401`/`403`）的 Key 才会发给另一个站点；站点在网络上失败或返回里没有
额度时读取直接结束，因为 Key 并没有被正常询问。`kimiRegion` / `minimaxRegion` 可以
固定只问一个站点（`intl`、`cn`），另一个站点永远不会被联系。Kimi Code 只用 API Key
读取：Kimi CLI 的登录文件里是一个短时效的 OAuth token，使用它需要刷新并写回，插件
不会读取也不会改动它。

在「插件 → dsh-multi-provider-usage → 设置」或自动生成的「设置 → 插件 →
插件配置」里填写引用名（例如 `OPENCODE_GO_API_KEY`），真正的密钥保存在 DSH
凭据库中。

### DeepSeek 余额

DeepSeek 是按量付费，只有余额一个指标：`GET {deepseekBaseUrl}/user/balance`，
用 `Authorization: Bearer <API Key>` 认证，返回 `is_available` 与
`balance_infos[]`（`currency`、`total_balance`、`granted_balance`、
`topped_up_balance`；金额是字符串，多币种时取第一行可用的）。
余额为 0 时接口可能不返回任何币种行、只带 `is_available: false`，此时读作 ¥0.00
（不可用）并显示「余额不足」提示，而不是畸形响应。
凭据默认读 `DEEPSEEK_API_KEY`（可用 `deepseekApiKeyEnv` 改名），与 DSH 的
`deepseek` 模型线路使用同一个凭据名；没有密钥时卡片按错误处理并提示要设置的
引用名，而不是显示一张空卡片。`deepseekBaseUrl` 可覆盖接口地址（例如走代理），
可以填到 `/v1`，也可以填完整的 `/chat/completions` 地址：读取时会去掉这些后缀，
再拼上 `/user/balance`。

### OpenCode 控制台余额

GO 额度接口不包含账户预付费余额。余额来自
`GET https://opencode.ai/console/api/billing/status`，它需要 OpenCode **控制台**
OAuth 令牌（GO API Key 访问会返回 403）。宿主按以下顺序解析：

控制台 v2 没有余额接口，因此余额仍读这个旧接口，而 token 用量改走 v2 导出。

1. `opencodeConsoleApiKeyEnv`（默认 `OPENCODE_CONSOLE_TOKEN`），通过 DSH 凭据解析；
2. `~/.local/share/opencode/opencode.db` 的 `credential` 表（Node 支持
   `node:sqlite` 时读取；当前 OpenCode 将 OAuth grant 存在这里并在运行时轮换）；
3. `~/.local/share/opencode/auth.json`（设置了 `$XDG_DATA_HOME` 时用
   `$XDG_DATA_HOME/opencode/auth.json`）中的 `opencode` provider——旧版本的位置。

数据库优先是刻意的：OpenCode 已把登录态迁到数据库，但经常把旧的 `auth.json`
留在磁盘上，里面的过期令牌会返回 401。宿主会依次尝试每个可用的 OAuth 登录（最多
四个），所以一份过期数据不会遮住仍然有效的登录。渠道版数据库（`opencode-beta.db`、
`opencode-dev.db` 等）和 `$OPENCODE_DB` 也会被发现。余额请求使用 grant 里的
`metadata.server`（自建控制台可用），缺省回落到公开域名；
`opencodeConsoleBaseUrl` 可覆盖。

OpenCode 的 **API Key** 登录（`oc_sk_…`，service-account 方式）不含控制台会话，
不会被发到只接受控制台令牌的 billing 接口。API Key 登录、缺少令牌或登录已过期/
被吊销时，余额位置显示可点击的「配置余额」而不是灰色横杠；点击打开本插件在
Plugins 面板中的设置页，悬停提示修复方式：运行 `opencode auth login` 并选择
**OpenCode Console account**，或把控制台令牌保存为 `OPENCODE_CONSOLE_TOKEN`。

余额未配置或控制台登录可修复时，插件设置页的 OpenCode GO 卡片不再给一句静态
提示，而是渲染分步**引导**：引言按当前状态指明修复方式（未配置 / API Key 登录 /
登录已过期）。第①步给出 `opencode auth login` 命令与「复制命令」按钮；第②步提供
「重新检测」按钮，重读登录状态并强制刷新一次用量，新登录无需重启 DSH 即可显示
余额（重新检测不会丢弃表单里未保存的修改）。
`/provider-usage` 命令对三种可修复状态都会给出同样的文字引导。

可用 `opencodeConsoleAuthFile` 覆盖 auth.json 路径（其目录也用于定位
`opencode.db`），`opencodeConsoleOrgId` 提供 `x-org-id`，
`opencodeConsoleEnabled: false` 可关闭余额读取。余额失败不会影响 GO 额度：
provider 仍为 `ok`，`balance` 为 `null` 并带 `meta.balanceError`（可由用户修复时
另带 `meta.balanceSetup`）。其它余额失败显示灰色「余额 —」，悬停给出原因。只在网络层
失败的余额请求（`fetch failed`、超时、HTTP `5xx`/`429`）完全不显示：它只带
`meta.balanceTransient`，宿主沿用上一次已知余额，辅助请求的抖动既不会清空余额位，
也不会在额度旁边打印错误。

### Command Code 余额

Command Code 的额度与余额共用同一个 API Key 和同一组 billing 接口，不会像
OpenCode 那样分叉：缺少 `COMMANDCODE_API_KEY` 且没有 `~/.commandcode/auth.json`
时整个服务商报错并显示 `no API key`，不会只丢余额。另有两个较窄的缺口，现在会
显式报告而不是留白：

- `/v1/billing/credits` 失败时，由于所有窗口都来自这个请求，服务商本身也会
  进入错误状态——除非还有上一次成功读取可以提供（见下文「瞬时失败沿用旧数据」）；
  错误消息现在会带上底层接口和状态码，而不是只显示
  “no usable quota windows”，同时 `meta.balanceError` 让标题栏显示灰色
  「余额 —」并携带原因；
- credits 请求成功但没有 `purchasedCredits` / `freeCredits` 时，`balance` 保持
  `null` 并带 `meta.balanceMissing: true`，标题栏显示灰色「无充值额度」（接口
  真的返回 0 时仍显示 `$0.00`）。

**Kimi Code 与 MiniMax 卡片**的 `meta` 带 `region`（实际回答的站点）、
`regionKind`（`cn`、`intl` 或 `custom`）；`auto` 模式下如果由线路或凭据名决定了先问
哪个套餐，还会有 `meta.regionHint` 与 `meta.regionHintFrom`（`route:kimi-coding`、
`credential` 等）；MiniMax 另带 `meta.quotaEndpoint`（`token-plan-percent`）。
两个站点都拒绝 Key 时，错误信息分别列出两个站点的返回，`meta.attempts`
逐个记录；先问的站点在网络上失败时错误标记为 `transient`，且不会联系第二个站点。

**接口级失败与周期（0.8.7 起）**：Command Code 用 HTTP 200 + `{ success: false }`
信封表达限流/权限等失败，现在会被识别成错误并把信封里的原因带进消息（以前会被当成
有效数据，最后只剩一句 `no usable quota windows`）。`/v1/billing/subscriptions`
失败时，账单周期改用 `/v1/usage/summary` 自己的 `periodStart` / `periodBasis`，
只有确认是账单周期口径的数据才会进入月窗口。

**瞬时失败沿用旧数据（0.8.7 起）**：只在网络层失败的刷新——`fetch failed`、超时、
HTTP `5xx` 或 `429`——不再把服务商替换成错误卡片。只要宿主还持有同一账号上一次成功
读取的结果，就直接返回它（`servedStale: true`）并在下一次刷新时重试，侧栏因此继续
显示上一次的数字，而不是 `Command Code: Command Code /v1/whoami: fetch failed; …`。
该规则对所有服务商生效，不只 Command Code。瞬时性的**部分**接口失败也不会进入
`meta.errors`，健康点与 tooltip 保持安静。真正的失败不会被隐藏：缺少密钥、`401` /
`403`、供应商 `{ success: false }` 信封中的硬错误，或尚无任何成功读取的服务商，仍会
显示错误卡片（真正的失败还会让记住的旧数据失效）。有两类失败与网络抖动同等对待：
DSH 账户服务的余额查询失败（网络、超时、`5xx` 或响应结构变化），以及 Command Code
以 `success: false` 信封表达的限流/服务端错误；它们同样沿用旧数据。其它
`{ success: false }` 信封（权限、无效 Key、额度用尽等）仍是硬错误。判定依据是各家
自己的状态码——OpenCode GO 与 GLM 会重新包装原始错误，被拒绝的密钥也不会被误判成
网络抖动；辅助的 OpenCode 控制台余额请求同理，网络失败时沿用上一次余额而不是显示
「余额 —」。

**GLM 防御性解析（0.8.7 起）**：`percentage` 接受数字字符串（国内版常见变体）；
`TIME_LIMIT` 缺 `percentage` 时用 `currentValue / usage` 推导；同类型的重复 limit
以 `-2` 后缀区分但仍保留原窗口的标签、提示与时间条长度（不再变成「其他窗口」）。

**credit 制 GLM 账号（0.8.10 起）**：`CREDIT_LIMIT` 按 `unit` 归入 5 小时 /
周窗口（与 `TOKENS_LIMIT` 相同的窗口，即使缺少 `number` 也能识别），不再显示成
「其他窗口 · CREDIT_LIMIT」。

### OpenCode GO 集成与回退

`opencodeGoSource` 默认为 `opencode-go` 时，宿主依次探测：

1. 是否存在 `opencode-go` / `dsh-opencode-go` 的 loader 条目；
2. 条目未被禁用；
3. `ctx.get("opencodeGoUsage")` 提供 `read()`；
4. `read()` 返回合法的 `rolling` / `weekly` / `monthly`；
5. 从该条目的 `apiKeyEnv` + `accounts[]` 解析当前账号。

任一步失败都会改读内置接口，并在 `fallback` 中给出原因：`not-installed`、
`entry-disabled`、`service-unavailable`、`read-failed`、`invalid-response`。
服务读取的预算是 5 秒，内置回退最多 15 秒，合计不超过宿主 20 秒的读取预算。超时后
接下来 5 分钟内直接读内置接口（不再等待服务），`fallback` 原因为 `read-failed`，
消息说明还剩多少秒跳过；服务以其它错误回答时仍在下一次轮询重试。
组件显示「内置」徽标，悬停可看原因和消息。`opencodeGoSource: "builtin"` 会固定
走 HTTP 接口，完全不读取另一个插件。

**没有订阅（0.8.8 起）**：若 `/v1/usage` 返回 `401`/`403`，且响应体是 OpenCode 的
`EntitlementError`（例如 `OpenCode Go subscription required.`），宿主把该失败归类为
`no-subscription`：密钥本身有效，只是账号没有 OpenCode GO 订阅。挂件和设置页显示
本地化的「请确认订阅或停用该服务商」提示，不再把网关的原始 JSON 当作错误正文，也
不再附加与订阅无关的 `dsh-opencode-go: not-installed` 回退说明（回退信息仍保留在
`fallback` / `meta` 中供诊断）。该状态不是瞬时故障，不会用旧数字掩盖。

## 套餐窗口

| 服务商 | 窗口 | 窗口长度 |
|---|---|---|
| DeepSeek | —（只有余额） | 没有套餐窗口 |
| OpenCode GO | `rolling`、`weekly`、`monthly` | 5 小时、7 天、约 30 天 |
| Command Code | `five-hour`、`weekly`、`monthly` | 5 小时、7 天、真实账单周期 |
| GLM Code Plan | `five-hour`、`weekly`、`mcp` | 5 小时、7 天、月度 |
| Kimi Code | `five-hour`、`weekly`、`monthly` | 5 小时、7 天、约 30 天 |
| MiniMax Coding Plan | `five-hour`、`weekly` | 5 小时、7 天 |

百分比表示**已使用**比例，显示时限制在 `[0, 100]`。Command Code 的月套餐条只用
**套餐额度池**：`summary.totalMonthlyCredits / 套餐总额`（套餐总额未知时退回
`planUsed + monthlyCredits`）。`summary.totalCost` 同时包含购买额度与免费额度的
消耗（`totalCost = totalMonthlyCredits + totalPurchasedCredits + totalFreeCredits`），
所以它不再进入套餐条——购买/免费额度只出现在 `meta.monthly`（`used`、`purchased`、
`free`、`extra`）和充值余额 `balance.extra` 里，`meta.monthly.planUsed` 是该窗口的
套餐口径用量。5 小时/周窗口来自 `windowLimits.fiveHour` / `weekly`
（`used`、`cap`、`resetAt`、`exceeded`）。

**极小用量的显示（0.8.6 起）**：5 小时/周窗口刚重置时用量常低于 0.05%，
`used / cap` 换成像素宽度不足 1px，绿条会整条消失——看起来像只有一条（蓝色的
时间条）进度条、或像用量为 0。现在：

- 非零但四舍五入后为 0 的百分比显示为 `<0.1%`（不再显示成 `0%`）；
- 任意非零用量都保留至少 `2px` 的可见填充，`0%` 才是真正的空条；
- 用量条的空槽带 1px 内描边，即使在白底侧边栏里也能分辨出"这是一条用量条"。

所以 Command Code 卡片里 5 小时窗口 / 周窗口 / 月窗口三行各自都有两条横条
（绿色用量 + 蓝色时间），刚重置的窗口只是绿色部分很细，而不是少了一条。

**窗口行上的 token 用量（0.8.2 起）**：窗口对象可以携带 `tokensUsed`——供应商为该窗口
报告的绝对 token 数——控件会在窗口名称后面以 `Token: <数字>` 显示,数字为带单位的
紧凑格式(中文 万/亿,英文 K/M/B;低于最小单位时保留千分位)。目前 Command Code 和
OpenCode GO 提供，各自显示供应商原始口径的月窗口数据，不做跨服务商归一化：
Command Code 的账单周期 `summary.totalTokens` 挂在 `monthly` 窗口上（供应商省略合并
字段时回退为 `totalTokensIn + totalTokensOut`，其接口只有输入 + 输出，没有缓存字段）；
OpenCode GO 则由控制台 `/console/api/v2/usage/export` 按当前套餐周期汇总（只取
`provider: "opencode-go"` 的行，取输入 + 输出 + 缓存读写；0.8.13 起），即控制台自己的
消耗总量，而不是历史总量。没有任何供应商为 5 小时/周窗口报告 token 数
（Command Code 的 `windowLimits.used`/`cap` 计的是积分而非 token），因此这两行不显示
token 数。

**账单上下文(0.8.3 起)**:月窗口 token 数的 tooltip 携带账单周期(`meta.period`)、
输入/输出细分(`meta.totals.tokensIn` / `tokensOut`)与请求数/成功率
(`meta.totals.requests` / `successRate`)。OpenCode GO 还会带上控制台工作区
(`meta.opencodeUsage.orgName`)、缓存命中率(`meta.totals.cacheHitRate` = 缓存 /
(缓存 + 输入))与主要模型及占比(`meta.models`),其细分中的缓存 token
(`meta.totals.tokensCached`)属于标题总量;Command Code 则带上套餐剩余积分
(`meta.monthly.remaining` / `cap`)。用尽预测跟在窗口指标后面:OpenCode GO 在
`meta.projections` 中为周/月窗口提供预测,仅在重置前会耗尽时显示;Command Code
仍使用旧的 `meta.projection.runsOutInDays`。细节在悬停或键盘聚焦时立即弹出
(不再有原生 title 的延迟);点击(或 Enter/空格)可固定浮层,移开鼠标也不会消失,
Esc 或点击外部关闭,触屏与键盘用户同样可以查看。**MCP 工具调用(0.8.3 起)**:GLM 的
月度 `TIME_LIMIT` 计数以 `used`/`cap` 挂在 `mcp` 窗口上,在名称后显示为「123 / 1,000」;
tooltip 会按 `usageDetails` 列出各工具的分项调用数。**滚动积分窗口**:Command Code 的
5 小时/周窗口显示已用/上限积分,并用「套餐额度（积分）」tooltip 说明单位,避免被误认为
token。**GLM credit 套餐与用量统计(0.8.13 起)**:`CREDIT_LIMIT` 窗口携带
`used` / `cap` / `remaining` 积分(unit 为 `credits`),行内显示绝对额度,tooltip 带剩余
积分;卡片第一层只显示 `meta.usage` 的本订阅周期总 token(沿用其他卡片底部汇总行的
`Token：<数字>` 写法,万/亿紧凑格式),「本订阅周期」范围、缓存命中率与非高峰占比
都收进详情;悬停/点击弹出的详情依次给出「本订阅周期」、`Token 用量`、
输入/输出/缓存细分(`meta.usage.totals.tokensIn` / `tokensOut` /
`tokensCached`,由各模型用量序列累加,三者之和等于供应商总量)、缓存命中率、
非高峰占比与主要模型及占比;账号有可用重置卡时,同一行再显示一段重置卡
(5 小时卡/周卡的数量与最早到期日,空间不足时自动换行,悬停/点击列出每张卡的授予方式与到期时刻);`meta.resetCards`
只携带当前可用的卡(授予方式与到期时刻),没有可用卡时不出现;
**自动使用(0.27.0 起)**:`meta.resetCards.auto` 是调度器自己的视图——
`{ enabled, before, next, used, error }`。`enabled` 与 `before` 即开关和提前量;`next`
是下一张要用的卡(`{ kind, recordId, expireTime, expireAt }`,没有到期的卡时为 `null`),
此时该段显示距用卡的倒计时而不是到期日;`used` 统计最近 24 小时用掉的卡
(`{ count, last: { at, kind } }`),最后一张卡用完后这一段仍保留一天;`error`
(`{ at, message, recordId }`)是最近一次失败,同样会显示在这一段上。所有时间都是绝对值,倒计时不会改变文档及其
ETag。统计窗口跟随当前订阅周期,
即 `meta.subscription.currentRenewTime` 到 `nextRenewTime`(按供应商的 UTC+8 日历,
并遵守其 31 天上限,且不晚于今天),`meta.usage.rangeStart`/`rangeEnd` 即该周期;仅当订阅读取失败时
才回退到最近 7 天。`meta.subscription`(产品名、计费周期、当前与下次续费)用于丰富套餐
徽章的 tooltip。**充值链接(0.8.3 起)**:OpenCode
预付余额偏低且控制台标记可充值时,徽章直接链接到
[opencode.ai/console](https://opencode.ai/console)。

GLM 账号没有 Coding Plan 时，接口会返回 HTTP 200 +
`{ "success": false, "msg": ... }`；适配器会显示该消息，组件把服务商标记为错误状态。

## 配置

Loader 直接读取导出的 `Config` schema；所有字段都是 `.volatile()`，设置页和自动
生成的表单都能热更新。

| 字段 | 默认值 | 说明 |
|---|---|---|
| `deepseekEnabled` | `true` | 显示 DeepSeek 余额 |
| `deepseekApiKeyEnv` | `"DEEPSEEK_API_KEY"` | 凭据引用 |
| `deepseekBaseUrl` | `""` | 可选接口地址覆盖；空 = `https://api.deepseek.com` |
| `opencodeGoEnabled` | `true` | 显示 OpenCode GO |
| `opencodeGoSource` | `"opencode-go"` | `opencode-go` 或 `builtin` |
| `opencodeGoApiKeyEnv` | `"OPENCODE_GO_API_KEY"` | 凭据引用 |
| `opencodeGoBaseUrl` | `"https://opencode.ai/inference/go"` | 网关地址 |
| `opencodeConsoleEnabled` | `true` | 读取 OpenCode Zen 预付费余额 |
| `opencodeConsoleApiKeyEnv` | `"OPENCODE_CONSOLE_TOKEN"` | 控制台令牌引用 |
| `opencodeConsoleOrgId` | `""` | 可选 `x-org-id` |
| `opencodeConsoleAuthFile` | `""` | 可选 auth.json 路径；空则自动发现 |
| `opencodeConsoleDbFile` | `""` | 可选 opencode.db 路径；空则自动推导 |
| `opencodeConsoleBaseUrl` | `"https://opencode.ai"` | 控制台地址 |
| `commandCodeEnabled` | `true` | 显示 Command Code |
| `commandCodeApiKeyEnv` | `"COMMANDCODE_API_KEY"` | 凭据引用 |
| `commandCodeBaseUrl` | `"https://api.commandcode.ai"` | API 地址 |
| `commandCodeAuthFile` | `""` | 空 = `~/.commandcode/auth.json` |
| `glmEnabled` | `true` | 显示 GLM Code Plan |
| `glmApiKeyEnv` | `"ZAI_API_KEY"` | 凭据引用 |
| `glmBaseUrl` | `""` | 可选接口地址覆盖 |
| `glmRegion` | `"auto"` | `auto`、`zai`、`bigmodel`、`custom` |
| `glmResetAutoUse` | `true` | GLM 重置卡到期前自动使用 |
| `glmResetAutoUseBefore` | `"5m"` | 距到期多久时用卡：`5m`、`1h`、`6h`、`24h`、`72h` |
| `kimiEnabled` | `true` | 显示 Kimi Code |
| `kimiApiKeyEnv` | `"KIMI_API_KEY"` | 凭据引用 |
| `kimiBaseUrl` | `""` | 可选接口地址覆盖：站点、`/coding` 或 `/coding/v1`；带路径时徽章仍显示实际回答的国内/国际版本，而不是「自定义」 |
| `kimiRegion` | `"auto"` | `auto`、`intl`、`cn`、`custom` |
| `minimaxEnabled` | `true` | 显示 MiniMax Coding Plan |
| `minimaxApiKeyEnv` | `"MINIMAX_API_KEY"` | 凭据引用 |
| `minimaxBaseUrl` | `""` | 可选接口地址覆盖：站点，可带 `/v1` 结尾；带路径时徽章仍显示实际回答的国内/国际版本，而不是「自定义」 |
| `minimaxRegion` | `"auto"` | `auto`、`intl`、`cn`、`custom` |
| `cacheMs` | `30000` | 单个服务商的宿主缓存 TTL |
| `lowBalanceWarn` | `5` | 余额 ≤ 此值时徽章转黄（货币单位） |
| `lowBalanceCritical` | `1` | 余额 ≤ 此值时转红；不会高于 `lowBalanceWarn` |
| `updateCheck` | `true` | npm 新版本提示（24 小时）；稳定版不升到预发布，预发布只升同一 `x.y.z` 的更新 |
| `injectSessionHeader` | `true` | OpenCode GO 会话头修复 |
| `providerOrder` | 全部服务商 id | 组件中的显示顺序；在插件设置里拖动卡片调整 |

`glmRegion: "custom"` 必须提供 `glmBaseUrl`；`auto` 先探测 Models 中 GLM
模型线路对应的版本（`zai-coding-cn` → `https://open.bigmodel.cn`，`zai` →
`https://api.z.ai`），再用另一个版本兜底，组件会标出实际回答的版本。

`kimiRegion` 与 `minimaxRegion` 的规则相同，只是版本是 `intl` / `cn` 而不是
`zai` / `bigmodel`：`auto` 先问该服务商模型线路指向的站点（`kimi-coding` →
`api.kimi.com`，`minimax` → `api.minimax.io`，`minimax-cn` → `api.minimaxi.com`），
固定版本时只问该站点，`custom` 需要提供 `kimiBaseUrl` / `minimaxBaseUrl`。两个
服务商默认启用，在配置密钥或关闭之前，卡片会提示缺少哪个变量（例如
「Kimi Code: no API key (set KIMI_API_KEY)」）。

## HTTP API

### `GET /provider-usage/usage`

`?refresh=1`（或 `?force=1`）绕过宿主缓存。

**200** 且 `providers: []`、`enabled: []` 表示所有服务商都被禁用（这是配置状态，
组件显示本地化的空态提示）；**502** 表示服务商存在但全部读取失败，响应体仍带每个
服务商的错误信息。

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

失败的服务商为 `"status": "error"`，带 `code`、`error` 和空 `windows`，其余服务商
照常返回。`providers: []` 表示没有启用任何服务商。`meta.balanceError` 表示被容忍
的余额失败（provider 仍为 `ok`）；`meta.balanceSetup`（`no-credential`、`api-key`
或 `expired`）表示用户重新登录即可修复的余额状态；`meta.balanceMissing` 表示
Command Code 的 credits 响应没有购买/免费额度。`meta.errors` 列出值得展示的
Command Code 部分接口失败：数字照常显示，但健康点变黄，悬停可看到失败的接口
（瞬时失败——超时、`5xx`、`429`——不会列出，见上文「瞬时失败沿用旧数据」）。错误
卡片仍保留已经解析出的套餐信息。

瞬时失败的错误对象可带 `retryAfterMs`（来自上游 `Retry-After`，秒数或 HTTP-date，
上限 24 小时）。成功文档在旧数据供给时带 `servedStale: true`、对应 provider 的
`staleSince`（上次成功读取的时间）与顶层 `staleSince`（最旧的一个）；连续失败超过
24 小时后改回错误卡片，并带 `lastGoodAt`。GLM 结果的 `plan.periodStart` /
`plan.periodEnd` 现在由订阅周期填充。

**缓存与刷新语义（0.8.1 起）**：宿主为每家服务商维护 TTL 缓存（`cacheMs`，默认
30 s）。缓存过期后，下一次请求**立即返回上一次的结果**（顶层与对应 provider 带
`servedStale: true` 标记），同时在后台重新读取上游——慢供应商（最长 20 s 超时）
不再阻塞侧栏 Widget 和 `/provider-usage` 命令；Widget 收到 `servedStale` 后数秒
内自动跟进新数据，后台重验证期间的普通轮询同样立即返回旧值。`?refresh=1` 仍是
阻塞式新读（手动刷新与保存设置后的行为不变）；账号/来源切换不会拿到旧账号的数据。
只在网络层失败的读取会返回上一次的好数据而不是错误（见上文「瞬时失败沿用旧数据」），
后台刷新失败也不会用错误结果覆盖已有的好文档。旧数据最多供给 24 小时，之后由带
`lastGoodAt` 的错误卡取代；上游持续失败时重试间隔按 1 秒 → 5 分钟指数退避（错误带
`retryAfterMs` 时取更长者），手动刷新立即重试。保存设置会清掉缓存（下一次轮询用新
设置重读），但每家服务商的上一次好数据会保留下来作为回退。响应带 `ETag`，携带
`If-None-Match` 的请求在文档未变化时得到 `304`（无响应体）；侧栏 Widget 在数据无
变化时自动拉长轮询间隔（30 s 起步，最长 2 min）。

### `GET /provider-usage/settings`

返回设置描述符（`namespace`、`revision`、`value`、`base`、`user`）以及无网络请求的
`detection` 检测报告：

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

`503` 表示宿主没有 settings 服务，或条目没有 volatile 字段；设置页会给出修复提示。

### `POST /provider-usage/settings`

只接受上表中的字段，其他字段会被忽略。并发修改时 `expectedRevision` 会触发 `409`。
`providerOrder` 只列出部分服务商时，它们排在前面、其余追加在后，所以 Kimi Code 与
MiniMax 出现之前保存的顺序仍然包含全部服务商。

```json
{
  "patch": { "commandCodeEnabled": false, "providerOrder": ["glm", "opencode-go", "command-code"] },
  "expectedRevision": 0
}
```

跨源写入返回 `403`。usage 路由只读。

## 结构

| 端 | 文件 | 职责 |
|---|---|---|
| 宿主（Node） | `lib/index.js` | 公开入口；再导出配置 schema 与服务商注册表，其余实现拆分到 `lib/host/*`（common、normalize、probe、registry、usage、render、routes、apply、auto-redeem、update-info） |
| 宿主适配器 | `lib/providers.js` | 统一窗口结构 + 六个服务商适配器；barrel，实体在 `lib/providers/*`（catalog、common、dual-host、registry、deepseek、opencode-go、command-code、kimi、minimax）与 `lib/providers/glm/*`（bases、regions、messages、limits、monitor、account、read、constants）。GLM、Kimi Code 与 MiniMax 共用的「双站点读取」在 `dual-host.js`：先问哪个站点，以及只有被拒绝的 Key 才会转到另一个站点 |
| 控制台余额 | `lib/opencode-console.js` | OpenCode 控制台令牌发现 + billing status；barrel，实体在 `lib/opencode-console/*`（constants、http、url、numeric、store、credentials、status、balance、usage） |
| 会话修复 | `lib/opencode-session.js` | `globalThis.fetch` 包装 + `llm/stream` ALS 上下文 |
| 浏览器 | `lib/client.js`（生成） | 手写 `window.__ModuleLoader__.load({ id, factory })` bundle：组件、设置页、i18n；由 `scripts/build-client.mjs` 按 `lib/client/index.js` 清单拼接 `lib/client/parts/*.js` 片段生成 |
| bundle patch | `cordis.patch.yml` | 插入 profile 条目 |
| 桌面外壳 | `desktop/macos/*.swift` | AppKit 状态栏、悬浮面板、WebKit 宿主；启动并守护本地服务。`main.swift` 只放入口，其余按职责拆分（app-delegate、launch-plan、status-item、panel-window、panel-resize、web-view、token-bridge、server-process、shell-support），由 `desktop/build.mjs` 作为一个模块编译 |
| 桌面宿主 | `desktop/server.mjs` | 回环 JSON 接口与静态面板 UI；复用服务商适配器 |
| 桌面辅助 | `desktop/lib/*.mjs` | 路径、设置、凭据、登录项、运行时、独立用量缓存、app 专属更新器 |
| 桌面构建/安装 | `desktop/build.mjs`、`desktop/install.mjs`、`desktop/cli.mjs` | Swift 构建、应用安装、LaunchAgent、CLI |
| 桌面 UI | `desktop/ui/*` | 零框架依赖的 HTML/CSS/JS 面板；`app.js` 与 `style.css` 由 `scripts/build-desktop-ui.mjs` 按 `desktop/ui/app-parts/*`、`desktop/ui/style-parts/*` 顺序拼接生成 |

桌面服务与插件共用 `lib/providers.js`、`lib/glm-auto-redeem.js`（含共享 journal/锁）与
`lib/version.js`；它的凭据、UI、缓存与设置都是独立的。

浏览器 bundle 由 DSH 官方 client-modules 扫描通过 `dsh.client` +
`exports["./client"]` 组合，并注册到 `sidebar.footer.action` 和
`plugins.bundle.config`，与参考插件一致。

会话修复只包装一次 `globalThis.fetch`；仅当请求 URL 与当前 `llm/stream` 调用的网关
base 匹配（按 URL 解析，主机大小写与默认端口不影响）时才添加
`x-opencode-session`。base 来自 `llm-pi-ai.providers.<route>.baseURL`，缺失时回退到
`opencodeGoBaseUrl`。

## 兼容性

- DSH `0.1.7` 及以上，不设上限（包含未来的 DSH 系列）；已在 `0.2.1-rc.5` 验证。
- `@deepseek-ai/schemastery` `^3.18.4`（volatile 字段 / 设置页）。
- Node.js ≥ 22（`package.json` 的 `engines`；全局 `fetch`、`AbortSignal.timeout`，测试里的 `node:sqlite` 还需要 22.5+）。
- `dsh-opencode-go` 可选；未安装属于正常回退。
- 设置 `COMMANDCODE_API_KEY` 时，Command Code CLI 登录文件可选。
- macOS 桌面版需要 macOS 12+ 与 Node.js 22+；`desktop:build` 按运行它的 Mac 架构构建。
- 宿主不提供 `plugins.bundle.config` 时只会失去设置页；侧边栏组件和
  `/provider-usage` 命令仍可用。此时可在 profile patch 或自动生成表单中改配置。

## 开发

```bash
npm install
npm test
npm run desktop:build          # 需要 macOS + Xcode Command Line Tools
node desktop/cli.mjs run       # 用独立的设置目录启动开发版
```

测试是封闭的：伪造 `globalThis.fetch` + stub Cordis 上下文，不访问网络、不使用真实
密钥。覆盖 schema、每个适配器、OpenCode GO 服务集成/回退、聚合与故障隔离、缓存、
强制刷新与瞬时失败沿用旧数据、设置冲突/白名单、客户端 bundle 契约、充值余额发现
（凭据 / 本地 auth.json）与失败隔离、会话头注入、余额变化动画、瞬时失败回退。桌面版
还覆盖设置/凭据/登录项、独立缓存、回环接口防护与 Node 选择；测试使用临时目录，不会
调用 macOS API。共 711 个测试。
测试套件与插件都要求 Node.js 22+（测试里的 `node:sqlite` 需要 22.5+）。

发布全自动：GitHub Release 一经发布即触发 [.github/workflows/publish.yml](.github/workflows/publish.yml)，
自动跑测试并以 trusted publishing 发 npm，不需要本地 npm 登录；完整链路与验证步骤见
[docs/release.md](docs/release.md)。

## 许可证

MIT。
