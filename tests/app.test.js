'use strict';
// The real app in Chrome, used only with the remote's keys.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { ROOT, start, until, wait } = require('./setup.js');

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = path.join(ROOT, 'build/test/screens');
const CODES = { left: 37, up: 38, right: 39, down: 40, ok: 13, back: 461 };

test('the app', async (t) => {
  const lab = await start();
  const session = await lab.launch();
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ['--autoplay-policy=no-user-gesture-required'], defaultViewport: { width: 1920, height: 1080 } });
  t.after(async () => {
    await browser.close();
    lab.stop();
  });
  fs.mkdirSync(SHOTS, { recursive: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.evaluateOnNewDocument((reply) => {
    window.PalmServiceBridge = class {
      call() {
        setTimeout(() => this.onservicecallback(reply), 50);
      }
    };
    window.close = () => {
      window.closed_by_app = true;
    };
  }, JSON.stringify({ returnValue: true, stdoutString: JSON.stringify(session) }));

  const press = async (...keys) => {
    for (const key of keys) {
      await page.evaluate((keyCode) => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'keyCode', { value: keyCode });
        (document.activeElement || document.body).dispatchEvent(event);
      }, typeof key === 'number' ? key : CODES[key]);
      await wait(30);
    }
  };
  const text = () => page.evaluate(() => document.body.innerText);
  const see = (words) => until(async () => (await text()).includes(words)).catch(async () => assert.fail(`Did not see "${words}" in:\n${await text()}`));
  const focus = () => page.evaluate(() => (Focus.current() ? Focus.current().dataset.go : null));
  const live = (count) => until(() => page.evaluate((n) => document.querySelectorAll('.tile.live').length === n, count));
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
  const go = async (id) => {
    await page.evaluate((target) => Focus.to(target), id);
    await press('ok');
  };
  const type = async (value) => {
    await page.evaluate(() => document.activeElement.select());
    await page.keyboard.type(value);
    await press('ok');
  };
  const typeAddress = async (address) => {
    await press(...Array(16).fill(8));
    await press(...[...address].map((c) => (c === '.' ? 190 : c.charCodeAt(0))));
    await go('next');
  };

  await page.goto('file://' + path.join(ROOT, 'app/index.html'));

  await t.test('first launch: add a camera', async () => {
    await see('Your cameras, live on this TV');
    await shot('01-welcome');
    assert.strictEqual(await focus(), 'add');
    await press('ok');
    await see('What is the IP address?');
    await shot('02-address');
    await typeAddress(lab.details.ip);
    await see('What is the user?');
    await shot('03-user');
    await type(lab.details.user);
    await see('What is the password?');
    await type('wrong');
    await see('What do you want to call it?');
    await shot('05-name');
    await press('ok');
    await see('Wrong user or password');
    await shot('06-wrong-password');
  });

  await t.test('fix the password, see the preview, save', async () => {
    await press('ok');
    await see('What is the password?');
    await go('show');
    assert.strictEqual(await page.evaluate(() => document.querySelector('input').type), 'text');
    await go('field');
    await shot('04-password');
    await type(lab.details.pass);
    await see('Is this the right camera?');
    await live(1);
    await shot('07-preview');
    await press('ok');
    await see('Front gate');
    await live(1);
  });

  await t.test('reuse the login for a second camera', async () => {
    await press('up');
    assert.strictEqual(await focus(), 'add');
    await shot('08-grid-menu');
    await press('ok');
    await typeAddress(lab.details.ip);
    await see('Same as Front gate');
    await shot('09-reuse-login');
    await press('ok');
    await see('What do you want to call it?');
    await press('ok');
    await see('Is this the right camera?');
    await press('ok');
    await live(2);
    await shot('10-grid');
  });

  await t.test('fullscreen, then Back to the same tile', async () => {
    const [first, second] = await page.evaluate(() => state.cameras.map(({ id }) => id));
    await go(second);
    await live(1);
    assert.ok(await page.evaluate(() => document.querySelector('video').videoWidth) === 1280);
    await shot('11-fullscreen');
    await wait(6300);
    assert.ok(await page.evaluate(() => document.querySelector('.bar').classList.contains('hidden')), 'controls hide');
    await press('left');
    assert.strictEqual(await page.evaluate(() => stack[1].props.id), first);
    await press('back');
    assert.strictEqual(await focus(), first);
    await live(2);
  });

  await t.test('a camera that comes back reconnects by itself', async () => {
    lab.unplug();
    await see('Video not available');
    await shot('12-problem');
    await lab.plug();
    await live(2);
  });

  await t.test('8 tiles stay live', async () => {
    await page.evaluate(async () => {
      const [{ id }] = state.cameras;
      for (let i = 3; i <= 9; i += 1) await Api.post('save', { ip: '127.0.0.1', loginFrom: id, name: 'Camera ' + i });
      await Api.post('tiles', { count: 8 });
      await refresh();
      home();
    });
    await live(8);
    await shot('13-eight');
    const last = await page.evaluate(() => state.cameras[8].id);
    await go('more');
    assert.strictEqual(await focus(), last);
    await press('left');
    await live(8);
  });

  await t.test('settings, edit and delete', async () => {
    await go('settings');
    await see('Cameras on screen');
    assert.strictEqual(await focus(), 'tiles8');
    await shot('14-settings');
    await press('down', 'ok');
    await see('Delete camera');
    await live(1);
    await shot('15-edit');
    await go('name');
    await go('field');
    await type('Main <gate>');
    await see('Main <gate>');
    await go('delete');
    await see('Delete Main <gate>?');
    await shot('16-delete');
    assert.strictEqual(await focus(), 'keep');
    await press('back');
    assert.strictEqual(await focus(), 'delete');
    await press('ok', 'right', 'ok');
    await see('Cameras on screen');
    assert.strictEqual(await page.evaluate(() => state.cameras.length), 8);
    await press('back');
    await live(8);
  });

  await t.test('add a camera from a phone', async () => {
    await go('add');
    await typeAddress(lab.details.ip);
    await go('new');
    await see('What is the user?');
    await page.keyboard.type(lab.details.user);
    await go('phone'); // From the user screen.
    await see('Type on your phone');
    await press('back');
    await see('What is the user?');
    await press('ok');
    await see('What is the password?');
    await go('phone'); // From the password screen.
    await until(() => page.evaluate(() => Boolean(document.querySelector('.qr svg'))));
    await shot('17-phone');
    const image = await (await page.$('.qr')).screenshot({ encoding: 'base64' });
    const url = await page.evaluate(async (data) => {
      if (!window.BarcodeDetector) return null;
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
      return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(bitmap))[0].rawValue;
    }, image);
    if (!url) return t.diagnostic('This Chrome cannot read QR codes. Skipped the phone page.');
    // A second browser. A new tab would hide the app, and that closes the phone page.
    const other = await puppeteer.launch({ executablePath: CHROME });
    t.after(() => other.close());
    const phone = await other.newPage();
    await phone.setViewport({ width: 390, height: 844 });
    await phone.goto(url);
    assert.strictEqual(await phone.$eval('#ip', (input) => input.value), lab.details.ip);
    assert.strictEqual(await phone.$eval('#user', (input) => input.value), lab.details.user);
    await phone.type('#pass', lab.details.pass);
    await phone.type('#name', 'From phone');
    await phone.screenshot({ path: path.join(SHOTS, '18-phone-page.png') });
    await phone.click('#send');
    await until(() => phone.evaluate(() => document.body.innerText.includes('Look at your TV')));
    await see('Is this the right camera?');
    return press('ok').then(() => see('From phone'));
  });

  await t.test('Back on the grid closes the app, with no errors on the way', async () => {
    await press('back');
    assert.ok(await page.evaluate(() => window.closed_by_app));
    assert.deepStrictEqual(errors, []);
  });
});
