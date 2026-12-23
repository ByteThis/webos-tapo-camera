'use strict';
// The format of TP-Link's video relay: one endless HTTP request, and an answer
// in parts. A part is MPEG-TS video or a JSON message.
const CLIENT = '--client-stream-boundary--';
const DEVICE = '--device-stream-boundary--';
const MAX_HEAD = 64 * 1024;
const MAX_PART = 16 * 1024 * 1024;

class PartParser {
  constructor() {
    this.status = 0; // The HTTP status, when it has arrived.
    this.chunks = [];
    this.size = 0;
    this.need = 0; // Do not look again before this many bytes.
  }

  push(chunk) {
    this.chunks.push(chunk);
    this.size += chunk.length;
    if (this.size < this.need) return [];
    let data = Buffer.concat(this.chunks);
    const parts = [];
    this.need = 0;
    if (!this.status) {
      const end = data.indexOf('\r\n\r\n');
      if (end < 0) return this.keep(data, parts);
      this.status = Number(data.toString('latin1', 0, end).split(' ')[1]);
      if (!this.status) throw new Error('No HTTP status');
      data = data.subarray(end + 4);
    }
    for (;;) {
      const start = data.indexOf(DEVICE);
      const end = start < 0 ? -1 : data.indexOf('\r\n\r\n', start);
      if (end < 0) return this.keep(data, parts);
      const head = data.toString('latin1', start, end);
      const length = Number((/content-length: *(\d+)/i.exec(head) || [])[1]);
      if (!(length <= MAX_PART)) throw new Error('No part length');
      if (data.length < end + 4 + length) {
        this.need = end + 4 + length;
        return this.keep(data, parts);
      }
      parts.push({
        type: ((/content-type: *([^\r\n]+)/i.exec(head) || [])[1] || '').toLowerCase(),
        body: data.subarray(end + 4, end + 4 + length),
      });
      data = data.subarray(end + 4 + length);
    }
  }

  keep(data, parts) {
    if (!this.need && data.length > MAX_HEAD) throw new Error('Too much data without a part');
    this.chunks = data.length ? [data] : [];
    this.size = data.length;
    return parts;
  }
}

function controlFrame(resolution) {
  const body = JSON.stringify({ type: 'request', seq: 1, params: { preview: { audio: ['default'], channels: [0], resolutions: [resolution] }, method: 'get' } });
  return `--${CLIENT}\r\nContent-Type: application/json\r\nX-Data-Window-Size: 40\r\nContent-Length: ${body.length}\r\n\r\n${body}\r\n`;
}

// Returns null if a value could add its own header lines.
function relayHead({ url, token, track, terminal }) {
  if (/[\r\n]/.test(token + track + terminal)) return null;
  return [
    `POST ${url.pathname}${url.search}&retryTime=0 HTTP/1.1`,
    `Host: ${url.host}`,
    'User-Agent: Client=TP-Link_Tapo_Android Android 3.20.512/1.3',
    'Accept: */*',
    'Keep-Relay: 3600',
    `Content-Type: multipart/mixed;boundary=${CLIENT}`,
    'Content-Length: 9223372036854775807',
    `X-token: ${token}`,
    'X-Client-Model: Perimeter',
    `X-Client-UUID: ${terminal}`,
    `X-Track-Id: ${track}`,
    'X-Redirect-Times: 0',
    'X-Pull-Mode: 2',
    'X-Compete: 1',
    'X-Version: 2.0',
    'X-Arrive-Latency: 200',
    '\r\n',
  ].join('\r\n');
}

module.exports = { PartParser, controlFrame, relayHead };
