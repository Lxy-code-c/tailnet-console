import test from 'node:test';
import assert from 'node:assert/strict';
import { demoStatus, parseStatus } from '../src/tailscale.mjs';
import { isPrivateTarget, validatePorts, ALLOWED_PORTS, probeDevice } from '../src/probe.mjs';

test('demo status 归一化出 8 台设备且只有一台本机', () => {
  const s = demoStatus('测试');
  assert.equal(s.mode, 'demo');
  assert.equal(s.devices.length, 8);
  assert.equal(s.devices.filter((d) => d.isSelf).length, 1);
  assert.equal(s.devices.filter((d) => d.online).length, 5);
  assert.ok(s.devices[1].relay);
  assert.equal(s.devices[1].ipv4.startsWith('100.'), true);
});

test('parseStatus 接受空 peer 与缺失字段', () => {
  const s = parseStatus({ Self: { HostName: 'x', TailscaleIPs: ['100.64.1.1'] }, Peer: {} });
  assert.equal(s.devices.length, 1);
  assert.equal(s.devices[0].name, 'x');
  assert.equal(s.devices[0].online, true);
});

test('parseStatus 拒绝非对象输入', () => {
  assert.throws(() => parseStatus(null));
  assert.throws(() => parseStatus('x'));
});

test('只允许私有与 Tailscale 网段，回环与公网拒绝', () => {
  for (const ip of ['100.64.1.1', '100.127.255.254', '10.0.0.1', '172.20.1.1', '192.168.1.10', 'fd7a:115c:a1e0::1']) {
    assert.equal(isPrivateTarget(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '127.0.0.1', '0.0.0.0', '172.32.0.1', 'not-an-ip', '']) {
    assert.equal(isPrivateTarget(ip), false, ip);
  }
});

test('端口白名单与数量上限', () => {
  assert.deepEqual(validatePorts([22, '80']), [22, 80]);
  assert.throws(() => validatePorts([9999]));
  assert.throws(() => validatePorts([]));
  assert.throws(() => validatePorts(ALLOWED_PORTS.slice(0, 13)));
  assert.throws(() => validatePorts('22'));
});

test('probeDevice 拒绝非私有目标，不发起连接', async () => {
  await assert.rejects(() => probeDevice('8.8.8.8', [80]), /拒绝探测/);
  await assert.rejects(() => probeDevice('127.0.0.1', [80]), /拒绝探测/);
});
