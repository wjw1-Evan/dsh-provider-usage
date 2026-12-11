# 发布流程（GitHub Release 自动发布 npm）

> 状态：**已实现；发布 Release 即自动发 npm，无需本地 npm 登录；本文记录链路、验证步骤与一次误判教训**  
> 代码：[.github/workflows/publish.yml](../.github/workflows/publish.yml)\
> 适用：`dsh-multi-provider-usage` 0.14.x 起
> 首次实录：v0.14.0（2026-12-04）

## 1. 结论

**打 tag、发 GitHub Release，其余全自动：** publish 工作流自动跑测试并发布到 npm（trusted publishing，不依赖本地登录），npmmirror 分钟级自动同步；已安装用户由插件的 `updateCheck` 提示新版本（组件徽标 + 命令一行提示），点击徽标两次即调用 DSH 插件管理器的 `updateBundle` 完成升级，实际安装始终由 DSH 插件管理器或插件市场执行。

macOS app 是另一条路径：启动时检查 npm，发现新版本后**自动下载、校验、备份、重建并重启**，没有开关也不需要确认；设置里的「检查并更新」只是手动触发同一流程。发布后在 app 设置 → 更新 里能看到版本从旧版跳到新版本。

## 2. 发布步骤

1. `package.json` 改版本号；同步 docs/、README.md、README.zh.md；
2. `node test/run.mjs` 全绿；
3. `git commit`、`git tag vX.Y.Z`、`git push origin main vX.Y.Z`；
4. `gh release create vX.Y.Z --title ... --notes ...`（正文中文，与历史 release 风格一致；无需上传附件，源码 tarball 由 tag 自动生成）；
5. 验证（见 §4）。

## 3. publish.yml 机制

- 触发：`release: published` 与 `workflow_dispatch`；
- 权限：`contents: read` + `id-token: write`（npm trusted publishing 走 OIDC，也为 `--provenance` 所需）；
- 并发组 `npm-publish`，不取消进行中的发布；
- 步骤：checkout → Node 24（registry-url 指向 npmjs）→ `npm install` → `npm test` → `npm publish --access public --provenance`；
- 凭证：仓库配置了 `NPM_TOKEN` secret 则直接使用；为空时 `unset NODE_AUTH_TOKEN` 回退 trusted publishing（job 用 OIDC token 换短期凭证，仓库无需长期 secret）。

## 4. 验证与发版后提示

发布后依次确认：

```bash
gh run list --limit 3          # publish run 应 completed success
npm view dsh-multi-provider-usage version
curl -s https://registry.npmmirror.com/dsh-multi-provider-usage/latest | head -c 200
```

插件不再自更新，只负责提示并驱动 DSH 的更新接口，因此"npm 上能读到新版本"就是交付标准：

- 插件只查 `https://registry.npmjs.org/dsh-multi-provider-usage/latest`（成功缓存 24 小时，失败 1 小时重试）；
- npm 出现更高版本后，组件标题栏显示「新版本 vX」徽标；第一次点击进入确认态，第二次经客户端 `remote.pluginManager.updateBundle` 让 DSH 执行更新（进度事件 `plugin-manager/update-state`），成功提示刷新页面、需要重启时提示「重启后生效」，`/provider-usage` 命令打印一行提示；
- DSH 没有该接口时，徽标打开官方插件详情页，再退回 npm 包页面；
- 本地 `link:` 检出（开发模式）不会被插件管理器更新：宿主读取 profile 的 `dependencies` 判定安装来源，检出目录已领先运行中的宿主时显示「重启生效」，npm 领先于检出目录时显示「vX 手动更新」，两者都用即时 tooltip 给出「更新检出目录并重启 DSH」的说明，不再触发必然失败的 `updateBundle`；
- 宿主没有报告安装来源（`managed` 为 null 或缺失：旧版插件宿主，或 profile 不可读）时显示「vX · 插件面板更新」，不再渲染必然失败的更新按钮；`updateBundle` 超过 180 秒没有回包（宿主重启、模块重载会丢掉回包）按超时处理，显示「更新失败：插件管理器没有回应」，不会永远停在「更新中」；
- 用户实际升级仍走 DSH 插件管理器或插件市场（它们拥有 profile 的 `package.json` 与 `pnpm-lock.yaml`，单一写者不会与插件冲突）；
- npmmirror 自动同步（分钟级）只影响国内用户手动安装的速度，不影响提示；
- macOS app：启动时读 `/latest`，发现新版本自动安装并重启；`~/Applications/DSH Provider Usage.app` 的 Info.plist 版本应在重启后等于新版本。

## 5. v0.14.0 实录与教训

时间线（2026-12-04，UTC）：

| 时刻 | 事件 |
| --- | --- |
| 10:23:46 | GitHub Release v0.14.0 发布 |
| 10:23:48 | publish run 触发（run 47315518874），49s 后 success |
| 10:25:49 | npm registry 上线 0.14.0 |
| 次日核验 | npmmirror `dist-tags.latest = 0.14.0` |

教训：**判断"要不要手动 publish"，先看 `gh run list`，别看本地 npm 状态。** 本地 `npm whoami` 401 只代表本机没有登录凭据，与 CI 无关；v0.14.0 发布当时本地 `npm view` 仍显示 0.13.0（registry 刚更新尚未可见），差点误判为"npm 未发布、需要手动登录补发"。