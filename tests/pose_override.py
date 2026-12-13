"""Use an explicit local Pose Landmarker file for a browser test only."""

import os
from pathlib import Path


def override_pose(page):
    name = os.getenv("POSE_TASK")
    if not name:
        return lambda: None
    model = Path(name).resolve(strict=True)
    used = False

    def serve(route):
        nonlocal used
        used = True
        route.fulfill(path=model, content_type="application/octet-stream")

    page.context.route("**/vision/full.task", serve)

    def verify():
        if not used:
            raise RuntimeError(f"Browser did not request the test model {model.name}")

    return verify
