'use strict';
// Started as root through Homebrew Channel. Prepares the data folder, starts the
// helper as its own user, and prints the ports and the key for the app.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');

const APP = path.dirname(__dirname);
const DATA = '/var/lib/perimeter';
const SESSION = path.join(DATA, 'run', 'session.json');
const LOCK = path.join(DATA, 'launch.lock');
const USER = 7350; // Not used by webOS. No other program runs as this user.
const VERSION = JSON.parse(fs.readFileSync(path.join(APP, 'appinfo.json'), 'utf8')).version;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

function answers({ key, ports }) {
  return new Promise((resolve) => {
    const request = http.request({ host: '127.0.0.1', port: ports[0], path: `/${key}/state`, method: 'POST', timeout: 2000 });
    request.on('response', (response) => {
      response.resume();
      resolve(response.statusCode === 200);
    });
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
    request.end();
  });
}

async function session() {
  if (!fs.existsSync(SESSION)) return null;
  const found = JSON.parse(fs.readFileSync(SESSION, 'utf8'));
  return found.version === VERSION && await answers(found) ? found : null;
}

function stopOld() {
  for (const pid of fs.readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    try {
      if (fs.statSync('/proc/' + pid).uid === USER) process.kill(Number(pid), 'SIGKILL');
    } catch (error) { /* The process ended by itself. */ }
  }
}

// webOS can start the app twice at once. Without the lock, two helpers start,
// and the one that stops later deletes the other's files.
async function lock() {
  fs.mkdirSync(DATA, { recursive: true });
  for (;;) {
    try {
      fs.mkdirSync(LOCK);
      return;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    try {
      // A lock this old is from a start that was cut off.
      if (Math.abs(Date.now() - fs.statSync(LOCK).mtimeMs) > 12000) fs.rmdirSync(LOCK);
    } catch (error) { /* The other start just ended. */ }
    await wait(100);
  }
}

(async () => {
  await lock();
  let found = await session();
  if (!found) {
    stopOld();
    fs.rmSync(path.join(DATA, 'run'), { recursive: true, force: true });
    fs.chownSync(DATA, USER, USER);
    fs.chmodSync(DATA, 0o700);
    const bin = (name) => path.join(APP, 'bin', name);
    for (const name of ['go2rtc', 'ffmpeg']) fs.chmodSync(bin(name), 0o755);
    spawn(process.execPath, [path.join(__dirname, 'helper.js')], {
      cwd: DATA,
      detached: true,
      stdio: 'ignore',
      uid: USER,
      gid: USER,
      env: {
        PATH: '/usr/bin:/bin',
        HOME: DATA,
        PERIMETER_DATA: DATA,
        PERIMETER_GO2RTC: bin('go2rtc'),
        PERIMETER_FFMPEG: bin('ffmpeg'),
        PERIMETER_VERSION: VERSION,
      },
    }).unref();
    for (let i = 0; i < 80 && !found; i += 1) {
      await wait(100);
      found = await session();
    }
  }
  fs.rmdirSync(LOCK);
  process.stdout.write(JSON.stringify(found) + '\n');
})();
