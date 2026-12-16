// SPDX-License-Identifier: GPL-3.0-or-later
import { peer, parseInvite, channel, send, names, mode, driving } from './link.mjs';
import { angles, neutral, calibrate, defaults, filter, target, sample } from './motion.mjs';
import { display } from './head.mjs';

const el = (id) => document.getElementById(id),
  video = el('source'),
  draw = display(el('head'));
const ticket = parseInvite(location.hash);
if (location.hash) history.replaceState(null, '', location.pathname);
let model,
  stream,
  wake,
  hub,
  conn,
  cipher,
  context,
  lastContact = 0;
let profile = 'Drive',
  basis,
  smooth = filter(),
  pose,
  frameAt = 0,
  lastVideo = -1;
let paused = false,
  running = false,
  seq = 0,
  wizard = null,
  capture = null,
  heartbeat,
  returnToCenter = false;
const steps = ['Face forward', 'Look left', 'Look right', 'Look up', 'Look down'];
const prefs = {};
const current = () => (prefs[profile] ??= defaults(profile));
const message = (text) => {
  el('noticePhone').textContent = text;
  el('noticePhone').hidden = !text;
};
const seat = () => (ticket ? (context?.tag ?? 0) & 255 : 10);
const visible = () =>
  running && !document.hidden && video.readyState >= 2 && performance.now() - frameAt < 240;
const fields = [
  ['yaw', 'Turn range', 20, 160, 1, '°'],
  ['pitch', 'Vertical range', 10, 70, 1, '°'],
  ['smooth', 'Smoothing', 0, 100, 1, '%'],
  ['zone', 'Dead zone', 0, 5, 0.1, '°'],
  ['curve', 'Response curve', 0, 90, 1, '%'],
  ['precision', 'Precision'],
  ['invertX', 'Invert left / right'],
  ['invertY', 'Invert up / down'],
];
try {
  const saved = JSON.parse(localStorage.getItem('apex.settings.1') || '{}');
  for (const name of ['Drive', 'Bike', 'Flight', 'Boat', 'opentrack']) {
    const settings = (prefs[name] = defaults(name));
    for (const [key, , min, max] of fields) {
      const value = saved[name]?.[key];
      if (
        min == null ? typeof value === 'boolean' : Number.isFinite(value) && value >= min && value <= max
      )
        settings[key] = value;
    }
  }
} catch {}
function save() {
  try {
    localStorage.setItem('apex.settings.1', JSON.stringify(prefs));
  } catch {}
}
function tune() {
  el('tuneHeading').textContent = profile;
  el('sliders').replaceChildren();
  for (const [key, title, min, max, step, unit] of fields) {
    const label = document.createElement('label'),
      input = document.createElement('input');
    label.textContent = title;
    label.htmlFor = input.id = 'control-' + key;
    el('sliders').append(label);
    if (min == null) {
      input.type = 'checkbox';
      input.checked = current()[key];
      label.append(input);
      input.onchange = () => {
        current()[key] = input.checked;
        save();
      };
    } else {
      const output = document.createElement('output');
      Object.assign(input, { type: 'range', min, max, step, value: current()[key] });
      output.textContent = input.value + unit;
      label.append(output);
      el('sliders').append(input);
      input.oninput = () => {
        current()[key] = Number(input.value);
        output.textContent = input.value + unit;
        save();
      };
    }
  }
}
function report() {
  const linked = !!context && performance.now() - lastContact < 1800;
  const text = !running
    ? 'Starting…'
    : ticket && !linked
      ? 'Connecting to PC…'
      : paused
        ? 'Tracking paused'
        : !pose || !visible()
          ? 'Face out of view'
          : wizard || capture
            ? 'Output paused for setup'
            : returnToCenter
              ? 'Face forward to resume'
              : !ticket
                ? 'Phone preview'
                : !driving(seat())
                  ? 'Ready · waiting for vehicle'
                  : seat() === 10
                    ? 'Receiver preview'
                    : context.live
                      ? 'Tracking live'
                      : 'Waiting for output';
  el('seat').textContent = ticket && !linked ? 'Pairing' : names[seat()] || 'Standby';
  el('status').textContent = text;
  el('profile').textContent = profile.toUpperCase() + (current().precision ? ' · PRECISION' : '');
  el('dimStatus').textContent = text + ' · ' + el('seat').textContent;
}
function transmit() {
  if (!conn?.open || !context || !cipher) return;
  const { challenge, clock, tag } = context;
  const active = !!(
    pose &&
    visible() &&
    driving(tag & 255) &&
    !paused &&
    !wizard &&
    !capture &&
    !returnToCenter
  );
  const [yaw, pitch, roll] = active ? pose : [0, 0, 0];
  send(conn, cipher, { challenge, clock, tag, active, yaw, pitch, roll }).catch(() => {});
}
function connect(id) {
  hub = peer();
  const fail = () => {
    if (id !== seq) return;
    shutdown();
    message(
      'Pairing ended. On the PC, choose New pairing and scan its code. Check that both devices are on the same network.',
    );
  };
  const secret = channel(ticket.key, 'phone');
  hub.on('open', () => {
    if (id !== seq || conn) return;
    conn = hub.connect(ticket.id, { reliable: false, serialization: 'json' });
    conn.on('data', async (packet) => {
      const key = await secret;
      const data = await key.read(packet);
      if (seq !== id || !data?.challenge || !Number.isInteger(data.tag)) return;
      const first = !context;
      context = data;
      cipher = key;
      lastContact = performance.now();
      const name = mode(seat());
      if (driving(seat()) && profile !== name) {
        profile = name;
        smooth = filter();
        pose = null;
        tune();
      }
      if (first) transmit();
    });
    conn.on('close', fail);
    conn.on('error', fail);
  });
  hub.on('error', () => {
    if (!context) fail();
  });
  setTimeout(() => {
    if (!context) fail();
  }, 20000);
}
function wizardPage() {
  el('actions').hidden = !!wizard;
  el('wizard').hidden = !wizard;
  el('tuning').hidden = true;
  el('tune').setAttribute('aria-expanded', 'false');
  if (!wizard) return;
  el('progress').textContent = 'STEP ' + (wizard.length + 1) + ' OF 5';
  el('direction').textContent = steps[wizard.length];
  el('guide').textContent = wizard.length
    ? 'Tap Capture, turn to a comfortable limit, then hold. Keep your eyes on the game.'
    : 'Tap Capture, sit naturally and look at the center of your monitor.';
}
function waitForPose() {
  message('');
  capture = { end: performance.now() + 2000, points: [] };
  el('capture').disabled = el('center').disabled = true;
  transmit();
}
function endCapture() {
  capture = null;
  el('center').textContent = 'Center · 2s';
  el('capture').textContent = 'Capture · 2s';
  el('capture').disabled = el('center').disabled = false;
}
function capturePoint(raw, now) {
  if (!capture) return;
  const left = capture.end - now;
  if (left < 480 && raw) capture.points.push(raw);
  if (left > 0) {
    el(wizard ? 'capture' : 'center').textContent = 'Hold · ' + (left / 1000).toFixed(1) + 's';
    return;
  }
  let point;
  try {
    if (!raw) throw Error('Face out of view. Try again.');
    point = sample(capture.points);
  } catch (error) {
    message(error.message);
    return;
  } finally {
    endCapture();
  }
  if (wizard) {
    wizard.push(point);
    if (wizard.length === steps.length) {
      try {
        basis = calibrate(wizard);
        wizard = null;
        returnToCenter = true;
        message('Calibration saved for this session. Face forward to resume.');
      } catch (error) {
        wizard = [];
        message(error.message);
      }
    }
    wizardPage();
  } else basis = { ...basis, center: point };
  smooth = filter();
}
function tick(id) {
  if (id !== seq || !running) return;
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => tick(id));
  else requestAnimationFrame(() => tick(id));
  if (document.hidden || video.readyState < 2 || video.currentTime === lastVideo) return;
  lastVideo = video.currentTime;
  const now = performance.now();
  let raw = null;
  try {
    raw = angles(model.detectForVideo(video, now).facialTransformationMatrixes[0]?.data);
  } catch {
    shutdown();
    message('Tracking stopped. Reload the page and try a supported browser.');
    return;
  }
  frameAt = now;
  if (raw && !basis) basis = neutral(raw);
  const calibrating = !!(wizard || capture);
  capturePoint(raw, now);
  if (returnToCenter && raw && Math.hypot(raw[0] - basis.center[0], raw[1] - basis.center[1]) < 5) {
    returnToCenter = false;
    message('');
    smooth = filter();
  }
  pose = raw && !calibrating ? smooth(target(raw, basis, current()), now, current().smooth) : null;
  if (!el('rest').hidden) report();
  else {
    const view = raw
      ? target(raw, basis, { ...defaults('Drive'), yaw: 40, pitch: 30, zone: 0, curve: 0 })
      : [0, 0, 0];
    draw(view, !!raw);
    ['yaw', 'pitch', 'roll'].forEach(
      (key, i) => (el(key).textContent = pose ? Math.round(pose[i]) + '°' : '–'),
    );
    report();
  }
  transmit();
}
async function keepAwake() {
  if (wake || document.hidden || !running) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!running) {
      await lock.release();
      return;
    }
    wake = lock;
    lock.addEventListener('release', () => {
      if (wake === lock) wake = null;
    });
  } catch {}
}
function shutdown() {
  ++seq;
  running = false;
  transmit();
  hub?.destroy();
  stream?.getTracks().forEach((t) => t.stop());
  wake?.release().catch(() => {});
  wake = hub = conn = cipher = context = stream = pose = basis = wizard = null;
  lastVideo = -1;
  returnToCenter = false;
  video.srcObject = null;
  clearInterval(heartbeat);
  endCapture();
  wizardPage();
  el('rest').hidden = el('controls').hidden = true;
  el('welcome').hidden = false;
  el('start').disabled = false;
  el('start').textContent = ticket ? 'Reconnect' : 'Try tracking';
  el('seat').textContent = ticket ? 'Offline' : 'Preview';
  draw([0, 0, 0], false);
}
async function loadModel() {
  const { FaceLandmarker, FilesetResolver } = await import('./vendor/vision.mjs');
  const files = await FilesetResolver.forVisionTasks(new URL('./vendor', location.href).href);
  const modelURL =
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  const response = await fetch(modelURL, { credentials: 'omit', referrerPolicy: 'no-referrer' });
  if (!response.ok) throw Error('Model unavailable');
  const buffer = await response.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
  if (hash !== '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff')
    throw Error('Unexpected model checksum');
  const options = {
    baseOptions: { modelAssetBuffer: new Uint8Array(buffer) },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  };
  return FaceLandmarker.createFromOptions(files, options);
}
el('start').onclick = async () => {
  const id = ++seq;
  message('');
  el('start').disabled = true;
  if (!navigator.mediaDevices?.getUserMedia) {
    shutdown();
    message('Open the HTTPS page in Safari or Chrome to allow camera access.');
    return;
  }
  try {
    el('start').textContent = 'Allow camera access…';
    const feed = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });
    if (id !== seq) {
      feed.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = feed;
    video.srcObject = feed;
    await video.play();
    if (id !== seq) return;
    el('start').textContent = 'Loading tracker…';
    model ??= await loadModel();
    if (id !== seq) return;
    paused = false;
    el('pause').textContent = 'Pause';
    smooth = filter();
    running = true;
    if (ticket) connect(id);
    el('welcome').hidden = true;
    el('controls').hidden = false;
    keepAwake();
    heartbeat = setInterval(() => {
      if (!visible()) {
        pose = null;
        transmit();
      }
      if (capture && performance.now() > capture.end + 500) {
        endCapture();
        message('Camera stalled. Try again.');
      }
      report();
    }, 180);
    tick(id);
  } catch (error) {
    if (id !== seq) return;
    shutdown();
    message(
      error.name === 'NotAllowedError'
        ? 'Allow camera access in browser settings, then try again.'
        : 'Could not start the camera or tracking model. Close other camera apps and check your connection.',
    );
  }
};
el('center').onclick = waitForPose;
el('capture').onclick = waitForPose;
el('setup').onclick = () => {
  endCapture();
  message('');
  wizard = [];
  wizardPage();
  transmit();
};
el('cancel').onclick = () => {
  endCapture();
  message('');
  wizard = null;
  wizardPage();
};
el('pause').onclick = () => {
  paused = !paused;
  el('pause').textContent = paused ? 'Resume' : 'Pause';
  transmit();
  report();
};
el('tune').onclick = () => {
  const expand = el('tuning').hidden;
  el('tuning').hidden = !expand;
  el('tune').setAttribute('aria-expanded', String(expand));
  if (expand) el('tuning').scrollIntoView({ block: 'nearest' });
};
el('reset').onclick = () => {
  prefs[profile] = defaults(profile);
  save();
  tune();
};
el('dim').onclick = () => {
  el('rest').hidden = false;
};
el('rest').onclick = () => {
  el('rest').hidden = true;
};
el('stop').onclick = () => {
  shutdown();
  message('');
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pose = null;
    transmit();
  } else keepAwake();
});
window.addEventListener('pagehide', shutdown);
window.addEventListener('resize', () => {
  if (!running) draw([0, 0, 0], false);
});
if (ticket) {
  el('seat').textContent = 'PC invite';
  el('intro').textContent = 'PAIR WITH WINDOWS';
  el('headline').textContent = 'Ready to drive?';
  el('about').textContent =
    'Place your phone just below the monitor. Look straight ahead as the camera starts, then tap Calibrate.';
  el('start').textContent = 'Start tracking';
}
tune();
draw([0, 0, 0], false);
