# 发布流程（GitHub Release 自动发布 npm）

> 状态：**已实现；发布 Release 即自动发 npm，无需本地 npm 登录；本文记录链路、验证步骤与一次误判教训**  
> 代码：[.github/workflows/publish.yml](../.github/workflows/publish.yml)、[lib/auto-update.js](../lib/auto-update.js)  
> 适用：`dsh-multi-provider-usage` 0.14.x  
> 首次实录：v0.14.0（2026-12-04）

## 1. 结论

**打 tag、发 GitHub Release，其余全自动：** publish 工作流自动跑测试并发布到 npm（trusted publishing，不依赖本地登录），npmmirror 分钟级自动同步；插件自动更新要求 npm + npmmirror 双源确认，两源就绪后已安装的插件自动升级。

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

## 4. 验证与自动更新链路

发布后依次确认：

```bash
gh run list --limit 3          # publish run 应 completed success
npm view dsh-multi-provider-usage version
curl -s https://registry.npmmirror.com/dsh-multi-provider-usage/latest | head -c 200
```

自动更新侧（lib/auto-update.js）的约束，决定了"npm 发了才算交付"：

- GitHub 只是发现源（`releases/latest`），其档案没有 published integrity，绝不作为下载源；
- tarball 只接受 `registry.npmjs.org` / `registry.npmmirror.com` / `cdn.npmmirror.com`；
- 版本必须被 ≥2 个确认源报告且全部通过 registry integrity 校验；单源版本 `confirmed: false`，停在 "waiting for a second source to confirm it before installing"（lib/auto-update.js:753）；
- npmmirror 自动同步（分钟级），两源就绪后已装插件自动升级。

## 5. v0.14.0 实录与教训

时间线（2026-12-04，UTC）：

| 时刻 | 事件 |
| --- | --- |
| 10:23:46 | GitHub Release v0.14.0 发布 |
| 10:23:48 | publish run 触发（run 47315518874），49s 后 success |
| 10:25:49 | npm registry 上线 0.14.0 |
| 次日核验 | npmmirror `dist-tags.latest = 0.14.0` |

教训：**判断"要不要手动 publish"，先看 `gh run list`，别看本地 npm 状态。** 本地 `npm whoami` 401 只代表本机没有登录凭据，与 CI 无关；v0.14.0 发布当时本地 `npm view` 仍显示 0.13.0（registry 刚更新尚未可见），差点误判为"npm 未发布、需要手动登录补发"。