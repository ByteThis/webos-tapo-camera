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
