# CHANGELOG

## 1.0.0 — 2026-12-14
- Tailscale 管理后台风格的设备表：Machine / Owner / IP / OS / Connection / Last seen / Status。
- 真实读取 `tailscale status --json`；无 CLI/未登录自动进入明确标注的演示模式。
- 扩展：端口雷达（白名单 + 私网限制 + 限流）、拓扑图、风险告警、收藏与备注、活动记录、JSON 导出。
- 亮/暗主题、三档响应式、移动端侧栏。
- 0 npm 依赖；6 组核心测试 + 接口冒烟。
