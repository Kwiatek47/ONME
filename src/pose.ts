import { trimCuff } from "./removal";
import { wristBand } from "./removal";
import { BACKDROP, refineBoundary, foldShade } from "./matte";
import type { Product } from "./lib";
import {
  mix,
  distance,
  levels,
  armCover,
  offset,
  clamp,
  type Pt,
  type Scan,
} from "./scan";
type Ctx = CanvasRenderingContext2D;
const cache = new Map<string, HTMLImageElement>();
function graphic(path: string) {
  if (!cache.has(path)) {
    const img = new Image();
    img.src = path;
    cache.set(path, img);
  }
  return cache.get(path)!;
}
// Piecewise affine texture mapping. The grid separates sleeves from the torso.
function triangle(ctx: Ctx, img: HTMLImageElement, src: Pt[], dst: Pt[]) {
  const [a, b, c] = src,
    [p, q, r] = dst;
  const ux = b.x - a.x,
    uy = b.y - a.y,
    vx = c.x - a.x,
    vy = c.y - a.y;
  const det = ux * vy - uy * vx;
  const A = ((q.x - p.x) * vy - (r.x - p.x) * uy) / det,
    B = ((q.y - p.y) * vy - (r.y - p.y) * uy) / det;
  const C = ((r.x - p.x) * ux - (q.x - p.x) * vx) / det,
    D = ((r.y - p.y) * ux - (q.y - p.y) * vx) / det;
  ctx.save();
  ctx.beginPath();
  const center = mix(mix(p, q, 0.5), r, 1 / 3);
  for (const v of dst) {
    const w = mix(v, center, -1 / Math.max(1, distance(v, center)));
    ctx.lineTo(w.x, w.y);
  }
  ctx.closePath();
  ctx.clip();
  ctx.transform(A, B, C, D, p.x - A * a.x - C * a.y, p.y - B * a.x - D * a.y);
  ctx.drawImage(img, 0, 0);
  ctx.restore();
}

type Vertex = { src: Pt; dst: Pt };
function strip(ctx: Ctx, img: HTMLImageElement, rows: Vertex[][]) {
  for (let j = 1; j < rows.length; j++) {
    for (let i = 1; i < rows[j].length; i++) {
      const [a, b, c, d] = [
        rows[j - 1][i - 1],
        rows[j - 1][i],
        rows[j][i],
        rows[j][i - 1],
      ];
      for (const tri of [
        [a, b, c],
        [a, c, d],
      ])
        triangle(
          ctx,
          img,
          tri.map((v) => v.src),
          tri.map((v) => v.dst),
        );
    }
  }
}
// Measured UV coordinates for each cut-out. Columns are left/right armpit,
// left/right hem, sleeve end, shoulder line and top of the printed panel.
const cuts: Record<string, number[]> = {
  home: [0.216, 0.779, 0.155, 0.827, 0.478, 0.144, 0.5],
  away: [0.181, 0.805, 0.14, 0.863, 0.478, 0.14, 0.5],
  match: [0.205, 0.794, 0.163, 0.844, 0.455, 0.14, 0.5],
  women: [0.156, 0.802, 0.12, 0.84, 0.447, 0.142, 0.5],
  retro: [0.222, 0.784, 0.185, 0.79, 0.454, 0.157, 0.5],
  club: [0.235, 0.745, 0.175, 0.734, 1, 0.245, 0.46],
};
export type Adjustment = { scale: number; shift: number };
function shirt(
  ctx: Ctx,
  img: HTMLImageElement,
  p: Product,
  g: Scan,
  fit: Adjustment,
) {
  const hoodie = p.category === "hoodie";
  const [l, r, hemL, hemR, end, line, mid] = cuts[p.id] ?? cuts.home;
  const roomy = hoodie ? 1.12 : p.id === "women" ? 0.99 : 1.034;
  const { points, span, height, at } = g;
  const point = (t: number, x: number) => at(t + fit.shift, x * fit.scale);
  const vertex = (x: number, y: number, dst: Pt) => ({
    src: { x: x * img.naturalWidth, y: y * img.naturalHeight },
    dst,
  });
  const rise = hoodie ? -0.296 : -0.215;
  const length = hoodie ? 1.14 : 1.122;
  const body: Vertex[][] = [];
  function panel(
    y: number,
    t: number,
    x1: number,
    x2: number,
    left: number,
    right: number,
    center = (x1 + x2) / 2,
  ) {
    body.push([
      vertex(x1, y, point(t, -left * roomy)),
      vertex(center, y, point(t, 0)),
      vertex(x2, y, point(t, right * roomy)),
    ]);
  }
  panel(0, rise, l, r, 0.441, 0.441, mid);
  panel(line, -0.033, l, r, 0.474, 0.474, mid);
  if (!hoodie) {
    // Curve the centre down to the base of the neck while retaining high shoulders.
    body[1][1].dst = point(p.id === "away" ? 0.048 : 0.018, 0);
    body[0][1].dst = point(-0.147, 0);
  }
  panel(line + 0.12, 0.167, l, r, 0.484, 0.484, mid);
  levels.forEach((t, j) => {
    const k = [0, 0.015, 0.19, 0.68, 1][j];
    const y = line + (1 - line) * (t / length);
    const left = l + (hemL - l) * k,
      right = r + (hemR - r) * k;
    const half = g.half.map((row) =>
      j === 0 ? Math.max(0.465, row[j]) : row[j],
    );
    panel(
      y,
      t,
      left,
      right,
      half[0],
      half[1],
      hoodie ? mid : (left + right) / 2,
    );
  });
  panel(1, length, hemL, hemR, g.half[0][4] + 0.009, g.half[1][4] + 0.009);
  const cuffs: Vertex[][][] = [];
  for (const [side, index] of [g.l, g.r].entries()) {
    const sign = side ? 1 : -1,
      inner = side ? r : l,
      outer = side ? 1 : 0;
    const joint = points[index],
      elbow = points[index + 2],
      hand = points[index + 4];
    const start = point(0, sign * 0.515);
    function along(
      a: Pt,
      b: Pt,
      target: Pt,
      min: number,
      max: number,
      visible: boolean,
    ) {
      const size = distance(a, b);
      if (!visible || size < 0.05 * span)
        return offset(target, sign * 0.08 * span, min * height);
      const scale = clamp(size, min * height, max * height) / size;
      return offset(target, (b.x - a.x) * scale, (b.y - a.y) * scale);
    }
    const bend = along(
      joint,
      elbow,
      start,
      0.32,
      0.72,
      elbow.visibility > 0.42,
    );
    const wrist = along(
      elbow,
      hand,
      bend,
      0.19,
      0.66,
      hand.visibility > 0.43 && elbow.visibility > 0.42,
    );
    const across = (a: Pt, b: Pt, center: Pt, amount: number) => {
      const k = (sign * span * amount * fit.scale) / distance(a, b);
      return offset(center, (b.y - a.y) * k, (a.x - b.x) * k);
    };
    const seam = (j: number) => body[j][side * 2];
    const cuff = mix(start, bend, hoodie ? 0.72 : 0.803);
    const edge = (x: number) => (side ? 1 - x : x);
    const outerA = hoodie ? edge(side ? 0.1 : 0.135) : outer,
      outerB = hoodie ? edge(side ? 0.046 : 0.095) : outer;
    const raised = clamp(1 - (bend.y - start.y) / (0.45 * height), 0, 1);
    // Shared shoulder vertices close the join as the upper arm rotates.
    const rows = [
      [vertex(outer, 0, point(rise, sign * 0.825)), seam(0)],
      [
        vertex(
          outerA,
          line,
          mix(
            across(
              start,
              bend,
              point(-0.031, sign * 0.54),
              hoodie ? 0.168 : 0.251,
            ),
            point(-0.119, sign * 0.537),
            raised,
          ),
        ),
        seam(1),
      ],
      [
        vertex(
          outerB,
          line + 0.12,
          across(start, bend, mix(start, cuff, 0.48), hoodie ? 0.189 : 0.212),
        ),
        seam(2),
      ],
    ];
    const tip = hoodie ? 0.186 : 0.177;
    const cuffRow = [
      vertex(
        hoodie ? edge(side ? 0.004 : 0.059) : outer,
        hoodie ? 0.49 : end,
        across(start, bend, cuff, tip),
      ),
      vertex(inner, hoodie ? 0.49 : end, across(start, bend, cuff, -tip)),
    ];
    rows.push(cuffRow);
    strip(ctx, img, rows);
    if (hoodie) {
      const x = side ? 0.999 : 0.059,
        inside = side ? 0.735 : 0.223;
      const elbowRow = [
        vertex(x, 0.606, across(start, bend, bend, 0.171)),
        vertex(inside, 0.606, across(start, bend, bend, -0.171)),
      ];
      strip(ctx, img, [cuffRow, elbowRow]);
      const lower = [
        elbowRow,
        [
          vertex(
            side ? 0.965 : 0.015,
            0.794,
            across(bend, wrist, mix(bend, wrist, 0.48), 0.16),
          ),
          vertex(
            side ? 0.724 : 0.187,
            0.794,
            across(bend, wrist, mix(bend, wrist, 0.48), -0.16),
          ),
        ],
        [
          vertex(side ? 0.921 : 0, 1, across(bend, wrist, wrist, 0.129)),
          vertex(side ? 0.708 : 0.17, 1, across(bend, wrist, wrist, -0.129)),
        ],
      ];
      if (hand.z < joint.z && Math.abs(hand.x - g.shoulder.x) < span * 0.58)
        cuffs.push(lower);
      else strip(ctx, img, lower);
    }
  }
  strip(ctx, img, body);
  for (const arm of cuffs) strip(ctx, img, arm);
}
export function garment(ctx: Ctx, p: Product, g: Scan, fit: Adjustment) {
  const img = graphic(p.tryOnImage);
  if (!img.naturalWidth) return !img.complete ? false : null;
  const { points, span, height } = g;
  ctx.save();
  if (p.category === "cap") {
    const [a, b] = [points[2], points[5]].sort((a, b) => a.x - b.x);
    const center = mix(a, b, 0.5);
    const width =
      clamp(distance(points[7], points[8]) * 1.63, 0.48 * span, 0.72 * span) *
      fit.scale;
    ctx.translate(center.x, center.y + height * fit.shift);
    ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x));
    ctx.drawImage(img, -width * 0.5, -width * 0.717, width, width * 0.66);
  } else shirt(ctx, img, p, g, fit);
  ctx.restore();
  return true;
}

const outside = (c: number) => c === 0 || c === BACKDROP;
function segmentDistance(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  return distance(
    p,
    mix(
      a,
      b,
      clamp(
        ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
        0,
        1,
      ),
    ),
  );
}
// Paint real skin, hair and face pixels over the printed fabric. A skin
// label alone would also bring back the original neckline and bare shoulders.
export function foreground(
  g: Scan,
  longSleeve: boolean,
  layer: HTMLCanvasElement,
  skinOnly = false,
) {
  const m = g.mask ?? g.contour;
  if (!m) return false;
  if (layer.width !== m.w) layer.width = m.w;
  if (layer.height !== m.h) layer.height = m.h;
  const ctx = layer.getContext("2d")!,
    alpha = ctx.createImageData(m.w, m.h);
  const { points, span, shoulder } = g;
  const arms = [g.l, g.r];
  const inFront = armCover(g, longSleeve);
  const margin = Math.max(2, Math.round(((span * m.w) / m.width) * 0.034));
  // Restore a clothed forearm only when it bends in front of the chest.
  const raised =
    !g.mask || longSleeve || g.facing < 0.72
      ? []
      : arms.filter((j) => {
          const elbow = points[j + 2],
            wrist = points[j + 4];
          return (
            wrist.visibility > 0.55 &&
            elbow.visibility > 0.5 &&
            wrist.z < Math.min(points[11].z, points[12].z) - 0.11 * span &&
            wrist.y < elbow.y + 0.13 * span &&
            Math.abs(wrist.x - shoulder.x) < span * 0.53
          );
        });
  for (let i = 0; i < m.data.length; i++) {
    if (skinOnly && outside(m.data[i])) continue;
    // Feather the outside contour by one sample. Unknown colours can
    // only remove fabric with additional support from a semantic mask.
    // A rapid jump can move the lower hem over the trousers. Do not
    // cut holes in its centre based on poorly lit background colours.
    if (
      !longSleeve &&
      outside(m.data[i]) &&
      i >= (m.w * (g.hip.y - 0.15 * g.height - m.y) * m.h) / m.height &&
      Math.abs(m.x + (((i % m.w) + 0.5) * m.width) / m.w - g.hip.x) <
        g.span * (0.24 + 0.19 * g.facing)
    )
      continue;
    if (!longSleeve && m.data[i] === BACKDROP) {
      const neighbors =
        +(m.data[i - 1] === BACKDROP) +
        +(m.data[i + 1] === BACKDROP) +
        +(m.data[i - m.w] === BACKDROP) +
        +(m.data[i + m.w] === BACKDROP);
      alpha.data[i * 4 + 3] =
        neighbors === 4 ? 255 : neighbors === 3 ? 176 : 78;
      continue;
    }
    if (g.mask && !longSleeve && m.data[i] === 0) {
      const x = i % m.w,
        y = Math.floor(i / m.w);
      if (y > margin && y < m.h - margin && x > margin && x < m.w - margin) {
        const dist = margin * m.w;
        if (
          outside(m.data[i - dist]) &&
          outside(m.data[i + dist]) &&
          outside(m.data[i - margin]) &&
          outside(m.data[i + margin]) &&
          outside(m.data[i - margin - dist]) &&
          outside(m.data[i + margin - dist]) &&
          outside(m.data[i - margin + dist]) &&
          outside(m.data[i + margin + dist])
        ) {
          alpha.data[i * 4 + 3] = 255;
        }
      }
      continue;
    }
    const c = m.data[i];
    if (
      c !== 1 &&
      c !== 2 &&
      c !== 3 &&
      (!(c === 4 || c === 5) || !raised.length)
    )
      continue;
    const p = {
      x: m.x + (((i % m.w) + 0.5) * m.width) / m.w,
      y: m.y + ((Math.floor(i / m.w) + 0.5) * m.height) / m.h,
    };
    if (c === 4 || c === 5) {
      let opacity = 0;
      for (const j of raised) {
        const d = segmentDistance(p, points[j + 2], points[j + 4]) / span;
        opacity = Math.max(opacity, clamp((0.128 - d) * 40, 0, 1));
      }
      alpha.data[i * 4 + 3] = Math.round(255 * opacity);
      continue;
    }
    if (c === 2) {
      const currentSkin =
        !!m.camera &&
        (m.data[i - 1] === 2 || m.data[i + 1] === 2) &&
        (m.data[i - m.w] === 2 || m.data[i + m.w] === 2);
      if (!inFront(p, currentSkin)) continue;
    } else if (Math.abs(p.x - shoulder.x) > span * 0.75 || p.y > g.hip.y)
      continue;
    alpha.data[i * 4 + 3] = 255;
  }
  if (m.camera) {
    if (!longSleeve)
      for (const j of arms) {
        const elbow = points[j + 2],
          wrist = points[j + 4];
        if (
          Math.min(elbow.visibility, wrist.visibility) < 0.55 ||
          !inFront(wrist, true)
        )
          continue;
        const sx = m.w / m.width,
          sy = m.h / m.height;
        wristBand(
          m.data,
          m.camera,
          alpha.data,
          m.w,
          m.h,
          span * sx,
          (wrist.x - m.x) * sx,
          (wrist.y - m.y) * sy,
          (wrist.x - elbow.x) * sx,
          (wrist.y - elbow.y) * sy,
        );
      }
    refineBoundary(alpha.data, m.camera, m.w, m.h);
  }
  ctx.putImageData(alpha, 0, 0);

  return true;
}

// Extend the edge colour only into nearby pixels classified as existing
// clothing. The original, full-resolution print is painted on top.
export function fabricEdges(
  fabric: HTMLCanvasElement,
  g: Scan,
  patch: Ctx,
  spatial = false,
  lightKit = false,
  longSleeve = false,
) {
  const m = g.mask!;
  const { w, h } = m;
  if (patch.canvas.width !== w) patch.canvas.width = w;
  if (patch.canvas.height !== h) patch.canvas.height = h;
  patch.clearRect(0, 0, w, h);
  patch.drawImage(fabric, m.x, m.y, m.width, m.height, 0, 0, w, h);
  const image = patch.getImageData(0, 0, w, h);
  const pixels = new Uint32Array(image.data.buffer);
  const camera =
    spatial && m.camera
      ? new Uint32Array(m.camera.buffer, m.camera.byteOffset, w * h)
      : null;
  const filled = patch.createImageData(w, h);
  const out = new Uint32Array(filled.data.buffer);
  const turn = spatial ? 1 - g.facing ** 2 : 0;
  const pix = (g.span * w) / m.width;
  const reach = Math.ceil(pix * (spatial ? 0.213 + turn * 0.084 : 0.112));
  const top = g.shoulder.y - g.height * 0.26,
    bottom = g.hip.y + g.height * 0.105;
  // Segmentation calls trousers "clothes" too. The old garment may be
  // longer than this SKU. Keep the 3D hem as the lower edge of any fill.
  let hem = h;
  if (spatial) {
    const mid = Math.round(((g.hip.x - m.x) * w) / m.width);
    const rows: number[] = [];
    for (const fraction of [-0.24, -0.12, 0, 0.12, 0.24]) {
      const x = mid + Math.round(pix * fraction);
      if (x < 0 || x >= w) continue;
      for (let y = h - 1; y > 0; y--) {
        if (image.data[4 * (y * w + x) + 3] > 220) {
          if (m.y + (y * m.height) / h > g.shoulder.y + g.height * 0.8)
            rows.push(y);
          break;
        }
      }
    }
    if (rows.length >= 3) hem = rows.sort((a, b) => a - b)[rows.length >> 1];
  }
  // Sample the neutral knit from the rendered layer itself. Repeating an
  // antialiased crest or a deeply shaded armpit along a whole scanline
  // produces red streaks and a false second sleeve.
  const neutral = [0, 0, 0];
  let samples = 0;
  if (spatial && lightKit) {
    for (let j = 0; j < image.data.length; j += 4 * 43) {
      const a = image.data;
      if (
        a[j + 3] < 249 ||
        a[j + 1] < 98 ||
        Math.abs(a[j] - a[j + 1]) > 16 ||
        Math.abs(a[j + 2] - a[j + 1]) > 23
      )
        continue;
      for (let c = 0; c < 3; c++) neutral[c] += a[j + c];
      samples++;
    }
    if (samples) for (let c = 0; c < 3; c++) neutral[c] /= samples;
  }
  const hops = [w, -w, 1, -1, w + 1, w - 1, -w + 1, -w - 1];
  for (let y = 1; y < h - 1; y++) {
    const py = m.y + (y * m.height) / h;
    if (py < top || py > bottom || y > hem) continue;
    const t = (py - g.shoulder.y) / g.height;
    const axis = g.at(t).x + (g.centerOffset ?? 0) * g.span;
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (m.data[i] !== 4) continue;
      if (image.data[4 * i + 3] === 255) {
        // Overlap by one texel under the opaque edge. Otherwise two
        // filtered partial coverages leave a hairline of the camera.
        if (
          image.data[4 * (i - w) + 3] !== 255 ||
          image.data[4 * (i + w) + 3] !== 255 ||
          image.data[4 * (i + 1) + 3] !== 255 ||
          image.data[4 * (i - 1) + 3] !== 255
        )
          out[i] = pixels[i];
        continue;
      }
      const px = m.x + (x * m.width) / w;
      const dx = Math.abs(px - axis) / g.span;
      if (spatial && t < -0.13 && dx < 0.102 && Math.cos(g.yaw) > 0.86)
        continue;
      if (spatial && t < -0.21 && dx < 0.32) continue;
      const nose = g.points[0];
      const mouth = g.points[9],
        mouthR = g.points[10];
      if (
        spatial &&
        t < -0.1 &&
        nose.visibility > 0.5 &&
        Math.cos(g.yaw) > -0.78 &&
        Math.hypot(
          px - (mouth.x + mouthR.x) * 0.5,
          Math.max(0, py - (mouth.y + mouthR.y) * 0.5) * 1.33,
        ) <
          g.span * (Math.cos(g.yaw) > -0.22 ? 0.244 : 0.174)
      )
        continue;
      // A loose sleeve can extend past the elbow in projection. Bound
      // any extra edge coverage by the arm, not by the width of the torso.
      if (dx > 1.27 || (t > 0.8 && dx > 0.71)) continue;
      let cuff = false;
      if (spatial && t > 0.16 && t < 0.74 && dx > 0.47) {
        const p = { x: m.x + (x * m.width) / w, y: py };
        for (let j = 11; j <= 12; j++) {
          const elbow = g.points[j + 2];
          if (
            elbow.visibility > 0.48 &&
            segmentDistance(p, g.points[j], elbow) < g.span * 0.39 &&
            distance(p, elbow) < g.span * 0.49
          )
            cuff = true;
        }
      }
      if (dx > 1.01 && !cuff) continue;
      // Do not extend a cuff across an exposed forearm. The semantic
      // model may miss it when dark skin is in the sleeve shadow.
      if (spatial && m.camera && t > 0.35 && dx > 0.32) {
        const c = m.camera,
          k = 4 * i;
        const skin =
          c[k] - c[k + 2] > 22 && c[k] - c[k + 1] > 10 && c[k + 1] > 38;
        if (
          skin &&
          [11, 12].some(
            (j) =>
              g.points[j + 2].visibility > 0.5 &&
              segmentDistance(
                { x: px, y: py },
                g.points[j + 2],
                g.points[j + 4],
              ) <
                g.span * 0.185,
          )
        )
          continue;
      }
      // Never paint a strip of background over the old shirt. The
      // segmenter's boundary is approximate and would leave a dark outline.
      // Keep ambiguous surplus cloth connected to the nearest knit instead.
      const limit =
        t > 0.59 && dx > 0.57
          ? 0.89 + turn * 0.08
          : t > 0.83
            ? 0.78 + turn * 0.22
            : 1;
      const max = Math.min(
        cuff ? Math.max(reach * limit, pix * 0.34) : reach * limit,
        y,
        h - y - 1,
      );
      find: for (let step = 1; step <= max; step++) {
        for (const hop of hops) {
          const index = i + hop * step;
          if (Math.abs((index % w) - x) > step) continue;
          if (image.data[index * 4 + 3] > 248) {
            // On a light kit do not extrapolate the red crest across a
            // profile seam. A red away kit has its own base pigment.
            const tint = image.data[4 * index] - image.data[4 * index + 1];
            const print =
              lightKit && (step > 1 || t >= -0.035 || dx > 0.28) && tint > 16;
            if (print && samples < 8 && tint > 90) continue;
            out[i] = pixels[index];
            if (samples >= 8) {
              const shade = clamp(
                (neutral[1] - image.data[4 * index + 1] - 18) / 55,
                0,
                1,
              );
              const blend = print
                ? 1
                : clamp((step - 1) / Math.max(3, 0.07 * pix), 0, 1) *
                  (0.37 + 0.53 * shade);
              for (let c = 0; c < 3; c++) {
                const v = image.data[4 * index + c];
                filled.data[i * 4 + c] = v + (neutral[c] - v) * blend;
              }
            }
            // Taper the boundary using coverage of the local silhouette.
            let border = 0;
            for (const hop of hops) if (m.data[i + hop] !== 4) border++;
            filled.data[i * 4 + 3] = Math.round(
              255 *
                Math.min(1, (max + 1 - step) / Math.max(2, pix * 0.03)) *
                (1 - 0.008 * border),
            );
            break find;
          }
        }
      }
    }
  }
  if (spatial && m.camera) {
    // A resampled boundary can contain the dark colour of the old shirt
    // mixed into a light wall. Repair a single transition pixel, only
    // where the outward normal reaches two confirmed background samples.
    if (lightKit && camera) {
      const rgb = m.camera;
      for (let y = 2; y < h - 2; y++) {
        const py = m.y + ((y + 0.5) * m.height) / h;
        if (py < top || py > g.shoulder.y + g.height * 0.65) continue;
        const axis = g.at((py - g.shoulder.y) / g.height).x;
        for (let x = 2; x < w - 2; x++) {
          const i = y * w + x;
          if (m.data[i] !== 0 && m.data[i] !== BACKDROP) continue;
          const px = m.x + ((x + 0.5) * m.width) / w;
          if (Math.abs(px - axis) < g.span * 0.33) continue;
          const dir = px < axis ? -1 : 1;
          const j = i - dir,
            k = i + dir;
          if (
            m.data[j] !== 4 ||
            m.data[k] !== BACKDROP ||
            m.data[k + dir] !== BACKDROP
          )
            continue;
          const a = rgb[j * 4 + 1],
            b = rgb[i * 4 + 1],
            c = rgb[k * 4 + 1];
          if (
            c - a < 46 ||
            c - b < 12 ||
            Math.abs(c - rgb[(k + dir) * 4 + 1]) > 20
          )
            continue;
          if (filled.data[j * 4 + 3] < 170 && image.data[j * 4 + 3] < 200)
            continue;
          out[i] = camera[k];
          filled.data[i * 4 + 3] = 185;
        }
      }
    }
    const shade = patch.createImageData(w, h);
    foldShade(
      m.camera,
      m.data,
      w,
      h,
      Math.max(4, Math.round(pix * 0.096)),
      shade.data,
      {
        start: ((g.at(0.61).y - m.y) * h) / m.height,
        end: ((g.at(0.86).y - m.y) * h) / m.height,
      },
    );
    patch.putImageData(shade, 0, 0);
    const target = fabric.getContext("2d")!;
    target.save();
    target.globalCompositeOperation = "source-atop";
    target.drawImage(patch.canvas, m.x, m.y, m.width, m.height);
    target.restore();
  }
  // Smooth the colour of the supplementary knit only. Preserve its
  // alpha and never smear camera pixels, badges or actual texture.
  if (spatial) {
    for (let pass = 0; pass < 2; pass++) {
      const delta = pass ? w : 1;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x,
            k = i * 4;
          if (!out[i] || m.data[i] !== 4) continue;
          const a = i - delta,
            b = i + delta;
          const left = out[a] || pixels[a],
            right = out[b] || pixels[b];
          if (left >>> 24 < 220 || right >>> 24 < 220) continue;
          const l = out[a] ? filled.data : image.data,
            r = out[b] ? filled.data : image.data;
          if (Math.abs(l[a * 4 + 1] - r[b * 4 + 1]) > 48) continue;
          for (let c = 0; c < 3; c++)
            filled.data[k + c] =
              (l[a * 4 + c] + 2 * filled.data[k + c] + r[b * 4 + c]) / 4;
        }
    }
  }
  if (longSleeve && spatial && m.camera)
    for (let y = 1; y < h - 1; y++) {
      const t = (m.y + ((y + 0.5) * m.height) / h - g.shoulder.y) / g.height;
      if (t < 0.06 || t > 0.71) continue;
      trimCuff(
        m.data,
        m.camera,
        pixels,
        out,
        w,
        y,
        ((g.at(t).x - m.x) * w) / m.width,
        pix,
        BACKDROP,
      );
    }
  patch.putImageData(filled, 0, 0);
}
