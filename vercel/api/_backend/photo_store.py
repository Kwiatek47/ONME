"""Only ciphertext in private Blob. Keys are held by the kiosk and the phone."""

import time
from itertools import islice

from fastapi import HTTPException
from vercel.blob.sync import (
    BlobError,
    BlobNotFoundError,
    delete_blob,
    get_blob,
    put_blob,
    query_blobs,
)

PREFIX = "fan-photos/"
UNAVAILABLE = "Zdjęcia są chwilowo niedostępne. Spróbuj ponownie."


def put(name: str, payload: bytes):
    try:
        put_blob(
            PREFIX + name,
            payload,
            access="private",
            content_type="application/octet-stream",
            cache_control_max_age=60,
        )
    except BlobError as exc:
        raise HTTPException(503, UNAVAILABLE) from exc


def get(name: str):
    try:
        return get_blob(PREFIX + name, access="private").body
    except BlobNotFoundError:
        return None
    except BlobError as exc:
        raise HTTPException(503, UNAVAILABLE) from exc


def remove(name: str):
    try:
        delete_blob(PREFIX + name)
    except BlobNotFoundError:
        pass
    except BlobError as exc:
        raise HTTPException(503, UNAVAILABLE) from exc


def sweep():
    # Normal deletion happens on dialog close. Also collect abandoned uploads
    # (power loss, offline kiosk) on the next transfer, in bounded batches.
    try:
        now = time.time()
        expired = []
        for obj in islice(query_blobs(prefix=PREFIX, page_size=100), 100):
            stamp = obj.pathname[len(PREFIX) :][:10]
            if stamp.isdigit() and int(stamp) <= now:
                expired.append(obj.pathname)
        if expired:
            delete_blob(expired)
    except BlobError:
        pass
