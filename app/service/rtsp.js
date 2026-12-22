'use strict';
// Asks a camera for its stream description. This tells apart a wrong login,
// a missing camera and a closed video port, which go2rtc does not report.
const net = require('net');
const crypto = require('crypto');

const PORT = Number(process.env.PERIMETER_RTSP_PORT) || 554;
const md5 = (text) => crypto.createHash('md5').update(text).digest('hex');

function authorization(header, user, pass, uri) {
  const field = (name) => (new RegExp(name + '="([^"]*)"', 'i').exec(header) || [])[1];
  if (!/WWW-Authenticate: *Digest/i.test(header)) {
    return 'Basic ' + Buffer.from(user + ':' + pass).toString('base64');
  }
  const realm = field('realm');
  const nonce = field('nonce');
  const response = md5(md5(`${user}:${realm}:${pass}`) + `:${nonce}:` + md5(`DESCRIBE:${uri}`));
  return `Digest username="${user}", realm="${realm}", nonce="${nonce}", uri="${uri}", response="${response}"`;
}

// Resolves to: ok | login | unreachable | no_video
function probe({ ip, user, pass }, { port = PORT, timeout = 5000 } = {}) {
  return new Promise((resolve) => {
    const uri = `rtsp://${ip}:${port}/stream2`;
    const socket = net.connect({ host: ip, port });
    let sent = 0;
    let reply = '';
    const finish = (result) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish(sent ? 'no_video' : 'unreachable'), timeout);
    const describe = (auth) => {
      sent += 1;
      socket.write(`DESCRIBE ${uri} RTSP/1.0\r\nCSeq: ${sent}\r\nAccept: application/sdp\r\n` +
        (auth ? `Authorization: ${auth}\r\n` : '') + '\r\n');
    };
    socket.on('connect', () => describe());
    socket.on('error', (error) => finish(error.code === 'ECONNREFUSED' || sent ? 'no_video' : 'unreachable'));
    socket.on('close', () => finish('no_video'));
    socket.on('data', (data) => {
      reply += data;
      if (!reply.includes('\r\n\r\n')) return;
      const header = reply;
      reply = '';
      const status = Number(header.split(' ')[1]);
      if (status === 200) finish('ok');
      else if (status !== 401) finish('no_video');
      else if (sent > 1) finish('login');
      else describe(authorization(header, user, pass, uri));
    });
  });
}

function streamUrl({ ip, user, pass }, stream) {
  // encodeURIComponent leaves !'()* as they are. Encode them too.
  const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return `rtsp://${encode(user)}:${encode(pass)}@${ip}:${PORT}/${stream}`;
}

module.exports = { probe, streamUrl };
