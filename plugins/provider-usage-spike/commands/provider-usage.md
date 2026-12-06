---
description: 打开供应商用量面板（OpenCode GO / Command Code / GLM）
argument-hint: [供应商名]
---

调用 `provider-usage-spike` 插件的 `open_usage_panel` 工具，在侧栏打开用量面板。然后用自己的话概括三家供应商的 5 小时 / 每周 / 每月窗口占用与余额（当前是样板块的假数据）。

如果工具调用失败，改用 `usage_snapshot` 并把结果整理成一张表。用户指定了供应商时（$ARGUMENTS），只重点说明那一家。
