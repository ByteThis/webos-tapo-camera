'use strict';
// The Tapo cloud screens in Chrome, with the remote's keys and with a phone.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { until } = require('./setup.js');
const { SHOTS, openApp } = require('./browser.js');

test('the app with the Tapo cloud', async (t) => {
  const { lab, page, errors, press, see, focus, live, shot, go, type, scan, seeOn } = await openApp(t);
  const { cloud } = lab;

  await t.test('sign in with the remote', async () => {
    await see('Your cameras, live on this TV');
    await press('ok');
    await see('Where is the camera?');
    assert.strictEqual(await focus(), 'home');
    await press('down', 'ok');
    await see('What is your Tapo email?');
    await shot('20-email');
    await type(cloud.email);
    await see('What is your Tapo password?');
    await shot('21-tapo-password');
    await type('wrong');
    await see('Wrong email or password');
    await shot('22-wrong-tapo-password');
    await press('ok');
    await see('What is your Tapo password?');
    await type(cloud.pass);
    await see('Enter the code');
    await press(...[...'000000'].map((c) => c.charCodeAt(0)));
    await shot('23-code');
    assert.strictEqual(await focus(), 'next');
    await press('ok');
    await see('Wrong code');
    await see('Enter the code');
    await press(...[...cloud.code].map((c) => c.charCodeAt(0)), 'ok');
    await see('Which camera?');
    await see('Garage <2>');
    await shot('24-which-camera');
  });

  await t.test('add a camera, and watch it', async () => {
    assert.strictEqual(await focus(), 'pick0');
    await press('ok');
    await see('Is this the right camera?');
    await live(1);
    await shot('25-cloud-preview');
    await press('ok');
    await see('Beach house');
    await live(1);
    await press('ok');
    await until(() => page.evaluate(() => document.querySelector('video') && document.querySelector('video').videoWidth === 1280));
    await live(1);
    await shot('26-cloud-fullscreen');
    await press('back');
    await live(1);
  });

  await t.test('an added camera cannot be added again, and Back goes one level up', async () => {
    await go('add');
    await go('cloud');
    await see('Already added');
    assert.strictEqual(await focus(), 'pick1');
    await go('pick0');
    await see('This camera is already on this TV');
    await press('back');
    await see('Where is the camera?');
    assert.strictEqual(await focus(), 'cloud');
    await press('back');
    await live(1);
  });

  await t.test('edit shows only what a cloud camera has', async () => {
    await go('settings');
    await press('down', 'ok');
    await see('Delete camera');
    assert.ok(!await page.evaluate(() => document.body.innerText.includes('IP address')));
    await shot('27-cloud-edit');
    await press('back', 'back');
    await live(1);
  });

  await t.test('sign in again from the camera, on a phone', async () => {
    cloud.refreshToken = 'gone';
    cloud.expire();
    await go(await page.evaluate(() => state.cameras[0].id)); // Fullscreen needs a new connection, and TP-Link refuses it.
    await see('Signed out of Tapo');
    await shot('28-signed-out');
    await press('ok');
    await see('Sign in to Tapo again');
    await press('ok');
    await see('What is your Tapo email?');
    await go('phone');
    const phone = await scan();
    await shot('29-phone-sign-in');
    if (!phone) return t.diagnostic('This Chrome cannot read QR codes. Skipped the phone page.');
    await seeOn(phone, 'Sign in to Tapo');
    assert.strictEqual(await phone.$eval('#email', (input) => input.value), cloud.email);
    await phone.type('#pass', 'wrong');
    await phone.screenshot({ path: path.join(SHOTS, '30-phone-sign-in-page.png') });
    await phone.click('#send');
    await seeOn(phone, 'Wrong email or password');
    await phone.$eval('#pass', (input) => { input.value = ''; });
    await phone.type('#pass', cloud.pass);
    await phone.click('#send');
    await seeOn(phone, 'Enter the code');
    await see('Enter it on your phone');
    await phone.type('#code', '999999');
    await phone.click('#send');
    await seeOn(phone, 'Wrong code');
    await phone.$eval('#code', (input) => { input.value = ''; });
    await phone.type('#code', cloud.code);
    await phone.screenshot({ path: path.join(SHOTS, '31-phone-code-page.png') });
    await phone.click('#send');
    await seeOn(phone, 'Look at your TV');
    return live(1);
  });

  await t.test('a camera without video gives a clear message', async () => {
    cloud.offline.add('CAM2');
    await go('add');
    await go('cloud');
    await see('Garage <2>');
    await press('ok');
    await see('No video from Garage <2>');
    await shot('32-cloud-offline');
    await press('back');
    await see('Which camera?');
    await until(async () => await focus() === 'pick1');
  });

  await t.test('sign out', async () => {
    await go('signout');
    await see('Where is the camera?');
    await go('cloud');
    await see('What is your Tapo email?');
    assert.deepStrictEqual(errors, []);
  });
});
