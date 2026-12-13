# DSH Super Agent · 微信历史消息（DSH & Antigravity）

**DSH Super Agent 系列 · 第 01 部分**

为 **DeepSeek Harness（DSH）** 与 **Google Antigravity** 提供只读的微信历史读取插件与技能。通过本机 [WeFlow Rust CLI](https://github.com/334456777/WeFlow) 查询会话、分页读取历史消息和搜索聊天内容。

模型根据返回的消息、发送者、时间和引用自行完成任务提取、归并和去重。查询按需执行，任务判断与读取源解耦。

## 安装

### DeepSeek Harness（DSH）

兼容 DSH `>=0.2.2-rc.1 <0.4.0-0`，以 `0.2.2-rc.3` 与 `0.3.0-rc.1` 为 SDK 验证基线。运行时使用 DSH 提供的 SDK，要求 Node 24 及以上。真实历史读取使用 Windows 和 WeFlow Rust CLI `v6.0.0`（API v2）核验。

下载 [v0.2.1 安装包](https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat/releases/tag/v0.2.1)，在 DSH 插件管理页安装 `.tgz`。Desktop 选择 `desktop` profile。也可从终端安装：

```powershell
dsh plugin --profile desktop add "https://github.com/LeoAndJellyfish/dsh-super-agent-source-wechat/releases/download/v0.2.1/dsh-super-agent-source-wechat-0.2.1.tgz"
```

安装后在插件管理页启用「微信历史消息」。

### Google Antigravity（插件 & Agent Skill）

仓库 [plugins/weflow-wechat/](plugins/weflow-wechat/README.md) 提供零第三方依赖的 Antigravity 原生插件与 `SKILL.md` 技能包（要求 Node 24 及以上）：

- **从源码一键安装至本机 `~/.gemini/config/plugins/weflow-wechat`**：

  ```powershell
  npm run install:antigravity
  ```

- **从 GitHub Release 压缩包安装**：下载 `weflow-wechat-antigravity-0.2.1.zip`，解压到 `~/.gemini/config/plugins/`（确保路径为 `~/.gemini/config/plugins/weflow-wechat/plugin.json`）。
- **仅作为独立 Agent Skill 使用**：复制 `plugins/weflow-wechat/skills/weflow-wechat/` 到任意兼容 [Agent Skills](https://agentskills.io/specification) 的技能目录（如 `~/.gemini/config/skills/weflow-wechat/` 或 `~/.agents/skills/weflow-wechat/`）。

Antigravity 会自动发现全局插件目录中的 `weflow-wechat` 并暴露技能 [weflow-wechat](plugins/weflow-wechat/skills/weflow-wechat/SKILL.md)。

## 连接 WeFlow

1. 单独安装 [WeFlow Rust CLI v6.0.0](https://github.com/334456777/WeFlow/releases/tag/v6.0.0)，按照其 [Windows 说明](https://github.com/334456777/WeFlow/blob/v6.0.0/docs/zh-CN/README.md) 配置微信账号目录和数据库密钥。Windows 首次取钥需要管理员权限及重新登录微信。
2. 在启动 WeFlow 的终端设置环境变量 `WEFLOW_HTTP_TOKEN`，值为自行生成的随机 ASCII 令牌，然后启动本机 API：

   ```powershell
   weflow serve --api-only --host 127.0.0.1 --port 18108
   ```

   WeFlow 也支持在自身配置中保存 `http_api_token`；选择该方式时，DSH 使用同一令牌。
3. **DSH 凭据配置**：在 DSH 凭据管理中保存名为 `WEFLOW_HTTP_TOKEN` 的凭据，值与 WeFlow API 令牌相同；插件每次查询从 DSH 凭据服务读取最新值。
4. **Antigravity 令牌解析**：CLI 脚本优先读取环境变量 `WEFLOW_HTTP_TOKEN`（或 `--token-ref` 指定变量）；未设置时自动读取本机 WeFlow `config.json`（Windows：`%APPDATA%\weflow\config.json`）当前 profile 下的 `http_api_token`。
5. 在 DSH 或 Antigravity 对话中要求检查微信连接，再列出会话。DSH 工具 `wechat_status` / `wechat_sessions` 与 Antigravity 技能命令 `weflow-query.mjs status` / `sessions` 均可用于确认历史查询正常。

| 配置项 | 默认值 | 用途 |
| --- | --- | --- |
| `endpoint` | `http://127.0.0.1:18108` | 本机 HTTP 地址，支持字面 `127.0.0.1` 和 `[::1]` |
| `tokenRef` | `WEFLOW_HTTP_TOKEN` | DSH 凭据名称 / Antigravity 环境变量名 |
| `timeoutMs` | `15000` | 单次 HTTP 请求超时，单位为毫秒 |

## 工具

| 工具 | 参数与结果 |
| --- | --- |
| `wechat_status` | 检查服务可达性，返回服务和 API 版本 |
| `wechat_sessions` | 可选 `keyword`、`limit`、`offset`；返回会话 ID、名称、时间和下一页偏移 |
| `wechat_messages` | 必填 `sessionId`；可选 `limit` 和 `before`、`after`、`since` 中的一项；返回消息及分页游标 |
| `wechat_search` | 必填 `sessionId`、`keyword`；可选 `start`、`end`、`limit`、`offset`；返回单会话搜索结果和下一页偏移 |

消息和搜索默认每页 50 条，最多 100 条，按新到旧返回。`before=olderCursor` 读取更早的一页；`after=newerCursor` 读取紧接游标之后的一页。`since` 按微信排序位置定位到指定 Unix 秒附近，再从该处读取一页。搜索的 `start`、`end` 为包含边界的 Unix 秒，接受 1 至 2147483647。

`pageFull` 表示已读满一页，满页时继续查询，直到出现短页或空页。会话关键词在最近 5000 个会话内匹配名称或 ID；`sourceTruncated` 标记扫描截断，`matchedCount` 为该范围内的匹配数。会话列表读取名称和标识，消息正文通过消息工具读取。单次 HTTP 响应上限为 4 MiB。

消息保留 `serverId`、`localId`、`messageKey`、`_cursor` 和引用正文。`serverId` 保持十进制字符串，其他超出 JavaScript 安全整数范围的数字也按字符串返回。相同文本的多条消息分别保留。图片、语音和文件返回上游可解析的文字内容及类型。

## 对话示例

- 「查一下微信连接状态。」
- 「找到名称里有课程的微信群，读取最近 50 条消息。」
- 「在刚才的群里搜索报告，按时间列出老师提出的要求，并标注消息出处。」
- 「继续读取更早的消息，结合已有结果整理任务，合并你判断重复的事项。」

查询结果通过 DSH 工具进入会话记录，并交给该会话所选模型。请根据读取范围选择合适的模型服务。API 令牌放在 HTTP Authorization 请求头，插件结果保留选定消息字段。

## 开发与验证

仓库包含原生 ESM JavaScript，使用 Node 24 执行 API 测试、语法检查和安装包检查：

```shell
npm test
npm run check:syntax
npm run check:package
```

API 测试使用合成数据和临时本机 HTTP 服务。在已安装 DSH Desktop 的 Windows 机器上，可进一步使用实际 SDK 验证工具注册、结果渲染及卸载清理：

```powershell
npm run test:host
```

安装目录可通过 `DSH_INSTALL_DIR` 指定。GitHub CI 在 Linux、Windows 上分别安装上述两个版本的 SDK，执行全部 API 与 Antigravity 单元/CLI 测试、5 项宿主测试、语法和双发行包（`.tgz` 与 `.zip`）核验。`.tgz`、`weflow-wechat-antigravity-<version>.zip` 与 `SHA256SUMS` 保存为 CI 产物。发布步骤见 [发布流程](docs/releasing.md)。

## 系列路线

| 部分 | 插件职责 | 状态 |
| --- | --- | --- |
| 01 · 微信历史源 | 为 DSH 提供历史会话、消息与搜索工具 | 当前仓库 |
| 微信通道 | [dsh-wechat-plugin](https://github.com/xcisxc29/dsh-wechat) 接收指令、路由会话、回传结果和主动推送 | 第三方集成组件 |
| 定时通知 | DSH Schedule 投递指令，模型调用历史源和通道的 `notify_wechat` | 待联合验收 |
| 更多平台 | QQ、Slack、Telegram 和邮箱接入 | 规划中 |

各插件独立安装，任务理解与判断由 DSH 会话中的模型完成。

## 许可证与上游

本插件采用 [MIT 许可证](LICENSE)。WeFlow Rust CLI 为独立安装的上游项目，本仓库发布 DSH 适配代码。WeFlow 的数据库取钥、服务运行和微信版本兼容性以其项目说明为准。
