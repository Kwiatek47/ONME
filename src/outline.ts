import { completeFabric } from "./removal";
import { region, type Box, type Mask, type Landmarks } from "./scan";
import { makeMatte, snapArm } from "./matte";

// Pair a semantic result with the exact camera crop sent to its worker.
// Recheck the contour in current pixels even when the last pose is close.
export function makeOutline() {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const matte = makeMatte();
  let trained = false;
  function sample(input: HTMLCanvasElement, box: Box, w: number, h: number) {
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(input, box.x, box.y, box.width, box.height, 0, 0, w, h);
    return ctx.getImageData(0, 0, w, h).data;
  }
  function learn(input: HTMLCanvasElement, box: Box) {
    const w = 128,
      h = 176,
      d = sample(input, box, w, h);
    return (m: Mask) => {
      matte.learn(d, w, h, m);
      trained = true;
    };
  }
  function infer(
    input: HTMLCanvasElement,
    g: Landmarks,
    mask?: Mask,
    hat = false,
    longSleeve = false,
  ): Mask | undefined {
    if (!trained) return mask;
    const box = mask ?? region(g, input.width, input.height, hat);
    if (!mask && longSleeve) {
      const pad = g.span * 0.19;
      const right = Math.min(input.width, box.x + box.width + pad);
      box.x = Math.max(0, box.x - pad);
      box.width = right - box.x;
    }
    const w = mask?.w ?? Math.min(216, Math.round(box.width));
    const h =
      mask?.h ?? Math.min(336, Math.round((w * box.height) / box.width));
    const camera = sample(input, box, w, h);
    const data = matte.apply(
      camera,
      w,
      h,
      mask?.data,
      (x, y) => {
        const px = box.x + ((x + 0.5) * box.width) / w,
          py = box.y + ((y + 0.5) * box.height) / h;
        if (py < g.shoulder.y || py > g.shoulder.y + g.height * 0.36)
          return false;
        for (const j of [11, 12]) {
          const a = g.points[j],
            b = g.points[j + 2],
            wrist = g.points[j + 4];
          if (wrist.visibility > 0.45 && wrist.y < b.y + g.span * 0.11)
            return false;
          if (b.visibility < 0.62 || py > b.y - 0.05 * g.span) continue;
          const u = (py - a.y) / Math.max(1, b.y - a.y);
          if (
            u >= 0 &&
            u < 0.92 &&
            Math.abs(px - a.x - u * (b.x - a.x)) < g.span * 0.22
          )
            return true;
        }
        return false;
      },
      (x, y) => {
        // Only protect the interior of a projected shirt. Outside the arms
        // the same colour must still trim the projected mesh to the body.
        const t =
          (box.y + ((y + 0.5) * box.height) / h - g.shoulder.y) / g.height;
        if (t < -0.145 || t > 1.12) return false;
        const half =
          t < 0.035
            ? 0.21 + 0.37 * Math.sqrt(Math.max(0, (t + 0.145) / 0.18))
            : 0.58 - 0.13 * Math.min(1, Math.max(0, (t - 0.18) / 0.18));
        const px = box.x + ((x + 0.5) * box.width) / w;
        return (
          Math.abs(px - g.at(t).x) < g.span * half * (0.58 + 0.42 * g.facing)
        );
      },
    );
    completeFabric(data, camera, w, h, (g.span * w) / box.width);
    snapArm(data, camera, w, h, (g.span * w) / box.width);
    return { ...box, w, h, data, camera };
  }
  return {
    learn,
    infer,
    reset: () => {
      trained = false;
      matte.reset();
    },
  };
}
