"""Short-lived, opt-in transfer of a single rendered JPEG, separate from checkout."""

import base64
import hashlib
import io
import re
import secrets
import time

import qrcode
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, BackgroundTasks, HTTPException, Request, Response
from fastapi.concurrency import run_in_threadpool
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel

from . import config as cfg
from . import photo_store

router = APIRouter(prefix="/api/photos")
TTL = 120
MAX_BYTES = 3_000_000
GONE = "Kod wygasł lub został zamknięty. Zrób nowe zdjęcie na stanowisku."


class Ticket(BaseModel):
    token: str


def address(token: str):
    # The random capability is also the only copy of the decryption key.
    # Neither the key nor the URL is persisted in the storage layer.
    return token[:10] + "-" + hashlib.sha256(token.encode()).hexdigest()


def decode(token: str):
    if not re.fullmatch(r"[0-9]{10}\.[a-f0-9]{64}", token):
        raise HTTPException(410, GONE)
    return int(token[:10]), bytes.fromhex(token[11:])


def share(raw: bytes):
    base = cfg.public_url()
    if not base:
        raise HTTPException(
            503, "Brak adresu dla telefonu. Ustaw PUBLIC_APP_URL na serwerze."
        )
    # Decode and re-encode just the pixels. Discard EXIF, comments and trailing data.
    try:
        with Image.open(io.BytesIO(raw), formats=["JPEG"]) as image:
            if min(image.size) < 32 or image.width * image.height > 6_000_000:
                raise HTTPException(413, "Nieobsługiwane wymiary zdjęcia.")
            buf = io.BytesIO()
            pixels = image.convert("RGB")
            pixels.info.clear()
            pixels.save(buf, "JPEG", quality=95, subsampling=0)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(400, "Nie udało się odczytać zdjęcia.") from None
    if buf.tell() > MAX_BYTES:
        raise HTTPException(413, "Zdjęcie jest za duże.")
    key = secrets.token_bytes(32)
    nonce = secrets.token_bytes(12)
    expires = int(time.time()) + TTL
    token = f"{expires}.{key.hex()}"
    name = address(token)
    payload = nonce + AESGCM(key).encrypt(nonce, buf.getvalue(), name.encode())
    code = io.BytesIO()
    # A fragment is never part of the HTTP request line or normal access log.
    qrcode.make(f"{base}/photo#{token}", box_size=10).save(code, format="PNG")
    photo_store.put(name, payload)
    return {
        "token": token,
        "qr": "data:image/png;base64," + base64.b64encode(code.getvalue()).decode(),
        "ttl": max(0, int(expires - time.time())),
    }


@router.post("")
async def create(request: Request, background: BackgroundTasks):
    if request.headers.get("content-type") != "image/jpeg":
        raise HTTPException(415, "Wymagany jest plik JPEG.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, "Zdjęcie jest za duże.")
        data.extend(chunk)
    result = await run_in_threadpool(share, bytes(data))
    background.add_task(photo_store.sweep)
    return result


@router.post("/read")
def read(ticket: Ticket):
    expires, key = decode(ticket.token)
    if expires <= time.time():
        raise HTTPException(410, GONE)
    name = address(ticket.token)
    raw = photo_store.get(name)
    if not raw or expires <= time.time():
        raise HTTPException(410, GONE)
    try:
        image = AESGCM(key).decrypt(raw[:12], raw[12:], name.encode())
    except (InvalidTag, ValueError):
        raise HTTPException(410, GONE) from None
    return Response(
        image,
        media_type="image/jpeg",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": 'attachment; filename="ONME.jpg"',
        },
    )


@router.post("/revoke", status_code=204)
def revoke(ticket: Ticket):
    decode(ticket.token)
    photo_store.remove(address(ticket.token))
