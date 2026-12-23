'use strict';
// The real helper, go2rtc and ffmpeg, with a fake camera.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { start, until } = require('./setup.js');
const { FrameParser } = require('../app/js/tile.js');

test('the helper', async (t) => {
  const lab = await start();
  t.after(() => lab.stop());
  let { key, ports, helper } = await lab.launch();
  const url = (route, port = 0) => `http://127.0.0.1:${ports[port]}/${key}/${route}`;
  const post = async (route, body = {}) => (await fetch(url(route), { method: 'POST', body: JSON.stringify(body) })).json();
  const abort = new AbortController();
  fetch(url('events'), { signal: abort.signal }).then((r) => r.text()).catch(() => {});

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

  await t.test('answers nothing without the key', async () => {
    const response = await fetch(`http://127.0.0.1:${ports[0]}/wrong/state`, { method: 'POST' });
    assert.strictEqual(response.status, 404);
    assert.strictEqual(response.headers.get('access-control-allow-origin'), null);
  });

  await t.test('tests a camera and shows a preview', async () => {
    assert.deepStrictEqual(await post('test', { ...lab.details, pass: 'wrong' }), { result: 'login' });
    assert.deepStrictEqual(await post('test', { ...lab.details, ip: '192.0.2.1' }), { result: 'unreachable' });
    assert.deepStrictEqual(await post('test', lab.details), { result: 'ok' });
    assert.deepStrictEqual(await firstPicture('preview'), [0xff, 0xd8]);
  });

  // Without a quality setting, ffmpeg makes blocky pictures of about 7 kB after the first second.
  await t.test('pictures stay sharp', async () => {
    const response = await fetch(url('images/preview', 1));
    const reader = response.body.getReader();
    const parser = new FrameParser();
    const sizes = [];
    while (sizes.length < 40) sizes.push(...parser.push((await reader.read()).value).map((frame) => frame.length));
    await reader.cancel();
    assert.ok(Math.min(...sizes) > 15000, 'smallest picture: ' + Math.min(...sizes));
  });

  let id;
  await t.test('saves a camera and never returns its password', async () => {
    ({ id } = await post('save', { ...lab.details, name: 'Gate' }));
    const state = await post('state');
    assert.deepStrictEqual(state.cameras, [{ id, name: 'Gate', ip: '127.0.0.1', user: 'cam' }]);
    assert.ok(!JSON.stringify(state).includes(lab.details.pass));
    assert.deepStrictEqual(await firstPicture(id), [0xff, 0xd8]);
  });

  await t.test('reuses the login of a saved camera', async () => {
    const second = await post('save', { ip: '127.0.0.1', name: 'Yard', loginFrom: id });
    assert.deepStrictEqual(await post('check', { id: second.id }), { result: 'ok' });
    await post('remove', { id: second.id });
    assert.strictEqual((await fetch(url('images/' + second.id))).status, 404);
  });

  await t.test('does not repeat a refused login until told to', async () => {
    const wrong = await post('save', { ...lab.details, pass: 'wrong', name: 'Wrong' });
    assert.deepStrictEqual(await post('check', { id: wrong.id }), { result: 'login' });
    const before = lab.attempts.length;
    assert.deepStrictEqual(await post('check', { id: wrong.id }), { result: 'login' });
    assert.strictEqual(lab.attempts.length, before);
    await post('check', { id: wrong.id, again: true });
    assert.ok(lab.attempts.length > before);
    await post('remove', { id: wrong.id });
  });

  await t.test('opens video only for saved cameras', async () => {
    const message = (name) => new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${ports[0]}/${key}/video/${name}`);
      socket.onopen = () => socket.send(JSON.stringify({ type: 'mse', value: 'avc1.640029,avc1.64002A,avc1.640033' }));
      socket.onmessage = ({ data }) => {
        socket.close();
        resolve(JSON.parse(data).type);
      };
      socket.onerror = () => resolve('refused');
    });
    if (typeof WebSocket === 'undefined') return; // Node 20. The browser test covers it.
    assert.strictEqual(await message(id), 'mse');
    assert.strictEqual(await message('other'), 'refused');
  });

  await t.test('keeps secrets in private files and stops when the app closes', async () => {
    assert.strictEqual(fs.statSync(path.join(lab.data, 'cameras.json')).mode & 0o777, 0o600);
    assert.strictEqual(fs.statSync(path.join(lab.data, 'run')).mode & 0o777, 0o700);
    assert.strictEqual(fs.statSync(path.join(lab.data, 'run/go2rtc.yaml')).mode & 0o777, 0o600);
    helper.kill();
    await until(() => helper.exitCode !== null);
    assert.ok(!fs.existsSync(path.join(lab.data, 'run')));
  });

  await t.test('still has the camera after a restart, with a new key', async () => {
    const old = key;
    ({ key, ports, helper } = await lab.launch());
    assert.notStrictEqual(key, old);
    assert.deepStrictEqual((await post('state')).cameras.map(({ name }) => name), ['Gate']);
    assert.deepStrictEqual(await firstPicture(id), [0xff, 0xd8]);
  });
  abort.abort();
});
