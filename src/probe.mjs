import net from 'node:net';

export const PORT_MAP = {
  22: 'SSH', 23: 'Telnet', 53: 'DNS', 80: 'HTTP', 443: 'HTTPS', 445: 'SMB',
  3000: 'HTTP 开发', 3389: 'RDP', 5000: 'HTTP 开发', 5900: 'VNC',
  8000: 'HTTP 开发', 8080: 'HTTP 代理', 8443: 'HTTPS 备用', 9100: '打印机',
};
export const ALLOWED_PORTS = Object.keys(PORT_MAP).map(Number);
export const RISKY = new Set([23, 445, 3389, 5900]);

// 只允许 Tailscale CGNAT / 私有网段：设备 IP 只能来自 tailscale status，不接受用户任意地址。
export function isPrivateTarget(ip) {
  if (typeof ip !== 'string' || !net.isIP(ip)) return false;
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // Tailscale 100.64/10
    if (a === 127) return false; // 不扫描本机回环
    return false;
  }
  const low = ip.toLowerCase();
  return low.startsWith('fd7a:115c:a1e0:') || low.startsWith('fe80:');
}

// 预设端口只是"常用清单"，不是白名单：自己的服务常年在 5310、9001 这种端口上，
// 雷达里没有就只能干瞪眼。所以任意 1..65535 都允许，只限一次的数量——
// 目标仍然被 isPrivateTarget 钉死在 tailnet/私网设备上，不会变成公网扫描器。
export const MAX_PORTS_PER_SCAN = 32;

export function validatePorts(ports, max = MAX_PORTS_PER_SCAN) {
  if (!Array.isArray(ports) || ports.length === 0) throw new Error('请至少选择一个端口');
  const clean = [...new Set(ports.map(Number))];
  if (clean.length > max) throw new Error(`一次最多 ${max} 个端口`);
  for (const p of clean) {
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error(`端口 ${p} 不在 1..65535 范围内`);
  }
  return clean.sort((a, b) => a - b);
}

// "8081, 9000-9002" → [8081, 9000, 9001, 9002]；写错就整条拒绝，不做"猜你想要"。
export function parsePortSpec(spec, max = MAX_PORTS_PER_SCAN) {
  const raw = String(spec || '').trim();
  if (!raw) throw new Error('端口表达式为空');
  const out = [];
  for (const part of raw.split(/[,，\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d{1,5})(?:-(\d{1,5}))?$/);
    if (!m) throw new Error(`看不懂这一段：${part}（支持 8081 或 9000-9005）`);
    const start = Number(m[1]);
    const end = m[2] ? Number(m[2]) : start;
    if (end < start) throw new Error(`${part} 的结束端口比开始端口小`);
    if (end - start > 100) throw new Error(`${part} 一次展开超过 100 个端口，请拆开写`);
    for (let p = start; p <= end; p++) out.push(p);
  }
  return validatePorts(out, max);
}

function tcpProbe(ip, port, timeout = 1200) {
  return new Promise((resolve) => {
    const started = Date.now();
    const socket = new net.Socket();
    let banner = '';
    let settled = false;
    const done = (open, error = '') => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ip, port, open, ms: Date.now() - started, banner: banner.slice(0, 120), error });
    };
    socket.setTimeout(timeout);
    socket.once('connect', () => {
      if ([80, 3000, 5000, 8000, 8080].includes(port)) {
        socket.write(`HEAD / HTTP/1.0\r\nHost: ${ip}\r\nUser-Agent: TailnetConsole/1.0\r\n\r\n`);
      }
      setTimeout(() => done(true), 180);
    });
    socket.on('data', (d) => { banner += d.toString('utf8').replace(/[^\x20-\x7e]/g, ' '); });
    socket.on('timeout', () => done(false, '超时'));
    socket.on('error', (e) => done(false, e.code || '连接失败'));
    socket.connect(port, ip);
  });
}

export async function probeDevice(ip, ports, concurrency = 6) {
  if (!isPrivateTarget(ip)) throw new Error('目标不是 Tailscale/私有网段，拒绝探测');
  const results = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(concurrency, ports.length) }, async () => {
    while (i < ports.length) {
      const p = ports[i++];
      results.push(await tcpProbe(ip, p));
    }
  });
  await Promise.all(workers);
  return results.sort((a, b) => a.port - b.port).map((r) => ({ ...r, service: PORT_MAP[r.port] || '自定义端口', risky: RISKY.has(r.port) && r.open }));
}
