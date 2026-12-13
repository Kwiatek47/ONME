import { ambient } from "./removal";
import { cuffTracker, finishKit } from "./clubwear";
import { bindDrape } from "./cloth";
import {
  LinearFilter,
  LinearMipmapLinearFilter,
  DoubleSide,
  Float32BufferAttribute,
  Scene,
  Group,
  Vector3,
  Quaternion,
  Matrix4,
  Bone,
  Mesh,
  WebGLRenderer,
  SkinnedMesh,
  PerspectiveCamera,
  DirectionalLight,
  HemisphereLight,
  MeshStandardMaterial,
  MeshLambertMaterial,
  MeshBasicMaterial,
  SphereGeometry,
  SRGBColorSpace,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { cuffExtension, clamp, type Scan, type Box } from "./scan";
import { hemFit, tailoredShape, type Measurements } from "./sizing";
import type { Product } from "./lib";
import type { Adjustment } from "./pose";

const v = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const Y = v(0, 1, 0);
const loader = new GLTFLoader();
type Model = {
  root: Group;
  meshes: SkinnedMesh[];
  bind: Map<Bone, Quaternion>;
  base: MeshStandardMaterial[];
  quick: MeshLambertMaterial[];
  drape?: ReturnType<typeof bindDrape>;
};
function release(model: Model) {
  model.quick.forEach((mat) => mat.dispose());
  for (const [i, mesh] of model.meshes.entries()) {
    const material = model.base[i];
    for (const tex of [material.map, material.normalMap]) {
      tex?.dispose();
      tex?.image?.close?.();
    }
    material.dispose();
    mesh.geometry.dispose();
    mesh.skeleton.dispose();
  }
}
async function load(path: string): Promise<Model> {
  const sku = path.match(
    /(?:^|\/)(club|away|women|retro|match)\.glb(?:$|[?#])/,
  )?.[1];
  const { scene: root } = await loader.loadAsync(path);
  const meshes: SkinnedMesh[] = [];
  const bind = new Map<Bone, Quaternion>();
  root.traverse((obj) => {
    if (obj instanceof SkinnedMesh) {
      obj.frustumCulled = false;
      meshes.push(obj);
    }
    if (obj instanceof Bone) bind.set(obj, obj.quaternion.clone());
  });
  if (!meshes.length || !root.getObjectByName("Arm_R"))
    throw Error("Brak szkieletu");
  // Add a relative rear-neck morph to the existing Blender rig before
  // shader compilation. The original targets, seam UVs and binds are kept.
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const dict = mesh.morphTargetDictionary,
      weights = mesh.morphTargetInfluences;
    const morph = geometry.morphAttributes;
    if (
      !geometry.morphTargetsRelative ||
      !dict ||
      dict.Neckline === undefined ||
      !weights ||
      !morph.position
    )
      continue;
    const pos = geometry.getAttribute("position");
    const delta = new Float32Array(pos.count * 3);
    const ao = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i),
        y = pos.getY(i),
        z = pos.getZ(i);
      // Soft contact shading in rig coordinates. Each vertex keeps its
      // value through skinning, unlike a shadow drawn on the video.
      const axilla =
        ((Math.abs(x) - 0.194) / 0.057) ** 2 +
        ((y + 0.092) / 0.111) ** 2 +
        ((z - 0.002) / 0.102) ** 2;
      const underChin =
        (x / 0.087) ** 2 +
        ((y - 0.026) / 0.037) ** 2 +
        ((z - 0.092) / 0.044) ** 2;
      const light = 1 - 0.19 * Math.exp(-axilla) - 0.14 * Math.exp(-underChin);
      ao.fill(light, 3 * i, 3 * i + 3);
      if (y < -0.075 || Math.abs(x) > 0.2 || z > 0.075) continue;
      const smooth = (a: number) => {
        const t = clamp(a, 0, 1);
        return t * t * (3 - 2 * t);
      };
      delta[i * 3 + 1] =
        0.034 *
        smooth((y + 0.075) / 0.14) *
        smooth((0.2 - Math.abs(x)) / 0.117) *
        smooth((0.075 - z) / 0.105);
    }
    if (sku) finishKit(mesh, sku, ao);
    if (!geometry.hasAttribute("color"))
      geometry.setAttribute("color", new Float32BufferAttribute(ao, 3));
    dict.Nape = weights.length;
    weights.push(0);
    morph.position.push(new Float32BufferAttribute(delta, 3));
    if (morph.normal)
      morph.normal.push(
        new Float32BufferAttribute(new Float32Array(delta.length), 3),
      );
  }
  const base = meshes.map((mesh) => mesh.material as MeshStandardMaterial);
  for (const material of base) {
    for (const tex of [material.map, material.normalMap]) {
      if (!tex) continue;
      tex.magFilter = LinearFilter;
      tex.minFilter = LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 1;
      tex.needsUpdate = true;
    }
  }
  const quick = base.map(
    ({ map, side, color }) => new MeshLambertMaterial({ map, side, color }),
  );
  meshes.forEach((mesh, i) => {
    if (mesh.geometry.hasAttribute("color"))
      base[i].vertexColors = quick[i].vertexColors = true;
  });
  return { root, meshes, bind, base, quick };
}
const unit = new SphereGeometry(1, 16, 12);
const invisible = new MeshBasicMaterial({
  colorWrite: false,
  depthWrite: true,
});
function collider() {
  const m = new Mesh(unit, invisible);
  m.renderOrder = -5;
  return m;
}
function limb(mesh: Mesh, start: Vector3, end: Vector3, r: number) {
  const d = end.clone().sub(start);
  mesh.position.copy(start).lerp(end, 0.5);
  mesh.scale.set(r, d.length() / 2 + r * 0.45, r);
  mesh.quaternion.setFromUnitVectors(Y, d.normalize());
}
function target(model: Model, name: string, axis: Vector3, minScale = 0.79) {
  const bone = model.root.getObjectByName(name) as Bone;
  const rest = model.bind.get(bone)!;
  const base = Y.clone().applyQuaternion(rest);
  // Stretch along the bone, keeping the cross section circular.
  const length = name.startsWith("Arm_") ? 0.333 : 0.285;
  bone.scale.y = clamp(axis.length() / length, minScale, 1.26);
  const direction = axis.clone().normalize();
  const q = new Quaternion().setFromUnitVectors(base, direction);
  bone.quaternion.copy(q).multiply(rest);
  return bone.quaternion.clone();
}
function shape(m: Model, name: string, value: number) {
  for (const mesh of m.meshes) {
    const index = mesh.morphTargetDictionary?.[name];
    if (index !== undefined)
      mesh.morphTargetInfluences![index] = clamp(value, -1, 1);
  }
}

export function createStudio(invalidate: () => void, live = false) {
  let diagnostic: MeshBasicMaterial | undefined;
  const renderer = new WebGLRenderer({
    alpha: true,
    // Mobile GPUs and software WebGL can stall for >100 ms resolving
    // multisampled frames. Keep MSAA opt-in for live kiosks.
    antialias:
      !live || new URLSearchParams(location.search).get("msaa") === "1",
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 1, 0.01, 10000);
  const key = new DirectionalLight(0xfffaf7, 2.1),
    rim = new DirectionalLight(0xf1f6ff, 1.3);
  const fill = new HemisphereLight(0xfffaff, 0xe2e1ed, 1.48);
  key.position.set(-2, 3, 3);
  rim.position.set(3, 2, -2);
  const stage = new Group();
  stage.matrixAutoUpdate = false;
  const arms = [collider(), collider()],
    neck = collider(),
    torso = collider();
  // Soft bounce from the opposite side of the stand. Keep the same
  // illumination in view space as the torso turns under it.
  const bounce = new DirectionalLight(0xfffaf4, 0.46);
  bounce.position.set(3, 1, 1);
  scene.add(key, rim, fill, bounce, stage, ...arms, neck, torso);
  const sleeves = new Map<
    number,
    { axis: Vector3; time: number; misses: number; yaw: number; model: Model }
  >();
  let cuffs = [cuffTracker(), cuffTracker()];
  let exposure = 0.9,
    warmth = 0,
    lastMeter = -1;
  const models = new Map<string, Model | null | "error">();
  let disposed = false,
    lost = false;
  const fail = (e: Event) => {
    e.preventDefault();
    lost = true;
    invalidate();
  };
  renderer.domElement.addEventListener("webglcontextlost", fail);
  function request(path: string) {
    if (disposed || lost) return "error";
    if (!models.has(path)) {
      models.set(path, null);
      load(path)
        .then((m) => {
          if (disposed) release(m);
          else {
            models.set(path, m);
            invalidate();
          }
        })
        .catch(() => {
          if (!disposed) {
            models.set(path, "error");
            invalidate();
          }
        });
    }
    return models.get(path)!;
  }
  function prepare(
    model: Model,
    w: number,
    h: number,
    fx: number,
    x: number,
    y: number,
    quality: number,
    crop: Box = { x: 0, y: 0, width: w, height: h },
  ) {
    // Quantize drawing buffers to avoid reallocating for every pixel of camera jitter.
    const res = (d: number) =>
      Math.max(32, 32 * Math.round((d * quality) / 32));
    const pixelW = res(crop.width),
      pixelH = res(crop.height);
    if (
      renderer.domElement.width !== pixelW ||
      renderer.domElement.height !== pixelH
    )
      renderer.setSize(pixelW, pixelH, false);
    camera.near = 0.18 * fx;
    camera.far = fx * 3;
    camera.position.set(0, 0, fx);
    camera.fov = (360 / Math.PI) * Math.atan(h / (2 * fx));
    camera.setViewOffset(
      w,
      h,
      w / 2 - x + crop.x,
      h / 2 - y + crop.y,
      crop.width,
      crop.height,
    );
    camera.updateProjectionMatrix();
    if (stage.children[0] !== model.root) {
      stage.clear();
      stage.add(model.root);
    }
    for (const [bone, q] of model.bind) {
      bone.quaternion.copy(q);
      bone.scale.setScalar(1);
    }
    for (const mesh of model.meshes) mesh.morphTargetInfluences?.fill(0);
    for (const obj of [...arms, neck, torso]) obj.visible = false;
  }
  function render(
    m: Model,
    p: Product,
    g: Scan,
    fit: Adjustment,
    size: string,
    w: number,
    h: number,
    quality: number,
    measurements: Measurements = {},
    time?: number,
  ) {
    // Keep the full materials on paused frames and uploaded photos.
    m.meshes.forEach((mesh, i) => {
      mesh.material = (live && quality < 1 ? m.quick : m.base)[i];
    });
    const { points: a, world, yaw, angle, shoulder: s, hip, span, height } = g;
    const focal = Math.max(w, h) * 1.35;
    const lift = (g.shoulderLift ?? 0) * height * 0.2;
    const shift = fit.shift * height - lift;
    const dx = (g.centerOffset ?? 0) * span;
    prepare(m, w, h, focal, s.x + dx, s.y + shift, quality, g.box);
    const scale = span / 0.4;
    const wide = scale * fit.scale;
    // Use anatomical axes even when the shoulders exchange screen order.
    const xAxis = v(
      Math.cos(angle) * Math.cos(yaw),
      -Math.sin(angle) * Math.cos(yaw),
      -Math.sin(yaw),
    );
    const dz = world.length
      ? clamp(
          (world[23].z + world[24].z - world[11].z - world[12].z) * 0.5 * scale,
          -0.25 * height,
          0.3 * height,
        )
      : 0;
    const yAxis = v(s.x - hip.x, hip.y - s.y + lift, dz).multiplyScalar(
      1 / 0.6,
    );
    const zAxis = xAxis.clone().cross(yAxis).normalize();
    stage.matrix.makeBasis(
      xAxis.multiplyScalar(wide),
      yAxis,
      zAxis.multiplyScalar(wide),
    );
    stage.matrixWorldNeedsUpdate = true;
    const inv = stage.matrix.clone().invert();
    const joint = (i: number) => {
      const depth = world.length
        ? (world[i].z - (world[11].z + world[12].z) * 0.5) * scale
        : a[i].z - (a[11].z + a[12].z) * 0.5;
      const k = 1 + depth / focal;
      return v((a[i].x - s.x - dx) * k, (s.y + shift - a[i].y) * k, -depth);
    };
    // Rotate the pelvis under the chest without changing the arm roots.
    m.root.getObjectByName("Pelvis")!.rotateY(g.twist * 0.76);
    m.root.getObjectByName("Chest")!.rotateY(-g.twist * 0.76);
    if (p.category !== "hoodie" && Math.cos(yaw) > 0.55) {
      shape(m, "Neckline", ((g.neck ?? 0.108) - 0.077) * 12);
    }
    if ((p.category === "jersey" || p.category === "tee") && live)
      shape(m, "Nape", (g.napeRise ?? 0) / 0.056);
    const tailored = tailoredShape(p, size, measurements, g.half);
    tailored.BodyLength = hemFit(
      tailored.BodyLength,
      p,
      size,
      measurements,
      g.reference ?? span / height,
      span,
      focal,
    );
    for (const [name, value] of Object.entries(tailored)) shape(m, name, value);
    if (live && time !== undefined) {
      m.drape ??= bindDrape(m.meshes, p.category === "hoodie");
      m.drape(g, time, tailored.Hem * 0.25);
    }
    const depth = g.depthScale ?? 1;
    shape(m, "SideDepth", (depth - 1) / 0.9);
    shape(m, "YokeLift", clamp((g.shoulderLift ?? 0) * 10 + 0.12, 0, 1));
    let reach = 0;
    const hoodie = p.category === "hoodie";
    for (const [idx, suffix] of ["R", "L"].entries()) {
      const i = (g.mirror ? 11 : 12) + (g.mirror ? idx : -idx);
      const shoulder = joint(i),
        elbow = joint(i + 2),
        wrist = joint(i + 4);
      const d = elbow.clone().sub(shoulder);
      let axis = d.applyMatrix4(inv);
      const root = v(idx ? 0.2 : -0.2, 0, 0);
      if (hoodie) {
        // Resolve the elbow in the calibrated rig, including torso shift.
        // Retain more of the observed arm direction on foreshortened views.
        const position = elbow.clone().applyMatrix4(inv).sub(root);
        axis.lerp(position, 0.25 + 0.62 * g.facing);
      }
      const prior = sleeves.get(i);
      const reliable =
        Math.min(a[i].visibility, a[i + 2].visibility) >= 0.42 &&
        axis.length() > 0.102;
      if (
        !reliable &&
        prior &&
        prior.model === m &&
        time !== undefined &&
        time > prior.time &&
        time - prior.time <= 145 &&
        prior.misses < 2 &&
        Math.abs(yaw - prior.yaw) < 0.48
      ) {
        // Anchor to the current shoulder. Retain the last valid direction
        // in torso space for only this sleeve when its elbow drops out.
        axis = prior.axis.clone();
        prior.misses++;
      } else {
        if (a[i + 2].visibility < 0.27 || axis.length() < 0.065) {
          if (!hoodie) continue;
          axis.set(idx ? 0.036 : -0.036, -0.32, 0);
        }
        if (!hoodie && axis.y < -0.12) {
          axis.x +=
            (idx ? 1 : -1) * 0.014 * clamp((-axis.y - 0.12) / 0.15, 0, 1);
        }
        if (!hoodie) axis.multiplyScalar(cuffExtension(g, i));
        if (time !== undefined && reliable) {
          if (
            prior &&
            prior.model === m &&
            time > prior.time &&
            time - prior.time < 100 &&
            Math.abs(yaw - prior.yaw) < 0.3
          )
            axis.lerp(
              prior.axis,
              Math.min(
                0.33,
                0.065 / Math.max(0.15, axis.distanceTo(prior.axis) * 3),
              ),
            );
          sleeves.set(i, {
            axis: axis.clone(),
            time,
            misses: 0,
            yaw,
            model: m,
          });
        }
      }
      const q = target(m, "Arm_" + suffix, axis);
      reach = Math.max(reach, clamp(axis.clone().normalize().y + 1, 0, 1));
      if (!hoodie && a[i + 4].visibility < 0.32) continue;
      const stretch = (m.root.getObjectByName("Arm_" + suffix) as Bone).scale.y;
      const fore = hoodie
        ? cuffs[idx](
            axis.clone().setLength(0.33314 * stretch),
            wrist.clone().applyMatrix4(inv).sub(root),
            Math.min(a[i + 2].visibility, a[i + 4].visibility),
            yaw,
            time,
          )
        : wrist.clone().sub(elbow).applyMatrix4(inv);
      fore.applyQuaternion(q.clone().invert());
      fore.y /= stretch;
      target(m, "Fore_" + suffix, fore, hoodie ? 0.64 : 0.79);
      // Near a profile a far wrist was punching a transparent slot
      // through the shirt. Only allow a depth cut on confident front views.
      if (
        !hoodie &&
        g.mask &&
        g.facing > 0.85 &&
        a[i + 4].visibility > 0.7 &&
        wrist.z > span * 0.23 &&
        elbow.z > span * 0.085
      ) {
        limb(arms[idx], elbow, wrist, span * 0.075);
        arms[idx].visible = true;
      }
    }
    // A body-only depth pass hides the inside of the collar and the far
    // sleeve. Its pixels remain transparent to reveal the live image.
    neck.position.set(0, 0.117, 0).applyMatrix4(stage.matrix);
    neck.scale.set(span * 0.205, height * 0.198, span * 0.183);
    neck.visible = true;
    torso.position.set(0, -0.224, 0).applyMatrix4(stage.matrix);
    // Keep the collision surface inside the personalised torso at all angles.
    const waist = clamp(g.half[0][2] + g.half[1][2], 0.92, 1.13);
    torso.scale.set(
      0.154 * wide * waist,
      0.24 * yAxis.length(),
      0.075 * wide * depth,
    );
    torso.quaternion.setFromAxisAngle(Y, yaw);
    torso.visible = true;
    shape(m, "Drape", 0.35 + reach * 0.52 + Math.sin(yaw) * 0.12);
    const sample = g.contour ?? g.mask;
    if (time !== undefined && lastMeter !== time && sample?.camera) {
      const tone = ambient(sample.data, sample.camera);
      if (tone) {
        const k =
          lastMeter < 0 || time - lastMeter > 600
            ? 1
            : clamp(1 - Math.exp(-(time - lastMeter) / 410), 0, 1);
        exposure += (tone.exposure - exposure) * k;
        warmth += (tone.warmth - warmth) * k;
        lastMeter = time;
      }
    }
    const light = live ? exposure : 1;
    key.intensity = 1.87 * light;
    fill.intensity = 1.48 * light;
    bounce.intensity = 0.46 * light;
    rim.intensity = 1.3 * light;
    if (live) {
      key.color.setRGB(1 + warmth, 0.97, 0.96 - warmth);
      fill.color.setRGB(1 + warmth, 0.99, 0.98 - warmth);
    }
    key.position.set(-2 + Math.sin(yaw) * 0.35, 3, 3);
    renderer.render(scene, camera);
    return renderer.domElement;
  }
  // Test-only second pass. Reuse the exact pose, simulation and camera
  // matrices. Do not advance animation or include any depth-only proxies.
  function uncut() {
    diagnostic ??= new MeshBasicMaterial({
      color: 0x00ff36,
      toneMapped: false,
      side: DoubleSide,
    });
    const proxies = [...arms, neck, torso];
    const visible = proxies.map((o) => o.visible);
    const previous = scene.overrideMaterial;
    try {
      proxies.forEach((o) => (o.visible = false));
      scene.overrideMaterial = diagnostic;
      renderer.render(scene, camera);
      return renderer.domElement;
    } finally {
      proxies.forEach((o, i) => (o.visible = visible[i]));
      scene.overrideMaterial = previous;
    }
  }
  function preview(
    m: Model,
    rotation: number,
    w: number,
    h: number,
    product: Product,
    size: string,
    measurements: Measurements,
  ) {
    prepare(m, w, h, h * 2, w * 0.5, h * 0.5, 1);
    const widths = Array(2).fill([0.5325, 0.51, 0.505, 0.515, 0.5425]);
    for (const [name, value] of Object.entries(
      tailoredShape(product, size, measurements, widths),
    ))
      shape(m, name, value);
    camera.position.z = 2.22;
    camera.near = 0.05;
    camera.far = 10;
    camera.updateProjectionMatrix();
    stage.matrix.makeRotationY(rotation).setPosition(0, 0.278, 0);
    stage.matrixWorldNeedsUpdate = true;
    renderer.render(scene, camera);
    return renderer.domElement;
  }
  return {
    request,
    resetSleeves: () => {
      sleeves.clear();
      cuffs = [cuffTracker(), cuffTracker()];
    },
    uncut,
    render,
    preview,
    close() {
      disposed = true;
      renderer.domElement.removeEventListener("webglcontextlost", fail);
      for (const m of models.values()) if (m && m !== "error") release(m);
      models.clear();
      diagnostic?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
