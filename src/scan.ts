import type { NormalizedLandmark } from "@mediapipe/tasks-vision";
export type Pt = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };
export type Mask = Box & {
  w: number;
  h: number;
  data: Uint8Array;
  camera?: Uint8ClampedArray;
};
export const mix = (a: Pt, b: Pt, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});
export const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const clamp = (n: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, n));
export const offset = (p: Pt, x: number, y: number) => ({
  x: p.x + x,
  y: p.y + y,
});
type LandmarksBase = {
  span: number;
  height: number;
  twist: number;
  reference?: number;
  standing?: number;
  turnDelay?: number;
  elbowHold?: number;
};
export type Landmarks = ReturnType<typeof geometry>;
export type Scan = Landmarks & {
  half: number[][];
  box: Box;
  mask?: Mask;
  contour?: Mask;
  neck?: number;
  depthScale?: number;
  centerOffset?: number;
  shoulderLift?: number;
  napeRise?: number;
};
export const levels = [0.39, 0.55, 0.72, 0.91, 1.04];

function geometry(
  points: (Pt & { visibility: number; z: number })[],
  yaw: number,
  mirror: boolean,
  world: NormalizedLandmark[],
  twist: number,
  prev?: LandmarksBase,
) {
  const [l, r] = points[11].x < points[12].x ? [11, 12] : [12, 11];
  const shoulder = mix(points[l], points[r], 0.5),
    hip = mix(points[l + 12], points[r + 12], 0.5);
  const projected = distance(points[l], points[r]),
    height = distance(shoulder, hip);
  // Horizontal span collapses in profile. Carry shoulder width in torso units.
  const facing = Math.abs(Math.cos(yaw));
  // A foreshortened shoulder pair must never become the reference for
  // the next frame. Carry an anatomical ratio through both profiles.
  const reference = prev?.reference;
  const standing = prev?.standing;
  const turnDelay = prev?.turnDelay ?? 0;
  const prior =
    height *
    (reference ?? (prev ? clamp(prev.span / prev.height, 0.49, 0.93) : 0.68));
  const estimate = projected / Math.max(0.66, facing);
  const weight = clamp((facing - 0.58) / 0.32, 0, 1);
  let span = prior + (estimate - prior) * weight;
  if (reference && prev) {
    const confidence = clamp((facing - 0.77) / 0.2, 0, 1);
    const target =
      prior +
      clamp(estimate - prior, -0.14 * prior, 0.14 * prior) * confidence * 0.5;
    span =
      Math.abs(target - prev.span) > 0.33 * prior
        ? target
        : prev.span + (target - prev.span) * (0.26 + 0.33 * confidence);
  }
  const tilt = (i: number) =>
    Math.atan2(
      points[r + i].y - points[l + i].y,
      points[r + i].x - points[l + i].x,
    );
  const lean = Math.atan2(hip.x - shoulder.x, hip.y - shoulder.y);
  const a = lean + (tilt(0) - lean) * weight,
    b = a + clamp(tilt(12) - a, -0.27, 0.27) * weight;
  function at(t: number, side = 0) {
    const angle = a + (b - a) * clamp(t, 0, 1);
    return offset(
      mix(shoulder, hip, t),
      Math.cos(angle) * span * side,
      Math.sin(angle) * span * side,
    );
  }
  return {
    points,
    l,
    r,
    shoulder,
    hip,
    span,
    height,
    at,
    angle: a,
    yaw,
    mirror,
    world,
    twist,
    facing,
    projected,
    reference,
    standing,
    turnDelay,
    elbowHold: prev?.elbowHold ?? 0,
  };
}

export function locate(
  raw: NormalizedLandmark[],
  w: number,
  h: number,
  live: boolean,
  dt: number,
  prev?: Landmarks,
  world: NormalizedLandmark[] = [],
) {
  const hint = "Pokaż barki i biodra. Stań na środku kadru.";
  if (
    raw.length < 33 ||
    Math.max(raw[11].visibility, raw[12].visibility) < 0.57 ||
    Math.max(raw[23].visibility, raw[24].visibility) < 0.35
  )
    return hint;
  const pts = raw.map((p) => ({
    x: (live ? 1 - p.x : p.x) * w,
    y: p.y * h,
    z: p.z * w,
    visibility: p.visibility,
  }));
  if (pts.some((p) => !Number.isFinite(p.x + p.y + p.z))) return hint;
  if (
    world.length !== 33 ||
    world.some((p) => !Number.isFinite(p.x + p.y + p.z))
  )
    world = [];
  const good = world.length === 33;
  const vector = (j: number) => {
    const a = good ? world[j] : pts[j],
      b = good ? world[j + 1] : pts[j + 1];
    return (
      Math.atan2(a.z - b.z, (a.x - b.x) * (!good && live ? -1 : 1)) *
      (live ? -1 : 1)
    );
  };
  const shoulders = vector(11),
    hips = vector(23);
  const diff = (a: number, b: number) =>
    Math.atan2(Math.sin(a - b), Math.cos(a - b));
  let yaw = shoulders + clamp(diff(hips, shoulders), -0.5, 0.5) * 0.24;
  let delay = 0,
    standing = prev?.standing;
  if (prev && prev.reference && standing && dt <= 500) {
    // Occluded hips can move up to mid-chest in just one frame. Preserve
    // calibrated torso length through a turn and adapt the pixel scale
    // when the visible shoulders and hips agree that the user moved.
    const s = mix(pts[11], pts[12], 0.5),
      hip = mix(pts[23], pts[24], 0.5);
    const rawHeight = distance(s, hip);
    if (rawHeight < 0.28 * standing || hip.y <= s.y) return hint;
    const front = Math.abs(Math.cos(yaw));
    const dx = Math.abs(pts[11].x - pts[12].x);
    const agreement = Math.abs(
      dx / Math.max(1, prev.reference * rawHeight) - front,
    );
    if (
      front > 0.81 &&
      agreement < 0.2 &&
      Math.abs(diff(yaw, prev.yaw)) < 0.32
    ) {
      const step = clamp(dt * 0.00074, 0.013, 0.095) * standing;
      standing += clamp((rawHeight - standing) * 0.21, -step, step);
    }
    const trust = front > 0.9 && agreement < 0.18 ? 0.67 : 0.16;
    const len =
      standing +
      clamp(rawHeight - standing, -0.17 * standing, 0.23 * standing) * trust;
    const sy = Math.sqrt(
      Math.max(0.36 * len ** 2, len ** 2 - (hip.x - s.x) ** 2),
    );
    const dy = s.y + sy - hip.y;
    for (const i of [23, 24]) pts[i].y += dy;
    // The projected shoulder distance is a second cue for near profiles.
    const projected = clamp(dx / (standing * prev.reference), 0, 1);
    if (front < 0.85 && projected < 0.88) {
      const hinted =
        Math.sign(Math.sin(yaw)) *
        Math.acos(Math.sign(Math.cos(yaw)) * projected);
      yaw += diff(hinted, yaw) * 0.35;
    }
    // Require sustained evidence to accept a sudden front/back label swap.
    if (Math.abs(diff(yaw, prev.yaw)) > 1.18) {
      delay = prev.turnDelay + Math.min(dt, 100);
      if (delay < 320) yaw = prev.yaw;
    }
  }
  if (prev && dt <= 500) {
    const delta = diff(yaw, prev.yaw);
    const step = prev.reference ? clamp(dt * 0.008, 0.25, 0.86) : Math.PI;
    yaw =
      prev.yaw +
      clamp(delta, -step, step) *
        clamp(1 - Math.exp(-dt * 0.012) + Math.abs(delta) * 0.47, 0.24, 1);
  }
  let twist = good ? clamp(diff(hips, shoulders), -0.52, 0.52) : 0;
  if (prev && dt < 500)
    twist = prev.twist + (twist - prev.twist) * clamp(dt * 0.006, 0.2, 1);
  // Back-facing tracking can swap BOTH elbows inside the torso for
  // a single sample even with high visibility. A genuine turn changes
  // the shoulders too. Hold only the arm offsets, never the camera.
  let elbowHold = 0;
  if (
    live &&
    prev &&
    dt > 0 &&
    dt <= 160 &&
    prev.elbowHold < 2 &&
    Math.cos(yaw) < -0.78 &&
    Math.abs(yaw - prev.yaw) < 0.29 &&
    Math.abs(pts[13].x - pts[14].x) < prev.span * 0.74 &&
    Math.abs(prev.points[13].x - prev.points[14].x) > prev.span * 1.04 &&
    [11, 12].every(
      (j) =>
        distance(pts[j], prev.points[j]) < prev.span * 0.23 &&
        Math.abs(
          pts[j + 2].x - pts[j].x - (prev.points[j + 2].x - prev.points[j].x),
        ) >
          prev.span * 0.29,
    )
  ) {
    elbowHold = prev.elbowHold + 1;
    world = world.slice();
    for (const j of [11, 12]) {
      for (let k = j + 2; k <= 22; k += 2) {
        const old = prev.points[k],
          anchor = prev.points[j];
        pts[k] = {
          ...old,
          x: pts[j].x + old.x - anchor.x,
          y: pts[j].y + old.y - anchor.y,
          z: pts[j].z + old.z - anchor.z,
        };
        if (world[k] && prev.world[k])
          world[k] = {
            ...world[k],
            z: world[j].z + prev.world[k].z - prev.world[j].z,
          };
      }
    }
  }
  const history = prev
    ? { ...prev, standing, turnDelay: delay, elbowHold }
    : undefined;
  const g = geometry(pts, yaw, live, world, twist, history);
  if (g.span < Math.max(w * 0.07, 44)) return "Podejdź bliżej i pokaż tułów.";
  if (
    g.height < g.span * 0.83 ||
    g.height > g.span * 2.35 ||
    Math.abs(g.angle) > 0.75 ||
    g.hip.y <= g.shoulder.y
  )
    return hint;
  if (
    [11, 12, 23, 24].some(
      (i) =>
        pts[i].x < 0.02 * w ||
        pts[i].x > 0.98 * w ||
        pts[i].y < 0.025 * h ||
        (i >= 23 && standing ? raw[i].y > 1.075 : pts[i].y > h * 1.015),
    ) ||
    (g.facing > 0.76 && [11, 12, 23, 24].some((i) => pts[i].visibility < 0.3))
  )
    return "Cofnij się tak, by było widać oba barki i biodra.";
  if (!prev || distance(prev.shoulder, g.shoulder) > g.span * 0.5 || dt > 500)
    return g;
  return geometry(
    pts.map((p, i) => {
      const old = prev.points[i],
        seconds = clamp(dt / 1000, 0.016, 0.3);
      const velocity = distance(p, old) / (seconds * g.span);
      const gain =
        1 - Math.exp(-2 * Math.PI * seconds * (0.85 + velocity * 3.1));
      const depthGain = clamp(
        1 - Math.exp(-seconds * 10 - (Math.abs(p.z - old.z) * 3) / g.span),
        0.22,
        1,
      );
      return {
        ...p,
        ...mix(old, p, gain),
        z: old.z + (p.z - old.z) * depthGain,
      };
    }),
    yaw,
    live,
    // Filter depth separately. A noisy elbow depth makes a sleeve turn
    // inside out even when its 2D coordinates are nearly stationary.
    world.map((p, i) => {
      const old = prev.world[i];
      if (!old || Math.abs(yaw - prev.yaw) > 0.25) return p;
      const gain = clamp(
        1 - Math.exp(-dt / 92 - Math.abs(p.z - old.z) * 9),
        0.24,
        1,
      );
      return { ...p, z: old.z + (p.z - old.z) * gain };
    }),
    twist,
    history,
  );
}
// Crop only the selected torso for semantic inference. Faces in the background
// don't contribute to estimated widths.
export function region(g: Landmarks, w: number, h: number, hat = false): Box {
  const { shoulder: s, hip: b, span: d, height } = g;
  // Include the cuff when an elbow moves outside the usual torso crop.
  const extent = Math.max(
    ...[13, 14].map((i) =>
      g.points[i].visibility > 0.5 ? Math.abs(g.points[i].x - s.x) / d : 0,
    ),
  );
  const reach = clamp(extent + 0.42, 1.02, 1.36);
  const x = Math.max(0, Math.min(s.x, b.x) - d * reach),
    y = Math.max(0, s.y - height * (hat ? 0.92 : 0.685));
  return {
    x,
    y,
    width: Math.min(w, Math.max(s.x, b.x) + d * reach) - x,
    height: Math.min(h, b.y + height * 0.24) - y,
  };
}
function category(m: Mask, p: Pt) {
  const x = Math.floor(((p.x - m.x) * m.w) / m.width),
    y = Math.floor(((p.y - m.y) * m.h) / m.height);
  return x < 0 || x >= m.w || y < 0 || y >= m.h ? 0 : m.data[y * m.w + x];
}

// Median transition from neck/face skin to existing clothes. Avoid
// moving the collar when a hand or scarf obscures this region.
export function neckline(g: Landmarks, mask: Mask) {
  if (Math.cos(g.yaw) < 0.75) return;
  const samples: number[] = [];
  for (const x of [-0.08, -0.04, 0, 0.04, 0.08]) {
    let skin = 0;
    for (let i = -25; i <= 5; i++) {
      const label = category(mask, g.at(i / 100, x));
      if (label === 2 || label === 3) skin++;
      if (label === 4 && skin >= 4) {
        samples.push(-i / 100);
        break;
      }
    }
  }
  if (samples.length >= 3)
    return clamp(
      samples.sort((a, b) => a - b)[samples.length >> 1],
      0.045,
      0.16,
    );
}

// Width of the connected central run, with constraints for arms touching
// the sides. Sample several scanlines to reject small gaps and occluders.
export function measure(g: Landmarks, mask?: Mask) {
  return [-1, 1].map((sign, i) => {
    const joint = i ? g.r : g.l;
    const ratio = distance(g.points[23], g.points[24]) / g.span;
    const rows = levels.map((t, j) => {
      const typical =
        clamp(0.24 + ratio * 0.46, 0.46, 0.64) +
        [0.021, 0, 0.005, 0.028, 0.034][j];
      if (!mask) return typical;
      const samples = [];
      for (let k = -2; k <= 2; k++) {
        let misses = 0,
          edge = 0;
        for (let q = 12; q < 79; q++) {
          const label = category(mask, g.at(t + k * 0.012, (sign * q) / 100));
          if (label === 4 || label === 5) {
            misses = 0;
            edge = q / 100;
          } else if (++misses >= 3) break;
        }
        if (edge > 0.29) samples.push(edge + 0.027);
      }
      if (samples.length < 2) return typical;
      const value = samples.sort((a, b) => a - b)[
        Math.floor(samples.length / 2)
      ];
      const arm = g.points[joint + 2],
        elbowReach = distance(arm, g.at(0.5)) / g.span;
      const bound =
        t < 0.63 && elbowReach < 0.77 ? typical + 0.065 : typical + 0.125;
      return clamp(value, typical - 0.075, bound);
    });
    return rows.map(
      (v, j) => 0.5 * v + 0.25 * (rows[j - 1] ?? v) + 0.25 * (rows[j + 1] ?? v),
    );
  });
}
export function frameBox(g: Landmarks, w: number, h: number, prev?: Box): Box {
  const { span, shoulder: s, hip, points: p, height } = g;
  const top = Math.max(0, Math.min(s.y - 0.87 * span, p[0].y - 0.56 * span));
  const end = Math.min(h, hip.y + height * 0.31);
  const targetH = Math.min(h, Math.max(end - top, span * 2.4));
  // Reserve room for sleeves, including a lifted arm on a turn.
  const center = (hip.x + s.x) / 2;
  const elbowReach = Math.max(
    ...[13, 14].map((i) =>
      p[i].visibility > 0.4 ? Math.abs(p[i].x - center) : 0,
    ),
  );
  const targetW = Math.min(
    w,
    Math.max(
      targetH * 0.71,
      span * 2.28 + Math.abs(hip.x - s.x),
      2 * Math.min(span * 1.58, elbowReach + span * 0.465),
    ),
  );
  const smooth = (value: number, last: number | undefined) =>
    last !== undefined && Math.abs(value - last) < span * 0.38
      ? last + (value - last) * 0.17
      : value;
  // Let the crop widen promptly for the leading cuff, but release slowly.
  const width = Math.min(
      w,
      Math.max(
        smooth(targetW, prev?.width),
        Math.min(targetW, 2 * (elbowReach + span * 0.42)),
      ),
    ),
    boxH = smooth(targetH, prev?.height);
  return {
    width,
    height: boxH,
    x: clamp(
      clamp(
        smooth(center - width / 2, prev?.x),
        center - width * 0.5 - span * 0.044,
        center - width * 0.5 + span * 0.044,
      ),
      0,
      w - width,
    ),
    y: clamp(smooth(top, prev?.y), 0, h - boxH),
  };
}

// A spectator behind the user must not take over the mirror. Suppress the
// overlay if two similarly large torsos occupy the same part of the frame.
export function choose(poses: NormalizedLandmark[][], previousX = 0.5) {
  const candidates = poses
    .filter(
      (p) =>
        p.length >= 33 && Math.max(p[11].visibility, p[12].visibility) > 0.5,
    )
    .map((p) => {
      const x = (p[11].x + p[12].x) / 2;
      const size = Math.max(
        Math.abs(p[11].x - p[12].x),
        0.36 * Math.abs(p[23].y - p[11].y),
      );
      return {
        p,
        x,
        size,
        score: size / (1 + Math.abs(x - 0.5) + Math.abs(previousX - x) * 1.6),
      };
    })
    .sort((a, b) => b.score - a.score);
  const [a, b] = candidates;
  if (!a) return [];
  if (a && b && b.size > 0.6 * a.size) {
    // The detector sometimes emits two skeletons for a single turning
    // subject. Require agreement at head, shoulders AND pelvis before
    // collapsing a duplicate. Distinct faces still veto the frame.
    const anchor = (p: NormalizedLandmark[], i: number) =>
      i === 0 ? p[0] : mix(p[i], p[i + 1], 0.5);
    const overlap = [0, 11, 23].every(
      (i) =>
        distance(anchor(a.p, i), anchor(b.p, i)) <
        Math.min(a.size, b.size) * 0.105,
    );
    if (overlap) return a.p;
  }
  if (
    b &&
    b.size > a.size * 0.6 &&
    Math.abs(a.x - b.x) < (a.size + b.size) * 0.61
  )
    return null;
  return a.p;
}

// Overlapping torsos may produce one pose. Count separate, substantial
// face-skin regions near the shoulders without extracting identity features.
export function overlaps(m: Mask, g: Landmarks) {
  const { data, w, h } = m;
  const scale = (g.span * w) / m.width;
  const minArea = scale * scale * 0.019;
  const centers: Pt[] = [];
  const labels = data.slice();
  const todo: number[] = [];
  const limit = Math.min(
    h,
    Math.ceil(((g.shoulder.y + g.span * 0.08 - m.y) * h) / m.height),
  );
  // A small bridge between two adjacent faces can join two components.
  // Reject a sustained, implausibly wide band even when that happens.
  let wideRows = 0;
  for (let y = 0; y < limit; y++) {
    let count = 0;
    for (let x = 0; x < w; x++) if (data[y * w + x] === 3) count++;
    if (count > 0.72 * scale && ++wideRows > 0.068 * scale) return true;
  }
  function visit(index: number) {
    if (labels[index] === 3) {
      labels[index] = 0;
      todo.push(index);
    }
  }
  for (let i = 0; i < limit * w; i++) {
    if (labels[i] !== 3) continue;
    visit(i);
    let area = 0,
      x = 0,
      y = 0;
    while (todo.length) {
      const k = todo.pop()!;
      area++;
      x += k % w;
      y += Math.floor(k / w);
      if (k % w !== 0) visit(k - 1);
      if (k % w !== w - 1) visit(k + 1);
      if (k >= w) visit(k - w);
      if (k + w < limit * w) visit(k + w);
    }
    if (area < minArea) continue;
    const center = { x: x / area, y: y / area };
    if (centers.some((c) => distance(center, c) > 0.395 * scale)) return true;
    centers.push(center);
  }
  return false;
}

// Extrapolate at most one video frame, using the last two accepted
// skeletons. A jump or an unstable turn must wait for new measurements.
export function forecast(
  from: Landmarks,
  to: Scan,
  elapsed: number,
  interval: number,
): Scan | undefined {
  if (elapsed <= 0 || elapsed > 83 || interval < 12 || interval > 160) return;
  const gain = Math.min(0.8, elapsed / interval);
  const delta = to.yaw - from.yaw;
  if (
    Math.abs(delta) > 0.23 ||
    distance(to.shoulder, from.shoulder) > to.span * 0.09
  )
    return;
  const points = to.points.map((p, i) => {
    const prior = from.points[i];
    const t = Math.min(
      gain,
      (to.span * 0.05) / Math.max(1, distance(prior, p)),
    );
    return { ...p, ...mix(prior, p, 1 + t) };
  });
  const next = geometry(
    points,
    to.yaw + delta * gain,
    to.mirror,
    to.world,
    to.twist,
    to,
  );
  const dx = next.shoulder.x - to.shoulder.x,
    dy = next.shoulder.y - to.shoulder.y;
  const mask = to.mask
    ? { ...to.mask, x: to.mask.x + dx, y: to.mask.y + dy }
    : undefined;
  return {
    ...to,
    ...next,
    mask,
    contour: to.contour
      ? { ...to.contour, x: to.contour.x + dx, y: to.contour.y + dy }
      : undefined,
  };
}

// Keep one robust reference through a rotation. Fit only on frontal
// observations. A person stepping closer still changes the model scale.
export type BodyReference = {
  ratio: number;
  standing: number;
  half: number[][];
  neck?: number;
};
const median = (xs: number[]) =>
  xs.slice().sort((a, b) => a - b)[xs.length >> 1];
// The observed edge of a loose shirt is an upper bound on the body.
// Use the skeletal prior for excess width, keeping a narrow contour intact.
export function bodyWidths(skeleton: number[][], observed: number[][]) {
  return observed.map((row, i) =>
    row.map((width, j) => {
      const base = skeleton[i][j];
      const excess = Math.max(0, width - base - 0.016);
      return width - 0.74 * excess;
    }),
  );
}
export function makeCalibration() {
  let poses: Landmarks[] = [],
    start = 0,
    last = 0;
  let contours: { half: number[][]; neck?: number }[] = [];
  let lastMask: Uint8Array | undefined;
  function reset() {
    start = last = 0;
    poses = [];
    contours = [];
    lastMask = undefined;
  }
  function update(
    g: Landmarks,
    mask: Mask | undefined,
    now: number,
    basic = false,
  ): { progress: number; reference?: BodyReference; message: string } {
    const first = poses[0];
    if (
      Math.cos(g.yaw) < 0.895 ||
      Math.abs(g.angle) > 0.34 ||
      Math.min(g.points[11].visibility, g.points[12].visibility) < 0.55
    ) {
      reset();
      return {
        progress: 0,
        message: "Stań przodem. Pokaż oba barki i biodra.",
      };
    }
    if (
      first &&
      (now - last > 550 ||
        // Pure translation does not change anthropometric ratios.
        // Tolerate a small step sideways while the user faces the stand.
        distance(first.shoulder, g.shoulder) > first.span * 0.48 ||
        distance(poses[poses.length - 1].shoulder, g.shoulder) >
          first.span * 0.14 ||
        Math.abs(g.height / first.height - 1) > 0.14 ||
        Math.abs(g.span / first.span - 1) > 0.16)
    )
      reset();
    if (!poses.length) start = now;
    last = now;
    poses.push(g);
    if (mask && mask.data !== lastMask) {
      lastMask = mask.data;
      contours.push({ half: measure(g, mask), neck: neckline(g, mask) });
    }
    // Never let one slow frame finish a scan or an unavailable second
    // worker prevent a basic fit.
    // A fan may start turning as soon as the posture stabilises. Finish
    // early only with independent contours and a tight distribution of
    // front torso proportions. Pure lateral translation is immaterial.
    const settled =
      now - start >= 1500 &&
      poses.length >= 12 &&
      contours.length >= 5 &&
      (() => {
        const ratios = poses.map((p) => p.span / p.height);
        const mid = median(ratios.slice());
        return (
          ratios.filter((r) => Math.abs(r - mid) <= 0.045 * mid).length >=
            0.9 * poses.length && poses.every((p) => Math.cos(p.yaw) > 0.94)
        );
      })();
    const progress = Math.min(
      1,
      settled ? 1 : (now - start) / 2000,
      poses.length / 6,
      basic || now - start >= 4000 ? 1 : contours.length / 3,
    );
    if (progress < 1)
      return {
        progress,
        message: "Stój spokojnie. Lekko odsuń ręce od tułowia.",
      };
    const necks = contours.flatMap((c) =>
      c.neck === undefined ? [] : [c.neck],
    );
    const reference = {
      standing: median(poses.map((p) => p.height)),
      ratio: clamp(median(poses.map((p) => p.span / p.height)), 0.48, 0.96),
      half: contours.length
        ? bodyWidths(
            measure(g),
            contours[0].half.map((row, i) =>
              row.map((_, j) => median(contours.map((c) => c.half[i][j]))),
            ),
          )
        : measure(g),
      neck: necks.length ? median(necks) : undefined,
    };
    reset();
    return { progress: 1, reference, message: "" };
  }
  return { update, reset };
}

// Infer the thickness and centre of the shirt separately from shoulder
// width. Use the connected torso, leaving out bare arms and the background.
export function contourFit(g: Landmarks, m?: Mask) {
  const turn = 1 - g.facing * g.facing;
  const factor = clamp((turn - 0.08) / 0.74, 0, 1);
  const prior = 1 + factor * 0.36;
  const spans: number[] = [],
    offsets: number[] = [],
    tops: number[] = [];
  if (m) {
    for (const t of [0.38, 0.45, 0.52, 0.59, 0.66, 0.73, 0.8, 0.87]) {
      const center = g.at(t);
      const row = Math.floor(((center.y - m.y) * m.h) / m.height);
      const mid = Math.round(((center.x - m.x) * m.w) / m.width);
      if (row < 0 || row >= m.h || mid < 1 || mid >= m.w - 1) continue;
      const scale = m.width / (m.w * g.span);
      const side = (sign: number) => {
        let edge = 0,
          misses = 0,
          hits = 0;
        for (let i = 0; i * scale < 0.88; i++) {
          const x = mid + sign * i;
          if (x < 0 || x >= m.w) break;
          const c = m.data[row * m.w + x];
          if (c === 4) {
            hits++;
            edge = i;
            misses = 0;
          } else if (++misses * scale > (hits > 2 ? 0.049 : 0.14)) break;
        }
        return hits * scale > 0.12 ? edge * scale : 0;
      };
      const l = side(-1),
        r = side(1),
        total = l + r;
      if (l > 0.12 && r > 0.12 && total > 0.48 && total < 1.53) {
        spans.push(total);
        offsets.push((r - l) / 2);
      }
    }
    if (g.facing > 0.72) {
      for (const x of [-0.38, -0.3, -0.23, 0.23, 0.3, 0.38]) {
        for (let t = -0.255; t < 0.07; t += 0.012) {
          if (
            category(m, g.at(t, x)) === 4 &&
            category(m, g.at(t + 0.04, x)) === 4
          ) {
            tops.push(-t);
            break;
          }
        }
      }
    }
  }
  // Project an elliptical section of the GLB and solve for its depth.
  // Very shallow angles are ill-conditioned, so retain the frontal fit.
  let depthScale = prior,
    centerOffset = 0;
  if (spans.length >= 3 && factor > 0.02) {
    // Do not fit the side mesh to the widest flare at the hem.
    const width = median(spans) + 0.012;
    const depth = Math.sqrt(
      Math.max(0, width ** 2 - (1.09 * g.facing) ** 2) / turn,
    );
    depthScale = prior + factor * (clamp(depth / 0.61, 1.15, 1.9) - prior);
    centerOffset = clamp(median(offsets), -0.17, 0.17) * factor;
  }
  const shoulderLift =
    tops.length >= 3 ? clamp(median(tops) - 0.09, 0, 0.052) : 0;
  // Detect the neck-to-cloth boundary above the spine. Require a short
  // connected run below the edge and several agreeing columns. A hanging
  // scarf, hair or a missing mask must never raise the entire garment.
  const back = clamp((-Math.cos(g.yaw) - 0.06) / 0.6, 0, 1);
  const neckline: number[] = [];
  if (m && back > 0) {
    for (const x of [-0.14, -0.07, 0, 0.07, 0.14]) {
      for (let t = -0.245; t < -0.09; t += 0.008) {
        if (
          category(m, g.at(t, x)) === 4 &&
          category(m, g.at(t + 0.024, x)) === 4 &&
          category(m, g.at(t + 0.056, x)) === 4
        ) {
          neckline.push(-t);
          break;
        }
      }
    }
  }
  const napeRise =
    neckline.length >= 3 ? back * clamp(median(neckline) - 0.15, 0, 0.056) : 0;
  return { depthScale, centerOffset, shoulderLift, napeRise };
}

// Depth is evaluated per segment. An elbow and a palm can lie on
// opposite sides of the chest when the fan turns sideways.
export function armCover(g: Landmarks, longSleeve: boolean) {
  const spans: {
    a: Pt;
    b: Pt;
    z1: number;
    z2: number;
    r: number;
    visible: boolean;
  }[] = [];
  const p = g.points,
    world = g.world;
  const depth = (j: number) =>
    world.length
      ? (world[j].z - (world[11].z + world[12].z) * 0.5) / 0.4
      : (p[j].z - (p[11].z + p[12].z) * 0.5) / g.span;
  function add(
    a: Pt,
    b: Pt,
    z1: number,
    z2: number,
    r: number,
    visible = false,
  ) {
    if (visible || Math.min(z1, z2) < 0.09)
      spans.push({ a, b, z1, z2, r: r * g.span, visible });
  }
  for (const j of [11, 12]) {
    const elbow = p[j + 2],
      wrist = p[j + 4];
    const ew = depth(j + 2),
      ww = depth(j + 4);
    if (wrist.visibility > 0.23) {
      for (const finger of [j + 6, j + 8, j + 10])
        add(wrist, p[finger], ww, depth(finger), 0.128);
    }
    if (longSleeve || elbow.visibility < 0.26) continue;
    if (wrist.visibility > 0.19) {
      // The depth error of a fully visible arm relaxed next to the
      // chest is larger than that of the overlapping arm in profile.
      const allowance =
        Math.cos(g.yaw) > 0.76 &&
        Math.min(elbow.visibility, wrist.visibility) > 0.7
          ? 0.12
          : 0;
      add(
        elbow,
        wrist,
        ew - allowance,
        ww - allowance,
        0.18,
        elbow.visibility > 0.52 && wrist.visibility > 0.42,
      );
    }
    // Only the uncovered end of the upper arm beyond the cuff.
    if (g.facing < 0.87 && ew < -0.06)
      add(mix(p[j], elbow, 0.7), elbow, depth(j) * 0.3 + ew * 0.7, ew, 0.126);
  }
  return (pt: Pt, currentSkin = false) => {
    const level = (pt.y - g.shoulder.y) / g.height;
    const axis = g.shoulder.x + (g.hip.x - g.shoulder.x) * level;
    const lateral =
      level > 0.43 && Math.abs(pt.x - axis) > g.span * (0.33 + 0.07 * g.facing);
    for (const { a, b, z1, z2, r, visible } of spans) {
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const t = clamp(
        ((pt.x - a.x) * dx + (pt.y - a.y) * dy) /
          Math.max(1, dx * dx + dy * dy),
        0,
        1,
      );
      // During a turn the joint estimate can lag the observed skin.
      // Let visible skin outside the torso cover the edge of a loose shirt,
      // but never promote a rear wrist through the middle of the print.
      const z = z1 + t * (z2 - z1);
      const reliable = currentSkin && visible;
      if (z > 0.065 && !(lateral && reliable)) continue;
      const radius = reliable && z < 0.065 ? r + 0.105 * g.span : r;
      if (
        (pt.x - a.x - dx * t) ** 2 + (pt.y - a.y - dy * t) ** 2 <
        radius * radius
      )
        return true;
    }
    return false;
  };
}

// Measure the observed cuff along the upper-arm direction, staying on
// the outside half of the sleeve where it does not merge with the chest.
export function cuffExtension(g: Scan, j: number) {
  const m = g.mask ?? g.contour;
  if (!m) return 1;
  const a = g.points[j],
    b = g.points[j + 2];
  if (distance(a, b) < 0.28 * g.span) return 1;
  const sign = a.x < g.shoulder.x ? -1 : 1;
  let votes = 0;
  for (const t of [0.77, 0.82, 0.87, 0.92]) {
    const p = mix(a, b, t);
    if (
      category(m, offset(p, sign * g.span * 0.054, 0)) === 4 &&
      category(m, p) === 4
    )
      votes++;
  }
  return 1 + 0.046 * votes;
}

// In a jump a low frame rate can move the whole torso by half a shoulder
// span between detections. Preserve calibration only for coherent motion.
export function continuousJump(a: Landmarks, b: Landmarks, dt: number) {
  if (!a.reference || dt <= 0 || dt > 180) return false;
  const dx = (b.shoulder.x - a.shoulder.x) / b.span;
  const dy = (b.shoulder.y - a.shoulder.y) / b.span;
  if (Math.abs(dx) > 0.21 || Math.abs(dy) > Math.min(1.05, dt * 0.012))
    return false;
  if (
    Math.abs(b.height / a.height - 1) > 0.18 ||
    Math.abs(b.span / a.span - 1) > 0.2
  )
    return false;
  return [11, 12, 23, 24].every((i) => {
    const p = a.points[i],
      q = b.points[i];
    return (
      Math.min(p.visibility, q.visibility) >= 0.6 &&
      Math.hypot((q.x - p.x) / b.span - dx, (q.y - p.y) / b.span - dy) < 0.25
    );
  });
}
