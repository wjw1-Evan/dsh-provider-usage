# 候选模型选择测试报告

> **归档说明**：本报告针对 0.36.0 之前的自动故障转移功能；该功能已在 0.36.0 移除，被测代码与复现脚本不再存在，结论仅作追溯保留。

日期：2026-12-16  
被测代码：[lib/failover/routes.js](../lib/failover/routes.js)（`autoChainFor` / `compareRanked`）、[lib/failover/selection.js](../lib/failover/selection.js)、[lib/failover/install/stream.js](../lib/failover/install/stream.js)  
复现脚本：[audits/2026-12-16-candidate-selection.mjs](2026-12-16-candidate-selection.mjs)

## 1. 结论

- 12 个选路场景全部符合预期（12/12）。
- 自动切换、探测、健康与持久化相关的 155 个测试全部通过。
- 全量测试 758 个用例全部通过。
- 未发现选路错误。需要注意的边界是：排序只依据模型名称与元数据，不判断真实能力；探测只证明线路能应答。

## 2. 当前选择规则

### 2.1 硬过滤（不满足直接排除）

- 同一服务商；例外：主模型本身是免费模型时，同订阅的收费模型可接管。
- 同一订阅/配额（按用量身份判断，例如 `zai`、`bigmodel`、`zai-coding-cn` 都是 GLM）。
- `failoverAllowedProviders` 白名单之外。
- 额度窗口已超额、钱包余额已空、健康冷却中的订阅。
- 单条模型自己的限额只阻断该模型，不阻断整个订阅。
- 一个订阅最多保留一条免费模型和一条收费模型。

### 2.2 排序键（从高到低）

1. 同名模型（去掉 provider 前缀后 base 完全相同）
2. 免费模型（模型 id 带 `free` 词元）
3. 相似度分数：同档位+同家族 → 同档位 → 非 fast 模型对 fast 主模型 → 同家族 → 其他
4. 服务商优先级：`opencode-go` → `command-code` → `commandcode` → `glm` → `zai-coding-cn` → `zai` → `bigmodel` → `kimi-coding` → `minimax` → `minimax-cn`
5. 实测延迟（仅平局）
6. 路由键（保证稳定顺序）

最后截断到最多 4 条。

## 3. 场景结果

| # | 场景 | 期望 | 实际 | 结果 |
| --- | --- | --- | --- | --- |
| 1 | 同名模型最优先 | `paid/deepseek-v4.1-flash`, `free/mystery:free`, `tier/glm-5.3-flash` | 同期望 | ✅ |
| 2 | 无同名时免费优先 | `free/mystery:free`, `tier/glm-5.3-flash` | 同期望 | ✅ |
| 3 | 排除同一服务商 | `p2/m2` | 同期望 | ✅ |
| 4 | 排除同一订阅（别名） | `p2/other` | 同期望 | ✅ |
| 5 | 白名单限定 | `p2/m2` | 同期望 | ✅ |
| 6 | 已被额度/健康阻断的线路不选 | `p3/m3` | 同期望 | ✅ |
| 7 | 一个订阅最多一条免费和一条收费线路 | `p2/m-free:free`, `p2/m-paid`, `p3/x` | 同期望 | ✅ |
| 8 | 最多 4 条 | `p1/a`, `p2/b`, `p3/c`, `p4/d` | 同期望 | ✅ |
| 9 | 服务商优先级作平局 | `opencode-go/a`, `command-code/b`, `glm/c` | 同期望 | ✅ |
| 10 | 延迟作最后平局 | `zzz/x`, `aaa/x` | 同期望 | ✅ |
| 11 | 免费主模型的收费同门可接管 | `p2/m-paid`, `p3/other` | 同期望 | ✅ |
| 12 | 去掉 provider 前缀后同名 | `gw/deepseek-v4.1-flash`, `other/glm-5.3-flash` | 同期望 | ✅ |

## 4. 可用性保证

选路分两层：

1. **零成本预检**：目录中存在该 provider/model、模型元数据可解析、健康冷却/半开租约不挡、额度快照未超额、DeepSeek 钱包不为空、图片/上下文能力满足当前请求、白名单放行。
2. **真实探测**：真正切换前，向目标发一条极小的 `ping` 请求（`maxTokens: 1`），必须读到 finish 才算通过；超时 3 秒，成功缓存 5 分钟、失败缓存 1 分钟。探测失败会跳过该线路并继续探测下一个，未通过探测的线路不会接管请求。

相关测试（[test/failover-edge-chain.test.mjs](../test/failover-edge-chain.test.mjs)）全部通过，包括：

- 切换前先探测，同路由每请求只探测一次，成功结果复用；
- 探测失败时跳过该线路并记录健康；
- 所有线路探测失败时，不会派发任何未测试线路；
- 没有消息预算的线路在进入压缩阶段前被跳过；
- 额度已耗尽的订阅不会出现在可选线路里；
- 额度被阻断但仍有充值余额的订阅仍可接管。

## 5. 测试命令与结果

```text
node audits/2026-12-16-candidate-selection.mjs       12/12 passed
node --test test/failover.test.mjs test/failover-edge-chain.test.mjs \
  test/failover-edge-stream.test.mjs test/failover-edge-health.test.mjs \
  test/failover-health-state.test.mjs test/failover-persistence.test.mjs
                                                     155/155 passed
npm test                                              758/758 passed
```

## 6. 已知边界

- 排序基于模型名称、档位、家族与服务商优先级，不代表真实回答质量；没有质量评分或 AI 裁判。
- 探测只验证连通性和能否读到 finish，不验证模型能力或回答质量；缓存期内线路也可能失效。
- 枚举目录失败、元数据缺失或用量快照不可用时按放行/未知处理，而不是阻止请求。
