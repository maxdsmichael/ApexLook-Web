// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { invite, parseInvite, channel, frame } from '../web/link.mjs';
test('QR contains a fresh ID and key in its fragment only', () => {
  const { id, key, url } = invite();
  const u = new URL(url);
  assert.equal(u.search, '');
  assert.deepEqual(parseInvite(u.hash), { id, key });
  assert.notEqual(invite().key, key);
  assert.equal(parseInvite(u.hash + '123'), null);
  assert.equal(parseInvite('#'), null);
});
test('wrong keys, reflection, tampering, replays and out of order samples are ignored', async () => {
  const { key } = invite();
  const [pc, phone, other] = await Promise.all([
    channel(key, 'pc'),
    channel(key, 'phone'),
    channel(invite().key, 'phone'),
  ]);
  const first = await pc.seal({ tag: 2 }),
    second = await pc.seal({ tag: 8 });
  assert.equal(await other.read(first), null);
  assert.equal(await pc.read(first), null);
  assert.equal(await phone.read(second.slice(0, 30) + '!!!'), null);
  assert.deepEqual(await phone.read(second), { tag: 8 });
  assert.equal(await phone.read(first), null);
  assert.equal(await phone.read(second), null);
  assert.deepEqual(await pc.read(await phone.seal({ active: false })), { active: false });
});
test('receiver needs a current challenge, fresh seat, bounded angles and active tracker', () => {
  const data = {
    challenge: 'session',
    clock: 100,
    tag: 258,
    yaw: 10,
    pitch: -22,
    roll: 3,
    active: true,
  };
  const post = (p, tag = 258, now = 150) => frame({ ...data, ...p }, 'session', tag, now);
  assert.equal(post({}), '258,10.00,-22.00,3.00');
  for (const p of [
    { tag: 2 },
    { tag: 264 },
    { clock: 180 },
    { challenge: 'old' },
    { active: false },
    { yaw: Infinity },
    { roll: 181 },
    { pitch: '3' },
  ])
    assert.equal(post(p), 'release');
  assert.equal(post({}, 258, 500), 'release');
  assert.equal(post({ tag: 1 }, 1), 'release');
});
