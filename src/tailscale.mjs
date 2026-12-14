import { execFile } from 'node:child_process';

const CACHE_MS = 4000;
let cache = { at: 0, value: null };

export function parseStatus(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('tailscale status 返回不是对象');
  const self = raw.Self || {};
  const peerMap = raw.Peer || {};
  const users = raw.User || {};

  const pickUser = (id) => {
    const u = users[String(id)] || {};
    return { login: u.LoginName || '', name: u.DisplayName || u.LoginName || '' };
  };

  const norm = (n, isSelf = false) => {
    const ips = Array.isArray(n.TailscaleIPs) ? n.TailscaleIPs.filter(Boolean) : [];
    const online = isSelf ? true : !!n.Online;
    const relay = n.Relay || '';
    const curAddr = n.CurAddr || '';
    return {
      id: String(n.ID || n.HostName || ''),
      name: n.HostName || n.DNSName || '(未命名)',
      dns: (n.DNSName || '').replace(/\.$/, ''),
      os: n.OS || 'unknown',
      online,
      ips,
      ipv4: ips.find((x) => x.includes('.')) || '',
      ipv6: ips.find((x) => x.includes(':')) || '',
      user: pickUser(n.UserID),
      tags: Array.isArray(n.Tags) ? n.Tags : [],
      lastSeen: n.LastSeen || null,
      created: n.Created || null,
      relay,
      direct: !!curAddr,
      curAddr,
      exitNode: !!n.ExitNode,
      exitNodeOption: !!n.ExitNodeOption,
      rxBytes: n.RxBytes || 0,
      txBytes: n.TxBytes || 0,
      keyExpiry: n.KeyExpiry || null,
      primaryRoutes: Array.isArray(n.PrimaryRoutes) ? n.PrimaryRoutes : [],
      sshHost: n.SSH_Host || '',
      isSelf,
      country: n.Country || '',
      city: n.City || '',
    };
  };

  const devices = [norm(self, true)];
  for (const p of Object.values(peerMap)) devices.push(norm(p, false));

  return {
    mode: 'live',
    tailnet: raw.MagicDNSSuffix || raw.DNSName?.split('.').slice(1).join('.') || 'tailnet',
    selfId: String(self.ID || ''),
    devices,
  };
}

export function demoStatus(reason = '本机未安装或未登录 Tailscale，展示演示设备') {
  const mk = (id, name, os, ipv4, online, relay, tags, user, lastSeen, rx, tx, city) => ({
    ID: id, HostName: name, DNSName: `${name}.tailnet-demo.ts.net.`, OS: os,
    TailscaleIPs: [ipv4, 'fd7a:115c:a1e0::' + (1000 + id.length)],
    Online: online, Relay: relay, CurAddr: online && !relay ? '203.0.113.' + (id.length % 50 + 2) + ':41641' : '',
    Tags: tags, UserID: user, LastSeen: lastSeen, RxBytes: rx, TxBytes: tx, City: city,
    KeyExpiry: '2027-03-01T00:00:00Z',
  });
  const raw = {
    MagicDNSSuffix: 'tailnet-demo.ts.net',
    User: {
      '1': { LoginName: 'lyn@example.com', DisplayName: 'Lyn' },
      '2': { LoginName: 'family@example.com', DisplayName: '家庭成员' },
    },
    Self: mk('self', 'studio-mac', 'macOS', '100.88.12.1', true, '', ['tag:admin'], '1', '2026-12-14T03:00:00Z', 8_400_000, 3_100_000, '莆田'),
    Peer: {},
  };
  const peers = [
    mk('p1', 'home-nas', 'linux', '100.88.12.2', true, 'tok-hkg-01', ['tag:storage'], '1', '2026-12-14T03:01:00Z', 21_000_000, 9_200_000, '莆田'),
    mk('p2', 'classroom-pc', 'windows', '100.88.12.3', false, '', ['tag:class'], '2', '2026-12-13T09:20:00Z', 4_200_000, 1_100_000, '莆田'),
    mk('p3', 'work-thinkpad', 'windows', '100.88.12.4', true, '', ['tag:work'], '1', '2026-12-14T03:02:00Z', 12_000_000, 5_600_000, '福州'),
    mk('p4', 'pi-gateway', 'linux', '100.88.12.5', true, 'fra', ['tag:infra'], '1', '2026-12-14T03:02:30Z', 3_800_000, 2_400_000, '杭州'),
    mk('p5', 'ipad-study', 'iOS', '100.88.12.6', false, '', [], '2', '2026-12-12T13:10:00Z', 900_000, 400_000, '莆田'),
    mk('p6', 'ubuntu-builder', 'linux', '100.88.12.7', true, '', ['tag:ci'], '1', '2026-12-14T03:03:00Z', 6_600_000, 3_300_000, '上海'),
    mk('p7', 'old-win7-lab', 'windows', '100.88.12.8', false, '', ['tag:lab'], '2', '2026-12-10T08:00:00Z', 700_000, 200_000, '莆田'),
  ];
  for (const p of peers) raw.Peer[p.ID] = p;
  const value = parseStatus(raw);
  value.mode = 'demo';
  value.demoReason = reason;
  return value;
}

export function loadStatus({ fixture = process.env.TAILNET_STATUS_FILE, cli = 'tailscale' } = {}) {
  const now = Date.now();
  if (cache.value && now - cache.at < CACHE_MS) return Promise.resolve(cache.value);
  if (fixture) {
    return import('node:fs/promises').then(async ({ readFile }) => {
      const value = parseStatus(JSON.parse(await readFile(fixture, 'utf8')));
      cache = { at: now, value };
      return value;
    });
  }
  return new Promise((resolve) => {
    execFile(cli, ['status', '--json'], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout.trim()) {
        const value = demoStatus(err?.code === 'ENOENT' ? '本机未安装 Tailscale CLI，展示演示设备' : 'Tailscale 未登录或读取失败，展示演示设备');
        cache = { at: now, value };
        return resolve(value);
      }
      try {
        const value = parseStatus(JSON.parse(stdout));
        cache = { at: now, value };
        resolve(value);
      } catch (e) {
        const value = demoStatus('Tailscale 输出解析失败，展示演示设备');
        value.error = e.message;
        cache = { at: now, value };
        resolve(value);
      }
    });
  });
}

export function clearCache() { cache = { at: 0, value: null }; }
