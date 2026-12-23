'use strict';
// The Tapo cloud: the real helper, go2rtc and ffmpeg, with a fake cloud.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, until } = require('./setup.js');
const { FrameParser } = require('../app/js/tile.js');
const { PartParser, relayHead } = require('../app/service/relay.js');

test('relay parts arrive whole, however the network cuts them', () => {
  const body = Buffer.from('G\r\n\r\n--device-stream-boundary--\r\nG');
  const all = Buffer.concat([
    Buffer.from('HTTP/1.1 200 OK\r\nA: b\r\n\r\n----device-stream-boundary--\r\nContent-Type: video/mp2t\r\nContent-Length: ' + body.length + '\r\n\r\n'),
    body,
    Buffer.from('\r\n----device-stream-boundary--\r\ncontent-type: application/json\r\ncontent-length: 2\r\n\r\n{}'),
  ]);
  for (const size of [1, 7, 64, all.length]) {
    const parser = new PartParser();
    const parts = [];
    for (let i = 0; i < all.length; i += size) parts.push(...parser.push(all.subarray(i, i + size)));
    assert.strictEqual(parser.status, 200);
    assert.deepStrictEqual(parts.map(({ type, body: data }) => [type, data.toString()]), [['video/mp2t', body.toString()], ['application/json', '{}']]);
  }
  assert.throws(() => new PartParser().push(Buffer.from('HTTP/1.1 200 OK\r\n\r\n--device-stream-boundary--\r\nContent-Length: 99999999999\r\n\r\n')));
  assert.strictEqual(relayHead({ url: new URL('https://a/b?c'), token: 'x\r\nEvil: 1', track: 't', terminal: 'u' }), null);
});

test('the Tapo cloud', async (t) => {
  const lab = await start();
  t.after(() => lab.stop());
  const { cloud } = lab;
  let { key, ports, helper } = await lab.launch();
  const url = (route, port = 0) => `http://127.0.0.1:${ports[port]}/${key}/${route}`;
  const post = async (route, body = {}) => (await fetch(url(route), { method: 'POST', body: JSON.stringify(body) })).json();
  const abort = new AbortController();
  fetch(url('events'), { signal: abort.signal }).then((r) => r.text()).catch(() => {});
  const saved = () => fs.readFileSync(path.join(lab.data, 'cameras.json'), 'utf8');

  const firstPicture = async (id) => {
    const response = await fetch(url('images/' + id, 1));
    const reader = response.body.getReader();
    const parser = new FrameParser();
    for (;;) {
      const { value, done } = await reader.read();
      const [frame] = done ? [[]] : parser.push(value);
      if (!frame) continue;
      await reader.cancel();
      return [...frame.slice(0, 2)];
    }
  };

  await t.test('signs in with a code by email, and does not save the password', async () => {
    assert.deepStrictEqual(await post('cloudcameras'), { result: 'signin' });
    assert.deepStrictEqual(await post('signin', { email: cloud.email, pass: 'wrong' }), { result: 'login' });
    assert.deepStrictEqual(await post('signin', { email: cloud.email, pass: cloud.pass }), { result: 'code' });
    assert.deepStrictEqual(await post('sendcode'), { result: 'ok' });
    assert.deepStrictEqual(await post('entercode', { code: '000000' }), { result: 'code' });
    assert.deepStrictEqual(await post('entercode', { code: cloud.code }), { result: 'ok' });
    const state = await post('state');
    assert.deepStrictEqual(state.account, { email: cloud.email, ready: true });
    assert.ok(!JSON.stringify(state).includes(cloud.token));
    assert.ok(!saved().includes(JSON.stringify(cloud.pass).slice(1, -1)));
    assert.strictEqual(fs.statSync(path.join(lab.data, 'cameras.json')).mode & 0o777, 0o600);
  });

  let id;
  await t.test('lists the cameras, shows a preview and saves', async () => {
    assert.deepStrictEqual(await post('cloudcameras'), { result: 'ok', cameras: [
      { device: 'CAM1', name: 'Beach house', model: 'C210', added: false },
      { device: 'CAM2', name: 'Garage <2>', model: 'C320WS', added: false },
      { device: 'BELL', name: 'Doorbell', model: 'D210', added: false },
    ] });
    assert.deepStrictEqual(await post('test', { cloud: 'CAM1' }), { result: 'ok' });
    assert.deepStrictEqual(await firstPicture('preview'), [0xff, 0xd8]);
    assert.deepStrictEqual(cloud.relays, ['CAM1 VGA'], 'the test and the preview share one connection');
    ({ id } = await post('save', { cloud: 'CAM1', name: 'Beach house' }));
    assert.deepStrictEqual((await post('state')).cameras, [{ id, name: 'Beach house', cloud: true }]);
    assert.strictEqual((await post('cloudcameras')).cameras[0].added, true);
  });

  await t.test('gets a new key when the old one expires', async () => {
    cloud.expire();
    const results = await Promise.all([post('check', { id, quality: 'hi' }), post('cloudcameras')]);
    assert.deepStrictEqual(results.map(({ result }) => result), ['ok', 'ok']);
    assert.strictEqual(cloud.refreshes, 1);
    assert.strictEqual(cloud.relays.pop(), 'CAM1 HD');
  });

  await t.test('a doorbell works like a camera, also after a save', async () => {
    assert.deepStrictEqual(await post('test', { cloud: 'BELL' }), { result: 'ok' });
    const bell = await post('save', { cloud: 'BELL', name: 'Doorbell' });
    assert.deepStrictEqual(await post('check', { id: bell.id, quality: 'hi' }), { result: 'ok' });
    await post('remove', { id: bell.id });
  });

  await t.test('says what is wrong', async () => {
    cloud.offline.add('CAM2');
    assert.deepStrictEqual(await post('test', { cloud: 'CAM2' }), { result: 'remote' });
    assert.deepStrictEqual(await post('test', { cloud: 'OTHER' }), { result: 'remote' });
  });

  await t.test('still works after a restart, until TP-Link ends the sign-in', async () => {
    helper.kill();
    await until(() => helper.exitCode !== null);
    ({ key, ports, helper } = await lab.launch());
    assert.deepStrictEqual(await post('check', { id }), { result: 'ok' });
    assert.deepStrictEqual(await firstPicture(id), [0xff, 0xd8]);
    await until(async () => { // The last stream must end first. Then a check asks TP-Link again.
      cloud.expire();
      cloud.refreshToken = 'gone';
      return (await post('check', { id })).result === 'signin';
    });
    assert.deepStrictEqual((await post('state')).account, { email: cloud.email, ready: false });
    assert.strictEqual((await post('state')).cameras.length, 1);
  });

  await t.test('video continues when TP-Link ends a connection', async () => {
    assert.deepStrictEqual(await post('signin', { email: cloud.email, pass: cloud.pass }), { result: 'code' });
    assert.deepStrictEqual(await post('entercode', { code: cloud.code }), { result: 'ok' });
    helper.kill();
    await until(() => helper.exitCode !== null);
    ({ key, ports, helper } = await lab.launch({ PERIMETER_CLOUD_RENEW: '3000' }));
    cloud.limit = 5000;
    cloud.relays.length = 0;
    const stop = new AbortController();
    const reader = (await fetch(url('images/' + id + '/hi'), { signal: stop.signal })).body.getReader();
    const times = [];
    for (const end = Date.now() + 9000; Date.now() < end;) {
      const { done } = await reader.read();
      assert.ok(!done, 'the pictures ended');
      times.push(Date.now());
    }
    stop.abort();
    const gap = Math.max(...times.slice(1).map((time, i) => time - times[i]));
    assert.ok(gap < 1500, `no picture for ${gap} ms`);
    assert.ok(cloud.relays.length >= 3, 'connections: ' + cloud.relays);
  });

  await t.test('signs out, and the log has no secrets', async () => {
    await post('signout');
    assert.strictEqual((await post('state')).account, null);
    assert.ok(!saved().includes(cloud.email));
    const file = path.join(lab.data, 'cloud.log');
    const log = fs.readFileSync(file, 'utf8');
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
    for (const secret of [cloud.email, 'token=', 'CAM1', cloud.code, '127.0.0.1']) assert.ok(!log.includes(secret), secret);
  });
  abort.abort();
});
