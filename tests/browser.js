'use strict';
// Opens the real app in Chrome, with the real helper and fake cameras.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer-core');
const { ROOT, start, until, wait } = require('./setup.js');

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SHOTS = path.join(ROOT, 'build/test/screens');
const CODES = { left: 37, up: 38, right: 39, down: 40, ok: 13, back: 461 };

async function openApp(t) {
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

  // Reads the QR code and opens it in a second browser, like a phone. A new
  // tab would hide the app, and that closes the phone page.
  const scan = async () => {
    await until(() => page.evaluate(() => Boolean(document.querySelector('.qr svg'))));
    const image = await (await page.$('.qr')).screenshot({ encoding: 'base64' });
    const url = await page.evaluate(async (data) => {
      if (!window.BarcodeDetector) return null;
      const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
      return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(bitmap))[0].rawValue;
    }, image);
    if (!url) return null;
    const other = await puppeteer.launch({ executablePath: CHROME });
    t.after(() => other.close());
    const phone = await other.newPage();
    await phone.setViewport({ width: 390, height: 844 });
    await phone.goto(url);
    return phone;
  };
  const seeOn = (phone, words) => until(() => phone.evaluate((text) => document.body.innerText.includes(text), words));

  await page.goto('file://' + path.join(ROOT, 'app/index.html'));
  return { lab, page, errors, press, see, focus, live, shot, go, type, typeAddress, scan, seeOn };
}

module.exports = { SHOTS, openApp };
