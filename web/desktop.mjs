// SPDX-License-Identifier: GPL-3.0-or-later
import qrcode from './vendor/qr.mjs';
import { invite, peer, channel, send, randomId, names, frame } from './link.mjs';

const el = (id) => document.getElementById(id);
const key = location.hash.slice(1) || sessionStorage.getItem('tab');
history.replaceState(null, '', location.pathname);
let hub,
  session,
  tag = 0,
  live = false,
  busy = false,
  pending = null,
  last = 0;
function qr(url) {
  const code = qrcode(0, 'M');
  code.addData(url, 'Byte');
  code.make();
  const canvas = el('qr'),
    n = code.getModuleCount(),
    ctx = canvas.getContext('2d');
  canvas.width = canvas.height = (n + 8) * 8;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) if (code.isDark(i, j)) ctx.fillRect((j + 4) * 8, (i + 4) * 8, 8, 8);
}
function screen(step, title, message, button, notice) {
  el('step').textContent = step;
  el('title').textContent = title;
  el('message').textContent = message;
  el('pair').textContent = button;
  el('notice').textContent = notice;
  el('qr').hidden = step !== '02 / SCAN';
  el('angles').hidden = !session;
  el('art').hidden = !!session || !el('qr').hidden;
}
function stop(reason) {
  const old = hub;
  hub = session = null;
  old?.destroy();
  el('qr').width = 1;
  screen(
    '01 / SETUP',
    'Pair a phone.',
    reason,
    'New pairing',
    'Each code starts a private session. Keep the code off stream.',
  );
  post('release');
}
function tell(s) {
  if (s?.conn.open)
    send(s.conn, s.cipher, { challenge: s.challenge, tag, live, clock: performance.now() }).catch(
      () => s === session && stop('Connection interrupted.'),
    );
}
// One request in flight and one replaceable sample. Never replay a queue.
async function post(body) {
  if (busy) {
    if (body !== 'poll') pending = { body, at: performance.now() };
    return;
  }
  busy = true;
  try {
    const response = await fetch('/frame', {
      method: 'POST',
      headers: { 'X-ApexLook': key },
      body,
      signal: AbortSignal.timeout(1800),
    });
    if (!response.ok) throw Error();
    const [a, b] = (await response.text()).split(',').map(Number);
    tag = a;
    live = !!b;
    last = performance.now();
    el('seat').textContent = names[tag & 255] || 'Standby';
    el('pair').disabled = false;
    if (session) {
      el('tracking').textContent = live ? 'OUTPUT LIVE' : tag === 10 ? 'PREVIEW' : 'STANDBY';
      tell(session);
    }
  } catch {
    tag = 0;
    live = false;
    el('seat').textContent = 'Receiver offline';
    el('pair').disabled = !hub;
  } finally {
    busy = false;
    const next = pending;
    pending = null;
    if (next) post(performance.now() - next.at < 140 ? next.body : 'release');
  }
}
function pair() {
  if (hub) return stop('Ready for a new phone.');
  const ticket = invite();
  const local = (hub = peer(ticket.id));
  screen(
    '01 / SETUP',
    'Connecting…',
    'Opening a private pairing session.',
    'Cancel',
    'If this stalls, check your network.',
  );
  local.on('open', () => {
    if (local !== hub || session) return;
    qr(ticket.url);
    screen(
      '02 / SCAN',
      'Scan to connect.',
      'Use your phone’s camera to open the code in Safari or Chrome, then tap Start tracking.',
      'Cancel',
      'This code grants control of your tracker. Keep it private.',
    );
  });
  local.on('connection', (conn) => {
    if (local !== hub || session) return conn.close();
    const challenge = randomId(18);
    const p = channel(ticket.key, 'pc');
    const deadline = setTimeout(() => {
      if (session?.conn !== conn) conn.close();
    }, 15000);
    conn.on('open', async () => tell({ conn, cipher: await p, challenge }));
    conn.on('data', async (packet) => {
      const cipher = await p;
      const data = await cipher.read(packet);
      if (local !== hub || data?.challenge !== challenge || (session && conn !== session.conn)) return;
      if (!session) {
        clearTimeout(deadline);
        session = { conn, cipher, challenge };
        el('qr').width = 1;
        screen(
          '03 / PAIRED',
          'Phone linked.',
          'Keep this tab open. Use the phone to calibrate, adjust motion or pause tracking.',
          'Disconnect',
          'If the browser puts this tab to sleep, exempt it from sleeping tabs.',
        );
      }
      const body = frame(data, challenge, tag, performance.now());
      for (const axis of ['yaw', 'pitch'])
        el(axis).textContent = (body === 'release' ? '–' : Math.round(data[axis])) + '°';
      post(body);
    });
    const end = () => {
      clearTimeout(deadline);
      if (session?.conn === conn) stop('Phone disconnected. Scan a new code to reconnect.');
    };
    conn.on('close', end);
    conn.on('error', end);
  });
  local.on('error', () => {
    if (local === hub && !session)
      stop('Pairing unavailable. Check your internet connection and try again.');
  });
}
el('pair').onclick = pair;
if (/^[0-9a-f]{64}$/.test(key)) {
  sessionStorage.setItem('tab', key);
  post('poll');
  setInterval(() => {
    if (performance.now() - last > 450) post('poll');
  }, 600);
} else {
  screen(
    '01 / SETUP',
    'Open the receiver.',
    'Start ApexLook on your PC to create a local pairing page.',
    'Unavailable',
    '',
  );
}
window.addEventListener('pagehide', () => {
  hub?.destroy();
  hub = session = null;
});
