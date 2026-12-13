import base64
import io
import json
import wave
from concurrent.futures import ThreadPoolExecutor

import httpx
import zxingcpp
from PIL import Image


def test_shopping(client):
    sid = "session-a"
    catalog = client.get("/api/products").json()
    assert len(catalog) >= 8
    for p in catalog:
        assert client.get("/api/products/" + p["id"]).json() == p
        for path in (p["image"], p["tryOnImage"]):
            assert client.get(path).is_success
    assert client.get("/api/products/bad").status_code == 404
    for kind in ["start", "try", "select"]:
        assert client.post(
            "/api/analytics/events", json={"kind": kind, "sid": sid, "product": "away"}
        ).is_success
    assert client.get("/api/analytics/summary").status_code == 403

    def metrics():
        return client.get(
            "/api/analytics/summary", headers={"X-Admin-Pin": "test-pin"}
        ).json()

    before = metrics()
    cart = {
        "sid": sid,
        "items": [
            {"id": "away", "size": "M", "price": 0},
            {"id": "club", "size": "L"},
            {"id": "scarf", "size": "UNI"},
        ],
    }
    assert client.post("/api/cart", json=cart).json()["total"] == 555.97
    bad = {"sid": sid, "items": [{"id": "away", "size": "UNI"}]}
    assert client.post("/api/checkout/session", json=bad).status_code == 422
    qr = client.post("/api/checkout/session", json=cart).json()
    decoded = zxingcpp.read_barcode(
        Image.open(io.BytesIO(base64.b64decode(qr["qr"].split(",")[1])))
    )
    assert (
        decoded.text == qr["url"] == "https://192.0.2.10:3000/checkout/" + qr["token"]
    )
    path = "/api/checkout/" + qr["token"]
    assert client.get(path + "?opened=true").json()["total"] == 555.97
    with ThreadPoolExecutor(4) as pool:
        assert all(
            r.json()["paid"] for r in pool.map(client.post, [path + "/complete"] * 4)
        )
    assert client.get(path).json()["paid"]
    assert client.get("/api/checkout/invalid").status_code == 404
    result = metrics()
    assert result["purchases"] == before["purchases"] + 1
    assert round(result["total"] - before["total"], 2) == 555.97
    assert result["counts"]["open"] == before["counts"].get("open", 0) + 1
    assert result["average"] == 555.97 and result["ranks"]["try"]["away"] >= 1


def test_no_localhost(client, monkeypatch):
    from backend import config as cfg

    for url in (
        "https://localhost:3000",
        "https://127.0.0.2",
        "https://[::1]",
        "https://0.0.0.0",
        "not a URL",
        "http://192.0.2.4",
    ):
        monkeypatch.setitem(cfg.env, "PUBLIC_APP_URL", url)
        assert not cfg.public_url()
    assert (
        client.post(
            "/api/checkout/session",
            json={"sid": "session-b", "items": [{"id": "home", "size": "M"}]},
        ).status_code
        == 503
    )


def test_offline(client):
    assert set(client.get("/api/health").json()["services"].values()) == {
        "NOT CONFIGURED"
    }
    payload = {
        "sid": "session-c",
        "selected": ["away"],
        "message": "Dobierz outfit na mecz reprezentacji, mam budżet 600 zł",
    }
    result = client.post("/api/chat", json=payload).json()
    assert (
        result["ids"] == ["away", "club", "scarf"]
        and result["total"] == 555.97
        and not result["connected"]
    )
    assert "555,97 zł" in result["text"]
    for n in (0, 25, 48, 100, 215, 500):
        payload.update(message=f"Do {n} zł")
        assert client.post("/api/recommendations", json=payload).json()["total"] <= n
    payload.update(
        message="Pokaż coś casualowego",
        history=[{"role": "user", "content": "mam 60 zł"}],
    )
    assert client.post("/api/chat", json=payload).json()["ids"] == ["retro"]
    assert client.get("/api/speech/synthesize?text=Hej").status_code == 503
    assert (
        client.post(
            "/api/speech/transcribe", files={"file": ("a.webm", b"webm")}
        ).status_code
        == 415
    )


def test_proxies(client, monkeypatch):
    from backend import config as cfg

    for name in ("ollama", "stt", "tts", "sensor"):
        monkeypatch.setattr(cfg, name, "http://stand.test")

    class Chunks(httpx.AsyncByteStream):
        async def __aiter__(self):
            reply = json.dumps(
                {
                    "ids": ["away", "club", "scarf"],
                    "reason": "Czerwień pasuje na stadion.",
                }
            )
            data = "".join(
                json.dumps({"message": {"content": x}, "done": i == 1}) + "\n"
                for i, x in enumerate([reply[:8], reply[8:]])
            )
            for i in range(0, len(data), 7):
                yield data[i : i + 7].encode()

    def mock(req):
        path = req.url.path
        if path == "/api/tags":
            return httpx.Response(
                200, json={"models": [{"name": "other"}, {"name": "preferred"}]}
            )
        if path == "/api/chat":
            data = json.loads(req.content)
            assert (
                data["model"] == "preferred"
                and not data["think"]
                and data["keep_alive"] == -1
            )
            assert (
                data["stream"] and "Koszulka domowa" in data["messages"][0]["content"]
            )
            return httpx.Response(200, stream=Chunks())
        if path == "/tts":
            assert req.url.params["voice"] == "gosia"
            return httpx.Response(
                200, content=b"\x00\x01", headers={"X-Sample-Rate": "16000"}
            )
        if path == "/inference":
            assert all(
                value in req.content
                for value in (b"RIFF", b"language", b"pl", b"temperature", b"0.0")
            )
            return httpx.Response(200, json={"text": " Cześć "})
        if path == "/stream":
            return httpx.Response(200, text='data: {"distance_cm":90}\n\n')
        assert path in ["/health", "/distance", "/voices", "/"]
        return httpx.Response(200, json={"connected": True})

    original = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: original(transport=httpx.MockTransport(mock), **kw),
    )
    status = client.get("/api/health").json()
    assert status["model"] == "preferred" and set(status["services"].values()) == {
        "CONNECTED"
    }
    result = client.post(
        "/api/chat", json={"sid": "session-d", "message": "Mecz do 600 zł"}
    ).json()
    assert result["connected"] and result["text"].startswith("Czerwień pasuje")
    assert (
        client.post(
            "/api/chat", json={"sid": "session-d", "message": "Mecz do 35 zł"}
        ).json()["total"]
        == 0
    )
    data = io.BytesIO()
    with wave.open(data, "wb") as audio:
        audio.setparams((1, 2, 16000, 1, "NONE", ""))
        audio.writeframes(b"\x00" * 8000)
    assert (
        client.post(
            "/api/speech/transcribe", files={"file": ("test.wav", data.getvalue())}
        ).json()["text"]
        == "Cześć"
    )
    voice = client.get("/api/speech/synthesize?text=Hej")
    assert voice.content == b"\x00\x01" and voice.headers["X-Sample-Rate"] == "16000"
    assert client.get("/api/speech/synthesize?text=" + "x" * 601).status_code == 422
    for path in ("distance", "health"):
        assert client.get("/api/sensor/" + path).json()["connected"]
    assert "distance_cm" in client.get("/api/sensor/stream").text


def test_product_conversation(client):
    def ask(text, product):
        return client.post(
            "/api/chat",
            json={"sid": "session-kiosk", "message": text, "selected": [product]},
        ).json()

    assert ask("Pokaż czerwoną koszulkę", "home")["ids"] == ["away"]
    assert ask("Ile kosztuje?", "away")["total"] == 284.99
    assert ask("Jakie rozmiary?", "away")["ids"] == ["away"]
    assert ask("A coś tańszego?", "away")["ids"] == ["home"]
    assert ask("Zestaw na mecz, mam sześćset złotych.", "away")["total"] == 555.97

    assert "Zobacz plecy" in ask("Jak obejrzeć plecy?", "home")["text"]
    assert "Dobierz rozmiar" in ask("Jaki rozmiar polecasz?", "women")["text"]
    assert "nie mam tabeli" in ask("Jak dobrać rozmiar?", "retro")["text"]
