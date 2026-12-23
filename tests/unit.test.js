'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { LAYOUTS, tileLayout } = require('../app/js/layout.js');
const { Address } = require('../app/js/address.js');
const { FrameParser } = require('../app/js/tile.js');
const { probe, streamUrl } = require('../app/service/rtsp.js');
const { Store } = require('../app/service/store.js');
const { startPhone } = require('../app/service/phone.js');
const nacl = require('../app/service/vendor/nacl-fast.min.js');

const USER = 'cam';
const PASS = 'p^s$ #%&/?@:1\'"*';

test('tiles are 16:9, inside the safe area, and do not overlap', () => {
  for (let count = 1; count <= 10; count += 1) {
    for (const big of LAYOUTS[count]) {
      const name = `${count} tiles, ${big} big`;
      const rects = tileLayout(count, big);
      assert.strictEqual(rects.length, count, name);
      const widest = Math.max(...rects.map(({ w }) => w));
      assert.strictEqual(rects.findIndex(({ w }) => w < widest - 1), big || -1, name + ': the big tiles come first');
      rects.forEach((a, i) => {
        assert.ok(Math.abs(a.w / a.h - 16 / 9) < 0.06, `${name}: shape ${a.w}x${a.h}`);
        assert.ok(a.x > -0.01 && a.y > -0.01 && a.x + a.w < 1728.01 && a.y + a.h < 972.01, `${name}: outside`);
        rects.slice(i + 1).forEach((b) => {
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          assert.ok(apart, `${name}: overlap`);
        });
      });
    }
  }
});

test('the IP address field accepts only a possible address', () => {
  const type = (text) => [...text].reduce(Address.type, '');
  assert.strictEqual(type('192.168.1.20'), '192.168.1.20');
  assert.strictEqual(type('192.999'), '192.99');
  assert.strictEqual(type('.1..2'), '1.2');
  assert.strictEqual(type('1.2.3.4.5'), '1.2.3.45');
  assert.ok(Address.valid('10.0.0.1'));
  assert.ok(!Address.valid('192.168.1.'));
  assert.ok(!Address.valid('1.2.3.256'));
});

test('pictures are found when the stream arrives in small pieces', () => {
  const pictures = [Buffer.alloc(500, 1), Buffer.alloc(900, 2), Buffer.alloc(40, 3)];
  const stream = Buffer.concat(pictures.flatMap((picture) => [
    Buffer.from(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${picture.length}\r\n\r\n`), picture, Buffer.from('\r\n'),
  ]));
  for (const size of [1, 7, 333, 5000]) {
    const parser = new FrameParser();
    const found = [];
    for (let i = 0; i < stream.length; i += size) found.push(...parser.push(new Uint8Array(stream.subarray(i, i + size))));
    assert.deepStrictEqual(found.map((frame) => Buffer.from(frame)), pictures, `pieces of ${size}`);
  }
});

test('symbols in the user and password are encoded', () => {
  const url = streamUrl({ ip: '10.0.0.5', user: 'a@b', pass: PASS }, 'stream1');
  assert.strictEqual(url, 'rtsp://a%40b:p%5Es%24%20%23%25%26%2F%3F%40%3A1%27%22%2A@10.0.0.5:554/stream1');
  assert.strictEqual(decodeURIComponent(new URL(url).password), PASS);
});

const md5 = (text) => crypto.createHash('md5').update(text).digest('hex');

function camera(kind) {
  const server = net.createServer((socket) => {
    const nonce = crypto.randomBytes(8).toString('hex');
    socket.on('error', () => {});
    socket.on('data', (data) => {
      const text = String(data);
      const given = (/Authorization: (.*)\r/.exec(text) || [])[1];
      const uri = text.split(' ')[1];
      const right = kind === 'Digest'
        ? `response="${md5(md5(`${USER}:r:${PASS}`) + `:${nonce}:` + md5(`DESCRIBE:${uri}`))}"`
        : 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64');
      if (kind === 'none') socket.write('RTSP/1.0 404 Not Found\r\nCSeq: 1\r\n\r\n');
      else if (given && given.includes(right)) socket.write('RTSP/1.0 200 OK\r\nCSeq: 2\r\n\r\n');
      else socket.write(`RTSP/1.0 401 Unauthorized\r\nCSeq: 1\r\nWWW-Authenticate: ${kind} realm="r", nonce="${nonce}"\r\n\r\n`);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('the connection test tells the problems apart', async (t) => {
  const ask = (port, pass = PASS, ip = '127.0.0.1') => probe({ ip, user: USER, pass }, { port, timeout: 1000 });
  for (const kind of ['Digest', 'Basic']) {
    const server = await camera(kind);
    t.after(() => server.close());
    assert.strictEqual(await ask(server.address().port), 'ok', kind);
    assert.strictEqual(await ask(server.address().port, 'wrong'), 'login', kind);
  }
  const other = await camera('none');
  const { port } = other.address();
  assert.strictEqual(await ask(port), 'no_video');
  other.close();
  assert.strictEqual(await ask(port), 'no_video');
  assert.strictEqual(await ask(554, PASS, '192.0.2.1'), 'unreachable');
});

test('cameras are saved in a file that only its owner can read', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'perimeter-')), 'cameras.json');
  const store = new Store(file);
  store.put({ id: 'a', name: 'Gate', ip: '10.0.0.5', user: USER, pass: PASS });
  store.put({ id: 'b', name: 'Yard', ip: '10.0.0.6', user: USER, pass: PASS });
  store.put({ id: 'a', name: 'Front gate', ip: '10.0.0.5', user: USER, pass: PASS });
  store.setTiles(6);
  store.setLayout(5, 1);
  assert.deepStrictEqual(new Store(file).layouts, { 5: 1 });
  assert.ok(store.setOrder(['b', 'a']));
  assert.deepStrictEqual(new Store(file).cameras.map(({ id }) => id), ['b', 'a']);
  for (const wrong of [['a'], ['a', 'a'], ['a', 'x'], ['a', 'b', 'a']]) assert.ok(!store.setOrder(wrong), String(wrong));
  store.remove('b');
  const again = new Store(file);
  assert.deepStrictEqual(again.cameras.map(({ name, pass }) => [name, pass]), [['Front gate', PASS]]);
  assert.strictEqual(again.tiles, 6);
  assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600);
});

test('the phone page accepts only details with the right key, once', async () => {
  const details = { ip: '10.0.0.5', user: USER, pass: PASS, name: 'Gate' };
  const received = [];
  const phone = await startPhone((given) => received.push(given), '127.0.0.1');
  const [address, hash] = phone.url.split('#');
  const box = (key) => {
    const nonce = nacl.randomBytes(24);
    const text = nacl.secretbox(new TextEncoder().encode(JSON.stringify(details)), nonce, key);
    return Buffer.concat([nonce, text]).toString('base64');
  };
  const send = (body) => fetch(address + 'send', { method: 'POST', body }).then((response) => response.status);
  assert.strictEqual((await fetch(address)).status, 200);
  assert.strictEqual((await fetch(address + 'phone.js')).status, 404);
  assert.strictEqual(await send(box(nacl.randomBytes(32))), 403);
  assert.strictEqual(await send('nonsense'), 403);
  assert.deepStrictEqual(received, []);
  assert.strictEqual(await send(box(new Uint8Array(Buffer.from(hash, 'base64url')))), 200);
  assert.deepStrictEqual(received, [details]);
  await assert.rejects(send(box(new Uint8Array(Buffer.from(hash, 'base64url')))));
});
