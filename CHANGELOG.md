# 更新记录

## 1.1.0 — 2026-12-13

- 新增极简 DSH `0.3+` MCP 连接器 Bundle 元数据（`cordis.patch.yml`、`locale/en.json`、`locale/zh.json`、`package.json` 的 `dsh.bundle`、`engines.dsh` 与 `./bin` / `./icon` 导出），零 DSH 胶水 JS 代码即可通过 DSH 插件市场一键安装并自动注册到 **插件 → 连接器**。
- 更新打包校验（`scripts/check-package.mjs`）与接入文档（`README.md`）。

## 1.0.0 — 2026-12-13

**架构收拢为单一标准 MCP 核心（`weflow-wechat-mcp`）**：

- **零依赖 stdio MCP Server**：新增 `bin/weflow-wechat-mcp.mjs` 与 `src/`（`config.mjs`、`token.mjs`、`weflow.mjs`、`mcp-server.mjs`），完整实现 MCP JSON-RPC 2.0 over stdio（支持 `initialize`、`ping`、`tools/list`、`tools/call`、`notifications/cancelled`），直接暴露 `wechat_status`、`wechat_sessions`、`wechat_messages`（含 `sinceIso`）和 `wechat_search`（含 `startIso`/`endIso`）。
- **与 DSH 宿主版本解耦**：DSH 0.3+ 改走官方「插件 → 连接器」导入/配置本 MCP 服务，不再依赖 `@deepseek-ai/dsh-tools`、`@deepseek-ai/schemastery`、`cordis.patch.yml` 与宿主版本区间；需要旧版 DSH `0.2.x` 原生插件的用户可继续使用历史 `v0.2.1` Release。
- **消除代码重复**：删除仓库内复制给 Antigravity 的 `config.js`、`weflow.js`、`weflow-query.mjs` 等脚本副本；Antigravity 插件（[plugins/weflow-wechat](plugins/weflow-wechat/README.md)）升级为通过 `mcp_config.json` 挂载 `${PLUGIN_ROOT}/server/bin/weflow-wechat-mcp.mjs`，`SKILL.md` 精简为纯查询策略与安全规范，`install-antigravity.mjs` 与 `check-package.mjs` 在安装/打包阶段自动装配共享服务端文件。
- **完整验证与产物**：新增 `tests/mcp.test.mjs`，全量测试涵盖客户端核心、真实 stdio MCP 协议往返及 Antigravity 打包产物可执行性；发布 `weflow-wechat-mcp-1.0.0.tgz` 与 `weflow-wechat-antigravity-1.0.0.zip`。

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
