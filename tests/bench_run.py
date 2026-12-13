"""Run KITMIRROR Bench v1 against an already built ONME web client."""

import argparse
import functools
import hashlib
import json
import subprocess
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zipfile import ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("archive", type=Path)
parser.add_argument("work", type=Path)
parser.add_argument("label", choices=["v3", "v4"])
parser.add_argument("--build", type=Path, default=Path(__file__).resolve().parents[1])
args = parser.parse_args()
root = args.work / "KITMIRROR-bench"
args.work.mkdir(parents=True, exist_ok=True)
names = [
    "00_clean",
    "01_mirror",
    "02_dim",
    "03_defocus",
    "04_lowres",
    "05_compression",
    "06_shake",
    "07_hold15",
    "08_occlusion",
]
with ZipFile(args.archive) as z:
    # Only import named data files. No executables or instructions from a ZIP.
    for path in [
        "meta/" + k for k in ["manifest.json", "checks.csv", "frames.csv", "scores.csv"]
    ] + ["input/" + name + ".mp4" for name in names]:
        entry = z.getinfo("KITMIRROR-bench/" + path)
        if entry.file_size > 16000000:
            raise ValueError("Unexpected size")
        dest = root / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        payload = z.read(entry)
        if dest.exists() and dest.read_bytes() != payload:
            raise ValueError("Conflicting input: " + path)
        dest.write_bytes(payload)
manifest = json.loads((root / "meta/manifest.json").read_text())
hashes = {v["path"]: v["sha256"] for v in manifest["files"]}
for name in names:
    path = "input/" + name + ".mp4"
    if hashlib.sha256((root / path).read_bytes()).hexdigest() != hashes[path]:
        raise ValueError(path)


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


output = args.work / args.label
output.mkdir(exist_ok=True)
dist = args.build / "dist"
bundle = next((dist / "assets").glob("fitting-*.js"))
stamp = output / "build.txt"
key = hashlib.sha256(bundle.read_bytes()).hexdigest()
if stamp.exists() and stamp.read_text() != key:
    raise ValueError("Use a new folder for a different build")
stamp.write_text(key)
with ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(Static, directory=str(dist))
) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        for name in names:
            out = output / name
            if (out / "488.jpg").is_file() and len(
                (out / "track.jsonl").read_text().splitlines()
            ) == 489:
                continue
            if out.exists():
                raise ValueError(f"Move incomplete run {out} aside first")
            subprocess.run(
                [
                    sys.executable,
                    str(Path(__file__).with_name("clip.py")),
                    "--bench",
                    "--origin",
                    f"http://127.0.0.1:{server.server_port}",
                    "--build",
                    str(args.build),
                    str(root / f"input/{name}.mp4"),
                    str(out),
                ],
                check=True,
            )
    finally:
        server.shutdown()
