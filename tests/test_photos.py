import base64
import io
import time

import zxingcpp
from PIL import Image


def jpeg():
    buf = io.BytesIO()
    Image.new("RGB", (96, 128), "crimson").save(
        buf, "JPEG", comment=b"NOT_FOR_TRANSFER"
    )
    return buf.getvalue()


def post(client, raw):
    return client.post(
        "/api/photos", headers={"Content-Type": "image/jpeg"}, content=raw
    )


def test_photo_qr_and_revoke(client):
    from backend import photo_store, photos

    original = jpeg()
    r = post(client, original)
    assert r.status_code == 200
    assert r.headers["cache-control"] == "no-store"
    body = r.json()
    assert 115 <= body["ttl"] <= 120
    token = body["token"]
    ticket = {"token": token}
    qr = zxingcpp.read_barcode(
        Image.open(io.BytesIO(base64.b64decode(body["qr"].split(",")[1])))
    )
    assert qr.text == "https://192.0.2.10:3000/photo#" + token
    assert client.get("/photo").status_code == 200
    path = photos.address(token)
    assert token not in path
    encrypted = photo_store.get(path)
    assert encrypted and not encrypted.startswith(b"\xff\xd8")
    data = client.post("/api/photos/read", json=ticket)
    assert data.status_code == 200 and data.headers["content-type"] == "image/jpeg"
    assert data.headers["cache-control"] == "no-store"
    assert "attachment" in data.headers["content-disposition"]
    assert b"NOT_FOR_TRANSFER" not in data.content
    assert Image.open(io.BytesIO(data.content)).size == (96, 128)
    assert (
        client.post(
            "/api/photos/read",
            json={"token": token[:-1] + ("e" if token[-1] == "a" else "a")},
        ).status_code
        == 410
    )
    assert client.post("/api/photos/revoke", json=ticket).status_code == 204
    assert client.post("/api/photos/revoke", json=ticket).status_code == 204
    assert not photo_store.get(path)
    assert client.post("/api/photos/read", json=ticket).status_code == 410


def test_photo_expiry_and_isolation(client, monkeypatch):
    from backend import photo_store, photos

    first = post(client, jpeg()).json()["token"]
    second = post(client, jpeg()).json()["token"]
    assert first != second
    client.post("/api/photos/revoke", json={"token": first})
    assert client.post("/api/photos/read", json={"token": second}).status_code == 200
    now = time.time() + 121
    monkeypatch.setattr(photos.time, "time", lambda: now)
    assert client.post("/api/photos/read", json={"token": second}).status_code == 410
    photo_store.sweep()
    assert not photo_store.get(photos.address(second))


def test_photo_limits(client, monkeypatch):
    from backend import config

    assert client.post("/api/photos", json={}).status_code == 415
    assert post(client, b"invalid").status_code == 400
    assert post(client, b"1" * 3_000_001).status_code == 413
    assert client.post("/api/photos/read", json={"token": "oops"}).status_code == 410
    monkeypatch.setattr(config, "public_url", lambda: "")
    assert post(client, jpeg()).status_code == 503
