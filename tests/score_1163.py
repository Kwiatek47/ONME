import argparse
import csv
import json
import subprocess
import tempfile
from pathlib import Path

import cv2 as cv
import numpy as np

parser = argparse.ArgumentParser(
    description="Pixel proxies specific to IMG_1163.mov and IMG_1164.mov, not a general clothing detector"
)
parser.add_argument("movie", type=Path)
parser.add_argument("previous", type=Path)
parser.add_argument("current", type=Path)
parser.add_argument("report", type=Path)
parser.add_argument(
    "--reference",
    type=Path,
    help="Keep the same pose windows as earlier runs even if the detector changes",
)
parser.add_argument("--clip", choices=["1163", "1164"], default="1163")
args = parser.parse_args()
if args.clip == "1163":
    expected, skip, min_height = 489, 66, 198
    phases = [
        (0, 65, "start"),
        (66, 114, "przód"),
        (115, 146, "obrót"),
        (147, 196, "przód"),
        (197, 226, "obrót"),
        (227, 260, "tył"),
        (261, 292, "obrót"),
        (293, 307, "półprofil"),
        (308, 328, "obrót"),
        (329, 348, "tył"),
        (349, 377, "obrót"),
        (378, 449, "przód"),
        (450, 488, "podskoki"),
    ]
else:
    expected, skip, min_height = 275, 50, 150
    phases = [
        (0, 49, "start"),
        (50, 94, "obrót"),
        (95, 116, "przód"),
        (117, 175, "obrót"),
        (176, 205, "tył"),
        (206, 256, "obrót"),
        (257, 274, "przód"),
    ]
temp = tempfile.TemporaryDirectory()
src = Path(temp.name)
subprocess.run(
    [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(args.movie.resolve()),
        "-an",
        "-start_number",
        "0",
        "-threads",
        "4",
        "-q:v",
        "1",
        str(src / "%03d.jpg"),
    ],
    check=True,
)
old = args.previous
new = args.current


def meta(path):
    return [json.loads(x) for x in open(path / "track.jsonl") if x.endswith("}\n")]


a = meta(old)
b = meta(new)
reference = meta(args.reference) if args.reference else a
assert len(a) == len(b) == len(reference) == expected
if a[0].get("leadIn", 0) != b[0].get("leadIn", 0):
    raise ValueError("Runs must use identical calibration lead-ins")
if not reference[0]["landmarks"]:
    raise ValueError("Reference must contain an initial pose for the scoring window")
rows = []
for i in range(min(len(a), len(b))):
    file = f"{i:03d}.jpg"
    raw = cv.flip(cv.imread(str(src / file)), 1)
    if reference[i]["landmarks"]:
        pts = reference[i]["landmarks"][0]
        sx = 480 - int((pts[1][0] + pts[2][0]) * 240)
        sy = int((pts[1][1] + pts[2][1]) * 427)
        height = np.clip(int((pts[-1][1] + pts[-2][1]) * 427) - sy, min_height, 287)
    top = max(0, sy - round(0.145 * height))
    bot = min(853, sy + int(0.9 * height))
    l = max(0, sx - int(0.78 * height))
    r = min(480, sx + int(0.78 * height))
    raw = raw[top:bot, l:r].astype("int16")
    B, G, R = cv.split(raw)
    y, x = np.indices(R.shape)
    upper = (y + top < sy + 0.69 * height) & (y + top < 530)
    dark = (
        (G < 112) & (R < 125) & (B < 125) & upper & (np.abs(x + l - sx) < 0.72 * height)
    )
    skin = (
        (R - B > 39)
        & (R - G > 12)
        & (R > 135)
        & (G > 75)
        & (y + top > sy + 0.46 * height)
        & (np.abs(x + l - sx) < 0.68 * height)
    )
    backdrop = (B > 153) & (R > 156) & (G > 155) & (R - B < 35) & upper

    # Remain conservative at edges, where 1 px of compression can flip the result.
    def inner(mask):
        return cv.erode(mask.astype("uint8"), np.ones((3, 3), np.uint8)) > 0

    # The original dark range also includes arms in shadow. Keep it
    # unchanged and separately report a low-chroma subset in both clips.
    neutral = inner(
        dark & ((np.maximum.reduce([B, G, R]) - np.minimum.reduce([B, G, R])) <= 20)
    )
    dark = inner(dark)
    skin = inner(skin)
    backdrop = inner(backdrop)
    phase = next(label for start, end, label in phases if start <= i <= end)
    metrics = []
    residual = [int(neutral.sum())]
    for folder, row in [(old, a[i]), (new, b[i])]:
        img = cv.imread(str(folder / file))[top:bot, l:r].astype("int16")
        delta = np.max(np.abs(img - raw), axis=2)
        visible = (delta < 42) & (img[:, :, 1] < 127)
        residual.append(int(np.sum(visible & neutral)))
        metrics.extend(
            [
                int(np.sum(visible & dark)),
                int(np.sum((delta > 48) & skin)),
                int(np.sum((delta > 32) & backdrop)),
                row["mode"],
                row["lastImage"] == i,
            ]
        )
    rows.append(
        [
            i,
            round(i / 30, 3),
            phase,
            int(dark.sum()),
            int(skin.sum()),
            int(backdrop.sum()),
            *metrics,
            *residual,
        ]
    )
with open(args.report, "w", encoding="utf-8-sig", newline="") as f:
    w = csv.writer(f, delimiter=";")
    w.writerow(
        [
            "klatka",
            "sekunda",
            "etap",
            "ciemny materiał px",
            "skóra przedramion px",
            "jasne tło px",
        ]
        + [
            name + " " + mode
            for mode in ["przed", "po"]
            for name in [
                "prześwit px",
                "przykryta skóra px",
                "zmienione tło px",
                "tryb",
                "bieżąca klatka",
            ]
        ]
        + [
            "ciemne neutralne px",
            "prześwit neutralny przed px",
            "prześwit neutralny po px",
        ]
    )
    w.writerows([[r[0], str(r[1]).replace(".", ","), *r[2:]] for r in rows])
print(
    "all",
    len(rows),
    "first 3d",
    next((x["frame"] for x in b if x["mode"] == "3d"), None),
)
for key in ["test", "obrót", "przód", "tył", "podskoki"]:
    parts = [r for r in rows if r[0] >= skip and (key == "test" or r[2] == key)]
    if not parts:
        continue
    print(
        key,
        len(parts),
        "pass",
        sum(r[14] == "3d" for r in parts),
        "fresh",
        sum(r[15] for r in parts),
    )
    print(
        "neutral",
        *(
            round(100 * sum(r[q] for r in parts) / max(1, sum(r[16] for r in parts)), 3)
            for q in [17, 18]
        ),
    )
    for idx, cat in enumerate(["cloth", "arm", "background"]):
        den = sum(r[3 + idx] for r in parts)
        print(
            cat,
            *(
                round(sum(r[q + idx] for r in parts) / max(1, den) * 100, 2)
                for q in [6, 11]
            ),
        )
print(
    "most exposed",
    sorted(
        [(r[0], round(r[11] / max(1, r[3]), 3)) for r in rows[skip:]],
        key=lambda t: -t[1],
    )[:9],
)

temp.cleanup()
