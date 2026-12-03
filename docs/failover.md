# 订阅额度用尽后自动切换（零设置）

> 状态：**已实现；默认开启；可在设置页手工关闭；不需要用户配置**  
> 代码：[lib/failover.js](../lib/failover.js)、[lib/index.js](../lib/index.js)、[lib/client.js](../lib/client.js)  
> 适用：`dsh-multi-provider-usage` 0.9.x / DSH 0.2.x（peer `@deepseek-ai/dsh >= 0.1.7-rc.1`）  
> 范围：只改本插件，不改 DSH 核心。

## 1. 结论

**可以。插件安装后默认开启，自动挑选并切换模型，不需要用户设置候选链；不想自动切换时，可在设置页关闭。**

默认情况下用户什么都不用做：

- 请求发出前，如果当前订阅的 5 小时 / 周 / 月窗口已耗尽，插件直接换一个可用服务商；
- 请求已经发出，但服务商返回 `QUOTA` / `ACCOUNT_QUOTA` / `INVALID_CREDENTIAL`，且这一次尝试还没有产生任何可见输出，插件记录该订阅不可用，换下一个候选并重放请求；
- 候选不是写死的：插件从已安装的 LLM adapter 枚举服务商和模型，按“与主模型最接近”自动排序，每个请求冻结一次顺序；
- 失败的服务商进入冷却，冷却期内不再尝试；冷却结束后半开放行一个请求探测，成功即恢复；
- 不弹出任何配置向导。设置页只有一枚总开关和只读状态，诊断接口只支持重置健康和刷新用量。
- 关闭开关后，所有请求留在「模型」页选中的模型上；订阅窗口用尽时只报错，不换服务商。用量、历史和健康信息仍然可见。

一句话：**规则负责“还能不能用”，自动排序负责“换哪个模型”，用户默认不需要配置；需要完全手动时，关掉一个开关即可。**

### 1.1 与旧版的区别

| 项目 | 旧版（v1） | 当前 |
| --- | --- | --- |
| 开关 | `failoverEnabled`，默认 `false` | 默认开启；设置页可关闭，只暴露这一个开关 |
| 候选链 | 用户在设置页编辑固定链 | 自动发现、自动排序，每个请求冻结 |
| 设置页 | 开关、链编辑器、阈值、别名、冷却 | 总开关 + 只读状态卡，无链编辑器 |
| 插件配置 | 16 个 `failover*` 字段 | 插件 Config 只有 `failoverEnabled`，其余 15 个调优字段内部保留 |
| 切换层 | `agent/request`（旧方案） | `llm/stream` 传输层 |
| 状态接口 | 返回候选目录，支持改配置 | 只返回状态，支持 reset / refresh |

## 2. 为什么这样设计

1. **额度是订阅级的，不是模型级的。**  
   OpenCode GO、Command Code、GLM 的配额按账号/订阅计算。同一个服务商换一个模型，通常仍然撞同一个窗口。因此自动候选必须优先换服务商，而不是在同服务商里换模型。

2. **用户不可能提前知道哪条链最优。**  
   模型目录、可用服务商、窗口重置时间都会变。让用户维护固定链，等于把运行时知识静态化。默认应该是“适配器认识什么，就从中自动挑”。

3. **额度判断不能交给模型。**  
   “还有没有额度”是确定性问题，必须看用量窗口、错误码和冷却状态。AI/评分最多只能在已经合法的候选里做偏好排序；当前版本连这一步都没有启用，避免不可解释的切换。

4. **不能丢已经展示给用户的输出。**  
   一旦流里出现过可见文本或工具调用，切换就意味着用户看到两份回答的开头。默认只在“空尝试”上切换。

5. **每个请求只排一次。**  
   如果每次重试都重新评分，候选可能来回震荡。请求开始时冻结链，重试只沿这条链向下走。

6. **失败要开放，不要死锁。**  
   枚举目录失败、元数据缺失、用量快照过期时，都退回安全默认值或放行，而不是阻止请求。

## 3. 架构

### 3.1 为什么在 `llm/stream`

DSH 0.2.x 在进入 `agent/request` 之前就已经把 provider/model 固定下来；在 agent 层改选型，后续 loop 仍可能用旧路由重建请求。`llm/stream` 是真正调用适配器的位置，也是唯一能在一次请求内改变 provider/model 并重放流的层。

插件监听四个点：

| 监听 | 作用 |
| --- | --- |
| `llm/stream`（global） | 自动切换主逻辑：选候选、拦截空失败、重放流 |
| `llm/stream`（global，另一监听器） | 会话请求头/模型选择同步，不属于 failover 引擎 |
| `agent/request-error`（prepend） | 记录“流还没建立就失败”的凭证/额度错误，只记健康，不重试 |
| `agent/disposed`（global） | 会话销毁时清理该会话的 primary/active 状态 |

### 3.2 状态分三层

| 状态 | 键 | 生命周期 | 内容 |
| --- | --- | --- | --- |
| 健康 | 用量服务商（`opencode-go` / `command-code` / `glm`） | 插件进程内，成功即清除 | `blockedUntil`、`probeUntil`、`code`、`strikes`、`message` |
| 会话路由 | `sessionId` | 会话销毁或 LRU 淘汰 | `primary`、`active`、`activeBalance`、`reason`、`attempts` |
| 单次请求 | 请求闭包 | 一次 `llm.stream` | `tried`、`attempts`、冻结的 `chain` |

健康是全局的：一个会话撞了额度，其他会话也不该继续撞。  
`tried` / `attempts` 是请求级的：session-title 和主步骤可能并发，共享计数会互相偷预算。

### 3.3 一次请求的流程

```
llm/stream(request)
  ├─ 标记内部重放？ → 直接 next()
  ├─ observeResolved：更新会话 primary / active
  ├─ effectiveChain：显式链（测试）或自动发现 + 排序，冻结
  ├─ selectCandidate：primary → active → chain，跳过 tried/健康/订阅/能力不符
  ├─ 无候选 → next()，让原始错误正常返回
  └─ 循环尝试：
       ├─ 首次且路由未变 → next()
       ├─ 否则 → llm.stream(标记 internal 的副本)
       ├─ 缓冲不可见 chunk；见到可见内容后立即透传
       ├─ 正常 finish → 记成功、透传、结束
       ├─ aborted → 透传、结束
       ├─ 可见后才失败 → 透传失败，不切换
       ├─ 空失败且可切换 → 记健康、tried、选下一个、重放
       └─ 预算用完/无候选 → 透传最后一个失败
```

## 4. 自动候选链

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

### 4.2 硬过滤

自动候选先排除：

- **同 provider**：没必要在同一适配器内换模型；
- **同用量服务商**：例如 `zai` 与 `zai-coding-cn` 共享 GLM 配额，必须视为同一订阅；
- 非字符串 / 空 provider / 空 model 的脏目录项。

因此“换服务商”是真的换订阅，而不是换一个同样会 429 的模型名。

### 4.3 相似度排序

对主模型 `describeModel()`：去掉 provider 前缀、转小写、按 `-_.` 切词；`flash/mini/lite/light/turbo/fast/air/nano` 识别为快速档。

| 分数 | 条件 | 含义 |
| --- | --- | --- |
| 0 | 模型基线名完全相同 | 最接近，例如 `deepseek/deepseek-v4.1-flash` → `deepseek-v4.1-flash` |
| 10 | 同档位 + 同家族 | 速度与能力都接近 |
| 20 | 同档位 | 只是速度档一致 |
| 25 | 主模型是 fast 档，候选没有 fast 词 | 先保证能力，不盲目选更小的模型 |
| 30 | 同家族 | 同系列但档位不同 |
| 40 | 其他 | 最后的合法候选 |

同分时按服务商优先级：`opencode-go` → `command-code` → `glm` → `zai-coding-cn` → `zai` → `bigmodel`，再按路由键稳定排序。最多保留 4 条。

这意味着：主模型是 `deepseek-v4.1-flash` 时，会优先找另一家的 `deepseek-v4.1-flash`；找不到就找同为 flash 档的模型；再找不到才退到同家族或其他模型。

### 4.4 能力过滤

候选还要满足当前请求：

- 消息里有图片 → 候选 `inputModalities` 必须包含 `image`；
- 估算 token 超过候选上下文窗口 → 跳过；
  估算公式：`ceil(字符数 / 4) + 图片数 × 1600 + 4096`；
- `resolveModelInfo()` 解析失败 → **主模型仍允许**（DSH 已经准备好了），回退候选跳过，避免盲发；
- 元数据字段缺失 → 放行，不把“不认识”当成“不支持”。

工具能力无法过滤：DSH 的 `LlmModelInfo` 没有 tools 字段，当前不做猜测。

### 4.5 每个请求冻结

`failoverStream` 在第一次 `await effectiveChain()` 后把链写入闭包，并把 `lastChain` 留给状态接口展示。后续重试只在这条链上继续，不重新发现、不重新排序。

显式传入非空 `failoverChain` 时使用显式链。这是测试和程序化调用用的后门；正常安装的插件配置不暴露它。

## 5. 健康状态与冷却

健康键是**用量服务商**，不是模型：

```
opencode-go / command-code / glm / <自定义 usage>
```

别名表把 `zai`、`zai-coding-cn`、`bigmodel` 归到 `glm`。

失败时 `noteFailure`：

1. 指数退避：`cooldownMs × 2^(strikes-1)`，上限 6 小时；
2. 如果错误带 `providerRetryAfterMs`，至少等到该时间；
3. `INVALID_CREDENTIAL` 至少冷却 24 小时；
4. 如果当前用量快照里有该服务商未来的窗口重置时间，至少等到最后一个重置点；
5. 记录 `code`、`strikes`、`message`、`lastFailureAt`。

成功时直接删除健康记录。

### 5.1 half-open 探测

冷却到期后不会一次放开所有请求：

- 第一个请求拿到 `probeUntil = now + 2min` 的探测租约；
- 租约内其他请求仍看到 `probe` 阻塞，转去其他候选；
- 探测成功 → 删除健康 → 恢复正常；
- 探测失败 → strike 增加，重新冷却。

### 5.2 事前与事后

**事前（proactive）**：如果有 10 分钟内的用量快照，且某个窗口 `status === "exceeded"` 或 `percent >= 100`，该服务商在请求发出前就被跳过。MCP 工具窗口不参与，因为它们不限制模型请求。provider 级别 `exceeded` 但没有窗口细节时，也按一个冷却周期阻塞。

**事后（reactive）**：没有快照、快照过期、或快照还没更新时，真正收到空尝试的 `QUOTA` 错误后切换，并写入健康。

两者共用健康与候选选择；事前只是让请求少撞一次墙。

## 6. 决策规则

### R1：解析路由归谁

`observeResolved(state, resolved)`：

- 会话第一次请求：`primary = resolved`；
- `resolved` 等于当前 `active`：**保持 sticky**，不把 active 提升为 primary。它可能是用户主动选择，也可能是 DSH 回放我们上次写入的请求头；提升会导致主服务商恢复后回不去；
- `resolved` 既不是 primary 也不是 active：视为用户换了模型，`primary = resolved`，清空 `active`；
- `resolved` 等于 primary：保持 primary。

同一主服务商在 fallback 生效期间被再次选中，无法与“请求头回放”区分，这是已知限制。

### R2：候选顺序

`routeSequence`：

- 如果 `resolved === active`：active 在前，primary 在后；
- 否则：primary 在前，active 在后；
- 再接自动链（或显式链）。

因此：

- 主服务商冷却结束后，只要客户端下一次把主服务商解析回来，就会优先尝试主服务商并自动恢复；
- 如果会话一直回放 active 路由，插件不会强行抢回 primary，以免覆盖用户选择。此时恢复要等用户重新选择主模型或新会话。

### R3：跳过什么

`selectCandidate` 依次跳过：

1. 本次请求已经试过的路由；
2. 能力不符（图片/上下文/元数据解析失败的回退路由）；
3. 健康冷却或探测租约；
4. 订阅窗口超限（除非是已启用且当前仍可用的余额路由）。

### R4：传输层循环

- 第一次尝试且路由仍等于 `resolved`：调用 `next()`，保留 DSH 原生行为；
- 切换到其他路由：复制原请求，只改 `provider/model`，打上 internal 标记，调用 `llm.stream()`；
- internal 标记阻止 failover 监听器递归处理自己的重放；
- 副本保留 messages、tools、sessionId、abort signal；
- 如果原请求带 `reasoningEffort`，而候选的 `resolveModelInfo().reasoning.efforts` 不支持它，则删掉该字段再发。

### R5：什么时候绝不切换

- 已经产生可见文本、推理或工具调用；
- `ABORTED` 或调用方 signal 已取消；
- 错误码不在 `QUOTA` / `ACCOUNT_QUOTA` / `INVALID_CREDENTIAL`；
- 尝试预算用完（默认 3 次切换）；
- 无法确认尝试为空。

“空尝试”判断：先看本次流是否出现过可见 chunk；没有流时再看 `agent.session.snapshotEvents()` 里有没有 `assistant/attempt` / `assistant/message`。两者都不能证明为空时，保守不切。

### R6：预算

默认 `maxAttempts = 3`。预算按请求计，不按会话计。session-title 与主步骤并发时各用各的预算，不会互相消耗。

### R7：余额兜底

默认 `balancePolicy = "never"`：订阅窗口用尽就切到其他订阅，不自动花钱。

内部仍保留 `when-all-blocked` 的实现：只有所有普通候选都不可用，才考虑余额；OpenCode GO 需要显式允许 Extra Usage，Command Code 的余额是 Extra Credits，GLM 没有现金余额兜底。该策略当前不通过设置页或插件 Config 暴露。

## 7. 用户体验

### 7.1 设置页

“自动切换”卡片默认显示“已开启”，并提供一个“关闭自动切换”按钮：

- 开关即时保存到插件设置（`failoverEnabled`），不需要再点页面底部的“保存”；
- 关闭后徽标变为“已关闭”，按钮变为“开启自动切换”，并显示一行说明：请求会留在「模型」页选中的模型上；
- 开关只改变切换行为，不隐藏用量、历史或健康状态；
- 当前使用：最近一次前台请求的 `provider/model`；
- 本次自动候选：`1. provider/model`、`2. ...`；
- 每个候选的用量服务商；
- 健康状态：服务商、错误码、冷却截止时间；
- 最近一次切换：从哪到哪、原因（额度/凭证/余额/事前/恢复/耗尽）；
- “重置健康”按钮。

只有总开关；没有链编辑器、阈值、别名或冷却输入。用户不需要理解内部参数。

### 7.2 侧栏组件

当前服务商在标题右侧显示蓝色“当前”徽标，所在卡片的上边框同步高亮；自动切换后徽标跟着移动到新的服务商。

- 标记来自 `failover.current`（最近一次前台请求的 provider/model/usage）；
- 只在主对话/前台请求更新，`session-title`、压缩摘要等后台请求不会让标记跳动；
- 组件可见时每 5 秒读取一次 `/provider-usage/failover` 的轻量状态，切换后最多约 5 秒跟随；
- 这个轮询只读内存状态，不重新请求服务商的用量接口；
- fallback 生效时，底部同时显示当前自动路由；没有生效时显示正常状态。

数据也随 `/provider-usage/usage` 的 `failover` 字段下发，供其他界面复用。

### 7.3 命令

```text
/provider-usage failover
/provider-usage failover reset
```

第一条输出启用状态、余额策略、当前使用、最近候选链和健康摘要；首次请求前还没有冻结链，会显示“首次请求时自动发现”。第二条只清健康、最近决策和最近错误，不清会话的 primary/active。

### 7.4 HTTP

`GET /provider-usage/failover`：

```json
{
  "ok": true,
  "available": true,
  "status": {
    "enabled": true,
    "auto": true,
    "chain": [{ "provider": "command-code", "model": "deepseek/deepseek-v4.1-flash", "usage": "command-code" }],
    "balancePolicy": "never",
    "current": {
      "provider": "command-code",
      "model": "deepseek/deepseek-v4.1-flash",
      "usage": "command-code",
      "at": "2026-12-03T14:00:00.000Z"
    },
    "health": [],
    "active": [],
    "lastDecision": null,
    "lastError": null
  }
}
```

`POST /provider-usage/failover` 只接受：

```json
{ "action": "reset" }
{ "action": "refresh" }
```

不再接受修改链、阈值或别名。总开关走 `POST /provider-usage/settings` 的 `{ patch: { failoverEnabled } }`，与插件设置共用同一个 revision。

## 8. 边界情况

| 情况 | 行为 |
| --- | --- |
| 已经输出部分文本后遇到额度错误 | 不切换，原样返回错误；避免用户看到两份开头 |
| 已经产生工具调用 | 视为非空，不切换 |
| 用户取消 / signal aborted | 不切换，不记健康 |
| `CONTEXT_WINDOW_EXCEEDED` | 不在切换码内；换模型可能上下文更小，默认不猜 |
| `RATE_LIMIT` / 网络错误 | 不切换；这是重试策略的职责 |
| 空响应 `EMPTY_RESPONSE` | 当前不在切换码内；避免把模型质量问题误判成额度问题 |
| 流在 finish 前结束 | 合成 `UNKNOWN` 失败；空尝试时按预算处理 |
| `prepareCall` 阶段凭证失败 | 流还没建立，`agent/request-error` 只记健康，本次不重试；下一次请求会避开 |
| 图片请求 | 无 image 模态的候选被跳过；未知模态放行 |
| 超长上下文 | 上下文窗口不足的候选被跳过；未知窗口放行 |
| 所有候选都不可用 | 返回最后一个真实失败，不伪造成功 |
| 两个候选分数相同 | 按服务商优先级和路由键稳定排序 |
| 目录枚举失败 | 使用内置 4 条兜底链 |
| 元数据解析失败 | 主模型允许，回退候选跳过 |
| 多会话并发 | 健康全局共享，路由状态按 sessionId 隔离 |
| session-title 并发 | 请求级 tried/attempts，互不偷预算 |
| 插件重载/进程重启 | 健康状态在内存中，重启后清零；这是有意的 fail-open |
| 健康记录很多 | 会话状态 LRU 上限 500；健康按服务商数量自然有限 |

## 9. 可观测性

`getStatus()` 返回：

- `enabled`：当前是否启用；
- `auto`：是否使用自动链（当前恒为 true，显式链仅测试）；
- `chain`：最近一次请求冻结的链；首次请求前为空；
- `balancePolicy`：当前余额策略，正常为 `never`；
- `current`：最近一次前台请求使用的 `provider/model/usage/at`，首次请求前为 `null`；
- `health`：每个用量服务商的冷却/探测状态；
- `active`：所有有路由状态的会话（`sessionId` / `primary` / `active` / `reason` / `attempts`）；
- `lastDecision`：最近一次切换（from/to/reason/balance/at）；
- `lastError`：最近一次内部错误（枚举、刷新等）。

日志只记录内部错误和刷新失败，不打印请求内容、凭证或完整消息。

## 10. 测试与验收

### 10.1 单元/集成测试

`node test/run.mjs`：**272/272 通过**。

覆盖：

- 零配置默认值：enabled true、chain 空、maxAttempts 3；
- `describeModel` / `autoChainFor`：完全同名优先、同档位、同家族、排除同服务商和同用量别名、上限 4；
- 事前窗口耗尽：请求发出前换候选；
- 空 `QUOTA`：沿显式链 p2 → p3，每条只试一次；
- 可见文本 / aborted / `RATE_LIMIT`：不切换；
- 预算 1：p2 失败后停，返回 p2 的真实错误；
- 冷却 0：恢复 primary 并清 active；
- 请求头回放 active：走 `next()`，不重复派发；
- 第三条路由：重置 primary/active；
- 自动发现：从目录选出另一服务商的近似模型；
- 图片/上下文：跳过不满足的候选；
- `resolveModelInfo` 返回 null：回退候选跳过；
- 余额策略：默认 never，显式 when-all-blocked 才启用；
- half-open：并发请求只有一个拿探测租约；
- 当前服务商：前台请求切换后更新，`session-title` 不改变标记；
- 侧栏徽标：只标记当前服务商，状态轮询能跟随自动切换；
- 设置页：总开关 + 只读显示当前使用，没有链编辑器；关闭后不发切换请求。

另有 3 个状态路由测试和客户端渲染/轮询测试。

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

这证明：不配置候选链、不写 provider/model 列表，也能自动切换。

### 10.3 更新插件后需要重启 DSH

插件由 host 半和 client 半组成。`lib/index.js` 的路由和 `llm/stream` 监听器属于 host 半，页面刷新不会重新加载；只有 client 半会随页面刷新更新。

如果更新后出现以下任一现象，说明仍在运行旧 host：

- 设置页显示 `cannot get property "llm" without inject`，或 `GET /provider-usage/failover` 返回 500；
- `/provider-usage/settings` 仍返回旧的 16 个 `failover*` 字段；
- 自动切换卡片只有开关，没有候选链和健康信息。

处理方式：**完全退出 DSH 再重新打开**（不是刷新页面，也不是只重开窗口）。新 client 对旧 host 有降级：会优先读取 `usage.failover`，显示“运行中的插件版本还不支持完整状态”，而不是内部 `inject` 错误，也不会把不完整快照误报成“运行时未启用”；候选链和健康信息仍要等 host 更新后才会出现。

## 11. 已知限制

1. **模型质量无法自动判断。**  
   当前只看名字相似度和 provider 优先级，不知道哪个模型在代码、长文、工具调用上更强。同名/同档位是保守代理，不是质量保证。

2. **同服务商内换模型不解决额度。**  
   健康键按订阅，自动链也排除同订阅；这是有意的，避免“看起来切了但还撞同一个窗口”。

3. **请求头回放导致主服务商不自动抢回。**  
   如果 DSH 持久化的请求头一直把 active 当 resolved，插件会保持 active，直到用户重新选择主模型或新会话。R1/R2 的 sticky 规则优先避免误改用户选择。

4. **同一主服务商重选不可观察。**  
   用户在 fallback 生效时又选了同一个主模型，插件无法与请求头回放区分。

5. **当前标记是全局最近前台路由。**  
   多个会话可能同时使用不同服务商；侧栏只有一个徽标，显示最近一次前台请求的服务商，而不是每个会话各一个。需要逐会话状态时用 `failover.active`。

6. **余额兜底默认关闭。**  
   不自动花钱；没有成本排序，也没有价格表。

7. **工具能力无法过滤。**  
   `LlmModelInfo` 没有 tools 字段；如果候选不支持某工具，只能在实际调用时失败。

8. **凭证预检缺失。**  
   `prepareCall` 在流建立前的失败只能记录健康，不能在同一请求内重试。

9. **健康状态不持久化。**  
   重启后清零，会重新撞一次已耗尽的订阅；随后的事后切换会再次生效。

10. **AI 评分 / AI 裁判 / bandit 未实现。**  
   设计见 [自动候选与可选的 AI 判断](failover-candidates.md)；当前版本不调用任何 judge 模型。

## 12. 验收清单

- [x] 默认开启，设置页可手工关闭；插件 Config 只暴露 `failoverEnabled`；
- [x] 自动枚举 provider/model，30 秒缓存，失败回退内置链；
- [x] 排除同 provider / 同用量服务商；
- [x] 同名 > 同档位 > 同家族排序，最多 4 条；
- [x] 图片/上下文能力过滤，未知放行；
- [x] 每个请求冻结候选，不重复排序；
- [x] 事后空尝试 `QUOTA` / 凭证错误切换；
- [x] 可见输出 / aborted / 非额度错误不切换；
- [x] 健康冷却、指数退避、half-open 探测、成功清零；
- [x] 请求级预算，session-title 并发不互偷；
- [x] 当前服务商徽标跟随前台自动切换，后台请求不改变标记；
- [x] 设置页总开关 + 只读状态，无链编辑器；关闭后保持原模型；
- [x] 状态路由、命令、重置健康；
- [x] 272/272 测试通过；
- [x] 零配置 E2E 通过；
- [ ] 真实订阅 profile 的破坏性验收（需要真实撞额度，未做）。

## 13. 相关文档

- [自动候选与可选的 AI 判断](failover-candidates.md)
- [插件 README](../README.zh.md)
