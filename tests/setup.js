'use strict';
// Starts a fake Tapo camera and the real helper on this computer.
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');
const { startCloud } = require('./cloud.js');

const ROOT = path.dirname(__dirname);
const GO2RTC = path.join(ROOT, 'build/test/go2rtc');
const USER = 'cam';
const PASS = 'p^s$#%&/?@:1';
const md5 = (text) => crypto.createHash('md5').update(text).digest('hex');
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
    const found = await check();
    if (found) return found;
  }
  throw new Error('Nothing after ' + ms + ' ms: ' + check);
}

function freePort() {
  return new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

// Checks the login like a Tapo camera, then passes the video through.
function gate(port, videoPort, attempts) {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    const nonce = crypto.randomBytes(8).toString('hex');
    let video = null;
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.on('data', (data) => {
      if (video) return video.write(data);
      const text = String(data);
      const [method, uri] = text.split(' ');
      const response = (/response="(\w+)"/.exec(text) || [])[1];
      const right = md5(md5(`${USER}:cam:${PASS}`) + `:${nonce}:` + md5(`${method}:${uri}`));
      if (response) attempts.push(response === right);
      if (response !== right && method !== 'OPTIONS') {
        const sequence = /CSeq: *(\d+)/i.exec(text)[1];
        return socket.write(`RTSP/1.0 401 Unauthorized\r\nCSeq: ${sequence}\r\nWWW-Authenticate: Digest realm="cam", nonce="${nonce}"\r\n\r\n`);
      }
      if (method === 'OPTIONS') {
        const sequence = /CSeq: *(\d+)/i.exec(text)[1];
        return socket.write(`RTSP/1.0 200 OK\r\nCSeq: ${sequence}\r\nPublic: OPTIONS, DESCRIBE, SETUP, PLAY, TEARDOWN\r\n\r\n`);
      }
      video = net.connect(videoPort, '127.0.0.1');
      video.on('error', () => socket.destroy());
      video.on('close', () => socket.destroy());
      socket.on('close', () => video.destroy());
      video.pipe(socket);
      return video.write(data);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({
    close() {
      server.close();
      sockets.forEach((socket) => socket.destroy());
    },
  })));
}

async function start() {
  const dir = fs.mkdtempSync('/tmp/perimeter-');
  const ffmpeg = execFileSync('which', ['ffmpeg']).toString().trim();
  const [port, videoPort] = [await freePort(), await freePort()];
  const attempts = [];
  const source = (size) => `exec:${ffmpeg} -loglevel error -re -f lavfi -i testsrc2=size=${size}:rate=15 -c:v libx264 -profile:v main -preset ultrafast -pix_fmt yuv420p -g 15 -f mpegts -`;
  fs.writeFileSync(path.join(dir, 'camera.yaml'), JSON.stringify({
    api: { listen: '' },
    webrtc: { listen: '' },
    srtp: { listen: '' },
    rtsp: { listen: '127.0.0.1:' + videoPort },
    streams: { stream1: source('1280x720'), stream2: source('640x360') },
  }));
  const children = [spawn(GO2RTC, ['-config', path.join(dir, 'camera.yaml')], { stdio: 'ignore' })];
  const cloud = await startCloud(ffmpeg);
  let camera = await gate(port, videoPort, attempts);
  const data = path.join(dir, 'data');
  fs.mkdirSync(data);
  const session = path.join(data, 'run', 'session.json');
  const launch = async (env = {}) => {
    const helper = spawn(process.execPath, [path.join(ROOT, 'app/service/helper.js')], {
      stdio: 'inherit',
      env: {
        PATH: process.env.PATH,
        PERIMETER_DATA: data,
        PERIMETER_GO2RTC: GO2RTC,
        PERIMETER_FFMPEG: ffmpeg,
        PERIMETER_VERSION: 'test',
        PERIMETER_RTSP_PORT: String(port),
        PERIMETER_LAN_IP: '127.0.0.1',
        PERIMETER_CLOUD_PORT: String(cloud.port),
        ...env,
      },
    });
    children.push(helper);
    await until(() => fs.existsSync(session));
    return { helper, ...JSON.parse(fs.readFileSync(session, 'utf8')) };
  };
  return {
    data,
    attempts,
    cloud,
    launch,
    details: { ip: '127.0.0.1', user: USER, pass: PASS },
    unplug: () => camera.close(),
    plug: async () => {
      camera = await gate(port, videoPort, attempts);
    },
    stop() {
      camera.close();
      cloud.stop();
      children.forEach((child) => child.kill());
      setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 500);
    },
  };
}

module.exports = { ROOT, start, until, wait };
