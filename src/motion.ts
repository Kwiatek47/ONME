import type { Landmarks } from "./scan";

// Approximate the shutter footprint from common motion of both large joints.
// A shrug, a bad hip estimate or a turn is not global translation.
export function shutter(prev: Landmarks | undefined, g: Landmarks, ms: number) {
  if (!prev || ms < 12 || ms > 115 || Math.abs(g.yaw - prev.yaw) > 0.2) return;
  const x = g.shoulder.x - prev.shoulder.x,
    y = g.shoulder.y - prev.shoulder.y;
  const u = g.hip.x - prev.hip.x,
    v = g.hip.y - prev.hip.y;
  const common = Math.hypot(x + u, y + v) * 0.5;
  if (
    common < 1 ||
    common > g.height * 0.28 ||
    Math.hypot(x - u, y - v) > common * 0.74
  )
    return;
  const exposure = Math.min(16, ms * 0.55);
  const len = Math.min(g.span * 0.057, (common * exposure) / ms);
  const extent = len * Math.max(0, Math.min(1, (len - 1.6) / 3));
  if (extent < 1.6) return;
  return {
    dx: ((x + u) * 0.5 * extent) / common,
    dy: ((y + v) * 0.5 * extent) / common,
  };
}

// Compose a short symmetric line integral of premultiplied RGBA. No
// previous image is retained, so an old hem cannot ghost after landing.
export function motionLayer(
  target: CanvasRenderingContext2D,
  source: HTMLCanvasElement,
  vector: { dx: number; dy: number },
) {
  const { dx, dy } = vector;
  const steps = Math.min(11, 2 * Math.ceil(Math.hypot(dx, dy) * 0.52) + 1);
  target.clearRect(0, 0, source.width, source.height);
  target.save();
  target.globalCompositeOperation = "lighter";
  target.globalAlpha = 1 / steps;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps - 0.5;
    target.drawImage(source, t * dx, t * dy);
  }
  target.restore();
  return target.canvas;
}
