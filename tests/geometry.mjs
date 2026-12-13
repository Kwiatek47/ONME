import test from "node:test";
import assert from "node:assert/strict";
import { locate, choose, frameBox, measure } from "../src/scan.ts";

function torso(x = 0.5, d = 0.2) {
  const pts = Array.from({ length: 33 }, () => ({
    x,
    y: 0.22,
    z: 0,
    visibility: 1,
  }));
  for (const sign of [1, -1]) {
    const j = sign > 0 ? 11 : 12;
    pts[j] = { ...pts[j], x: x + (sign * d) / 2, y: 0.35 };
    pts[j + 2] = { ...pts[j], x: x + sign * d * 0.68, y: 0.5 };
    pts[j + 12] = { ...pts[j], x: x + sign * d * 0.3, y: 0.65 };
  }
  return pts;
}
const geometry = (p, live = false) => locate(p, 1000, 1000, live, 50);
test("Moving in front of a landscape camera mirrors once and keeps the crop on-screen", () => {
  const front = geometry(torso(0.33)),
    live = geometry(torso(0.33), true);
  assert.equal(front.shoulder.x + live.shoulder.x, 1000);
  assert.equal(front.l, live.r);
  for (const x of [0.13, 0.5, 0.87]) {
    const g = geometry(torso(x));
    const b = frameBox(g, 1000, 1000);
    assert.ok(
      b.x >= 0 && b.x + b.width <= 1000 && b.y >= 0 && b.y + b.height <= 1000,
    );
    assert.ok(b.y < g.shoulder.y && b.y + b.height > g.hip.y);
  }
});
test("Actual clothing width affects both edges, skin adjacent to the torso does not", () => {
  const g = geometry(torso());
  function sample(width, arm = false) {
    const data = new Uint8Array(100 * 100);
    for (let i = 0; i < 100; i++) {
      data.fill(4, i * 100 + 50 - width, i * 100 + 50 + width);
      if (arm) data.fill(2, i * 100 + 50 + width, i * 100 + 50 + width + 9);
    }
    return measure(g, {
      data,
      w: 100,
      h: 100,
      x: 0,
      y: 0,
      width: 1000,
      height: 1000,
    });
  }
  const narrow = sample(9),
    wide = sample(12);
  assert.deepEqual(narrow, sample(9, true));
  for (let i = 0; i < 2; i++) assert.ok(wide[i][2] > narrow[i][2] + 0.06);
});
test("Accept a rear view and reject missing hips, small or absent subject", () => {
  const rear = torso();
  [rear[11], rear[12]] = [rear[12], rear[11]];
  const hidden = torso();
  hidden[23].visibility = 0.12;
  assert.ok(Math.cos(geometry(rear).yaw) < -0.95);
  for (const bad of [hidden, torso(0.5, 0.015), []])
    assert.equal(typeof geometry(bad), "string");
});
test("Do not switch to a small spectator or blend two overlapping bodies", () => {
  const main = torso(),
    spectator = torso(0.65, 0.075);
  assert.equal(choose([spectator, main]), main);
  assert.equal(choose([torso(0.53, 0.19), main]), null);
});
test("Jitter attenuates and large movement resets the filter", () => {
  const prior = geometry(torso());
  const smooth = locate(
    torso(0.501),
    1000,
    1000,
    true,
    50,
    geometry(torso(), true),
  );
  assert.ok(smooth.shoulder.x > 499 && smooth.shoulder.x < 500);
  assert.equal(
    locate(torso(0.75), 1000, 1000, false, 50, prior).shoulder.x,
    750,
  );
});

import { overlaps } from "../src/scan.ts";
test("Separated face regions detect overlapping subjects, tiny areas are ignored", () => {
  const data = new Uint8Array(100 * 100);
  const mask = { data, w: 100, h: 100, x: 0, y: 0, width: 1000, height: 1000 };
  const g = geometry(torso());
  for (let i = 17; i < 24; i++) data.fill(3, i * 100 + 40, i * 100 + 46);
  data[645] = 3;
  assert.equal(overlaps(mask, g), false);
  for (let i = 12; i < 19; i++) data.fill(3, i * 100 + 56, i * 100 + 62);
  assert.equal(overlaps(mask, g), true);
});

import { makeGuide, circumference, recommend, angleOK } from "../src/sizing.ts";

function turn(deg, live = false, previous) {
  const rad = (deg * Math.PI) / 180;
  const p = torso(0.5, 0.2 * Math.cos(rad)),
    world = torso(0, 0.4 * Math.cos(rad));
  for (const [j, d] of [
    [11, 0.2],
    [12, -0.2],
    [23, 0.12],
    [24, -0.12],
  ])
    world[j].z = d * Math.sin(rad);
  return locate(p, 1000, 1000, live, 66, previous, world);
}

test("Full rotations in both directions preserve shoulder scale and signed depth", () => {
  for (const live of [true, false]) {
    for (const sign of [-1, 1]) {
      let prev;
      for (let i = 0; i <= 360; i += 5) {
        const g = turn(i * sign, live, prev);
        assert.equal(typeof g, "object", "lost at " + i);
        const target = ((i * Math.PI) / 180) * sign * (live ? -1 : 1);
        assert.ok(
          Math.abs(g.yaw - target) < 0.1,
          "rotated at " + i + " " + g.yaw,
        );
        assert.ok(g.span > 164 && g.span < 236, "span " + g.span + " at " + i);
        if (i % 90 === 0)
          assert.ok(
            angleOK(g, ["front", "side", "back", "side", "front"][i / 90]),
          );
        prev = g;
      }
    }
  }
});
test("Size estimation requires separate stable front and side views with feet visible", () => {
  function sample(deg, diameter) {
    const g = turn(deg);
    const mask = {
      x: 0,
      y: 0,
      width: 1000,
      height: 1000,
      w: 200,
      h: 200,
      data: new Uint8Array(40000),
    };
    for (let j = 12; j < 40; j++)
      mask.data.fill(3, j * 200 + 90, j * 200 + 111);
    for (let j = 60; j < 155; j++)
      mask.data.fill(
        4,
        j * 200 + 100 - diameter / 2,
        j * 200 + 100 + diameter / 2,
      );
    for (const i of [29, 30, 31, 32]) g.points[i].y = 940;
    return { ...g, mask };
  }
  const scan = makeGuide();
  const front = sample(0, 40),
    side = sample(90, 24);
  const first = { token: 1, step: "front" },
    second = { token: 2, step: "side" };
  const hidden = sample(0, 40);
  hidden.points[31].y = 1001;
  let t = 0;
  const read = (guide, g) => scan(guide, g, 1000, (t += 70)).value;
  for (let j = 0; j < 4; j++) assert.equal(read(first, hidden), undefined);
  read(first, front);
  read(first, front);
  const a = read(first, front);
  for (let j = 0; j < 4; j++) assert.equal(read(second, front), undefined);
  read(second, side);
  read(second, side);
  const b = read(second, side);
  assert.equal(circumference(a, b, 175), 102);
  const p = { sizeChart: "nikeMen", availableSizes: ["S", "M", "L"] };
  assert.deepEqual(recommend(p, 102), ["M"]);
  assert.deepEqual(recommend(p, 104), ["M", "L"]);
  assert.deepEqual(recommend({ ...p, sizeChart: "nikeWomen" }, 94), ["M"]);
  assert.deepEqual(recommend({ ...p, sizeChart: null }, 94), []);
  assert.deepEqual(recommend(p, 155), []);
});

import { forecast } from "../src/scan.ts";
test("Prediction bounded by delay, displacement and turn speed", () => {
  const one = geometry(torso(0.49)),
    two = geometry(torso(0.5));
  const future = forecast(one, two, 40, 70);
  assert.ok(future.shoulder.x > 500 && future.shoulder.x <= 510);
  assert.equal(forecast(one, two, 160, 50), undefined);
  assert.equal(forecast(one, turn(60), 20, 50), undefined);
  assert.equal(forecast(one, geometry(torso(0.58)), 25, 50), undefined);
});

import { makeCalibration, contourFit } from "../src/scan.ts";
import { advice, tailoredShape } from "../src/sizing.ts";

test("Only a stable front view can establish the reference", () => {
  const cal = makeCalibration(),
    front = turn(0),
    side = turn(89);
  let sample;
  for (let t = 0; t <= 1700; t += 100)
    sample = cal.update(front, undefined, t, true);
  assert.equal(sample.reference, undefined);
  assert.equal(cal.update(side, undefined, 1800, true).progress, 0);
  for (let t = 2000; t <= 4000; t += 100)
    sample = cal.update(front, undefined, t, true);
  assert.ok(Math.abs(sample.reference.ratio - 2 / 3) < 0.03);
  assert.equal(
    cal.update(geometry(torso(0.69)), undefined, 4100, true).progress,
    0,
  );
  const mask = {
    x: 0,
    y: 0,
    width: 1000,
    height: 1000,
    w: 100,
    h: 100,
    data: new Uint8Array(10000),
  };
  cal.reset();
  for (let t = 0; t <= 2400; t += 100) sample = cal.update(front, mask, t);
  assert.equal(sample.reference, undefined);
  for (let t = 2500; t <= 2600; t += 100)
    sample = cal.update(front, { ...mask, data: mask.data.slice() }, t);
  assert.ok(sample.reference);
});
test("Foreshortening never shrinks the reference during a full calibrated turn", () => {
  let g = turn(0);
  g.reference = g.span / g.height;
  for (let a = 1; a < 720; a += 3) {
    g = turn(a, false, g);
    assert.ok(Math.abs(g.span - 200) < 17);
    assert.ok(Math.abs(g.reference - 2 / 3) < 0.001);
  }
});
test("Profile mask controls depth and torso offset without changing front dimensions", () => {
  const side = turn(90),
    front = turn(0);
  function sample(left, right) {
    const mask = {
      x: 0,
      y: 0,
      width: 1000,
      height: 1000,
      w: 200,
      h: 200,
      data: new Uint8Array(40000),
    };
    for (let y = 72; y < 138; y++)
      mask.data.fill(4, 200 * y + 100 - left, 200 * y + 100 + right);
    return mask;
  }
  const a = contourFit(side, sample(12, 13)),
    b = contourFit(side, sample(17, 24));
  assert.ok(b.depthScale > a.depthScale + 0.36);
  assert.ok(b.centerOffset > 0 && b.centerOffset <= 0.17);
  assert.equal(contourFit(front, sample(17, 24)).depthScale, 1);
  assert.equal(contourFit(side).centerOffset, 0);
});
test("Noisy depth is damped. Fast reacquisition drops the old reading", () => {
  const world = torso(0, 0.4);
  const prev = locate(torso(), 1000, 1000, true, 50, undefined, world);
  const next = structuredClone(world);
  next[14].z = 0.02;
  const g = locate(torso(), 1000, 1000, true, 40, prev, next);
  assert.ok(g.world[14].z > 0 && g.world[14].z < 0.016);
  assert.equal(
    locate(torso(), 1000, 1000, true, 640, prev, next).world[14].z,
    0.02,
  );
});
test("Manual advice distinguishes cuts, boundaries, contradictions and missing ranges", () => {
  const p = {
    sizeChart: "nikeMen",
    availableSizes: ["S", "M", "L", "XL", "XXL"],
  };
  assert.deepEqual(advice(p, { chest: 100 }).sizes, ["M"]);
  assert.deepEqual(
    advice({ ...p, sizeChart: "nikeWomen" }, { chest: 100 }).sizes,
    ["L"],
  );
  assert.deepEqual(advice(p, { chest: 104 }).sizes, ["M", "L"]);
  assert.deepEqual(advice(p, { chest: 104, waist: 94 }).sizes, ["L"]);
  assert.deepEqual(advice(p, { chest: 110, waist: 82 }), {
    sizes: ["L"],
    conflict: true,
    outside: false,
  });
  assert.deepEqual(advice(p, { waist: 86 }).sizes, ["M"]);
  assert.ok(advice(p, { chest: 151 }).outside);
  assert.deepEqual(advice({ ...p, sizeChart: null }, { chest: 100 }).sizes, []);
  assert.deepEqual(advice(p, {}).sizes, []);
  const ref = Array(2).fill([0.5325, 0.51, 0.505, 0.515, 0.5425]);
  const shape = (m, size = "M") => tailoredShape(p, size, m, ref);
  assert.equal(shape({}).Shoulders, 0);
  assert.ok(
    shape({ height: 192 }).BodyLength < shape({ height: 162 }).BodyLength,
  );
  assert.ok(
    shape({ shoulders: 48 }).Shoulders > shape({ shoulders: 35 }).Shoulders,
  );
  assert.ok(
    shape({ chest: 100 }, "XXL").ChestWidth >
      shape({ chest: 100 }, "S").ChestWidth,
  );
});

test("Occluded hips or a spurious front/back swap must not shorten or flip the shirt", () => {
  const prior = turn(0);
  prior.reference = 2 / 3;
  prior.standing = 300;
  const profile = torso(0.5, 0.015);
  for (const j of [23, 24]) profile[j].y = 0.51;
  const side = torso(0, 0);
  side[11].z = 0.2;
  side[12].z = -0.2;
  side[23].z = 0.12;
  side[24].z = -0.12;
  let curr = prior;
  for (let f = 0; f < 18; f++)
    curr = locate(profile, 1000, 1000, false, 48, curr, side);
  assert.ok(curr.height > 272 && curr.span > 180);
  assert.ok(Math.abs(curr.yaw - Math.PI / 2) < 0.15);
  const swapped = turn(180, false, prior);
  assert.ok(Math.abs(swapped.yaw) < 0.1);
});

test("An approaching fan updates scale after the initial calibration", () => {
  let g = turn(0);
  g.reference = 2 / 3;
  g.standing = 300;
  for (let i = 0; i < 30; i++) {
    const p = torso(0.5, 0.25);
    p[23].y = p[24].y = 0.725;
    g = locate(p, 1000, 1000, false, 50, g);
  }
  assert.ok(g.span > 240 && g.height > 365);
});

import { clothCage, node } from "../src/cloth.ts";
import { armCover } from "../src/scan.ts";
test("Forearms and fingers in front occlude the shirt independently of the farther wrist", () => {
  const g = turn(90);
  const p = g.points;
  for (const i of [13, 15, 17, 19, 21]) {
    p[i].x = 490;
    p[i].y = i === 13 ? 440 : 552;
    g.world[i].z = i === 13 ? -0.14 : 0.18;
  }
  for (const i of [14, 16, 18, 20, 22]) g.world[i].z = 0.22;
  const arm = armCover(g, false);
  assert.ok(arm({ x: 490, y: 452 }));
  assert.equal(arm({ x: 490, y: 550 }), false);
  assert.equal(armCover(g, true)({ x: 490, y: 452 }), false);
  g.world[15].z = -0.24;
  assert.ok(armCover(g, true)({ x: 490, y: 552 }));
});
test("Cage stays pinned and outside the body under lateral acceleration, gravity and rapid turns", () => {
  for (const hoodie of [false, true]) {
    const c = clothCage(hoodie);
    let swing = 0;
    for (let f = 0; f < 120; f++) {
      c.step(
        1 / 60,
        f < 30 ? 4 : -3,
        3 * Math.sin(f / 12),
        18 * Math.cos(f / 5),
        0.05,
        1.08,
        1.02,
        1.36,
      );
      for (let i = 0; i < node(3, 0); i++) assert.equal(c.shift[i], 0);
      for (let row = 3; row <= 10; row++)
        for (let j = 0; j < 20; j++) {
          const i = node(row, j);
          const r2 =
            (c.x[i] / c.wallX[row]) ** 2 + (c.x[i + 2] / c.wallZ[row]) ** 2;
          assert.ok(r2 >= 0.9999);
          assert.ok(Math.abs(c.shift[i]) < 0.047);
          swing = Math.max(swing, Math.abs(c.shift[i]));
        }
    }
    assert.ok(swing > 0.004);
    c.reset();
    assert.ok(c.shift.every((v) => v === 0));
  }
});
test("Calibrated product dimensions override the illustrative size increments", () => {
  const ref = Array(2).fill([0.53, 0.5, 0.5, 0.5, 0.54]);
  const p = {
    garmentCm: {
      S: { chestFlat: 54, length: 69 },
      L: { chestFlat: 64, length: 77 },
    },
  };
  const shape = (key) =>
    tailoredShape(p, key, { height: 175, chest: 103, shoulders: 40 }, ref);
  assert.ok(shape("S").ChestWidth < shape("L").ChestWidth);
  assert.ok(shape("S").BodyLength < shape("L").BodyLength);
});

import {
  makeMatte,
  BACKDROP,
  refineBoundary,
  foldShade,
  snapArm,
} from "../src/matte.ts";
import { bodyWidths } from "../src/scan.ts";

test("Loose material affects the observed contour more than body proportions", () => {
  const base = [
    [0.48, 0.5],
    [0.48, 0.5],
  ];
  const loose = [
    [0.63, 0.66],
    [0.62, 0.65],
  ];
  const fitted = bodyWidths(base, loose);
  assert.ok(fitted[0][0] > base[0][0] && fitted[0][0] < 0.54);
  assert.deepEqual(
    bodyWidths(base, [
      [0.45, 0.49],
      [0.45, 0.49],
    ]),
    [
      [0.45, 0.49],
      [0.45, 0.49],
    ],
  );
  assert.equal(loose[0][0], 0.63);
});

test("An enclosed print matching the wall stays inside the shirt, a moving arm replaces the old label", () => {
  const w = 30,
    h = 20,
    n = w * h;
  const colours = [
    [177, 28, 44, 255],
    [],
    [18, 134, 221, 255],
    [],
    [139, 199, 32, 255],
  ];
  const rgb = (labels) =>
    new Uint8ClampedArray(Array.from(labels, (c) => colours[c]).flat());
  const labels = Uint8Array.from({ length: n }, (_, i) =>
    i % w < 9 ? 0 : i % w < 23 ? 4 : 2,
  );
  const old = labels.slice();
  const matte = makeMatte();
  matte.learn(rgb(labels), w, h, { data: labels, w, h });
  const now = labels.slice();
  for (let row = 8; row <= 12; row++) now.fill(0, row * w + 13, row * w + 17);
  for (let row = 0; row < h; row++) now.fill(2, row * w + 19, row * w + 23);
  const current = matte.apply(rgb(now), w, h, labels);
  assert.equal(current[10 * w + 1], BACKDROP);
  assert.equal(current[10 * w + 15], 4);
  assert.equal(current[10 * w + 20], 2);
  assert.deepEqual(old, labels);
  matte.reset();
  assert.ok(matte.apply(rgb(now), w, h).every((v) => v === 0));
});

test("Bilateral feathering softens a uniform edge and respects camera contrast", () => {
  const w = 7,
    h = 5,
    n = w * h;
  const run = (strong) => {
    const a = new Uint8ClampedArray(n * 4),
      d = a.slice();
    for (let i = 0; i < n; i++)
      if (i % w >= 3) {
        a[4 * i + 3] = 255;
        if (strong) d.fill(255, 4 * i, 4 * i + 3);
      }
    refineBoundary(a, d, w, h);
    return a[4 * (2 * w + 2) + 3];
  };
  assert.ok(run(false) > 40);
  assert.ok(run(true) < 4);
});

test("The shadow of a moving forearm stays on the fabric in either direction", () => {
  for (const mirror of [false, true]) {
    const w = 40,
      h = 8;
    const x = (i) => (mirror ? w - 1 - (i % w) : i % w);
    const rgba = new Uint8ClampedArray(w * h * 4);
    const data = Uint8Array.from({ length: w * h }, (_, i) =>
      x(i) >= 12 ? 2 : 4,
    );
    for (let i = 0; i < data.length; i++)
      rgba.fill(x(i) >= 17 ? 190 : 58, i * 4, i * 4 + 3);
    snapArm(data, rgba, w, h, 64);
    assert.ok(data.slice(w, 2 * w).every((v, i) => v === (x(i) >= 17 ? 2 : 4)));
  }
});

test("Only subtle relative shadows transfer, never colours or background", () => {
  const w = 33,
    h = 30;
  const d = new Uint8ClampedArray(w * h * 4).fill(170),
    labels = new Uint8Array(w * h).fill(4);
  const shade = new Uint8ClampedArray(d.length);
  for (let y = 0; y < h; y++) d.fill(122, 4 * (y * w + 13), 4 * (y * w + 18));
  labels[16 * w + 15] = 2;
  foldShade(d, labels, w, h, 6, shade);
  assert.equal(shade[4 * (16 * w + 15) + 3], 0);
  assert.equal(shade[4 * (16 * w + 7) + 3], 0);
  assert.ok(shade[4 * (12 * w + 15) + 3] > 0);
  assert.ok(shade.every((v, i) => (i % 4 === 3 ? v <= 32 : v === 0)));
});

import { clearStaleSkin } from "../src/matte.ts";
import { hemFit } from "../src/sizing.ts";

test("A stale strip between two similar fabric regions cannot duplicate a moving arm", () => {
  const w = 80,
    h = 9;
  for (const [shirt, arm] of [
    [45, 205],
    [210, 28],
  ]) {
    const labels = new Uint8Array(w * h).fill(4);
    const d = new Uint8ClampedArray(w * h * 4).fill(shirt);
    const fresh = new Uint8Array(w * h);
    for (let row = 1; row < h - 1; row++) {
      const i = row * w;
      labels.fill(2, i + 5, i + 17);
      fresh.fill(2, i + 5, i + 17);
      labels.fill(2, i + 19, i + 24);
      labels.fill(2, i + 33, i + 37);
      d.fill(arm, 4 * (i + 33), 4 * (i + 37));
      labels.fill(2, i + 45, i + 50);
      fresh.fill(2, i + 46, i + 48);
    }
    clearStaleSkin(labels, fresh, d, w, h);
    assert.deepEqual(
      [7, 20, 34, 45].map((i) => labels[4 * w + i]),
      [2, 4, 2, 2],
    );
  }
});

test("Skin evidence can restore the outside of an arm but never pulls a rear wrist through the crest", () => {
  const g = turn(0);
  for (const i of [13, 14, 15, 16, 17, 18, 19, 20, 21, 22]) {
    g.points[i].x = 604;
    g.points[i].y = i === 13 || i === 14 ? 460 : 560;
    g.world[i].z = 0.25;
    g.points[i].visibility = 1;
  }
  const p = { x: 604, y: 511 };
  assert.equal(armCover(g, false)(p), false);
  assert.equal(armCover(g, false)(p, true), true);
  assert.equal(armCover(g, true)(p, true), false);
  for (const i of [13, 14, 15, 16]) g.points[i].x = 500;
  assert.equal(armCover(g, false)({ x: 500, y: 511 }, true), false);
});

test("Hem length follows pattern and calibration across camera scales and size changes", () => {
  const product = {
    garmentCm: {
      S: { chestFlat: 51, length: 68 },
      M: { chestFlat: 54, length: 72 },
      L: { chestFlat: 57, length: 75 },
    },
  };
  const calc = (size, scale = 1) =>
    hemFit(
      0,
      product,
      size,
      { shoulders: 40 },
      0.68,
      165 * scale,
      1100 * scale,
    );
  assert.ok(calc("S") < calc("M") && calc("M") < calc("L"));
  assert.equal(calc("M"), calc("M", 2));
  assert.equal(hemFit(0.35, product, "XL", {}, 0.65, 150, 1100), 0.35);
  for (const ratio of [0.48, 0.8, 0.96])
    assert.ok(Math.abs(hemFit(0, product, "L", {}, ratio, 150, 1100)) <= 1);
});

import { completeFabric, exterior, ambient } from "../src/removal.ts";
import { hemMotion } from "../src/cloth.ts";

test("Garment removal bridges a dark cuff but stops at a hard edge and a hand", () => {
  const w = 36,
    h = 16;
  for (const colour of [42, 211]) {
    const labels = new Uint8Array(w * h),
      rgb = new Uint8ClampedArray(4 * w * h).fill(colour);
    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      if (x < 7 || x >= 23) labels[i] = 6;
      else if (x < 13) labels[i] = 4;
      else if (x >= 19) rgb.fill(255 - colour, 4 * i, 4 * i + 3);
      if (x === 14 && i >= 7 * w && i < 10 * w) labels[i] = 2;
    }
    completeFabric(labels, rgb, w, h, 100);
    const row = 8 * w;
    assert.deepEqual(
      [6, 13, 14, 18, 19, 23].map((x) => labels[row + x]),
      [6, 4, 2, 4, 0, 6],
    );
    assert.equal(exterior(row + 9, -1, w, 7, labels, rgb), row + 4);
    assert.equal(exterior(row + 12, 1, w, 15, labels, rgb), -1);
    rgb[4 * (row + 3)] = 134;
    assert.equal(exterior(row + 9, -1, w, 7, labels, rgb), -1);
  }
});

test("The light meter needs confirmed neutral background and ignores the shirt", () => {
  const fields = new Uint8Array(1800).fill(4);
  const input = new Uint8ClampedArray(4 * fields.length).fill(255);
  assert.equal(ambient(fields, input), undefined);
  fields.fill(6, 0, 750);
  const bright = ambient(fields, input);
  input.fill(85, 0, 750 * 4);
  const dim = ambient(fields, input);
  assert.ok(dim.exposure >= 0.115 && dim.exposure <= 0.13);
  assert.ok(bright.exposure > 0.97);
  const mid = ambient(fields, new Uint8ClampedArray(input.length).fill(150));
  assert.ok(dim.exposure < mid.exposure && mid.exposure < bright.exposure);
  input.fill(8, 750 * 4);
  assert.deepEqual(ambient(fields, input), dim);
  for (let i = 0; i < 750; i++) input[i * 4] = 245;
  assert.equal(ambient(fields, input), undefined);
});

test("Only a rapid simultaneous ascent lifts the hem, followed by a damped landing", () => {
  for (const hz of [15, 30, 60]) {
    const step = hemMotion(),
      dt = 1 / hz;
    assert.equal(step(dt, 0.2, 0), 0);
    assert.equal(step(dt, dt, dt), 0);
    let lift = 0;
    for (let k = 0; k < hz * 0.2; k++) lift = step(dt, 3.8 * dt, 3.8 * dt);
    assert.ok(lift > 0.065 && lift <= 0.115);
    for (let k = 0; k < hz * 0.4; k++) lift = step(dt, -3.8 * dt, -3.8 * dt);
    assert.ok(lift < 0.005);
    assert.equal(step(0.5, 0.18, 0.2), 0);
  }
});

test("Transferred shading fades above a trouser boundary", () => {
  const w = 60,
    h = 45;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(160),
    out = new Uint8ClampedArray(rgba.length);
  const labels = new Uint8Array(w * h).fill(4);
  for (let i = 0; i < h; i++)
    rgba.fill(100, 4 * (i * w + 28), 4 * (i * w + 33));
  foldShade(rgba, labels, w, h, 7, out, { start: 14, end: 28 });
  const alpha = (y) => out[(y * w + 30) * 4 + 3];
  assert.ok(alpha(12) > alpha(21) && alpha(21) > 0);
  assert.equal(alpha(31), 0);
});

test("Only repeated, consistent front observations allow early calibration", () => {
  const steady = makeCalibration(),
    uncertain = makeCalibration();
  const front = turn(0);
  const mask = { x: 0, y: 0, w: 60, h: 60, width: 1000, height: 1000 };
  let fast, slow;
  for (let i = 0; i <= 15; i++) {
    const current = { ...mask, data: new Uint8Array(3600).fill(4) };
    fast = steady.update(front, current, 100 * i);
    slow = uncertain.update(
      { ...front, span: front.span * (i % 2 ? 1.1 : 1) },
      current,
      100 * i,
    );
    if (i < 15) assert.equal(fast.reference, undefined);
  }
  assert.ok(fast.reference && Math.abs(fast.reference.ratio - 2 / 3) < 0.02);
  assert.equal(slow.reference, undefined);
});

import { wristBand } from "../src/removal.ts";
test("Wrist accessories require a visible hand and forearm across the band", () => {
  const size = 80;
  const guide = new Uint8ClampedArray(size * size * 4).fill(170);
  const labels = new Uint8Array(size * size).fill(2);
  const alpha = new Uint8ClampedArray(guide.length);
  for (let i = 35 * size; i < 45 * size; i++) {
    labels[i] = 4;
    guide.fill(35, 4 * i, 4 * i + 3);
  }
  const check = () =>
    wristBand(labels, guide, alpha, size, size, 80, 40, 40, 0, 45);
  check();
  assert.equal(alpha[4 * (40 * size + 40) + 3], 255);
  assert.equal(alpha[4 * (40 * size + 60) + 3], 0);
  alpha.fill(0);
  labels.fill(4, 45 * size);
  check();
  assert.ok(!alpha.some((x) => x));
});

import { panelBounds } from "../src/occluder.ts";
test("only a coherent vertical obstacle with contrasting edges occludes the kit", () => {
  const w = 120,
    h = 96,
    d = new Uint8ClampedArray(w * h * 4);
  const scene = (left, right, top, bottom) => {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const c =
          x >= left && x < right && y >= top && y < bottom
            ? 139
            : 20 + (y % 33);
        d.set([c, c, c, 255], 4 * (y * w + x));
      }
    return panelBounds(d, w, h);
  };
  assert.deepEqual(scene(43, 72, 0, h), [[43, 72]]);
  assert.deepEqual(scene(5, 20, 0, h), [[5, 20]]);
  assert.deepEqual(scene(43, 72, 16, 85), []);
  assert.deepEqual(scene(0, w, 0, h), []);
  assert.deepEqual(scene(58, 59, 0, h), []);
});

import { shutter } from "../src/motion.ts";
test("shutter is directional, bounded and rejects bad hip motion", () => {
  const start = {
    shoulder: { x: 130, y: 125 },
    hip: { x: 130, y: 375 },
    height: 250,
    span: 160,
    yaw: 0,
  };
  const up = { ...start, shoulder: { x: 130, y: 95 }, hip: { x: 130, y: 345 } };
  assert.equal(shutter(start, start, 33), undefined);
  assert.equal(shutter(start, { ...up, hip: start.hip }, 33), undefined);
  assert.equal(shutter(start, { ...up, yaw: 1 }, 33), undefined);
  assert.equal(shutter(start, up, 500), undefined);
  const vec = shutter(start, up, 33);
  assert.equal(vec.dx, 0);
  assert.ok(vec.dy < -5 && vec.dy >= -10);
  assert.ok(shutter(up, start, 33).dy > 0);
});

import { chestEase } from "../src/sizing.ts";
test("Chest ease compares garment circumference with the same body across sizes", () => {
  const product = {
    sizeChart: "nikeMen",
    model3D: "kit",
    availableSizes: ["S", "M", "L", "XL"],
    garmentCm: { M: { chestFlat: 49.5, length: 72 } },
  };
  assert.deepEqual(chestEase(product, 100), [
    { size: "S", cm: 2, estimated: true },
    { size: "M", cm: -1, estimated: false },
    { size: "L", cm: 18, estimated: true },
  ]);
  assert.deepEqual(
    chestEase(product, 120).map((x) => x.size),
    ["M", "L", "XL"],
  );
  assert.deepEqual(chestEase(product, 160), []);
  assert.deepEqual(chestEase(product), []);
  assert.deepEqual(
    chestEase({ ...product, model3D: undefined }, 100).map((x) => x.size),
    ["M"],
  );
});

import { continuousJump } from "../src/scan.ts";
test("Maintain calibration through a vertical jump, reject lateral switches and long gaps", () => {
  const first = geometry(torso());
  first.reference = first.span / first.height;
  const jumped = geometry(torso().map((p) => ({ ...p, y: p.y - 0.12 })));
  assert.equal(continuousJump(first, jumped, 70), true);
  assert.equal(continuousJump(jumped, first, 70), false);
  assert.equal(continuousJump(first, jumped, 270), false);
  assert.equal(continuousJump(first, geometry(torso(0.68)), 70), false);
  jumped.points[24].y += 100;
  assert.equal(continuousJump(first, jumped, 70), false);
});

import { cuffExtension } from "../src/scan.ts";
test("Extend only the sleeve whose arm is covered down to its elbow", () => {
  const g = geometry(torso());
  const mask = {
    x: 0,
    y: 0,
    width: 1000,
    height: 1000,
    w: 100,
    h: 100,
    data: new Uint8Array(10000),
  };
  g.points[13].y = g.points[14].y = 550;
  for (let i = 0; i < mask.data.length; i++) if (i % 100 > 50) mask.data[i] = 4;
  assert.ok(cuffExtension({ ...g, contour: mask }, 11) > 1.1);
  assert.equal(cuffExtension({ ...g, contour: mask }, 12), 1);
  assert.equal(cuffExtension(g, 11), 1);
});
test("A leading elbow gets sufficient room without waiting for crop smoothing", () => {
  const g = geometry(torso());
  const box = frameBox(g, 1000, 1000);
  g.points[13].x = 735;
  const wide = frameBox(g, 1000, 1000, box);
  assert.ok(wide.x + wide.width >= 735 + g.span * 0.32);
  assert.ok(wide.x >= 0 && wide.x + wide.width <= 1000);
});
test("A transient back-facing elbow swap cannot snap both sleeves inside the torso", () => {
  const points = torso();
  points[13].x = 0.65;
  points[14].x = 0.35;
  points[13].y = points[14].y = 0.51;
  const detect = (raw, prev) =>
    locate(
      raw.map((p) => ({ ...p, x: 1 - p.x })),
      1000,
      1000,
      true,
      60,
      prev,
    );
  const first = detect(points);
  const bad = structuredClone(points);
  bad[13].x = 0.53;
  bad[14].x = 0.47;
  const one = detect(bad, first);
  const two = detect(bad, one);
  const sustained = detect(bad, two);
  assert.ok(Math.abs(one.points[13].x - one.points[14].x) > 260);
  assert.equal(two.elbowHold, 2);
  assert.equal(sustained.elbowHold, 0);
  assert.ok(Math.abs(sustained.points[13].x - sustained.points[14].x) < 150);
  assert.equal(detect(points, one).elbowHold, 0);
});

test("A large bright background cannot cut a matching white stripe through the kit", () => {
  const w = 100,
    h = 40;
  const data = new Uint8Array(w * h),
    camera = new Uint8ClampedArray(4 * w * h).fill(255);
  for (let y = 3; y < 36; y++) data.fill(4, y * w + 46, y * w + 54);
  const matte = makeMatte();
  matte.learn(camera, w, h, { data, w, h });
  assert.equal(matte.apply(camera, w, h, data)[20 * w + 50], 4);
  const result = matte.apply(
    camera,
    w,
    h,
    undefined,
    undefined,
    (x) => x >= 46 && x < 54,
  );
  assert.notEqual(result[20 * w + 50], BACKDROP);
  assert.equal(result[20 * w + 72], BACKDROP);
});
