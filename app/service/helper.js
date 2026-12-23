'use strict';
// The app's helper on the TV. It keeps the cameras, tests connections and
// passes video from go2rtc to the app. It runs as its own user, not as root,
// and stops by itself when the app closes.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { Store } = require('./store');
const { Go2rtc } = require('./go2rtc');
const { Cloud } = require('./cloud');
const { probe } = require('./rtsp');
const { startPhone, lanAddress } = require('./phone');

const DATA = process.env.PERIMETER_DATA;
const RUN = path.join(DATA, 'run');
const SESSION = path.join(RUN, 'session.json');
const IDLE_EXIT = 20000;
const PREVIEW = 'preview';
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

const key = crypto.randomBytes(24).toString('hex');
const store = new Store(path.join(DATA, 'cameras.json'));
const cloud = new Cloud(store, path.join(DATA, 'cloud.log'));
const video = new Go2rtc({
  go2rtc: process.env.PERIMETER_GO2RTC,
  ffmpeg: process.env.PERIMETER_FFMPEG,
  dir: RUN,
  cloudUrl: (id, quality) => `http://127.0.0.1:${ports[0]}/${key}/cloud/${id}/${quality}`,
});
const refused = new Set(); // Cameras that refused the login. Not tried again until edited.
const listeners = new Set();
let ports = [];
let phone = null;
let idle = null;

const whole = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

const publicCamera = ({ id, name, ip, user, cloud: device }) => (device ? { id, name, cloud: true } : { id, name, ip, user });

function send(event) {
  for (const response of listeners) response.write(JSON.stringify(event) + '\n');
}

function shutdown() {
  if (phone) phone.stop();
  video.stop();
  fs.rmSync(RUN, { recursive: true, force: true });
  process.exit(0);
}

function exitWhenIdle() {
  clearTimeout(idle);
  if (!listeners.size) idle = setTimeout(shutdown, IDLE_EXIT);
}

// Fills in what the app does not know: a saved password, or another camera's login.
async function complete(input) {
  if (input.cloud) {
    const { device, region, type } = await cloud.find(input.cloud);
    return { cloud: device, region, type };
  }
  const saved = store.camera(input.id);
  const source = store.camera(input.loginFrom);
  const login = source || { user: input.user, pass: input.pass || (saved && saved.pass) };
  if (!login.user || !login.pass || !IPV4.test(input.ip)) return null;
  return { ip: input.ip, user: String(login.user), pass: String(login.pass) };
}

// Runs a sign-in step. Resolves to: ok | code | login | locked | signin | cloud
const result = (step) => step.then((word) => word || 'ok', (error) => error.kind || 'cloud');

const actions = {
  async state() {
    const ip = lanAddress();
    return {
      cameras: store.cameras.map(publicCamera),
      tiles: store.tiles,
      layouts: store.layouts,
      account: store.account && { email: store.account.email, ready: Boolean(store.account.token) },
      prefix: ip ? ip.replace(/\d+$/, '') : '',
    };
  },

  async test(input) {
    if (!input.cloud && !IPV4.test(input.ip)) return { result: 'unreachable' };
    let details;
    try {
      details = await complete(input);
    } catch (error) {
      return { result: error.kind || 'cloud' };
    }
    if (!details) return { result: 'login' };
    const found = details.cloud ? await cloud.check(details, 'lo') : await probe(details);
    if (found === 'ok') await video.add(PREVIEW, details);
    return { result: found };
  },

  async endtest() {
    await video.remove(PREVIEW);
    return {};
  },

  async save(input) {
    const details = await complete(input);
    const name = String(input.name || '').trim().slice(0, 40);
    if (!details || !name) return { error: true };
    const camera = { id: store.camera(input.id) ? input.id : 'c' + crypto.randomBytes(6).toString('hex'), name, ...details };
    store.put(camera);
    refused.delete(camera.id);
    await video.remove(PREVIEW);
    await video.add(camera.id, camera);
    return publicCamera(camera);
  },

  async rename({ id, name }) {
    const camera = store.camera(id);
    const next = String(name || '').trim().slice(0, 40);
    if (!camera || !next) return { error: true };
    store.put({ ...camera, name: next });
    return {};
  },

  async remove({ id }) {
    store.remove(id);
    refused.delete(id);
    await video.remove(id);
    return {};
  },

  async tiles({ count }) {
    if (whole(count, 1, 10)) store.setTiles(count);
    return {};
  },

  async layout({ count, big }) {
    if (whole(count, 1, 10) && whole(big, 0, 3)) store.setLayout(count, big);
    return {};
  },

  order: async ({ ids }) => (Array.isArray(ids) && store.setOrder(ids) ? {} : { error: true }),

  // "again" is set when the person presses Try again.
  async check({ id, again, quality }) {
    const camera = store.camera(id);
    if (!camera) return { result: 'unreachable' };
    if (camera.cloud) return { result: await cloud.check(camera, quality === 'hi' ? 'hi' : 'lo') };
    if (refused.has(id) && !again) return { result: 'login' };
    const found = await probe(camera);
    if (found === 'login') refused.add(id);
    else refused.delete(id);
    return { result: found };
  },

  signin: async ({ email, pass }) => ({ result: await result(cloud.signIn(String(email).trim(), String(pass))) }),
  sendcode: async () => ({ result: await result(cloud.sendCode()) }),
  entercode: async ({ code }) => ({ result: await result(cloud.enterCode(String(code).trim())) }),

  async signout() {
    cloud.signOut();
    return {};
  },

  async cloudcameras() {
    try {
      const added = new Set(store.cameras.map((camera) => camera.cloud));
      const cameras = await cloud.cameras();
      return { result: 'ok', cameras: cameras.map(({ device, name, model }) => ({ device, name, model, added: added.has(device) })) };
    } catch (error) {
      return { result: error.kind || 'cloud' };
    }
  },

  async phonestart() {
    if (phone) phone.stop();
    phone = await startPhone(fromPhone, process.env.PERIMETER_LAN_IP);
    return { url: phone.url };
  },

  async phonestop() {
    if (phone) phone.stop();
    phone = null;
    return {};
  },
};

// Handles a message from the phone page, and answers the phone with one word.
async function fromPhone(details) {
  if (!('email' in details) && !('code' in details)) {
    send({ phone: details });
    return 'sent';
  }
  const run = 'code' in details ? actions.entercode : actions.signin;
  const { result: word } = await run(details);
  send({ signin: word });
  return word === 'ok' ? 'sent' : word;
}

function streamName(id, quality) {
  return (id === PREVIEW || store.camera(id)) && `${id}_${quality}`;
}

function images(id, quality, request, response) {
  const name = streamName(id, quality === 'hi' ? 'hi' : 'lo');
  if (!name) return response.writeHead(404).end();
  const upstream = video.request({ path: '/api/stream.mjpeg?src=' + name });
  upstream.on('response', (stream) => {
    response.writeHead(stream.statusCode, { 'Content-Type': 'application/octet-stream' });
    stream.pipe(response);
    stream.on('error', () => response.destroy());
  });
  upstream.on('error', () => response.destroy());
  response.on('close', () => upstream.destroy());
  return upstream.end();
}

function events(response) {
  response.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  listeners.add(response);
  exitWhenIdle();
  const beat = setInterval(() => response.write('{}\n'), 5000);
  response.write('{}\n');
  response.on('close', () => {
    clearInterval(beat);
    listeners.delete(response);
    exitWhenIdle();
  });
}

function action(run, request, response) {
  let body = '';
  request.on('data', (data) => {
    body += data;
    if (body.length > 16384) request.destroy();
  });
  request.on('end', async () => {
    try {
      const result = await run(body ? JSON.parse(body) : {});
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
    } catch (error) {
      response.writeHead(500).end();
    }
  });
}

function onRequest(request, response) {
  const [, given, route, id, quality] = request.url.split('/');
  // Without the key there is no answer, so other web pages on the TV get nothing.
  if (given !== key) return response.writeHead(404).end();
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Cache-Control', 'no-store');
  if (request.method === 'GET' && route === 'events') return events(response);
  if (request.method === 'GET' && route === 'images') return images(id, quality, request, response);
  if (request.method === 'GET' && route === 'cloud') {
    const camera = video.streams.get(id);
    if (camera && camera.cloud) return cloud.serve(camera, quality, response);
  }
  if (request.method === 'POST' && Object.prototype.hasOwnProperty.call(actions, route)) return action(actions[route], request, response);
  return response.writeHead(404).end();
}

// Fullscreen video: join the app's WebSocket to go2rtc's.
function onUpgrade(request, socket, head) {
  const [, given, route, id] = request.url.split('/');
  const name = given === key && route === 'video' && streamName(id, 'hi');
  if (!name) return socket.destroy();
  const headers = { ...request.headers, host: 'localhost' };
  delete headers.origin;
  const upstream = video.request({ path: '/api/ws?src=' + name, headers });
  upstream.on('upgrade', (response, other, rest) => {
    const lines = Object.entries(response.headers).map(([name, value]) => `${name}: ${value}\r\n`).join('');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines}\r\n`);
    if (rest.length) socket.write(rest);
    if (head.length) other.write(head);
    socket.pipe(other).pipe(socket);
    socket.on('close', () => other.destroy());
    other.on('close', () => socket.destroy());
    other.on('error', () => socket.destroy());
  });
  upstream.on('response', () => socket.destroy());
  upstream.on('error', () => socket.destroy());
  socket.on('error', () => upstream.destroy());
  return upstream.end();
}

function listen() {
  const server = http.createServer(onRequest);
  server.on('upgrade', onUpgrade);
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

(async () => {
  process.umask(0o077);
  fs.rmSync(RUN, { recursive: true, force: true });
  fs.mkdirSync(RUN, { mode: 0o700 });
  for (const camera of store.cameras) video.streams.set(camera.id, camera);
  // The TV browser opens 6 connections per port, and each tile holds one.
  ports = [await listen(), await listen()];
  await video.start();
  fs.writeFileSync(SESSION + '.new', JSON.stringify({ key, ports, version: process.env.PERIMETER_VERSION }));
  fs.renameSync(SESSION + '.new', SESSION);
  exitWhenIdle();
})();
process.on('SIGTERM', shutdown);
