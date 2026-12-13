# 更新记录

## 0.2.1 — 2026-12-13

- 扩展 DSH 兼容声明至 `>=0.2.2-rc.1 <0.4.0-0`（适配桌面版 `0.3.0-rc.1` 与 `0.3.x` 系列），并将 peer 依赖范围调整为 `@deepseek-ai/dsh-tools >=0.2.2-rc.1 <0.4.0-0`、`@deepseek-ai/schemastery >=3.19.0 <4.0.0`。
- 更新宿主回归测试以适配 `@deepseek-ai/dsh-tools@0.3.0-rc.1`（挂载 `@deepseek-ai/dsh-tool-registry-native` 并兼容 `tools.getAll()` / `tools.schemas()`）。
- 更新 CI 矩阵，在 Linux 与 Windows 上同时针对 DSH `0.2.2-rc.3` 和 `0.3.0-rc.1` SDK 执行验证。

## 0.2.0 — 2026-12-08

- 新增 Google Antigravity 插件与独立 Agent Skill 适配（[plugins/weflow-wechat](plugins/weflow-wechat/README.md)），与 DSH 插件共用 `config.js` 和 `weflow.js` 核心。
- 新增 `scripts/weflow-query.mjs` CLI（支持 `status`、`sessions`、`messages`、`search`，提供 `--since-iso`/`--start-iso`/`--end-iso` 日期换算，以及适配 Windows PowerShell 的 `--stdin` JSON 与 `--keyword-base64` 安全传参）。
- 新增 `scripts/token.mjs` 本地令牌解析器，支持优先读取环境变量 `WEFLOW_HTTP_TOKEN` 或自动回退读取本机 WeFlow `config.json` 中的 `http_api_token`。
- 新增 `scripts/install-antigravity.mjs`（`npm run install:antigravity`）一键安装脚本；扩展 `scripts/check-package.mjs` 构建并核验 `weflow-wechat-antigravity-0.2.0.zip` 与 `SHA256SUMS`。
- 补充 `tests/antigravity.test.mjs` 单元测试与集成测试，并将核心错误提示语调整为兼容 DSH 与 Antigravity 的中性表述。

## 0.1.1 — 2026-11-14

- 修正 DSH 兼容声明和工具 SDK peer 范围，支持 `>=0.2.2-rc.1 <0.2.3-0`，覆盖桌面版 `0.2.2-rc.3`。
- 新增真实 DSH 版本检查及中英文、图标资源解析回归，覆盖启用前的加载检查。
- CI 在 Linux、Windows 上分别验证 DSH `0.2.2-rc.1` 与 `0.2.2-rc.3` 的实际 SDK。
- 系列说明纳入第三方 `dsh-wechat-plugin` 通道和原生 Schedule 的组合方式。

## 0.1.0 — 2026-11-13

DSH Super Agent 系列第 01 部分：微信历史消息读取源。

- 提供 `wechat_status`、`wechat_sessions`、`wechat_messages` 和 `wechat_search` 四个 DSH 原生工具。
- 对接本机 WeFlow Rust CLI API v2，支持按会话读取、游标分页、关键词和时间范围搜索。
- 保留消息标识、引用内容和大整数精度；相同文本的消息分别返回。
- 通过 DSH 凭据服务读取 API 令牌，限定本机 HTTP 地址和只读查询路由。
- 提供中英文插件信息、图标、13 项 API 测试及 3 项实际 DSH SDK 测试。
