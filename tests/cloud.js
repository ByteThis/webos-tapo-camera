'use strict';
// A fake Tapo cloud on this computer: accounts, camera lists and video relays.
// The answers have the format that TP-Link's servers use.
const crypto = require('node:crypto');
const http = require('node:http');
const net = require('node:net');
const { spawn } = require('node:child_process');

const EMAIL = 'me@example.com';
const PASS = 'T@po &"pass';
const CODE = '123456';
const SECRET = '314bc6700b3140ca80bc655e527cb062';
const nickname = (name) => Buffer.from(name).toString('base64');

async function startCloud(ffmpeg) {
  const cloud = {
    email: EMAIL, pass: PASS, code: CODE,
    askCode: true, // The account needs a code by email.
    limit: 120000, // The relay ends each connection after this time.
    offline: new Set(), // Cameras that send no video.
    token: '', refreshToken: 'R0', refreshes: 0, relays: [], requests: [],
  };
  const children = new Set();

  const signed = (request, body) => {
    const [, time, nonce, sign] = /Timestamp=(\d+), Nonce=(\w+), AccessKey=\w+, Signature=(\w+)/.exec(request.headers['x-authorization']) || [];
    const md5 = crypto.createHash('md5').update(body).digest('base64');
    return request.headers['content-md5'] === md5
      && sign === crypto.createHmac('sha1', SECRET).update(`${md5}\n${time}\n${nonce}\n${request.url}`).digest('hex');
  };
  const wrong = (code) => ({ error_code: 0, result: { errorCode: String(code), errorMsg: 'x' } });
  const tokens = () => {
    cloud.token = 'T' + crypto.randomBytes(4).toString('hex');
    cloud.refreshToken = 'R' + crypto.randomBytes(4).toString('hex');
    return { error_code: 0, result: { token: cloud.token, refreshToken: cloud.refreshToken } };
  };

  function answer(host, request, text) {
    const body = text ? JSON.parse(text) : {};
    const route = request.url.split('?')[0];
    if (route.startsWith('/api/v2/account/')) {
      if (!signed(request, text)) return [403, {}];
      // The account is in Europe. Other places point there.
      if (host !== 'n-euw1-wap.i.tplinkcloud.com') return [200, { error_code: 0, result: { errorCode: '-20212', appServerUrlV2: 'https://n-euw1-wap.i.tplinkcloud.com' } }];
      if (route.endsWith('/login')) {
        if (body.cloudUserName !== EMAIL || body.cloudPassword !== PASS) return [200, wrong(-20601)];
        return [200, cloud.askCode ? { error_code: 0, result: { MFAProcessId: 'P1', supportedMFATypes: [1, 2] } } : tokens()];
      }
      if (route.endsWith('/getPushVC4TerminalMFA')) return [200, body.MFAProcessId === 'P1' && body.MFAType === 2 ? { error_code: 0, result: {} } : wrong(-1)];
      return [200, body.code === CODE && body.MFAProcessId === 'P1' ? tokens() : wrong(-20677)];
    }
    if (body.method === 'refreshToken') {
      cloud.refreshes += 1;
      return [200, body.params.refreshToken === cloud.refreshToken ? tokens() : { error_code: -20655, msg: 'Refresh token expired' }];
    }
    if (host === 'euw1-app-server.iot.i.tplinkcloud.com' && route === '/v2/things') {
      if (request.headers.authorization !== 'ut|' + cloud.token) return [401, { code: 10000 }];
      return [200, { data: [
        { thingName: 'CAM1', nickname: nickname('Beach house'), model: 'C210', deviceType: 'SMART.IPCAMERA', appServerUrlV2: 'https://euw1-app-server.iot.i.tplinkcloud.com' },
        { thingName: 'PLUG', nickname: nickname('Lamp'), model: 'P100', deviceType: 'SMART.TAPOPLUG' },
        { thingName: 'CAM2', nickname: nickname('Garage <2>'), model: 'C320WS', deviceType: 'SMART.IPCAMERA', appServerUrlV2: 'https://euw1-app-server.iot.i.tplinkcloud.com' },
        { thingName: 'BELL', nickname: nickname('Doorbell'), model: 'D210', deviceType: 'SMART.TAPODOORBELL', appServerUrlV2: 'https://euw1-app-server.iot.i.tplinkcloud.com' },
      ] }];
    }
    if (host === 'euw1-cipc-api.i.tplinkcloud.com' && route === '/v2/relay/request') {
      if (request.headers.authorization !== cloud.token) return [401, { errorCode: -1 }];
      if (body.deviceType !== (body.deviceId === 'BELL' ? 'SMART.TAPODOORBELL' : 'SMART.IPCAMERA')) return [400, { errorCode: -1100 }];
      if (cloud.offline.has(body.deviceId)) return [200, { errorCode: -20571, msg: 'Device is offline' }];
      cloud.relays.push(`${body.deviceId} ${body.resolution}`);
      return [200, { errorCode: 0, result: { relayIp: '127.0.0.1', relayUrl: `https://relay.test:${relay.address().port}/relayservice?blob`, relayToken: 'token=abc;tokenType=cipcAuthToken' } }];
    }
    return [404, {}];
  }

  const server = http.createServer((request, response) => {
    let text = '';
    request.on('data', (data) => { text += data; });
    request.on('end', () => {
      cloud.requests.push(`${request.headers.host}${request.url}`);
      const [status, json] = answer(request.headers.host, request, text);
      response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(json));
    });
  });

  const started = Date.now(); // A camera's clock continues in a new connection.
  const relay = net.createServer((socket) => {
    let text = '';
    let video = null;
    const part = (type, body) => {
      socket.write(`----device-stream-boundary--\r\nContent-Type: ${type}\r\nContent-Length: ${body.length}\r\n\r\n`);
      socket.write(body);
      socket.write('\r\n');
    };
    socket.on('error', () => {});
    socket.on('close', () => video && video.kill());
    socket.on('data', (data) => {
      text += data;
      const [, wanted] = /"resolutions":\["(\w+)"\]/.exec(text) || [];
      if (!wanted || video) return;
      if (!text.startsWith('POST /relayservice?blob&retryTime=0 HTTP/1.1\r\n') || !text.includes('\r\nX-token: token=abc;tokenType=cipcAuthToken\r\n')) {
        socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        return;
      }
      socket.write('HTTP/1.1 200 OK\r\nX-Request-Type: relayservice-appStream\r\n\r\n');
      part('application/json', Buffer.from('{"type":"response","seq":1,"params":{"error_code":0,"session_id":"1"}}'));
      video = spawn(ffmpeg, ['-loglevel', 'error', '-re', '-f', 'lavfi', '-i', `testsrc2=size=${wanted === 'HD' ? '1280x720' : '640x360'}:rate=15`,
        '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '15',
        '-output_ts_offset', String((Date.now() - started) / 1000), '-f', 'mpegts', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
      children.add(video);
      setTimeout(() => socket.destroy(), cloud.limit);
      video.stdout.on('data', (chunk) => part('video/mp2t', chunk));
      video.on('exit', () => socket.destroy());
    });
  });

  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  await new Promise((done) => relay.listen(0, '127.0.0.1', done));
  cloud.port = server.address().port;
  cloud.hangUp = () => children.forEach((child) => child.kill());
  cloud.expire = () => { cloud.token = 'expired'; };
  cloud.stop = () => {
    server.close();
    relay.close();
    children.forEach((child) => child.kill());
  };
  return cloud;
}

module.exports = { startCloud };
