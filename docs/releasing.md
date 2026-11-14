# 发布流程

1. 同步 `package.json` 版本、`CHANGELOG.md` 和 README 安装地址。
2. 执行 `npm run check:syntax`、`npm test`、`npm run test:host` 和 `npm run check:package`。宿主测试在装有 DSH Desktop 的 Windows 机器上运行。
3. 提交并推送 `main`，等待目标提交的 Linux、Windows × DSH 0.2.2-rc.1、0.2.2-rc.3 四项 CI 全部通过。CI 使用实际发布的 SDK 验证版本检查、元数据、工具及生命周期。
4. 下载该提交的 `wechat-plugin-<commit SHA>` CI 产物，复核压缩包文件清单及 `SHA256SUMS`。
5. 在通过验证的提交上创建带注释的 `v<version>` 标签，推送该标签。
6. 创建对应 GitHub Release，附加 CI 生成的 `.tgz` 和 `SHA256SUMS`。发布说明列出功能、兼容环境及安装命令。
7. 下载公开附件，检查 SHA-256、包内版本以及标签对应的提交，并确认 release 已公开发布。

已公开版本的修正使用新的补丁版本。
