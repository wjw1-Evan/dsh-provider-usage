# 同名模型 / 免费模型判定复核报告

> **归档说明**：本报告针对 0.36.0 之前的自动故障转移功能；该功能已在 0.36.0 移除，被测代码与复现脚本不再存在，结论仅作追溯保留。

日期：2026-12-16  
被测代码：[lib/failover/routes.js](../lib/failover/routes.js)（`describeModel`、`isFreeModel`、`autoChainFor`）  
复核脚本：[audits/2026-12-16-model-identity-free.mjs](2026-12-16-model-identity-free.mjs)

## 1. 结论

- 42 项判定检查全部通过。
- 复核中发现并修复 1 个交互问题：带 `:free` 后缀的同名模型之前不算“同名”，导致收费的同名模型排在免费的同名模型之前。
- 全量测试 758 个用例全部通过。

## 2. 同名判定

实现：取模型 id，去掉最后一个 `/` 之前的部分（provider/org 前缀），转小写并去首尾空白。本次复核新增：忽略结尾的 `:free` 计费后缀，再比较完整模型名。

已验证：

| 输入 A | 输入 B | 是否同名 | 说明 |
| --- | --- | --- | --- |
| `deepseek/deepseek-v4.1-flash` | `deepseek-v4.1-flash` | 是 | provider 前缀不影响 |
| `DeepSeek-V4.1-Flash` | `deepseek-v4.1-flash` | 是 | 大小写不影响 |
| `  deepseek-v4.1-flash  ` | `deepseek-v4.1-flash` | 是 | 空白归一 |
| `deepseek-v4.1-flash:free` | `deepseek-v4.1-flash` | 是 | `:free` 是计费标记（本次修复） |
| `deepseek-v4-1-flash` | `deepseek-v4.1-flash` | 否 | 分隔符不归一 |
| `deepseek-v4.1-flash-0715` | `deepseek-v4.1-flash` | 否 | 快照/日期后缀不归一 |

已知边界：这是字符串比较，不识别分隔符差异、版本写法差异或快照后缀；反过来，如果两个 provider 用同一个泛化名字（例如 `default`），会被当成同名。判断是保守的，宁可漏判同名，也不会凭语义猜测。

## 3. 免费模型判定

实现：模型 id 转小写后匹配 `(^|[-_./:])free($|[-_./:])`，即 `free` 必须是独立词元。

| 判定为免费 | 判定为非免费 |
| --- | --- |
| `mystery:free` | `freedom` |
| `free-model` | `notfree` |
| `model-free` / `model_free` / `model.free` / `model/free` | `freeform` |
| `free` / `FREE` | `freemium` |
| `stealth/crux-alpha:free` | `free2` |
| `claude-3:free-v2` | 空字符串 / `null` |

已知边界：只看模型 id 的命名约定。没有 `free` 标记的免费模型不会被识别；名字里恰好带 `free` 词元的模型会被当成免费。

## 4. 端到端排序验证

| 场景 | 结果 |
| --- | --- |
| 同名模型大小写/前缀不同 | 同名线路排第一 |
| `freedom` 与 `mystery:free` | `mystery:free` 在前，`freedom` 不算免费 |
| 同模型免费版 vs 收费版 | 免费版在前（修复前收费版在前） |

## 5. 复现

```text
node audits/2026-12-16-model-identity-free.mjs   42/42 passed
npm test                                         758/758 passed
```
