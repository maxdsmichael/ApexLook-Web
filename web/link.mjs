// SPDX-License-Identifier: GPL-3.0-or-later
// PeerServer sees signaling metadata. The QR fragment (including its secret)
// is never passed to the signaling service. The data channel carries no media.
export const origin = 'https://maxdsmichael.github.io/ApexLook-Web/';
const enc = new TextEncoder(),
  dec = new TextDecoder();
const b64 = (b) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const un64 = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export function randomId(n) {
  return b64(crypto.getRandomValues(new Uint8Array(n)));
}
export function invite() {
  const id =
      'apx-' +
      Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) =>
        x.toString(16).padStart(2, '0'),
      ).join(''),
    key = randomId(32);
  return { id, key, url: origin + '#' + id + '.' + key };
}
export function parseInvite(hash) {
  const match = /^#(apx-[a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(hash);
  return match ? { id: match[1], key: match[2] } : null;
}
export function peer(id) {
  const options = {
    host: '0.peerjs.com',
    port: 443,
    path: '/',
    secure: true,
    debug: 0,
    config: { iceServers: [], sdpSemantics: 'unified-plan' },
  };
  return id ? new Peer(id, options) : new Peer(options);
}
export async function channel(secret, role) {
  const key = await crypto.subtle.importKey('raw', un64(secret), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
  let sent = 0,
    seen = 0;
  return {
    async seal(msg) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = enc.encode(JSON.stringify({ role, n: ++sent, msg }));
      const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body);
      return b64(iv) + '.' + b64(new Uint8Array(bytes));
    },
    async read(text) {
      if (typeof text !== 'string' || text.length > 1280 || text[16] !== '.') return null;
      try {
        const plain = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: un64(text.slice(0, 16)) },
          key,
          un64(text.slice(17)),
        );
        const x = JSON.parse(dec.decode(plain));
        if (x.role !== (role === 'pc' ? 'phone' : 'pc') || !Number.isSafeInteger(x.n) || x.n <= seen)
          return null;
        seen = x.n;
        return x.msg;
      } catch {
        return null;
      }
    },
  };
}
export async function send(conn, cipher, msg) {
  if (!conn?.open || (conn.dataChannel?.bufferedAmount ?? 0) > 4096) return;
  const packet = await cipher.seal(msg);
  if (conn.open) conn.send(packet);
}
export const names = [
  'Waiting for game',
  'On foot',
  'Car',
  'Boat',
  'Aircraft',
  'Passenger',
  'Paused',
  'Cinematic',
  'Bike',
  'opentrack',
  'Preview',
];
export function mode(seat) {
  return { 3: 'Boat', 4: 'Flight', 8: 'Bike', 9: 'opentrack' }[seat] || 'Drive';
}
export function driving(seat) {
  return [2, 3, 4, 5, 8, 9, 10].includes(seat);
}

export function frame(msg, challenge, tag, now) {
  const data = [msg?.yaw, msg?.pitch, msg?.roll];
  if (
    msg?.challenge !== challenge ||
    msg.tag !== tag ||
    !driving(tag & 255) ||
    !Number.isFinite(msg.clock) ||
    now < msg.clock ||
    now - msg.clock > 320 ||
    msg.active !== true ||
    !data.every((v, i) => Number.isFinite(v) && Math.abs(v) <= [170, 85, 180][i])
  )
    return 'release';
  return [tag, ...data.map((v) => v.toFixed(2))].join(',');
}
