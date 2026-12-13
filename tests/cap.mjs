import test from "node:test";
import assert from "node:assert/strict";
import { trackHead, handCover } from "../src/capTrack.ts";
import { ambient } from "../src/removal.ts";

function subject(angle = 0, mirror = true) {
  const points = Array.from({ length: 33 }, () => ({
    x: 100,
    y: 100,
    z: 0,
    visibility: 1,
  }));
  for (const sign of [-1, 1]) {
    const ear = points[sign > 0 === mirror ? 8 : 7];
    ear.x += sign * 33 * Math.cos(angle);
    ear.z += sign * 73 * Math.sin(angle);
  }
  points[0].x += 44 * Math.sin(angle);
  points[2].y = points[5].y = 93;
  return { points, yaw: angle, span: 160, height: 230, mirror };
}

test("Crown follows ear midpoint in profile and stays full-size through a turn", () => {
  for (const a of [-Math.PI, -Math.PI / 2, 0, Math.PI / 2, Math.PI]) {
    const h = trackHead(subject(a), 0);
    assert.ok(Math.abs(h.yaw - a) < 0.02);
    assert.ok(Math.abs(h.width - 101) < 1);
    assert.equal(h.x, 100);
    assert.equal(h.y, 100);
  }
});

test("Photos and mirrored previews agree for the same screen direction", () => {
  const g = subject(0.71, false),
    live = subject(0.71);
  assert.deepEqual(trackHead(g, 0), trackHead(live, 0));
  live.yaw = 0;
  assert.ok(trackHead(live, 0).yaw > 0.6);
});

test("Back view wraps yaw continuously. Fast jumps follow this frame.", () => {
  const h = trackHead(subject(3.12), 0);
  const g = subject(-3.12);
  for (const p of g.points) p.y -= 35;
  const next = trackHead(g, 33, h);
  assert.ok(Math.abs(next.yaw - h.yaw) < 0.07);
  assert.ok(Math.abs(next.y - 65) < 1);
});

test("Low-confidence ears suppress the head pose", () => {
  const g = subject();
  g.points[7].visibility = g.points[8].visibility = 0.2;
  assert.equal(trackHead(g, 0), undefined);
});

test("Only a raised, visible hand closer than the ears can occlude the cap", () => {
  const g = subject();
  g.mask = {
    x: 0,
    y: 0,
    width: 200,
    height: 200,
    w: 20,
    h: 20,
    data: new Uint8Array(400).fill(2),
  };
  for (const id of [15, 17, 19, 21]) {
    g.points[id].y = 50;
    g.points[id].z = 30;
  }
  assert.equal(handCover(g, 100, 100, 100), undefined);
  g.points[15].z = -80;
  const cover = handCover(g, 100, 100, 100);
  assert.ok(cover(100, 50));
  assert.equal(cover(50, 50), false);
  g.mask.data.fill(3);
  assert.equal(cover(100, 50), false);
});

test("A darker camera exposure lowers lighting without reacting to clothing colour", () => {
  const g = subject();
  g.mask = {
    w: 32,
    h: 32,
    camera: new Uint8ClampedArray(32 * 32 * 4).fill(72),
    data: new Uint8Array(32 * 32).fill(6),
  };
  const exposure = () => ambient(g.mask.data, g.mask.camera)?.exposure;
  const dim = trackHead(g, 0, undefined, exposure());
  g.mask.camera.fill(144);
  assert.ok(trackHead(g, 0, undefined, exposure()).light > 2 * dim.light);
  g.mask.data.fill(4);
  assert.equal(trackHead(g, 16, dim, exposure()).light, dim.light);
});
test("Voluminous hair only adds a bounded allowance held between semantic frames", () => {
  const g = subject();
  const data = new Uint8Array(200 * 200);
  g.mask = { x: 0, y: 0, width: 200, height: 200, w: 200, h: 200, data };
  data.fill(1, 100 * 200);
  assert.equal(trackHead(g, 0).loft, 0);
  data.fill(1, 0, 100 * 200);
  const full = trackHead(g, 0);
  assert.ok(full.loft > 0.05 && full.loft < 0.07);
  g.mask = undefined;
  assert.equal(trackHead(g, 33, full).loft, full.loft);
});
