import base64
import io
import json
import secrets
import sqlite3
import time
from contextlib import contextmanager
from typing import Literal, Protocol

import qrcode
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from . import config as cfg

router = APIRouter(prefix="/api")


@contextmanager
def database():
    con = sqlite3.connect(cfg.data / "shop.db", timeout=6)
    try:
        with con:
            yield con
    finally:
        con.close()


with database() as db:
    db.executescript("""
    CREATE TABLE IF NOT EXISTS events(kind TEXT, sid TEXT, product TEXT);
    CREATE TABLE IF NOT EXISTS checkouts(token TEXT PRIMARY KEY, sid TEXT, items TEXT, cents INTEGER, expires INT);
    CREATE TABLE IF NOT EXISTS orders(token TEXT PRIMARY KEY, cents INT, created INT, provider TEXT, items TEXT);
    """)


class Session(BaseModel):
    sid: str = Field(pattern=r"^[a-zA-Z0-9-]{8,64}$")


class Event(Session):
    kind: Literal["start", "try", "select", "chat", "outfit"]
    product: str = ""


def record(kind, sid, product=""):
    with database() as db:
        db.execute("INSERT INTO events VALUES(?,?,?)", (kind, sid, product))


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
    with database() as db:
        counts = dict(
            db.execute(
                "SELECT kind, CASE WHEN kind IN ('start','try','chat') THEN COUNT(DISTINCT sid) ELSE COUNT(*) END FROM events GROUP BY kind"
            )
        )
        n, total = db.execute(
            "SELECT count(*),coalesce(sum(cents),0) FROM orders"
        ).fetchone()
        ranks = {
            k: dict(
                db.execute(
                    "SELECT product,count(*) FROM events WHERE kind=? GROUP BY product ORDER BY count(*) DESC",
                    (k,),
                )
            )
            for k in ("try", "select")
        }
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
    with database() as db:
        db.execute("DELETE FROM checkouts WHERE expires<=?", (now,))
        db.execute(
            "INSERT INTO checkouts VALUES(?,?,?,?,?)",
            (
                token,
                c.sid,
                json.dumps(order["items"]),
                round(order["total"] * 100),
                now + 60 * int(cfg.env["CHECKOUT_TTL_MINUTES"]),
            ),
        )
        db.execute("INSERT INTO events VALUES('qr',?,'')", (c.sid,))
    return dict(
        **order,
        token=token,
        url=url,
        qr="data:image/png;base64," + base64.b64encode(buf.getvalue()).decode(),
    )


def read(db, token):
    row = db.execute(
        "SELECT sid,items,cents,expires FROM checkouts WHERE token=?", (token,)
    ).fetchone()
    if not row or row[3] <= time.time():
        raise HTTPException(
            404, "Kod wygasł lub jest nieprawidłowy. Wygeneruj nowy kod w kiosku."
        )
    return row[:3]


@router.get("/checkout/{token}")
def get_checkout(token: str, opened: bool = False):
    with database() as db:
        sid, items, cents = read(db, token)
        paid = bool(
            db.execute("SELECT 1 FROM orders WHERE token=?", (token,)).fetchone()
        )
        if opened:
            db.execute("INSERT INTO events VALUES('open',?,'')", (sid,))
    return {"items": json.loads(items), "total": cents / 100, "paid": paid}


class PaymentProvider(Protocol):
    def complete(self, token: str) -> dict: ...


class DemoPayment:
    def complete(self, token):
        with database() as db:
            db.execute("BEGIN IMMEDIATE")
            sid, items, cents = read(db, token)
            inserted = db.execute(
                "INSERT OR IGNORE INTO orders VALUES(?,?,?,'demo',?)",
                (token, cents, int(time.time()), items),
            )
            if inserted.rowcount:
                db.execute("INSERT INTO events VALUES('purchase',?,'')", (sid,))
        return {"paid": True, "demo": True}


provider: PaymentProvider = DemoPayment()


@router.post("/checkout/{token}/complete")
def complete(token: str):
    return provider.complete(token)
