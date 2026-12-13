import type { Product } from "./lib";
import type { Adjustment } from "./pose";
import type { Mask, Scan } from "./scan";
import { ambient } from "./removal";
import { chest, createDrape, type Knot } from "./scarfPhysics";

const clamp = (x: number, min = 0, max = 1) => Math.max(min, Math.min(x, max));
const width = 168,
  height = 900;
// The catalogue cutout is a single fringed end, with only "POLS…" of the
// word visible. Straighten the edges, preserve the fringe and knit, then
// reconstruct the full inscription along each hanging end.
function texture(img: HTMLImageElement) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  for (let y = 0; y < 800; y++) {
    const row = y < 400 ? 800 - y : y;
    const t = row / 800;
    const left = 28 + t * 6 + 5 * Math.sin(Math.PI * t);
    const right = 238 + 25 * t * t;
    c.drawImage(
      img,
      left,
      Math.min(790, row),
      right - left,
      1,
      7,
      y,
      width - 14,
      1,
    );
  }
  c.drawImage(img, 0, 800, 300, 100, -13, 800, width + 26, 100);
  c.save();
  c.translate(width / 2, 399);
  c.rotate(-Math.PI / 2);
  c.font = "bold 119px Georgia, serif";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.scale(555 / c.measureText("POLSKA").width, 1);
  c.strokeStyle = "#df1032";
  c.lineWidth = 4;
  c.strokeText("POLSKA", 0, 6);
  c.restore();
  // Prefilter once before minification to suppress sparkling on lettering.
  c.globalCompositeOperation = "copy";
  c.filter = "blur(1.25px)";
  c.drawImage(canvas, 0, 0);
  return c.getImageData(0, 0, width, height).data;
}

type Vertex = Knot & { u: number; v: number; light: number; alpha: number };
// Small CPU depth buffer shared by the two ends and the nape. Render only
// the scarf bounds at ~2x stand resolution, without another WebGL context.
function raster() {
  const surface = document.createElement("canvas");
  const ctx = surface.getContext("2d")!;
  let pixels: ImageData;
  let depth: Float32Array;
  let atlas: Uint8ClampedArray;
  let warm = 0;
  function begin(w: number, h: number, map: Uint8ClampedArray, tone: number) {
    if (w !== surface.width || h !== surface.height || !pixels) {
      surface.width = w;
      surface.height = h;
      pixels = ctx.createImageData(w, h);
      depth = new Float32Array(w * h);
    }
    atlas = map;
    warm = tone;
    depth.fill(-Infinity);
    pixels.data.fill(0);
  }
  function triangle(a: Vertex, b: Vertex, c: Vertex) {
    const w = surface.width,
      h = surface.height;
    const bx = b.x - a.x,
      by = b.y - a.y,
      cx = c.x - a.x,
      cy = c.y - a.y;
    const det = bx * cy - cx * by;
    if (Math.abs(det) < 0.01) return;
    const x0 = Math.max(0, Math.ceil(Math.min(a.x, b.x, c.x))),
      x1 = Math.min(w - 1, Math.floor(Math.max(a.x, b.x, c.x)));
    const y0 = Math.max(0, Math.ceil(Math.min(a.y, b.y, c.y))),
      y1 = Math.min(h - 1, Math.floor(Math.max(a.y, b.y, c.y)));
    const du = cy / det,
      dv = -by / det,
      out = pixels.data;
    for (let y = y0; y <= y1; y++) {
      let i = (x0 - a.x) * du - ((y - a.y) * cx) / det,
        j = (x0 - a.x) * dv + ((y - a.y) * bx) / det;
      for (let x = x0; x <= x1; x++, i += du, j += dv) {
        const k = 1 - i - j;
        if (i < -0.00001 || j < -0.00001 || k < -0.00001) continue;
        const z = k * a.z + i * b.z + j * c.z;
        const pixel = y * w + x;
        if (z <= depth[pixel]) continue;
        const u = (k * a.u + i * b.u + j * c.u + 0.5) | 0,
          v = (k * a.v + i * b.v + j * c.v + 0.5) | 0;
        const src = (v * width + u) * 4;
        const alpha =
          atlas[src + 3] * (k * a.alpha + i * b.alpha + j * c.alpha);
        if (alpha < 1) continue;
        const light = k * a.light + i * b.light + j * c.light;
        const o = pixel * 4;
        out[o] = atlas[src] * light * (1 + warm);
        out[o + 1] = atlas[src + 1] * light;
        out[o + 2] = atlas[src + 2] * light * (1 - warm);
        out[o + 3] = alpha;
        depth[pixel] = z;
      }
    }
  }
  function strip(
    rows: number,
    point: (u: number, t: number, i: number) => Vertex,
  ) {
    let prev: Vertex[] = [];
    for (let i = 0; i <= rows; i++) {
      const row: Vertex[] = [];
      for (let j = 0; j <= 12; j++) {
        const v = point(j / 12, i / rows, i);
        row.push(v);
        if (i && j) {
          triangle(prev[j - 1], prev[j], v);
          triangle(prev[j - 1], row[j - 1], v);
        }
      }
      prev = row;
    }
  }
  function finish() {
    ctx.putImageData(pixels, 0, 0);
    return surface;
  }
  return { begin, strip, finish };
}

// Limit the projected centreline, not individual texels. This keeps the
// stripe continuous when an arm temporarily changes the visible outline.
function profileLimit(
  m: Mask | undefined,
  x: number,
  y: number,
  span: number,
  lean: number,
  sign: number,
  length: number,
) {
  if (!m) return;
  const samples = Array.from({ length: 10 }, (_, i) => {
    const level = length * (0.035 + 0.085 * i);
    const row = Math.floor(((y + level * span - m.y) * m.h) / m.height);
    if (row < 0 || row >= m.h) return;
    let end = 0;
    for (let j = 1; j <= 34; j++) {
      const col = Math.floor(
        ((x + span * (level * lean + sign * j * 0.025) - m.x) * m.w) / m.width,
      );
      if (col < 0 || col >= m.w) break;
      const c = m.data[row * m.w + col];
      if (c === 4 || c === 5) end = j;
      else if (j - end > 3 && end >= 4) break;
    }
    if (end >= 5) return end * 0.025;
  });
  const profile = samples.map((_, i) => {
    const band = samples
      .slice(Math.max(0, i - 2), i + 3)
      .filter((v): v is number => v !== undefined)
      .sort((a, b) => a - b);
    return band.length >= 2 ? band[band.length >> 1] : 0.74;
  });
  return (level: number) => {
    const f = clamp((level / length - 0.035) / 0.085, 0, 8.999),
      a = Math.floor(f);
    return profile[a] + (profile[a + 1] - profile[a]) * (f - a);
  };
}
export function createScarf() {
  const cloth = createDrape();
  let image: HTMLImageElement | undefined;
  let source = "",
    map: Uint8ClampedArray | undefined;
  let buffer: ReturnType<typeof raster> | undefined;
  let exposure = 0.91,
    warmth = 0;
  let meter: Scan["mask"];
  let previous: { x: number; y: number; time: number } | undefined;
  function reset() {
    cloth.reset();
    exposure = 0.91;
    warmth = 0;
    meter = undefined;
    previous = undefined;
  }
  function draw(
    ctx: CanvasRenderingContext2D,
    p: Product,
    g: Scan,
    fit: Adjustment,
    now?: number,
  ) {
    if (!image || source !== p.tryOnImage) {
      reset();
      map = undefined;
      image = new Image();
      source = p.tryOnImage;
      image.src = source;
    }
    if (!image.naturalWidth) return false;
    map ??= texture(image);
    buffer ??= raster();
    const mask = g.mask?.camera ? g.mask : g.contour;
    if (mask?.camera && meter !== mask) {
      const light = ambient(mask.data, mask.camera);
      if (light) {
        const rate = now === undefined || !meter ? 1 : 0.36;
        exposure += (Math.pow(light.exposure, 1 / 2.4) - exposure) * rate;
        warmth += (light.warmth - warmth) * rate;
        meter = mask;
      }
    }

    const span = g.span,
      ratio = g.height / span;
    const size = clamp(fit.scale, 0.8, 1.22);
    const lean = (g.hip.x - g.shoulder.x) / g.height;
    const depth = 0.315 * (g.depthScale ?? 1);
    const ends = cloth.update(
      { x: g.shoulder.x, y: g.shoulder.y, span, yaw: g.yaw, lean, depth, size },
      now,
    );
    const scale = clamp(Math.round(span / 16) * 32, 192, 448);
    const w = Math.ceil(1.76 * scale),
      h = Math.ceil((0.72 + 1.68 * size) * scale);
    buffer.begin(w, h, map, warmth);
    const cos = Math.cos(g.yaw),
      sin = Math.sin(g.yaw);
    const skew = Math.sin(g.angle);
    const startX = g.shoulder.x + (g.centerOffset ?? 0) * span;
    const startY =
      g.shoulder.y + (fit.shift - (g.shoulderLift ?? 0) * 0.2) * g.height;
    const sideBlend = clamp((0.81 - Math.abs(cos)) / 0.4);
    const edge = sideBlend
      ? profileLimit(
          mask,
          startX,
          startY,
          span,
          lean * 0.71,
          Math.sign(sin),
          ratio,
        )
      : undefined;
    const neckDepth = Math.min(0.29, 0.215 + 0.33 * (depth - 0.315));
    function project(
      x: number,
      y: number,
      z: number,
      u: number,
      v: number,
      light: number,
      alpha: number,
      correction = 0,
    ) {
      const yaw = g.yaw + g.twist * clamp(y / ratio) * 0.57;
      const sx = x * Math.cos(yaw) + z * Math.sin(yaw) + correction;
      return {
        x: w / 2 + scale * sx,
        y: scale * (0.54 + y + sx * skew * (1 - clamp(y / ratio))),
        z: z * Math.cos(yaw) - x * Math.sin(yaw),
        u: u * (width - 1),
        v: v * (height - 1),
        light: light * exposure,
        alpha,
      };
    }
    const root = (u: number) => (u - 0.5) * size * 0.174;
    const top = (u: number) =>
      -0.295 + 0.015 * Math.sin(u * 5) + 0.149 * u - (g.napeRise ?? 0) * ratio;
    const fold = (u: number, t: number) =>
      0.91 +
      0.07 * Math.sin(10 * u + 3 * t) +
      0.06 * Math.sin(19 * u - 4 * t) -
      0.1 * Math.cos(2 * Math.PI * u);
    // The scarf folds from vertical at the back of the neck to nearly
    // horizontal on each shoulder. Hide its far side behind the neck.
    buffer.strip(28, (u, t) => {
      const a = (t - 0.5) * Math.PI,
        nx = Math.sin(a),
        nz = -Math.cos(a);
      const r = root(u),
        facing = -nx * sin + nz * cos;
      return project(
        nx * (0.258 + r),
        top(u) + 0.054 * u * -nz,
        0.08 + nz * (0.34 + r * 0.9),
        u,
        0.012 + 0.088 * t,
        fold(u, 0) * (0.87 + 0.16 * facing),
        clamp((facing + 0.12) / 0.27),
      );
    });
    for (const { nodes, side } of ends) {
      // The visible part of a curved chest contracts continuously through
      // profile, and the more distant end disappears behind the torso.
      const facing = cos - side * 0.34 * sin;
      const opacity = clamp((facing + 0.06) / 0.3) * clamp((cos + 0.21) / 0.2);
      const shoulderAlpha = clamp((cos - side * sin + 0.15) / 0.4);
      if (opacity === 0 && shoulderAlpha === 0) continue;
      const bends = nodes.map((n, i) => {
        const lift = n.z - chest(n.x, depth);
        const radial =
          depth - (depth - neckDepth) * Math.max(0, 1 - i / 5) ** 2;
        const yaw = g.yaw + g.twist * clamp(n.y / ratio) * 0.57;
        const projected =
          n.x * Math.cos(yaw) + (chest(n.x, radial) + lift) * Math.sin(yaw);
        const slack = (0.1 * i) / (nodes.length - 1) - 0.022;
        const correction = edge
          ? -Math.sign(sin) *
            sideBlend *
            clamp(Math.sign(sin) * projected - edge(n.y) - slack, 0, 0.37)
          : 0;
        return { radial, correction, lift };
      });
      buffer.strip(nodes.length + 3, (u, t, i) => {
        const tex = side === 1 ? u : 1 - u;
        if (i < 4) {
          const a = i / 4;
          const x = 0.258 + root(u) * (1 + 0.5 * a * a);
          return project(
            side * x,
            top(u) * (1 - a * a) - 0.04 * a * a,
            0.08 +
              (chest(x, neckDepth) + 0.016 - 0.08) *
                Math.sin((a * Math.PI) / 2),
            tex,
            t * 0.6,
            fold(u, 0) * (0.83 + 0.12 * Math.sin(a * Math.PI)),
            shoulderAlpha + (opacity - shoulderAlpha) * a,
            bends[0].correction * a,
          );
        }
        i -= 4;
        const n = nodes[i];
        const offset = (u - 0.5) * side * size * (0.21 + 0.116 * Math.sqrt(t));
        const x = n.x + offset;
        const { radial, correction, lift } = bends[i];
        const wave =
          0.012 * Math.sin(10 * u + 4 * t + side) +
          0.006 * Math.sin(19 * u - 3 * t);
        const z = chest(x, radial) + lift + wave;
        const next = nodes[Math.min(i + 2, nodes.length - 1)],
          prev = nodes[Math.max(0, i - 2)];
        const drape = clamp(
          (next.x - prev.x) / (next.y - prev.y || 1),
          -0.7,
          0.7,
        );
        const y = n.y - offset * drape + 0.016 * Math.sin(u * 3 + side) * t;
        const lighting =
          fold(u, t) *
            (0.88 + 0.12 * clamp(facing)) *
            (0.82 + 0.18 * clamp(t * 5)) +
          0.038 * Math.sin(27 * t + 6 * u + side);
        return project(
          x,
          y,
          z,
          tex,
          0.095 + (0.905 * i) / (nodes.length - 1),
          lighting,
          opacity,
          correction,
        );
      });
    }
    const surface = buffer.finish();
    ctx.save();
    if (now !== undefined && previous) {
      const dt = now - previous.time;
      const travel = Math.hypot(startX - previous.x, startY - previous.y);
      if (dt > 0 && dt < 175 && travel < span * 0.65) {
        const blur = clamp((2.5 * travel) / dt - 0.5, 0, 2.25);
        if (blur > 0.5) ctx.filter = "blur(" + blur.toFixed(1) + "px)";
      }
    }
    previous =
      now === undefined ? undefined : { x: startX, y: startY, time: now };
    ctx.transform(1, 0, 0, 1, startX, startY);
    ctx.scale(span / scale, span / scale);
    ctx.transform(1, 0, lean * 0.71, 1, 0, 0);
    ctx.imageSmoothingQuality = "high";
    ctx.shadowColor = "rgba(25,11,14,.32)";
    ctx.shadowBlur = span * 0.034;
    ctx.shadowOffsetY = span * 0.021;
    ctx.drawImage(surface, -w / 2, -0.54 * scale);
    ctx.restore();
    return true;
  }
  return { draw, reset };
}
