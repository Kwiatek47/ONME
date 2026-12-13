import {
  BufferGeometry,
  CanvasTexture,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
} from "three";
import type { Product } from "./lib";
import type { Adjustment } from "./pose";
import type { Scan } from "./scan";

import { ambient } from "./removal";
import { trackHead, handCover, type Head } from "./capTrack";
const { sin, cos, PI } = Math;
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(v, hi));

// Crown artwork is a UV wrap with the join behind the head. Panel seams,
// stitching and embroidery therefore disappear around the sides together.
function fabric(bucket: boolean, brim: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 256;
  const c = canvas.getContext("2d")!;
  c.fillStyle = bucket ? (brim ? "#e03e39" : "#fff7fb") : "#dd0b29";
  c.fillRect(0, 0, 1024, 256);
  function seam(x: number, y: number, u: number, v: number) {
    for (const [color, w, d] of [
      ["#38031633", 2, 0],
      ["#ffffff66", 1, 2],
    ] as const) {
      c.strokeStyle = color;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(x + d, y + d);
      c.lineTo(u + d, v + d);
      c.stroke();
    }
  }
  if (brim)
    for (let y = 12; y < 256; y += bucket ? 36 : 24) seam(0, y, 1024, y);
  else {
    seam(0, 243, 1024, 243);
    if (!bucket)
      for (let x = 0; x <= 1024; x += 1024 / 6) {
        seam(x, 0, x, 256);
        for (const side of [-1, 1]) {
          c.strokeStyle = "#ffe5e74d";
          c.setLineDash([3, 3]);
          c.beginPath();
          c.moveTo(x + side * 4, 0);
          c.lineTo(x + side * 4, 256);
          c.stroke();
          c.setLineDash([]);
        }
        if (Math.abs(x - 512) > 170) {
          c.fillStyle = "#77001a";
          c.beginPath();
          c.arc(x + 85, 94, 5, 0, 2 * PI);
          c.fill();
        }
      }
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = "900 64px sans-serif";
    c.translate(512, bucket ? 142 : 170);
    c.scale((bucket ? 218 : 189) / c.measureText("POLSKA").width, 1);
    c.fillStyle = bucket ? "#ce2026" : "#fffdfa";
    if (bucket) {
      c.strokeStyle = "#c52528";
      c.lineWidth = 7;
      c.strokeText("POLSKA", 0, 0);
      c.strokeStyle = "white";
      c.lineWidth = 3;
      c.strokeText("POLSKA", 0, 0);
    }
    c.fillText("POLSKA", 0, 0);
  }
  const pixels = c.getImageData(0, 0, 1024, 256);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = ((((i * 17) ^ (i >> 6)) % 37) - 18) * 0.39;
    for (let j = 0; j < 3; j++) pixels.data[i + j] += grain;
  }
  c.putImageData(pixels, 0, 0);
  c.resetTransform();
  const falloff = c.createLinearGradient(0, 0, 0, 256);
  falloff.addColorStop(0, "#49000d00");
  falloff.addColorStop(0.8, "#49000d08");
  falloff.addColorStop(1, brim ? "#49000d42" : "#49000d28");
  c.fillStyle = falloff;
  c.fillRect(0, 0, 1024, 256);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return new MeshLambertMaterial({ map: tex, side: DoubleSide });
}

function shape(bucket: boolean) {
  const hat = new Group();
  const crown = fabric(bucket, false),
    brim = fabric(bucket, true);
  const trim = new MeshLambertMaterial({
    color: bucket ? 0xbf272a : 0x9d001b,
    side: DoubleSide,
  });
  // Distances are multiples of head width. Local +Z points towards the
  // nose, +Y towards the crown. The visor has a separate curved underside.
  function grid(
    mat: MeshLambertMaterial,
    n: number,
    m: number,
    sample: (u: number, v: number) => number[],
  ) {
    const pos: number[] = [],
      uv: number[] = [],
      idx: number[] = [];
    for (let j = 0; j <= m; j++)
      for (let i = 0; i <= n; i++) {
        const u = i / n,
          v = j / m;
        pos.push(...sample(u, v));
        uv.push(u, v);
        const k = j * (n + 1) + i;
        if (i < n && j < m)
          idx.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1);
      }
    const geometry = new BufferGeometry();
    geometry.setIndex(idx);
    geometry.setAttribute("position", new Float32BufferAttribute(pos, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
    geometry.computeVertexNormals();
    hat.add(new Mesh(geometry, mat));
  }
  grid(crown, 72, 18, (u, v) => {
    const a = 2 * PI * (u - 0.5);
    const r = bucket
      ? (1 - 0.12 * v) * Math.sqrt(1 - clamp((v - 0.88) / 0.12, 0, 1) ** 2)
      : Math.sqrt(1 - v ** 2.2) * (1 - 0.018 * cos(3 * a) ** 12);
    const base = bucket ? 0.35 : 0.19 + 0.09 * cos(a);
    // Tension gathers near the lower band; crown stays taut.
    const gather =
      0.009 *
      (sin(15 * a + v * 3) + 0.55 * cos(21 * a - 2 * v)) *
      sin(PI * v) ** 0.5 *
      (1 - v);
    return [
      0.51 * (r + gather) * sin(a),
      base + (0.8 - base) * v,
      0.58 * (r + gather) * cos(a),
    ];
  });
  if (bucket) {
    const rim = (u: number, v: number) => {
      const a = 2 * PI * (u - 0.5),
        r = 1.33 - 0.34 * v;
      return [
        0.51 * r * sin(a),
        0.16 + 0.2 * v + 0.022 * (1 - v) * sin(3 * a + 0.3),
        0.58 * r * cos(a),
      ];
    };
    grid(brim, 72, 8, rim);
    grid(trim, 72, 1, (u, v) => {
      const p = rim(u, 0);
      p[1] -= 0.012 * v;
      return p;
    });
  } else {
    const bill = (u: number, v: number) => {
      const t = 2 * u - 1;
      const x = t * (0.425 - 0.089 * v ** 5);
      const arch = Math.sqrt(1 - (x / 0.51) ** 2);
      const z =
        0.56 * arch * (1 - v) + (0.93 - 0.128 * t * t - 0.029 * t ** 10) * v;
      return [x, 0.19 + 0.09 * arch - 0.085 * v - 0.065 * t * t * v, z];
    };
    grid(brim, 48, 12, bill);
    grid(trim, 72, 1, (u, v) => {
      const i = u * 72;
      const p =
        i < 12
          ? bill(0, i / 12)
          : i > 60
            ? bill(1, (72 - i) / 12)
            : bill((i - 12) / 48, 1);
      p[1] -= 0.021 * v;
      return p;
    });
    const button = new Mesh(
      new SphereGeometry(0.045, 16, 8),
      new MeshLambertMaterial({ color: 0xb60722 }),
    );
    button.position.y = 0.8;
    button.scale.y = 0.5;
    hat.add(button);
  }
  return hat;
}

const pixels = 256,
  extent = 1.2;
function studio(gl: WebGL2RenderingContext) {
  const renderer = new WebGLRenderer({
    canvas: gl.canvas as HTMLCanvasElement,
    context: gl,
    alpha: true,
    antialias: true,
  });
  renderer.setSize(pixels, pixels, false);
  const camera = new PerspectiveCamera(
    (2 * Math.atan(extent / 8) * 180) / PI,
    1,
    1,
    16,
  );
  camera.position.z = 8;
  const scene = new Scene(),
    root = new Group();
  const key = new DirectionalLight(0xfffaf7),
    fill = new HemisphereLight(0xfffcfb, 0xd4cdd4);
  key.position.set(-2, 3, 3);
  const skull = new Mesh(
    new SphereGeometry(1, 32, 18),
    new MeshBasicMaterial({ colorWrite: false }),
  );
  skull.scale.set(0.445, 0.6, 0.52);
  skull.renderOrder = -1;
  root.add(skull);
  scene.add(root, key, fill);
  const models = new Map<boolean, Group>();
  let last: Head | undefined,
    wasBucket = false;
  return {
    draw(head: Head, bucket: boolean) {
      // Position and size are applied on the destination canvas. Reuse
      // the transparent render when only the user's position changed.
      if (gl.isContextLost()) {
        last = undefined;
        return;
      }
      if (
        last &&
        wasBucket === bucket &&
        Math.abs(head.yaw - last.yaw) < 0.012 &&
        Math.abs(head.pitch - last.pitch) < 0.009 &&
        Math.abs(head.roll - last.roll) < 0.009 &&
        Math.abs(head.light - last.light) < 0.012
      )
        return renderer.domElement;
      last = head;
      wasBucket = bucket;
      if (!models.has(bucket)) {
        const model = shape(bucket);
        models.set(bucket, model);
        root.add(model);
      }
      models.forEach((v, k) => (v.visible = k === bucket));
      root.rotation.set(head.pitch, head.yaw, -head.roll, "ZYX");
      const brightness = head.light;
      key.intensity = 2.66 * brightness;
      fill.intensity = 1.38 * brightness;
      renderer.render(scene, camera);
      return renderer.domElement;
    },
    dispose() {
      scene.traverse((m) => {
        if (!(m instanceof Mesh)) return;
        m.geometry.dispose();
        m.material.map?.dispose();
        m.material.dispose();
      });
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

function composite() {
  const copy = document.createElement("canvas"),
    mask = document.createElement("canvas");
  copy.width = copy.height = pixels;
  mask.width = mask.height = 144;
  const c = copy.getContext("2d")!,
    m = mask.getContext("2d")!;
  const alpha = m.createImageData(144, 144);
  return (
    frame: HTMLCanvasElement,
    test: (a: number, b: number) => boolean,
    x: number,
    y: number,
    w: number,
  ) => {
    const step = (2 * extent * w) / 144;
    for (let j = 0; j < 144; j++)
      for (let i = 0; i < 144; i++)
        alpha.data[(j * 144 + i) * 4 + 3] = test(
          x + (i - 71.5) * step,
          y + (j - 71.5) * step,
        )
          ? 255
          : 0;
    m.putImageData(alpha, 0, 0);
    c.globalCompositeOperation = "copy";
    c.drawImage(frame, 0, 0);
    c.globalCompositeOperation = "destination-out";
    c.drawImage(mask, 0, 0, pixels, pixels);
    return copy;
  };
}

export function createCap() {
  let stage: ReturnType<typeof studio> | undefined;
  let previous: Head | undefined;
  let cut: ReturnType<typeof composite> | undefined;
  let unavailable = false;
  return {
    draw(
      ctx: CanvasRenderingContext2D,
      p: Product,
      g: Scan,
      fit: Adjustment,
      now?: number,
    ) {
      // Match the jersey and scarf light meter in linear colour space.
      const m = g.contour?.camera ? g.contour : g.mask;
      const light = m?.camera ? ambient(m.data, m.camera)?.exposure : undefined;
      const head = trackHead(
        g,
        now ?? performance.now(),
        now === undefined ? undefined : previous,
        light,
      );
      if (!head) return null;
      if (unavailable) return false;
      previous = head;
      if (!stage) {
        const gl = document.createElement("canvas").getContext("webgl2", {
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
        });
        if (!gl) {
          unavailable = true;
          return false;
        }
        stage = studio(gl);
      }
      const w = head.width * fit.scale * (1 + head.loft);
      const bucket = p.id === "bucket";
      let frame = stage.draw(head, bucket);
      if (!frame) return false;
      const y = head.y + g.height * fit.shift;
      const hand = handCover(g, head.x, y, w);
      if (hand) {
        cut ??= composite();
        frame = cut(frame, hand, head.x, y, w);
      }
      ctx.save();
      ctx.translate(head.x, y);
      ctx.scale(w, w);
      ctx.save();
      ctx.rotate(head.roll);
      ctx.translate(0, -0.205 + head.pitch * 0.45 * cos(head.yaw));
      ctx.scale(0.48, 0.16);
      const shadow = ctx.createRadialGradient(0, 0, 0.1, 0, 0, 1);
      shadow.addColorStop(0, "#230e105e");
      shadow.addColorStop(1, "#230e1000");
      ctx.fillStyle = shadow;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.drawImage(frame, -extent, -extent, 2 * extent, 2 * extent);
      ctx.restore();
      return true;
    },
    reset() {
      previous = undefined;
      cut = undefined;
      stage?.dispose();
      stage = undefined;
      unavailable = false;
    },
  };
}
