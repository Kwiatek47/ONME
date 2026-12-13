import test from "node:test";
import assert from "node:assert/strict";
import { createDrape, chest } from "../src/scarfPhysics.ts";

const pose = {
  x: 180,
  y: 200,
  span: 150,
  yaw: 0,
  depth: 0.315,
  lean: 0,
  size: 1,
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const tip = (end) => end.nodes.at(-1);

test("Scarf stays attached and out of the torso through two turns and a jump", () => {
  for (const rate of [15, 30, 60]) {
    const drape = createDrape();
    let swing = 0,
      lift = 0;
    for (let i = 0; i <= rate * 3; i++) {
      const t = i / rate,
        angle = (t * Math.PI * 4) / 3;
      const frame = {
        ...pose,
        x: pose.x + 42 * Math.sin(t * 5),
        y: pose.y - 84 * Math.max(0, Math.sin((t - 0.05) * 2 * Math.PI)),
        depth: 0.315 + 0.11 * Math.abs(Math.sin(angle)),
        yaw: Math.atan2(Math.sin(angle), Math.cos(angle)),
      };
      const ends = drape.update(frame, t * 1000);
      assert.equal(ends.length, 2);
      for (const { nodes, step, side } of ends) {
        assert.equal(nodes[0].x, 0.258 * side);
        assert.equal(nodes[0].y, -0.04);
        for (let j = 1; j < nodes.length; j++) {
          const n = nodes[j];
          assert.ok(n.z >= chest(n.x, frame.depth));
          assert.ok(n.x * side > 0.15);
          assert.ok(distance(n, nodes[j - 1]) < 1.035 * step);
        }
        const n = nodes.at(-1);
        swing = Math.max(swing, n.x * side - 0.2);
        lift = Math.max(lift, n.z - chest(n.x, frame.depth));
      }
    }
    assert.ok(swing > 0.08);
    assert.ok(lift > 0.06);
  }
});

test("Ends retain inertia, flare on jumping and settle again", () => {
  const drape = createDrape();
  const [start] = drape.update(pose, 0);
  const rest = { ...tip(start) };
  let lift = 0;
  for (let i = 1; i <= 90; i++) {
    const dy = i < 15 ? 90 * Math.sin((Math.PI * i) / 15) : 0;
    const [left] = drape.update({ ...pose, y: pose.y - dy }, (i * 1000) / 30);
    lift = Math.max(lift, tip(left).z - rest.z);
  }
  assert.ok(lift > 0.04);
  assert.ok(distance(tip(start), rest) < 0.06);
});

test("Restart, paused picture, tracking gap and discontinuity drop old momentum", () => {
  const drape = createDrape();
  const baseline = structuredClone(drape.update(pose));
  for (const [stamp, x] of [
    [undefined, 180],
    [500, 180],
    [75, 520],
    [-1, 180],
  ]) {
    drape.reset();
    drape.update(pose, 0);
    const movement = drape.update({ ...pose, x: 224 }, 33);
    assert.ok(Math.abs(tip(movement[0]).x - tip(baseline[0]).x) > 0.03);
    assert.deepEqual(drape.update({ ...pose, x }, stamp), baseline);
  }
  drape.reset();
  assert.deepEqual(drape.update(pose, 100), baseline);
});

test("Crossing ±π does not inject a full turn into the simulation", () => {
  const simulate = (delta) => {
    const drape = createDrape();
    drape.update({ ...pose, yaw: Math.PI - 0.02 }, 0);
    return drape.update({ ...pose, yaw: Math.PI + 0.02 + delta }, 33);
  };
  const a = simulate(0),
    b = simulate(-Math.PI * 2);
  for (const i of [0, 1]) assert.ok(distance(tip(a[i]), tip(b[i])) < 1e-8);
});
