# 更新记录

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
