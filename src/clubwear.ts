import {
  Float32BufferAttribute,
  Vector3,
  type SkinnedMesh,
  type MeshStandardMaterial,
} from "three";

const sat = (n: number) => Math.min(1, Math.max(0, n));
const bell = (n: number) => Math.exp(-(n * n));

// Coordinates are metres in the rest pose of atelier/build.py. The UV
// relation isolates the sewn hood (including the edge on a second mesh)
// from the rear panel without depending on exported vertex ordering.
export function hoodRow(x: number, u: number, v: number) {
  return Math.abs(x + u - 0.54) < 0.00001 && v >= 0.22499 && v <= 0.30501
    ? sat((v - 0.225) / 0.08)
    : -1;
}

export function finishKit(mesh: SkinnedMesh, sku: string, ao: Float32Array) {
  const geo = mesh.geometry,
    pos = geo.getAttribute("position"),
    uv = geo.getAttribute("uv");
  const weights = geo.getAttribute("skinWeight"),
    joints = geo.getAttribute("skinIndex");
  const arms = mesh.skeleton.bones.map((b) => /^(Arm|Fore)_/.test(b.name));
  const piece = (mesh.material as MeshStandardMaterial).name;
  const hoodie = sku === "club";
  const trim =
    hoodie && (piece === "Edge" || piece === "Back")
      ? new Float32Array(pos.count)
      : undefined;
  const depth =
    geo.morphAttributes.position![mesh.morphTargetDictionary!.SideDepth];
  const chest =
    geo.morphAttributes.position![mesh.morphTargetDictionary!.ChestWidth];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      u = uv.getX(i),
      v = uv.getY(i);
    const side = Math.sign(x),
      ax = Math.abs(x);
    let arm = 0;
    for (let j = 0; j < 4; j++)
      if (arms[joints.getComponent(i, j)]) arm += weights.getComponent(i, j);
    let shade = 1;
    if (arm > 0) {
      // Compress the sleeve head outwards, then add diagonal compression
      // folds with different phases on each side. Taper before the rib.
      const down = -y,
        radius =
          ax -
          0.2 -
          0.394 * Math.min(down, 0.31) -
          0.196 * Math.max(0, down - 0.31);
      const phase = Math.atan2(radius, z);
      const cap = sat((ax - 0.135) / 0.135) * bell((y - 0.027) / 0.087);
      const crease = hoodie
        ? (bell((down - 0.32) / 0.081) + 0.72 * bell((down - 0.464) / 0.052)) *
          sat((0.514 - down) / 0.055)
        : 0.44 * bell((down - 0.106) / 0.058) * sat((0.194 - down) / 0.052);
      const ripple =
        crease *
        Math.sin(
          (90 + side * 7) * down + 1.65 * Math.sin(phase + down * 5) + side,
        );
      const bulge = arm * (0.043 * ripple + 0.017 * crease);
      pos.setXYZ(
        i,
        x + side * radius * bulge,
        y - (hoodie ? 0.021 : 0.008) * cap,
        z * (1 + bulge),
      );
      shade -= arm * (0.065 * crease - 0.061 * ripple);
      if (piece === "Chest" && hoodie) {
        // The catalogue's left sleeve contains the dark torso gap. Sample
        // the continuous knit of the other sleeve on both sides.
        uv.setXY(
          i,
          0.865 + 0.032 * Math.sin(phase),
          0.34 + 0.42 * sat(down / 0.59),
        );
      }
      if (piece === "Chest" && sku === "away")
        uv.setXY(
          i,
          0.834 + 0.028 * Math.sin(phase + side * 0.38),
          0.12 + 0.17 * sat((down + 0.045) / 0.285),
        );
      if (piece === "Chest" && sku === "women")
        uv.setY(i, 0.18 + 0.14 * sat((down + 0.052) / 0.289));
    } else if (hoodie) {
      const t = hoodRow(x, u, v);
      if (t >= 0 && trim) {
        trim[i] = -t * t;
        // Round the folded rim over the trapezius, tuck the outer fold
        // into the back and let the tip hang below the shoulder blades.
        const rim = (1 - t) ** 3,
          outer = sat(ax / 0.154);
        const tuck = 0.072 * rim + 0.005 * t;
        pos.setXYZ(
          i,
          x * (1 - 0.18 * rim - 0.07 * t),
          y - (0.033 + 0.038 * outer * outer) * rim - 0.026 * t * t,
          z + tuck + 0.009 * Math.sin(t * 8 + x * 28) * t,
        );
        shade -= 0.14 * bell((t - 0.18) / 0.12);
      } else if (piece === "Edge" && z > 0.165 && trim) {
        trim[i] = sat((0.023 - y) / 0.25);
        // The exported SideDepth blindly pushes every trim backwards,
        // including front drawstrings. Keep them on the chest instead.
        const k = sat((0.023 - y) / 0.12);
        pos.setZ(i, z - 0.029 + 0.012 * k);
        depth.setZ(i, 0.131 * sat((0.082 - y) / 0.186));
        chest.setZ(i, 0.016 * k);
      } else if (piece === "Chest" && z > 0 && depth.getZ(i) < 0) {
        depth.setZ(i, 0.9 * z * sat((0.082 - y) / 0.186));
        pos.setY(i, y + 0.016 * sat((z - 0.045) / 0.09));
      }
      if (
        piece === "Chest" &&
        v >= 0.57999 &&
        v <= 0.61501 &&
        y > -0.075 &&
        ax < 0.15 &&
        u > 0.54
      ) {
        // Relax the peaked tips on the outer edge of the cowl.
        pos.setY(
          i,
          pos.getY(i) -
            0.023 * sat((ax - 0.048) / 0.085) * sat((y + 0.015) / 0.11),
        );
      }
      if (piece === "Chest" && z > 0.065)
        shade -= 0.18 * bell((y + 0.039) / 0.041) * bell(x / 0.115);
      if (piece === "Back" && t < 0)
        shade -= 0.24 * bell((y + 0.135) / 0.13) * bell(x / 0.127);
    } else if (sku === "women") {
      if (piece === "Chest" && x < 0 && z > 0) {
        // Restore the entire left chest print on the oblique catalogue shot.
        const k = sat((0.015 - y) / 0.048) * sat((y + 0.19) / 0.064);
        uv.setX(i, u + k * (Math.max(0.163, 0.232 + 1.55 * (x + 0.106)) - u));
      }
    }
    for (let j = 0; j < 3; j++) ao[i * 3 + j] *= shade;
  }
  if (trim) geo.setAttribute("trimSwing", new Float32BufferAttribute(trim, 1));
  geo.computeVertexNormals();
}

// The forearm bone starts at the *rendered* elbow. A measured wrist-to-
// elbow vector alone transfers shoulder calibration error down to the cuff.
export function cuffTracker() {
  let last = -Infinity,
    previous = new Vector3(),
    turn = 0;
  return (
    upper: Vector3,
    wrist: Vector3,
    confidence: number,
    yaw: number,
    time?: number,
  ) => {
    const dir = upper.clone().normalize(),
      d = wrist.clone().sub(upper);
    const length = d.length();
    const dt = time === undefined ? Infinity : time - last;
    const valid = dt >= 0 && dt < 220 && Math.abs(yaw - turn) < 0.54;
    if (confidence < 0.4 || !(length > 0.085 && length < 0.52)) {
      const rest = dir.multiplyScalar(0.26);
      return valid ? previous.clone().lerp(rest, sat((dt - 95) / 125)) : rest;
    }
    // Leave the palm exposed. Bound reach when a hand is foreshortened.
    d.setLength(Math.min(0.35, Math.max(0.19, length - 0.012)));
    if (valid && dt > 0)
      d.lerp(
        previous,
        Math.exp(-dt / 42) * sat(1 - d.distanceTo(previous) / 0.125),
      );
    if (time !== undefined && confidence > 0.55) {
      previous.copy(d);
      last = time;
      turn = yaw;
    }
    return d;
  };
}
