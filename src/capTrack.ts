import type { Scan } from "./scan";
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));
const delta = (a: number, b: number) =>
  Math.atan2(Math.sin(a - b), Math.cos(a - b));
const { sin, cos } = Math;
export type Head = {
  x: number;
  y: number;
  width: number;
  loft: number;
  yaw: number;
  roll: number;
  pitch: number;
  light: number;
  time: number;
};

// Inspect the perimeter of the crown, not all hair (which may extend to
// the shoulders). Keep the last reading across colour-only tracking frames.
function hairAllowance(
  g: Scan,
  x: number,
  y: number,
  width: number,
  roll: number,
) {
  const m = g.mask ?? g.contour;
  if (!m) return;
  let hits = 0,
    known = 0;
  for (let k = 0; k <= 32; k++) {
    const angle = (Math.PI * k) / 32;
    const u = 0.47 * cos(angle),
      v = -0.25 - 0.5 * sin(angle);
    const px = x + width * (u * cos(roll) - v * sin(roll));
    const py = y + width * (v * cos(roll) + u * sin(roll));
    const i = Math.floor(((px - m.x) * m.w) / m.width),
      j = Math.floor(((py - m.y) * m.h) / m.height);
    if (i < 0 || j < 0 || i >= m.w || j >= m.h) continue;
    const category = m.data[j * m.w + i];
    if (category === 1) hits++;
    if (category === 1 || category === 3) known++;
  }
  if (!g.mask && !known) return;
  return 0.068 * clamp((hits - 1) / 9, 0, 1);
}

// All image positions, including the ear baseline, are already mirrored by
// locate(). Only swap the anatomical indices, never mirror the artwork.
export function trackHead(
  g: Scan,
  time: number,
  previous?: Head,
  exposure?: number,
): Head | undefined {
  const p = g.points;
  const dt = previous ? time - previous.time : Infinity;
  const old = dt >= 0 && dt <= 250 ? previous : undefined;
  const a = p[g.mirror ? 7 : 8],
    b = p[g.mirror ? 8 : 7],
    nose = p[0],
    left = p[2],
    right = p[5];
  if (
    ![a, b, nose, left, right].every(
      (v) => v && Number.isFinite(v.x + v.y + v.z),
    ) ||
    !(g.span > 1) ||
    !Number.isFinite(g.yaw) ||
    Math.max(a.visibility, b.visibility) < 0.36
  )
    return;
  const x = (a.x + b.x) * 0.5,
    y = (a.y + b.y) * 0.5;
  const dx = b.x - a.x,
    dy = b.y - a.y;
  // Ear width collapses in profile. Use calibrated shoulder span as a prior
  // and only learn the individual width when facing the camera.
  const frontal = clamp((Math.abs(dx) / g.span - 0.29) * 9, 0, 1);
  const width =
    g.span * 0.63 +
    frontal *
      (clamp(Math.hypot(dx, dy) * 1.53, g.span * 0.51, g.span * 0.69) -
        g.span * 0.63);
  const roll =
    clamp(
      Math.atan2(dy * Math.sign(dx), Math.max(Math.abs(dx), width * 0.28)),
      -0.65,
      0.65,
    ) * clamp(Math.abs(dx) / (0.48 * width), 0, 1);
  const along = (x0: number, y0: number) =>
    (x0 - x) * cos(roll) + (y0 - y) * sin(roll);
  const down = (x0: number, y0: number) =>
    (y0 - y) * cos(roll) - (x0 - x) * sin(roll);
  // Normalized pose z is relative to the hips, with considerably more
  // spread than x for ears. Blend with nose offset to reduce over-rotation.
  const earYaw = Math.atan2(0.45 * (b.z - a.z), dx);
  const noseYaw = Math.atan2(along(nose.x, nose.y) * 1.48, dx);
  const face = clamp((nose.visibility - 0.2) * 2.5, 0, 1);
  const measured = earYaw + 0.55 * face * delta(noseYaw, earYaw);
  const yaw =
    g.yaw + clamp(delta(measured, g.yaw), -1.42, 1.42) * (0.55 + 0.45 * face);
  const vertical = down((left.x + right.x) * 0.5, (left.y + right.y) * 0.5);
  const pitch = clamp((vertical / width + 0.065) * 1.48, -0.38, 0.54) * face;
  const loft = hairAllowance(g, x, y, width, roll) ?? old?.loft ?? 0;
  const light = exposure ?? old?.light ?? 0.87;
  if (!old || Math.hypot(x - old.x, y - old.y) > width * 0.85)
    return { x, y, width, roll, yaw, pitch, time, light, loft };
  const smooth = (ms: number) => 1 - Math.exp(-dt / ms);
  // Anchor translation to this frame, including on jumps. Filter size and
  // angles independently. Shortest arc prevents a full spin across +/- pi.
  const motion = clamp((Math.hypot(x - old.x, y - old.y) / width) * 8, 0, 1);
  const follow = smooth(27 - 22 * motion);
  return {
    x: old.x + follow * (x - old.x),
    y: old.y + follow * (y - old.y),
    loft: old.loft + smooth(210) * (loft - old.loft),
    width: old.width + smooth(120) * (width - old.width),
    yaw: old.yaw + delta(yaw, old.yaw) * smooth(44),
    roll: old.roll + smooth(60) * (roll - old.roll),
    pitch: old.pitch + smooth(65) * (pitch - old.pitch),
    light: old.light + smooth(210) * (light - old.light),
    time,
  };
}

// Only cut the hat where current exposed-arm pixels coincide with a
// visible wrist or finger in front of the head. Face (3), hair (1), and
// an arm moving behind the head must not punch holes through the crown.
export function handCover(g: Scan, x: number, y: number, width: number) {
  const m = g.contour ?? g.mask;
  if (!m) return;
  const p = g.points,
    world = g.world?.length === 33 ? g.world : undefined;
  const depth = (j: number) => (world ? world[j].z / 0.4 : p[j].z / g.span);
  const near = (depth(7) + depth(8)) * 0.5 - 0.12;
  const segments: ((px: number, py: number) => boolean)[] = [];
  for (const a of [15, 16]) {
    const wrist = p[a];
    if (wrist.visibility < 0.52) continue;
    for (const b of [a - 2, a + 2, a + 4, a + 6]) {
      const tip = p[b];
      if (
        tip.visibility < 0.4 ||
        Math.min(tip.y, wrist.y) > y + width * 0.52 ||
        Math.min(tip.x, wrist.x) > x + width * 1.35 ||
        Math.max(tip.x, wrist.x) < x - width * 1.35 ||
        Math.min(depth(a), depth(b)) > near
      )
        continue;
      const dx = tip.x - wrist.x,
        dy = tip.y - wrist.y;
      const z = depth(a),
        dz = depth(b) - z;
      const r = (width * (b < a ? 0.19 : 0.25)) ** 2;
      segments.push((px: number, py: number) => {
        const u = px - wrist.x,
          v = py - wrist.y;
        const t = clamp(
          (u * dx + v * dy) / Math.max(1, dx * dx + dy * dy),
          0,
          1,
        );
        return z + t * dz < near && (u - t * dx) ** 2 + (v - t * dy) ** 2 < r;
      });
    }
  }
  if (!segments.length) return;
  return (px: number, py: number) => {
    const i = Math.floor(((px - m.x) * m.w) / m.width),
      j = Math.floor(((py - m.y) * m.h) / m.height);
    return (
      i >= 0 &&
      j >= 0 &&
      i < m.w &&
      j < m.h &&
      m.data[j * m.w + i] === 2 &&
      segments.some((f) => f(px, py))
    );
  };
}
