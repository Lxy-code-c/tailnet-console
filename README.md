# Tailnet Console

一个**长得像 Tailscale 管理后台、用起来比它多一点东西**的自托管控制台：直接读本机 `tailscale status --json`，把 tailnet 里的机器、在线状态、连接路径、标签、流量收进一个网页，再加端口雷达、拓扑图、风险告警和本机备注。

![Machines 页面](docs/screenshot-machines.png)

> 不是 Tailscale 官方产品，也不是 VPN 客户端。它不代理流量、不做 NAT 穿透、不改路由和 ACL，只做「看清自己的 tailnet」和「探测设备服务」。

## 30 秒跑起来

```bash
bash run.sh
# 打开 http://127.0.0.1:3200
```

要求 Node.js ≥ 22，无任何 npm 依赖。本机没装或没登录 Tailscale 时自动进入**演示模式**，页面顶部会明确标注，不会假装连着。

真实模式：先装好 Tailscale 并 `tailscale up`，确认 `tailscale status --json` 能输出，再刷新页面即可。也可以用 `TAILNET_STATUS_FILE=/path/status.json` 指向一份保存下来的状态做离线演示。

## 它有什么

| 模块 | 能做什么 |
| --- | --- |
| Machines | 复刻 Tailscale 后台的设备表：Machine / Owner / IP / OS / Connection / Last seen / Status，支持搜索、在线筛选、系统筛选、收藏、排序 |
| 设备抽屉 | 详情、Tag、IPv4/IPv6、直连或 DERP、流量、密钥到期、本机备注、一键探测 |
| 服务雷达 | 对指定设备做 TCP 端口探测：内置 14 个常用端口，也可自己写 `5310` 或 `9000-9005`（一次最多 32 个），开放/关闭/握手耗时/Banner 一次列出 |
| 拓扑 | 本机居中，直连实线、DERP 虚线、离线灰线，点节点直接开详情 |
| 告警 | 离线、走 DERP、没有 Tag 的设备自动提示；扫描到 Telnet/SMB/RDP/VNC 会标红 |
| 活动 | 探测与备注操作留痕，只写本机 |
| 导出 | 一键导出设备、标签、备注、活动为 JSON |
| 主题 | 亮/暗双主题，三档响应式（桌面 / 平板 / 手机） |

## 安全边界（重要）

这是一个会主动发起 TCP 连接的工具，所以限制是硬编码的：

- 探测目标**只能来自当前 tailnet 设备**，接口不接受用户手填 IP。
- 仅允许 Tailscale `100.64/10`、RFC1918（`10/8`、`172.16/12`、`192.168/16`）、Tailscale IPv6 `fd7a:115c:a1e0::/48` 与 `fe80::/10`；回环与公网一律拒绝。
- 端口白名单 14 个，单次最多 12 个；每台设备 5 分钟最多 4 次探测。
- 不调用 shell、不调用 nmap，不用 `child_process` 拼接命令；只 `execFile('tailscale', ['status','--json'])` 读取状态。
- 默认只监听 `127.0.0.1`。要放到局域网给别的设备访问，请自己加反向代理与登录鉴权，别裸奔到公网。
- 备注与收藏只写本机 `data/store.json`，不上传任何服务器。

## 测试

```bash
bash scripts/smoke.sh     # 启临时端口跑接口闭环，结束自动清理
node --test tests/core.test.mjs
```

覆盖：状态归一化、演示模式标记、私网判定（含回环/公网拒绝）、端口白名单与数量上限、非私网目标拒绝探测、接口读写、路径穿越。

## 目录

```
server.mjs              HTTP 服务、静态资源、API、CSP
src/tailscale.mjs       读取/解析 tailscale status，演示数据
src/probe.mjs           私网校验、端口白名单、TCP 探测
src/store.mjs           本机备注/收藏/活动（原子写）
public/                 原生 ES Modules 前端，无构建步骤
tests/core.test.mjs     核心安全测试
scripts/smoke.sh        接口冒烟
```

## 和 Tailscale 的关系

界面布局、设备表字段和「直连 / DERP」表达方式参考 Tailscale 管理后台，方便熟悉它的人零成本上手；代码、数据与实现全部独立，不含 Tailscale 商标资源。需要真正的组网、MagicDNS、Taildrop、ACL 下发，请用 Tailscale 官方客户端。

## License

MIT
