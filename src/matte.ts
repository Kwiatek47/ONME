// MediaPipe labels 0..5 remain unchanged. In a colour-only pass, 0 means
// "no evidence". Only colours connected to the outside can mark clear air.
export const BACKDROP = 6;
const bin = (d: Uint8ClampedArray, i: number) =>
  (d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4);

function sum(arr: Float32Array, i: number) {
  // Don't mix opposite ends of two colour channels at a bin boundary.
  return (
    arr[i] +
    0.19 *
      ((i >= 256 ? arr[i - 256] : 0) +
        (i < 3840 ? arr[i + 256] : 0) +
        ((i & 240) !== 0 ? arr[i - 16] : 0) +
        ((i & 240) !== 240 ? arr[i + 16] : 0) +
        ((i & 15) !== 0 ? arr[i - 1] : 0) +
        ((i & 15) !== 15 ? arr[i + 1] : 0))
  );
}

export function makeMatte() {
  const cloth = new Float32Array(4096),
    skin = new Float32Array(4096),
    background = new Float32Array(4096),
    other = new Float32Array(4096),
    history = new Float32Array(4096),
    shared = new Uint8Array(4096),
    score = new Uint8Array(4096);
  let queue = new Int32Array(0);
  function learn(
    d: Uint8ClampedArray,
    w: number,
    h: number,
    m: { data: Uint8Array; w: number; h: number },
  ) {
    cloth.fill(0);
    skin.fill(0);
    background.fill(0);
    other.fill(0);
    for (let y = 0; y < h; y++) {
      const row = Math.floor(((y + 0.5) * m.h) / h) * m.w;
      for (let x = 0; x < w; x++) {
        const at = row + Math.floor(((x + 0.5) * m.w) / w);
        const c = m.data[at];
        const i = bin(d, (y * w + x) * 4);
        if (c === 2 || c === 3) {
          // A moving arm casts a dark shadow. Learn exposed skin mainly
          // from its interior, avoiding mixed cloth pixels at the boundary.
          const step = Math.max(1, Math.round(m.w * 0.016));
          skin[i] +=
            m.data[at - step] === c &&
            m.data[at + step] === c &&
            m.data[at - m.w * step] === c &&
            m.data[at + m.w * step] === c
              ? 1
              : 0.1;
        } else if (c === 4 && y < h * 0.91) cloth[i]++;
        else if (c === 0) background[i]++;
        else other[i]++;
      }
    }
    for (let i = 0; i < 4096; i++) {
      const f = sum(cloth, i),
        s = sum(skin, i),
        b = sum(background, i),
        rest = sum(other, i);
      // A white shirt can share a highlight with a large white wall.
      // A common fabric colour cannot safely erase rendered pixels, even
      // if the background covers five times as much of the camera crop.
      shared[i] = +(f >= 0.012 * w * h);
      const conflict = b + rest + 2 * s;
      if (f >= 3 && f > 1.45 * conflict) history[i] = 1;
      else history[i] *= conflict > 3 ? 0.1 : 0.78;
      score[i] =
        s >= 2 && s > 1.15 * (f + b + rest)
          ? 2
          : b >= 5 && b > 5 * (f + s + rest)
            ? BACKDROP
            : history[i] > 0.4
              ? 4
              : 0;
    }
  }

  function apply(
    d: Uint8ClampedArray,
    w: number,
    h: number,
    semantic?: Uint8Array,
    sleeve?: (x: number, y: number) => boolean,
    torso?: (x: number, y: number) => boolean,
  ) {
    const n = w * h;
    const raw = new Uint8Array(n),
      out = semantic ? semantic.slice() : new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const color = bin(d, 4 * i);
      raw[i] = score[color];
      if (
        raw[i] === BACKDROP &&
        shared[color] &&
        (semantic?.[i] === 4 || torso?.(i % w, Math.floor(i / w)))
      )
        raw[i] = 0;
    }
    // A white print on a dark shirt can share the wall's colour. Flood
    // inward from the crop boundary, never from internal colour islands.
    if (queue.length < n) queue = new Int32Array(n);
    let next = 0;
    function visit(i: number) {
      if (
        raw[i] !== BACKDROP ||
        out[i] === BACKDROP ||
        out[i] === 1 ||
        out[i] === 3
      )
        return;
      out[i] = BACKDROP;
      queue[next++] = i;
    }
    for (let i = 0; i < n; i += w) {
      visit(i);
      visit(i + w - 1);
    }
    for (let i = 0; i < w; i++) {
      visit(i);
      visit(n - w + i);
    }
    for (let k = 0; k < next; k++) {
      const i = queue[k],
        x = i % w;
      if (x) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < n - w) visit(i + w);
    }
    for (let y = 1; y < h - 1; y++) {
      let last = -1;
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x,
          c = raw[i];
        if (out[i] === 1 || out[i] === 3 || c === BACKDROP) {
          last = -1;
          continue;
        }
        if (c === 2 || c === 4) {
          const support =
            +(raw[i - 1] === c) +
            +(raw[i + 1] === c) +
            +(raw[i - w] === c) +
            +(raw[i + w] === c);
          if (support >= 2) out[i] = c;
        }
        if (out[i] === 2) last = -1;
        if (out[i] !== 4) continue;
        if (last >= 0 && i - last <= 4) out.fill(4, last, i);
        last = i;
      }
    }
    if (semantic) {
      clearStaleSkin(out, raw, d, w, h);
      // A stale forearm sometimes moves over the upper sleeve in a
      // jump. Recheck uncertain samples there against the current frame.
      // Let the colour flood below decide whether cloth reaches them.
      if (sleeve)
        for (let i = w + 1; i < n - w - 1; i++) {
          if (
            out[i] === 2 &&
            !raw[i] &&
            raw[i - w] !== 2 &&
            raw[i + w] !== 2 &&
            raw[i - 1] !== 2 &&
            raw[i + 1] !== 2 &&
            sleeve(i % w, Math.floor(i / w))
          )
            out[i] = 0;
        }
    }
    return out;
  }
  return {
    learn,
    apply,
    reset() {
      history.fill(0);
      score.fill(0);
      skin.fill(0);
      cloth.fill(0);
      background.fill(0);
      other.fill(0);
    },
  };
}

// Joint bilateral pass on boundary pixels only. The guide is current camera
// RGB, never a delayed colour image or the synthetic jersey's luminance.
export function refineBoundary(
  rgba: Uint8ClampedArray,
  guide: Uint8ClampedArray,
  w: number,
  h: number,
) {
  const values = new Uint8Array(w * h);
  for (let i = 0; i < values.length; i++) values[i] = rgba[4 * i + 3];
  const offsets = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x,
        a = values[i];
      if (
        values[i - 1] === a &&
        values[i + 1] === a &&
        values[i - w] === a &&
        values[i + w] === a
      )
        continue;
      let weight = 2,
        total = 2 * a;
      const k = 4 * i;
      for (let n = 0; n < 8; n++) {
        const j = i + offsets[n],
          l = j * 4;
        const r = guide[k] - guide[l],
          g = guide[k + 1] - guide[l + 1],
          b = guide[k + 2] - guide[l + 2];
        const v = (n < 4 ? 1 : 0.6) / (1 + (r * r + g * g + b * b) / 2200);
        total += values[j] * v;
        weight += v;
      }
      rgba[k + 3] = Math.round(total / weight);
    }
}

// Only transfer subtle, local illumination on contiguous material.
// Compare small and large neighbourhoods, rejecting high-contrast marks,
// skin and background. No camera RGB is copied into the product texture.
export function foldShade(
  guide: Uint8ClampedArray,
  labels: Uint8Array,
  w: number,
  h: number,
  radius: number,
  out: Uint8ClampedArray,
  waist?: { start: number; end: number },
) {
  const stride = w + 1,
    values = new Int32Array(stride * (h + 1)),
    counts = new Int32Array(values.length);
  for (let y = 0; y < h; y++) {
    let sum = 0,
      count = 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        k = 4 * i,
        j = (y + 1) * stride + x + 1;
      if (labels[i] === 4) {
        sum += guide[k] + 2 * guide[k + 1] + guide[k + 2];
        count++;
      }
      values[j] = sum + values[j - stride];
      counts[j] = count + counts[j - stride];
    }
  }
  function mean(x: number, y: number, r: number) {
    const start = (y - r) * stride,
      end = (y + r + 1) * stride,
      left = x - r,
      right = x + r + 1;
    const count =
      counts[end + right] -
      counts[end + left] -
      counts[start + right] +
      counts[start + left];
    if (count < 0.7 * (r * 2 + 1) ** 2) return -1;
    return (
      (values[end + right] -
        values[end + left] -
        values[start + right] +
        values[start + left]) /
      count
    );
  }
  const small = Math.max(1, Math.round(radius / 4));
  for (let y = radius; y < h - radius; y++) {
    // Both shirt and trousers are class 4. Do not copy the shadow
    // between them across the new shirt as a second hem.
    if (waist && y >= waist.end) break;
    const weight = waist
      ? Math.min(1, (waist.end - y) / Math.max(1, waist.end - waist.start))
      : 1;
    for (let x = radius; x < w - radius; x++) {
      const i = y * w + x;
      if (labels[i] !== 4) continue;
      const local = mean(x, y, small),
        broad = mean(x, y, radius);
      if (local < 0 || broad < 48) continue;
      const contrast = (broad - local) / (broad + 64);
      if (contrast <= 0 || contrast >= 0.44) continue;
      out[i * 4 + 3] = Math.round(
        255 *
          weight *
          Math.min(0.125, contrast * 0.7, (0.44 - contrast) * 0.84),
      );
    }
  }
}

// A translated semantic hand often includes a narrow strip of its old
// background. Move the cloth/skin boundary to a much stronger local colour
// discontinuity, only through a continuous skin run. Both sides are checked.
export function snapArm(
  data: Uint8Array,
  guide: Uint8ClampedArray,
  w: number,
  h: number,
  span: number,
) {
  const reach = Math.max(3, Math.round(span * 0.135));
  function diff(i: number, j: number) {
    const a = 4 * i,
      b = 4 * j;
    return (
      Math.abs(guide[a] - guide[b]) +
      Math.abs(guide[a + 1] - guide[b + 1]) +
      Math.abs(guide[a + 2] - guide[b + 2])
    );
  }
  for (let y = 1; y < h - 1; y++) {
    const start = y * w,
      end = start + w;
    for (let i = start + 2; i < end - 2; i++) {
      if (data[i] !== 2) continue;
      const dir = data[i - 1] === 4 ? 1 : data[i + 1] === 4 ? -1 : 0;
      if (!dir || data[i + dir] !== 2 || data[i - 2 * dir] !== 4) continue;
      const anchor = i - dir;
      let edge = i,
        best = Math.max(94, 1.35 * diff(anchor, i + dir));
      for (let k = 1; k <= reach; k++) {
        const j = i + k * dir;
        if (
          j < start + 2 ||
          j >= end - 2 ||
          data[j] !== 2 ||
          data[j + dir] !== 2
        )
          break;
        const contrast = diff(j - dir, j + dir);
        // A sharp step can produce two equal peaks. Keep the first skin
        // sample, instead of leaving one garment pixel on the arm.
        if (
          (contrast > best ||
            (contrast === best && diff(j - dir, j) > diff(edge - dir, edge))) &&
          diff(anchor, j - dir) < contrast * 0.48
        ) {
          edge = j;
          best = contrast;
        }
      }
      for (let j = i; j !== edge; j += dir) data[j] = 4;
    }
  }
}

// A translated segmentation can label two strips as the same forearm.
// A strip with no skin evidence, surrounded by matching cloth on both
// sides of a scanline, belongs to the material. Never merge across a
// strong colour edge, an actual skin sample, face, background or hair.
export function clearStaleSkin(
  labels: Uint8Array,
  evidence: Uint8Array,
  rgb: Uint8ClampedArray,
  w: number,
  h: number,
) {
  const maxRun = Math.max(2, Math.round(w * 0.075));
  for (let y = 1; y < h - 1; y++) {
    const end = (y + 1) * w;
    for (let i = y * w + 1; i < end - 1; i++) {
      if (labels[i] !== 2 || labels[i - 1] !== 4) continue;
      let j = i;
      while (j < end && labels[j] === 2 && evidence[j] === 0) j++;
      if (j === i || j === end || j - i > maxRun || labels[j] !== 4) continue;
      const l = (i - 1) * 4,
        r = j * 4;
      let supported = true;
      for (let k = i; k < j && supported; k++) {
        if (evidence[k - w] === 2 || evidence[k + w] === 2) supported = false;
        for (let c = 0; c < 3; c++) {
          const a = rgb[l + c],
            b = rgb[r + c],
            v = rgb[4 * k + c];
          if (
            Math.abs(a - b) > 48 ||
            v < Math.min(a, b) - 18 ||
            v > Math.max(a, b) + 18
          )
            supported = false;
        }
      }
      if (supported) labels.fill(4, i, j);
      i = j;
    }
  }
}
