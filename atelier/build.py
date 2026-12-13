"""Generate rigged apparel in Blender 4.3. Run blender -b -t 4 --python atelier/build.py."""

import sys
from math import atan2, cos, exp, pi, sin, sqrt
from pathlib import Path

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "public" / "models"
OUT.mkdir(exist_ok=True)
BLEND = ROOT / "atelier" / "sources"
BLEND.mkdir(exist_ok=True)
bpy.context.preferences.filepaths.save_version = 0
# Coordinates for texture projection on front and rear panels. Only fabric is sampled.
# sku, front centre, chest half-width, back centre/width and top/bottom.
CUTS = {
    "home": ("214290", 0.494, 0.269, 0.499, 0.102, 0.204, 0.499),
    "away": ("214285", 0.495, 0.29, 0.506, 0.108, 0.211, 0.500),
    "match": ("214301", 0.5, 0.276, 0.497, 0.107, 0.20, 0.505),
    "women": ("214298", 0.36, 0.225, 0.521, 0.196, 0.137, 0.841),
    "retro": ("187105", 0.501, 0.264, 0.50, 0.251, 0.129, 0.86),
    "club": ("215020", 0.372, 0.162, 0.543, 0.213, 0.25, 0.872),
}


def coord(x, y, z):
    return (x, -z, y)


def lin(a, b, t):
    return a + (b - a) * t


def sat(x):
    return min(1, max(0, x))


def gauss(x, c, w):
    return exp(-(((x - c) / w) ** 2))


def rgb(h):
    return tuple((v / 255.0) ** 2.2 for v in bytes.fromhex(h)) + (1.0,)


def swatch(name, color, tex=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = False
    n = mat.node_tree.nodes
    connect = mat.node_tree.links.new
    shader = n.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = rgb(color)
    shader.inputs["Roughness"].default_value = 0.79 if thick else 0.64
    shader.inputs["Specular IOR Level"].default_value = 0.22
    if tex:
        node = n.new("ShaderNodeTexImage")
        node.image = bpy.data.images.load(str(tex))
        node.location = (-690, 400)
        connect(node.outputs["Color"], shader.inputs["Base Color"])
    normal = n.new("ShaderNodeNormalMap")
    normal.inputs["Strength"].default_value = 0.33
    normal.location = (-390, -230)
    node = n.new("ShaderNodeTexImage")
    node.image = weave
    node.location = (-690, -230)
    connect(node.outputs["Color"], normal.inputs["Color"])
    connect(normal.outputs["Normal"], shader.inputs["Normal"])
    if tex:
        n.active = next(
            item for item in n if item.type == "TEX_IMAGE" and item.image != weave
        )
    mat.diffuse_color = rgb(color)
    return mat


def pin_folds(obj, count):
    # Simulate the hanging knitted shell with a pinned yoke. Bake one gravity/
    # breeze sample into a morph so the browser does not need a cloth solver.
    scene = bpy.context.scene
    pin = obj.vertex_groups.new(name="NeckPins")
    for v in obj.data.vertices:
        pin.add(
            [v.index],
            sat((v.co.z + 0.40) / 0.23) if v.index < count else 1.0,
            "REPLACE",
        )
    cloth = obj.modifiers.new("Drape", "CLOTH")
    st = cloth.settings
    st.quality = 3
    st.mass = 0.35 if thick else 0.22
    st.bending_stiffness = 0.6 if thick else 0.25
    st.vertex_group_mass = pin.name
    st.tension_stiffness = 35
    st.compression_stiffness = 28
    cloth.collision_settings.use_collision = False
    scene.gravity = (1.65, 2.4, -3)
    for i in range(1, 6):
        scene.frame_set(i)
        bpy.context.view_layer.update()
    simulated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    delta = [a.co - b.co for a, b in zip(simulated.data.vertices, obj.data.vertices)]
    obj.modifiers.remove(cloth)
    obj.vertex_groups.remove(pin)
    scene.frame_set(1)
    return delta


def build(key):
    global thick, weave
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    sku, cx, extent, bx, bw, bt, bb = CUTS[key]
    hood = key == "club"
    thick = hood or key == "retro"
    red = key in ("women", "away")
    neck = "861125" if red else "b60e24"
    color = {
        "retro": "837c76",
        "club": "72192d",
        "away": "a00f26",
        "women": "bd0e28",
    }.get(key, "f2f2f5")
    # A packed tangent-space micro-knit normal map.
    weave = bpy.data.images.new("Knit", width=512, height=512)
    weave.colorspace_settings.name = "Non-Color"
    y, x = np.mgrid[0:512, 0:512]
    im = np.ones((512, 512, 4), dtype=np.float32)
    im[:, :, 0] = 0.5 + 0.115 * np.cos(x * pi * 0.5 + np.sin(y * pi * 0.5))
    im[:, :, 1] = 0.5 + 0.068 * np.cos(y * pi * 0.5) * np.sin(x * pi * 0.5)
    weave.pixels.foreach_set(im.ravel())
    weave.pack()
    mats = [
        swatch("Chest", color, ROOT / "public" / "products" / (sku + ".png")),
        swatch("Back", color, ROOT / "atelier" / "refs" / (sku + ".webp")),
        swatch("Rib", color if thick else neck),
        swatch("Seam", color),
        swatch("Edge", "550b20" if hood else "b61327" if not thick else "645e5c"),
    ]
    vs = []
    uv = []
    weights = []
    faces = []
    ids = []

    def vertex(x, y, z, u, v, wt=None):
        vs.append((x, y, z))
        uv.append((u, 1 - v))
        if wt is None:
            b = sat((-y - 0.06) / 0.52)
            wt = {"Chest": 1 - b, "Pelvis": b}
        weights.append(wt)
        return len(vs) - 1

    def connect(a, b, idx=0, reverse=False):
        for i in range(len(a) - 1):
            face = (a[i], b[i], b[i + 1], a[i + 1])
            faces.append(face[::-1] if reverse else face)
            ids.append(idx(i) if callable(idx) else idx)

    roomy = {"club": 1.084, "match": 0.972, "women": 0.978, "retro": 1.025}.get(key, 1)
    length = 0.706 if hood else 0.674

    def radius(t):
        waist = 0.036 if key == "women" else 0.016
        return (
            0.227
            + 0.008 * gauss(t, 0.18, 0.17)
            - waist * gauss(t, 0.62, 0.22)
            + 0.009 * t
            - 0.013 * hood * sat((t - 0.895) / 0.06)
        ) * roomy

    # In the bind pose shoulders are 40 cm apart. +Z points toward the viewer.
    def shell(a, t):
        x, z = sin(a), cos(a)
        fl = gauss(t, 0.87, 0.32)
        d = (
            0.127
            + (0.018 if key == "women" else 0.011) * gauss(t, 0.26, 0.18)
            - 0.014 * gauss(t, 0.62, 0.20)
        ) * roomy
        ripple = (0.0035 + 0.003 * fl) * (
            sin(10 * a + 2 * t)
            + 0.64 * sin(18 * a + 1.9 * sin(6 * t))
            + 0.55 * sin(22 * a - 7 * t)
        )
        ripple += (
            0.006 * gauss(t, 0.73, 0.265) * sin(t * 39 + 5 * sin(a * 3)) * abs(x) ** 2
        )
        ripple += 0.003 * gauss(t, 0.25, 0.19) * sin(34 * t + 11 * abs(x)) * abs(x) ** 2
        ripple *= sat((t + 0.03) * 5)
        return (
            x * (radius(t) + ripple),
            -t * length + 0.006 * t * t * cos(5 * a),
            z * (d + ripple) + 0.006,
        )

    def neckpos(a):
        s, z = sin(a), cos(a)
        drop = (0.085 if hood else 0.046 if red or thick else 0.051) * max(0, z) ** (
            4.5 if not thick else 2.8
        )
        if key == "home" and z > 0:
            drop += 0.011 * (1 - abs(s)) ** 3
        return 0.088 * s, 0.100 - drop - 0.018 * abs(s), 0.089 * z + 0.008

    def neckband(a, t):
        x, y, z = neckpos(a)
        return x * (1 + 0.14 * t), y - 0.014 * t, z * (1 + 0.115 * t)

    def bodyuv(x, y, z):
        f = x / 0.232 / roomy
        if z >= 0.006:
            v = (0.252 if hood else 0.134) - y * (0.727 if hood else 0.821) / length
            f = max(-1.04, min(1.04, f))
            # Map the yoke into a clean strip of the upper chest. Don't
            # sample the photographed neck, logo or transparent background.
            edge = 0.119 if key == "retro" else 0.107 if red else 0.112
            if hood:
                v = (
                    0.27 + (0.346 - 0.27) * sat((0.075 - y) / 0.164)
                    if y > -0.089
                    else v
                )
            elif v < 0.163:
                # The sides can sample the upper third of the original
                # shoulders, the centre stays clear of the model's neck.
                edge -= (0.02 if not thick else 0.009) * sat((abs(f) - 0.36) * 3)
                v = lin(edge, 0.163, sat((0.092 - y) / 0.116))
                f += 0.029 * sin(f * 6 + 5 * y) * sat((y + 0.065) * 8)
            if key == "women":
                u = 0.371 + (0.36 if f > 0 else 0.19) * f
                if f < 0:
                    u += 0.075 * f * (1 - f * f)
                return lin(u, 0.48 + f * 0.281, sat((v - 0.33) * 6)), max(
                    0.116, min(0.965, v)
                )
            elif not thick:
                f = f + 0.33 * f * (1 - f * f)
            u = cx + f * extent
            if key == "home":
                # Map the printed chest in garment space. In the 502 x 593
                # swatch the crest is centred at (338, 137), the smaller
                # mark at (174, 134). Preserve those two print zones instead
                # of stretching them across the curved side panels.
                zone = sat((0.045 - y) / 0.056) * sat((y + 0.205) / 0.092)
                ink_u = (
                    338 / 502 + 1.61 * (x - 0.097)
                    if x >= 0
                    else (174 / 502 + 1.47 * (x + 0.110))
                )
                ink_v = lin(
                    134 / 593 - 1.17 * (y + 0.063),
                    137 / 593 - 1.48 * (y + 0.054),
                    sat((x + 0.042) / 0.084),
                )
                u = lin(u, max(0.231, min(0.773, ink_u)), zone)
                v = lin(v, ink_v, zone)
                # The product photo includes a dark armpit and a cutout
                # on the left. Those shadows belong to the catalogue pose.
                # Remap the unprinted side panel into contiguous knit.
                u += 0.093 * sat((0.39 - u) / 0.16) * sat((-y - 0.062) / 0.10)
                u = max(0.246, min(0.749, u))
            return u, min(0.967, v)
        v = bt + max(0, (0.072 - y) / (length + 0.072)) * (bb - bt)
        if key == "women":
            v = max(v, 0.158 + 0.098 * abs(f))
        if key == "retro":
            v = max(v, 0.155 + 0.067 * abs(f))
        return bx - f * bw, min(bb, v)

    N = 80
    angles = [2 * pi * i / N for i in range(N + 1)]
    # Separate UVs at side seams to keep all photographs correctly oriented.
    prev = None
    for j in range(42):
        row = []
        for i, a in enumerate(angles):
            edge = neckband(a, 1)
            if j < 9:
                k = j / 9
                bottom = shell(a, 0.105 * cos(a) ** 2)
                x, y, z = [lin(n, m, k) for n, m in zip(edge, bottom)]
                # Keep the neck fixed. Let the shoulder fall gradually
                # from the base of the neck to the deltoid.
                y += (0.008 if hood else 0.002) * sin(k * pi) * abs(sin(a))
            else:
                x, y, z = shell(a, lin(0.105 * cos(a) ** 2, 1, (j - 9) / 32))
            row.append(vertex(x, y, z, *bodyuv(x, y, z)))
        if prev is not None:
            connect(prev, row, lambda i: 1 if N // 4 <= i < 3 * N // 4 else 0)
        prev = row
    bodyend = len(vs)
    # Ribbing, folded collar, waist seam
    for start, end, segments, slot in [
        (0, 1, 5, 2),
        (0.988 if not hood else 0.927, 1.005, 4, 3),
    ]:
        prev = None
        for j in range(segments + 1):
            t = lin(start, end, j / segments)
            row = []
            for a in angles:
                x, y, z = neckband(a, t) if start == 0 else shell(a, t)
                k = 0.0015 + 0.001 * sin(pi * j / segments)
                row.append(vertex(x + sin(a) * k, y, z + cos(a) * k, a / (2 * pi), t))
            if prev is not None:
                connect(prev, row, slot)
            prev = row
    if hood:
        # Raised pocket follows the shell, with two bound openings.
        for j in range(19):
            t = j / 18
            k = lin(0.535, 0.916, t)
            side = 0.40 + 0.418 * sat(t * 1.6) ** 0.86
            row = []
            for i in range(35):
                a = (i / 17 - 1) * side
                x, y, z = shell(a, k)
                z += 0.005 + 0.012 * sin(pi * t) ** 0.65 * cos(a / side * pi * 0.5) ** 2
                if i in (0, 34) and j <= 11:
                    z += 0.003
                row.append(vertex(x, y, z, *bodyuv(x, y, z)))
            if j:
                connect(prev, row, lambda i, j=j: 4 if i in (0, 33) and j <= 11 else 0)
            prev = row
    bodytrim = len(vs)
    # A narrow contrast side insert follows the curved panel of Match.
    if key == "match":
        for s in (-1, 1):
            for j in range(26):
                t = 0.23 + j * 0.025
                w = 0.088 * max(0.045, sin(j * pi / 25))
                row = []
                for a in (s * (pi / 2 - 0.20 - w), s * (pi / 2 - 0.20 + w)):
                    x, y, z = shell(a, t)
                    row.append(vertex(x + 0.002 * s, y, z, j / 25, a))
                if j:
                    connect(prev, row, 4, s < 0)
                prev = row
    for s, suffix in [(-1, "R"), (1, "L")]:
        # Round shoulder cap opening into an articulated tubular sleeve.
        upper = "Arm_" + suffix
        fore = "Fore_" + suffix
        seg = 38 if hood else 21
        for j in range(seg + 1):
            t = j / seg
            down = lin(-0.052, 0.59 if hood else 0.237, t)
            axis = 0.2 + down * 0.394 if down < 0.31 else 0.322 + (down - 0.31) * 0.196
            radius_arm = (0.076 - 0.003 * t if not hood else 0.096 - 0.045 * t) * roomy
            radius_arm *= sqrt(max(0.025, 1 - (min(0, down) / 0.053) ** 2))
            if hood:
                radius_arm *= 1 + 0.02 * sin(t * 53) - 0.17 * sat((t - 0.885) / 0.035)
            row = []
            for i in range(41):
                a = i * pi / 20
                d = radius_arm * (
                    1
                    + 0.028 * cos(5 * a + 3 * t)
                    + 0.016 * sin(19 * t + 2 * sin(2 * a))
                )
                off = sin(a) * d
                x = s * (axis + off * 0.946)
                y = -down + off * (0.30 if hood else 0.48) * sat((down + 0.07) * 12)
                z = d * cos(a) * 1.16
                f = sat((down - 0.218) / 0.174) if hood else 0
                # The inner shoulder follows the chest, the lateral
                # deltoid follows the upper arm. Blend across the seam.
                mix = sat((down + 0.068 + 0.036 * sin(a)) / 0.206)
                b = mix * mix * (3 - 2 * mix)
                if not hood:
                    y -= 0.012 * gauss(down, -0.02, 0.082) * (1 + sin(a))
                    z += 0.003 * sin(36 * down + 3 * a) * sat(down * 10)
                wt = {"Chest": 1 - b, upper: b * (1 - f), fore: b * f}
                u = (0.136 if not hood else 0.115) + 0.023 * sin(a)
                if key == "home" or key == "match":
                    u = (
                        0.119 + 0.029 * sin(a + 0.45)
                        if s > 0
                        else 0.86 + 0.026 * sin(a + 0.15)
                    )
                elif red:
                    u = (
                        0.206 + 0.019 * sin(a - 0.12)
                        if s < 0
                        else 0.168 + 0.026 * sin(a - 0.12)
                    )
                if key == "women":
                    u = 0.12 + 0.018 * sin(a)
                if s > 0:
                    u = 1 - u
                if hood and s < 0:
                    u += 0.047 * (1 - t)
                v = (
                    (0.134 + 0.163 * t + 0.019 * cos(a))
                    if not hood
                    else (0.406 + 0.501 * t)
                )
                row.append(vertex(x, y, z, u, v, wt))
            if j:
                connect(
                    prev,
                    row,
                    2 if hood and j > seg - 4 else 3 if j == seg else 0,
                    s < 0,
                )
            else:
                faces.append(tuple(row[:-1]) if s < 0 else tuple(row[-2::-1]))
                ids.append(3)
            prev = row
    if hood:
        # Dropped, folded hood on the back and padded rim around the neckline.
        for j in range(22):
            t = j / 21
            row = []
            for i in range(57):
                a = i * pi / 28
                x = 0.154 * sin(a) * (1 - 0.50 * t**4)
                y = (
                    0.116
                    - 0.365 * t
                    + 0.048 * (sin(a) ** 2) * t
                    + 0.012 * sin(4 * a + t)
                )
                z = (
                    -0.105
                    - 0.059 * t
                    + (0.093 - 0.058 * t) * cos(a)
                    + 0.008 * sin(a * 6 + t * 3)
                )
                row.append(vertex(x, y, z, 0.54 - x, 0.225 + t * 0.08))
            if j:
                connect(prev, row, 4 if j == 1 else 1)
            prev = row
        for j in range(11):
            t = j / 10
            row = []
            for a in angles:
                x, y, z = neckpos(a)
                k = 1.36 + 0.2 * sin(t * pi) + 0.04 * sin(8 * a)
                row.append(
                    vertex(
                        x * k,
                        y + 0.035 - 0.081 * t,
                        z * k,
                        0.58 + 0.038 * sin(a),
                        0.58 + 0.035 * t,
                    )
                )
            if j:
                connect(prev, row, 0)
            prev = row
        for s in (-1, 1):
            for j in range(24):
                t = j / 23
                row = []
                for i in range(9):
                    a = i * pi / 4
                    row.append(
                        vertex(
                            s * (0.055 + 0.009 * sin(t * 5)) + 0.003 * sin(a),
                            0.023 - 0.25 * t,
                            -0.001 + 0.172 + 0.003 * cos(a),
                            i / 8,
                            t,
                        )
                    )
                if j:
                    connect(prev, row, 4)
                prev = row
    name = "ONME_" + key
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([coord(*v) for v in vs], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for mat in mats:
        mesh.materials.append(mat)
    layer = mesh.uv_layers.new(name="GarmentUV")
    for face, mid in zip(mesh.polygons, ids):
        face.material_index = mid
        face.use_smooth = True
        for j in face.loop_indices:
            v = mesh.loops[j].vertex_index
            u = uv[v]
            if v < bodyend:
                x, y, z = vs[v]
                ux, vy = bodyuv(x, y, 1 if mid == 0 else -1)
                u = (ux, 1 - vy)
            layer.data[j].uv = u
    delta = pin_folds(obj, bodyend)
    obj.shape_key_add(name="Basis")
    for feature in [
        "ChestWidth",
        "Waist",
        "Hem",
        "BodyLength",
        "Shoulders",
        "Neckline",
        "Drape",
        "SideDepth",
        "YokeLift",
    ]:
        morph = obj.shape_key_add(name=feature)
        morph.slider_min = -1
        for i, (x, y, z) in enumerate(vs):
            t = -y / length
            if feature == "SideDepth":
                # Vary the sagittal section of the shirt without inflating
                # the neck opening, sleeve tubes or sleeve rig.
                if i < bodytrim:
                    amount = 0.9 * sat((0.082 - y) / 0.186)
                    if bodyend <= i < bodyend + 486:
                        amount = 0
                    morph.data[i].co = coord(x, y, z * (1 + amount))
                elif hood and i >= bodytrim + 2 * 39 * 41:
                    morph.data[i].co = coord(x, y, z - 0.108 * sat((0.082 - y) / 0.186))
                continue
            if feature == "YokeLift":
                # Slope from collar to shoulder and the sleeve head. Keep
                # the collar's inner rim fixed and blend into the upper arm.
                offset = 0.038 * gauss(y, 0.036, 0.099) * sat((abs(x) - 0.086) / 0.08)
                offset *= 1 - 0.48 * sat((abs(x) - 0.18) / 0.095)
                morph.data[i].co = coord(x, y + offset, z)
                continue
            if feature == "Drape":
                d = delta[i]
                if hood and bodyend + 891 <= i < bodytrim:
                    # Follow the nearest draped body vertex so the pocket
                    # remains sewn to the shirt as the hem moves.
                    a = (atan2(x, z - 0.006) / (2 * pi)) % 1
                    start = 0.105 * cos(a * 2 * pi) ** 2
                    d = delta[
                        round(80 * a) + (9 + round(32 * (t - start) / (1 - start))) * 81
                    ]
                if i < bodytrim and 0 < d.length < 1:
                    morph.data[i].co += (
                        d.normalized() * min(0.013, d.length) * gauss(t, 0.76, 0.17)
                    )
                continue
            k = 0.0
            dy = 0.0
            if feature == "ChestWidth":
                k = (0.14 if i < bodyend else 0.036) * gauss(t, 0.22, 0.24)
            if feature == "Waist":
                k = 0.18 * gauss(t, 0.61, 0.225) if i < bodytrim else 0
            if feature == "Hem":
                k = 0.14 * sat((t - 0.62) * 3) if i < bodytrim else 0
            if feature == "BodyLength":
                dy = -0.06 * sat((t - 0.3) / 0.7) if i < bodytrim else 0
            if feature == "Shoulders":
                k = 0.10 * gauss(t, 0.02, 0.22)
            if feature == "Neckline" and i < bodyend + 486:
                # Raise or lower the rib and first rows of the chest as one.
                dy = (
                    0.045
                    * sat((y + 0.069) / 0.103)
                    * gauss(x, 0, 0.128)
                    * sat((z + 0.02) * 10)
                )
            morph.data[i].co = coord(x * (1 + k), y + dy, z * (1 + k * 0.78))
    rig = bpy.data.armatures.new("GarmentRig")
    parent = bpy.data.objects.new("Rig", rig)
    bpy.context.collection.objects.link(parent)
    bpy.context.view_layer.objects.active = parent
    parent.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    def bone(name, start, end, link=None):
        b = rig.edit_bones.new(name)
        b.head = coord(*start)
        b.tail = coord(*end)
        if link:
            b.parent = rig.edit_bones[link]

    bone("Pelvis", (0, -0.60, 0), (0, -0.30, 0))
    bone("Chest", (0, -0.3, 0), (0, 0.08, 0), "Pelvis")
    for s, suffix in [(-1, "R"), (1, "L")]:
        bone("Arm_" + suffix, (s * 0.20, 0, 0), (s * 0.322, -0.31, 0), "Chest")
        bone(
            "Fore_" + suffix,
            (s * 0.322, -0.31, 0),
            (s * 0.377, -0.59, 0),
            "Arm_" + suffix,
        )
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.parent = parent
    for b in rig.bones:
        group = obj.vertex_groups.new(name=b.name)
        for i, wt in enumerate(weights):
            if wt.get(b.name, 0) > 0:
                group.add([i], wt[b.name], "REPLACE")
    obj.modifiers.new("Skin", "ARMATURE").object = parent
    # Open the editable file with the garment framed and textures visible.
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.region_3d.view_distance = 1.48
            space.region_3d.view_location = (0, 0, -0.265)
            space.region_3d.view_rotation = (0.7071068, 0.7071068, 0, 0)
            space.shading.type = "SOLID"
            space.shading.color_type = "TEXTURE"
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=str(BLEND / (key + ".blend")), compress=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / (key + ".glb")),
        export_format="GLB",
        export_image_format="JPEG",
        export_jpeg_quality=92,
        export_yup=True,
        export_skins=True,
        export_morph=True,
        export_morph_normal=True,
        export_animations=False,
    )
    assert max(d.length for d in delta) > 0.0001, "Cloth solver returned rest mesh"
    print(
        "GARMENT",
        key,
        len(vs),
        sum(len(f) - 2 for f in faces),
        max(d.length for d in delta),
    )


for key in sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else CUTS:
    build(key)
