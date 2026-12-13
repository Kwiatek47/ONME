import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { finishKit, cuffTracker } from "../src/clubwear.ts";
import { bindDrape, trimMotion } from "../src/cloth.ts";

async function garment(id) {
  const file = await readFile(
    new URL(`../public/models/${id}.glb`, import.meta.url),
  );
  // Skip only bitmap decoding. Keep the actual Blender skeleton, material
  // groups, UV seams, attributes and target dictionaries under test.
  const loader = new GLTFLoader().register(() => ({
    name: "test_without_images",
    loadTexture: () => Promise.resolve(null),
  }));
  const { scene } = await loader.parseAsync(
    file.buffer.slice(file.byteOffset, file.byteOffset + file.length),
    "",
  );
  const meshes = [];
  scene.traverse((m) => {
    if (m.isSkinnedMesh) meshes.push(m);
  });
  return meshes;
}

for (const id of ["club", "women", "away", "retro", "match"]) {
  test(
    id + " retains rig and valid geometry with revised sleeves",
    async () => {
      const meshes = await garment(id);
      let deformed = 0;
      for (const mesh of meshes) {
        const geo = mesh.geometry,
          pos = geo.getAttribute("position");
        const before = pos.array.slice(),
          skin = geo.getAttribute("skinWeight").array.slice();
        const ao = new Float32Array(pos.count * 3).fill(1);
        finishKit(mesh, id, ao);
        assert.deepEqual(geo.getAttribute("skinWeight").array, skin);
        assert.ok(ao.every((v) => Number.isFinite(v) && v > 0 && v <= 1.05));
        assert.ok(geo.getAttribute("normal").array.every(Number.isFinite));
        assert.ok(geo.getAttribute("uv").array.every(Number.isFinite));
        for (let i = 0; i < pos.count; i++) {
          const d = Math.hypot(
            pos.getX(i) - before[3 * i],
            pos.getY(i) - before[3 * i + 1],
            pos.getZ(i) - before[3 * i + 2],
          );
          assert.ok(d < 0.105);
          if (Math.abs(pos.getX(i)) > 0.239 && d > 0.0003) deformed++;
        }
      }
      assert.ok(deformed > 100);
    },
  );
}

test("drawstrings track forward chest depth, hood swings without moving its attachment", async () => {
  const meshes = await garment("club");
  for (const m of meshes)
    finishKit(
      m,
      "club",
      new Float32Array(m.geometry.getAttribute("position").count * 3).fill(1),
    );
  const points = [];
  for (const m of meshes) {
    const geo = m.geometry,
      trim = geo.getAttribute("trimSwing");
    if (!trim) continue;
    const pos = geo.getAttribute("position"),
      depth = geo.morphAttributes.position[m.morphTargetDictionary.SideDepth];
    for (let i = 0; i < pos.count; i++) {
      if (trim.getX(i) > 0.9) assert.ok(depth.getZ(i) > 0.1);
      if (Math.abs(trim.getX(i)) > 0)
        points.push({ pos, i, k: trim.getX(i), x: pos.getX(i) });
    }
  }
  assert.ok(points.filter((q) => q.k < -0.9).length > 20);
  assert.ok(points.filter((q) => q.k > 0.9).length > 20);
  const drape = bindDrape(meshes, true);
  const g = {
    shoulder: { x: 200, y: 205 },
    hip: { y: 415 },
    height: 210,
    angle: 0,
    yaw: 0,
    span: 155,
    half: [
      [0.55, 0.5, 0.5],
      [0.55, 0.5, 0.5],
    ],
  };
  drape(g, 1000, 0);
  for (let i = 1; i <= 5; i++) drape({ ...g, yaw: 0.14 * i }, 1000 + 33 * i, 0);
  const move = (q) => q.pos.getX(q.i) - q.x;
  assert.ok(points.some((q) => q.k < -0.9 && move(q) > 0.001));
  assert.ok(points.some((q) => q.k > 0.9 && move(q) < -0.001));
  assert.ok(
    points.every((q) => Math.abs(move(q)) <= Math.abs(q.k) * 0.061 + 1e-6),
  );
  drape(g, 2200, 0);
  assert.ok(points.every((q) => Math.abs(move(q)) < 1e-6));
});

test("inertia stays bounded under a fast turn and then settles", () => {
  for (const hoodie of [true, false]) {
    const motion = trimMotion(hoodie);
    let x;
    for (let i = 0; i < 40; i++) {
      x = motion(1 / 60, 5, -18);
      assert.ok(Math.abs(x) <= (hoodie ? 0.031 : 0.06));
    }
    for (let i = 0; i < 200; i++) x = motion(1 / 60, 0, 0);
    assert.ok(Math.abs(x) < 0.0001);
  }
});

test("cuff aims at the wrist from the rendered elbow and forgets stale poses", () => {
  const track = cuffTracker();
  const elbow = new Vector3(0.01, -0.31, 0.04),
    wrist = new Vector3(-0.2, -0.33, 0.16);
  const arm = track(elbow, wrist, 1, 0, 100);
  assert.ok(Math.abs(elbow.clone().add(arm).distanceTo(wrist) - 0.012) < 1e-6);
  assert.ok(track(elbow, new Vector3(), 0, 0, 166).equals(arm));
  const rest = elbow.clone().setLength(0.26);
  assert.ok(track(elbow, wrist, 0.2, 1.3, 172).distanceTo(rest) < 1e-6);
  assert.ok(track(elbow, wrist, 0.2, 0, 355).distanceTo(rest) < 1e-6);
});
