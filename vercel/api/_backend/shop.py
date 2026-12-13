import base64
import io
import json
import secrets
import time
from typing import Literal

import qrcode
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from . import config as cfg

router = APIRouter(prefix="/api")


import hashlib
import re
from collections import Counter

from vercel.blob.sync import (
    BlobError,
    BlobNotFoundError,
    get_blob,
    head_blob,
    put_blob,
    query_blobs,
)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()[:32]


def store(key, payload):
    try:
        put_blob(
            key,
            json.dumps(payload).encode(),
            access="private",
            content_type="application/json",
        )
    except BlobError as exc:
        raise HTTPException(503, "Zapis chwilowo niedostępny.") from exc


class Session(BaseModel):
    sid: str = Field(pattern=r"^[a-zA-Z0-9-]{8,64}$")


class Event(Session):
    kind: Literal["start", "try", "select", "chat", "outfit"]
    product: str = ""


def record(kind, sid, product=""):
    if product not in cfg.catalog:
        product = "-"
    store(f"stats/{kind}/{digest(sid)}/{product}/{secrets.token_hex(10)}", 1)


@router.post("/analytics/events")
def event(e: Event):
    if e.kind in ("try", "select") and e.product not in cfg.catalog:
        raise HTTPException(422, "Nieznany produkt")
    record(e.kind, e.sid, e.product if e.kind in ("try", "select") else "")
    return {"ok": True}


@router.get("/analytics/summary")
def summary(x_admin_pin: str = Header("")):
    if not secrets.compare_digest(x_admin_pin.encode(), cfg.admin_pin.encode()):
        raise HTTPException(403, "Nieprawidłowy PIN")
    counts = Counter()
    unique = {k: set() for k in ("start", "try", "chat")}
    ranks = {"try": Counter(), "select": Counter()}
    total = n = 0
    for obj in query_blobs(prefix="stats/"):
        _, kind, sid, product, uid = obj.pathname.split("/")
        if kind in unique:
            unique[kind].add(sid)
        counts[kind] += 1
        if kind in ranks:
            ranks[kind][product] += 1
        if kind == "purchase":
            total += int(product)
            n += 1
    for k, v in unique.items():
        counts[k] = len(v)
    categories = {}
    for pid, value in ranks["select"].items():
        cat = cfg.catalog.get(pid, {}).get("category", "inne")
        categories[cat] = categories.get(cat, 0) + value

    def rate(k):
        return round(n * 100 / counts[k], 2) if counts.get(k) else 0

    return {
        "counts": counts,
        "ranks": ranks,
        "categories": categories,
        "purchases": n,
        "total": total / 100,
        "conversion": rate("start"),
        "average": round(total / 100 / n, 2) if n else 0,
        "qrConversion": rate("open"),
    }


class Item(BaseModel):
    id: str
    size: str
    qty: int = Field(default=1, ge=1, le=20)


class Cart(Session):
    items: list[Item] = Field(min_length=1, max_length=50)


@router.post("/cart")
def cart(c: Cart):
    items = []
    cents = 0
    for item in c.items:
        p = cfg.catalog.get(item.id)
        if not p or item.size not in p["availableSizes"]:
            raise HTTPException(422, "Sprawdź produkt i rozmiar")
        cents += round(p["price"] * 100) * item.qty
        items.append({**item.model_dump(), "product": p})
    return {"items": items, "total": cents / 100}


@router.post("/checkout/session")
def checkout(c: Cart):
    base = cfg.public_url()
    if not base:
        raise HTTPException(
            503,
            "Ustaw PUBLIC_APP_URL na adres HTTPS laptopa w sieci Wi-Fi i uruchom serwer ponownie.",
        )
    order = cart(c)
    token = secrets.token_urlsafe(24)
    url = f"{base}/checkout/{token}"
    buf = io.BytesIO()
    qrcode.make(url, box_size=10).save(buf, format="PNG")
    now = int(time.time())
    store(
        "cart/" + token,
        dict(
            sid=digest(c.sid),
            items=[i.model_dump() for i in c.items],
            expires=now + 60 * int(cfg.env["CHECKOUT_TTL_MINUTES"]),
        ),
    )
    record("qr", c.sid)
    return dict(
        **order,
        token=token,
        url=url,
        qr="data:image/png;base64," + base64.b64encode(buf.getvalue()).decode(),
    )


def read(token):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{32}", token):
        raise HTTPException(404, "Nieprawidłowy kod.")
    try:
        data = json.loads(get_blob("cart/" + token, access="private").body)
    except BlobNotFoundError:
        raise HTTPException(404, "Nieprawidłowy kod.")
    if data["expires"] <= time.time():
        raise HTTPException(404, "Kod wygasł.")
    order = cart(Cart(sid=data["sid"], items=data["items"]))
    key = "stats/purchase/{}/{}/{}".format(
        data["sid"], round(order["total"] * 100), digest(token)
    )
    return data["sid"], order, key


def paid(key):
    try:
        head_blob(key)
        return True
    except BlobNotFoundError:
        return False


@router.get("/checkout/{token}")
def get_checkout(token: str, opened: bool = False):
    sid, order, key = read(token)
    if opened:
        record("open", sid)
    return dict(**order, paid=paid(key))


@router.post("/checkout/{token}/complete")
def complete(token: str):
    _, _, key = read(token)
    if not paid(key):
        try:
            store(key, 1)
        except HTTPException:
            if not paid(key):
                raise
    return {"paid": True, "demo": True}
