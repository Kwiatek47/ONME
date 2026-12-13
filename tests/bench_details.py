"""Secondary indicators on the two KM1163 orientations. All distances are pixels."""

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
parser.add_argument("--clean-only", action="store_true")
args = parser.parse_args()
root = args.work
clips = ["00_clean"] if args.clean_only else ["00_clean", "01_mirror"]
poses = [
    json.loads(line)
    for line in (root / "v3/00_clean/track.jsonl").read_text().splitlines()
]
rows = []
for clip in clips:
    source = cv.VideoCapture(str(root / "KITMIRROR-bench/input" / f"{clip}.mp4"))
    for i in range(489):
        ok, raw = source.read()
        if not (70 <= i <= 112 or 382 <= i <= 442 or 450 <= i <= 488):
            continue
        pt = poses[i]["landmarks"][0]
        sx = round((2 - pt[1][0] - pt[2][0]) * 234)
        if clip == "01_mirror":
            sx = 468 - sx
        sy = round((pt[1][1] + pt[2][1]) * 416)
        h = np.clip(round((pt[-1][1] + pt[-2][1]) * 416) - sy, 190, 285)
        # Approximate outside of either upper arm using the bright wall.
        pixels = []
        for y in range(int(sy + 0.04 * h), int(sy + 0.39 * h), 3):
            for d in (-1, 1):
                line = sx + d * np.arange(int(0.86 * h), int(0.3 * h), -1)
                line = line[(line > 8) & (line < 459)]
                change = np.flatnonzero(raw[y, line, 1] < 152)
                if len(change) and change[0] > 4:
                    x = line[change[0]]
                    if raw[y, x + d * 4, 1] > 181 and raw[y, x - d * 4, 1] < 127:
                        pixels.append((y, x, d))
        for ver in ["v3", args.build]:
            im = cv.imread(str(root / ver / clip / f"{i:03}.jpg"))
            # Largest contiguous red area below the collar; ignore sparse red pixels.
            box = np.s_[
                int(sy + 0.04 * h) : int(sy + 0.39 * h),
                max(0, int(sx - 0.46 * h)) : int(sx + 0.46 * h),
            ]
            b, g, r = cv.split(im[box].astype("int16"))
            num, labels, stats, centers = cv.connectedComponentsWithStats(
                ((r - g > 65) & (r - b > 55)).astype("uint8")
            )
            area = 0
            offset = ""
            detail = ""
            if num > 1:
                k = 1 + int(np.argmax(stats[1:, 4]))
                x, y, w, ht, area = map(int, stats[k])
                if area > 100 and 0.46 < w / ht < 1.6:
                    offset = round(centers[k][0] + max(0, int(sx - 0.46 * h)) - sx, 2)
                    patch = im[box][
                        max(0, y - 3) : y + ht + 3, max(0, x - 3) : x + w + 3
                    ].astype("float32")
                    # Red-green gradient along vertical motion of the crest.
                    detail = round(
                        float(
                            np.abs(
                                np.diff(patch[:, :, 2] - patch[:, :, 1], axis=0)
                            ).mean()
                        ),
                        3,
                    )
            fringe = []
            for y, x, d in pixels:
                band = im[y, x + d * np.arange(-6, 7), 1].astype(float)
                fringe.append(
                    max(0, min(band[:3].mean(), band[-3:].mean()) - band[4:9].min())
                )
            phase = (
                "jump"
                if 463 <= i <= 469 or 477 <= i <= 481
                else "rest"
                if i < 450
                else "other"
            )
            rows.append(
                {
                    "clip": clip,
                    "frame": i,
                    "version": ver,
                    "phase": phase,
                    "red_x": offset,
                    "vertical_detail": detail,
                    "edge_samples": len(fringe),
                    "fringe": round(float(np.mean(fringe)), 3) if fringe else "",
                }
            )
    source.release()
with (root / (args.build + "-details.csv")).open("w") as f:
    writer = csv.DictWriter(f, fieldnames=rows[0])
    writer.writeheader()
    writer.writerows(rows)
for clip in clips:
    for ver in ("v3", args.build):
        for phase in ("rest", "jump"):
            a = [
                r
                for r in rows
                if r["clip"] == clip and r["version"] == ver and r["phase"] == phase
            ]
            xs = [r["red_x"] for r in a if r["red_x"] != ""]
            print(
                clip,
                ver,
                phase,
                len(xs),
                sum(x > 0 for x in xs),
                "right",
                *[
                    round(float(np.median([r[k] for r in a if r[k] != ""])), 2)
                    for k in ("red_x", "vertical_detail", "fringe")
                ],
            )
