const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { data: null, view: 'machines', q: '', online: 'all', os: 'all', sort: 'name', favOnly: false, selected: new Set(), scanDevice: null, scanPorts: new Set([22, 80, 443, 445, 3389, 8080]), drawerId: null };

const OS = { macOS: ['', 'M'], windows: ['', 'W'], linux: ['', 'L'], iOS: ['', 'i'], android: ['', 'A'], freebsd: ['', 'F'] };
const osIcon = (os) => OS[os]?.[1] || '▣';

function humanBytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(i ? 1 : 0) + ' ' + u[i];
}
function relTime(t) {
  if (!t) return '—';
  const d = new Date(t); if (Number.isNaN(d.getTime())) return '—';
  const s = Math.max(0, (Date.now() - d) / 1000);
  if (s < 60) return '刚刚';
  if (s < 3600) return Math.floor(s / 60) + ' 分钟前';
  if (s < 86400) return Math.floor(s / 3600) + ' 小时前';
  if (s < 86400 * 30) return Math.floor(s / 86400) + ' 天前';
  return d.toLocaleDateString('zh-CN');
}
function fullTime(t) {
  if (!t) return '—'; const d = new Date(t); return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN');
}
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}
function fmtRelay(d) {
  if (d.isSelf) return { text: '本机', sub: d.ipv4 || d.ips[0] || '' };
  if (!d.online) return { text: '离线', sub: d.relay ? '上次 ' + d.relay : '未连接' };
  if (d.relay) return { text: 'DERP', sub: d.relay };
  return { text: '直连', sub: d.curAddr || 'P2P' };
}

async function api(path, opts) {
  const res = await fetch(path, { headers: { 'content-type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `请求失败 ${res.status}`);
  return data;
}

async function load(showToast = false) {
  try {
    const data = await api('/api/overview');
    state.data = data;
    renderAll();
    if (showToast) toast('已刷新 tailscale status');
  } catch (e) {
    $('#deviceRows').innerHTML = `<tr><td colspan="8"><div class="empty"><b>加载失败</b>${esc(e.message)}<br><button class="btn ghost" onclick="location.reload()">重试</button></div></td></tr>`;
    $('#banner').className = 'banner error'; $('#banner').textContent = '无法读取数据：' + e.message;
  }
}

function renderAll() {
  const d = state.data; if (!d) return;
  $('#navCount').textContent = d.devices.length;
  const pill = $('#sourcePill');
  pill.className = 'source-pill ' + (d.mode === 'live' ? 'live' : 'demo');
  pill.querySelector('span').textContent = d.mode === 'live' ? '已连接 Tailscale' : '演示数据';
  const banner = $('#banner');
  if (d.mode !== 'live') {
    banner.className = 'banner demo'; banner.innerHTML = `<b>演示模式</b><span>${esc(d.demoReason || '未连接 Tailscale')}。装好并登录 Tailscale 后刷新即可看到真实设备。</span>`;
  } else if (d.demoReason) {
    banner.className = 'banner error'; banner.textContent = d.demoReason;
  } else banner.className = 'banner hidden';
  renderStats(); renderOSChips(); renderRows(); renderScanDevices(); renderTopology(); renderActivity(); renderSettings();
}

function renderStats() {
  const s = state.data.stats;
  $('#stats').innerHTML = [
    ['Machines', s.total, '台设备在 tailnet'],
    ['Online', s.online, `${s.offline} 台离线`],
    ['Via DERP', s.relayed, '走中继的在线设备'],
    ['Alerts', state.data.alerts.length, '需要留意的项'],
  ].map(([k, v, sub]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="sub">${sub}</div></div>`).join('');
}

function renderOSChips() {
  const osList = [...new Set(state.data.devices.map((d) => d.os).filter(Boolean))];
  $('#osChips').innerHTML = `<button class="chip ${state.os === 'all' ? 'on' : ''}" data-os="all">全部系统</button>` +
    osList.map((o) => `<button class="chip ${state.os === o ? 'on' : ''}" data-os="${esc(o)}">${osIcon(o)} ${esc(o)}</button>`).join('') +
    `<button class="chip ${state.favOnly ? 'on' : ''}" data-fav="1">★ 收藏</button>`;
  $$('#osChips .chip').forEach((b) => b.onclick = () => {
    if (b.dataset.fav) state.favOnly = !state.favOnly; else state.os = b.dataset.os;
    renderOSChips(); renderRows();
  });
}

function filtered() {
  let list = state.data.devices.slice();
  const q = state.q.trim().toLowerCase();
  if (q) list = list.filter((d) => [d.name, d.dns, d.ipv4, d.ipv6, d.os, d.user.name, d.user.login, ...(d.tags || [])].join(' ').toLowerCase().includes(q));
  if (state.online !== 'all') list = list.filter((d) => state.online === 'online' ? d.online : !d.online);
  if (state.os !== 'all') list = list.filter((d) => d.os === state.os);
  if (state.favOnly) list = list.filter((d) => d.favorite);
  list.sort((a, b) => {
    if (state.sort === 'last') return new Date(b.lastSeen || 0) - new Date(a.lastSeen || 0);
    if (state.sort === 'traffic') return (b.rxBytes + b.txBytes) - (a.rxBytes + a.txBytes);
    if (state.sort === 'risk') return Number(!!(b.online && b.relay)) - Number(!!(a.online && a.relay)) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
  return list;
}

function renderRows() {
  const list = filtered();
  $('#listCount').textContent = `${list.length} / ${state.data.devices.length} 台`;
  $('#footInfo').textContent = `显示 ${list.length} 台，共 ${state.data.devices.length} 台`;
  if (!list.length) {
    $('#deviceRows').innerHTML = '<tr><td colspan="8"><div class="empty"><b>没有匹配的设备</b>换个关键词，或把筛选切回“全部”。</div></td></tr>';
    return;
  }
  $('#deviceRows').innerHTML = list.map((d) => {
    const c = fmtRelay(d);
    const tags = (d.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
    return `<tr data-id="${esc(d.id)}" class="${d.isSelf ? 'self' : ''}">
      <td class="check"><input type="checkbox" ${state.selected.has(d.id) ? 'checked' : ''} aria-label="选择 ${esc(d.name)}"></td>
      <td><div class="machine"><div class="os-ico">${osIcon(d.os)}</div><div><div class="m-name">${esc(d.name)} ${d.isSelf ? '<span class="tag">本机</span>' : ''}</div><div class="m-dns">${esc(d.dns || '—')} ${tags}</div></div></div></td>
      <td><div>${esc(d.user.name || d.user.login || '—')}</div><div class="muted tiny">${esc(d.user.login || '')}</div></td>
      <td class="mono">${esc(d.ipv4 || d.ips?.[0] || '—')}</td>
      <td>${osIcon(d.os)} ${esc(d.os)}</td>
      <td><div class="conn"><b>${esc(c.text)}</b><span>${esc(c.sub)}</span></div></td>
      <td><span title="${esc(fullTime(d.lastSeen))}">${d.online ? '现在' : relTime(d.lastSeen)}</span></td>
      <td><span class="status ${d.online ? 'on' : 'off'}"><i></i>${d.online ? 'Online' : 'Offline'}</span></td>
    </tr>`;
  }).join('');
  $$('#deviceRows tr[data-id]').forEach((tr) => {
    tr.onclick = (e) => { if (e.target.matches('input[type=checkbox]')) return; openDrawer(tr.dataset.id); };
    const cb = tr.querySelector('input'); if (cb) cb.onchange = () => {
      if (cb.checked) state.selected.add(tr.dataset.id); else state.selected.delete(tr.dataset.id);
    };
  });
}

function openDrawer(id) {
  const d = state.data.devices.find((x) => x.id === id); if (!d) return;
  state.drawerId = id;
  $('#dTitle').textContent = d.name;
  $('#dSub').textContent = d.dns || '(无 MagicDNS 名)';
  $('#dBadges').innerHTML = [
    `<span class="status ${d.online ? 'on' : 'off'}"><i></i>${d.online ? 'Online' : 'Offline'}</span>`,
    d.isSelf ? '<span class="tag">本机</span>' : '',
    ...(d.tags || []).map((t) => `<span class="tag">${esc(t)}</span>`),
    d.exitNode ? '<span class="tag">Exit Node</span>' : '',
  ].join('');
  const c = fmtRelay(d);
  $('#dKv').innerHTML = [
    ['IP', `<span class="mono">${esc(d.ipv4 || '—')}</span><br><span class="mono">${esc(d.ipv6 || '')}</span>`],
    ['Owner', esc(d.user.name || '—') + `<br><span class="muted">${esc(d.user.login || '')}</span>`],
    ['OS', esc(d.os)],
    ['Connection', `${esc(c.text)}<br><span class="muted">${esc(c.sub)}</span>`],
    ['Last seen', fullTime(d.lastSeen)],
    ['Key expiry', d.keyExpiry ? fullTime(d.keyExpiry) : '—'],
    ['Traffic', `↓ ${humanBytes(d.rxBytes)} · ↑ ${humanBytes(d.txBytes)}`],
    ['Relay', d.relay || '—'],
  ].map(([k, v]) => `<div class="k">${k}</div><div class="v">${v}</div>`).join('');
  $('#favBtn').textContent = d.favorite ? '★ 已收藏' : '☆ 收藏';
  $('#favBtn').classList.toggle('primary', !!d.favorite);
  $('#noteBox').value = d.note || '';
  $('#noteCount').textContent = `${(d.note || '').length}/500`;
  $('#miniScan').classList.add('hidden');
  $('#miniResult').innerHTML = '';
  renderMiniPorts();
  $('#drawer').classList.remove('hidden'); $('#drawerMask').classList.remove('hidden');
}
function closeDrawer() {
  state.drawerId = null; $('#drawer').classList.add('hidden'); $('#drawerMask').classList.add('hidden');
}

function renderMiniPorts() {
  const ports = [22, 80, 443, 3000, 445, 3389, 5000, 8080, 8443, 5900];
  $('#miniPorts').innerHTML = ports.map((p) => `<label><input type="checkbox" value="${p}" ${state.scanPorts.has(p) ? 'checked' : ''}>${p}</label>`).join('');
  $$('#miniPorts input').forEach((i) => i.onchange = () => { i.checked ? state.scanPorts.add(+i.value) : state.scanPorts.delete(+i.value); });
}

async function doProbe(deviceId, ports, target) {
  const btn = target; btn.disabled = true; const old = btn.textContent; btn.textContent = '探测中…';
  try {
    const res = await api(`/api/devices/${encodeURIComponent(deviceId)}/probe`, { method: 'POST', body: JSON.stringify({ ports }) });
    return res;
  } finally { btn.disabled = false; btn.textContent = old; }
}

$('#drawerProbe').onclick = () => { $('#miniScan').classList.remove('hidden'); };
$('#miniScanBtn').onclick = async () => {
  const ports = $$('#miniPorts input:checked').map((i) => +i.value);
  if (!ports.length) return toast('至少选一个端口');
  try {
    const r = await doProbe(state.drawerId, ports, $('#miniScanBtn'));
    $('#miniIp').textContent = r.ip;
    $('#miniResult').innerHTML = `<table class="res-table"><tbody>${r.results.map((x) => `<tr><td class="mono">${x.port}</td><td>${esc(x.service)}</td><td class="${x.open ? 'open-b' : 'closed-b'}">${x.open ? '开放' : '关闭'}</td><td class="muted">${x.ms}ms</td></tr>`).join('')}</tbody></table>`;
    toast('探测完成，结果不写入 tailnet');
  } catch (e) { toast(e.message); }
};

$('#favBtn').onclick = async () => {
  const d = state.data.devices.find((x) => x.id === state.drawerId); if (!d) return;
  const value = !d.favorite;
  try { await api(`/api/devices/${encodeURIComponent(d.id)}/favorite`, { method: 'POST', body: JSON.stringify({ value }) }); d.favorite = value; openDrawer(d.id); renderRows(); toast(value ? '已收藏' : '已取消收藏'); } catch (e) { toast(e.message); }
};
$('#noteSave').onclick = async () => {
  const d = state.data.devices.find((x) => x.id === state.drawerId); if (!d) return;
  try { const r = await api(`/api/devices/${encodeURIComponent(d.id)}/notes`, { method: 'POST', body: JSON.stringify({ text: $('#noteBox').value }) }); d.note = r.note; toast('备注已保存在本机'); renderRows(); loadActivity(); } catch (e) { toast(e.message); }
};
$('#noteBox').oninput = () => $('#noteCount').textContent = `${$('#noteBox').value.length}/500`;
$('#copyBtn').onclick = async () => { const d = state.data.devices.find((x) => x.id === state.drawerId); try { await navigator.clipboard.writeText(d?.ipv4 || ''); toast('IP 已复制'); } catch { toast('复制失败，请手动选择'); } };
$('#drawerClose').onclick = closeDrawer; $('#drawerMask').onclick = closeDrawer;

function renderScanDevices() {
  const sel = $('#scanDevice');
  const list = state.data.devices.filter((d) => d.ipv4 || d.ipv6);
  sel.innerHTML = list.map((d) => `<option value="${esc(d.id)}">${esc(d.name)} · ${esc(d.ipv4 || d.ipv6)}</option>`).join('');
  if (state.scanDevice && list.some((d) => d.id === state.scanDevice)) sel.value = state.scanDevice;
  else state.scanDevice = list[0]?.id || null;
  renderPortGrid();
}
function renderPortGrid() {
  const extras = [...state.scanPorts].filter((p) => !state.data.allowedPorts.includes(p)).sort((a, b) => a - b);
  const chip = (p, name) => `<label class="${state.scanPorts.has(p) ? 'on' : ''}"><input type="checkbox" value="${p}" ${state.scanPorts.has(p) ? 'checked' : ''}> ${p} <span class="muted">${esc(name || '')}</span></label>`;
  $('#portGrid').innerHTML = extras.map((p) => chip(p, '自定义')).join('') + state.data.allowedPorts.map((p) => `<label class="${state.scanPorts.has(p) ? 'on' : ''}"><input type="checkbox" value="${p}" ${state.scanPorts.has(p) ? 'checked' : ''}> ${p} <span class="muted">${esc(state.data.portMap[p] || '')}</span></label>`).join('');
  $$('#portGrid input').forEach((i) => i.onchange = () => {
    const p = +i.value; i.checked ? state.scanPorts.add(p) : state.scanPorts.delete(p);
    i.parentElement.classList.toggle('on', i.checked);
    i.parentElement.classList.toggle('on', i.checked);
  });
}
$('#scanDevice').onchange = (e) => { state.scanDevice = e.target.value; };
// 自定义端口：表达式交给后端同一套解析（parsePortSpec），前端只负责把它记进集合。
// 先在前端做同样的语法检查，避免只为了报个格式错就去打一次接口。
function parsePortSpecLocal(spec) {
  const raw = String(spec || '').trim();
  if (!raw) throw new Error('端口表达式为空');
  const out = [];
  for (const part of raw.split(/[,，\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d{1,5})(?:-(\d{1,5}))?$/);
    if (!m) throw new Error(`看不懂这一段：${part}（支持 8081 或 9000-9005）`);
    const start = Number(m[1]); const end = m[2] ? Number(m[2]) : start;
    if (end < start) throw new Error(`${part} 的结束端口比开始端口小`);
    if (end - start > 100) throw new Error(`${part} 一次展开超过 100 个端口，请拆开写`);
    for (let p = start; p <= end; p++) {
      if (p < 1 || p > 65535) throw new Error(`端口 ${p} 不在 1..65535 范围内`);
      out.push(p);
    }
  }
  return out;
}

$('#customAdd').onclick = () => {
  try {
    const list = parsePortSpecLocal($('#customPorts').value);
    const merged = new Set([...state.scanPorts, ...list]);
    if (merged.size > 32) throw new Error(`一次最多 32 个端口，现在会变成 ${merged.size} 个`);
    state.scanPorts = merged;
    renderPortGrid();
    $('#customHint').textContent = `已加入 ${list.length} 个（共 ${merged.size} 个）`;
    $('#customPorts').value = '';
  } catch (e) {
    $('#customHint').textContent = e.message;
  }
};

$('#quickPorts').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const sets = { common: [22, 80, 443, 445, 3389, 8080], web: [80, 443, 3000, 5000, 8000, 8080, 8443, 9100], remote: [22, 3389, 5900, 23], all: state.data.allowedPorts };
  state.scanPorts = new Set(sets[b.dataset.set]);
  $$('#quickPorts button').forEach((x) => x.classList.toggle('on', x === b));
  renderPortGrid();
};
$('#scanBtn').onclick = async () => {
  if (!state.scanDevice) return toast('没有可探测的设备');
  const ports = [...state.scanPorts];
  if (!ports.length) return toast('至少选一个端口');
  $('#scanBtn').disabled = true; $('#scanBtn').textContent = '探测中…';
  $('#scanStatus').textContent = '正在发起 TCP 连接，最多等待约 1.5 秒/端口…';
  try {
    const r = await doProbe(state.scanDevice, ports, $('#scanBtn'));
    const dev = state.data.devices.find((d) => d.id === state.scanDevice);
    const open = r.results.filter((x) => x.open);
    $('#scanStatus').innerHTML = `目标 <b>${esc(dev.name)}</b>（${esc(r.ip)}）· 开放 <b>${open.length}</b> / ${r.results.length}`;
    $('#scanResults').innerHTML = `<table class="res-table"><thead><tr><th>端口</th><th>服务</th><th>状态</th><th>握手</th><th>Banner / 错误</th></tr></thead><tbody>` +
      r.results.map((x) => `<tr><td class="mono">${x.port}</td><td>${esc(x.service)} ${x.risky ? '<span class="pill-risk">风险</span>' : ''}</td><td class="${x.open ? 'open-b' : 'closed-b'}">${x.open ? '开放' : '关闭'}</td><td class="muted">${x.ms}ms</td><td class="mono muted">${esc(x.banner || x.error || '—')}</td></tr>`).join('') + '</tbody></table>';
    if (r.results.some((x) => x.risky)) $('#scanResults').prepend(Object.assign(document.createElement('div'), { className: 'banner error', textContent: '发现高风险端口（Telnet/SMB/RDP/VNC 等），建议确认是否真的需要暴露给整个 tailnet。' }));
    loadActivity();
  } catch (e) { $('#scanStatus').textContent = e.message; }
  finally { $('#scanBtn').disabled = false; $('#scanBtn').textContent = '开始探测'; }
};

function renderTopology() {
  const devices = state.data.devices;
  const self = devices.find((d) => d.isSelf) || devices[0];
  const W = 900, H = 520, cx = W / 2, cy = H / 2;
  const peers = devices.filter((d) => d !== self);
  const n = Math.max(peers.length, 1);
  const nodes = peers.map((d, i) => {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const r = Math.min(200, 120 + n * 8);
    return { d, x: cx + Math.cos(ang) * r * 1.55, y: cy + Math.sin(ang) * r };
  });
  const line = (x1, y1, x2, y2, d) => {
    const cls = !d.online ? 'off' : d.relay ? 'relay' : 'direct';
    return `<path class="tline ${cls}" d="M${x1},${y1} L${x2},${y2}"/>`;
  };
  const node = (x, y, d, center = false) => `<g class="tnode ${center ? 'tcenter' : ''}" data-id="${esc(d.id)}" transform="translate(${x - 74},${y - 24})">
    <rect width="148" height="48" rx="9"/><text x="12" y="20">${esc(d.name)}</text><text class="sub" x="12" y="36">${esc(d.os)} · ${d.online ? (d.relay ? 'DERP' : '直连') : '离线'}</text>
    <circle cx="136" cy="12" r="4" fill="${d.online ? (d.relay ? 'var(--amber)' : 'var(--green)') : 'var(--dim)'}"/></g>`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="g" cx="50%" cy="50%"><stop offset="0%" stop-color="var(--brand)" stop-opacity=".08"/><stop offset="100%" stop-color="var(--brand)" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="${cx}" cy="${cy}" rx="330" ry="230" fill="url(#g)"/>
    ${nodes.map(({ d, x, y }) => line(cx, cy, x, y, d)).join('')}
    <g class="tnode tcenter" data-id="${esc(self.id)}" transform="translate(${cx - 84},${cy - 28})">
      <rect width="168" height="56" rx="10"/><text class="tname" x="14" y="24">${esc(self.name)}</text><text class="sub" x="14" y="41">本机 · ${esc(self.ipv4 || '')}</text>
      <circle cx="154" cy="14" r="4" fill="var(--green)"/></g>
    ${nodes.map(({ d, x, y }) => node(x, y, d)).join('')}
  </svg>`;
  $('#topology').innerHTML = svg;
  $$('#topology .tnode').forEach((g) => g.onclick = () => openDrawer(g.dataset.id));
}

function renderActivity() {
  const a = state.data.recent || [];
  if (!a.length) { $('#activityList').innerHTML = '<div class="empty"><b>还没有活动</b>探测端口或保存备注后，这里会出现记录。</div>'; return; }
  $('#activityList').innerHTML = a.map((x) => `<div class="titem"><div class="tdot">${x.kind === 'probe' ? '◈' : '✎'}</div><div class="tbody"><b>${esc(x.device)}</b><p>${esc(x.detail)}</p><time>${fullTime(x.at)}</time></div></div>`).join('');
}
async function loadActivity() {
  try { const r = await api('/api/activity'); state.data.recent = r.activity.slice(0, 10); renderActivity(); } catch {}
}

function renderSettings() {
  const d = state.data;
  $('#sourceDetail').innerHTML = [
    ['模式', d.mode === 'live' ? '真实 Tailscale' : '演示数据'],
    ['Tailnet', d.tailnet], ['设备', d.stats.total + ' 台'], ['刷新时间', fullTime(d.generatedAt)],
  ].map(([k, v]) => `<div class="k">${k}</div><div class="v">${esc(v)}</div>`).join('');
}

$$('#nav .nav-item').forEach((b) => b.onclick = () => switchView(b.dataset.view));
function switchView(v) {
  state.view = v;
  $('.sidebar').classList.remove('open');
  $$('#nav .nav-item').forEach((x) => x.classList.toggle('active', x.dataset.view === v));
  $$('.view').forEach((x) => x.classList.toggle('active', x.id === 'view-' + v));
  const names = { machines: ['Machines', '全部设备'], services: ['服务雷达', '端口探测'], topology: ['Topology', '拓扑视图'], activity: ['Activity', '本机记录'], settings: ['Settings', '设置'] };
  $('#crumbRoot').textContent = names[v][0]; $('#crumbSub').textContent = names[v][1];
  if (v === 'topology') renderTopology();
}
$('#search').oninput = (e) => { state.q = e.target.value; renderRows(); };
$('#stateSeg').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.online = b.dataset.state;
  $$('#stateSeg button').forEach((x) => x.classList.toggle('on', x === b)); renderRows();
};
$('#sortSel').onchange = (e) => { state.sort = e.target.value; renderRows(); };
$('#refreshBtn').onclick = () => load(true);
$('#exportBtn').onclick = () => { location.href = '/api/export'; };
$('#exportBtn2').onclick = () => { location.href = '/api/export'; };
$('#themeBtn').onclick = $('#themeBtn2').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; localStorage.setItem('tn-theme', next);
};
$('#allCheck').onchange = (e) => {
  filtered().forEach((d) => e.target.checked ? state.selected.add(d.id) : state.selected.delete(d.id));
  renderRows();
};
$('#menuBtn').onclick = () => $('.sidebar').classList.toggle('open');
document.addEventListener('click', (e) => {
  if (window.innerWidth <= 900 && $('.sidebar').classList.contains('open') && !e.target.closest('.sidebar') && !e.target.closest('#menuBtn')) $('.sidebar').classList.remove('open');
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDrawer(); $('.sidebar').classList.remove('open'); } });

const saved = localStorage.getItem('tn-theme'); if (saved) document.documentElement.dataset.theme = saved;
load();
