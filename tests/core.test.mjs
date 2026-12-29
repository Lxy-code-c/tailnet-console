import test from 'node:test';
import assert from 'node:assert/strict';
import { demoStatus, parseStatus } from '../src/tailscale.mjs';
import { isPrivateTarget, validatePorts, parsePortSpec, MAX_PORTS_PER_SCAN, ALLOWED_PORTS, probeDevice } from '../src/probe.mjs';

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

test('端口校验：任意 1..65535，只要数量不超限', () => {
  assert.deepEqual(validatePorts([22, '80']), [22, 80]);
  // 自定义端口放开后 9999 这类「不在预设清单里」的端口必须能探
  assert.deepEqual(validatePorts([9999]), [9999]);
  assert.deepEqual(validatePorts(['9000']), [9000]);
  assert.throws(() => validatePorts([0]), /1\.\.65535/);
  assert.throws(() => validatePorts([65536]), /1\.\.65535/);
  assert.throws(() => validatePorts([]));
  assert.throws(() => validatePorts(Array.from({ length: MAX_PORTS_PER_SCAN + 1 }, (_, i) => 2000 + i)), /一次最多/);
  assert.throws(() => validatePorts('22'));
});

test('probeDevice 拒绝非私有目标，不发起连接', async () => {
  await assert.rejects(() => probeDevice('8.8.8.8', [80]), /拒绝探测/);
  await assert.rejects(() => probeDevice('127.0.0.1', [80]), /拒绝探测/);
});

test('自定义端口：支持逗号与区间，去重后升序', () => {
  assert.deepEqual(parsePortSpec('8081, 9000-9002, 8081'), [8081, 9000, 9001, 9002]);
  assert.deepEqual(parsePortSpec(' 5310 '), [5310]);
  // 预设之外的高位端口也要能扫：自己的服务不一定在 80/443 上
  assert.deepEqual(parsePortSpec('65000'), [65000]);
});

test('自定义端口：写错就整条拒绝，不猜', () => {
  assert.throws(() => parsePortSpec('abc'), /看不懂/);
  assert.throws(() => parsePortSpec('0'), /1\.\.65535/);
  assert.throws(() => parsePortSpec('70000'), /1\.\.65535/);
  assert.throws(() => parsePortSpec('9005-9001'), /结束端口比开始端口小/);
  assert.throws(() => parsePortSpec('1-200'), /超过 100 个/);
  assert.throws(() => parsePortSpec(''), /为空/);
});

test('端口数量上限：32 个以内放行，超了报错', () => {
  const ok = Array.from({ length: MAX_PORTS_PER_SCAN }, (_, i) => 1000 + i);
  assert.equal(validatePorts(ok).length, MAX_PORTS_PER_SCAN);
  assert.throws(() => validatePorts([...ok, 2000]), /一次最多 32 个端口/);
  assert.throws(() => validatePorts([22, 22.5]), /1\.\.65535/);
  assert.throws(() => validatePorts([]), /至少选择一个端口/);
});
