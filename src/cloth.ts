import type { SkinnedMesh } from "three";
import type { Scan } from "./scan";

// Position-based cloth cage in garment coordinates (metres). The upper
// yoke is fixed to the skeleton. Each grid point has a spring to the
// authored drape and links along and around the body. Project penetrations
// onto a stack of elliptical body sections before binding the GLB to it.
const rows = 10,
  cols = 20,
  stride = cols * 3,
  count = (rows + 1) * stride;
const limit = (n: number, v: number) => Math.min(v, Math.max(-v, n));
export const node = (i: number, j: number) =>
  i * stride + ((j + cols) % cols) * 3;
const length = (i: number, j: number, p: Float32Array) =>
  Math.hypot(p[i] - p[j], p[i + 1] - p[j + 1], p[i + 2] - p[j + 2]);
export function clothCage(hoodie: boolean) {
  const rest = new Float32Array(count),
    x = rest.slice(),
    old = rest.slice(),
    shift = rest.slice();
  const rx: number[] = [],
    rz: number[] = [],
    links: number[] = [];
  const size = hoodie ? 1.08 : 1;
  for (let y = 0; y <= rows; y++) {
    const t = y / rows;
    const waist = Math.exp(-((t - 0.61) ** 2) / 0.048);
    rx.push((0.232 - 0.016 * waist) * size);
    rz.push((0.134 - 0.018 * waist) * size);
    for (let j = 0; j < cols; j++) {
      const a = (j * 2 * Math.PI) / cols,
        i = node(y, j);
      rest[i] = rx[y] * Math.sin(a);
      rest[i + 1] = -t * (hoodie ? 0.706 : 0.674);
      rest[i + 2] = rz[y] * Math.cos(a);
    }
  }
  x.set(rest);
  old.set(rest);
  for (let row = 3; row <= rows; row++)
    for (let j = 0; j < cols; j++) {
      const i = node(row, j);
      for (const k of [
        node(row - 1, j),
        node(row, j + 1),
        node(row - 1, j + 1),
        node(row - 1, j - 1),
      ]) {
        links.push(i, k, length(i, k, rest));
      }
    }
  const wallX = new Float32Array(rows + 1),
    wallZ = wallX.slice();
  function step(
    dt: number,
    ax: number,
    az: number,
    turn: number,
    loose: number,
    width: number,
    waist: number,
    depth: number,
  ) {
    const drag = Math.exp(-dt * (hoodie ? 11 : 8));
    const ease = limit(loose, 0.3);
    const start = node(3, 0);
    for (let row = 3; row <= rows; row++) {
      const t = row / rows,
        k = 1 - Math.min(1, Math.abs(t - 0.34) * 2.5);
      const fullness = limit(
        k * (width - 1.09) + (1 - k) * (waist - 1.03),
        0.17,
      );
      const gap = Math.min(
        0.037,
        Math.max(
          0.006,
          0.013 + ease * 0.032 - fullness * 0.041 + 0.014 * t * t,
        ),
      );
      wallX[row] = rx[row] - gap;
      // The SideDepth shape key is applied after displacement. Express
      // clearance in the same rest coordinates as the solver.
      wallZ[row] = rz[row] - gap / Math.max(1, depth);
      for (let j = 0; j < cols; j++) {
        const i = node(row, j);
        for (let axis = 0; axis < 3; axis++) {
          const a = i + axis,
            cur = x[a],
            vel = (cur - old[a]) * drag;
          const force =
            axis === 1
              ? -9.81
              : axis === 0
                ? ax - turn * rest[i + 2]
                : az + turn * rest[i];
          x[a] =
            cur +
            vel +
            dt * dt * (force - (cur - rest[a]) * (hoodie ? 78 : 54));
          old[a] = cur;
        }
      }
    }
    for (let pass = 0; pass < 4; pass++) {
      for (let z = 0; z < links.length; z += 3) {
        const i = links[z],
          k = links[z + 1];
        const dx = x[i] - x[k],
          dy = x[i + 1] - x[k + 1],
          dz = x[i + 2] - x[k + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const fraction =
          (1 - links[z + 2] / Math.max(0.0001, d)) * (hoodie ? 0.82 : 0.7);
        const f = fraction * (k < start ? 1 : 0.5);
        x[i] -= dx * f;
        x[i + 1] -= dy * f;
        x[i + 2] -= dz * f;
        if (k >= start) {
          x[k] += dx * f;
          x[k + 1] += dy * f;
          x[k + 2] += dz * f;
        }
      }
      for (let i = start; i < count; i += 3) {
        const row = Math.floor(i / stride);
        const r2 = (x[i] / wallX[row]) ** 2 + (x[i + 2] / wallZ[row]) ** 2;
        if (r2 < 1) {
          const f = 1 / Math.sqrt(Math.max(0.0001, r2));
          x[i] *= f;
          x[i + 2] *= f;
        }
      }
    }
    for (let i = start; i < count; i++) shift[i] = limit(x[i] - rest[i], 0.046);
  }
  function reset() {
    x.set(rest);
    old.set(rest);
    shift.fill(0);
  }
  return { step, shift, reset, rest, x, wallX, wallZ };
}

// A loose hem rises briefly when a rapid ascent slows down. Track only
// common vertical motion, in torso lengths/s. A stray hip or a shrug
// cannot load the response. The rise is in rig metres, independent of SKU.
export function hemMotion() {
  let impulse = 0,
    rise = 0;
  return (dt: number, shoulders: number, pelvis: number) => {
    if (
      !(dt > 0 && dt < 0.2) ||
      Math.max(Math.abs(shoulders), Math.abs(pelvis)) > 0.48
    ) {
      impulse = rise = 0;
      return 0;
    }
    const up = Math.min(shoulders, pelvis) / dt;
    const down = Math.min(-shoulders, -pelvis) / dt;
    const gain = Math.min(3, Math.max(0, up - 1.65));
    const drag = down > 1 ? 12 : gain > 0 ? 1.6 : 4;
    impulse = Math.min(
      0.115,
      impulse * Math.exp(-dt * drag) + gain * dt * 0.28,
    );
    rise += (impulse - rise) * (1 - Math.exp(-dt * 20));
    return rise;
  };
}

// Small-angle pendulum in the plane of the chest. Drive it with the
// same inertial samples as the torso cage. A folded hood has more drag
// and less clearance than a free drawstring.
export function trimMotion(hood: boolean) {
  const arm = hood ? -0.175 : 0.15,
    length = hood ? 0.33 : 0.24,
    cap = hood ? 0.031 : 0.06;
  let x = 0,
    speed = 0;
  return (dt: number, lateral: number, turn: number) => {
    if (!(dt > 0 && dt <= 0.1)) {
      x = speed = 0;
      return 0;
    }
    const restoring = (9.81 / length + (hood ? 51 : 0)) * x;
    speed =
      (speed + (lateral - turn * arm - restoring) * dt) *
      Math.exp(-dt * (hood ? 13 : 5.7));
    x = limit(x + dt * speed, cap);
    if (Math.abs(x) >= cap) speed = 0;
    return x;
  };
}

export function bindDrape(meshes: SkinnedMesh[], hoodie: boolean) {
  const cage = clothCage(hoodie);
  const movement = hemMotion();
  const hood = trimMotion(true),
    cords = trimMotion(false);
  const trims: {
    attr: ReturnType<SkinnedMesh["geometry"]["getAttribute"]>;
    map: number[];
  }[] = [];
  // Precompute bilinear coordinates only once. Avoid deforming the
  // articulated sleeves, raised hood and collar with the torso fabric.
  const bindings = meshes.flatMap((mesh) => {
    const attr = mesh.geometry.getAttribute("position"),
      skin = mesh.geometry.getAttribute("skinIndex");
    const weights = mesh.geometry.getAttribute("skinWeight");
    const map: number[] = [];
    const trim = mesh.geometry.getAttribute("trimSwing");
    const free: number[] = [];
    for (let i = 0; i < attr.count; i++) {
      const swing = trim?.getX(i);
      if (swing) {
        free.push(i, swing, attr.getX(i), attr.getY(i));
        continue;
      }
      const v = (-attr.getY(i) / (hoodie ? 0.706 : 0.674)) * rows;
      if (v <= 2) continue;
      let arm = false;
      for (let k = 0; k < 4; k++) {
        if (
          weights.getComponent(i, k) > 0.0001 &&
          /Arm|Fore/.test(mesh.skeleton.bones[skin.getComponent(i, k)].name)
        )
          arm = true;
      }
      if (arm) continue;
      const px = attr.getX(i),
        pz = attr.getZ(i);
      const col =
        (Math.atan2(px / 0.224, (pz - 0.006) / 0.128) / (2 * Math.PI) + 1) *
        cols;
      const a = Math.floor(col),
        b = Math.min(rows - 1, Math.floor(v)),
        u = col - a,
        t = Math.min(1, v - b);
      // Smoothly gather below the rib cage without moving the print.
      const lower = Math.max(0, Math.min(1, (v / rows - 0.42) / 0.58));
      const weight = lower * lower * (3 - 2 * lower);
      map.push(
        i,
        node(b, a),
        node(b, a + 1),
        u,
        t,
        px,
        attr.getY(i),
        pz,
        weight,
      );
    }
    if (free.length) trims.push({ attr, map: free });
    return map.length ? [{ attr, map }] : [];
  });
  let last = 0,
    px = 0,
    py = 0,
    hipY = 0,
    rotation = 0,
    velocity = 0,
    spin = 0;
  function apply(lift: number, hoodX: number, cordX: number) {
    for (const { attr, map } of trims) {
      for (let j = 0; j < map.length; j += 4) {
        const w = map[j + 1],
          back = w < 0,
          x = back ? hoodX : cordX;
        // The end rises along the arc, with zero displacement at the seam.
        attr.setX(map[j], map[j + 2] + x * Math.abs(w));
        attr.setY(
          map[j],
          map[j + 3] +
            ((x * x) / (back ? 0.66 : 0.48) + lift * (back ? 0.39 : 0.18)) *
              Math.abs(w),
        );
      }
      attr.needsUpdate = true;
    }
    const d = cage.shift;
    for (const { attr, map } of bindings) {
      for (let i = 0; i < map.length; i += 9) {
        const a = map[i + 1],
          b = map[i + 2],
          u = map[i + 3],
          t = map[i + 4];
        for (let k = 0; k < 3; k++) {
          const upper = d[a + k] + (d[b + k] - d[a + k]) * u;
          const lower =
            d[a + stride + k] + (d[b + stride + k] - d[a + stride + k]) * u;
          attr.setComponent(
            map[i],
            k,
            map[i + 5 + k] +
              upper +
              (lower - upper) * t +
              (k === 1 ? lift * map[i + 8] : 0),
          );
        }
      }
      attr.needsUpdate = true;
    }
  }
  return (g: Scan, time: number, loose: number) => {
    const delta = (time - last) * 0.001;
    let lift = 0,
      hoodX = 0,
      cordX = 0;
    if (
      !last ||
      delta > 0.28 ||
      delta <= 0 ||
      Math.abs(px - g.shoulder.x) > g.span * 0.5
    ) {
      cage.reset();
      movement(0, 0, 0);
      hood(0, 0, 0);
      cords(0, 0, 0);
      velocity = spin = 0;
    } else {
      const dt = Math.max(0.016, delta);
      lift = movement(
        dt,
        (py - g.shoulder.y) / g.height,
        (hipY - g.hip.y) / g.height,
      );
      const next = limit((0.4 * (g.shoulder.x - px)) / (g.span * dt), 1.6);
      const omega = limit((g.yaw - rotation) / dt, 5.5);
      const a = limit((velocity - next) / dt, 5);
      const turn = limit((omega - spin) / dt, 19);
      const side = a + 9.81 * Math.sin(g.angle);
      const n = Math.min(6, Math.ceil(dt * 60));
      for (let k = 0; k < n; k++) {
        if (trims.length) {
          const local = side * Math.cos(g.yaw);
          hoodX = hood(dt / n, local, turn);
          cordX = cords(dt / n, local, turn);
        }
        cage.step(
          1 / 60,
          side * Math.cos(g.yaw),
          side * Math.sin(g.yaw),
          turn,
          loose,
          g.half[0][0] + g.half[1][0],
          g.half[0][2] + g.half[1][2],
          g.depthScale ?? 1,
        );
      }
      velocity = next;
      spin = omega;
    }
    last = time;
    px = g.shoulder.x;
    py = g.shoulder.y;
    hipY = g.hip.y;
    rotation = g.yaw;
    apply(lift * (hoodie ? 0.48 : 1), hoodX, cordX);
  };
}
