"""Validate the shipped Blender exports without a GPU or a Blender installation."""

import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_models():
    products = json.loads((ROOT / "backend/products.json").read_text(encoding="utf-8"))
    models = [item for item in products if item.get("model3D")]
    assert {item["id"] for item in models} == {
        "home",
        "away",
        "match",
        "women",
        "retro",
        "club",
    }
    for item in models:
        path = ROOT / "public" / item["model3D"].lstrip("/")
        assert (ROOT / "atelier/sources" / path.with_suffix(".blend").name).is_file()
        data = path.read_bytes()
        magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
        assert (magic, version, size, kind) == (b"glTF", 2, len(data), b"JSON")
        gltf = json.loads(data[20 : 20 + length])
        assert all("bufferView" in image for image in gltf["images"])
        assert any("normalTexture" in mat for mat in gltf["materials"])
        bones = {gltf["nodes"][idx]["name"] for idx in gltf["skins"][0]["joints"]}
        assert {"Chest", "Pelvis", "Arm_L", "Arm_R", "Fore_L", "Fore_R"} <= bones
        mesh = gltf["meshes"][0]
        names = mesh["extras"]["targetNames"]
        assert {
            "ChestWidth",
            "Shoulders",
            "BodyLength",
            "Waist",
            "Hem",
            "Neckline",
            "Drape",
        } <= set(names)
        accessors = gltf["accessors"]
        triangles = 0
        for primitive in mesh["primitives"]:
            attributes = primitive["attributes"]
            assert {
                "TEXCOORD_0",
                "POSITION",
                "JOINTS_0",
                "WEIGHTS_0",
                "NORMAL",
            } <= attributes.keys()
            triangles += accessors[primitive["indices"]]["count"] // 3
        assert 8000 < triangles < (45000 if item["id"] == "club" else 30000)
        chest = next(
            p
            for p in mesh["primitives"]
            if gltf["materials"][p["material"]]["name"] == "Chest"
        )
        pos = accessors[chest["attributes"]["POSITION"]]
        assert pos["max"][2] - pos["min"][2] > 0.14
        drape = accessors[chest["targets"][names.index("Drape")]["POSITION"]]
        assert any(hi - lo > 0.001 for hi, lo in zip(drape["max"], drape["min"]))
