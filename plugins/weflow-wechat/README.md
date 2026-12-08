# WeFlow 微信历史消息 · Antigravity 插件与技能 (`weflow-wechat`)

为 **Google Antigravity** 提供只读的电脑微信历史消息查询能力。通过本机 [WeFlow Rust CLI](https://github.com/334456777/WeFlow)（`v6.0.0` / API v2）查询会话、游标分页读取历史消息，以及按关键词和时间范围检索聊天内容。

本插件与 [dsh-super-agent-source-wechat](https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat) 共用核心实现（`config.js` / `weflow.js`），零第三方运行依赖，仅需 Node.js 24 及以上版本。

## 安装方式

### 方式一：通过源码仓库脚本安装（推荐开发者）

```powershell
npm run install:antigravity
```

脚本会将本插件镜像同步至 `~/.gemini/config/plugins/weflow-wechat`（可通过 `--plugins-dir` 或 `ANTIGRAVITY_PLUGINS_DIR` 指定目录）。

### 方式二：从 GitHub Release 解压安装

从 [Releases](https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat/releases) 下载 `weflow-wechat-antigravity-<version>.zip`，解压到 `~/.gemini/config/plugins/`，确保目录结构为 `~/.gemini/config/plugins/weflow-wechat/plugin.json`。

### 方式三：仅作为独立 Agent Skill 使用

如需在支持 Agent Skills 规范的其他客户端中使用，只需复制 `skills/weflow-wechat/` 目录到对应技能目录（如 `~/.agents/skills/weflow-wechat/` 或 `~/.gemini/config/skills/weflow-wechat/`）。

## 前置准备与令牌解析

1. 单独安装并配置 [WeFlow Rust CLI v6.0.0](https://github.com/334456777/WeFlow/releases/tag/v6.0.0)，完成微信账号目录与数据库密钥设置。
2. 启动 WeFlow 本机 HTTP API（默认监听 `127.0.0.1:18108`）：

   ```powershell
   weflow serve --api-only --host 127.0.0.1 --port 18108
   ```

3. 令牌自动解析顺序：
   - 环境变量 `WEFLOW_HTTP_TOKEN`（或 `--token-ref` 指定的环境变量名）；
   - 本机 WeFlow `config.json`（Windows：`%APPDATA%\weflow\config.json`）当前 profile 下的 `http_api_token`。

## 常用对话示例

- 「检查本机 WeFlow 微信历史服务连接和令牌状态」
- 「查找名称包含『课程』的微信群，读取最近 50 条消息」
- 「在刚才的群里搜索 2026-11-01 以来的『通知』消息，并列出时间线」

## 管理插件

在 Antigravity 自定义页面打开 [weflow-wechat](customization://weflow-wechat) 可查看详情或启用/停用本插件。
