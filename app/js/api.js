'use strict';
// Starts the helper on the TV and talks to it.
const Api = {
  base: null,

  start() {
    const folder = '/media/developer/apps/usr/palm/applications/com.cmiguel.perimeter';
    return new Promise((resolve, reject) => {
      const bridge = new PalmServiceBridge();
      const timer = setTimeout(() => reject(new Error('timeout')), 20000);
      bridge.onservicecallback = (reply) => {
        clearTimeout(timer);
        try {
          const { key, ports } = JSON.parse(JSON.parse(reply).stdoutString);
          Api.base = ports.map((port) => `127.0.0.1:${port}/${key}`);
          resolve();
        } catch (error) {
          reject(error);
        }
      };
      bridge.call('luna://org.webosbrew.hbchannel.service/exec', JSON.stringify({
        command: `/usr/bin/node ${folder}/service/launch.js`,
      }));
    });
  },

  async post(action, body = {}) {
    const response = await fetch(`http://${Api.base[0]}/${action}`, { method: 'POST', body: JSON.stringify(body) });
    if (!response.ok) throw new Error(action);
    return response.json();
  },

  // Stays open while the app is in use. The helper stops when it closes.
  async listen(signal, onEvent) {
    const response = await fetch(`http://${Api.base[0]}/events`, { signal });
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      text += value;
      const lines = text.split('\n');
      text = lines.pop();
      lines.map((line) => JSON.parse(line)).forEach(onEvent);
    }
  },

  // The browser opens at most 6 connections to a port. Tile 0 is a WebSocket,
  // 1 to 5 use the second port, and 6 to 9 leave 2 on the first one for the rest.
  imagesUrl: (id, slot = 0, quality = 'lo') => `http://${Api.base[slot < 6 ? 1 : 0]}/images/${id}/${quality}`,
  videoUrl: (id) => `ws://${Api.base[0]}/video/${id}`,
};
