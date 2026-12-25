'use strict';
// The real app in Chrome, used only with the remote's keys.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { until, wait } = require('./setup.js');
const { SHOTS, openApp } = require('./browser.js');

test('the app', async (t) => {
  const { lab, page, errors, press, see, focus, live, shot, go, type, typeAddress, scan, seeOn } = await openApp(t);

  await t.test('first launch: add a camera', async () => {
    await see('Your cameras, live on this TV');
    await shot('01-welcome');
    assert.strictEqual(await focus(), 'add');
    await press('ok');
    await see('Where is the camera?');
    await shot('19-where');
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
    await press('ok', 'ok');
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

  await t.test('10 tiles stay live, and the app still answers', async () => {
    await page.evaluate(async () => {
      const [{ id }] = state.cameras;
      for (let i = 3; i <= 11; i += 1) await Api.post('save', { ip: '127.0.0.1', loginFrom: id, name: 'Camera ' + i });
      await Api.post('tiles', { count: 10 });
      await refresh();
      home();
    });
    await live(10);
    await shot('13-ten');
    assert.strictEqual(await page.evaluate(() => Promise.race([Api.post('state').then((s) => s.tiles), sleep(2000)])), 10);
    const last = await page.evaluate(() => state.cameras[10].id);
    await go('more');
    assert.strictEqual(await focus(), last);
    await press('left');
    await live(10);
  });

  await t.test('choose the number of cameras and the layout on one screen', async () => {
    const widths = () => page.evaluate(() => [...document.querySelectorAll('.tile')].map((tile) => Math.round(tile.offsetWidth)));
    const saved = () => page.evaluate(async () => {
      const { tiles, layouts } = await Api.post('state');
      return [tiles, layouts[tiles]];
    });
    const checked = () => page.evaluate(() => [...document.querySelectorAll('.plans > div')].findIndex((plan) => plan.querySelector('svg')));
    await go('settings');
    assert.strictEqual(await focus(), 'screens');
    await see('10 cameras, 2 big, 8 small');
    await press('ok');
    await see('Cameras on screen');
    assert.strictEqual(await focus(), 'tiles10');
    await shot('13b-layout-ten');
    await press('left', 'left', 'left', 'left', 'left', 'ok');
    await see('2 big, 3 small');
    assert.strictEqual(await focus(), 'tiles5', 'the focus stays on the number');
    assert.strictEqual((await saved())[0], 5);
    await press('down');
    assert.strictEqual(await focus(), 'big2', 'Down goes to the current layout');
    await press('right', 'ok');
    await until(async () => (await checked()) === 1);
    assert.strictEqual(await focus(), 'big1', 'the focus stays on the layout');
    assert.deepStrictEqual(await saved(), [5, 1]);
    await shot('13b-layout');
    await press('up');
    assert.strictEqual(await focus(), 'tiles5');
    await press('back');
    await see('5 cameras, 1 big, 4 small');
    assert.strictEqual(await focus(), 'screens');
    await press('back');
    await live(5);
    assert.deepStrictEqual((await widths()).map((width) => width > 1000), [true, false, false, false, false]);
    await shot('13c-one-big');
    await go('settings');
    await go('screens');
    await go('tiles1');
    await until(() => page.evaluate(() => document.querySelectorAll('.plan i').length === 1));
    await shot('13d-layout-one');
    await go('tiles5');
    await see('1 big, 4 small');
    assert.strictEqual(await checked(), 1, 'the app remembers the layout');
    await go('tiles10');
    await see('2 big, 8 small');
    await press('back', 'back');
    await live(10);
  });

  await t.test('change the order with the remote and with the pointer', async () => {
    const names = () => page.evaluate(() => state.cameras.map(({ name }) => name).slice(0, 4));
    const saved = () => page.evaluate(async () => (await Api.post('state')).cameras.map(({ name }) => name).slice(0, 4));
    const [a, b, c, d] = await names();
    await go('settings');
    await press('down');
    assert.strictEqual(await focus(), 'order');
    await press('ok');
    await see('Press OK on a camera');
    await press('ok', 'down', 'down');
    await shot('13e-order');
    assert.deepStrictEqual(await names(), [b, c, a, d]);
    assert.deepStrictEqual(await saved(), [a, b, c, d], 'not saved yet');
    await press('back');
    assert.deepStrictEqual(await names(), [a, b, c, d], 'Back cancels');
    await press('down', 'ok', 'up', 'ok');
    await see('Saved');
    assert.deepStrictEqual(await saved(), [b, a, c, d]);
    await (await page.$$('.list > div'))[1].click();
    await see('Up or Down, then OK');
    await (await page.$$('.list > div'))[0].click();
    await until(async () => (await saved())[0] === a);
    assert.deepStrictEqual(await saved(), [a, b, c, d]);
    await press('back');
    assert.strictEqual(await focus(), 'order');
    await press('back');
    await live(10);
  });

  await t.test('settings, edit and delete', async () => {
    await go('settings');
    await see('Your cameras');
    assert.strictEqual(await focus(), 'screens');
    await shot('14-settings');
    await press('down', 'down', 'ok');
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
    await see('Your cameras');
    assert.strictEqual(await page.evaluate(() => state.cameras.length), 10);
    await press('back');
    await live(10);
  });

  await t.test('add a camera from a phone', async () => {
    await go('add');
    await go('home');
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
    const phone = await scan();
    await shot('17-phone');
    if (!phone) return t.diagnostic('This Chrome cannot read QR codes. Skipped the phone page.');
    assert.strictEqual(await phone.$eval('#ip', (input) => input.value), lab.details.ip);
    assert.strictEqual(await phone.$eval('#user', (input) => input.value), lab.details.user);
    await phone.type('#pass', lab.details.pass);
    await phone.type('#name', 'From phone');
    await phone.screenshot({ path: path.join(SHOTS, '18-phone-page.png') });
    await phone.click('#send');
    await seeOn(phone, 'Look at your TV');
    await see('Is this the right camera?');
    return press('ok').then(() => see('From phone'));
  });

  await t.test('Back on the grid closes the app, with no errors on the way', async () => {
    await press('back');
    assert.ok(await page.evaluate(() => window.closed_by_app));
    assert.deepStrictEqual(errors, []);
  });
});
