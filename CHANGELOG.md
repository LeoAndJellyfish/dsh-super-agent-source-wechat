# 更新记录

## 0.1.0 — 2026-11-13

DSH Super Agent 系列第 01 部分：微信历史消息读取源。

- 提供 `wechat_status`、`wechat_sessions`、`wechat_messages` 和 `wechat_search` 四个 DSH 原生工具。
- 对接本机 WeFlow Rust CLI API v2，支持按会话读取、游标分页、关键词和时间范围搜索。
- 保留消息标识、引用内容和大整数精度；相同文本的消息分别返回。
- 通过 DSH 凭据服务读取 API 令牌，限定本机 HTTP 地址和只读查询路由。
- 提供中英文插件信息、图标、13 项 API 测试及 3 项实际 DSH SDK 测试。
