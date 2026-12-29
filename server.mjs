import http from 'node:http';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadStatus } from './src/tailscale.mjs';
import { probeDevice, validatePorts, parsePortSpec, PORT_MAP, RISKY } from './src/probe.mjs';
import { getStore, saveStore, logActivity } from './src/store.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT || 3200);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon' };

const hits = [];
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  while (hits.length && now - hits[0] > windowMs) hits.shift();
  const count = hits.filter((h) => h.key === key).length;
  if (count >= max) return false;
  hits.push({ key, at: now });
  return true;
}

function json(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(body);
}

async function body(req, limit = 8192) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new Error('请求体过大');
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new Error('JSON 无效'); }
}

function deviceView(d, store) {
  return { ...d, favorite: !!store.favorites[d.id], note: store.notes[d.id] || '' };
}

function statsOf(devices) {
  const online = devices.filter((d) => d.online).length;
  const relayed = devices.filter((d) => d.online && !d.isSelf && d.relay).length;
  return { total: devices.length, online, offline: devices.length - online, relayed };
}

function alertsOf(devices) {
  const list = [];
  for (const d of devices) {
    if (!d.online && !d.isSelf) list.push({ level: 'info', device: d.name, text: '设备离线，可能是关机或 Tailscale 未启动' });
    if (d.online && d.relay && !d.isSelf) list.push({ level: 'low', device: d.name, text: `走 DERP 中继 ${d.relay}，延迟可能偏高` });
    if (d.tags?.length === 0 && d.online && !d.isSelf) list.push({ level: 'low', device: d.name, text: '没有 tag，建议给设备打标签便于 ACL 管理' });
  }
  return list.slice(0, 12);
}

async function api(req, res, url) {
  const store = await getStore();
  const status = await loadStatus();
  const devices = status.devices.map((d) => deviceView(d, store));

  if (url.pathname === '/api/overview' && req.method === 'GET') {
    return json(res, 200, {
      mode: status.mode, demoReason: status.demoReason || '', tailnet: status.tailnet,
      generatedAt: new Date().toISOString(), stats: statsOf(devices), alerts: alertsOf(devices),
      devices, recent: store.activity.slice(0, 10), portMap: PORT_MAP, allowedPorts: Object.keys(PORT_MAP).map(Number),
    });
  }

  const m = url.pathname.match(/^\/api\/devices\/([\w.-]+)\/(favorite|notes|probe)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const action = m[2];
    const dev = devices.find((d) => d.id === id);
    if (!dev) return json(res, 404, { error: '设备不存在' });

    if (action === 'favorite' && req.method === 'POST') {
      const b = await body(req);
      if (typeof b.value !== 'boolean') return json(res, 422, { error: 'value 必须是布尔值' });
      if (b.value) store.favorites[id] = true; else delete store.favorites[id];
      await saveStore();
      return json(res, 200, { ok: true, favorite: b.value });
    }
    if (action === 'notes' && req.method === 'POST') {
      const b = await body(req);
      if (typeof b.text !== 'string' || b.text.length > 500) return json(res, 422, { error: '备注需为 500 字以内的文本' });
      if (b.text.trim()) store.notes[id] = b.text.trim(); else delete store.notes[id];
      await saveStore();
      await logActivity('note', dev.name, b.text.trim() ? '更新备注' : '清空备注');
      return json(res, 200, { ok: true, note: store.notes[id] || '' });
    }
    if (action === 'probe' && req.method === 'POST') {
      if (!rateLimit('probe:' + id, 4, 5 * 60_000)) return json(res, 429, { error: '该设备探测过于频繁，请 5 分钟后再试' });
      const b = await body(req);
      let ports;
      try { ports = b.spec ? parsePortSpec(b.spec) : validatePorts(b.ports); } catch (e) { return json(res, 422, { error: e.message }); }
      const ip = dev.ipv4 || dev.ipv6;
      if (!ip) return json(res, 422, { error: '设备没有可探测的 IP' });
      try {
        const results = await probeDevice(ip, ports);
        await logActivity('probe', dev.name, `探测 ${ports.join(',')}，开放 ${results.filter((r) => r.open).length} 个`);
        return json(res, 200, { ip, results });
      } catch (e) {
        return json(res, 422, { error: e.message });
      }
    }
    return json(res, 405, { error: '方法不允许' });
  }

  if (url.pathname === '/api/activity' && req.method === 'GET') return json(res, 200, { activity: store.activity });
  if (url.pathname === '/api/export' && req.method === 'GET') {
    const payload = { exportedAt: new Date().toISOString(), mode: status.mode, tailnet: status.tailnet, devices, activity: store.activity };
    res.writeHead(200, {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="tailnet-${Date.now()}.json"`,
      'cache-control': 'no-store',
    });
    return res.end(JSON.stringify(payload, null, 2));
  }
  return json(res, 404, { error: '接口不存在' });
}

async function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const full = path.normalize(path.join(PUBLIC, rel));
  if (!full.startsWith(PUBLIC + path.sep) && full !== path.join(PUBLIC, 'index.html')) {
    res.writeHead(403); return res.end('forbidden');
  }
  try {
    const st = await stat(full);
    if (!st.isFile()) throw new Error('not file');
    const data = await readFile(full);
    res.writeHead(200, {
      'content-type': MIME[path.extname(full)] || 'application/octet-stream',
      'cache-control': path.extname(full) === '.html' ? 'no-store' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
    });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    return await serveStatic(req, res, url);
  } catch (e) {
    json(res, 500, { error: e.message || '服务器错误' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Tailnet Console: http://${HOST}:${PORT}`);
  console.log('只读接入 tailscale status；端口探测仅限 Tailscale/私有网段。');
});
