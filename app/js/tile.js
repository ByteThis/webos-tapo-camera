'use strict';
// Splits go2rtc's MJPEG stream into JPEG pictures.
class FrameParser {
  constructor() {
    this.rest = new Uint8Array(0);
  }

  push(chunk) {
    let data = chunk;
    if (this.rest.length) {
      data = new Uint8Array(this.rest.length + chunk.length);
      data.set(this.rest);
      data.set(chunk, this.rest.length);
    }
    const frames = [];
    for (;;) {
      const header = String.fromCharCode(...data.subarray(0, 200));
      const start = header.indexOf('\r\n\r\n') + 4;
      const length = Number((/Content-Length: *(\d+)/i.exec(header.slice(0, start)) || [])[1]);
      if (start < 4 || !length || data.length < start + length) break;
      frames.push(data.slice(start, start + length));
      data = data.subarray(start + length);
    }
    this.rest = data.slice();
    return frames;
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Keeps one camera connected and reports its state:
// connecting | live | reconnecting | offline | novideo | login, and for cloud
// cameras also remote | cloud | signin
const STATES = { unreachable: 'offline', no_video: 'novideo' };
class Connection {
  constructor(id, onState) {
    this.id = id;
    this.onState = onState;
    this.quality = 'lo';
    this.seen = 0; // Time of the last picture.
  }

  start(again = false) {
    this.stopped = false;
    this.run(again);
    return this;
  }

  stop() {
    this.stopped = true;
    this.close();
  }

  set(state) {
    if (this.stopped || this.state === state) return;
    this.state = state;
    this.onState(state);
  }

  async run(again) {
    this.set('connecting');
    while (!this.stopped) {
      const { result } = this.id === 'preview' ? { result: 'ok' }
        : await Api.post('check', { id: this.id, again, quality: this.quality }).catch(() => ({ result: 'unreachable' }));
      again = false;
      if (this.stopped) return;
      if (result === 'login' || result === 'signin') {
        this.set(result);
        return; // Wait for new details. More tries could lock the camera.
      }
      if (result === 'ok') {
        this.set(this.seen ? 'reconnecting' : 'connecting');
        await this.play().catch(() => {});
        this.close();
        if (this.stopped) return;
        this.set(this.seen ? 'reconnecting' : 'connecting');
        await sleep(1000);
      } else {
        this.set(STATES[result] || result);
        // Ask TP-Link less often than a camera at home.
        await sleep(result === 'remote' || result === 'cloud' ? 30000 : 4000);
      }
    }
  }

  picture() {
    this.seen = Date.now();
    this.set('live');
  }
}

// Draws a camera on a canvas. Eight <img> streams slow the TV's menus to
// 17 frames per second. The same pictures on canvases keep about 58.
class Tile extends Connection {
  constructor(id, canvas, onState, slot, quality = 'lo') {
    super(id, onState);
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: false });
    this.slot = slot;
    this.quality = quality;
  }

  close() {
    if (this.abort) this.abort.abort();
  }

  async play() {
    this.abort = new AbortController();
    const { signal } = this.abort;
    let watchdog = setTimeout(() => this.close(), 15000);
    try {
      const response = await fetch(Api.imagesUrl(this.id, this.slot, this.quality), { signal });
      const reader = response.body.getReader();
      const parser = new FrameParser();
      const queue = [];
      let last = performance.now();
      let time = 0;
      let count = 0;
      this.show(queue, () => time / count, signal);
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        const frames = parser.push(value);
        if (!frames.length) continue;
        clearTimeout(watchdog);
        watchdog = setTimeout(() => this.close(), 8000);
        const now = performance.now();
        time = time * 0.95 + now - last;
        count = count * 0.95 + frames.length;
        last = now;
        queue.push(...frames);
        if (queue.length > 30) queue.splice(0, queue.length - 4); // Too late to show.
      }
    } finally {
      clearTimeout(watchdog);
    }
  }

  // The Tapo cloud sends pictures in groups. This shows them one by one, at
  // the camera's own speed.
  async show(queue, interval, signal) {
    while (!signal.aborted) {
      const start = performance.now();
      if (queue.length > 8) queue.shift(); // Too slow. Skip a picture to stay live.
      const frame = queue.shift();
      if (frame) await this.draw(frame).catch(() => {});
      const pause = frame ? interval() : 10;
      await sleep(Math.max(0, pause - (performance.now() - start)));
    }
  }

  async draw(frame) {
    const bitmap = await createImageBitmap(new Blob([frame], { type: 'image/jpeg' }));
    if (this.stopped) return bitmap.close();
    if (this.canvas.width !== bitmap.width) {
      this.canvas.width = bitmap.width;
      this.canvas.height = bitmap.height;
    }
    this.context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return this.picture();
  }
}

if (typeof module !== 'undefined') module.exports = { FrameParser };
