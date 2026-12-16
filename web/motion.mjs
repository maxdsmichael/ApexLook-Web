// SPDX-License-Identifier: GPL-3.0-or-later
const deg = 180 / Math.PI;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export function angles(m) {
  if (!m || m.length !== 16 || !(m[10] > 0)) return null;
  const v = [
    -Math.atan2(m[8], m[10]) * deg,
    Math.atan2(m[9], Math.hypot(m[8], m[10])) * deg,
    Math.atan2(m[1], m[0]) * deg,
  ];
  return v.every(Number.isFinite) ? v : null;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
function unit(p) {
  const len = Math.hypot(...p);
  if (!(len > 8)) throw Error('Turn a little farther. Keep your face in view.');
  return p.map((x) => x / len);
}
function local([x, y], { right: [a, b], up: [c, d] }) {
  const det = a * d - b * c;
  if (Math.abs(det) < 0.62) throw Error('Those directions overlap. Try again with the phone still.');
  return [(d * x - c * y) / det, (a * y - b * x) / det];
}
export function neutral(center = [0, 0, 0]) {
  return { center, right: [1, 0], up: [0, 1], ranges: [30, 30, 20, 20] };
}
// Fit two independent directions, including negative and rotated device axes.
// Keep separate left, right, up and down spans for asymmetric setups.
export function calibrate([center, left, right, up, down]) {
  const basis = { center, right: unit(sub(right, left)), up: unit(sub(up, down)) };
  const [l, r, u, d] = [left, right, up, down].map((p) => local(sub(p, center), basis));
  const ranges = [-l[0], r[0], u[1], -d[1]];
  if (ranges.some((x) => !Number.isFinite(x) || x < 4 || x > 95))
    throw Error('Use a clear turn in each direction and start facing forward.');
  return { ...basis, ranges };
}
export function defaults(profile) {
  const [yaw, pitch] = {
    Drive: [86, 38],
    Bike: [92, 42],
    Boat: [96, 45],
    Flight: [115, 65],
    opentrack: [35, 25],
  }[profile] || [86, 38];
  return {
    yaw,
    pitch,
    smooth: 60,
    zone: 1.6,
    curve: 45,
    precision: false,
    invertX: false,
    invertY: false,
  };
}
function mapped(value, range, max, prefs) {
  const dead = Math.min(range * 0.45, prefs.zone);
  const t = clamp((Math.abs(value) - dead) / (range - dead), 0, 1);
  return Math.sign(value) * max * t * (1 - (prefs.curve / 100) * (1 - t)) * (prefs.precision ? 0.5 : 1);
}
export function target(pos, basis, prefs) {
  const [x, y] = local(sub(pos, basis.center), basis),
    [l, r, u, d] = basis.ranges;
  const roll = ((pos[2] - basis.center[2] + 540) % 360) - 180;
  return [
    mapped(x, x < 0 ? l : r, prefs.yaw, prefs) * (prefs.invertX ? -1 : 1),
    mapped(y, y < 0 ? d : u, prefs.pitch, prefs) * (prefs.invertY ? -1 : 1),
    clamp(roll, -65, 65),
  ];
}
export function filter() {
  let last = null,
    at;
  return (value, now, smooth) => {
    if (!last || now - at > 240 || smooth === 0) last = value;
    else {
      const dt = clamp(now - at, 1, 120);
      last = value.map((x, i) => {
        const delta = x - last[i];
        const tau = (smooth * 1.85) / (1 + Math.abs(delta) * 0.085);
        return last[i] + delta * (1 - Math.exp(-dt / tau));
      });
    }
    at = now;
    return last;
  };
}
export function sample(points) {
  if (points.length < 4) throw Error('Hold still with your face in view.');
  return [0, 1, 2].map((i) => {
    const values = points.map((p) => p[i]).sort((a, b) => a - b);
    if (i < 2 && values.at(-1) - values[0] > 6) throw Error('Hold still for the last half second.');
    return values[Math.floor(values.length / 2)];
  });
}
