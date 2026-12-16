# 订阅额度用尽后自动切换（零设置）

> 状态：**已实现；默认开启；设置页可关闭；可用 failoverAllowedProviders 限定服务商；其余不需要配置**  
> 代码：[lib/failover.js](../lib/failover.js)（barrel，实体在 [lib/failover/](../lib/failover/)）、[lib/index.js](../lib/index.js)（barrel，实体在 [lib/host/](../lib/host/)）、[lib/client.js](../lib/client.js)  
> 适用：`dsh-multi-provider-usage` 0.9.x / DSH 0.2.x（peer `@deepseek-ai/dsh >= 0.1.7-rc.1`）  
> 范围：只改本插件，不改 DSH 核心。

## 1. 结论

**可以。插件安装后默认开启，自动挑选并切换模型，不需要用户设置切换顺序；不想自动切换时，可在设置页关闭。**

默认情况下用户什么都不用做：

- 请求发出前，如果当前订阅的 5 小时 / 周 / 月窗口已耗尽，插件直接换一个可用服务商；
- 请求已经发出，但服务商返回 `QUOTA` / `ACCOUNT_QUOTA` / 鉴权失败（`AUTH`、`MISSING_CREDENTIAL`、`INVALID_CREDENTIAL`、`ACCOUNT_SIGN_IN_REQUIRED`、`ACCOUNT_TOKEN_INVALID`），且这一次尝试还没有产生任何可见输出，插件记录该订阅不可用，换下一个可用线路并重放请求；
- 同一条件（还没有可见输出）下遇到可重试的异常时，先在**原线路**上做有限重试（默认 1 次，见 §5.4），仍失败才换线路：限流 `RATE_LIMIT`、5xx `SERVER`、`TIMEOUT`、断流 `TRANSPORT`、模型后端暂不可用 `MODEL_BACKEND_ERROR`（`model_backend_error: The model is temporarily unavailable`）、空响应 `EMPTY_RESPONSE`、上下文超限 `CONTEXT_WINDOW_EXCEEDED`，以及路由本身不可用（`NO_ADAPTER`、`UNKNOWN_MODEL`）。同线路重试保留上游提示缓存；切换后的瞬时错误只冷却 60 秒，空响应、上下文超限和路由不可用只换线路，不写健康记录；
- 下一个目标不是写死的：插件从已安装的 LLM adapter 枚举服务商和模型，按“与主模型最接近”自动排序，每个请求固定一次顺序；界面和命令只显示排在最前面的那个目标；
- 失败的服务商进入冷却，冷却期内不再尝试；冷却结束后半开放行一个请求探测，成功即恢复；
- 不弹出任何配置向导。设置页有一枚总开关和只读的「下一个切换目标」，可选的 `failoverAllowedProviders` 配置字段限定哪些服务商可以接管；诊断接口只支持重置状态和刷新用量；
- 自动切换与恢复时，输入框的模型选择会同步跟随实际路由（`failoverSyncSelection`，默认开启）；用户在「模型」页手动选择的模型永远优先，不会被自动写回覆盖。
- 关闭开关后，所有请求留在「模型」页选中的模型上；订阅窗口用尽时只报错，不换服务商。用量和历史仍然可见。
- 侧栏、设置页和 `/provider-usage` 只显示「当前：服务商/模型 · 下一个：服务商/模型」，不展示内部排序或健康状态。

一句话：**规则负责“还能不能用”，自动排序负责“换哪个模型”，用户默认不需要配置；需要完全手动时，关掉一个开关即可；只想允许部分厂商时，填一个白名单。**

### 1.1 与旧版的区别

| 项目 | 旧版（v1） | 当前 |
| --- | --- | --- |
| 开关 | `failoverEnabled`，默认 `false` | 默认开启；设置页可关闭；另有可选的 `failoverAllowedProviders` 白名单 |
| 切换顺序 | 用户在设置页编辑固定链 | 内部自动发现、自动排序，每个请求固定；界面只显示下一个目标 |
| 设置页 | 开关、链编辑器、阈值、别名、冷却 | 总开关 + 只读的「下一个切换目标」，无链编辑器 |
| 插件配置 | 16 个 `failover*` 字段 | 插件 Config 暴露 `failoverEnabled`、`failoverAllowedProviders` 与 `failoverSyncSelection`；其余 16 个调优字段（含 `failoverChain`、`failoverRetrySameRoute`）只在直接调用 `installFailover` 的程序化/测试路径生效，生产配置读不到 |
| 切换层 | `agent/request`（旧方案） | `llm/stream` 传输层 |
| 状态接口 | 返回可选线路目录，支持改配置 | 只返回状态（含下一个目标），支持 reset / refresh |

## 2. 为什么这样设计

1. **额度是订阅级的，不是模型级的。**  
   OpenCode GO、Command Code、GLM 的配额按账号/订阅计算。同一个服务商换一个模型，通常仍然撞同一个窗口。因此自动选择必须优先换服务商，而不是在同服务商里换模型。

2. **用户不可能提前知道哪条链最优。**  
   模型目录、可用服务商、窗口重置时间都会变。让用户维护固定链，等于把运行时知识静态化。默认应该是“适配器认识什么，就从中自动挑”。

3. **额度判断不能交给模型。**  
   “还有没有额度”是确定性问题，必须看用量窗口、错误码和冷却状态。AI/评分最多只能在已经合法的线路里做偏好排序；当前版本连这一步都没有启用，避免不可解释的切换。

4. **不能丢已经展示给用户的输出。**  
   一旦流里出现过可见文本或工具调用，切换就意味着用户看到两份回答的开头。默认只在“空尝试”上切换。

5. **每个请求只排一次。**  
   如果每次重试都重新评分，线路可能来回震荡。请求开始时固定顺序，重试只沿这个顺序向下走。

6. **失败要开放，不要死锁。**  
   枚举目录失败、元数据缺失、用量快照过期且无法确认重置时间时，都退回安全默认值或放行，而不是阻止请求。

## 3. 架构

### 3.1 为什么在 `llm/stream`

DSH 0.2.x 在进入 `agent/request` 之前就已经把 provider/model 固定下来；在 agent 层改选型，后续 loop 仍可能用旧路由重建请求。`llm/stream` 是真正调用适配器的位置，也是唯一能在一次请求内改变 provider/model 并重放流的层。

failover 引擎监听三个点（插件另有一个与模型选择无关的请求头监听器，见下）：

| 监听 | 作用 |
| --- | --- |
| `llm/stream`（global） | 自动切换主逻辑：选可选线路、拦截空失败、重放流 |
| `agent/request-error`（prepend） | 兜底记录：流包装器没有观察到的终态失败，只记健康，不重试 |
| `agent/disposed`（global） | 会话销毁时清理该会话的 primary/active 状态 |

插件在 `lib/index.js` 还注册了一个 `llm/stream` 监听器，用于给 OpenCode 网关请求注入 `x-opencode-session` 请求头；它不参与模型选择，也不属于 failover 引擎。

### 3.2 状态分三层

| 状态 | 键 | 生命周期 | 内容 |
| --- | --- | --- | --- |
| 健康 | 用量服务商（`opencode-go` / `command-code` / `glm` / `kimi` / `minimax`） | 进程内 + profile 持久化（`failover-health.json`），成功即清除 | `blockedUntil`、`probeUntil`、`code`、`strikes`、`message` |
| 会话路由 | `sessionId` | 会话销毁或 LRU 淘汰（上限 500） | `primary`、`active`、`activeBalance`、`reason`、`attempts`、`selectionEpoch` |
| 单次请求 | 请求闭包 | 一次 `llm.stream` | `tried`、`attempts`、冻结的 `chain` |

健康是全局的：一个会话撞了额度，其他会话也不该继续撞。

`tried` / `attempts` 是请求级的：session-title 和主步骤可能并发，共享计数会互相偷预算。

`selectionEpoch` 也是会话级的：它记录用户手动换过多少次模型，用来阻止在途请求的自动写回覆盖更新过的用户选择。

### 3.3 一次请求的流程

```
llm/stream(request)
  ├─ 标记内部重放？ → 直接 next()
  ├─ observeResolved：更新会话 primary / active
  ├─ effectiveChain：显式链（测试）或自动发现 + 排序，冻结
  ├─ selectCandidate：primary → active → chain，跳过 tried/健康/订阅/能力不符
  ├─ 可选线路不是主线路 → 零成本预检 + 真实探测（每个可选线路一次）；探测失败则跳过并探测下一个
  ├─ 无可选线路 → 透传 next() 并观察终态：成功清健康，失败按实际路由归因
  └─ 循环尝试：
       ├─ 首次且路由未变 → next()
       ├─ 否则 → llm.stream(标记 internal 的副本)
       ├─ 缓冲不可见 chunk；见到可见内容后立即透传
       ├─ 正常 finish → 记成功、透传、结束
       ├─ aborted → 透传、结束
       ├─ 可见后才失败 → 透传失败，不切换
       ├─ 空失败且可切换 → 记健康、tried、选下一个（先探测）、重放
       └─ 预算用完/无可选线路 → 透传最后一个失败
```

### 3.4 多个对话同时执行

对话之间只共享两样东西，其余全部按会话隔离：

| 共享 | 原因 |
| --- | --- |
| 健康冷却（按用量服务商） | 额度是订阅级的；一个对话撞到额度后，其他对话的下一次请求也应跳过同一订阅，而不是各自再撞一次 |
| 冻结后的可选线路目录、用量快照与钱包缓存 | 只读缓存，减少重复枚举；可选线路顺序仍在每个请求闭包里独立冻结 |

按 `sessionId` 隔离的部分：

- **路由状态**：`primary` / `active` / `reason` 各会话独立。一个对话切到备用线路，不会改另一个对话的主线路，也不会改「模型」页的全局默认模型。
- **模型选择写回**：只对触发切换的那个会话 `append("model/selection")`；其他对话的 composer 模型位不受影响。
- **失败预算**：`tried` / `attempts` 属于单个请求闭包。两个对话同时沿切换顺序重试时，各自有 `maxAttempts` 次预算，不会互相偷。
- **在途请求与手动换模型**：请求开始时记录 `selectionEpoch`；如果用户在请求结束前手动换了模型，epoch 变化，该请求的自动写回被丢弃——晚到的切换结果不能覆盖更新的用户选择。两个对话同时切换时，各自只写自己的会话。
- **后台请求**：`purpose` 非空的 session-title / 压缩请求照常参与切换和健康记录，但不写任何会话的模型选择，也不移动侧栏的「当前」标记。

因此同时开多个对话时，各自会独立落到可用线路上；若它们原本使用同一订阅，则共享同一次耗尽判定。

**「当前」在多个对话下的含义**：每个会话都有自己的当前路由（`active ?? primary`）；前台流正在消费，或最近 `LIVE_SESSION_MS`（5 分钟）内用过，就算「在用」。状态接口用 `currentSessions` 返回这些路由（最多 8 条，按最近使用排序），后台请求不计入。

- 只有一个在用路由：侧栏照旧在该服务商卡片上显示「当前」；
- 多个会话使用不同模型：不再假装只有一个「当前」，每个被使用的服务商卡片显示「使用中」，标题行/详情/设置页列出各自的路由与会话；
- 没有在用的会话：回退到全局 `current`（最近一次前台请求），与旧版一致。

`current` 字段保留最近一次前台请求，供旧界面、日志和「空闲时」提示使用；它不再独自决定多会话的标记。

## 4. 自动选择下一个模型

### 4.1 发现

`discoverRoutes()` 调用：

- `ctx.llm.listProviders()`
- 对每个 provider 调 `ctx.llm.listModels(provider.id)`

结果缓存 30 秒。枚举失败、adapter 不提供目录、或超时，退回内置的 `DEFAULT_FAILOVER_CHAIN`：

1. `opencode-go / deepseek-v4.1-flash`
2. `command-code / deepseek/deepseek-v4.1-flash`
3. `zai-coding-cn / glm-5.3-flash`
4. `zai-coding-cn / glm-5.4`

内置链只是最后兜底，正常情况下不会用到。

发现结果更新时，路由级限制、探测缓存和延迟数据里已不在目录中的路由会被删除：消失的模型不会回来，留着只会污染状态和展示。会话正在使用的 primary / active 路由保留；空目录（适配器暂时失败）不清理，避免一次故障抹掉全部状态。

### 4.2 硬过滤

自动可选线路先排除：

- **同 provider**：没必要在同一适配器内换模型；例外是主模型本身为免费模型时，同订阅的收费模型仍可作为可选线路（免费档的限流不代表收费模型不可用）；
- **同用量服务商**：例如 `zai` 与 `zai-coding-cn` 共享 GLM 配额、`minimax` 与 `minimax-cn` 共享 MiniMax 配额，必须视为同一订阅；同样的免费主模型例外适用；
- 非字符串 / 空 provider / 空 model 的脏目录项。

因此“换服务商”是真的换订阅，而不是换一个同样会 429 的模型名。

一个订阅最多贡献两条线路：一条免费模型、一条收费模型。免费模型排在前面；当免费档自身的用量限制生效时，收费模型仍在链上，可以接管同一请求。只有收费模型也失败，才会把限制归因到整个订阅。

除结构性过滤外，可选线路还会在截断到 4 条之前剔除**当前额度或钱包已不够用**的订阅（额度窗口见 §4.2.2，DeepSeek 账户钱包见 §4.2.3）；额度属于订阅，一个订阅超限就整体退出可选线路，不会用一个换名的模型占住名额。

### 4.2.1 可选白名单

插件 Config 里的 `failoverAllowedProviders` 在硬过滤之后再限定“谁能接管”：

- 空数组 = 不限制，与历史行为一致；
- 条目写**用量服务商**（`glm`、`opencode-go`、`command-code`、`kimi`、`minimax`）或该订阅下的**模型线路**（`zai`、`zai-coding-cn`、`bigmodel`、`kimi-coding`、`minimax`、`minimax-cn`）都算命中：额度与凭据按订阅计算，所以 `glm` 与 `zai-coding-cn` 是同一个订阅的两种写法，任写其一即放行同一订阅的所有线路；
- provider id 只是用户自选的路由键：插件会按固定 endpoint 把已知网关映射到对应订阅（`api.commandcode.ai` → `command-code`，`opencode.ai` → `opencode-go`，`api.z.ai` / `open.bigmodel.cn` → `glm`，DeepSeek 官方域名 → `deepseek-account`，Kimi / MiniMax 域名同理），改名不影响额度、健康、白名单、账户门控和同分优先级；endpoint 映射优先，`commandcode` 这类静态别名只在读不到 endpoint 时兜底；同一个 id 指向两个不同订阅时视为歧义，不猜，直接以 provider id 作为身份；
- 用户自己在「模型」页选中的路由不受白名单限制（否则关掉白名单反而连主路由都用不了）；插件自动切换后写回的线路仍属自动选择，不享受这个例外；
- 两个命名空间都不认识的 id 会被丢弃；全被丢弃时列表为空，退回“不限制”，避免一个拼写错误让整个功能失效；
- 归一化在 `readConfig` 和 `installFailover` 内部各做一次，两次都必须保留模型线路 id，否则白名单会在生产链路上被清空而失效（见 `test/failover-route.test.mjs` 的回归用例）。

### 4.2.2 额度感知（超额订阅不占名额）

构建切换顺序时会读一次用量快照，在截断到 4 条**之前**剔除当前额度不够用的订阅：

- 快照新鲜（默认 10 分钟）且 `proactive` 开启时，任何窗口 `status = "exceeded"` 或 `percent >= switchAtPercent`（默认 100）的订阅直接剔除，即使它某条线路的相似度排名很靠前；窗口的 `resetsAt` 已过去时视为历史读数（可能只是快照尚未刷新），不据此剔除；
- 被剔除的名额由后面的订阅补位，因此链里列出的都是“现在真能接管”的线路；
- `when-all-blocked` 余额兜底且该订阅仍有可用余额时例外（GLM 按订阅计费，永不因余额放行）；
- 快照过期时只信任“已超限且重置时间仍在未来”的窗口：这种订阅仍剔除；重置时间已过或未知则放行，避免旧读数误删已恢复的订阅。快照缺失时不做判断；此时派发阶段仍会按 R3 跳过。

状态接口展示的链还会按**当前**快照再过滤一次：请求冻结后额度才耗尽（例如 GLM 周窗口刚满）的订阅会立即从列表消失，不必等到下一次请求；但不会重排或补位，下一次请求才重新构建。

### 4.2.3 DeepSeek 账户钱包（余额不足不占名额）

DeepSeek 是充值制账户：实际模型线路是 `deepseek-official`，账户界面的 id 是 `deepseek-account`。用量注册表里没有它的订阅窗口；插件改为读取宿主可选的 `deepseekAccount` 服务（Platform 钱包 `getBalance`），缓存 60 秒，并在建链、派发选路和状态展示时同步读取缓存：

- 充值钱包与赠送钱包（`value` + `bonusWallets`，CNY 或 USD）任一余额为正 → 可用；全部可解析且小于等于 0 → 余额不足，在截断前剔除，由后面的订阅补位；
- 服务不存在、未登录、读取失败、状态不是 `ready`、余额字符串无法解析 → 视为**未知，不剔除**；读取失败保留上次结果，超过 10 分钟视为过期，避免一次网络故障永久封禁账户；
- 与 §4.2.2 一样只在 `proactive` 开启时生效（默认开启）；状态接口展示时按当前钱包再过滤一次；
- 显式 `failoverChain` 不受建链过滤，但 `proactive` 开启时派发选路与状态展示仍会跳过已知空钱包的 DeepSeek 账户线路（`deepseek-official` / `deepseek-account`）；
- 请求路径与状态轮询只触发后台刷新，钱包读取绝不阻塞请求；同一 60 秒窗口内最多读一次。

### 4.3 相似度排序

对主模型 `describeModel()`：去掉 provider 前缀、转小写、按 `-_.` 切词；`flash/mini/lite/light/turbo/fast/air/nano` 识别为快速档。

| 分数 | 条件 | 含义 |
| --- | --- | --- |
| 0 | 模型基线名完全相同 | 最接近，例如 `deepseek/deepseek-v4.1-flash` → `deepseek-v4.1-flash` |
| 10 | 同档位 + 同家族 | 速度与能力都接近 |
| 20 | 同档位 | 只是速度档一致 |
| 25 | 主模型是 fast 档，可选线路没有 fast 词 | 先保证能力，不盲目选更小的模型 |
| 30 | 同家族 | 同系列但档位不同 |
| 40 | 其他 | 最后的合法可选线路 |

排序键依次是：**同名**（去掉 provider 前缀和 `:free` 计费后缀后模型名完全相同）→ **免费**（模型 id 带 `free` 词元，例如 `:free`、`free-model`）→ 相似度分数 → 服务商优先级（`opencode-go` → `command-code` → `commandcode` → `glm` → `zai-coding-cn` → `zai` → `bigmodel` → `kimi-coding` → `minimax` → `minimax-cn`）→ 实测延迟（仅作平局排序，没有数据时不参与）→ 路由键。同名和免费都只是排序偏好，不绕过额度、健康、能力或白名单过滤。

一个订阅最多保留两条线路：排名最高的免费模型和排名最高的收费模型。比较的是该订阅下的所有模型，而不是适配器目录里的第一条，因此长目录不会把同名或同档位模型藏在后面。排序后先剔除额度或钱包不足的订阅（§4.2.2、§4.2.3），再保留最多 4 条；空出的名额由后面的订阅补位。

同名可选线路之后，主模型是 `deepseek-v4.1-flash` 时会优先找另一家的 `deepseek-v4.1-flash`；找不到就找同为 flash 档的模型；再找不到才退到同家族或其他模型。

### 4.4 能力过滤

可选线路还要满足当前请求：

- 消息里有图片 → 可选线路 `inputModalities` 必须包含 `image`；
- 请求里有中途出现的 system 消息 → 可选线路必须声明 `systemPromptUpdate: "in-history"`；否则它只读开头的 system 消息，切换后会用着旧指令继续。
- 请求里有 `tool-addition` / `tool-removal` 块（延迟加载的工具变化）→ 可选线路必须声明对应的 `toolUpdate`：`addition-only` 能读新增，只有 `in-history` 能读移除。没有声明意味着适配器要求每个请求都带完整工具列表。
- 以上两条只约束回退可选线路：主模型是 DSH 按它自己的能力组装请求的那条线路，不因元数据缺失被跳过。
- 估算 token 超过可选线路上下文窗口 → 跳过；
  估算公式：`ceil(ASCII 字符数 / 4) + 非 ASCII 字符数 + 图片数 × 1600 + 4096`；中文等 CJK 文本约每字符一个 token，只按 ASCII 的 4 字符/token 估算会低估 2–4 倍，让放不下的可选线路进入压缩阶段；
- 有效输出预留（请求的 `maxTokens`，缺省用适配器的 `defaultMaxTokens`）占满整个上下文窗口（`contextWindow - maxTokens <= 0`）→ 跳过；否则切换后会在上下文压缩时报 `leaving no message budget`，也就是 “Cannot switch to … context compaction failed” 的来源；
- `defaultMaxTokens` 是适配器在请求未给上限时采用的默认值，不是可证明的硬上限：请求显式要求更大的输出时不做过滤，因为元数据无法区分“适配器会截断”和“适配器会接受”；
- `resolveModelInfo()` 解析失败 → **主模型仍允许**（DSH 已经准备好了），回退可选线路跳过，避免盲发；
- 解析结果带 TTL 缓存：成功 5 分钟、失败 60 秒。一次瞬时解析失败不会永久禁用回退路由，过期后会重新解析；
- 元数据字段缺失 → 放行，不把“不认识”当成“不支持”。

这里只判断元数据**明确**表达的能力：`LlmModelInfo` 没有“是否支持工具调用”字段，所以不猜；`systemPromptUpdate` / `toolUpdate` 的缺失在 DSH 的类型里本身就是确定的负能力（“只读开头 / 完整列表”），不是未知。

### 4.5 每个请求冻结

`failoverStream` 在第一次 `await effectiveChain()` 后把链写入闭包，并把 `lastChain` 留给状态接口展示。后续重试只在这条链上继续，不重新发现、不重新排序。冻结时链里已经剔除了额度或钱包不足的订阅；状态接口展示时还会按**当前**快照与钱包再过滤一次（§4.2.2、§4.2.3），因此「本次自动可选线路」反映的是此刻仍可接管的线路。

显式传入非空 `failoverChain` 时使用显式链。这是测试和程序化调用用的后门；正常安装的插件 Config 只暴露 `failoverEnabled` 与 `failoverAllowedProviders`，读不到链和其他调优字段。

### 4.6 目标可用性预检与真实探测

选路分两层，便宜的检查先做：

- **零成本预检**（每个可选线路）：目录里有该 provider/model、`resolveModelInfo` 能解析、健康冷却/半开租约不挡、用量快照的窗口或余额未超限、DeepSeek 钱包不为空、图片与上下文能力满足当前请求、白名单放行。健康冷却与额度、钱包一样在建链时就剔除对应订阅，不让它占可选线路名额。
- **真实探测**（每个可选线路一次）：真正切换前，向可选线路发一次极小请求（一条 `ping` 用户消息、`maxTokens: 1`），并读到终态 finish 才算通过——只拿到第一个 chunk 不能证明线路可用。探测请求带内部标记，不会递归触发 failover；不带 sessionId，不会移动会话路由或模型选择。超时 3 秒；成功缓存 5 分钟，失败缓存 1 分钟。第一个可选线路探测失败时继续探测下一个可选线路，未通过探测的可选线路不会接管请求（同一路由每请求至多探测一次，并发探测合并）。
  - 探测成功 → 正常重放请求；
  - 探测失败 → 本次请求跳过该可选线路；只有失败码在切换集合内时才写健康并缓存为不可用。`EMPTY_RESPONSE` 和未识别的失败（例如探测请求自身的 `INVALID_REQUEST`）只影响本次请求，不缓存、不写健康，下一次请求重新判断；
  - 探测超时 / 用户取消 / 无法判断 → 视为未知，直接重放，不阻塞请求。

真实探测由插件在安装时开启；直接调用 `installFailover` 的嵌入/测试场景默认关闭（传 `probeCandidates: true` 才开启）。它证明的是“线路能应答”，不保证回答质量；缓存期内也可能已经失效。

探测刻意只是**连通性检查**，不是请求形状的检查：它永远是一条 `ping`、`maxTokens: 1`，不复制调用方的 messages、system、tools、toolHistory 或 sessionId。复制这些字段会让探测变贵，而且 `toolHistory` 引用的是真实历史里的消息 id，放进一条只有 ping 的对话里本身就不合法。请求形状与可选线路能力的匹配由 §4.4 的零成本预检负责。

## 5. 健康状态与冷却

健康键是**用量服务商**，不是模型：

```
opencode-go / command-code / glm / kimi / minimax / <自定义 usage>
```

别名表把 `zai`、`zai-coding-cn`、`bigmodel` 归到 `glm`，`kimi-coding` 归到 `kimi`，
`minimax`、`minimax-cn` 归到 `minimax`。

例外是**模型自身的用量限制**（免费档最常见）：当同订阅还有别的模型可以接管时，`RATE_LIMIT` / `QUOTA` 记在**路由级**（`provider::model`），不写订阅健康。没有可接管的模型时仍按订阅冷却；两个模型都受限时也会升级为订阅冷却。路由级限制有独立退避（上限 1 小时，尊重 `retry-after`），到期自动重试，成功后立即清除。

失败时 `noteFailure`：

1. 指数退避：`cooldownMs × 2^(strikes-1)`，上限 6 小时；
2. 瞬时错误（`RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`、`MODEL_BACKEND_ERROR`）的基础冷却取 `min(cooldownMs, 60 秒)`，仍随 `strikes` 退避，但不会因为一次 429 或 5xx 把服务商封住半小时；
3. 如果错误带 `providerRetryAfterMs`，至少等到该时间；
4. 鉴权类错误（`AUTH`、`MISSING_CREDENTIAL`、`INVALID_CREDENTIAL`、`ACCOUNT_SIGN_IN_REQUIRED`、`ACCOUNT_TOKEN_INVALID`）默认冷却 30 分钟（上限 1 小时；冷却或可选线路相关配置变更后自动解除）；
5. 空响应、上下文超限和路由不可用（`EMPTY_RESPONSE`、`CONTEXT_WINDOW_EXCEEDED`、`NO_ADAPTER`、`UNKNOWN_MODEL`）只触发本次换线路，不写健康记录；
6. 如果当前用量快照里有该服务商未来的窗口重置时间，至少等到最后一个重置点；
7. 记录 `code`、`strikes`、`message`、`lastFailureAt`；
8. 如果该路由仍在冷却窗口内，说明失败来自并发或在途请求（也可能是全部可选线路被挡后的强制重放）：不增加 `strikes`、不延长冷却（鉴权冷却也不随并发失败向后漂移），只刷新 `code` / `message` / `lastFailureAt`；但如果冷却期间出现的是鉴权失败而上一次不是，说明是新的故障原因，升级为鉴权冷却。冷却到期后的失败才算新的探测并继续退避。
9. 模型的 `RATE_LIMIT` / `QUOTA` 在同订阅还有别的模型可以接管时走路由级分支：按同一套 strike 退避写到 `routeHealth`，不写订阅健康，也不占 half-open 探测租约；同订阅的其他模型照常可用。

成功时直接删除健康记录，并同步清除持久化副本。

### 5.1 half-open 探测

冷却到期后不会一次放开所有请求：

- 第一个请求拿到 `probeUntil = now + 2min` 的探测租约；
- 租约内其他请求仍看到 `probe` 阻塞，转去其他可选线路；
- 探测成功 → 删除健康 → 恢复正常；
- 探测失败 → strike 增加，重新冷却。

路由级限制不参与 half-open：它很短（上限 1 小时），到期后直接重试，失败会重新记录；并发请求最多多发几个小请求，不值得为它再加一套租约。

### 5.2 事前与事后

**事前（proactive）**：如果有 10 分钟内的用量快照，且某个窗口 `status === "exceeded"` 或 `percent >= 100`，该服务商在请求发出前就被跳过。MCP 工具窗口不参与，因为它们不限制模型请求。provider 级别 `exceeded` 但没有窗口细节时，也按一个冷却周期阻塞。

**事后（reactive）**：没有快照、快照过期、或快照还没更新时，真正收到空尝试的 `QUOTA` 错误后切换，并写入健康。

两者共用健康与可选线路选择；事前只是让请求少撞一次墙。

### 5.3 跨重启持久化

健康记录默认只存在进程内；安装时如果拿到 profile 目录（`DSH_PROFILE_DIR` 或 `ctx.profileContext.dir`），会额外用 `<profile>/failover-health.json` 做持久化：

- 每次健康变化（失败、half-open 探测租约、恢复清空、手动重置）立即写入；先写同目录临时文件再 `rename` 原子替换，权限 0600，崩溃不会留下半截 JSON；
- 启动时在注册 `llm/stream` 监听器之前恢复，所以重启后的第一个请求就会跳过仍在冷却的服务商，而不是先撞一次墙；
- 恢复时校验 provider 非空、时间戳有限、`strikes` 为 1–10、未来时间不超过 30 天；损坏或手改的条目直接忽略，过期且不在 strike 窗口内的记录按历史丢弃；最多保留 64 条（按 `lastFailureAt` 取最新）；
- 同一 provider 的重复条目只保留最新一条；半开探测租约最多钳到 `probeTtlMs`，不会因为损坏或时钟偏移的文件把服务商钉在探测状态一周；
- 读取/写入失败只记一次 warn，绝不阻断请求路由；重置时如果本来没有记录，不创建空文件；
- 没有 profile 目录（测试、嵌入场景）时行为与之前完全一致，只有进程内冷却。
- 路由级限制与订阅健康写在同一个文件：记录带 `scope: "route"` 标记，启动时一并恢复。旧版本读到这些条目只会把它们当作未知 provider id，不影响路由。

### 5.4 同线路重试（保缓存）

切换 provider/model 会让上游的提示缓存失效，下一次请求要为整个提示重新计费。因此遇到**可重试的空失败**时，引擎先在原线路上再试一次，而不是立刻换可选线路：

- 适用错误码：`RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`、`MODEL_BACKEND_ERROR`、`EMPTY_RESPONSE`；额度、凭据、上下文超限、路由不可用不在此列（重试不会改变结果）；
- 默认重试 1 次，退避 400 ms 后翻倍；错误带 `providerRetryAfterMs` 时至少等到该时间，但超过 `retryMaxDelayMs`（默认 5 秒）就不等了，直接切换——让请求阻塞几十秒比一次切换更糟，切换时写入的健康记录仍会尊重该头部；
- 重试**不消耗** `maxAttempts` 切换预算，也不写健康记录、不更新 `attempts`、不记录切换决策；重试成功就清空健康并正常返回；
- 重试仍失败才进入原有的切换流程：写健康、把该线路加入 `tried`、选下一个可选线路；
- 重试次数由 `failoverRetrySameRoute` 控制（默认 1，上限 3），延迟由 `failoverRetryDelayMs` / `failoverRetryMaxDelayMs` 控制；这三个字段属于内部调优配置，插件 Config 不暴露；
- `failoverMaxAttempts` 为 0（关闭切换）时也不重试：这个预算表达的是「不要再自动多发请求」，重试同样是多发的请求；
- 请求被取消或插件被卸载时等待立即结束，不会把请求挂在退避上。

## 6. 决策规则

### R1：解析路由归谁

`observeResolved(state, resolved)`：

- 会话第一次请求：`primary = resolved`；
- `resolved` 等于当前 `active`：**保持 sticky**，不把 active 提升为 primary。引擎自己的选型写回带 `autoRoute` 标记并被此处跳过（R8），因此这种情况实际只出现在用户手动选择 fallback 模型时；把它提升为 primary 会让主服务商恢复后回不去；
- `resolved` 既不是 primary 也不是 active：视为用户换了模型，`primary = resolved`，清空 `active`；
- `resolved` 等于 primary：保持 primary。

自动切换的持续性和恢复不依赖请求头回放：失败路由进入健康冷却，冷却期内下一个请求在选路时被跳过；冷却到期后会先重试 primary，成功即恢复。见 R2 与 §5。

### R2：可选线路顺序

`routeSequence`：

- 如果 `resolved === active`：active 在前，primary 在后；
- 否则：primary 在前，active 在后；
- 再接自动链（或显式链）。

因此：

- 正常自动切换后，下一个 step 的 `resolved` 仍是 primary；primary 被健康冷却挡住时选路跳到 active/链上可选线路，冷却到期后自然先试 primary 并恢复；
- `resolved === active` 的 sticky 分支只在用户手动选中 fallback 路由时出现，插件不会强行抢回 primary，以免覆盖用户选择。

### R3：跳过什么

`selectCandidate` 依次跳过：

1. 本次请求已经试过的路由；
2. 能力不符（图片/上下文/元数据解析失败的回退路由）；
3. 健康冷却或探测租约；
4. 订阅窗口超限（除非是已启用且当前仍可用的余额路由）；
5. DeepSeek 账户钱包已知为空（§4.2.3）。

切换顺序在构建时就已经剔除超额或空钱包的订阅（§4.2.2、§4.2.3），所以这里第 4、5 条主要兜住显式链，以及链冻结之后才耗尽/花光的情况。

### R4：传输层循环

- 第一次尝试且路由仍等于 `resolved`：调用 `next()`，保留 DSH 原生行为；
- 切换到其他路由：复制原请求，只改 `provider/model`，打上 internal 标记，调用 `llm.stream()`；
- internal 标记阻止 failover 监听器递归处理自己的重放；
- 副本保留 messages、tools、sessionId、abort signal；
- 如果原请求带 `reasoningEffort`，而可选线路的 `resolveModelInfo().reasoning.efforts` 缺失或明确不支持它，则删掉该字段再发（元数据缺失时让适配器用默认档位，避免回退请求直接失败）；
- 副本是普通对象，不带 DSH 内部的 `markAgentLoopRequest` 身份标记；DSH 0.2.2 没有该标记的消费者，暂无影响。

### R5：什么时候绝不切换

- 已经产生可见文本、推理或工具调用；
- `ABORTED` 或调用方 signal 已取消；
- 错误码既不是额度/鉴权族，也不在可恢复的异常集合内（`RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`、`MODEL_BACKEND_ERROR`、`EMPTY_RESPONSE`、`CONTEXT_WINDOW_EXCEEDED`、`NO_ADAPTER`、`UNKNOWN_MODEL`）；`INVALID_REQUEST`、`UNSUPPORTED_*`、`ABORTED`、`UNKNOWN` 等不切换；
- 尝试预算用完（默认 3 次切换）；
- 无法确认尝试为空。

适配器没有分类的网络错误会先归一：连接/套接字类（`UND_ERR_CONNECT_TIMEOUT`、`ECONNRESET`、`ENOTFOUND` 等）记为 `TRANSPORT`，纯超时记为 `TIMEOUT`；已经明确分类的 `QUOTA` / 鉴权码不会被消息文字覆盖。

“空尝试”判断：只看本次流在失败前有没有出现过可见 chunk。引擎不读取会话事件（`attemptIsEmpty()` 仅作为旧版辅助函数保留，传输层切换不依赖它），因此“没有流、也没有可见输出”的失败会按空尝试处理。

### R6：预算

默认 `maxAttempts = 3`。预算按请求计，不按会话计。session-title 与主步骤并发时各用各的预算，不会互相消耗。同线路重试（§5.4）不占这个预算，另有独立的小上限。

### R7：余额兜底

默认 `balancePolicy = "never"`：订阅窗口用尽就切到其他订阅，不自动花钱。

内部仍保留 `when-all-blocked` 的实现：只有所有普通可选线路都不可用，才考虑余额；OpenCode GO 需要显式允许 Extra Usage，Command Code 的余额是 Extra Credits，GLM 没有现金余额兜底。该策略当前不通过设置页或插件 Config 暴露。

**余额耗尽的主动阻断（事前）**：订阅窗口模型无法表达的另一种耗尽形态是「按量付费余额花光」。用量快照里没有订阅窗口、而可消费余额为有限数值且 `<= 0` 的提供方，会在派发前直接跳过一个冷却周期（`subscriptionState` 的 balance 分支），避免把请求白送到一次注定失败的「余额不足」错误上；冷却结束后由刷新的用量快照或 half-open 探测发现充值。门控与余额兜底一致：GLM 按订阅计费、永不因余额阻断；OpenCode GO 的 console 余额只在显式允许 Extra Usage 后才参与判定。快照过期（超过 `usageMaxAgeMs`）时不做此判定。

### R8：写回会话选型

自动切换与恢复会把实际路由写回该会话的模型选型，让输入框的模型选择与真实使用的模型保持一致：

- 切换发生时（事前窗口耗尽或流内失败重试），引擎在派发请求前调用 `syncSelection(sessionId, route, effort)`，经 `agent.session.append("model/selection", …)` 写回；DSH 的选型投影立即生效：composer 的模型位实时更新，下一个 step 直接从 fallback 开始，不再浪费一次 primary 尝试；
- 主服务商恢复时写回 primary；恢复判定仍走健康冷却（R1/R2），写回只是把结果同步给用户；
- 只写前台请求（带 `purpose` 的后台请求不写回），且只在 `failoverSyncSelection`（插件 Config，默认 `true`）开启时；
- 引擎记录自己写回的事件序号；用户在「模型」页手动选择产生的 `model/selection` 事件会清除会话的 `autoRoute` 标记，该选择从此 sticky（R1），不再被自动恢复覆盖；
- 写回前会比较请求开始时的 `selectionEpoch`：请求在途期间用户手动换过模型时，这次写回直接放弃，晚到的自动切换不会覆盖更新的选择；
- 写回会触发 DSH 内建的换模型提示：下一个 step 前插入一条说明「此前的回复由 X 生成，会话继续使用 Y」；
- 写回状态随健康持久化一起落盘并在重启后恢复，重启前的自动切换不会在重启后被误当成用户手选；
- `syncSelection` 抛错只记日志，不影响请求本身；全局默认模型不受自动切换影响（不走全局保存逻辑）。

## 7. 用户体验

### 7.1 设置页

“自动切换”卡片默认显示“已开启”，并提供一个“关闭自动切换”按钮：

- 开关即时保存到插件设置（`failoverEnabled`），不需要再点页面底部的“保存”；
- 关闭后徽标变为“已关闭”，按钮变为“开启自动切换”，并显示一行说明：请求会留在「模型」页选中的模型上；
- 开关只改变切换行为，不隐藏用量；
- 只读显示当前使用的模型（一个或多个会话）和「下一个切换目标：provider/model」；没有可用线路时显示「暂无可切换线路（首次请求后自动发现）」；
- 运行中的插件版本还不支持完整状态时，提示重启 DSH；
- 有最近一次错误时显示错误信息。

只有总开关；没有链编辑器、健康列表、重置按钮、阈值、别名或冷却输入。用户不需要理解内部参数。选型写回由插件 Config 的 `failoverSyncSelection` 控制（默认开启），不占用设置页控件；开启时输入框的模型选择会跟随自动切换与恢复（见 R8）。

### 7.2 侧栏组件

服务商在标题右侧显示蓝色徽标，所在卡片的上边框同步高亮；自动切换后徽标跟着移动到新的服务商。只有一个会话在用时徽标是「当前」；多个会话使用不同模型时，每个被使用的卡片显示「使用中」，不再只标其中一个。

- 标记来自 `failover.currentSessions`：每个在用的会话（前台流进行中，或 5 分钟内用过）的最新路由；没有在用的会话时回退到 `failover.current`（最近一次前台请求的 provider/model/usage）；
- 带 `purpose` 的后台请求（`session-title`、压缩摘要等）不会让标记跳动，也不会让一个会话看起来在用；agent loop 自身的请求（含子代理）没有 `purpose`，会作为独立会话计入；
- 组件可见时先按 5 秒节奏读取 `/provider-usage/failover` 的轻量状态（切换后约 5 秒跟随），路由稳定后自动退避到 15/30/60 秒；切回标签页时立刻补读一次并恢复 5 秒节奏；
- 这个轮询只读内存状态，不重新请求服务商的用量接口；
- 标题行在「服务商用量」右侧只显示一行自动切换状态：「当前：服务商/模型 · 下一个：服务商/模型」；多个会话在用不同模型时列出每个模型；没有可用线路时显示「暂无可切换线路」，快照不完整时显示「首个请求后确定」，窄侧栏下截断；
- 鼠标悬停或键盘聚焦时立即弹出同样的一句话：目标模型，以及它与别的服务商共用配额时的说明；点击可固定，Esc 或点击外部关闭；
- 不再显示内部排序、健康状态、备用路由会话数量或最近决策。

数据也随 `/provider-usage/usage` 的 `failover` 字段下发，供其他界面复用。

### 7.3 命令

```text
/provider-usage failover
/provider-usage failover reset
```

第一条输出启用状态、余额策略、当前使用的模型和下一个切换目标；首次请求前显示“暂无可用线路（首次请求后确定）”。第二条只清健康、探测缓存、最近决策和最近错误，不清会话的 primary/active。

### 7.4 HTTP

`GET /provider-usage/failover`：

```json
{
  "ok": true,
  "available": true,
  "status": {
    "enabled": true,
    "auto": true,
    "next": { "provider": "command-code", "model": "deepseek/deepseek-v4.1-flash", "usage": "command-code" },
    "balancePolicy": "never",
    "current": {
      "provider": "command-code",
      "model": "deepseek/deepseek-v4.1-flash",
      "usage": "command-code",
      "at": "2026-12-03T14:00:00.000Z"
    },
    "currentSessions": [
      {
        "sessionId": "s-1",
        "provider": "command-code",
        "model": "deepseek/deepseek-v4.1-flash",
        "usage": "command-code",
        "running": true,
        "at": "2026-12-03T14:00:00.000Z"
      }
    ],
    "lastError": null
  }
}
```

`next` 是界面和命令唯一展示的切换信息；其余内部字段仅为兼容旧客户端保留。

`POST /provider-usage/failover` 只接受：

```json
{ "action": "reset" }
{ "action": "refresh" }
```

不再接受修改链、阈值或别名。总开关走 `POST /provider-usage/settings` 的 `{ patch: { failoverEnabled } }`，与插件设置共用同一个 revision；白名单是配置文件里的 `failoverAllowedProviders` 字段，不经这个接口。

## 8. 边界情况

| 情况 | 行为 |
| --- | --- |
| 已经输出部分文本后遇到额度错误 | 不切换，原样返回错误；避免用户看到两份开头 |
| 已经产生工具调用 | 视为非空，不切换 |
| 用户取消 / signal aborted | 不切换，不记健康 |
| `CONTEXT_WINDOW_EXCEEDED` | 空尝试时切换到上下文更大的可选线路（能力过滤先跳过窗口不足的可选线路），不写健康；所有可选线路都放不下时返回最后一个失败 |
| `RATE_LIMIT` / 5xx / `TIMEOUT` / `TRANSPORT` / `MODEL_BACKEND_ERROR` | 空尝试时先同线路重试（默认 1 次），仍失败才切换；切换后的健康只冷却 60 秒（`retry-after` 更长时按它），不按额度冷却 |
| 空响应 `EMPTY_RESPONSE` | 空尝试时先同线路重试（默认 1 次），仍失败才换线路；不写健康，避免把模型质量问题误判成服务商故障 |
| `NO_ADAPTER` / `UNKNOWN_MODEL` | 空尝试时换下一条线路并继续可选线路；不写健康 |
| 可选线路探测失败 | 本次请求跳过并继续探测下一个可选线路；只有失败码在切换集合内时才写健康并缓存。`EMPTY_RESPONSE`、未识别的失败不缓存、不写健康 |
| 可选线路探测超时 / 用户取消 / 流未到 finish 就结束 | 视为未知（不等于通过），直接重放，不阻塞请求 |
| 探测缓存 | 成功 5 分钟、失败 1 分钟；同路由的并发探测合并为一次，同一路由每请求至多探测一次 |
| 切换目标的上下文窗口被输出预留占满 | 预检直接跳过（`contextWindow - maxTokens <= 0`），不会触发 compaction 失败；所有可选线路都如此时留在原模型 |
| 流在 finish 前结束 | 合成为 `TRANSPORT` 失败；空尝试时切换，并按瞬时错误冷却 |
| 未分类的连接超时 / 网络错误 | 归一为 `TRANSPORT`（纯超时为 `TIMEOUT`），空尝试时切换并按瞬时错误冷却 |
| 模型后端暂不可用 `model_backend_error` | 网关回答“The model is temporarily unavailable”；空尝试时按瞬时错误处理：切换可选线路并冷却 60 秒，没有可选线路时把原错误返回给用户 |
| 流内凭证失败（`AUTH` / `MISSING_CREDENTIAL` 等） | 空尝试时切换并冷却 30 分钟（上限 1 小时）；已有可见输出时不切换，只记健康。`prepareCall` 阶段的异常不会发出 `agent/request-error`，也不在本插件的兜底范围内 |
| 第一方账号余额耗尽（`ACCOUNT_QUOTA`） | 默认切换码内：空尝试时切换到下一个可选线路并记录健康（键即该提供方 id），后续请求不再重复撞墙；没有可用可选线路时错误原样浮现，但失败仍被记录，可选线路恢复后第一个请求直接绕开耗尽的账号；该记录随健康持久化跨重启生效 |
| 图片请求 | 无 image 模态的可选线路被跳过；未知模态放行 |
| 超长上下文 | 上下文窗口不足的可选线路被跳过；未知窗口放行 |
| 所有可选线路都不可用 | 返回最后一个真实失败，不伪造成功 |
| 两个可选线路分数相同 | 按服务商优先级和路由键稳定排序 |
| 目录枚举失败 | 使用内置 4 条兜底链 |
| 元数据解析失败 | 主模型允许，回退可选线路跳过 |
| 多会话并发 | 健康全局共享，路由状态按 sessionId 隔离 |
| session-title 并发 | 请求级 tried/attempts，互不偷预算 |
| 插件重载/进程重启 | 健康状态持久化到 profile 的 `failover-health.json` 并在启动时恢复；文件缺失/损坏/写入失败时按 fail-open 处理，退化为进程内冷却 |
| 快照余额耗尽（无订阅窗口、可消费余额 <= 0） | 事前跳过该提供方一个冷却周期（R7）；有订阅窗口时窗口治理优先，GLM 永不因此阻断，OpenCode GO 需 Extra Usage 同意，快照过期不判定 |
| 健康记录很多 | 会话状态 LRU 上限 500；健康按服务商数量自然有限，恢复时最多 64 条 |

## 9. 可观测性

`getStatus()` 返回：

- `enabled`：当前是否启用；
- `auto`：是否使用自动链（当前恒为 true，显式链仅测试）；
- `next`：下一个切换目标（`provider` / `model` / `usage`），界面和命令唯一展示的切换信息；没有可用线路时为 `null`；
- `chain`：最近一次请求冻结的链；首次请求前为空；
- `balancePolicy`：当前余额策略，正常为 `never`；
- `current`：最近一次前台请求使用的 `provider/model/usage/at`，首次请求前为 `null`；
- `currentSessions`：正在使用（前台流进行中，或 5 分钟内用过）的会话路由数组，每项为 `sessionId` / `provider` / `model` / `usage` / `running` / `at`，按最近使用排序、最多 8 条；后台请求不计入；
- `health`：每个用量服务商的冷却/探测状态；
- `routeHealth`：模型的**路由级**限制（免费档最常见；`provider` / `model` / `usage` / `code` / `strikes` / `blockedUntil` / `blocked` / `lastFailureAt` / `message`），不影响同订阅的收费模型；
- `persistence`：健康持久化状态（`enabled` / `restored` / `restoredAt` / `savedAt`，时间均为 ISO 字符串或 `null`）；
- `active`：所有有路由状态的会话（`sessionId` / `primary` / `active` / `reason` / `attempts`）；
- `lastDecision`：最近一次切换（from/to/reason/balance/at）；
- `lastError`：最近一次内部错误（枚举、刷新等）。

除 `next`、`current` 与 `currentSessions` 外，其余字段供引擎和诊断使用，界面不再展示。

日志只记录内部错误和刷新失败，不打印请求内容、凭证或完整消息。

## 10. 测试与验收

### 10.1 单元/集成测试

`node test/run.mjs`：**758 个用例**（本批新增 17 个：同线路重试成功不切换、重试耗尽后切换并记健康、额度/凭据不重试、`retry-after` 超上限直接切换、空响应也会重试、零切换预算不加试、重试与半开租约、可见失败归因到真正失败的线路、主线路终态错误、后台请求不写会话状态、无可选线路成功后的恢复、探测租约不误判订阅、白名单下同步线路不放行、余额线路仍受账户门控且不重复派发、别名为小写身份、CJK 上下文估算、慢速元数据按完成时间缓存、持久化重复记录/探测租约钳位/错误码大小写；此前的用例包括选型写回 `test/failover-sync.test.mjs` 11 个，DeepSeek 账户钱包 `test/deepseek-account.test.mjs` 5 个，Kimi Code 与 MiniMax 的 `test/providers-kimi.test.mjs` 22 个、`test/providers-minimax.test.mjs` 23 个以及宿主路由、两端界面与切换引擎里对应的用例，还有各生成文件的「是否最新」校验、同订阅取最佳模型、同名与免费排序以及瞬时错误/空响应/上下文超限切换的回归用例）。

覆盖：

- 零配置默认值：enabled true、chain 空、maxAttempts 3；
- `describeModel` / `autoChainFor`：完全同名优先、同档位、同家族、排除同服务商和同用量别名、上限 4；
- 事前窗口耗尽：请求发出前换可选线路；
- 空 `QUOTA`：沿显式链 p2 → p3，每条只试一次；
- 瞬时失败：先在同线路重试一次，成功则不切换、不写健康、不占切换预算；重试耗尽才切换并记健康；`QUOTA` / `AUTH` 不重试；`retry-after` 超过上限时不等待直接切换；`EMPTY_RESPONSE` 同样重试；
- 可见文本 / aborted / `INVALID_REQUEST` / 未知码：不切换；
- 预算 1：p2 失败后停，返回 p2 的真实错误；
- 冷却 0：恢复 primary 并清 active；
- synthetic：`resolved === active`（用户手选 fallback）走 `next()`，不重复派发；
- 第三条路由：重置 primary/active；
- 自动发现：从目录选出另一服务商的近似模型；
- 额度感知可选线路：周窗口超额的订阅不占名额、由后续订阅补位；冻结后才超额会立即从展示链消失；快照过期时只剔除“已超限且重置未到”的订阅，重置已过或未知则放行；退回非 proactive 时不做该判断；`when-all-blocked` 且余额可用时保留；
- DeepSeek 账户钱包：空钱包不进入自动链、不派发、不展示；正余额/赠送余额/未知状态不误删；读取失败保留旧结果、10 分钟过期、60 秒节流、强制刷新与 `clear()`；显式链在选路时仍跳过；
- 图片/上下文：跳过不满足的可选线路；
- `resolveModelInfo` 返回 null：回退可选线路跳过；
- 余额策略：默认 never，显式 when-all-blocked 才启用；
- half-open：并发请求只有一个拿探测租约；
- 当前服务商：前台请求切换后更新，带 `purpose` 的后台请求不改变标记；
- 侧栏徽标：只标记当前服务商，状态轮询能跟随自动切换；
- 设置页：总开关 + 只读显示当前使用，没有链编辑器；关闭后不发切换请求；
- 健康持久化：store 原子读写与无残留临时文件、损坏/缺失/写入失败、恢复校验与 64 条上限、重启后跳过阻断路由、成功与重置清空、空表重置不写文件、HTTP 路由写入/恢复 profile；
- 选型写回（`test/failover-sync.test.mjs`）：切换/恢复写回 `model/selection`、自家事件回放不清 `autoRoute`、手选同路由 sticky、手选其他模型重置 primary、带 `purpose` 的后台请求不写回、`failoverSyncSelection:false` 关闭、`syncSelection` 抛错不损坏请求、无 `agents` 服务安全跳过、写回落盘与重启恢复、dispose 解绑 session/event 监听；
- 多对话并发（`test/failover-concurrent.test.mjs`）：两个会话并发切换只写各自的选型；不同主线路的会话同时切换互不覆盖 primary；一个会话发现的额度阻断被另一个会话的下一次请求跳过（但 primary 保留，冷却后各自恢复）；一个会话手选模型不清除另一个会话的 `autoRoute`；请求在途时的手选不被晚到的切换覆盖；并发会话各有独立重试预算；后台请求不移动另一个会话的「当前」标记；状态里的 `currentSessions` 同时列出每个在用会话的路由（流进行中标记 `running`）、后台请求不出现、空闲超过 5 分钟自动退出、最多保留最近 8 条。

### 10.1.1 2026-12 补充的边界/健康测试

在原有 272 个用例之上新增两个独立套件（共 69 个用例，均登记进 `test/run.mjs`），加上 §10.1.3 的持久化套件 17 个与 1 个客户端服务商图标用例，该批之后总计 359 个；当前完整套件为 758 个（后续新增健康持久化、并发隔离、当前路由、桌面构建/面板用例、Kimi Code / MiniMax、真实探测、同线路重试与设计复审修复覆盖）：

- `test/failover-edge-{chain,health,stream}.test.mjs`（72 个：chain 41 / health 20 / stream 11）：阈值钳位与脏配置回退；99/100 阈值与 MCP 窗口排除；provider 级 `exceeded`、过期快照、无 `at` 快照；`ACCOUNT_QUOTA` / 自定义 `onCodes` / 未知码；真实鉴权族（`AUTH`、`MISSING_CREDENTIAL`、`ACCOUNT_SIGN_IN_REQUIRED`、`ACCOUNT_TOKEN_INVALID`）的默认切换、30 分钟冷却（上限 1 小时）与可见输出保护；`next()` 与 `llm.stream()` 同步抛错；预算用尽仍记录最后一条失败；零预算；每请求重置 `attempts` 且 sticky replay 不覆盖 `reason`；synthetic 的 `resolved === active` 不产生新决策；不可见 chunk 的缓冲与丢弃顺序；可见失败后保留输出并截断健康消息；aborted / 无 finish；无 sessionId 不粘；internal / 畸形请求透传；重放请求的副本、abort signal、推理档位删除；链冻结；发现缓存 30 秒、单 provider 模型列表失败跳过、对象 id；默认兜底链；usage alias；余额路由的选择、逐请求复验、GLM / OpenCode GO 排除与金额合法性、QUOTA 可绕过而凭证不可；刷新节流与错误记录；坏配置读取器；当前标记的 usage alias 与后台请求隔离；显式链顺序与主路由去重；热更新开关；`agent/request-error` 不会把 fallback 终态失败记到 primary 名下，且下游监听器抛错时健康仍写入；模型元数据正/负缓存 TTL 与过期重试；无可选线路时强制透传流的成功清健康、失败归因；每个可选线路在接管前都要通过真实探测（读到 finish 才算通过，失败后继续探测下一个，全部失败时不派发未测试线路）。
- `test/failover-health-{backoff,state}.test.mjs`（27 个：backoff 15 / state 12）：指数退避与 6 小时封顶、`strikeResetMs` 重置、鉴权冷却取最大、快照重置时间延长；半开探测的租约、并发单放行、失败加倍、成功清零、TTL 过期重领；`agent/request-error` 的 retry/abort/无 provider/禁用/2 秒去重；`resetHealth` 保留 active；`refresh()` 透传；`dispose` 解绑、会话销毁清理、500 会话 LRU 淘汰；冷却窗口内并发失败（含 `agent/request-error`）不叠加 `strikes`，鉴权冷却不因并发失败漂移、额度冷却期间出现鉴权失败则升级；`getStatus()` 形状与 ISO 时间。

这次补充测试顺带修掉五个引擎缺陷（`lib/failover.js`）：

1. 预算用尽时最后一条失败没有写入健康，下一次请求还会再撞一次；现在先记录健康再判断是否继续；
2. sticky 请求会把 `reason` 覆盖成 `proactive`/`balance`，看起来像刚刚切换过；现在只有真正产生新决策时才更新；
3. 会话的 `attempts` 只在重试时写入，下一次请求的状态会沿用上一次的计数；现在每个请求开始时归零；
4. 默认切换码漏掉真实鉴权失败码：DSH 把 HTTP 401/403 映射为 `AUTH`，无 key 映射为 `MISSING_CREDENTIAL`，第一方账号是 `ACCOUNT_SIGN_IN_REQUIRED` / `ACCOUNT_TOKEN_INVALID`，而旧默认只认几乎不会出现的 `INVALID_CREDENTIAL`，导致主 key 失效时零配置切换完全不生效；现在鉴权族全部默认切换并共享 30 分钟冷却（上限 1 小时）；
5. `agent/request-error` 的事件只带选中的 provider（通常是 primary），fallback 终态失败可能被重复记到 primary 名下；现在流包装器把实际失败路由记在会话状态里，监听器跳过已记录的失败，并把 `next()` 放进 try，下游抛错也不丢健康记录。

### 10.1.2 2026-12 优化

在补齐测试之后又做了一轮实现优化（`lib/failover.js`），每项都有对应测试：

1. 模型元数据 TTL 缓存：成功 5 分钟、失败 60 秒，过期重新解析；一次瞬时 `resolveModelInfo()` 失败不再永久禁用回退路由；
2. 会话状态 LRU：命中会话时刷新顺序，500 条上限淘汰最久未用，而不是最早创建；
3. 冷却窗口内失败合并：并发/在途请求的重复失败不叠加 `strikes`、不延长冷却（鉴权冷却不漂移）；额度冷却期间发现鉴权失败则升级为鉴权冷却；
4. 无可选线路时观察强制透传流：成功清除陈旧健康，失败按实际路由归因，不再依赖 `agent/request-error` 的选中 provider；
5. 去掉可选线路元数据的重复预取，删除已不再使用的会话级 `tried` 字段。

### 10.1.3 2026-12 完善：健康状态跨重启持久化

新增 `lib/failover-health-store.js` 与 `test/failover-persistence.test.mjs`（17 个用例）：

- store：无 profile 目录返回 `null`；写入后 roundtrip、原子替换不留临时文件；文件缺失/损坏/结构非法时返回空且只 warn 一次；写入失败被吞掉；
- 引擎：失败立即落盘（strikes、冷却、code、message）；重启恢复后直接跳过阻断路由；过期、非法、超 30 天未来时间的记录被丢弃；strike 窗口内记录保留且下一次失败继续升级；half-open 成功与手动重置清空持久化；store 抛错不影响路由；`status.persistence` 字段形状；恢复上限 64 条保留最新；恢复的探测租约让路由保持跳过；空表重置不写文件；
- 装配：真实 `apply()` 后 HTTP `GET /provider-usage/failover` 能看到恢复计数，`POST {action:"reset"}` 清空 profile 文件；测试套件把 `DSH_PROFILE_DIR` 重定向到临时目录，避免写入真实 profile。

### 10.1.4 2026-12 余额不足：第一方 ACCOUNT_QUOTA 与快照余额

新增 `test/failover-balance.test.mjs`（8 个用例，已登记进 `test/run.mjs`），对应两条链路：

- 事后（反应式）：`ACCOUNT_QUOTA` 本就在默认切换码内，第一方账号（无用量映射、健康键即提供方 id）空尝试时切换并在健康里记住；没有可用可选线路时错误原样浮现，但失败仍被记录，可选线路恢复后的第一个请求直接绕开耗尽的账号（用白名单构造「无可选线路」，避免空链触发自动发现的默认兜底链）；该记录随健康持久化跨重启生效；
- 事前（主动）：用量快照无订阅窗口且可消费余额为有限数值 `<= 0` 的提供方在派发前跳过一个冷却周期；对照用例覆盖余额为正（放行）、有订阅窗口（窗口治理优先）、GLM 永不余额阻断、OpenCode GO 需 `failoverOpencodeExtraUsage` 同意、快照过期不判定。

### 10.1.5 2026-12 完善：切换顺序中的模型必须通过真实测试

真实探测此前是「每个请求最多一次」：第一个可选线路探测失败后，下一个可选线路会未经测试直接接管。现在改为**每个可选线路在接管前都要通过一次真实探测**（`test/failover-edge-chain.test.mjs`，chain 套件 41 个用例）：

- 探测必须读到终态 finish 才算通过：只收到第一个 chunk（哪怕是文本增量）不足以证明线路可用；流未到 finish 就结束视为未知，不缓存、不写健康、不阻塞请求；
- 探测失败后继续探测下一个可选线路；全部可选线路都失败时不派发任何未测试线路，请求以最后一个真实失败结束；
- 同一路由每请求至多探测一次，并发请求共享同一个在途探测；成功缓存 5 分钟、失败缓存 1 分钟；
- 探测失败的可选线路同时从普通与余额两条选路中剔除，避免选路的第二遍把同一未测试线路递回来；
- `resetHealth` 与「凭据修复后解除鉴权冷却」都会清空探测缓存，旧的否定结论不会继续跳过线路。

### 10.1.6 2026-12 完善：模型级限额、能力形状与后台重试

这一段把“切过去才发现不行”的几类场景补齐：

- **模型级限额**：`RATE_LIMIT` / `QUOTA` 不再一律记到订阅。只要本次请求的链里还有同订阅的其他模型可以接管，就写路由级 `routeHealth`（`provider::model`），按 strike 退避、上限 1 小时、尊重 `retry-after`；没有可接管模型或第二个模型也受限时，仍升级为订阅冷却。路由级限制与订阅健康同文件持久化（`scope: "route"`），重启后继续生效。
- **自动可选线路的免费 + 收费配对**：一个订阅最多贡献一条免费和一条收费线路；排序时先看是否同名，再看是否免费；主模型本身是免费模型时，同订阅的收费模型也允许进入可选线路。免费档限流时收费同门模型可以在同一请求里接管。
- **能力形状过滤**：请求里有中途 system 消息或 `tool-addition` / `tool-removal` 块时，只选声明了 `systemPromptUpdate: "in-history"` / 对应 `toolUpdate` 的可选线路；这类元数据缺失在 DSH 类型里是确定的负能力，不是未知。
- **后台请求可安全重放**：`purpose` 非空的请求（会话标题、压缩）先把整个响应缓冲起来，失败时丢弃并换可选线路；前台请求保持“已显示的输出不丢弃、不再切换”。
- **目录变化清理**：发现结果更新时，路由级限制、探测缓存和延迟数据中已不在目录里的路由会被删除；会话正在用的 primary / active 路由和空目录不受影响。
- **延迟平局排序**：成功请求的 EWMA 延迟只在同名标记、免费标记、相似度、服务商优先级全部相同时才参与排序；没有数据时完全不影响顺序。
- **探测的定位**：仍然只做连通性检查（`ping` + `maxTokens: 1`，不复制调用方的 messages / system / tools / toolHistory / sessionId）；请求形状匹配由零成本预检负责，测试断言探测请求不携带这些字段。

新增用例：chain 套件 4 个（能力形状、模型级限额升级、后台重试、目录清理）、`failover.test.mjs` 1 个（延迟平局）、`failover-persistence.test.mjs` 1 个（路由级限制跨重启）。

### 10.2 零配置 E2E

环境：`/tmp/dsh-failover-e2e`，DSH 0.2.2-rc.5，profile `e2e`，假适配器 `e2e-fake-llm`。

- `fake-primary/model-a` 固定抛 `QUOTA`；
- `fake-backup/model-a`、`fake-backup/model-b` 返回 `FAILOVER_OK provider=... model=...`；
- profile 中**没有任何 failover 配置**，只禁用真实服务商和更新检查。

命令：

```bash
DSH_HOME=/tmp/dsh-failover-e2e \
DSH_E2E_LOG=/tmp/dsh-failover-e2e/requests.jsonl \
dsh --profile e2e headless --json 'Say only the marker from the active model.'
```

结果：

- 请求日志先出现 `fake-primary/model-a`（主请求和 session-title），随后自动切到 `fake-backup/model-a`；
- 最终文本 `FAILOVER_OK provider=fake-backup model=model-a`；
- turn 状态 `{"kind":"completed"}`；
- 自动发现链为 `[fake-backup/model-a, fake-backup/model-b]`，因为 fake-primary 与 fake-backup 是两个独立 provider，且 model-a 同名优先。

这证明：不配置切换顺序、不写 provider/model 列表，也能自动切换。

### 10.2.1 2026-12 多场景 E2E 矩阵

独立夹具：`/tmp/dsh-failover-matrix`（独立 HOME、端口 18120+、假 adapter 三供应商），复跑：

```bash
cd /tmp/dsh-failover-matrix && node run-matrix.mjs
SCENARIOS=s1,s4 node run-matrix.mjs   # 子集
```

13 个场景全部通过，机器结果在 `results/summary.json`，完整报告 `REPORT.md`：

| 场景 | 结果 |
| --- | --- |
| s1 前台 `QUOTA` | primary → backup（重放），`E2E_OK`，decision=quota，health 记录 |
| s2 连续两次失败 | primary → backup → tertiary，沿冻结链继续 |
| s3 `INVALID_CREDENTIAL` | primary → backup，decision reason=auth |
| s4 `RATE_LIMIT`（当时不在 onCodes） | 不切换，原样返回错误，health 为空；当前版本已默认切换，并按瞬时错误冷却 60 秒 |
| s5 已输出可见文本后 `QUOTA` | 不切换，0 个 backup 请求；headless 最终 text 为空与 failover 关闭时一致（app 行为） |
| s6 `failoverEnabled:false` | 只请求 primary，状态 enabled=false、chain/health/active 为空 |
| s7 仅 session-title 撞额度 | 标题请求切到 backup；前台 primary 成功；`current` 不被后台请求移动 |
| s8 同 session 两次 resume | 两个进程都先重试 primary 再切换；该轮 E2E 运行时健康尚未持久化（现已支持，见 §5.3） |
| s9 混合失败 | primary `QUOTA` → backup `INVALID_CREDENTIAL` → tertiary 成功，两条健康都记录 |
| s10 全部失败 | 恰好 3 次尝试（maxAttempts=3），不重复，返回最后一个 `QUOTA` |
| s11 `ACCOUNT_QUOTA` | primary → backup，decision reason=quota |
| s12 failover 关闭 + s5 脚本对照 | 只请求 primary，行为与 s5 相同，证明 s5 不是插件导致的输出丢失 |
| s13 真实鉴权码 `AUTH`（HTTP 401） | 默认配置下 primary → backup，decision reason=auth，health 记录 `AUTH` 并 blocked（验证鉴权族默认切换） |

2026-12 修复后已用同一夹具复跑：13/13 通过，证据在 `rerun2.log` 与 `results/s13/`。

已知观察（非功能性 bug）：

- 主请求与 session-title 并发撞同一额度时，冷却窗口内的第二个失败不再叠加 `strikes`（2026-12 优化），冷却不会因并发翻倍；
- 健康状态现在持久化到 profile（§5.3），重启后仍在冷却的服务商会被跳过；只有 profile 不可用时才退化为先重试 primary。上表 E2E 矩阵是在持久化之前跑的；
- 可见文本在 headless 最终输出中丢失是 app 层行为，与 failover 无关。

### 10.3 更新插件后需要重启 DSH

插件由 host 半和 client 半组成。`lib/index.js` 的路由和 `llm/stream` 监听器属于 host 半，页面刷新不会重新加载；只有 client 半会随页面刷新更新。

如果更新后出现以下任一现象，说明仍在运行旧 host：

- 设置页显示 `cannot get property "llm" without inject`，或 `GET /provider-usage/failover` 返回 500；
- `/provider-usage/settings` 仍返回旧的 16 个 `failover*` 字段；
- 自动切换卡片只有开关和「下一个切换目标」，没有内部排序和健康信息。

处理方式：**完全退出 DSH 再重新打开**（不是刷新页面，也不是只重开窗口）。新 client 对旧 host 有降级：会优先读取 `usage.failover`，显示“运行中的插件版本还不支持完整状态”，而不是内部 `inject` 错误，也不会把不完整快照误报成“运行时未启用”；下一个切换目标要等 host 更新后才会出现。

## 11. 已知限制

1. **模型质量无法自动判断。**  
   当前只看名字相似度和 provider 优先级，不知道哪个模型在代码、长文、工具调用上更强。同名/同档位是保守代理，不是质量保证。

2. **同服务商内换模型通常不解决额度。**  
   健康键按订阅，自动链也排除同订阅；这是有意的，避免“看起来切了但还撞同一个窗口”。唯一的例外是模型自身的用量限制（同订阅还有别的模型可接管时）：它按路由记录，同订阅的收费模型仍可接管；如果收费模型也撞额度，仍会回到订阅级冷却。用量快照是订阅级的：如果服务商把免费档的限制记进了订阅窗口，事前额度判断仍会挡住整个订阅，这种限制无法从快照里区分。免费模型按模型 id 的 `free` 词元识别（与排序同一规则），id 不含该词元的免费档不会被特殊处理。

3. **自动切换写回会话选型，但全局默认模型不动。**  
   切换/恢复会写回该会话的 `model/selection`（见 R8），输入框与下一个 step 随之更新；引擎不调用全局默认模型的保存逻辑，「模型」页的默认选型不受自动切换影响。切换的持续性仍靠健康冷却：冷却期内跳过失败路由，冷却到期先试 primary。手动重置健康会立即重试 primary；进程重启会恢复持久化健康与写回状态，文件不可用时才退化为立即重试 primary，再按需切换。

4. **用户手选与自动写回靠事件序号区分。**  
   引擎记录自己写回的事件序号（每会话上限 8 条，FIFO 淘汰）；来源不明的 `model/selection` 事件一律视为用户手选并清除 `autoRoute`，从此 sticky（不提升为 primary），以尊重用户选择。fork 出的会话继承事件历史但 failover 状态独立，`autoRoute` 不跨会话生效。

5. **多会话下没有唯一的「当前」。**
   多个会话可能同时使用不同模型，因此侧栏在多于一个在用路由时给每个被使用的服务商标「使用中」；只有单个会话在用时才显示「当前」。每个会话的路由看 `currentSessions`；全局 `current` 只表示最近一次前台请求。下一个切换目标由 `next` 单独给出。

6. **余额兜底默认关闭。**  
   不自动花钱；没有成本排序，也没有价格表。

7. **工具能力无法过滤。**  
   `LlmModelInfo` 没有 tools 字段；如果可选线路不支持某工具，只能在实际调用时失败。

8. **凭证失败在流内才可见。**  
   `prepareCall` 阶段的异常不会发出 `agent/request-error`，插件无法在流建立前切换；真实凭证失败发生在适配器流内，会以 `AUTH` / `MISSING_CREDENTIAL` 等 finish 失败到达，空尝试时可在同一请求内切换。

9. **AI 评分 / AI 裁判 / bandit 未实现。**  
   设计见 [内部选路与可选的 AI 判断](failover-selection.md)；当前版本不调用任何 judge 模型。

10. **`agent/request-error` 只带选中的 provider。**  
   该事件由 agent loop 在终态 finish 后发出，`payload.provider` 是 step 选型（通常是 primary），不是实际失败路由；插件用会话内的最近终态失败记录做去重，避免把 fallback 的失败记到 primary 名下。

11. **探测只能证明线路能应答。**  
    每个可选线路在接管前都会探测一次（同一路由每请求至多一次）、超时 3 秒，成功缓存 5 分钟、失败缓存 1 分钟；它不判断回答质量，也覆盖不了缓存期内才失效的线路。探测本身也是一次极小请求，会计入该订阅的调用。

12. **重置卡自动使用在启动后的前五分钟只看 UI 已读到的库存。**  
    独立调度在启动后 5 分钟内不发请求，期间只采用侧栏/面板轮询已经读到的重置卡库存；如果 DSH 刚重启、又没有打开的界面，恰好在这 5 分钟内过期的卡仍会丢失。保持界面打开（或有其他轮询）即可避免。

## 12. 验收清单

- [x] 默认开启，设置页可手工关闭；插件 Config 暴露 `failoverEnabled`、`failoverAllowedProviders` 与 `failoverSyncSelection`；
- [x] 自动枚举 provider/model，30 秒缓存，失败回退内置链；
- [x] 排除同 provider / 同用量服务商（主模型为免费模型时，同订阅收费模型例外）；
- [x] 模型级限额（免费档最常见）在还有同订阅模型可接管时只阻断该路由：收费同门模型仍可用；额度恢复后免费模型重新优先（在重新选路时生效：新对话，或当前线路失败/主服务商恢复后；同一对话会沿用已切换的备用线路，避免来回抖动）；
- [x] 可选线路可用性预检：目录、元数据、健康、额度、钱包、能力；切换前每个可选线路都必须通过真实探测（读到 finish，3 秒超时，结果缓存）；
- [x] 同名 > 同档位 > 同家族排序，最多 4 条；
- [x] 图片/上下文能力过滤，未知放行；
- [x] 每个请求冻结可选线路，不重复排序；
- [x] 事后空尝试 `QUOTA` / 鉴权族 / 限流 / 5xx / 超时 / 断流 / 空响应 / 上下文超限切换；
- [x] 可见输出 / aborted / 请求形状错误（`INVALID_REQUEST`、`UNSUPPORTED_*`）不切换；
- [x] 健康冷却、指数退避、half-open 探测、成功清零；
- [x] 请求级预算，session-title 并发不互偷；
- [x] 当前服务商徽标跟随前台自动切换，带 `purpose` 的后台请求不改变标记；
- [x] 设置页总开关 + 只读状态，无链编辑器；关闭后保持原模型；
- [x] 状态路由、命令、重置健康；
- [x] 模型元数据 TTL 缓存、会话状态 LRU、冷却窗口内并发失败合并；
- [x] 健康状态持久化：profile 原子写、启动恢复校验、64 条上限、读写失败不影响路由；
- [x] 自动切换写回会话选型：输入框模型跟随实际路由，手选优先，`failoverSyncSelection` 可关闭；
- [x] 多对话并发：路由与选型按会话隔离，健康按订阅共享，在途手选不会被晚到的切换覆盖；多会话使用不同模型时标记改为「使用中」并列出各自路由；
- [x] 758 个用例通过（含边界、健康状态、持久化、选型写回、多对话并发、按会话当前路由、DeepSeek 账户钱包、桌面构建与面板用例、Kimi Code 与 MiniMax、同线路重试与设计复审修复）；
- [x] 零配置 E2E 通过；
- [ ] 真实订阅 profile 的破坏性验收（需要真实撞额度，未做）。

## 13. 相关文档

- [内部选路与可选的 AI 判断](failover-selection.md)
- [插件 README](../README.zh.md)
