// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import { angles, calibrate, defaults, filter, neutral, sample, target } from '../web/motion.mjs';
import { mode, driving } from '../web/link.mjs';
const pref = defaults('Drive');
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.001);
test('the face normal sets yaw and pitch and a missing face is ignored', () => {
  const m = [1, 0, 0, 0, 0, 1, 0, 0, -0.5, 0, Math.sqrt(0.75), 0, 0, 0, 0, 1];
  near(angles(m)[0], 30);
  m.splice(8, 2, 0, 0.5);
  near(angles(m)[1], 30);
  assert.equal(angles(undefined), null);
  m[10] = NaN;
  assert.equal(angles(m), null);
});
for (const angle of [0, Math.PI, Math.PI / 2, -Math.PI / 2, 0.43]) {
  test('mount rotation ' + angle.toFixed(2) + ' with asymmetric limits', () => {
    const c = Math.cos(angle),
      s = Math.sin(angle);
    const xy = (x, y) => [7 + c * x - s * y, -5 + s * x + c * y, 0];
    const basis = calibrate([xy(0, 0), xy(-21, 0), xy(34, 0), xy(0, 16), xy(0, -11)]);
    const map = (x, y) => target(xy(x, y), basis, pref);
    near(map(0, 0)[0], 0);
    near(map(-21, 0)[0], -86);
    near(map(34, 0)[0], 86);
    near(map(0, 16)[1], 38);
    near(map(0, -11)[1], -38);
    near(map(0, 23)[0], 0);
    assert(map(16, 0)[0] < 43);
  });
}
test('jitter, overlapping movements and insufficient calibration are rejected', () => {
  assert.throws(() => sample([[0, 0, 0]]));
  assert.throws(() => sample([0, 2, 4, 7].map((v) => [0, v, 0])));
  assert.throws(() =>
    calibrate([
      [0, 0],
      [-8, 0],
      [10, 0],
      [11, 1],
      [-10, -1],
    ]),
  );
  assert.throws(() =>
    calibrate([
      [0, 0],
      [0, 0],
      [1, 0],
      [0, 9],
      [0, -8],
    ]),
  );
});
test('precision starts off, halves range, honors inversion and wraps roll', () => {
  assert.equal(pref.precision, false);
  const pos = [50, 0, -179],
    basis = neutral([0, 0, 179]);
  assert.deepEqual(target(pos, basis, pref), [86, 0, 2]);
  assert.deepEqual(target(pos, basis, { ...pref, precision: true, invertX: true }), [-43, 0, 2]);
  near(target([0.8, 1, 0], neutral(), pref)[0], 0);
});
test('filter damps noise, follows large turns and clears old motion after a gap', () => {
  const calc = filter();
  calc([0, 0], 10, 60);
  const [x, y] = calc([1, 50], 43, 60);
  assert(x > 0 && x < 0.4 && y > 30 && y < 50);
  assert.deepEqual(calc([0, 0], 400, 60), [0, 0]);
  assert.deepEqual(calc([20, 0], 430, 0), [20, 0]);
});
test('seat gates and profile mapping', () => {
  assert.deepEqual([0, 1, 6, 7, 11].map(driving), Array(5).fill(false));
  assert.deepEqual([2, 8, 3, 4, 5, 9].map(mode), [
    'Drive',
    'Bike',
    'Boat',
    'Flight',
    'Drive',
    'opentrack',
  ]);
});
