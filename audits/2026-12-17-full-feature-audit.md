# dsh-multi-provider-usage 0.38.0 全功能复审报告

- 复审日期：2026-12-17
- 复审对象：`dsh-multi-provider-usage` 0.38.0（工作目录 `/Users/Shared/Projects/dsh-provider-usage`）
- 基线：`npm test` **572 通过 / 0 失败**（复审开始前）；修复后 **587 通过 / 0 失败**
- 桌面端：`node desktop/build.mjs` 成功编译、签名；修复后产物中的 `lib/providers.js` 可正常导入并导出 `readDeepSeek`
- 方式：6 路并行只读子审（服务商层、宿主路由、侧边栏客户端、桌面 Node 服务、桌面 UI/Swift 外壳、用卡与打包），主审逐条复核关键结论，所有严重/高结论均由主审二次验证；对可复现项写了 /tmp 探针或回归测试

## 0. 结论

**0.38.0 的主链路（宿主插件 + 侧边栏组件）整体质量仍然很高，未发现可远程触发的高危漏洞。** 本轮确认了 **1 个会让 macOS 桌面版完全无法启动的阻断缺陷**、**1 个 CI 阻断**，以及若干中等/低等缺陷；其中 21 项已修复并回归，剩余项见第 2 节。

| 级别 | 数量 | 已修复 | 待处理 |
|---|---|---|---|
| 阻断 / 严重 | 1 | 1 | 0 |
| 高 | 2 | 1 | 1 |
| 中 | 7 | 4 | 3 |
| 低 | 30 | 15 | 15 |
| 信息 | 5 | — | — |

最需要关注的三件事：

1. **0.38.0 打出的 macOS 面板不能启动**：`desktop/build.mjs` 的拷贝清单漏了 0.38.0 新增的 `lib/providers/deepseek.js`。已修复，并新增导入闭包回归测试。
2. **DSH 与桌面面板可能把同一张 GLM 重置卡各用一次**：两端 journal 分离且没有跨进程锁，README 的「同一张卡不会被用两次」目前不成立（第 2 节 H-1）。
3. **桌面设置接口在持有 bearer token 时，可把任意环境变量或认证文件内容发往任意 https 主机**：这是纵深防御问题，不是未鉴权漏洞（第 2 节 M-1）。

## 1. 已修复

### 阻断

**S-1 桌面构建漏拷 `deepseek.js`，面板启动即失败**（`desktop/build.mjs`）
`lib/providers.js` re-export `./providers/deepseek.js`，`registry.js` 也 import 它，但 build.mjs 的服务商拷贝清单自 0.33.0 起未更新。按同一清单在 /tmp 复刻产物后导入 `providers.js`，得到 `ERR_MODULE_NOT_FOUND .../providers/deepseek.js`。`desktop:install` / 自动更新会成功安装一个无法启动的面板，且更新成功后旧版备份会被删除。已把 `deepseek.js` 加入清单，并在 `test/desktop-build.test.mjs` 增加「barrel 引用的每个模块都在拷贝清单里」的守卫；重新构建后产物导入通过。

### 高

**H-2（CI）`npm ci` 在 GitHub Actions 上失败**（`.github/workflows/test.yml`）
0.38.0 新增的 test 工作流用 `npm ci`，但 `package-lock.json` 里的 `@deepseek-ai/dsh*` 仍是 0.1.7-rc.2，不满足后来提高到 `>=0.2.0-rc.2` 的 peer 范围，安装阶段直接 `EUSAGE`。已在 0.38.0 的 push 上复现（run 50001447410），本机 `npm ci --dry-run` 也能复现。改用 `npm ci --legacy-peer-deps`（peer 由运行中的 DSH 提供，CI 不应再装一份 DSH），已用 dry-run 验证可通过。

### 中

**M-2 `withSession` 在迭代器缺少 `return` / `throw` 时违反协议**（`lib/opencode-session.js`）
缺 `return` 时 resolve `undefined`，`for await` 提前 break 会抛 `TypeError`；缺 `throw` 时返回 `{done:true}` 吞掉错误。已改为：缺 `return` 返回 `{done:true}`，缺 `throw` reject 原错误；`test/session.test.mjs` 增加只实现 `next` 的迭代器回归用例。

**M-3 桌面读取无超时，错误文本不截断**（`desktop/lib/usage.mjs`）
桌面端是独立进程，读取未套用宿主的 20 s `withTimeout`，一个永不 settle 的 reader 会永久占住该服务商的缓存 promise；错误文本也没有 500 字上限。已与宿主对齐（`withTimeout` + 500 字截断），`desktop-usage` 17 项测试通过。

**M-4 更新器下载/解压没有实际大小上限**（`desktop/lib/update-runner.mjs`）
原来先读 `content-length`，再用 `arrayBuffer()` 全量入内存后才检查 20 MB；tar 只校验名字和类型，不累计解压尺寸。已改为流式计数并在超限时 `cancel()`，解压前用 `tar -tvzf` 的 size 字段累计（100 MB / 20000 条目上限）。

**M-5 WebView 错误页恢复路径失效**（`desktop/macos/web-view.swift`、`status-item.swift`）
`hasRevealedPanel` 首次成功后永不复位，服务重启失败时错误页不会显示；菜单用 `webView?.url != nil` 判断就绪，而错误页是 `about:blank`，仍被当成就绪。已在 `loadUI` 复位标志，并把就绪判断改为 URL scheme 为 `http`。

### 低

| 编号 | 位置 | 问题与修复 |
|---|---|---|
| L-1 | `test/run.mjs` | 42 个测试文件只注册了 41 个，`providers-deepseek.test.mjs` 不在 CI；已注册，并新增 `run-registration.test.mjs` 守卫「所有 test/*.test.mjs 都已被 run.mjs 引入」 |
| L-2 | `lib/providers/glm/monitor.js` | `summary: null` 时仍返回 `totalTokens: 0`，把「无数据」显示成「零消耗」；已改为 summary 非 null 或 models 非空才返回 |
| L-3 | `lib/providers/glm/monitor.js` | `glmWallClockMs("2026-02-31")` 会进位成 3 月 2 日；已增加年月日时分秒反向校验，并补测试 |
| L-4 | `lib/providers/kimi.js` | 计数器窗口的数字型 `resetTime` 被 `firstText` 丢弃；已改用 `toIso` 读取，并补测试 |
| L-5 | `lib/opencode-console/store.js`、`status.js` | `expires` 为数字字符串时永不判过期；状态只看第一条凭据。已接受数字字符串，且仅当所有凭据都过期才报过期 |
| L-6 | `lib/client/parts/08-provider-display.js` | `WINDOW_KEY` 只允许一段，`window.five-hour.hint` / `window.mcp.hint` 永远不显示；已允许可选的 `.hint` 段 |
| L-7 | `lib/client/parts/16-usage-section.js` | `PEAK_HINTS[provider.id]` 对 `__proto__` 等原型链 id 会取到对象并崩溃；已改为 `Object.hasOwn` |
| L-8 | `lib/client/parts/12-widget-effects.js`、`02/03-locale-*` | DeepSeek 缺凭据时显示的是 OpenCode Console 的登录指引；已加 `balance.deepseek.setup.title` 并按 provider 选择（桌面 UI 同步修复） |
| L-9 | `lib/client/parts/13-widget-render.js` | 更新进行中再点徽标会退回「确认」态；running 阶段现在直接返回 |
| L-10 | `lib/host/apply.js` | `llm/stream` 回调里 live ref 的 getter 抛错会中断聊天流；已用 try/catch 包住 baseURL 读取 |
| L-11 | `lib/host/apply.js` | 所有服务商禁用时 `/provider-usage` 命令返回 error kind，而同一状态的 HTTP 路由返回 200；空列表现在算 success |
| L-12 | `desktop/macos/shell-support.swift` | 日志已存在且为 0644 时不会收紧；打开后 `fstat` 通过即 `fchmod(0600)` |
| L-13 | `desktop/install.mjs` | `--purge` 把 `settings.json` / `desktop.log` 这类通用文件名当成本 App 的标记；已收窄为 `runtime.json` / `update-state.json` / `glm-auto-redeem.json` |
| L-14 | `README.md`、`README.zh.md` | 15 s → 20 s；Node ≥18 → ≥22；563 → 587 个测试；结构表补 `auto-redeem` / `update-info`；桌面共用模块补 `glm-auto-redeem.js`；API 示例补 `deepseek` |
| L-15 | `desktop/macos/web-view.swift` | `about:` 被无条件放行；已收窄为主 frame 的 `about:blank` |

回归：`npm test` 587/587 通过；`node desktop/build.mjs` 成功；重新生成的 `lib/client.js`、`lib/client.min.js`、`desktop/ui/app.js`、`desktop/ui/style.css` 与源片段一致。

## 2. 待处理

### 高

**H-1 两个进程可能同时使用同一张 GLM 重置卡**（`lib/glm-auto-redeem.js`、`lib/host/auto-redeem.js`、`desktop/lib/paths.mjs`）
DSH 宿主与 macOS 面板各自运行一份调度，journal 分别在 DSH profile 目录和 `~/.dsh-provider-usage/`，`spend()` 的「选卡 + 用卡」没有跨进程互斥。子审用两个共享库存的调度实例并发 heartbeat，两端都对 recordId 7 发起了 POST。若服务端 use 接口不是原子的，同一张卡会被应用两次；即使原子，也会重复请求、两端各记一次。README 第 94 行「同一张卡不会被用两次」目前不成立。**建议**：用共享租约/跨进程锁包住「选卡 + 用卡」，或把用卡集中到单一进程；在实现前先修正 README。**置信度**：竞态高；实际双花取决于服务端（中）。

### 中

**M-1 桌面设置接口可指定任意凭据引用与任意 https 接口地址**（`desktop/server.mjs:513`、`desktop/lib/config.mjs:86-171`）
`/api/settings` 接受任意合法标识符作为 `*ApiKeyEnv`，也接受任意 https 主机作为 `*BaseUrl`；`GET /api/usage` 随后会把解析到的值作为 `Authorization: Bearer` 发出。用临时 HOME 探针可把 `AWS_SECRET_ACCESS_KEY` 发往 `attacker.example`，`AuthFile` / `DbFile` 也接受任意绝对路径。**前提是调用方已持有 32 字节随机 bearer token**，所以这不是未鉴权漏洞，而是「token 一旦泄漏，影响面过大」的纵深防御问题。**建议**：凭据引用白名单、base URL 限定厂商官方域（自定义域需显式确认），认证文件限定默认路径。**置信度**：高（机制），利用前提中。

**M-6 客户端设置页不校验凭据引用**（`lib/client/parts/18-settings-page-cards.js:160`、`17-settings-page-state.js:174`）
服务端只接受 `^[A-Za-z_][A-Za-z0-9_]*$` 或空串，非法值被静默丢弃；客户端允许任意文本。单独保存非法 ref 只得到通用 400；若同时改了别的字段则返回 200 并显示「已保存」，但该修改并未写入。**建议**：客户端用同一正则与长度上限做内联校验，或保存后比对回读值。**置信度**：高。

**M-7 保存成功后重载失败会同时显示「已保存」与「未保存」**（`lib/client/parts/17-settings-page-state.js:186-202`）
POST 200 后 `reload(false, true)` 失败时，表单仍是新值而 `state.value` 是旧值，页面同时出现 `cfg.saved` 与 `cfg.unsaved`，还可能触发重复保存。**建议**：成功后把已提交的 patch 合并进 `state.value`（需先做 M-6 的校验），或记录 saved snapshot。**置信度**：高。

### 低

| 位置 | 问题 | 建议 |
|---|---|---|
| `lib/version.js:14-31`、`desktop/lib/update.mjs:52-64` | `parseVersion` 丢弃预发布段：`isNewerVersion("1.0.0","1.0.0-rc.1") === false`；带 `+build` 的版本直接解析失败 | 按 semver 处理 `-pre` / `+build`；两份重复实现建议合并 |
| `lib/providers/common.js:67-68` | `toIso("20260101")` 被当作 epoch，得到 1970 年；无时区时间串按宿主本地时区解析 | 数字串限定在合理 epoch 区间；无时区串明确时区 |
| `lib/opencode-console/http.js:102-109` | 错误正文脱敏只覆盖 `sk-`/`st_`/`oc_sk_`，点分 Key 与 JWT 原样保留 | 增加 JWT/长随机串规则，或传入当前凭据值精确替换 |
| `lib/host/apply.js:70-74`、`lib/host/usage.js:202-218` | 保存设置会丢弃在飞读取，同一服务商可能并发两次上游请求（旧结果不会覆盖新结果） | 失效时保留 pending，或等旧 promise settle |
| `lib/glm-auto-redeem.js:274-276,405` | `nextRefreshAt` / `blockedUntil` / 重试时间都是墙钟，时钟回拨会推迟刷新；24 小时统计也会误判 | 改用单调时钟 |
| `lib/glm-auto-redeem.js:514-524` | 24 小时统计只读本进程 journal，两端数字不一致 | 共享 journal 或在 UI 标注「本端」 |
| `desktop/macos/panel-window.swift:110-152` | 只在启动时校正面板位置，未监听屏幕变化/唤醒 | 监听 `didChangeScreenParameters` 与 `didWake`，重新夹到最近屏幕 |
| `desktop/macos/main.swift:49-52`、`app-delegate.swift:51-54` | 单实例通知不校验发送者，任意本地进程可弹面板并抢键盘焦点 | 走 LaunchServices reopen，或只 `orderFront` 不 `makeKey` |
| `desktop/lib/config.mjs:334-390`、`runtime.mjs:52-67`、`launch-agent.mjs:117-127` | 写入跟随符号链接（无 `O_NOFOLLOW`） | 同用户边界内风险有限，可加 `O_NOFOLLOW` |
| `lib/opencode-console/usage.js:72-78` | CSV 表头若带 UTF-8 BOM，`day` 会被判为缺列（未用真实导出验证） | 解析表头时去掉 `\uFEFF` |
| `lib/host/routes.js:144-145` | 没有 `connection` 服务时跳过 Host 白名单（注释说明是有意为之；无 CORS 头，浏览器仍读不到响应） | 无 `trustedHosts` 时也拒绝非回环 Host |
| `desktop/server.mjs:118-122` vs README:294 | README 称 POST 必须带匹配 Origin，实现允许缺省 Origin（有 `X-DSH-Desktop` + bearer） | 改文档或强制 Origin |
| `lib/providers/glm/read.js:172-182` | 任何 `success:false` 都会把原始 token 再发给另一个 GLM 站点（同厂商，但限流/服务端错误也会触发第二次请求） | 按消息或错误码收窄 |
| `lib/providers/minimax.js:176-183` | `remains_time` 的秒/毫秒启发式在周窗口小值上有歧义 | 已知并注释；可改用字段单位 |
| `lib/opencode-console/usage.js:222-227` | `from >= to` 时静默返回 0 总量 | 直接报 `invalid-range` |

### 信息

- 桌面更新的信任模型是 TLS + registry 元数据的 sha512，没有 npm 签名/来源证明；这与「只信 registry」的设计一致，但 registry 被攻破时可发布任意包。
- `lib/version.js` 没有版本常量，运行期版本读自 `package.json`，不存在两处版本不一致。
- `cordis.patch.yml` 与 `dsh-element-ref` 自己的 patch 都会插入 `dsh-element-ref` 条目；用户若再单独安装它，合并语义未在真实 DSH 中验证。
- `readDeepSeek` 调用 DSH 账户服务时没有传插件版本，client metadata 的 `version` 是 `0.0.0`（`lib/providers/deepseek.js:156-160`）；只影响 Platform 侧的客户端标识。
- 面板宽度被硬限为 760，README 只写「不超过当前屏幕」。

## 3. 已核查、未发现问题

- **传输与 URL**：所有服务商读取 `redirect: "manual"`、带超时信号、响应体 2 MiB 上限；`isValidBaseUrl` 拒绝非 https、非回环 http、userinfo、query、fragment；`https://example.com\@evil.com` 等探针解析后仍指向合法 origin。
- **认证**：Kimi / MiniMax / DeepSeek / Command Code / OpenCode 用 Bearer，GLM 用裸 token；假凭据探针确认错误文本与 `meta` 不含 Key。
- **双站点**：只有 401/403（及 MiniMax 业务鉴权 1004）才换站；500/429/3xx/无额度响应都终止。
- **数值与时间**：`finiteNumber` 拒绝 NaN/Infinity；百分比 clamp；0/0 有守卫；GLM 监控时间戳按 UTC+8 正确换算；DeepSeek 账户时区偏移符号与 DSH 自身实现一致。
- **故障隔离**：单个服务商失败不影响其他服务商；余额 Promise 永不 reject；对 5 个归一化器做 null/原始值/数组模糊输入无意外 TypeError。
- **宿主同源围栏**：无 Origin、`sec-fetch-site: cross-site`、Origin 不一致、localhost/127/::1、trustedHosts 端口矩阵均符合预期；请求体 64,000/64,001 字节边界与跨块多字节解码正确；`__proto__`/`constructor` 原型污染被拦截；`expectedRevision` 409；200/502 规则正确。
- **凭据**：凭据值不进缓存键、日志、诊断或错误文本；凭据文件读取是 regular file 且有上限；sqlite 只读。
- **客户端注入**：全 JSX，无 `innerHTML` / `dangerouslySetInnerHTML` / `eval` / SVG；文本与 title 由 React 转义；href 只有两个 https 常量；推广链接是 bundle 常量，表单不能覆盖。
- **客户端生命周期**：poll、4 s follow-up、delta、peak、confirm、RAF、visibility、tooltip、copy 均清理；in-flight 用 alive+seq；ETag/304 可恢复；错误行支持 Enter/空格重试；tooltip 支持 Escape；zh/en 各 247 键、无缺键、占位符一致。
- **生成物**：`lib/client.js` 与 parts 拼接逐字节一致；`lib/client.min.js` 与重新 esbuild 的结果逐字节一致；桌面 UI 同理。
- **桌面服务**：所有 `/api/*` 先鉴权；32 字节随机 token、常量时间比较；Host 仅回环；POST 需 `X-DSH-Desktop`；静态路径 `../`、`%2e`、`%2f`、双编码均 404；无 CORS；token 不进 argv/日志/静态页；64 KiB 请求体上限；`desktop.json` 0600 原子写。
- **桌面外壳**：LaunchAgent plist 全字段 XML 转义，ProgramArguments 是数组，无引号注入；子进程全部用 `execFile`/`spawn` 参数数组；SIGTERM→SIGKILL 与 `--parent-pid` 看门狗；WebView 消息处理器校验主 frame + http origin + 端口；CSP 与服务器头一致；无 UIDelegate（脚本弹窗默认禁止）；AppKit/WebKit 调用都在主线程。

## 4. 覆盖范围与未覆盖

**覆盖**：`lib/providers*`、`lib/opencode-console*`、`lib/host/*`、`lib/client/parts/*`、`lib/client.js`、`desktop/*.mjs`、`desktop/lib/*`、`desktop/ui/*`、`desktop/macos/*.swift`、`cordis.patch.yml`、`package.json`、`scripts/*`、`.github/workflows/*`、`test/*` 与两份 README。

**未覆盖 / 限制**：
- 无外网与真实服务商账号：真实 API 响应、OpenCode CSV 导出格式、GLM use 接口是否原子、Kimi 数字型重置等只能按测试夹具与代码推断。
- 未在真实 WKWebView、多显示器、睡眠唤醒、权限受限环境下运行 Swift 外壳；`desktop-macos` 测试只做源码正则断言，本轮另做了完整 `desktop/build.mjs` 编译验证。
- 未验证 `dsh-element-ref` 与本插件 patch 同时安装时的合并语义。
- 桌面端与宿主端的重复实现（`desktop/lib/usage.mjs` vs `lib/host/usage.js`、`desktop/lib/update.mjs` vs `lib/version.js`）仍可能漂移，本轮只修了已确认的差异。

## 5. 复现

```text
npm test                                      # 587 passed / 0 failed
node desktop/build.mjs                        # macOS 桌面版编译 + 签名
node --test test/providers-glm.test.mjs \
  test/providers-kimi.test.mjs \
  test/session.test.mjs \
  test/desktop-usage.test.mjs \
  test/desktop-build.test.mjs \
  test/desktop-update.test.mjs \
  test/desktop-install.test.mjs \
  test/client-*.test.mjs \
  test/ui-scale.test.mjs
```

CI 复现：GitHub Actions run 50001447410（0.38.0 的 push）在 `npm ci` 阶段失败；本机可用 `npm ci --dry-run` 复现，`npm ci --dry-run --legacy-peer-deps` 通过。
