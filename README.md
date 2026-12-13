# WeFlow 微信历史消息 MCP (`weflow-wechat-mcp`)

零第三方运行依赖的只读 **MCP（Model Context Protocol）`stdio` 服务**，通过本机 [WeFlow Rust CLI](https://github.com/334456777/WeFlow)（`v6.0.0` / HTTP API v2）查询电脑微信会话、游标分页读取历史消息，以及按关键词和时间范围搜索聊天内容。

一份标准 MCP 核心，统一服务 **DeepSeek Harness（DSH 0.3+ 连接器）**、**Google Antigravity**、**Codex** 与 **Claude Code**，彻底与各宿主客户端的版本升级和私有插件 SDK 解耦。

> [!NOTE]
> 需要兼容 **DSH 0.2.x 原生插件版**（`dsh-super-agent-source-wechat`）的历史用户，请继续使用已保留的 [v0.2.1 Release](https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat/releases/tag/v0.2.1)。自 `v1.0.0` 起，本仓库收拢为标准 MCP 核心 + Antigravity MCP 插件包装，不再维护重复的 CLI 脚本副本或 DSH Cordis 插件胶水。

## 前置准备：独立运行 WeFlow HTTP API

1. 安装 [WeFlow Rust CLI v6.0.0](https://github.com/334456777/WeFlow/releases/tag/v6.0.0) 并将 `weflow` 所在目录加入系统 `PATH`（Windows 建议置于 `%LOCALAPPDATA%\Programs\WeFlow`）。
2. 按 WeFlow 文档完成微信数据库取钥，并启动只读本地 API（默认监听 `127.0.0.1:18108`）：

   ```powershell
   weflow serve --api-only --host 127.0.0.1 --port 18108
   ```

3. **零配置令牌解析**：服务启动每次查询按以下顺序解析访问令牌，不在任何输出中回显令牌本身：
   - 环境变量 `WEFLOW_HTTP_TOKEN`（可通过 `--token-ref` 或 `WEFLOW_TOKEN_REF` 自定义变量名）；
   - 本机 WeFlow 配置文件中的 `http_api_token`（Windows：`%APPDATA%\weflow\config.json`；macOS：`~/Library/Application Support/weflow/config.json`；Linux：`~/.config/weflow/config.json`；亦可用 `WEFLOW_CONFIG_PATH` 覆盖）。

## 接入方式

### 1. DeepSeek Harness（DSH 0.3+ 官方连接器）

#### 方式 A：在 DSH 插件市场一键安装（推荐，零手工配置）

本仓库同时是一个**极简 DSH MCP 连接器 Bundle**（不含任何 DSH 胶水 JS 代码，仅通过 `cordis.patch.yml` 自动挂载 `@deepseek-ai/dsh-mcp-manager/server` 并指向包内的 `bin/weflow-wechat-mcp.mjs`）：

1. 在 DSH **插件 → 发现** 中安装「**微信历史消息（WeFlow MCP）**」（或通过 CLI 执行 `dsh plugin add "git+https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat.git#v1.1.0"`）。
2. 重启后即可在 **插件 → 连接器** 看到自动挂载的 `weflow-wechat` stdio MCP 服务；若需临时停用，直接在插件或连接器页面关闭开关即可。

#### 方式 B：手动添加 / 从 Codex 导入

也可以在 DSH 的 **插件 → 连接器 → 添加 MCP 服务器** 中选择 `stdio` 传输并填入：

- **名称**：`weflow-wechat`
- **命令**：`node`
- **参数**：`<仓库路径>/bin/weflow-wechat-mcp.mjs`（或全局安装 `weflow-wechat-mcp` 后直接将命令填为 `weflow-wechat-mcp`）

或者先在 **Codex / Claude Code** 配置好，再通过 DSH 连接器右上角的「**导入 MCP 服务器**」一键导入（由于本服务会自动复用本机 WeFlow `config.json` 中的 `http_api_token`，导入后无需额外手填环境变量）。

### 2. Google Antigravity（MCP 插件）

仓库 [plugins/weflow-wechat/](plugins/weflow-wechat/README.md) 通过 `mcp_config.json` 挂载内置 MCP 服务，并附带精简的 `SKILL.md` 工作流规范（要求 Node.js 24+）：

- **从源码一键安装至 `~/.gemini/config/plugins/weflow-wechat`**：

  ```powershell
  npm run install:antigravity
  ```

- **从 GitHub Release 安装**：下载 `weflow-wechat-antigravity-1.0.0.zip`，解压到 `~/.gemini/config/plugins/`（确保存在 `~/.gemini/config/plugins/weflow-wechat/plugin.json`）。

### 3. Codex & Claude Code

- **Codex（`~/.codex/config.toml`）**：

  ```toml
  [mcp_servers.weflow-wechat]
  command = "node"
  args = ['C:\path\to\dsh-super-agent-source-wechat\bin\weflow-wechat-mcp.mjs']
  ```

- **Claude Code（`~/.claude.json`）**：

  ```json
  {
    "mcpServers": {
      "weflow-wechat": {
        "command": "node",
        "args": ["/path/to/dsh-super-agent-source-wechat/bin/weflow-wechat-mcp.mjs"]
      }
    }
  }
  ```

## 暴露的只读 MCP 工具

| 工具 | 参数与说明 |
| --- | --- |
| `wechat_status` | 无必填参数；检查 `127.0.0.1:18108` 服务可达性、API v2 版本及令牌状态（`tokenAvailable` / `tokenSource`） |
| `wechat_sessions` | 可选 `keyword`、`limit`（1–100）、`offset`；扫描最近 5000 个会话并返回 `username`、`displayName`、`sourceTruncated` 等 |
| `wechat_messages` | 必填 `sessionId`；可选 `limit` 以及 `before`、`after`、`since`、`sinceIso` 中的一项；按新到旧返回消息与游标 |
| `wechat_search` | 必填 `sessionId`、`keyword`；可选 `limit`、`offset`、`start`/`end` 或 `startIso`/`endIso`；命中后可用 `_cursor` 回查上下文 |

所有工具均声明 MCP 只读标注（`readOnlyHint: true`、`destructiveHint: false`），仅允许连接 `127.0.0.1` 或 `[::1]` 环回地址，单次响应上限 4 MiB，完整保留 64 位整数 `serverId` / `localId` / `sortSeq` 字符串精度。

## 开发与验证

需要 Node.js 24 及以上版本（零外部 npm 依赖）：

```powershell
npm run check:syntax
npm test
npm run check:package
```

## 仓库结构

```text
bin/weflow-wechat-mcp.mjs             # stdio MCP 命令行入口
src/config.mjs                         # 环回地址校验与 ISO 日期换算
src/token.mjs                          # 环境变量与 WeFlow config.json 令牌解析
src/weflow.mjs                         # WeFlow HTTP API v2 只读客户端
src/mcp-server.mjs                     # 零依赖 JSON-RPC 2.0 MCP 服务实现
plugins/weflow-wechat/                 # Antigravity MCP 插件（plugin.json + mcp_config.json + SKILL.md）
scripts/                               # install-antigravity.mjs 与 check-package.mjs
tests/                                 # 单元、stdio MCP 协议与 Antigravity 安装测试
```

## 许可证

[MIT License](LICENSE)
