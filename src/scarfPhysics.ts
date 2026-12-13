// Local axes in anatomical shoulder widths: right, down, forward.
// Each end is a chain of inextensible links sliding on a rounded chest.
export type ScarfPose = {
  x: number;
  y: number;
  span: number;
  yaw: number;
  lean: number;
  depth: number;
  size: number;
};
export type Knot = { x: number; y: number; z: number };
const links = 17;
const limit = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));
export function chest(x: number, depth: number) {
  return depth * Math.sqrt(Math.max(0.12, 1 - (x / 0.58) ** 2));
}
function makeEnd(side: number, pose: ScarfPose) {
  const step = (pose.size * (side < 0 ? 1.44 : 1.55)) / links;
  const nodes = Array.from({ length: links + 1 }, (_, i) => {
    const t = i / links;
    const x = side * (0.258 - 0.058 * t + 0.016 * Math.sin(t * 5));
    const z = chest(x, pose.depth) + 0.016;
    return { x, y: -0.04 + step * i, z };
  });
  return { nodes, prev: nodes.map((n) => ({ ...n })), side, step };
}
export function createDrape() {
  let last: ScarfPose | undefined, time: number | undefined;
  let priorStep = 0;
  let ends: ReturnType<typeof makeEnd>[] = [];
  function reset() {
    last = undefined;
    time = undefined;
    ends = [];
    priorStep = 0;
  }
  function update(pose: ScarfPose, now?: number) {
    const dt = ((now ?? 0) - (time ?? 0)) / 1000;
    const dx = (pose.x - (last?.x ?? pose.x)) / pose.span,
      dy = (pose.y - (last?.y ?? pose.y)) / pose.span;
    const turn = pose.yaw - (last?.yaw ?? pose.yaw);
    const da = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (
      !last ||
      time === undefined ||
      now === undefined ||
      dt < 0 ||
      dt > 0.22 ||
      Math.hypot(dx, dy) > 0.68 ||
      Math.abs(da) > 1.35 ||
      Math.abs(pose.span / last.span - 1) > 0.25 ||
      last.size !== pose.size
    ) {
      priorStep = 0;
      ends = [makeEnd(-1, pose), makeEnd(1, pose)];
    } else if (dt > 0) {
      // Substep at approximately 90 Hz, distributing measured anchor
      // movement over all steps. Both current and previous positions must
      // be transformed so acceleration, not velocity, drives the swing.
      const count = Math.ceil(dt * 90 - 1e-5),
        h = dt / count;
      const a = da / count,
        c = Math.cos(a),
        s = Math.sin(a);
      const tx = (dx * Math.cos(pose.yaw)) / count,
        tz = (dx * Math.sin(pose.yaw)) / count,
        ty = dy / count;
      const drag = Math.exp(-5.3 * h);
      const flutter = Math.min(11, Math.abs(dy / dt) ** 2 * 1.1);
      for (let k = 0; k < count; k++) {
        const damping = drag * (priorStep ? Math.min(h / priorStep, 1.8) : 1);
        priorStep = h;
        for (const { nodes, prev, side, step } of ends) {
          for (let i = 1; i <= links; i++) {
            const t = i / links,
              n = nodes[i],
              old = prev[i];
            const vx = (n.x - old.x) * damping,
              vy = (n.y - old.y) * damping,
              vz = (n.z - old.z) * damping;
            const free = 0.55 * Math.sqrt(t);
            const x = n.x - free * (tx + n.x * (1 - c) + n.z * s);
            const y = n.y - t * ty;
            const z = n.z - free * (tz + n.z * (1 - c) - n.x * s);
            old.x = x;
            old.y = y;
            old.z = z;
            // Shoulder friction invites each end back toward its own side.
            const rest =
              side * (0.258 - 0.058 * t + 0.016 * Math.sin(t * 5)) -
              pose.lean * t * 0.35;
            n.x = x + vx + h * h * 32 * (rest - x);
            n.y = y + vy + h * h * 23;
            n.z =
              z +
              vz +
              h *
                h *
                (52 * (chest(n.x, pose.depth) + 0.016 - z) -
                  1.5 +
                  flutter * t * t);
          }
          nodes[0].z = chest(nodes[0].x, pose.depth) + 0.016;
          for (let pass = 0; pass < 6; pass++) {
            for (let i = 1; i <= links; i++) {
              const n = nodes[i],
                b = nodes[i - 1];
              const x = n.x - b.x,
                y = n.y - b.y,
                z = n.z - b.z;
              const correction = 1 - step / Math.max(1e-6, Math.hypot(x, y, z));
              const delta = i === 1 ? correction : correction * 0.5;
              n.x -= x * delta;
              n.y -= y * delta;
              n.z -= z * delta;
              if (i !== 1) {
                b.x += x * delta;
                b.y += y * delta;
                b.z += z * delta;
              }
            }
            for (let i = 1; i <= links; i++) {
              const n = nodes[i];
              // Bend resistance of a knit ribbon. Without this opposing
              // folds alternate at the link frequency during a jump.
              if (i < links) {
                const a = nodes[i - 1],
                  b = nodes[i + 1];
                n.x += 0.048 * (a.x + b.x - 2 * n.x);
                n.z += 0.048 * (a.z + b.z - 2 * n.z);
              }
              n.x = side * limit(side * n.x, 0.153 * pose.size, 0.49);
              n.z = limit(
                n.z,
                chest(n.x, pose.depth) + 0.016,
                pose.depth + 0.26,
              );
              n.y = Math.max(n.y, nodes[i - 1].y + step * 0.32);
            }
          }
          // Shock propagation from the pinned root: limit residual tensile
          // strain on take-off without forcing a slack chain straight.
          for (let i = 1; i <= links; i++) {
            const n = nodes[i],
              b = nodes[i - 1];
            const x = n.x - b.x,
              y = n.y - b.y,
              z = n.z - b.z;
            const ratio = (1.018 * step) / Math.hypot(x, y, z);
            if (ratio < 1) {
              n.x = b.x + x * ratio;
              n.y = b.y + y * ratio;
              n.z = Math.max(b.z + z * ratio, chest(n.x, pose.depth) + 0.016);
            }
          }
        }
      }
    }
    last = pose;
    time = now;
    return ends;
  }
  return { reset, update };
}
