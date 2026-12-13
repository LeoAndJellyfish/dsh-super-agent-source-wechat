# WeFlow 微信历史消息 · Antigravity MCP 插件 (`weflow-wechat`)

为 **Google Antigravity** 提供只读的电脑微信历史消息查询能力。插件通过 `mcp_config.json` 挂载内置零依赖 `weflow-wechat-mcp` stdio MCP 服务，并附带精简的 `SKILL.md` 工作流与安全规范。

底层复用仓库根部的单一源码核心（`bin/` + `src/`），仅需 Node.js 24 及以上版本。

## 安装方式

### 方式一：通过源码仓库脚本安装（推荐开发者）

```powershell
npm run install:antigravity
```

脚本会将插件本体复制到 `~/.gemini/config/plugins/weflow-wechat`，并把 MCP 服务端（`server/bin`、`server/src`、`server/package.json`）一并打包就位，不在 Git 仓库内留下任何重复副本。可通过 `--plugins-dir` 或 `ANTIGRAVITY_PLUGINS_DIR` 指定安装目录。

### 方式二：从 GitHub Release 解压安装

从 [Releases](https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat/releases) 下载 `weflow-wechat-antigravity-<version>.zip`，解压到 `~/.gemini/config/plugins/`，确保目录为 `~/.gemini/config/plugins/weflow-wechat/plugin.json`。

## 前置准备与令牌解析

1. 安装 [WeFlow Rust CLI v6.0.0](https://github.com/334456777/WeFlow/releases/tag/v6.0.0)，完成微信账号目录与数据库密钥配置。
2. 启动 WeFlow 本机 HTTP API（默认监听 `127.0.0.1:18108`）：

   ```powershell
   weflow serve --api-only --host 127.0.0.1 --port 18108
   ```

3. 令牌自动解析顺序：
   - 环境变量 `WEFLOW_HTTP_TOKEN`（或 `--token-ref` 指定的环境变量名）；
   - 本机 WeFlow `config.json`（Windows：`%APPDATA%\weflow\config.json`）当前 profile 下的 `http_api_token`。

## 管理插件

在 Antigravity 自定义页面打开 [weflow-wechat](customization://weflow-wechat) 可查看详情或启用/停用本插件。
