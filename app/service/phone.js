'use strict';
// A one-time page on the home network, so that a phone can send camera details.
// The key is in the QR code after "#". Browsers never send that part, so
// somebody who listens on the Wi-Fi sees only encrypted text.
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const nacl = require('./vendor/nacl-fast.min.js');

const FILES = {
  '/': ['phone.html', 'text/html; charset=utf-8'],
  '/nacl.js': ['vendor/nacl-fast.min.js', 'text/javascript'],
};
const FIELDS = ['ip', 'user', 'pass', 'name', 'email', 'code'];
const MORE = ['code', 'login', 'cloud'];
const MAX_BODY = 4096;
const MAX_FAILURES = 10;
const LIFETIME = 10 * 60 * 1000;

function lanAddress() {
  const all = Object.values(os.networkInterfaces()).flat();
  const found = all.find((address) => address.family === 'IPv4' && !address.internal);
  return found ? found.address : null;
}

function open(key, body) {
  const bytes = new Uint8Array(Buffer.from(body, 'base64'));
  const plain = nacl.secretbox.open(bytes.subarray(24), bytes.subarray(0, 24), key);
  if (!plain) return null;
  const details = JSON.parse(Buffer.from(plain).toString('utf8'));
  return Object.fromEntries(FIELDS.filter((field) => field in details).map((field) => [field, String(details[field])]));
}

// onDetails returns the word that the phone gets as an answer. After the words
// in MORE, the phone can send another message. All other words close the page.
function startPhone(onDetails, ip = lanAddress()) {
  const key = new Uint8Array(crypto.randomBytes(32));
  const seen = new Set(); // A copied message does not work a second time.
  let failures = 0;
  let timer;
  const server = http.createServer((request, response) => {
    const file = request.method === 'GET' && FILES[request.url];
    if (file) {
      response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' });
      response.end(fs.readFileSync(path.join(__dirname, file[0])));
      return;
    }
    if (request.method !== 'POST' || request.url !== '/send') {
      response.writeHead(404).end();
      return;
    }
    let body = '';
    request.on('data', (data) => {
      body += data;
      if (body.length > MAX_BODY) request.destroy();
    });
    request.on('end', async () => {
      let details = null;
      try {
        details = seen.has(body) ? null : open(key, body);
        seen.add(body);
      } catch (error) { /* Not our phone page. Treated as a failure below. */ }
      const answer = details && await onDetails(details);
      response.writeHead(details ? 200 : 403, { Connection: 'close' }).end(String(answer || ''));
      if (!details) failures += 1;
      if ((details && !MORE.includes(answer)) || failures >= MAX_FAILURES) stop();
    });
  });
  const stop = () => {
    clearTimeout(timer);
    server.close();
  };
  timer = setTimeout(stop, LIFETIME);
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, ip, () => resolve({
      stop,
      url: `http://${ip}:${server.address().port}/#${Buffer.from(key).toString('base64url')}`,
    }));
  });
}

module.exports = { startPhone, lanAddress };
