'use strict';
// Fullscreen video, and the largest tile. The TV plays only one video at a
// time. go2rtc sends the camera's own video over a WebSocket, and
// the TV's hardware decoder plays it.
class Player extends Connection {
  constructor(id, video, onState) {
    super(id, onState);
    this.video = video;
    this.quality = 'hi';
  }

  close() {
    if (this.socket) this.socket.close();
    this.socket = null;
    if (this.video.src) {
      URL.revokeObjectURL(this.video.src);
      this.video.removeAttribute('src');
      this.video.load();
    }
  }

  play() {
    const { video } = this;
    const codecs = ['avc1.640029', 'avc1.64002A', 'avc1.640033', 'hvc1.1.6.L153.B0']
      .filter((codec) => MediaSource.isTypeSupported(`video/mp4; codecs="${codec}"`));
    const socket = new WebSocket(Api.videoUrl(this.id));
    const queue = [];
    let buffer = null;
    this.socket = socket;
    socket.binaryType = 'arraybuffer';

    const pump = () => {
      if (this.socket !== socket || !buffer || buffer.updating) return; // After close(), the buffer is gone.
      const { buffered } = buffer;
      if (buffered.length && video.currentTime - buffered.start(0) > 20) buffer.remove(0, video.currentTime - 5);
      else if (queue.length) buffer.appendBuffer(queue.shift());
    };

    return new Promise((resolve) => {
      let last = 0;
      let still = 0;
      const timer = setInterval(() => {
        const { buffered } = video;
        const end = buffered.length ? buffered.end(buffered.length - 1) : 0;
        if (end - video.currentTime > 2.5) video.currentTime = end - 0.3;
        if (video.paused && end) video.play().catch(() => {});
        if (video.currentTime !== last) {
          last = video.currentTime;
          still = 0;
          if (video.videoWidth) this.picture();
        } else {
          still += 1;
          if (still > (this.state === 'live' ? 32 : 60)) finish();
        }
      }, 250);
      const finish = () => {
        clearInterval(timer);
        resolve();
      };
      socket.onopen = () => socket.send(JSON.stringify({ type: 'mse', value: codecs.join() }));
      socket.onclose = finish;
      socket.onmessage = ({ data }) => {
        if (typeof data !== 'string') {
          queue.push(data);
          pump();
          return;
        }
        const message = JSON.parse(data);
        if (message.type === 'error') finish();
        if (message.type !== 'mse') return;
        const source = new MediaSource();
        source.addEventListener('sourceopen', () => {
          buffer = source.addSourceBuffer(message.value);
          buffer.mode = 'segments';
          buffer.addEventListener('updateend', pump);
          pump();
        }, { once: true });
        video.src = URL.createObjectURL(source);
      };
    });
  }
}
