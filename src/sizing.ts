import type { Product } from "./lib";
import type { Scan, Mask, Landmarks } from "./scan";

// Body circumference in cm. These are size-chart intervals, not garment widths.
export const charts = {
  nikeMen: {
    sizes: ["XS", "S", "M", "L", "XL", "XXL", "XXXL"],
    bounds: [80, 88, 96, 104, 112, 124, 136, 148],
    waist: [65, 73, 81, 89, 97, 109, 121, 133],
  },
  nikeWomen: {
    sizes: ["XS", "S", "M", "L", "XL"],
    bounds: [76, 83, 90, 97, 104, 114],
    waist: [60, 67, 74, 81, 88, 98],
  },
};
export function recommend(p: Product, cm: number) {
  if (!p.sizeChart) return [];
  const { bounds, sizes } = charts[p.sizeChart];
  if (cm < bounds[0] || cm > bounds.at(-1)!) return [];
  return sizes.filter(
    (s, i) =>
      p.availableSizes.includes(s) &&
      cm >= bounds[i] - 1.5 &&
      cm <= bounds[i + 1] + 1.5,
  );
}
// These numbers stay inside the current kiosk session. Missing values
// are deliberately different from a default or an average person.
export type Measurements = Partial<
  Record<"chest" | "waist" | "height" | "shoulders", number>
>;
export function advice(p: Product, m: Measurements) {
  if (!p.sizeChart) return { sizes: [], conflict: false, outside: false };
  const chart = charts[p.sizeChart];
  function match(axis: "bounds" | "waist", cm?: number) {
    if (cm === undefined) return [];
    const range = chart[axis];
    return chart.sizes.filter(
      (s, i) =>
        p.availableSizes.includes(s) && cm >= range[i] && cm <= range[i + 1],
    );
  }
  const chest = match("bounds", m.chest);
  const waist = match("waist", m.waist);
  const both = chest.filter((s) => waist.includes(s));
  // Nike recommends basing a top size on chest if the ranges disagree.
  const sizes = m.chest !== undefined ? (both.length ? both : chest) : waist;
  return {
    sizes,
    conflict: Boolean(chest.length && m.waist !== undefined && !both.length),
    outside: !sizes.length && (m.chest !== undefined || m.waist !== undefined),
  };
}

// Flat measurements of the finished garment, cm. A verified SKU/size
// takes precedence. The estimates below describe demo patterns only.
export function garmentDimensions(p: Product, size: string) {
  const cut = p.garmentCm?.[size];
  const valid = (n: number | undefined) =>
    typeof n === "number" && Number.isFinite(n) && n >= 15 && n <= 130;
  if (cut && valid(cut.chestFlat) && valid(cut.length))
    return {
      estimated: false,
      chestFlat: cut.chestFlat,
      length: cut.length,
      hemFlat: valid(cut.hemFlat) ? cut.hemFlat! : cut.chestFlat,
      shoulders: valid(cut.shoulders) ? cut.shoulders : undefined,
    };
  if (!p.model3D || !p.availableSizes.includes(size)) return;
  const chart = p.sizeChart ? charts[p.sizeChart] : charts.nikeMen;
  const i = chart.sizes.indexOf(size);
  if (i < 0) return;
  const mid = (chart.bounds[i] + chart.bounds[i + 1]) / 2;
  // Grading assumptions, not a pattern supplied by Nike. See FITTING.md.
  const [ease, baseLength, hem] =
    p.fitProfile === "relaxed"
      ? [18, 71, 0.87]
      : p.fitProfile === "athletic"
        ? [5, 73, 1.02]
        : p.fitProfile === "tapered"
          ? [9, 65, 1.04]
          : !p.sizeChart
            ? [12, 71, 1]
            : [10, 72, 1.02];
  const chestFlat = Math.round(mid + ease) / 2;
  return {
    estimated: true,
    chestFlat,
    length: baseLength + (i - 2) * 2,
    hemFlat: Math.round(chestFlat * hem * 2) / 2,
    shoulders: undefined,
  };
}

// Circumferential ease at chest level. Does not predict fabric tension.
export function chestEase(p: Product, chest?: number) {
  if (!p.sizeChart || !chest || !Number.isFinite(chest)) return [];
  const { sizes } = advice(p, { chest });
  if (!sizes.length) return [];
  const available = charts[p.sizeChart].sizes.filter((s) =>
    p.availableSizes.includes(s),
  );
  const first = available.indexOf(sizes[0]);
  const start = Math.max(0, Math.min(first - 1, available.length - 3));
  return available.slice(start, start + 3).flatMap((size) => {
    const cut = garmentDimensions(p, size);
    if (!cut) return [];
    return [
      {
        size,
        cm: Math.round((cut.chestFlat * 2 - chest) * 10) / 10,
        estimated: cut.estimated,
      },
    ];
  });
}

export function tailoredShape(
  p: Product,
  size: string,
  m: Measurements,
  widths: number[][],
) {
  const limit = (v: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));
  const width = (level: number) => widths[0][level] + widths[1][level];
  const chart = p.sizeChart ? charts[p.sizeChart] : null;
  const i = chart?.sizes.indexOf(size) ?? -1;
  const step = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"].indexOf(size) - 2;
  // Size relative to the measured body. Don't treat chart values as
  // a manufacturer's pattern or the circumference of the finished garment.
  const board = m.chest !== undefined ? chart?.bounds : chart?.waist;
  const value = m.chest ?? m.waist;
  const relative =
    board && value !== undefined && i >= 0
      ? ((board[i + 1] + board[i]) * 0.5 - value) / (board[i + 1] - board[i])
      : step;
  const ease = limit(relative, -2, 4) * (p.fitProfile === "relaxed" ? 0.8 : 1);
  // Convert a circumference to the width of an elliptical cross section.
  // A measured shoulder span is a firmer scale than a height-based prior.
  const span = m.shoulders ?? (m.height !== undefined ? m.height * 0.226 : 40);
  const trust = m.shoulders !== undefined ? 0.52 : 0.32;
  const section = (
    raw: number,
    cm: number | undefined,
    depth: number,
    allowance: number,
  ) => {
    if (cm === undefined) return raw;
    const diameter = ((cm + allowance) / circumference(1, depth, 100)) * 100;
    return raw + trust * limit(diameter / span - raw, -0.22, 0.22);
  };
  const exact = garmentDimensions(p, size);
  const chest = section(width(0), m.chest, 0.68, 11);
  const waist = section(width(2), m.waist, 0.75, 17);
  const shoulder =
    m.shoulders !== undefined
      ? limit((m.shoulders - (m.height ?? 177) * 0.226) / 9)
      : 0;
  const body = {
    ChestWidth: limit((chest - 1.065) * 3.3 + ease * 0.135),
    Waist: limit((waist - 1.01) * 4.4 + ease * 0.18),
    Hem: limit(
      (width(4) - 1.085) * 4.1 + ease * 0.19 + (waist - width(2)) * 1.3,
    ),
    Shoulders: limit(shoulder * 0.48 + ease * 0.15),
    BodyLength: limit(
      ease * 0.17 +
        (m.height !== undefined ? limit((176 - m.height) / 36) * 0.56 : 0),
    ),
  };
  if (exact) {
    const ratio = (flat: number) =>
      (flat * 200) / circumference(1, 0.68, 100) / span;
    const baseWidth = p.category === "hoodie" ? 1.25 : 1.15;
    const hem = exact.hemFlat;
    const refLength =
      (m.height ?? (p.sizeChart === "nikeWomen" ? 166 : 176)) *
      (p.category === "hoodie"
        ? 0.404
        : p.sizeChart === "nikeWomen"
          ? 0.392
          : 0.408);
    const clearance =
      m.chest !== undefined
        ? limit((2 * exact.chestFlat - m.chest - 10) / 26)
        : 0;
    const pattern = {
      ChestWidth: limit((ratio(exact.chestFlat) / baseWidth - 1) / 0.14),
      Waist: limit(
        (ratio((exact.chestFlat + hem) * 0.5) / (baseWidth * 0.94) - 1) / 0.18 +
          clearance * 0.06,
      ),
      Hem: limit((ratio(hem) / baseWidth - 1) / 0.14),
      Shoulders:
        exact.shoulders !== undefined
          ? limit((exact.shoulders! / (span * 1.1) - 1) / 0.1)
          : limit(shoulder * 0.48),
      BodyLength: limit((exact.length / refLength - 1) / 0.081),
    };
    // A flat pattern is only a prior. Keep the observed body dimensions
    // and mask dominant, especially when estimating the cut.
    const influence = exact.estimated ? 0.28 : 0.65;
    for (const k of Object.keys(body) as Array<keyof typeof body>) {
      body[k] += (pattern[k] - body[k]) * influence;
    }
  }
  return body;
}

export type Step = "front" | "side" | "back";
export type Guide = { step: Step; token: number };
export type Reading = { token: number; message: string; value?: number };
export function circumference(front: number, side: number, height: number) {
  const a = (front * height) / 2,
    b = (side * height) / 2;
  return Math.round(
    Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))),
  );
}
export function angleOK(g: Landmarks, step: Step) {
  const front = Math.cos(g.yaw);
  return step === "front"
    ? front > 0.94
    : step === "back"
      ? front < -0.9
      : Math.abs(front) < 0.34;
}
// Normalise the width of the contiguous clothing at the chest by the
// measured head-to-heel distance. The browser never stores the two pictures.
export function chestRatio(g: Scan, mask: Mask, height: number) {
  const p = g.points,
    heel = Math.max(p[29].y, p[30].y, p[31].y, p[32].y);
  if (
    heel > height * 0.99 ||
    Math.max(p[29].visibility, p[30].visibility) < 0.52 ||
    p[0].y < height * 0.038
  )
    return;
  const mx = (x: number) => Math.floor(((x - mask.x) * mask.w) / mask.width);
  const my = (y: number) => Math.floor(((y - mask.y) * mask.h) / mask.height);
  const dx = mask.width / mask.w;
  let top = -1;
  for (let y = 0; y < my(g.shoulder.y); y++) {
    let hits = 0;
    for (
      let x = Math.max(0, mx(p[0].x - 0.22 * g.span));
      x < Math.min(mask.w, mx(p[0].x + 0.22 * g.span));
      x++
    ) {
      const c = mask.data[y * mask.w + x];
      if (c === 1 || c === 3 || c === 2) hits++;
    }
    if (hits >= (0.095 * g.span) / dx) {
      top = mask.y + (y * mask.height) / mask.h;
      break;
    }
  }
  if (top < 0.008 * height || heel - top < height * 0.5) return;
  const samples = [];
  for (const t of [0.29, 0.31, 0.33, 0.35, 0.37, 0.39, 0.41]) {
    const center = g.at(t);
    const row = my(center.y) * mask.w,
      x = mx(center.x);
    const cloth = (i: number) =>
      i >= 0 && i < mask.w && mask.data[row + i] === 4;
    if (!cloth(x)) continue;
    let l = x,
      r = x;
    while (cloth(l - 1)) l--;
    while (cloth(r + 1)) r++;
    let width = (r - l + 1) * dx;
    if (Math.cos(g.yaw) > 0.94) {
      // A sleeve touching the torso can be in the same clothing mask.
      // Bound the chest by the inner edges of the two upper arms.
      for (const j of [g.l, g.r]) {
        const a = p[j],
          b = p[j + 2];
        if (b.visibility < 0.5 || b.y <= a.y) continue;
        const k = Math.min(1, Math.max(0, (center.y - a.y) / (b.y - a.y)));
        const axis = a.x + (b.x - a.x) * k;
        const inner = Math.max(
          0.45 * g.span,
          Math.abs(axis - center.x) - 0.115 * g.span,
        );
        const edge = (j === g.l ? x - l : r - x) * dx;
        if (edge > inner + 0.08 * g.span) width -= edge - inner;
      }
    }
    samples.push(width / (heel - top));
  }
  if (samples.length < 4) return;
  const ratio = samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  if (ratio < 0.083 || ratio > 0.32) return;
  return ratio;
}
export function makeGuide() {
  let token = -1,
    readings: number[] = [],
    last = -Infinity;
  return (guide: Guide, g: Scan, h: number, time: number): Reading => {
    if (token !== guide.token || time - last > 1500) {
      readings = [];
      token = guide.token;
    }
    last = time;
    const result = (message: string, value?: number) => ({
      token,
      message,
      value,
    });
    const back = guide.step === "back";
    if (!angleOK(g, guide.step)) {
      readings = [];
      return result(
        back
          ? "Obróć się tyłem do kamery."
          : guide.step === "front"
            ? "Stań przodem. Odsuń ręce od tułowia."
            : "Stań bokiem i wysuń ręce przed siebie.",
      );
    }
    const v = back ? 1 : g.mask ? chestRatio(g, g.mask, h) : undefined;
    if (!v) {
      readings = [];
      return result("Pokaż całą sylwetkę od głowy do stóp.");
    }
    readings.push(v);
    if (readings.length > 3) readings.shift();
    if (
      readings.length === 3 &&
      Math.max(...readings) - Math.min(...readings) < 0.019
    )
      return result("Gotowe", readings.slice().sort((a, b) => a - b)[1]);
    return result("Pozostań chwilę w tej pozycji.");
  };
}

// The rig spans 60 cm between the shoulder joints and the pelvis. Its
// BodyLength target moves the hem by 6 cm. Fit this one dimension from
// the *calibrated* ratio, independently of the visible shirt and yaw.
export function hemFit(
  prior: number,
  product: Product,
  size: string,
  person: Measurements,
  shoulderRatio: number,
  span: number,
  focal: number,
) {
  const pattern = garmentDimensions(product, size);
  if (!pattern || !(shoulderRatio > 0 && span > 0 && focal > span))
    return prior;
  const hoodie = product.category === "hoodie";
  const nominal = hoodie ? 0.706 : 0.674;
  const shoulders =
    person.shoulders ??
    (person.height
      ? person.height * 0.226
      : product.sizeChart === "nikeWomen"
        ? 37.5
        : 40);
  // High shoulder point to joint line in the neutral Blender pose.
  const drop = (hoodie ? 0.175 : 0.16) * shoulders;
  // The visible hem sits in front of the hip plane. Remove the small
  // magnification at the front surface before solving in model space.
  const correction = 1 - Math.min(0.08, (0.28 * span) / focal);
  const target =
    (((pattern.length - drop) * shoulderRatio) / shoulders) * correction;
  const solved = (target * 0.6 - nominal) / 0.06;
  const trust = pattern.estimated ? (person.shoulders ? 0.82 : 0.72) : 0.94;
  // A noisy ratio should not collapse multiple sizes into the same
  // end stop. Keep the size-dependent pattern contribution separate.
  return prior + (Math.max(-1, Math.min(1, solved)) - prior) * trust;
}
