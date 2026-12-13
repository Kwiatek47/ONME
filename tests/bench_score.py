"""Paired, pixel-level proxies for KITMIRROR Bench v1. Never treats prior AR as truth."""

import argparse
import csv
import json
from pathlib import Path

import cv2 as cv
import numpy as np

cv.setNumThreads(1)
parser = argparse.ArgumentParser()
for name in ["bench", "before", "after", "output"]:
    parser.add_argument(name, type=Path)
parser.add_argument("--ids", nargs="*")
parser.add_argument(
    "--relative-cloth",
    action="store_true",
    help="Sensitivity check only. Scale dark-cloth thresholds with scene brightness.",
)
args = parser.parse_args()
args.output.mkdir(exist_ok=True, parents=True)


def records(file):
    with open(args.bench / "meta" / file, encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def write(file, rows):
    with open(args.output / file, "w", encoding="utf8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0])
        writer.writeheader()
        writer.writerows(rows)


def meta(folder):
    return [json.loads(row) for row in open(folder / "track.jsonl")]


def erode(mask):
    return cv.erode(mask.astype("uint8"), np.ones((3, 3), np.uint8)) > 0


def ratio(a, b):
    return round(100 * a / b, 4) if b else None


frames = records("frames.csv")
checks = records("checks.csv")
allrows = []
summary = []
poses = meta(args.before / "00_clean")
for movie in sorted((args.bench / "input").glob("*.mp4")):
    name = movie.stem
    if args.ids and name not in args.ids:
        continue
    folders = [root / name for root in [args.before, args.after]]
    data = [meta(folder) for folder in folders]
    info = [i for i in frames if i["id"] == name]
    assert len(info) == len(data[0]) == len(data[1]) == 489
    src = cv.VideoCapture(str(movie))
    rows = []
    for i, rec in enumerate(info):
        ok, raw = src.read()
        assert ok and raw.shape == (832, 468, 3)
        sf = int(rec["source_frame"])
        pts = poses[sf]["landmarks"][0]
        sx = (1 - (pts[1][0] + pts[2][0]) / 2) * 468
        sy = (pts[1][1] + pts[2][1]) * 416
        th = np.clip((pts[-1][1] + pts[-2][1]) * 416 - sy, 190, 285)
        if int(rec["mirror_x"]):
            sx = 468 - sx
        sx += int(rec["dx_px"])
        sy += int(rec["dy_px"])
        x0, x1 = max(0, int(sx - 0.81 * th)), min(468, int(sx + 0.81 * th))
        y0, y1 = max(0, int(sy - 0.33 * th)), min(832, int(sy + 1.23 * th))
        crop = np.s_[y0:y1, x0:x1]
        a = raw[crop].astype(np.int16)
        B, G, R = cv.split(a)
        y, x = np.ogrid[y0:y1, x0:x1]
        t = (y - sy) / th
        d = abs(x - sx) / th
        left, right = int(rec["occluder_x0"]), int(rec["occluder_x1_exclusive"])
        panel = (x >= left + 3) & (x < right - 3) & (t > -0.1) & (t < 1) & (d < 0.53)
        clear = (x < left - 2) | (x > right + 2)
        light = max(0.35, min(1.2, np.percentile(G[::6, ::6], 93) / 210))
        cloth_scale = light if args.relative_cloth else 1.0
        chroma = a.max(2) - a.min(2)
        dark = erode(
            (G < 100 * light)
            & (R < 116 * light)
            & (B < 116 * light)
            & (chroma < 23 * light + 2)
            & clear
        )
        skin = erode(
            (R - B > 35 * light)
            & (R - G > 12 * light)
            & (R > 132 * light)
            & (G > 72 * light)
            & clear
        )
        masks = {
            "shoulder": dark & (t > -0.11) & (t < 0.22) & (d < 0.59),
            "cloth": dark & (t > -0.11) & (t < 0.70) & (d < 0.72),
            "arm": skin & (t > 0.41) & (t < 1.02) & (d < 0.75),
            "neck": skin & (t < 0.05) & (d < 0.33),
            "panel": panel,
            "bg": erode(
                (B > 155 * light)
                & (R > 156 * light)
                & (G > 155 * light)
                & (chroma < 38)
                & clear
            )
            & (t > -0.16)
            & (t < 0.7),
        }
        row = {
            "clip": name,
            "frame": i,
            "source": sf,
            "check": "|".join(
                c["id"]
                for c in checks
                if int(c["start_inclusive"]) <= sf <= int(c["end_inclusive"])
            ),
        }
        for key, mask in masks.items():
            row[key] = int(mask.sum())
        for version, folder, tracking in zip(["a", "b"], folders, data):
            state = tracking[i]
            assert state["frame"] == i
            out = cv.imread(str(folder / f"{i:03}.jpg"))[crop].astype(np.int16)
            delta = np.max(abs(out - a), axis=2)
            red = (out[:, :, 2] - out[:, :, 1] > 65) & (
                out[:, :, 2] - out[:, :, 0] > 50
            )
            row[version + "_mode"] = state["mode"]
            row[version + "_stale"] = int(state["lastImage"] != i)
            for key, mask in masks.items():
                if key in ["shoulder", "cloth"]:
                    bad = (delta < 42 * cloth_scale) & (
                        out[:, :, 1] < 127 * cloth_scale
                    )
                elif key == "neck":
                    bad = red & (delta > 42)
                elif key == "arm":
                    bad = delta > 48
                else:
                    bad = delta > 32
                row[version + "_" + key] = int((mask & bad).sum())
        rows.append(row)
    src.release()
    allrows.extend(rows)
    valid = [
        r
        for r in rows
        if r["a_mode"] == r["b_mode"] == "3d" and not r["a_stale"] and not r["b_stale"]
    ]
    for version in "ab":
        result = {
            "clip": name,
            "version": version,
            "first3d": next(
                (r["frame"] for r in rows if r[version + "_mode"] == "3d"), None
            ),
            "frames3d": sum(r[version + "_mode"] == "3d" for r in rows),
            "stale": sum(r[version + "_stale"] for r in rows),
            "paired": len(valid),
        }
        for key in masks:
            window = rows if key == "panel" else valid
            result[key] = ratio(
                sum(r[version + "_" + key] for r in window), sum(r[key] for r in window)
            )
        print(result, flush=True)
        summary.append(result)
    write("summary.csv", summary)
    write("frames.csv", allrows)
