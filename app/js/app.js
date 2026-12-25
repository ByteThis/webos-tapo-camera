'use strict';

const KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 461: 'back', 27: 'back', 8: 'erase' };
const IDLE_AFTER = 6000;
const NAMES = ['Front gate', 'Front door', 'Back yard', 'Driveway', 'Garage', 'Garden', 'Living room', 'Hallway'];
const ICONS = {
  plus: 'M12 5v14M5 12h14',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  order: 'M8 20V5M4 9l4-4 4 4M16 4v15M12 15l4 4 4-4',
  layout: 'M3 5h18v14H3zM14 5v14M14 12h7',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6',
  check: 'M4 12l6 6L20 6',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3',
  off: 'M3 3l18 18M4 8h10v3M20 8v8l-4-2M4 8v9h12',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l5 5M8.5 8.5l5 5M13.5 8.5l-5 5',
  erase: 'M8 6h12v12H8l-5-6zM11 9.5l5 5M16 9.5l-5 5',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  phone: 'M7 3h10v18H7zM11 18h2',
  home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6',
  cloud: 'M7 19a4.5 4.5 0 01-.5-9A6 6 0 0118 9.5a4.8 4.8 0 01-.5 9.5z',
  logo: 'M3 9V5a2 2 0 012-2h4M15 3h4a2 2 0 012 2v4M21 15v4a2 2 0 01-2 2h-4M9 21H5a2 2 0 01-2-2v-4M12 11a1 1 0 100 2 1 1 0 000-2',
};

const $ = (selector) => document.querySelector(selector);
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const icon = (name, more = '') => `<svg class="icon ${more}" viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
const button = (id, text, image, more = '') => `<div class="button ${more}" data-go="${id}" role="button" tabindex="-1">${image ? icon(image) : ''}<span>${esc(text)}</span></div>`;
const brand = `<div class="brand">${icon('logo')}Perimeter</div>`;
const help = (title, intro, steps) => `<div class="help"><b>${title}</b>${intro}<ol>${steps.map((step) => `<li>${step}</li>`).join('')}</ol></div>`;
const accountHelp = (title) => help(title, 'It is the Camera Account, not your TP-Link login. In the Tapo app:',
  ['Open the camera', 'Open its settings', 'Advanced settings', 'Camera account']);
const addressHelp = help('Find the IP address', 'In the Tapo app:', ['Open the camera', 'Open its settings', 'Device info']);

const signInHelp = `<div class="help"><b>Good to know</b><ul><li>This also works for cameras in another home.</li>
  <li>The TV keeps an access key, not your password.</li><li>TP-Link does not support this. It can stop working at any time.</li></ul></div>`;

const PROBLEMS = ['login', 'offline', 'novideo', 'signin', 'remote', 'cloud'];
const MESSAGES = {
  connecting: '<div class="spinner"></div><span>Connecting</span>',
  reconnecting: '<div class="spinner"></div><b class="wait">Reconnecting</b><span class="ago"></span>',
  offline: `${icon('off', 'big bad')}<b>Camera offline</b><span>Check its power and Wi-Fi</span>`,
  novideo: `${icon('off', 'big bad')}<b>Video not available</b><span>Press OK to fix it</span>`,
  login: `${icon('lock', 'big bad')}<b>Wrong user or password</b><span>Press OK to fix it</span>`,
  signin: `${icon('lock', 'big bad')}<b>Signed out of Tapo</b><span>Press OK to sign in</span>`,
  remote: `${icon('off', 'big bad')}<b>Camera offline</b><span>Press OK for help</span>`,
  cloud: `${icon('cloud', 'big bad')}<b>No connection to Tapo</b><span>Press OK for help</span>`,
  live: '',
};

let state = { cameras: [], tiles: 4, layouts: {}, prefix: '', account: null };
const stack = []; // The open screens. Back removes the last one.
let screen = null;
let idleTimer = null;
let toastTimer = null;
let session = null;
let shownAt = 0;
let pointerAt = '';

/* Moving between screens ------------------------------------------------- */

function show(focus) {
  const { name, props } = stack[stack.length - 1];
  if (screen && screen.leave) screen.leave();
  $('#dialog').innerHTML = '';
  Focus.root = $('#screen');
  screen = SCREENS[name](props);
  $('#screen').innerHTML = `<div>${screen.html}</div>`;
  if (screen.enter) screen.enter();
  if (!typing()) Focus.to(focus || screen.focus);
  shownAt = Date.now();
  wake();
}

function open(name, props = {}, { replace } = {}) {
  const top = stack[stack.length - 1];
  const focused = Focus.current();
  if (top && focused) top.focus = focused.dataset.go;
  if (replace) stack.pop();
  stack.push({ name, props });
  show();
}

function back() {
  if (stack.length === 1) {
    window.close();
    return;
  }
  stack.pop();
  show(stack[stack.length - 1].focus);
}

function home(focus) {
  stack.length = 0;
  stack.push(state.cameras.length ? { name: 'grid', props: {} } : { name: 'welcome', props: {} });
  if (focus) {
    const index = state.cameras.findIndex((camera) => camera.id === focus);
    stack[0].props.page = Math.max(0, Math.floor(index / state.tiles));
  }
  show(focus);
}

async function refresh() {
  state = await Api.post('state');
}

function confirmDelete(camera) {
  const from = Focus.current().dataset.go;
  const close = () => {
    $('#dialog').innerHTML = '';
    Focus.root = $('#screen');
    screen.dialog = null;
    Focus.to(from);
  };
  $('#dialog').innerHTML = `<div class="box"><h1>Delete ${esc(camera.name)}?</h1>
    <p>This removes the camera${camera.cloud ? '' : ' and its password'} from this TV. The camera itself does not change.</p>
    <div class="row">${button('keep', 'Keep camera')}${button('delete', 'Delete', 'trash', 'delete')}</div></div>`;
  Focus.root = $('#dialog');
  screen.dialog = {
    back: close,
    on: {
      keep: close,
      delete: async () => {
        await Api.post('remove', { id: camera.id });
        await refresh();
        const settings = stack.findIndex((entry) => entry.name === 'settings');
        if (settings < 0 || !state.cameras.length) return home();
        stack.length = settings + 1;
        return show('add');
      },
    },
  };
  Focus.to('keep');
}

function toast(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').classList.add('on');
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 2500);
}

function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    document.body.classList.add('idle');
    if (screen.idle && !screen.dialog) screen.idle();
  }, IDLE_AFTER);
}

/* Shared parts ----------------------------------------------------------- */

const camera = (id) => state.cameras.find((item) => item.id === id);
const openProblem = (id, result) => open('problem', { draft: { ...camera(id), ready: true }, result, saved: true });

function paintState(element, connection, status) {
  element.classList.toggle('problem', status !== 'live');
  element.classList.toggle('live', status === 'live');
  element.querySelector('.message').innerHTML = MESSAGES[status];
  const ago = element.querySelector('.ago');
  const count = () => {
    if (!ago || !ago.isConnected) return;
    ago.textContent = `Last picture ${Math.max(1, Math.round((Date.now() - connection.seen) / 1000))} seconds ago`;
    setTimeout(count, 1000);
  };
  count();
}

// The number of big tiles that the person chose for this number of cameras.
const layoutOf = (count) => (LAYOUTS[count].includes(state.layouts[count]) ? state.layouts[count] : LAYOUTS[count][0]);
const layoutName = (count, big) => (big ? `${big} big, ${count - big} small` : count === 1 ? '1 camera' : `${count} equal`);

function startTile(element, id, slot, quality) {
  const video = element.querySelector('video');
  const paint = (status) => paintState(element, element.tile, status);
  element.tile = video ? new Player(id, video, paint) : new Tile(id, element.querySelector('canvas'), paint, slot, quality);
  return element.tile.start();
}

const steps = (draft, number) => (draft.id ? '' : `<div class="steps">${[1, 2, 3, 4]
  .map((step) => `<i class="${step <= number ? 'on' : ''}"></i>`).join('')}<span>Step ${number} of 4</span></div>`);

// A text field that uses the TV's keyboard.
function textField({ value, type = 'text', placeholder = '', max = 128 }) {
  return `<div class="field" data-go="field" tabindex="-1"><input type="${type}" value="${esc(value || '')}" placeholder="${esc(placeholder)}"
    maxlength="${max}" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false"></div>`;
}

const typing = () => document.activeElement && document.activeElement.tagName === 'INPUT';

// The keys to type numbers, for screens without the TV's keyboard.
const pad = (keys) => `<div class="pad">${keys.map((key) => `<div ${key ? `data-go="key${key}" tabindex="-1"` : 'class="none"'}>${key === 'erase' ? icon('erase') : key}</div>`).join('')}</div>`;
const digitOf = (code) => (code >= 48 && code <= 57 ? code - 48 : code >= 96 && code <= 105 ? code - 96 : null);

function showPassword() {
  const input = $('.field input');
  const hidden = input.type === 'password';
  input.type = hidden ? 'text' : 'password';
  $('[data-go="show"] span').textContent = hidden ? 'Hide' : 'Show';
}

function edit() {
  const input = $('.field input');
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

// Every step of adding a camera can continue on the phone.
const phoneButton = (draft) => (draft.id ? '' : button('phone', 'Use my phone', 'phone'));

// After a change: test new details, or go to the next question.
function advance(draft, next) {
  if (draft.ready) open('testing', { draft });
  else open(next, { draft });
}

async function save(draft) {
  const saved = await Api.post('save', draft);
  await refresh();
  const editing = draft.id ? stack.findIndex((entry) => entry.name === 'camera') : -1;
  if (editing < 0) {
    home(saved.id);
  } else {
    stack.length = editing + 1;
    show(stack[editing].focus);
  }
  toast('Saved');
}

// After a sign-in: back to the camera that needed it, or choose a new camera.
async function signedIn(draft) {
  await refresh();
  if (draft.from) return home(draft.from);
  stack.length = stack.findIndex((entry) => entry.name === 'source') + 1;
  stack.push({ name: 'pick', props: {} });
  return show();
}

/* Screens ---------------------------------------------------------------- */

const SCREENS = {
  starting: () => ({
    html: '<div class="page middle center"><div class="spinner"></div></div>',
  }),

  broken: () => ({
    html: `<div class="page middle">${icon('off', 'big bad')}<h1 style="margin-top:24px">Perimeter cannot start its video service</h1>
      <p>Open Homebrew Channel, then its settings. Make sure that the root status is OK. Then try again.</p>${button('again', 'Try again')}</div>`,
    on: { again: begin },
  }),

  welcome: () => ({
    html: `<div class="welcome"></div><div class="page middle">${brand}<h1 style="font-size:88px;max-width:900px;margin-top:40px">Your cameras, live on this TV</h1>
      <p style="font-size:38px;margin-bottom:44px">Use cameras in this home, or your Tapo account.</p>${button('add', 'Add a camera', 'plus')}</div>`,
    on: { add: () => open('source') },
  }),

  grid(props) {
    const pages = Math.ceil(state.cameras.length / state.tiles);
    props.page = Math.min(props.page || 0, pages - 1);
    const first = props.page * state.tiles;
    const cameras = state.cameras.slice(first, first + state.tiles);
    const big = layoutOf(cameras.length);
    const rects = tileLayout(cameras.length, big);
    // The TV's processor cannot show more HD tiles than this.
    const hd = cameras.length < 5 ? 4 : cameras.length < 8 ? 3 : cameras.length < 9 || big === 2 ? 2 : 1;
    const turn = (step) => {
      props.page = (props.page + step + pages) % pages;
      show();
      toast(`Page ${props.page + 1} of ${pages}`);
    };
    const bar = (visible) => $('.bar').classList.toggle('hidden', !visible);
    const inBar = () => Focus.current() && Focus.current().closest('.bar');
    const lastTile = { id: null };
    const on = {
      add: () => open('source'),
      settings: () => open('settings'),
      more: () => turn(1),
    };
    cameras.forEach(({ id }) => {
      on[id] = () => {
        const { tile } = $(`[data-go="${id}"]`);
        if (PROBLEMS.includes(tile.state)) {
          openProblem(id, tile.state);
        } else {
          open('full', { id, picture: tile.seen ? tile.canvas : null });
        }
      };
    });
    return {
      html: `${cameras.map(({ id, name }, i) => `<div class="tile ${rects[i].w < 520 ? 'small' : ''}" data-go="${id}" tabindex="-1"
          style="left:${96 + rects[i].x}px;top:${54 + rects[i].y}px;width:${rects[i].w}px;height:${rects[i].h}px">
          ${i ? '<canvas></canvas>' : '<video muted></video>'}<div class="message"></div><div class="name">${esc(name)}</div></div>`).join('')}
        <div class="bar top">${brand}<div class="gap"></div>${pages > 1 ? button('more', 'More cameras', 'right') : ''}
        ${button('add', 'Add camera', 'plus')}${button('settings', 'Settings', 'settings')}</div>`,
      focus: cameras[0].id,
      on,
      enter: () => cameras.forEach(({ id }, i) => startTile($(`[data-go="${id}"]`), id, i, i < hd ? 'hi' : 'lo')),
      leave: () => document.querySelectorAll('.tile').forEach((element) => element.tile.stop()),
      pointer: () => bar(true),
      idle() {
        if (inBar()) Focus.to(lastTile.id || cameras[0].id);
        bar(false);
      },
      key(key) {
        if (key === 'back' && inBar()) {
          Focus.to(lastTile.id || cameras[0].id);
          bar(false);
          return true;
        }
        if (!inBar() && Focus.current()) lastTile.id = Focus.current().dataset.go;
        if (key === 'down' && inBar()) {
          Focus.to(lastTile.id || cameras[0].id);
          bar(false);
          return true;
        }
        if (key === 'up' && !inBar()) {
          const box = Focus.current().getBoundingClientRect();
          const above = [...document.querySelectorAll('.tile')].some((item) => item.getBoundingClientRect().bottom <= box.top + 1);
          if (above) return false;
          bar(true);
          Focus.to('add');
          return true;
        }
        if ((key === 'left' || key === 'right') && !inBar()) {
          bar(false);
          if (!Focus.move(key) && pages > 1) turn(key === 'left' ? -1 : 1);
          return true;
        }
        return false;
      },
    };
  },

  full(props) {
    let player;
    const element = () => $('.full');
    const bar = () => $('.bar');
    const step = (count) => {
      const index = state.cameras.findIndex(({ id }) => id === props.id);
      props.id = state.cameras[(index + count + state.cameras.length) % state.cameras.length].id;
      props.picture = null;
    };
    const change = (count, focus) => {
      step(count);
      show(focus);
      if (!focus) bar().classList.add('label');
    };
    const several = state.cameras.length > 1;
    return {
      html: `<div class="tile full"><video muted></video><canvas></canvas><div class="message"></div></div>
        <div class="bar bottom"><div class="title">${esc(camera(props.id).name)}</div><div class="gap"></div>
        ${several ? button('previous', 'Previous', 'left') + button('next', 'Next', 'right') : ''}
        ${button('all', 'All cameras', 'grid')}${button('edit', 'Edit', 'edit')}</div>`,
      focus: 'all',
      on: {
        previous: () => change(-1, 'previous'),
        next: () => change(1, 'next'),
        all: () => home(props.id),
        edit: () => open('camera', { id: props.id }),
      },
      enter() {
        const canvas = element().querySelector('canvas');
        if (props.picture) {
          canvas.width = props.picture.width;
          canvas.height = props.picture.height;
          canvas.getContext('2d').drawImage(props.picture, 0, 0);
        }
        player = new Player(props.id, element().querySelector('video'), (status) => {
          paintState(element(), player, status);
          if (PROBLEMS.includes(status)) bar().classList.add('hidden'); // OK then opens the solution.
        });
        player.start();
      },
      leave: () => player.stop(),
      pointer: () => bar().classList.remove('hidden', 'label'),
      idle: () => bar().classList.add('hidden'),
      key(key) {
        if (key === 'back') {
          home(props.id);
          return true;
        }
        if (!bar().classList.contains('hidden') && !bar().classList.contains('label')) return false;
        if ((key === 'left' || key === 'right') && several) {
          change(key === 'left' ? -1 : 1);
        } else if (key === 'ok' && PROBLEMS.includes(player.state)) {
          openProblem(props.id, player.state);
        } else {
          bar().classList.remove('hidden', 'label');
          Focus.to('all');
        }
        return true;
      },
    };
  },

  source: () => ({
    html: `<div class="page"><h1>Where is the camera?</h1><p>Choose how this TV gets the video.</p><div class="list ways">
      <div data-go="home" tabindex="-1">${icon('home', 'big')}<div><b>In this home</b><span class="value">Direct and fast. Needs the IP address, user and password.</span></div></div>
      <div data-go="cloud" tabindex="-1">${icon('cloud', 'big')}<div><b>Anywhere, with my Tapo account</b><span class="value">Over the internet. Needs your Tapo app login.</span></div></div></div></div>`,
    focus: 'home',
    on: {
      home: () => open('address', { draft: {} }),
      cloud: () => (state.account && state.account.ready ? open('pick') : open('email', { draft: { email: state.account ? state.account.email : '' } })),
    },
  }),

  email({ draft }) {
    const next = () => {
      const email = $('.field input').value.trim();
      if (!/.@./.test(email)) return edit();
      draft.email = email;
      return open('tapopass', { draft });
    };
    const phone = () => {
      draft.email = $('.field input').value.trim();
      open('phone', { draft });
    };
    return {
      html: `<div class="page"><div class="two"><div><h1>What is your Tapo email?</h1><p>The login of the Tapo app on your phone.</p>
        ${textField({ value: draft.email })}<div class="row">${button('next', 'Next', 'right')}${button('phone', 'Use my phone', 'phone')}</div></div><div>${signInHelp}</div></div></div>`,
      on: { field: edit, next, phone },
      submit: next,
      enter: edit,
    };
  },

  tapopass({ draft }) {
    const next = () => {
      const { value } = $('.field input');
      if (!value) return edit();
      return open('signing', { draft, action: 'signin', body: { email: draft.email, pass: value } });
    };
    return {
      html: `<div class="page"><div class="two"><div><h1>What is your Tapo password?</h1><p>For ${esc(draft.email)}</p>
        <div class="password">${textField({ type: 'password' })}${button('show', 'Show', 'eye')}</div>
        <div class="row">${button('next', 'Sign in', 'right')}${button('phone', 'Use my phone', 'phone')}</div></div><div>${signInHelp}</div></div></div>`,
      on: { field: edit, next, show: showPassword, phone: () => open('phone', { draft }) },
      submit: next,
      enter: edit,
    };
  },

  signing({ draft, action, body }) {
    let left = false;
    return {
      html: `<div class="page middle center"><div class="spinner" style="width:96px;height:96px;margin-bottom:44px"></div>
        <h1>Signing in to Tapo</h1><p>This can take 20 seconds.</p>${button('cancel', 'Cancel')}</div>`,
      on: { cancel: back },
      async enter() {
        const { result } = await Api.post(action, body).catch(() => ({ result: 'cloud' }));
        if (left) return undefined;
        if (result === 'ok') return signedIn(draft);
        if (result === 'code' && action === 'signin') return open('code', { draft }, { replace: true });
        if (result === 'code') {
          back();
          return toast('Wrong code. Try again.');
        }
        return open('problem', { draft: { ...draft, signingIn: true }, result }, { replace: true });
      },
      leave() {
        left = true;
      },
    };
  },

  code({ draft }) {
    let code = '';
    const paint = () => {
      $('.field').innerHTML = `${code}<span class="caret"></span>`;
      $('[data-go="next"]').toggleAttribute('aria-disabled', code.length < 4);
    };
    const press = (key) => {
      code = key === 'erase' ? code.slice(0, -1) : (code + key).slice(0, 8);
      paint();
      if (key !== 'erase' && code.length === 6) Focus.to('next');
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'erase'];
    const on = {
      next: () => open('signing', { draft, action: 'entercode', body: { code } }),
      phone: () => open('phone', { draft, code: true }),
      async resend() {
        const { result } = await Api.post('sendcode');
        toast(result === 'ok' ? 'New code sent' : 'That did not work. Try again.');
      },
    };
    keys.filter(Boolean).forEach((key) => {
      on['key' + key] = () => press(key);
    });
    return {
      html: `<div class="page"><div class="two"><div><h1>Enter the code</h1><p>TP-Link sent a code to ${esc(draft.email)}.</p><div class="field"></div>
        <div class="row">${button('next', 'Sign in', 'right')}${button('phone', 'Use my phone', 'phone')}${button('resend', 'Send a new code')}</div></div>${pad(keys)}</div></div>`,
      focus: 'key1',
      on,
      enter: paint,
      key(key, number) {
        const digit = digitOf(number);
        if (digit !== null) press(String(digit));
        else if (key === 'erase') press('erase');
        else return false;
        return true;
      },
    };
  },

  pick() {
    let left = false;
    const on = {
      async signout() {
        await Api.post('signout');
        await refresh();
        back();
        toast('Signed out');
      },
    };
    return {
      html: `<div class="page"><h1>Which camera?</h1><p>Signed in as ${esc(state.account ? state.account.email : '')}</p><div class="picks"><div class="spinner"></div></div></div>`,
      on,
      async enter() {
        const { result, cameras = [] } = await Api.post('cloudcameras').catch(() => ({ result: 'cloud' }));
        if (left) return undefined;
        if (result === 'signin') return refresh().then(() => open('email', { draft: { email: state.account ? state.account.email : '' } }, { replace: true }));
        if (result !== 'ok') return open('problem', { draft: { picking: true }, result: 'cloud' }, { replace: true });
        cameras.forEach(({ device, name, added }, i) => {
          on['pick' + i] = () => (added ? toast('This camera is already on this TV') : open('testing', { draft: { cloud: device, name, ready: true } }));
        });
        $('.picks').innerHTML = `${cameras.length ? `<div class="list long">${cameras.map(({ name, model, added }, i) => `<div data-go="pick${i}" tabindex="-1">${esc(name)}<div class="gap"></div><span class="value">${added ? 'Already added' : esc(model)}</span>${icon(added ? 'check' : 'right')}</div>`).join('')}</div>`
          : '<p>This Tapo account has no cameras.</p>'}<div class="row" style="margin-top:36px">${button('signout', 'Sign out')}</div>`;
        const last = stack[stack.length - 1].focus;
        return Focus.to(last || (cameras.length ? 'pick' + Math.max(0, cameras.findIndex(({ added }) => !added)) : 'signout'));
      },
      leave() {
        left = true;
      },
    };
  },

  address({ draft }) {
    if (draft.ip === undefined) draft.ip = state.prefix;
    const next = () => {
      if (draft.ready) return advance(draft);
      return open(state.cameras.some(({ user }) => user) ? 'login' : 'user', { draft });
    };
    const paint = () => {
      const fixed = draft.ip.startsWith(state.prefix) ? state.prefix : '';
      $('.field').innerHTML = `<span class="fixed">${esc(fixed)}</span>${esc(draft.ip.slice(fixed.length))}<span class="caret"></span>`;
      $('[data-go="next"]').toggleAttribute('aria-disabled', !Address.valid(draft.ip));
    };
    const press = (key) => {
      draft.ip = key === 'erase' ? draft.ip.slice(0, -1) : Address.type(draft.ip, key);
      paint();
    };
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'erase'];
    const on = { next, phone: () => open('phone', { draft }) };
    keys.forEach((key) => {
      on['key' + key] = () => press(key);
    });
    return {
      html: `<div class="page"><div class="two"><div>${steps(draft, 1)}<h1>What is the IP address?</h1>
        <p>In the Tapo app, open the camera, then its settings, then Device info.</p><div class="field"></div>
        <div class="row">${button('next', 'Next', 'right')}${phoneButton(draft)}</div></div>
        ${pad(keys)}</div></div>`,
      focus: 'key1',
      on,
      enter: paint,
      key(key, code) {
        const digit = digitOf(code);
        if (digit !== null) press(String(digit));
        else if (code === 190 || code === 110) press('.');
        else if (key === 'erase') press('erase');
        else return false;
        if (Address.valid(draft.ip) && /\.\d{3}$/.test(draft.ip)) Focus.to('next');
        return true;
      },
    };
  },

  login({ draft }) {
    // One entry for each different user name.
    const logins = state.cameras.filter(({ user }, i) => user && state.cameras.findIndex((other) => other.user === user) === i);
    const on = {
      new() {
        if (draft.loginFrom) {
          delete draft.loginFrom;
          delete draft.user;
        }
        open('user', { draft });
      },
    };
    logins.forEach(({ id, user }) => {
      on[id] = () => {
        draft.loginFrom = id;
        draft.user = user;
        delete draft.pass;
        advance(draft, 'name');
      };
    });
    return {
      html: `<div class="page"><div class="two"><div>${steps(draft, 2)}<h1>Use the same login?</h1>
        <p>You already saved a user and password for another camera.</p><div class="list">
        ${logins.slice(0, 4).map(({ id, name, user }) => `<div data-go="${id}" tabindex="-1">${icon('check')}Same as ${esc(name)}<div class="gap"></div><span class="value">User: ${esc(user)}</span></div>`).join('')}
        <div data-go="new" tabindex="-1">${icon('edit')}Enter a new user and password</div></div></div>
        <div>${accountHelp('Where do I find this?')}</div></div></div>`,
      focus: logins[0].id,
      on,
    };
  },

  user({ draft }) {
    const next = () => {
      const user = $('.field input').value.trim();
      if (!user) return edit();
      if (draft.loginFrom && user !== draft.user) delete draft.loginFrom;
      draft.user = user;
      return open('password', { draft });
    };
    const phone = () => {
      draft.user = $('.field input').value.trim();
      open('phone', { draft });
    };
    return {
      html: `<div class="page"><div class="two"><div>${steps(draft, 2)}<h1>What is the user?</h1><p>The user name of the Camera Account.</p>
        ${textField({ value: draft.user })}<div class="row">${button('next', 'Next', 'right')}${phoneButton(draft)}</div></div><div>${accountHelp('Where do I find this?')}</div></div></div>`,
      on: { field: edit, next, phone },
      submit: next,
      enter: edit,
    };
  },

  password({ draft }) {
    const kept = Boolean(draft.id || draft.loginFrom);
    const next = () => {
      const { value } = $('.field input');
      if (!value && !kept) return edit();
      draft.pass = value;
      if (value) delete draft.loginFrom;
      return advance(draft, 'name');
    };
    return {
      html: `<div class="page"><div class="two"><div>${steps(draft, 3)}<h1>What is the password?</h1>
        <p>${kept ? 'Leave this empty to keep the saved password.' : 'All symbols are allowed.'}</p>
        <div class="password">${textField({ value: draft.pass, type: 'password' })}${button('show', 'Show', 'eye')}</div>
        <div class="row">${button('next', draft.ready ? 'Test the camera' : 'Next', 'right')}${phoneButton(draft)}</div></div><div>${accountHelp('Where do I find this?')}</div></div></div>`,
      on: {
        field: edit,
        next,
        phone: () => open('phone', { draft }),
        show: showPassword,
      },
      submit: next,
      enter: edit,
    };
  },

  name({ draft }) {
    const names = NAMES.filter((name) => !state.cameras.some((other) => other.name === name)).slice(0, 6);
    const choose = async (name) => {
      if (!name) return edit();
      if (draft.id) {
        await Api.post('rename', { id: draft.id, name });
        await refresh();
        back();
        return toast('Saved');
      }
      draft.name = name;
      draft.ready = true;
      return open('testing', { draft });
    };
    const typed = () => choose($('.field input').value.trim());
    const on = { field: edit, next: typed };
    names.forEach((name, i) => {
      on['name' + i] = () => choose(name);
    });
    return {
      html: `<div class="page"><div style="width:1180px">${steps(draft, 4)}<h1>What do you want to call it?</h1><p>Choose a name, or type your own.</p>
        <div class="row" style="margin-bottom:36px">${names.map((name, i) => button('name' + i, name)).join('')}</div>
        ${textField({ value: draft.name, placeholder: 'Your own name', max: 40 })}${button('next', draft.id ? 'Save' : 'Test the camera', draft.id ? 'check' : 'right')}</div></div>`,
      focus: draft.name ? 'field' : 'name0',
      on,
      submit: typed,
    };
  },

  testing({ draft }) {
    let left = false;
    return {
      html: `<div class="page middle center"><div class="spinner" style="width:96px;height:96px;margin-bottom:44px"></div>
        <h1>Connecting to ${esc(draft.name)}</h1><p>This can take ${draft.cloud ? 20 : 10} seconds.</p>${button('cancel', 'Cancel')}</div>`,
      on: { cancel: back },
      async enter() {
        const { result } = await Api.post('test', draft).catch(() => ({ result: 'unreachable' }));
        if (left) return;
        if (result === 'ok') open('preview', { draft }, { replace: true });
        else open('problem', { draft, result }, { replace: true });
      },
      leave() {
        left = true;
      },
    };
  },

  preview({ draft }) {
    return {
      html: `<div class="page"><div class="two level" style="grid-template-columns:1080px 1fr;gap:70px"><div class="tile" style="position:relative;height:607px"><canvas></canvas><div class="message"></div></div>
        <div><h1>${draft.id ? 'It works' : 'Is this the right camera?'}</h1><p>${esc(draft.name)}, ${draft.cloud ? 'over the internet' : esc(draft.ip)}</p>
        <div style="display:flex;flex-direction:column;align-items:flex-start;gap:22px">${button('save', draft.id ? 'Save changes' : 'Save camera', 'check')}${button('change', draft.cloud ? 'Choose another camera' : 'Change details', draft.cloud ? 'left' : 'edit')}</div></div></div></div>`,
      on: {
        save: () => save(draft),
        change() {
          if (draft.id || draft.cloud) return back();
          draft.ready = false;
          return open('address', { draft });
        },
      },
      enter: () => startTile($('.tile'), 'preview', 0),
      leave() {
        $('.tile').tile.stop();
        Api.post('endtest').catch(() => {});
      },
    };
  },

  problem(props) {
    const { draft, result, saved } = props;
    const again = async () => {
      if (draft.picking) return open('pick', {}, { replace: true });
      if (draft.signingIn) return back();
      if (!saved) return open('testing', { draft }, { replace: true });
      toast('Connecting');
      const reply = await Api.post('check', { id: draft.id, again: true }).catch(() => ({ result }));
      if (stack[stack.length - 1].props !== props) return undefined;
      if (reply.result === 'ok') return back();
      props.result = reply.result;
      return show('again');
    };
    const change = {
      signin: () => open('email', { draft: { email: state.account ? state.account.email : '', from: draft.id } }),
      password: () => open('password', { draft }),
      user: () => open('user', { draft }),
      address: () => open('address', { draft }),
      email: () => open('email', { draft }),
      again,
    };
    const kinds = {
      signin: ['lock', 'Sign in to Tapo again', 'TP-Link ended the sign-in of this TV. Your cameras are still saved.', button('signin', 'Sign in', 'right'), signInHelp],
      badlogin: ['lock', 'Wrong email or password', 'Use the same login as in the Tapo app. After 5 wrong passwords, TP-Link locks the login for some minutes.',
        button('again', 'Change password', 'edit') + button('email', 'Change email'), signInHelp],
      locked: ['lock', 'The Tapo login is locked', 'There were too many wrong passwords. Wait 10 minutes, then try again.', button('again', 'Try again'), signInHelp],
      remote: ['off', `No video from ${esc(draft.name || 'this camera')}`, 'The Tapo cloud works, but this camera sends no video. Check that it is online in the Tapo app.',
        button('again', 'Try again'), ''],
      cloud: ['cloud', 'No connection to the Tapo cloud', 'Check that this TV has internet. If it does, the Tapo service has a problem. Try again later.', button('again', 'Try again'), ''],
      login: ['lock', 'Wrong user or password', 'The camera answered, but refused the login. Use the Camera Account from the Tapo app, not your TP-Link login.',
        button('password', 'Change password', 'edit') + button('user', 'Change user') + button('again', 'Try again'), accountHelp('Where do I find this?')],
      unreachable: ['search', `No camera at ${esc(draft.ip)}`, 'Check that the camera has power and uses the same network as this TV. Its IP address may have changed.',
        button('again', 'Try again') + button('address', 'Change IP address', 'edit'), addressHelp],
      novideo: ['off', 'This camera does not share its video', 'The camera answered, but its video connection (RTSP) is off. Create a Camera Account in the Tapo app, then try again.',
        button('again', 'Try again') + button('address', 'Change IP address', 'edit'), accountHelp('Create a Camera Account')],
    };
    const [image, title, text, buttons, side] = kinds[draft.signingIn && result === 'login' ? 'badlogin' : { offline: 'unreachable', no_video: 'novideo' }[result] || result];
    return {
      html: `<div class="page"><div class="two level"><div>${icon(image, 'big bad')}<h1 style="margin-top:24px">${title}</h1><p>${text}</p><div class="row">${buttons}</div></div><div>${side}</div></div></div>`,
      on: change,
    };
  },

  phone({ draft, code: askCode }) {
    const signIn = 'email' in draft;
    const answers = signIn ? { email: draft.email || '', ...(askCode ? { code: '' } : {}) } : { ip: draft.ip || '', user: draft.user || '', name: draft.name || '' };
    return {
      html: `<div class="page"><div class="two level"><div><h1>Type on your phone</h1><p>Scan the code with a phone on the same Wi-Fi as this TV.</p>
        <p class="note">${signIn ? 'Sign in to Tapo on your phone. Keep this screen open.' : 'The code works once. It stops working when you leave this screen.'}</p><div class="row">${button('stop', 'Type on the TV instead')}</div></div><div class="qr"></div></div></div>`,
      on: { stop: back },
      async enter() {
        const { url } = await Api.post('phonestart');
        const code = qrcode(0, 'M');
        // The phone page starts with the answers so far. Never the password.
        code.addData(`${url}&${new URLSearchParams(answers)}`);
        code.make();
        const box = $('.qr');
        if (box) box.innerHTML = code.createSvgTag({ scalable: true, margin: 4 });
      },
      leave: () => Api.post('phonestop').catch(() => {}),
      signin(result) {
        if (result === 'ok') return signedIn(draft);
        if (result === 'locked') return open('problem', { draft: { ...draft, signingIn: true }, result }, { replace: true });
        if (result === 'code') $('.note').textContent = 'TP-Link sent a code to your email. Enter it on your phone.';
        return undefined;
      },
      phone(details) {
        Object.assign(draft, details, { ready: true });
        delete draft.loginFrom;
        open('testing', { draft }, { replace: true });
      },
    };
  },

  settings() {
    const on = { screens: () => open('screens'), add: () => open('source'), order: () => open('order') };
    state.cameras.forEach(({ id }) => {
      on[id] = () => open('camera', { id });
    });
    const count = Math.min(state.tiles, state.cameras.length);
    const now = count > 1 ? `${count} cameras, ${layoutOf(count) ? layoutName(count, layoutOf(count)) : 'all equal'}` : '1 camera';
    return {
      html: `<div class="page"><h1>Settings</h1>
        <div class="list wide"><div data-go="screens" tabindex="-1">${icon('layout')}Screens and layout<div class="gap"></div><span class="value">${now}</span>${icon('right')}</div></div>
        <h2>Your cameras</h2><div class="list long">${state.cameras.length > 1 ? `<div data-go="order" tabindex="-1">${icon('order')}Change order</div>` : ''}${state.cameras.map(({ id, name }) => `<div data-go="${id}" tabindex="-1">${esc(name)}<div class="gap"></div><span class="value">Edit or delete</span>${icon('right')}</div>`).join('')}
        <div data-go="add" tabindex="-1">${icon('plus')}Add camera</div></div></div>`,
      focus: 'screens',
      on,
    };
  },

  // The number of cameras on screen, and below it the layouts for that number.
  screens() {
    const on = {};
    const shown = () => Math.min(state.tiles, state.cameras.length);
    const draw = () => {
      const count = shown();
      const focused = Focus.current();
      document.querySelectorAll('.numbers div').forEach((item, i) => item.classList.toggle('on', i + 1 === state.tiles));
      $('.note').textContent = `${count < state.tiles ? `You have ${count} ${count === 1 ? 'camera' : 'cameras'}, so the screen shows ${count}. ` : ''}The numbers show the order of your cameras.`;
      $('.plans').innerHTML = LAYOUTS[count].map((big) => {
        const tiles = tileLayout(count, big).map(({ x, y, w, h }, i) => `<i style="left:${x / 17.28}%;top:${y / 9.72}%;width:${w / 17.28}%;height:${h / 9.72}%">${i + 1}</i>`);
        return `<div data-go="big${big}" tabindex="-1"><div class="plan">${tiles.join('')}</div>
          <div>${layoutName(count, big)}${big === layoutOf(count) ? icon('check') : ''}</div></div>`;
      }).join('');
      if (focused && !Focus.current()) Focus.to('big' + layoutOf(count));
    };
    const save = async (action, choice) => {
      await Api.post(action, choice);
      await refresh();
      if ($('.plans')) draw();
    };
    for (let count = 1; count <= 10; count += 1) on['tiles' + count] = () => save('tiles', { count });
    for (const big of [0, 1, 2]) on['big' + big] = () => save('layout', { count: shown(), big });
    return {
      html: `<div class="page"><h1>Screens and layout</h1><h2 style="margin-top:0">Cameras on screen</h2>
        <div class="numbers">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((count) => `<div data-go="tiles${count}" tabindex="-1">${count}</div>`).join('')}</div>
        <p class="hint">More cameras go on the next page.</p>
        <h2>Layout</h2><div class="plans"></div><p class="hint note"></p></div>`,
      enter: draw,
      focus: 'tiles' + state.tiles,
      on,
      key(key) {
        const inNumbers = Boolean(Focus.current() && Focus.current().closest('.numbers'));
        if (key === 'down' && inNumbers) Focus.to('big' + layoutOf(shown()));
        else if (key === 'up' && !inNumbers) Focus.to('tiles' + state.tiles);
        else return false;
        return true;
      },
    };
  },

  // OK picks a camera up, Up and Down move it, and OK saves. With the pointer:
  // select a camera, then the place where it must go.
  order() {
    let held = null;
    let before = null;
    const on = {};
    const rows = () => state.cameras.map(({ id, name }, i) => `<div class="${id === held ? 'held' : ''}" data-go="${id}" tabindex="-1">
      <span class="value">${i + 1}</span>${esc(name)}<div class="gap"></div>${id === held ? `<span class="value">Up or Down, then OK</span>${icon('order')}` : ''}</div>`).join('');
    const paint = (focus) => {
      $('.list').innerHTML = rows();
      Focus.to(focus);
    };
    const place = (id) => state.cameras.findIndex((item) => item.id === id);
    const move = (id, index) => {
      const others = state.cameras.filter((item) => item.id !== id);
      others.splice(index, 0, camera(id));
      state.cameras = others;
    };
    const cancel = () => {
      const id = held;
      held = null;
      state.cameras = before;
      paint(id);
    };
    state.cameras.forEach(({ id }) => {
      on[id] = async () => {
        if (!held) {
          held = id;
          before = state.cameras;
          return paint(id);
        }
        if (id !== held) move(held, place(id));
        const { error } = await Api.post('order', { ids: state.cameras.map((item) => item.id) }).catch(() => ({ error: true }));
        if (error) {
          cancel();
          return toast('That did not work. Try again.');
        }
        const moved = held;
        held = null;
        paint(moved);
        return toast('Saved');
      };
    });
    return {
      html: `<div class="page"><h1>Change order</h1><p style="max-width:none">Press OK on a camera, move it with Up and Down, then press OK again. The first cameras get the big tiles and the best picture.</p>
        <div class="list long">${rows()}</div></div>`,
      on,
      key(key) {
        if (!held || key === 'ok') return false;
        if (key === 'back') {
          cancel();
        } else if (key === 'up' || key === 'down') {
          move(held, Math.max(0, place(held) + (key === 'up' ? -1 : 1)));
          paint(held);
        }
        return true;
      },
    };
  },

  camera({ id }) {
    const { name, ip, user, cloud } = camera(id);
    const draft = () => ({ ...camera(id), ready: true });
    const row = (go, title, value) => `<div data-go="${go}" tabindex="-1">${title}<div class="gap"></div><span class="value">${esc(value)}</span>${icon('edit')}</div>`;
    return {
      html: `<div class="page"><div class="two" style="grid-template-columns:minmax(0,1fr) 760px"><div><h1>${esc(name)}</h1><div class="list" style="margin-top:36px">
        ${row('name', 'Name', name)}${cloud ? '' : row('address', 'IP address', ip) + row('user', 'User', user) + row('password', 'Password', '••••••••')}
        <div class="bad" data-go="delete" tabindex="-1" style="margin-top:26px">${icon('trash')}Delete camera</div></div></div>
        <div style="position:relative"><div class="tile" style="left:0;right:0;top:106px;height:428px"><canvas></canvas><div class="message"></div></div></div></div></div>`,
      on: {
        name: () => open('name', { draft: draft() }),
        address: () => open('address', { draft: draft() }),
        user: () => open('user', { draft: draft() }),
        password: () => open('password', { draft: draft() }),
        delete: () => confirmDelete(camera(id)),
      },
      enter: () => startTile($('.tile'), id, 0),
      leave: () => $('.tile').tile.stop(),
    };
  },
};

/* Remote control --------------------------------------------------------- */

function press(id) {
  const handlers = (screen.dialog || screen).on || {};
  if (handlers[id]) Promise.resolve(handlers[id]()).catch(() => toast('That did not work. Try again.'));
}

document.addEventListener('keydown', (event) => {
  const key = KEYS[event.keyCode];
  wake();
  if (typing()) {
    if (key === 'ok') {
      event.preventDefault();
      screen.submit();
    } else if (key === 'down') {
      event.preventDefault();
      Focus.to('next');
    } else if (key === 'back') {
      event.preventDefault();
      Focus.to('field');
    }
    return;
  }
  if (key) event.preventDefault();
  if (screen.dialog) {
    if (key === 'back') screen.dialog.back();
  } else if (screen.key && screen.key(key, event.keyCode)) {
    return;
  } else if (key === 'back') {
    back();
    return;
  }
  if (key === 'ok' && !event.repeat && Focus.current()) press(Focus.current().dataset.go);
  else if (['left', 'right', 'up', 'down'].includes(key)) Focus.move(key);
});

document.addEventListener('mousemove', (event) => {
  const place = `${event.screenX} ${event.screenY}`;
  if (place === pointerAt) return;
  pointerAt = place;
  wake();
  if (screen.pointer && !screen.dialog) screen.pointer();
  const item = event.target.closest('[data-go]');
  if (item && !typing() && item !== Focus.current() && Focus.items().includes(item)) item.focus({ preventScroll: true });
});

document.addEventListener('wheel', (event) => {
  if (!typing()) Focus.move(event.deltaY > 0 ? 'down' : 'up');
});

document.addEventListener('click', (event) => {
  const item = event.target.closest('[data-go]');
  if (item && Focus.items().includes(item)) press(item.dataset.go);
});

// When the TV's keyboard closes, the focus goes to the next step.
document.addEventListener('keyboardStateChange', (event) => {
  // Right after a new screen, the event belongs to the last field.
  if (!event.detail.visibility && typing() && Date.now() - shownAt > 800) Focus.to('next');
});

/* Start and stop --------------------------------------------------------- */

async function begin() {
  if (session) session.abort();
  const mine = new AbortController();
  session = mine;
  const focused = Focus.current();
  if (stack.length && focused) stack[stack.length - 1].focus = focused.dataset.go;
  if (screen && screen.leave) screen.leave();
  screen = SCREENS.starting();
  $('#dialog').innerHTML = '';
  $('#screen').innerHTML = screen.html;
  try {
    await Api.start();
    await refresh();
  } catch (error) {
    if (session !== mine) return;
    stack.splice(0, stack.length, { name: 'broken', props: {} });
    show();
    return;
  }
  if (session !== mine) return;
  Api.listen(mine.signal, (event) => {
    if (event.phone && screen.phone) screen.phone(event.phone);
    if (event.signin && screen.signin) screen.signin(event.signin);
  }).catch(() => {}).then(() => {
    // The helper stopped by itself. Start it again.
    if (session === mine) begin();
  });
  if (!stack.length || stack[0].name === 'broken') home();
  else show(stack[stack.length - 1].focus);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (session) session.abort();
    session = null;
    if (screen.leave) screen.leave();
    screen.leave = null; // Nothing plays while the app is in the background.
  } else {
    begin();
  }
});

begin();
