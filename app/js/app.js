'use strict';

const KEYS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok', 461: 'back', 27: 'back', 8: 'erase' };
const IDLE_AFTER = 6000;
const NAMES = ['Front gate', 'Front door', 'Back yard', 'Driveway', 'Garage', 'Garden', 'Living room', 'Hallway'];
const ICONS = {
  plus: 'M12 5v14M5 12h14',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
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

const PROBLEMS = ['login', 'offline', 'novideo'];
const MESSAGES = {
  connecting: '<div class="spinner"></div><span>Connecting</span>',
  reconnecting: '<div class="spinner"></div><b class="wait">Reconnecting</b><span class="ago"></span>',
  offline: `${icon('off', 'big bad')}<b>Camera offline</b><span>Check its power and Wi-Fi</span>`,
  novideo: `${icon('off', 'big bad')}<b>Video not available</b><span>Press OK to fix it</span>`,
  login: `${icon('lock', 'big bad')}<b>Wrong user or password</b><span>Press OK to fix it</span>`,
  live: '',
};

let state = { cameras: [], tiles: 4, prefix: '' };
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
    <p>This removes the camera and its password from this TV. The camera itself does not change.</p>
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

function startTile(element, id, slot) {
  element.tile = new Tile(id, element.querySelector('canvas'), (status) => paintState(element, element.tile, status), slot);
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
      <p style="font-size:38px;margin-bottom:44px">Have the camera's IP address, user and password ready.</p>${button('add', 'Add a camera', 'plus')}</div>`,
    on: { add: () => open('address', { draft: {} }) },
  }),

  grid(props) {
    const pages = Math.ceil(state.cameras.length / state.tiles);
    props.page = Math.min(props.page || 0, pages - 1);
    const first = props.page * state.tiles;
    const cameras = state.cameras.slice(first, first + state.tiles);
    const rects = tileLayout(cameras.length);
    const turn = (step) => {
      props.page = (props.page + step + pages) % pages;
      show();
      toast(`Page ${props.page + 1} of ${pages}`);
    };
    const bar = (visible) => $('.bar').classList.toggle('hidden', !visible);
    const inBar = () => Focus.current() && Focus.current().closest('.bar');
    const lastTile = { id: null };
    const on = {
      add: () => open('address', { draft: {} }),
      settings: () => open('settings'),
      more: () => turn(1),
    };
    cameras.forEach(({ id }) => {
      on[id] = () => {
        const { tile } = $(`[data-go="${id}"]`);
        if (PROBLEMS.includes(tile.state)) {
          const { name, ip, user } = camera(id);
          open('problem', { draft: { id, name, ip, user, ready: true }, result: tile.state, saved: true });
        } else {
          open('full', { id, picture: tile.seen ? tile.canvas : null });
        }
      };
    });
    return {
      html: `${cameras.map(({ id, name }, i) => `<div class="tile ${rects[i].w < 520 ? 'small' : ''}" data-go="${id}" tabindex="-1"
          style="left:${96 + rects[i].x}px;top:${54 + rects[i].y}px;width:${rects[i].w}px;height:${rects[i].h}px">
          <canvas></canvas><div class="message"></div><div class="name">${esc(name)}</div></div>`).join('')}
        <div class="bar top">${brand}<div class="gap"></div>${pages > 1 ? button('more', 'More cameras', 'right') : ''}
        ${button('add', 'Add camera', 'plus')}${button('settings', 'Settings', 'settings')}</div>`,
      focus: cameras[0].id,
      on,
      enter: () => cameras.forEach(({ id }, i) => startTile($(`[data-go="${id}"]`), id, i)),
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
          const { id, name, ip, user } = camera(props.id);
          open('problem', { draft: { id, name, ip, user, ready: true }, result: player.state, saved: true });
        } else {
          bar().classList.remove('hidden', 'label');
          Focus.to('all');
        }
        return true;
      },
    };
  },

  address({ draft }) {
    if (draft.ip === undefined) draft.ip = state.prefix;
    const next = () => {
      if (draft.ready) return advance(draft);
      return open(state.cameras.length ? 'login' : 'user', { draft });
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
        <div class="pad">${keys.map((key) => `<div data-go="key${key}" tabindex="-1">${key === 'erase' ? icon('erase') : key}</div>`).join('')}</div></div></div>`,
      focus: 'key1',
      on,
      enter: paint,
      key(key, code) {
        const digit = code >= 48 && code <= 57 ? code - 48 : code >= 96 && code <= 105 ? code - 96 : null;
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
    const logins = state.cameras.filter(({ user }, i) => state.cameras.findIndex((other) => other.user === user) === i);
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
        show() {
          const input = $('.field input');
          const hidden = input.type === 'password';
          input.type = hidden ? 'text' : 'password';
          $('[data-go="show"] span').textContent = hidden ? 'Hide' : 'Show';
        },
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
        <h1>Connecting to ${esc(draft.name)}</h1><p>This can take 10 seconds.</p>${button('cancel', 'Cancel')}</div>`,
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
        <div><h1>${draft.id ? 'It works' : 'Is this the right camera?'}</h1><p>${esc(draft.name)}, ${esc(draft.ip)}</p>
        <div style="display:flex;flex-direction:column;align-items:flex-start;gap:22px">${button('save', draft.id ? 'Save changes' : 'Save camera', 'check')}${button('change', 'Change details', 'edit')}</div></div></div></div>`,
      on: {
        save: () => save(draft),
        change() {
          if (draft.id) return back();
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
      if (!saved) return open('testing', { draft }, { replace: true });
      toast('Connecting');
      const reply = await Api.post('check', { id: draft.id, again: true }).catch(() => ({ result }));
      if (stack[stack.length - 1].props !== props) return undefined;
      if (reply.result === 'ok') return back();
      props.result = reply.result;
      return show('again');
    };
    const change = { password: () => open('password', { draft }), user: () => open('user', { draft }), address: () => open('address', { draft }), again };
    const kinds = {
      login: ['lock', 'Wrong user or password', 'The camera answered, but refused the login. Use the Camera Account from the Tapo app, not your TP-Link login.',
        button('password', 'Change password', 'edit') + button('user', 'Change user') + button('again', 'Try again'), accountHelp('Where do I find this?')],
      unreachable: ['search', `No camera at ${esc(draft.ip)}`, 'Check that the camera has power and uses the same network as this TV. Its IP address may have changed.',
        button('again', 'Try again') + button('address', 'Change IP address', 'edit'), addressHelp],
      novideo: ['off', 'This camera does not share its video', 'The camera answered, but its video connection (RTSP) is off. Create a Camera Account in the Tapo app, then try again.',
        button('again', 'Try again') + button('address', 'Change IP address', 'edit'), accountHelp('Create a Camera Account')],
    };
    const [image, title, text, buttons, side] = kinds[{ offline: 'unreachable', no_video: 'novideo' }[result] || result];
    return {
      html: `<div class="page"><div class="two level"><div>${icon(image, 'big bad')}<h1 style="margin-top:24px">${title}</h1><p>${text}</p><div class="row">${buttons}</div></div><div>${side}</div></div></div>`,
      on: change,
    };
  },

  phone({ draft }) {
    return {
      html: `<div class="page"><div class="two level"><div><h1>Type on your phone</h1><p>Scan the code with a phone on the same Wi-Fi as this TV.</p>
        <p>The code works once. It stops working when you leave this screen.</p><div class="row">${button('stop', 'Type on the TV instead')}</div></div><div class="qr"></div></div></div>`,
      on: { stop: back },
      async enter() {
        const { url } = await Api.post('phonestart');
        const code = qrcode(0, 'M');
        // The phone page starts with the answers so far. Never the password.
        code.addData(`${url}&${new URLSearchParams({ ip: draft.ip || '', user: draft.user || '', name: draft.name || '' })}`);
        code.make();
        const box = $('.qr');
        if (box) box.innerHTML = code.createSvgTag({ scalable: true, margin: 4 });
      },
      leave: () => Api.post('phonestop').catch(() => {}),
      phone(details) {
        Object.assign(draft, details, { ready: true });
        delete draft.loginFrom;
        open('testing', { draft }, { replace: true });
      },
    };
  },

  settings() {
    const on = { add: () => open('address', { draft: {} }) };
    for (let count = 1; count <= 8; count += 1) {
      on['tiles' + count] = async () => {
        await Api.post('tiles', { count });
        await refresh();
        document.querySelectorAll('.numbers div').forEach((item, i) => item.classList.toggle('on', i + 1 === count));
        toast(count === 1 ? '1 camera on screen' : `${count} cameras on screen`);
      };
    }
    state.cameras.forEach(({ id }) => {
      on[id] = () => open('camera', { id });
    });
    return {
      html: `<div class="page"><h1>Settings</h1><h2 style="margin-top:0">Cameras on screen</h2>
        <p style="font-size:30px;margin-bottom:18px;max-width:none">The layout adapts to this number. More cameras go on the next page.</p>
        <div class="numbers">${[1, 2, 3, 4, 5, 6, 7, 8].map((count) => `<div class="${count === state.tiles ? 'on' : ''}" data-go="tiles${count}" tabindex="-1">${count}</div>`).join('')}</div>
        <h2>Your cameras</h2><div class="list long">${state.cameras.map(({ id, name }) => `<div data-go="${id}" tabindex="-1">${esc(name)}<div class="gap"></div><span class="value">Edit or delete</span>${icon('right')}</div>`).join('')}
        <div data-go="add" tabindex="-1">${icon('plus')}Add camera</div></div></div>`,
      focus: 'tiles' + state.tiles,
      on,
      key(key) {
        if (key === 'up' && Focus.current().dataset.go === state.cameras[0].id) {
          Focus.to('tiles' + state.tiles);
          return true;
        }
        return false;
      },
    };
  },

  camera({ id }) {
    const { name, ip, user } = camera(id);
    const draft = (more) => ({ id, name, ip, user, ready: true, ...more });
    const row = (go, title, value) => `<div data-go="${go}" tabindex="-1">${title}<div class="gap"></div><span class="value">${esc(value)}</span>${icon('edit')}</div>`;
    return {
      html: `<div class="page"><div class="two" style="grid-template-columns:minmax(0,1fr) 760px"><div><h1>${esc(name)}</h1><div class="list" style="margin-top:36px">
        ${row('name', 'Name', name)}${row('address', 'IP address', ip)}${row('user', 'User', user)}${row('password', 'Password', '••••••••')}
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
