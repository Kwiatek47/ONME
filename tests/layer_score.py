"""Lossless KM1163 layer diagnostics for tests/clip.py --layers --stride 2."""

import csv
import json
import sys
from pathlib import Path

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
original, candidate, csv_path = map(Path, sys.argv[1:])

data = []
series = [
    [json.loads(r) for r in (d / "track.jsonl").read_text().splitlines()]
    for d in [original, candidate]
]
for frame in range(489):
    if frame % 2 or frame < 50:
        continue
    idx = frame // 2
    pts = series[0][idx]["landmarks"][0]
    sx, sy = 480 * (1 - (pts[1][0] + pts[2][0]) / 2), 854 * (pts[1][1] + pts[2][1]) / 2
    torso = np.clip(854 * (pts[-1][1] + pts[-2][1]) / 2 - sy, 190, 290)
    y, x = np.ogrid[:854, :480]
    t = (y - sy) / torso
    dx = abs(x - sx) / torso
    roi = (dx < 0.79) & (t > -0.11) & (t < 0.9)
    # Chromium applies the clip's HLG colour metadata. Compare the
    # actual browser camera canvas instead of OpenCV's SDR decoding.
    raw = cv.imread(str(candidate / f"camera-{frame:03}.png"))
    assert raw is not None
    B, G, R = cv.split(raw.astype(np.int16))
    cloth = (
        cv.erode(
            (roi & (G < 100) & (R < 116) & (B < 116) & (abs(R - B) < 23)).astype(
                "uint8"
            ),
            np.ones((3, 3), np.uint8),
        )
        > 0
    )
    arm = (
        roi
        & (t > 0.36)
        & (R - B > 40)
        & (R - G > 18)
        & (R > 115)
        & (G > 62)
        & (G < 189)
        & (B < 151)
    )
    cuff = cloth & (t < 0.54) & (dx > 0.36)
    waist = cloth & (t > 0.61) & (dx > 0.27)
    for k, root in enumerate((original, candidate)):
        r = series[k][idx]
        assert r["frame"] == frame
        green, final = [
            cv.imread(str(root / f"{s}-{frame:03}.png")) for s in ("green", "final")
        ]
        assert green is not None and final is not None
        mesh = (green[:, :, 1] > 210) & (green[:, :, 2] < 40) & (green[:, :, 0] < 110)
        b, g, red = cv.split(final.astype(np.int16))
        dark = (g < 115) & (abs(G - g) < 40)
        # Match the warm wall, excluding neutral shading. Specific to this room.
        wall = (red > 204) & (g > 180) & (red - b > 16) & (red - g > 9)
        data.append(
            {
                "frame": frame,
                "version": ["base", "trial"][k],
                "mode": r["mode"],
                "stale": int(r["lastImage"] != frame),
                "cuff": int(cuff.sum()),
                "mesh_miss": int((cuff & ~mesh).sum()),
                "black_cuff": int((cuff & dark).sum()),
                "waist": int(waist.sum()),
                "wall_in_waist": int((waist & wall).sum()),
                "skin": int(arm.sum()),
                "arm_changed": int((arm & (abs(g - G) > 48)).sum()),
            }
        )
with csv_path.open("w") as f:
    writer = csv.DictWriter(f, fieldnames=data[0].keys())
    writer.writeheader()
    writer.writerows(data)
for name in ["base", "trial"]:
    rows = [r for r in data if r["version"] == name]
    print(
        name,
        len(rows),
        "stale",
        sum(r["stale"] for r in rows),
        "3D",
        sum(r["mode"] == "3d" for r in rows),
    )
    for k, den in [
        ("mesh_miss", "cuff"),
        ("black_cuff", "cuff"),
        ("wall_in_waist", "waist"),
        ("arm_changed", "skin"),
    ]:
        print(
            k,
            round(100 * sum(r[k] for r in rows) / sum(r[den] for r in rows), 3),
            max((r[k], r["frame"]) for r in rows),
        )
