'use strict';
// Signs in to the Tapo cloud, lists the account's cameras and gets their live
// video. TP-Link does not document this. The protocol comes from OnTapo (MIT),
// https://github.com/noriellecruz/ontapo
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const path = require('path');
const tls = require('tls');
const { PassThrough } = require('stream');
const { PartParser, controlFrame, relayHead } = require('./relay');

const APP = 'TP-Link_Tapo_Android';
const APP_VERSION = '3.20.512';
// The Tapo app's public identity. Every copy of the app has the same values.
const ACCESS_KEY = 'e37525375f8845999bcc56d5e6faa76d';
const SECRET_KEY = '314bc6700b3140ca80bc655e527cb062';
const SIGN_IN = 'https://n-wap.i.tplinkcloud.com';
const REGIONS = ['euw1', 'use1', 'aps1'];
const CAMERAS = ['SMART.IPCAMERA', 'SMART.TAPODOORBELL'];
const EMAIL_CODE = 2;
const WRONG_LOGIN = [-20600, -20601];
const LOCKED = [-20661];
const EXPIRED = [401, -20651, -20675];
const ANSWER_WITHIN = 15000;
const SILENCE = 12000;
const HOLD = 10000;
// TP-Link ends every connection after 120 seconds. A new one must be ready before that.
const RENEW = Number(process.env.PERIMETER_CLOUD_RENEW) || 110000;
const LOG_LIMIT = 100000;
const FAKE = process.env.PERIMETER_CLOUD_PORT; // Tests use a cloud on this computer.

// kind: login | locked | code | signin | cloud | remote
class CloudError extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind;
  }
}

let context = null;
function secure() {
  context = context || tls.createSecureContext({
    ca: [...tls.rootCertificates, fs.readFileSync(path.join(__dirname, 'tplink-ca.pem'))],
  });
  return context;
}

function call(url, { method = 'POST', headers = {}, body } = {}) {
  const { hostname, pathname, search } = new URL(url);
  const options = { method, path: pathname + search, headers: { ...headers }, timeout: ANSWER_WITHIN };
  if (body) options.headers['Content-Length'] = Buffer.byteLength(body);
  return new Promise((resolve, reject) => {
    const fail = () => reject(new CloudError('cloud'));
    const request = FAKE
      ? http.request({ ...options, host: '127.0.0.1', port: FAKE, headers: { ...options.headers, Host: hostname } })
      : https.request({ ...options, host: hostname, agent: false, secureContext: secure() });
    request.on('timeout', () => request.destroy());
    request.on('error', fail);
    request.on('close', fail); // Does nothing after an answer.
    request.on('response', (response) => {
      const parts = [];
      response.on('data', (data) => parts.push(data));
      response.on('end', () => {
        try {
          resolve({ status: response.statusCode, json: JSON.parse(Buffer.concat(parts).toString() || '{}') || {} });
        } catch (error) {
          fail();
        }
      });
    });
    request.end(body);
  });
}

const terminal = () => crypto.randomBytes(16).toString('hex').toUpperCase();

function signature(route, body) {
  const nonce = terminal();
  const time = '9999999999'; // The Tapo app sends this fixed value too.
  const md5 = crypto.createHash('md5').update(body).digest('base64');
  const sign = crypto.createHmac('sha1', SECRET_KEY).update([md5, time, nonce, route].join('\n')).digest('hex');
  return {
    'Content-Type': 'application/json; charset=UTF-8',
    'Content-MD5': md5,
    'X-Authorization': `Timestamp=${time}, Nonce=${nonce}, AccessKey=${ACCESS_KEY}, Signature=${sign}`,
    'User-Agent': `${APP}/${APP_VERSION}(Perimeter;Android 15)`,
  };
}

// TP-Link puts the result number in different places, sometimes as text.
const codeOf = ({ json }) => Number((json.result && json.result.errorCode) || json.errorCode || json.error_code || json.code) || 0;
const expired = (reply) => reply.status === 401 || EXPIRED.includes(codeOf(reply));

class Cloud {
  constructor(store, log) {
    this.store = store;
    this.log = log;
    this.pending = null; // A sign-in that waits for its email code.
    this.listed = new Map(); // Cameras of the account, by device ID.
    this.held = new Map(); // Checked streams that wait for go2rtc.
    this.active = new Set(); // Streams that go2rtc is reading.
    if (fs.existsSync(log) && fs.statSync(log).size > LOG_LIMIT) fs.unlinkSync(log);
  }

  // For fault finding: step names and result numbers only. Never a login, key or address.
  note(step, values = {}) {
    fs.appendFileSync(this.log, JSON.stringify({ time: new Date().toISOString(), step, ...values }) + '\n', { mode: 0o600 });
  }

  /* Signing in ------------------------------------------------------------ */

  async post(step, route, body) {
    const text = JSON.stringify({ appType: APP, cloudUserName: this.pending.email, terminalUUID: this.pending.terminal, ...body });
    const reply = await call(this.pending.base + route, { headers: signature(route, text), body: text });
    this.note(step, { status: reply.status, code: codeOf(reply) });
    return reply;
  }

  // Resolves to "ok", or "code" if TP-Link sent a code by email.
  async signIn(email, password) {
    const { account } = this.store;
    this.pending = { email, terminal: (account && account.terminal) || terminal(), base: SIGN_IN };
    const send = () => this.post('sign in', '/api/v2/account/login', {
      appVersion: APP_VERSION,
      cloudPassword: password,
      platform: 'Android 15',
      refreshTokenNeeded: true,
      terminalName: 'Perimeter',
      terminalMeta: 'perimeter',
    });
    let reply = await send();
    let result = reply.json.result || {};
    // Another region keeps this account. Ask there.
    if (!result.token && !result.MFAProcessId && result.appServerUrlV2) {
      this.pending.base = this.trusted(result.appServerUrlV2);
      reply = await send();
      result = reply.json.result || {};
    }
    if (result.token) return this.accept(result);
    if (result.MFAProcessId) {
      const types = result.supportedMFATypes || [];
      this.pending.process = result.MFAProcessId;
      this.pending.type = types.length && !types.includes(EMAIL_CODE) ? types[0] : EMAIL_CODE;
      await this.sendCode();
      return 'code';
    }
    if (WRONG_LOGIN.includes(codeOf(reply))) throw new CloudError('login');
    throw new CloudError(LOCKED.includes(codeOf(reply)) ? 'locked' : 'cloud');
  }

  // The password goes only to TP-Link, also after a redirect.
  trusted(address) {
    const url = new URL(address);
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.tplinkcloud.com')) throw new CloudError('cloud');
    return url.origin;
  }

  async sendCode() {
    if (!this.pending || !this.pending.process) throw new CloudError('signin');
    const { process: MFAProcessId, type: MFAType } = this.pending;
    const reply = await this.post('send code', '/api/v2/account/getPushVC4TerminalMFA', { MFAProcessId, MFAType });
    if (reply.status !== 200 || codeOf(reply)) throw new CloudError('cloud');
  }

  async enterCode(code) {
    if (!this.pending || !this.pending.process) throw new CloudError('signin');
    const { process: MFAProcessId, type: MFAType } = this.pending;
    const reply = await this.post('check code', '/api/v2/account/checkMFACodeAndLogin', {
      code, MFAProcessId, MFAType, terminalName: 'Perimeter', refreshTokenNeeded: true,
    });
    const result = reply.json.result || {};
    if (!result.token) throw new CloudError(reply.status >= 500 ? 'cloud' : 'code');
    return this.accept(result);
  }

  accept({ token, refreshToken = '' }) {
    const { email, terminal: id, base } = this.pending;
    this.pending = null;
    this.store.setAccount({ email, terminal: id, base, token, refreshToken });
    return 'ok';
  }

  signOut() {
    this.pending = null;
    this.listed.clear();
    this.store.setAccount(null);
  }

  // One refresh at a time. A second one would use up the first one's key.
  refresh() {
    this.refreshing = this.refreshing || (async () => {
      const { account } = this.store;
      const body = JSON.stringify({ method: 'refreshToken', params: { appType: APP, refreshToken: account.refreshToken, terminalUUID: account.terminal } });
      const reply = await call(account.base + '/', { headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body });
      const { token, refreshToken = account.refreshToken } = reply.json.result || {};
      this.note('refresh', { status: reply.status, code: codeOf(reply) });
      if (!token && (reply.status >= 500 || codeOf(reply) === -20004)) throw new CloudError('cloud');
      // Signed out while this ran. Do not bring the account back.
      if (this.store.account !== account) throw new CloudError('signin');
      this.store.setAccount({ ...account, token: token || '', refreshToken: token ? refreshToken : '' });
      if (!token) throw new CloudError('signin');
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  // Runs a request, and once more with a new token if the old one expired.
  async authorized(step, request) {
    const { account } = this.store;
    if (!account || !account.token) throw new CloudError('signin');
    let reply = await request(account);
    this.note(step, { status: reply.status, code: codeOf(reply) });
    if (!expired(reply)) return reply;
    if (this.store.account === account) await this.refresh();
    if (!this.store.account) throw new CloudError('signin');
    reply = await request(this.store.account);
    this.note(step + ' again', { status: reply.status, code: codeOf(reply) });
    if (expired(reply)) throw new CloudError('signin');
    return reply;
  }

  /* Cameras ---------------------------------------------------------------- */

  async things(region, page) {
    const reply = await this.authorized('list ' + region, ({ token, terminal: id }) => call(
      `https://${region}-app-server.iot.i.tplinkcloud.com/v2/things${page ? '?page=' + page : ''}`,
      {
        method: 'GET',
        headers: {
          Authorization: 'ut|' + token,
          'app-cid': `app:${APP}:${id}`,
          'x-app-name': APP,
          'x-app-version': APP_VERSION,
          'x-term-id': id,
          'x-ospf': 'Android 15',
          'x-net-type': 'wifi',
          'x-strict': '0',
          'x-locale': 'en_US',
          'Content-Type': 'application/json; charset=UTF-8',
          'User-Agent': `${APP}/${APP_VERSION}(Perimeter;Android 15)`,
        },
      },
    ));
    if (reply.status !== 200) throw new CloudError('cloud');
    return reply.json.data || [];
  }

  async list(region) {
    const found = new Map();
    for (let page = 0; page < 10; page += 1) {
      const things = await this.things(region, page);
      const before = found.size;
      things.forEach((thing) => found.set(thing.thingName, thing));
      if (found.size === before) break;
    }
    // For fault finding: which kinds of device the account has.
    this.note('kinds ' + region, { kinds: [...found.values()].map(({ deviceType, model }) => `${deviceType} ${model}`) });
    return [...found.values()].filter(({ deviceType }) => CAMERAS.includes(deviceType)).map((thing) => ({
      device: thing.thingName,
      type: thing.deviceType,
      name: Buffer.from(thing.nickname || '', 'base64').toString().trim() || thing.deviceName || thing.model || 'Camera',
      model: thing.model || '',
      region: (/\/\/(\w+)-app-server\./.exec(thing.appServerUrlV2) || [])[1] || region,
    }));
  }

  async cameras() {
    const { account } = this.store;
    const [, known] = /n-(\w+)-wap\./.exec((account && account.base) || '') || [];
    // Without a known region, ask all of them. The wrong ones refuse or are empty.
    const replies = await Promise.allSettled((known ? [known] : REGIONS).map((region) => this.list(region)));
    const lists = replies.filter(({ status }) => status === 'fulfilled').map(({ value }) => value);
    if (!lists.length) throw replies[0].reason;
    this.listed = new Map(lists.flat().map((camera) => [camera.device, camera]));
    this.note('cameras', { count: this.listed.size });
    return [...this.listed.values()];
  }

  async find(device) {
    if (!this.listed.has(device)) await this.cameras();
    const camera = this.listed.get(device);
    if (!camera) throw new CloudError('remote');
    return camera;
  }

  /* Live video ------------------------------------------------------------- */

  async open({ cloud: device, region, type = CAMERAS[0] }, quality) {
    const track = 'preview-' + device;
    const reply = await this.authorized('relay ' + region, ({ token, terminal: id }) => call(
      `https://${region}-cipc-api.i.tplinkcloud.com/v2/relay/request`,
      {
        headers: {
          Authorization: token,
          'X-Client-Id': id,
          'X-Source': 'tapo-app',
          'X-Brand': 'TPLINK',
          'X-Ca-Type': 'cloud-self',
          'X-Request-Signature': 'Perimeter',
          'Content-Type': 'application/json; charset=UTF-8',
          'User-Agent': `Tapo_APP/perimeter/${APP_VERSION}_Android/Android 15`,
        },
        body: JSON.stringify({
          cloudType: 2,
          customParams: '{"audio_config":{"encode_type":"G711ulaw","sample_rate":"16"}}',
          dataTimeoutCount: 0,
          deviceId: device,
          deviceType: type,
          playerId: id,
          preConnection: 0,
          resolution: quality === 'hi' ? 'HD' : 'VGA',
          rootCaVer: '1',
          streamType: 0,
          trackId: track,
        }),
      },
    ));
    const { relayUrl, relayIp, relayToken } = reply.json.result || {};
    if (reply.status >= 500) throw new CloudError('cloud');
    if (reply.status !== 200 || codeOf(reply) || !relayUrl || !relayToken) throw new CloudError('remote');
    return this.connect(new URL(relayUrl), relayIp, relayToken, track, quality);
  }

  // Resolves to a stream of MPEG-TS once the first video arrives.
  connect(url, ip, token, track, quality) {
    const head = relayHead({ url, token, track, terminal: this.store.account ? this.store.account.terminal : '' });
    if (!head) throw new CloudError('remote');
    const place = { host: ip || url.hostname, port: Number(url.port) || 443 };
    const socket = FAKE ? net.connect(place) : tls.connect({ ...place, servername: url.hostname, secureContext: secure() });
    const parser = new PartParser();
    const video = new PassThrough({ highWaterMark: 1 << 20 });
    video.on('error', () => {});
    return new Promise((resolve, reject) => {
      let started = false;
      const end = (reason, values = {}) => {
        if (socket.destroyed && video.destroyed) return;
        this.note('video ' + (started ? 'ended' : 'failed'), { quality, reason, ...values });
        socket.destroy();
        video.destroy();
        reject(new CloudError(reason === 'connection' ? 'cloud' : 'remote'));
      };
      socket.setTimeout(SILENCE, () => end('silence'));
      socket.on(FAKE ? 'connect' : 'secureConnect', () => socket.write(head + controlFrame(quality === 'hi' ? 'HD' : 'VGA')));
      socket.on('error', (error) => end(parser.status ? 'closed' : 'connection', { error: error.code }));
      socket.on('close', () => end('closed'));
      video.on('close', () => end('not needed'));
      video.on('drain', () => socket.resume());
      socket.on('data', (data) => {
        let parts;
        try {
          parts = parser.push(data);
        } catch (error) {
          return end('format');
        }
        if (parser.status && parser.status !== 200) return end('refused', { status: parser.status });
        for (const { type, body } of parts) {
          if (type.includes('application/json')) {
            const code = refusal(body);
            if (code) return end('refused', { code });
          } else if (type.includes('video/mp2t') && body.length) {
            if (!video.write(body)) socket.pause();
            if (!started) {
              started = true;
              this.note('video started', { quality });
              resolve(video);
            }
          }
        }
        return undefined;
      });
    });
  }

  // Opens the video and keeps it for a moment, so that go2rtc can continue with it.
  async check(camera, quality) {
    const slot = `${camera.cloud}_${quality}`;
    if (this.active.has(slot) || this.held.has(slot)) return 'ok';
    try {
      const video = await this.open(camera, quality);
      const drop = () => {
        if (this.held.get(slot) === video) this.held.delete(slot);
      };
      video.once('close', drop);
      this.held.set(slot, video);
      setTimeout(() => {
        if (this.held.get(slot) === video) video.destroy();
      }, HOLD);
      return 'ok';
    } catch (error) {
      return error.kind || 'remote';
    }
  }

  // go2rtc reads the video here, over HTTP.
  async serve(camera, quality, response) {
    const slot = `${camera.cloud}_${quality}`;
    let gone = false;
    response.on('close', () => {
      gone = true;
    });
    this.active.add(slot);
    response.on('close', () => this.active.delete(slot));
    try {
      const video = this.held.get(slot) || await this.open(camera, quality);
      this.held.delete(slot);
      if (gone) return video.destroy();
      response.writeHead(200, { 'Content-Type': 'video/mp2t' });
      return this.pass(video, camera, quality, response);
    } catch (error) {
      return response.writeHead(502).end();
    }
  }

  // Passes the video on, and continues with a new connection before the old one ends.
  pass(video, camera, quality, response) {
    let renewing = false;
    const stop = () => video.destroy();
    const ended = () => {
      if (!renewing) response.destroy();
    };
    const timer = setTimeout(async () => {
      renewing = true;
      const next = await this.open(camera, quality).catch(() => null);
      renewing = false;
      if (response.destroyed) return next && next.destroy();
      if (!next) return video.destroyed && response.destroy();
      response.off('close', stop);
      video.unpipe(response);
      video.off('close', ended);
      video.destroy();
      return this.pass(next, camera, quality, response);
    }, RENEW);
    response.on('close', stop);
    response.on('close', () => clearTimeout(timer));
    video.on('close', ended);
    video.pipe(response, { end: false });
  }
}

function refusal(body) {
  try {
    const { type, params } = JSON.parse(body.toString());
    return type === 'response' && params ? Number(params.error_code) || 0 : 0;
  } catch (error) {
    return 0;
  }
}

module.exports = { Cloud, signature };
