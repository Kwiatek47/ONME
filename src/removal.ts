// The segmenter reports clothing, skin, hair and background. Motion between
// samples can leave parts of a dark cuff unclassified. Grow only into those
// holes, testing both the adjacent colour and the original seed. Never
// propagate through hair, a hand, the neck, or confirmed outside pixels.
export function completeFabric(
  labels: Uint8Array,
  rgb: Uint8ClampedArray,
  w: number,
  h: number,
  span: number,
) {
  const size = w * h;
  const maxSteps = Math.max(2, Math.min(20, Math.round(0.116 * span)));
  const queue = new Int32Array(size),
    source = new Int32Array(size);
  let count = 0;
  for (let i = w + 1; i < size - w - 1; i++) {
    if (labels[i] !== 4) continue;
    const a = labels[i - w],
      b = labels[i + w],
      c = labels[i - 1],
      d = labels[i + 1];
    if (a && b && c && d) continue;
    if (+(a === 4) + +(b === 4) + +(c === 4) + +(d === 4) >= 2) {
      queue[count++] = i;
      source[i] = i;
    }
  }
  function visit(i: number, j: number) {
    if (labels[j] !== 0) return;
    const k = 4 * j,
      a = 4 * i,
      b = 4 * source[i];
    const dr = rgb[k] - rgb[b],
      dg = rgb[k + 1] - rgb[b + 1],
      db = rgb[k + 2] - rgb[b + 2];
    // Tolerate an illumination ramp, but not a change of pigment.
    if (
      Math.abs(dr - dg) > 12 ||
      Math.abs(dg - db) > 12 ||
      Math.abs(dr - db) > 18 ||
      Math.abs(dg) > 47 ||
      Math.abs(rgb[k + 1] - rgb[a + 1]) > 25
    )
      return;
    labels[j] = 4;
    source[j] = source[i];
    queue[count++] = j;
  }
  let read = 0;
  for (let s = 0; read < count && s < maxSteps; s++) {
    const end = count;
    while (read < end) {
      const i = queue[read++];
      if (i % w) visit(i, i - 1);
      if (i % w < w - 1) visit(i, i + 1);
      if (i >= w) visit(i, i - w);
      if (i + w < size) visit(i, i + w);
    }
  }
}

// Repair only the surplus silhouette outside the 3D garment. Borrow a
// short run of uniform, connected background along the outward normal.
// If there is a real arm or a scene edge there, leave it to the cloth pass.
export function exterior(
  i: number,
  direction: number,
  w: number,
  radius: number,
  data: Uint8Array,
  guide: Uint8ClampedArray,
) {
  const edge = direction < 0 ? i % w : w - 1 - (i % w);
  const last = i + direction * Math.min(edge - 3, radius);
  for (let j = i + direction; (j - last) * direction <= 0; j += direction) {
    if (data[j] === 4) continue;
    // Allow at most two mixed-colour pixels right at the silhouette.
    if (
      data[j] === 0 &&
      (data[j + direction] === 6 ||
        (data[j + direction] === 0 && data[j + 2 * direction] === 6))
    )
      continue;
    if (
      data[j] !== 6 ||
      data[j + direction] !== 6 ||
      data[j + direction * 2] !== 6 ||
      data[j + direction * 3] !== 6
    )
      return -1;
    const ref = j + 2 * direction;
    for (let c = 0; c < 3; c++) {
      if (
        Math.abs(
          guide[4 * (j + direction) + c] - guide[4 * (ref + direction) + c],
        ) > 13
      )
        return -1;
    }
    return ref;
  }
  return -1;
}

// Use a robust upper percentile of near-neutral background samples.
// A black or red shirt has no influence on the light meter.
export function ambient(data: Uint8Array, rgb: Uint8ClampedArray) {
  const buckets = new Uint32Array(64);
  let total = 0,
    warmth = 0;
  for (let i = 0; i < data.length; i += 5) {
    if (data[i] !== 6) continue;
    const j = i * 4,
      r = rgb[j],
      g = rgb[j + 1],
      b = rgb[j + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 38 || g < 28) continue;
    total++;
    buckets[(r + 2 * g + b) >> 4]++;
    warmth += r - b;
  }
  if (total < 80) return;
  let rank = total * 0.76,
    k = 0;
  while (k < 63 && (rank -= buckets[k]) > 0) k++;
  // Camera samples are display-encoded. Three.js multiplies light in
  // linear space. A linear ramp in encoded brightness made a white kit
  // look self-lit in dark footage. Keep the daylight response unchanged.
  const level = (k * 4 + 2) / 255;
  const white = 0.84;
  const exposure =
    level >= white
      ? level
      : Math.max(
          0.115,
          white * Math.pow((level + 0.055) / (white + 0.055), 2.4),
        );
  return {
    exposure,
    warmth: Math.min(0.08, Math.max(-0.08, warmth / (total * 228))),
  };
}

// A watch can be classified as the same material as the shirt. Look along
// the direction of a visible forearm for a short, contrasting band with
// skin on both sides. Require agreement across the width of the wrist
// before restoring the original pixels. All coordinates are in mask space.
export function wristBand(
  labels: Uint8Array,
  guide: Uint8ClampedArray,
  alpha: Uint8ClampedArray,
  w: number,
  h: number,
  span: number,
  x: number,
  y: number,
  dx: number,
  dy: number,
) {
  const dist = Math.hypot(dx, dy);
  if (dist < 0.21 * span || span < 20) return;
  const u = dx / dist,
    v = dy / dist;
  const at = (s: number, t: number) => {
    const i = Math.round(x + s * u - t * v),
      j = Math.round(y + s * v + t * u);
    return i < 0 || j < 0 || i >= w || j >= h ? -1 : j * w + i;
  };
  const extent = Math.ceil(0.255 * span);
  const hits: { mid: number; half: number; high: number }[] = [];
  for (let c = -2; c <= 2; c++) {
    const t = c * span * 0.029;
    let last = -Infinity;
    for (let s = -extent; s <= extent; s++) {
      const i = at(s, t);
      if (labels[i] !== 2) continue;
      const gap = s - last - 1;
      if (
        gap >= Math.max(2, span * 0.036) &&
        gap <= span * 0.23 &&
        Math.abs((s + last) / 2) < span * 0.137
      ) {
        const cap = Math.min(guide[4 * i + 1], guide[4 * at(last, t) + 1]) - 25;
        let dark = 0;
        for (let k = last + 1; k < s; k++) {
          const a = at(k, t);
          if (labels[a] !== 6 && guide[4 * a + 1] < cap) dark++;
        }
        if (dark >= 0.58 * gap) {
          hits.push({ mid: (s + last) / 2, half: gap / 2, high: cap });
          break;
        }
      }
      last = s;
    }
  }
  if (hits.length < 2) return;
  hits.sort((a, b) => a.mid - b.mid);
  const center = hits[hits.length >> 1];
  if (
    hits.filter((p) => Math.abs(p.mid - center.mid) < span * 0.054).length < 2
  )
    return;
  const width = span * 0.14;
  const radius = Math.min(span * 0.125, center.half + span * 0.047);
  for (
    let gy = Math.max(0, Math.floor(y - extent));
    gy < Math.min(h, y + extent);
    gy++
  ) {
    for (
      let gx = Math.max(0, Math.floor(x - extent));
      gx < Math.min(w, x + extent);
      gx++
    ) {
      const s = (gx - x) * u + (gy - y) * v - center.mid,
        t = (gy - y) * u - (gx - x) * v;
      const i = gy * w + gx;
      if (
        Math.abs(t) > width ||
        Math.abs(s) > radius ||
        labels[i] === 6 ||
        guide[4 * i + 1] > center.high + 16
      )
        continue;
      alpha[4 * i + 3] = 255;
    }
  }
}

// On a long sleeve only, repair a short, exposed strip of a wider T-shirt.
// Walk outwards from the last projected texel. Never cross an arm, an
// unclassified gap, or sample textured scenery as a flat background.
export function trimCuff(
  labels: Uint8Array,
  rgb: Uint8ClampedArray,
  layer: Uint32Array,
  patch: Uint32Array,
  w: number,
  row: number,
  center: number,
  span: number,
  background: number,
) {
  const start = row * w;
  for (const d of [-1, 1]) {
    const boundary = d === 1 ? w - 1 : 0;
    let x = boundary;
    while ((x - center) * d > span * 0.4 && layer[start + x] >>> 24 < 64)
      x -= d;
    if ((x - center) * d <= span * 0.4) continue;
    const edge = x;
    x += d;
    while (x > 0 && x < w - 1 && labels[start + x] === 4) x += d;
    const overhang = (x - edge) * d - 1;
    if (overhang < 2 || overhang > span * 0.32 || Math.abs(x - boundary) < 4)
      continue;
    // The first two outer samples may contain both wall and fabric.
    // Probe farther out and compare with the interior of the old cuff.
    const lastProbe = Math.min(7, Math.abs(x - boundary));
    const sample = start + x + Math.min(lastProbe, 5) * d;
    if (
      [0, 1, 2].some((k) => {
        const c = labels[start + x + k * d];
        return c !== 0 && c !== background;
      })
    )
      continue;
    if (rgb[4 * sample + 1] - rgb[4 * (start + edge + 2 * d) + 1] < 35)
      continue;
    let safe = true;
    for (let k = Math.min(3, lastProbe - 2); k <= lastProbe; k++) {
      const j = start + x + k * d;
      if (labels[j] !== background && labels[j] !== 0) safe = false;
      for (let c = 0; c < 3; c++) {
        const v = rgb[sample * 4 + c];
        for (const i of [j, j - w, j + w])
          if (Math.abs(rgb[4 * i + c] - v) > 14) safe = false;
      }
    }
    if (!safe) continue;
    const color = new DataView(
      rgb.buffer,
      rgb.byteOffset + sample * 4,
      4,
    ).getUint32(0, true);
    for (let k = 2; k <= overhang + 2; k++) {
      const i = start + edge + k * d;
      patch[i] = color;
      // The short sleeve hem may run nearly horizontally. Repair its
      // mixed boundary up to two pixels below on that same flat wall.
      if (row + 4 >= labels.length / w) continue;
      for (let dy = 1; dy <= 2; dy++) {
        const j = i + w * dy;
        if (layer[j] >>> 24 || ![0, 4, background].includes(labels[j])) break;
        const below = i + w * 4;
        if (
          (labels[below] === background || labels[below] === 0) &&
          Math.max(
            ...[0, 1, 2].map((c) =>
              Math.abs(rgb[below * 4 + c] - rgb[sample * 4 + c]),
            ),
          ) < 14
        )
          patch[j] = color;
      }
    }
  }
}
