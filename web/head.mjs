// SPDX-License-Identifier: GPL-3.0-or-later
// A tapered point surface. No video, face geometry or landmarks are drawn.
export function display(canvas) {
  const ctx = canvas.getContext('2d'),
    points = [];
  for (let j = -15; j <= 15; j++) {
    const t = j / 16,
      ring = Math.sqrt(1 - t * t);
    const n = Math.round(48 * ring);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      points.push([
        Math.sin(a) * ring * 0.74 * (1 - 0.26 * Math.max(t, 0)),
        t,
        Math.cos(a) * ring * 0.79,
        i === 0 || j === 0,
      ]);
    }
  }
  return ([yaw, pitch, roll], active) => {
    const px = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * px),
      h = Math.round(canvas.clientHeight * px);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, w / 2, h / 2);
    ctx.clearRect(-w / 2, -h / 2, w, h);
    const rad = Math.PI / 180,
      size = Math.min(h * 0.393, w * 0.36);
    const Y = Math.sin(yaw * rad),
      Z = Math.cos(yaw * rad),
      P = Math.sin(pitch * rad),
      Q = Math.cos(pitch * rad),
      R = Math.sin(roll * rad),
      S = Math.cos(roll * rad);
    ctx.fillStyle = '#526862';
    for (let i = -4; i <= 4; i++) {
      for (const side of [-1, 1])
        ctx.fillRect(side * w * 0.423, i * size * 0.158, (i ? 4 : 10) * px, px);
    }
    for (const [x, y, z, primary] of points) {
      const u = x * Z + z * Y,
        v = z * Z - x * Y,
        b = y * Q - v * P,
        d = v * Q + y * P;
      if (d < -0.14) continue;
      const sx = (u * S - b * R) * size,
        sy = (u * R + b * S) * size;
      ctx.fillStyle = active ? (primary ? '#c9ffed' : '#72f8cc') : primary ? '#8aeacf' : '#698d87';
      ctx.globalAlpha = Math.min(1, (primary ? 0.92 : 0.4) + 0.42 * d);
      ctx.beginPath();
      ctx.arc(sx, sy, px * (primary ? 1.45 : 0.88) * (1 + 0.58 * d), 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
}
