// Look for a screen-spanning foreground post or panel. Its interior must stay
// coherent over the entire height, with independently supported edges on
// both sides. A wall, sleeve or strip of similar colour is not enough.
export function panelBounds(rgba: Uint8ClampedArray, w: number, h: number) {
  const result: [number, number][] = [];
  const column = new Uint8Array(w);
  const diff = (i: number, j: number) =>
    Math.max(
      Math.abs(rgba[i] - rgba[j]),
      Math.abs(rgba[i + 1] - rgba[j + 1]),
      Math.abs(rgba[i + 2] - rgba[j + 2]),
    );
  const stride = Math.max(1, Math.floor(h / 24));
  for (let x = 0; x < w; x++) {
    const ref = 4 * (Math.floor(h / 2) * w + x);
    let miss = 0;
    for (let y = 0; y < h; y += stride) {
      if (diff(ref, 4 * (y * w + x)) > 12 && ++miss > 1) break;
    }
    if (miss <= 1) column[x] = 1;
  }
  function edge(x: number, outside: number) {
    if (outside < 0 || outside >= w) return false;
    let contrast = 0,
      count = 0;
    for (let y = 0; y < h; y += stride) {
      if (diff(4 * (y * w + x), 4 * (y * w + outside)) > 16) contrast++;
      count++;
    }
    return contrast >= count * 0.48;
  }
  for (let x = 0; x < w;) {
    if (!column[x]) {
      x++;
      continue;
    }
    const a = x++;
    while (x < w && column[x] && diff(a * 4, x * 4) < 16) x++;
    if (x - a < Math.max(4, w * 0.034) || x - a > w * 0.62) continue;
    if (
      (edge(a, a - 3) || edge(a, a - 5)) &&
      (edge(x - 1, x + 2) || edge(x - 1, x + 4))
    )
      result.push([a, x]);
  }
  return result;
}
