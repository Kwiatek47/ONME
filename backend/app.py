import asyncio
import io
import wave

import httpx
from fastapi import FastAPI, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import config as cfg
from . import eleven, photos, shop, stylist

local_voice = None
if cfg.env.get("ONME_LOCAL_VOICE", cfg.env.get("KITMIRROR_LOCAL_VOICE")) == "1":
    from .voice import LocalVoice

    local_voice = LocalVoice(cfg.data / "voice")

app = FastAPI(docs_url=None, redoc_url=None)
app.include_router(shop.router)
app.include_router(photos.router)
app.include_router(stylist.router)
app.include_router(eleven.router)


@app.middleware("http")
async def privacy(request, call_next):
    response = await call_next(request)
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "camera=(self), microphone=(self)"
    if request.url.path.startswith(("/api", "/checkout")):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/products")
def products():
    return cfg.products


@app.get("/api/products/{pid}")
def product(pid: str):
    if pid not in cfg.catalog:
        raise HTTPException(404, "Nie ma produktu")
    return cfg.catalog[pid]


@app.get("/api/health")
async def health():
    model = ""

    async def probe(host, path):
        nonlocal model
        if eleven.configured() and path != "/health":
            return "NOT CONFIGURED"
        if local_voice and path in ("/", "/voices"):
            return "CONNECTED"
        if not host:
            return "NOT CONFIGURED"
        try:
            async with httpx.AsyncClient(timeout=2) as client:
                if path == "/api/tags":
                    model = await stylist.models(client)
                else:
                    res = await client.get(host + path)
                    res.raise_for_status()
                    if (
                        path == "/health"
                        and "json" in res.headers.get("content-type", "")
                        and res.json().get("connected") is False
                    ):
                        return "DISCONNECTED"
                return "CONNECTED"
        except (httpx.HTTPError, LookupError, ValueError, TypeError, AttributeError):
            return "DISCONNECTED"

    statuses = await asyncio.gather(
        probe(cfg.ollama, "/api/tags"),
        probe(cfg.stt, "/"),
        probe(cfg.tts, "/voices"),
        probe(cfg.sensor, "/health"),
    )
    return {
        "eleven": eleven.configured(),
        "voiceReady": eleven.configured(),  # Compatibility with cached kiosk clients.
        "services": dict(zip(["Ollama", "Whisper", "Piper", "Sensor"], statuses)),
        "model": model,
        "idle": int(cfg.env["SESSION_IDLE_SECONDS"]),
        "publicUrl": cfg.public_url(),
    }


async def proxy(method, url, **kwargs):
    if not url.startswith("http"):
        raise HTTPException(503, "Nie skonfigurowano usługi.")
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.request(method, url, **kwargs)
            response.raise_for_status()
            return response
    except httpx.HTTPError:
        raise HTTPException(503, "Usługa jest chwilowo niedostępna.")


@app.post("/api/speech/transcribe")
async def transcribe(file: UploadFile):
    data = await file.read(4_000_001)
    if len(data) > 4_000_000:
        raise HTTPException(413, "Za długie nagranie.")
    try:
        with wave.open(io.BytesIO(data)) as wav:
            if (
                wav.getnchannels() != 1
                or wav.getsampwidth() != 2
                or not wav.getnframes()
                or not 8000 <= wav.getframerate() <= 192000
                or wav.getnframes() > wav.getframerate() * 25
            ):
                raise ValueError()
    except (wave.Error, EOFError, ValueError):
        raise HTTPException(415, "Wymagany WAV PCM16 mono.")
    if local_voice:
        return {"text": await asyncio.to_thread(local_voice.transcribe, data)}
    r = await proxy(
        "POST",
        cfg.stt + "/inference",
        files={"file": ("voice.wav", data, "audio/wav")},
        data={"response_format": "json", "language": "pl", "temperature": "0.0"},
    )
    try:
        return {"text": r.json()["text"].strip()}
    except (ValueError, KeyError, AttributeError, TypeError):
        raise HTTPException(502, "Nie rozpoznano mowy.")


@app.get("/api/speech/synthesize")
async def synthesize(text: str = Query(min_length=1, max_length=590)):
    if local_voice:
        return Response(
            await asyncio.to_thread(local_voice.synthesize, text),
            media_type="audio/pcm",
            headers={"X-Sample-Rate": local_voice.rate},
        )
    r = await proxy(
        "GET", cfg.tts + "/tts", params={"text": text, "voice": cfg.env["TTS_VOICE"]}
    )
    return Response(
        r.content,
        media_type="audio/pcm",
        headers={"X-Sample-Rate": r.headers.get("X-Sample-Rate", "22050")},
    )


@app.get("/api/sensor/stream")
async def stream():
    async def events():
        if not cfg.sensor:
            return
        try:
            async with (
                httpx.AsyncClient(timeout=6) as client,
                client.stream("GET", cfg.sensor + "/stream") as response,
            ):
                response.raise_for_status()
                async for chunk in response.aiter_bytes():
                    yield chunk
        except httpx.HTTPError:
            return

    return StreamingResponse(
        events(), media_type="text/event-stream", headers={"X-Accel-Buffering": "no"}
    )


@app.get("/api/sensor/{path}")
async def sensor(path: str):
    if path not in ("distance", "health"):
        raise HTTPException(404)
    r = await proxy("GET", cfg.sensor + "/" + path)
    return Response(r.content, media_type="application/json")


@app.get("/admin")
@app.get("/photo")
@app.get("/checkout/{token}")
def page():
    return FileResponse(cfg.root / "dist/index.html")


app.mount("/", StaticFiles(directory=cfg.root / "dist", html=True, check_dir=False))
