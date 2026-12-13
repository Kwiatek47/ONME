import test from "node:test";
import assert from "node:assert/strict";
import { trimCuff } from "../src/removal.ts";
test("Trim only connected overhangs against a locally uniform background", () => {
  for (const side of [-1, 1])
    for (const obstacle of ["none", "hand", "texture", "gap"]) {
      const w = 80,
        labels = new Uint8Array(w * 3),
        rgb = new Uint8ClampedArray(4 * w * 3).fill(210),
        cloth = new Uint32Array(3 * w),
        out = new Uint32Array(3 * w);
      const edge = w + 40 + side * 14;
      cloth[edge] = 0xffffffff;
      for (let k = 1; k <= 6; k++) {
        const i = edge + side * k;
        labels[i] = 4;
        rgb[4 * i + 1] = 20;
      }
      if (obstacle === "hand") labels[edge + 3 * side] = 2;
      if (obstacle === "gap") labels[edge + 3 * side] = 0;
      if (obstacle === "texture") rgb[(edge + 11 * side - w) * 4] = 10;
      trimCuff(labels, rgb, cloth, out, w, 1, 40, 25, 9);
      assert.equal(out.filter(Boolean).length, obstacle === "none" ? 7 : 0);
      assert.equal(out[edge], 0);
    }
});
test("Keep a hand below the hem even when the background beyond it is uniform", () => {
  const w = 80,
    labels = new Uint8Array(w * 7),
    rgb = new Uint8ClampedArray(4 * w * 7).fill(210),
    cloth = new Uint32Array(7 * w),
    out = new Uint32Array(7 * w);
  const edge = w + 54;
  cloth[edge] = 0xffffffff;
  for (let k = 1; k <= 6; k++) {
    const i = edge + k;
    labels[i] = 4;
    rgb[4 * i + 1] = 20;
  }
  labels[edge + w + 3] = 2;
  trimCuff(labels, rgb, cloth, out, w, 1, 40, 25, 9);
  assert.ok(out[edge + 3]);
  assert.equal(out[edge + w + 3], 0);
  assert.equal(out[edge + 2 * w + 3], 0);
});
