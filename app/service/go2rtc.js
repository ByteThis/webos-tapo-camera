'use strict';
// Runs go2rtc and talks to it through a private socket file.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { streamUrl } = require('./rtsp');

class Go2rtc {
  constructor({ go2rtc, ffmpeg, dir, cloudUrl }) {
    this.bin = go2rtc;
    this.ffmpeg = ffmpeg;
    this.dir = dir;
    this.cloudUrl = cloudUrl;
    this.socket = path.join(dir, 'api.sock');
    this.config = path.join(dir, 'go2rtc.yaml');
    this.streams = new Map();
  }

  async start() {
    // No network ports, and ffmpeg is the only program it may start.
    fs.writeFileSync(this.config, [
      'app: {modules: [api, ws, http, mpeg, rtsp, exec, ffmpeg, mjpeg, mp4]}',
      `api: {listen: "", unix_listen: ${JSON.stringify(this.socket)}}`,
      'rtsp: {listen: ""}',
      // Without -q:v, ffmpeg makes blocky pictures. The other settings halve the
      // work of HD video, with almost no loss at the size of a tile.
      `ffmpeg: {bin: ${JSON.stringify(this.ffmpeg)}, global: "-hide_banner -threads 1 -flags2 +fast -skip_loop_filter all", mjpeg: "-c:v mjpeg -q:v 3 -sws_flags fast_bilinear"}`,
      `exec: {allow_paths: [${JSON.stringify(this.ffmpeg)}]}`,
      'log: {level: error}',
      '',
    ].join('\n'), { mode: 0o600 });
    this.child = spawn(this.bin, ['-config', this.config], { cwd: this.dir, stdio: 'ignore' });
    this.child.on('error', () => {});
    this.child.on('exit', () => {
      if (!this.stopped) setTimeout(() => this.start(), 1000);
    });
    for (let i = 0; i < 50; i += 1) {
      const up = await this.call('GET', '/api/streams').then(() => true, () => false);
      if (up) break;
      await new Promise((done) => setTimeout(done, 100));
    }
    for (const [id, camera] of this.streams) await this.add(id, camera);
  }

  stop() {
    this.stopped = true;
    this.child.kill();
  }

  async add(id, camera) {
    this.streams.set(id, camera);
    const put = (name, sources) => this.call('PUT', '/api/streams?name=' + name +
      sources.map((source) => '&src=' + encodeURIComponent(source)).join(''));
    const source = (quality) => (camera.cloud ? this.cloudUrl(id, quality) : streamUrl(camera, quality === 'hi' ? 'stream1' : 'stream2'));
    await put(id + '_hi', [source('hi'), `ffmpeg:${id}_hi#video=mjpeg#width=1280`]);
    await put(id + '_lo', [source('lo'), `ffmpeg:${id}_lo#video=mjpeg`]);
  }

  async remove(id) {
    if (!this.streams.delete(id)) return;
    await this.call('DELETE', `/api/streams?src=${id}_hi`);
    await this.call('DELETE', `/api/streams?src=${id}_lo`);
  }

  request(options) {
    return http.request({ socketPath: this.socket, ...options });
  }

  call(method, url) {
    return new Promise((resolve, reject) => {
      const request = this.request({ method, path: url });
      request.on('error', reject);
      request.on('response', (response) => {
        response.resume();
        response.on('end', () => (response.statusCode === 200 ? resolve() : reject(new Error('go2rtc ' + response.statusCode))));
      });
      request.end();
    });
  }
}

module.exports = { Go2rtc };
