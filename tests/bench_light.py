"""Measure the response to paired lighting changes in KITMIRROR Bench v1."""

import argparse
import csv
import json
from pathlib import Path

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
parser = argparse.ArgumentParser()
parser.add_argument("work", type=Path)
parser.add_argument("build")
parser.add_argument("--limit", type=int, default=489)
args = parser.parse_args()
root = args.work
b = root / "KITMIRROR-bench"
checkpoints = {
    int(r["source_frame"]): r["id"]
    for r in csv.DictReader((b / "meta/checks.csv").read_text().splitlines())
}
clips = ["00_clean", "02_dim"]
folders = [root / "v3", root / args.build]
streams = [cv.VideoCapture(str(b / f"input/{c}.mp4")) for c in clips]
poses = [
    json.loads(line)
    for line in (root / "v3/00_clean/track.jsonl").read_text().splitlines()
]
rows = []


def luma(x):
    return cv.cvtColor(x, cv.COLOR_BGR2GRAY)


def median(x, mask):
    return float(np.median(x[mask]))


for i in range(args.limit):
    im, dark = [s.read()[1] for s in streams]
    if i < 46:
        continue
    pt = poses[i]["landmarks"][0]
    sx = round((2 - pt[1][0] - pt[2][0]) * 234)
    sy = round((pt[1][1] + pt[2][1]) * 416)
    h = np.clip(round((pt[-1][1] + pt[-2][1]) * 416) - sy, 190, 285)
    y, x = np.ogrid[:832, :468]
    bg = (
        (luma(im) > 167)
        & (luma(im) < 250)
        & (y < 510)
        & (y > 40)
        & (abs(x - sx) > 0.64 * h)
    )
    bg[::2, :] = False
    if bg.sum() < 500:
        continue
    box = np.s_[
        int(sy + h * 0.1) : int(sy + h * 0.7),
        max(0, int(sx - 0.29 * h)) : int(sx + 0.29 * h),
    ]
    out = [
        [cv.imread(str(path / c / f"{i:03}.jpg"))[box] for c in clips]
        for path in folders
    ]
    # Freeze the region once, using the original dark top and bright neutral V3 cloth.
    ref = out[0][0]
    mask = (luma(im[box]) < 106) & (luma(ref) > 115) & (np.ptp(ref, axis=2) < 30)
    mask = cv.erode(mask.astype("uint8"), np.ones((5, 5), np.uint8)) > 0
    if mask.sum() < 500:
        continue
    row = {"frame": i, "check": checkpoints.get(i, ""), "pixels": int(mask.sum())}
    for key, vals in [
        ("scene", [median(luma(f), bg) for f in [im, dark]]),
        ("v3", [median(luma(f), mask) for f in out[0]]),
        ("new", [median(luma(f), mask) for f in out[1]]),
    ]:
        row[key + "_bright"], row[key + "_dim"] = vals
        row[key + "_drop"] = round(100 * (1 - vals[1] / vals[0]), 3)
        if key != "scene":
            row[key + "_gap"] = round(abs(row[key + "_drop"] - row["scene_drop"]), 3)
    rows.append(row)
for s in streams:
    s.release()
with (root / f"{args.build}-light.csv").open("w") as f:
    w = csv.DictWriter(f, fieldnames=rows[0])
    w.writeheader()
    w.writerows(rows)
for subset in [[r for r in rows if r["check"]], rows]:
    if not subset:
        continue
    print(
        len(subset),
        {
            k: round(float(np.mean([r[k] for r in subset])), 3)
            for k in ["scene_drop", "v3_drop", "new_drop", "v3_gap", "new_gap"]
        },
    )
for r in rows:
    if r["check"]:
        print(
            r["frame"],
            *(
                r[k]
                for k in ["scene_drop", "v3_drop", "new_drop", "new_bright", "new_dim"]
            ),
        )
