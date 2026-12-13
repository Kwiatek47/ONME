"""Single-process kiosk. No images are ever written to the filesystem."""

import threading
import time

from fastapi import HTTPException

_lock = threading.Lock()
_frames: dict[str, bytes] = {}
_timer: threading.Timer | None = None


def sweep():
    global _timer
    with _lock:
        if _timer:
            _timer.cancel()
            _timer = None
        now = time.time()
        for name in list(_frames):
            if int(name[:10]) <= now:
                del _frames[name]
        if _frames:
            delay = min(int(name[:10]) for name in _frames) - now
            _timer = threading.Timer(max(0.1, delay), sweep)
            _timer.daemon = True
            _timer.start()


def put(name: str, payload: bytes):
    with _lock:
        if (
            len(_frames) >= 24
            or sum(map(len, _frames.values())) + len(payload) > 32_000_000
        ):
            raise HTTPException(503, "Stanowisko jest zajęte. Spróbuj za chwilę.")
        _frames[name] = payload


def get(name: str):
    with _lock:
        return _frames.get(name)


def remove(name: str):
    with _lock:
        _frames.pop(name, None)
