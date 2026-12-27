# DSH Quota 1.0

## 中文

1. **备份需要保留的历史。** 0.40 使用服务商标识，无法验证数据属于哪个账号。1.0 将旧记录分开保留。可在「设置 → 显示与提醒」导出旧 JSON。清除操作会同时移除两个版本的记录。
2. 在原 DSH 配置的插件管理器更新，或按下方命令选择原有配置执行一条。重启一次，运行 `/provider-usage`。包名、命令、HTTP 路径和已有凭据引用保持不变。
3. 打开专业模式并按需开启历史。历史依赖浏览器 Web Crypto 和本地存储，建议使用 localhost 或 HTTPS。只看当前账号的有效采样。数据缺口无需补零。Token 用量是服务商报告的周期累计值，余额变化也包含充值和赠送。
4. 单独核对 GLM 自动用卡开关，尤其是从 0.39 或更早版本升级时。默认关闭，已有保存值保留。新增命名账号不会自动用卡。
5. macOS 首次保存密钥会将旧配置中的凭据迁移到钥匙串。Windows 可在「密钥」中添加或删除 Windows 凭据管理器中的密钥。不要把密钥写入问题反馈或截图。

## English

1. Keep a separate export of 0.40 history. Its provider-only rows cannot be reliably assigned to an account. Version 1.0 offers a separate legacy JSON export. Clearing history removes both versions.
2. Update in the plugin manager or run one command below for the same profile. Restart DSH and check `/provider-usage`. Package name, HTTP paths, credential references and command stay unchanged.
3. Enable history in Pro mode on localhost or HTTPS with Web Crypto and local storage. Missing days are gaps. Token snapshots may be cumulative within a billing period. Top-ups affect balances.
4. Check previously saved GLM auto-use switches, particularly before upgrading from 0.39 or older. Default is off. Extra accounts never redeem cards.
5. The next Mac credential save migrates legacy file credentials into Keychain. Use Keys in the Windows panel to manage Credential Manager entries. Remove secrets from screenshots and reports.

## DSH CLI

```sh
dsh plugin --profile desktop add dsh-multi-provider-usage@1.0.0
dsh plugin --profile web add dsh-multi-provider-usage@1.0.0
```

[中文说明](../README.zh.md) · [English guide](../README.md) · [Privacy](../PRIVACY.md)
