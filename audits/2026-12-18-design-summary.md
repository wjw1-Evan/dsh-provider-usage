# dsh-multi-provider-usage 0.38.2 全功能设计复审汇总（2026-12-18）

- 日期：2026-12-18
- 对象：`dsh-multi-provider-usage` 0.38.2，工作目录 `/Users/Shared/Projects/dsh-provider-usage`
- 目标：列出全部功能、逐个功能测试、找出设计缺陷并修复，参考成熟产品。
- 方式：按区域并行只读复审 → 每区域「盘点功能与覆盖测试 → 探针复现 → 对照文档与成熟产品 → 修复并补回归测试」；主审（lead）最后统一登记测试、处理跨区域协调项、重建生成物并全量回归。
- 基线：复审前 `node test/run.mjs` 572 通过；完成后 **698 通过 / 0 失败**。

## 0. 结论

五个区域（服务商 A/B、宿主 C、侧边栏客户端 D、桌面服务 E）的功能清单、探针与缺陷记录见各区域报告与回归测试。五份报告共记录 **95 项缺陷**（高 7、中 37、低 51），绝大多数已修复并各带回归测试；剩余为明确记录的延后项（见第 3 节）。另发现并修复 1 个测试自身的毫秒边界抖动。

| 区域 | 范围 | 结论 |
|---|---|---|
| A | DeepSeek、OpenCode GO、Command Code、OpenCode 控制台、x-opencode-session | 15 项（高 1、中 7、低 7）+1 信息；13 项已修，跨区项由主审落地 |
| B | GLM、Kimi Code、MiniMax、双站点、公共助手与传输 | 17 项（高 2、中 6、低 9）；全部修复或部分修复 |
| C | 宿主插件：路由、设置、SWR 缓存、命令、更新、用卡调度、版本比较 | 15 项（高 1、中 7、低 7）+4 信息；全部修复 |
| D | 侧边栏客户端：轮询、缓存语义、动画、tooltip、设置页、更新徽标、可访问性 | 20 项（中 7、低 13）；18 项已修，2 项延后 |
| E | 桌面服务、安装器、CLI、更新器、macOS 外壳接口 | 28 项（高 3、中 10、低 15）+3 信息；24 项已修，4 项延后（UI 协调项见第 3 节） |

每份区域报告都包含：功能清单（代码位置 + 现有测试）、探针证据、逐项缺陷与修复、对设计问题的明确回答、需要主审协调的条目与复现命令。

## 1. 主审整合（本轮在主审侧完成）

这些是区域报告里「需要主审协调」的跨区条目，复审子代理不能单独落地：

1. **测试登记**：`test/run.mjs` 登记 `providers-a-design`、`providers-b-design`、`host-design`、`client-design`、`desktop-service-design` 五个新文件。
2. **OpenCode GO 峰谷提示的条件显示**（A-18）：只有控制台的模型摘要里出现 DeepSeek 模型、或没有模型信息时才显示；OpenCode GO 只对 DeepSeek 模型按峰谷计价。
3. **读取预算**（A-14）：`dsh-opencode-go` 服务读取预算 15 s → 5 s，使「服务 + 内置回退（15 s）」不再超过宿主的 20 s 读取预算；服务超时后仍有 5 分钟退避。
4. **桌面 GLM 凭据顺序**（B 组 C-2）：桌面配额读取不再显式传 refs，和宿主一样遵循文档顺序（默认占位 `ZAI_API_KEY` 不再压过国内命名的 Key，显式选择仍排最前）；自动用卡的令牌解析也改为同一顺序，卡片只会花在面板显示的那个账号上。
5. **控制台 Token 汇总沿用上次成功值**（A-7 宿主/桌面半边）：只在控制台读取瞬时失败时合并上一份摘要（Token 总量、totals、models），并保留 `transient` 标记；账单周期变化则不沿用。
6. **测试隔离**（C 组 I-3）：`test/support/harness.mjs` 像 `DSH_PROFILE_DIR` 一样把 `DSH_PROVIDER_USAGE_HOME` 指到临时目录，测试不再读真实面板状态。
7. **`--purge` 标记**（C 组 C-3）：标记列表加入 `glm-auto-redeem.lock`。
8. **文档**：`README.md` / `README.zh.md` 按 A/B/C/D 的文档清单同步（测试数 587 → 698）。
9. **抖动测试**：`client-design` 的「一张陈旧卡与其余新鲜卡」用例依赖挂载与定时器落在不同毫秒，全量运行时偶发失败；改为受控时钟后确定性通过。

## 2. 验证

```text
npm test                        # 698 passed / 0 failed
node desktop/build.mjs          # 编译、ad-hoc 签名成功
git diff --check                # 无空白错误
```

## 3. 延后 / 后续

- **D 组 #2/#3（增强，非缺陷）**：每服务商 `readAt`（让「上次更新」用宿主的读取时间）与 `servedStale` 应答携带 `retryAfterMs`（客户端据此调整 4 s 跟进）。
- **C 组 C-3（可选）**：`desktop/server.mjs` 显式传 `lock:`；默认「journal 所在目录」已使两端锁同一文件，故未改。
- **U-3 自动更新的用户可见性（设计决策）**：发布说明、跳过此版本、安装时机（面板隐藏后再装），对照 Sparkle / electron-updater。
- **E-23 静态文件 ETag**：`serveStatic` 无 `ETag`/`Last-Modified`，收益小。
- **E-24 LaunchAgent KeepAlive**：app 崩溃后登录项不会拉起；`SuccessfulExit: false` 有崩溃循环风险，需先确认 Swift 壳的退出路径。
- **A-15**：控制台账单周期按 30 天推定（网关只给重置时刻），已写入代码注释；拿到真实导出/周期起点后可修正。
- **A-19（信息）**：Command Code Extra Credits 以 `USD` 记账，1 积分是否等于 1 美元待厂商定价页核对。

## 4. 参考的成熟产品与规范

ccusage、CodexBar（按服务商适配、逐卡新鲜度）、Sparkle 与 electron-updater（更新提示、跳过版本、重启提示）、WAI-ARIA APG（tooltip、live region）、RFC 5861（SWR）、RFC 9110 §10.2.3（Retry-After）、RFC 9111（HTTP 缓存）、semver 2.0.0、Undici/常见 HTTP 客户端对瞬时与终态失败的分类、智谱官方错误码表。

## 5. 后续轮次处理（Round 2）

1. **U-1 桌面面板周期检查更新**：`desktop/ui/app-parts/18-update.js` 在常驻面板里每 6 小时再请求一次 `/api/update`（页面隐藏时跳过；服务端仍只在缓存过期时才真正访问 registry）。周期检查是「安静」的：发现新版本只点亮徽标，不会在用户正看着面板时自动安装并重启；启动检查和用户点击仍保持原先的「发现即安装」。
2. **U-2 桌面设置页**：`400 { error: "invalid-setting", field, message }` 会把对应控件标红（`aria-invalid`）并把焦点移过去；保存后只在服务商开关真的变化时才强制刷新用量，其余设置让服务端缓存继续生效；设置文件里被规则拒绝并回退的值显示在「设置文件中被忽略的值」列表里。
3. **D-18 tooltip 可移入**：`InstantTip` 在指针离开触发器后保留 150 ms，进入弹出的 tooltip 会取消关闭，离开它才重新计时；tooltip 不再 `pointer-events:none`，其中的工作区名和模型名可以选中复制。
4. **D-17 低额阈值可配置**：宿主新增 `lowBalanceWarn`（默认 5）与 `lowBalanceCritical`（默认 1），随用量文档下发给客户端；桌面 `desktop.json` 同样支持，并在面板设置里提供两个数字输入。critical 永远被夹到不高于 warn。
5. 回归：`desktop-ui` 58 项通过；全量 `npm test` **707 通过 / 0 失败**。

## 6. 文件索引

| 区域 | 报告 | 回归测试 |
|---|---|---|
| A | `audits/2026-12-18-design-a.md` | `test/providers-a-design.test.mjs` |
| B | `audits/2026-12-18-design-b.md` | `test/providers-b-design.test.mjs` |
| C | `audits/2026-12-18-design-c.md` | `test/host-design.test.mjs` |
| D | `audits/2026-12-18-design-d.md` | `test/client-design.test.mjs` |
| E | `audits/2026-12-18-design-e.md` | `test/desktop-service-design.test.mjs` |
