"""Short-lived credentials for the stand. Audio goes directly to ElevenLabs."""

import time
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from . import config as cfg

router = APIRouter(prefix="/api/eleven")
_next_start = 0.0


def _setting(name):
    return (cfg.env.get(name) or "").strip()


def configured():
    return bool(_setting("ELEVENLABS_API_KEY") and _setting("ELEVENLABS_AGENT_ID"))


def _same_origin(request):
    if request.headers.get("sec-fetch-site", "same-origin") != "same-origin":
        raise HTTPException(403, "Rozpocznij rozmowę na stanowisku.")


class Start(BaseModel):
    sid: str = Field(pattern=r"^[a-zA-Z0-9_-]{8,64}$")


@router.post("/session")
async def start(request: Request, body: Start):
    global _next_start
    _same_origin(request)
    if not configured():
        raise HTTPException(503, "Rozmowa głosowa jest niedostępna.")
    if time.monotonic() < _next_start:
        raise HTTPException(429, "Odczekaj chwilę przed kolejną rozmową.")
    _next_start = time.monotonic() + 3
    try:
        async with httpx.AsyncClient(timeout=7) as client:
            response = await client.get(
                "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url",
                params={"agent_id": _setting("ELEVENLABS_AGENT_ID")},
                headers={"xi-api-key": _setting("ELEVENLABS_API_KEY")},
            )
            response.raise_for_status()
            url = response.json()["signed_url"]
            parsed = urlsplit(url)
            if (
                parsed.scheme != "wss"
                or not parsed.hostname
                or not parsed.hostname.endswith(".elevenlabs.io")
                or parsed.username
                or parsed.password
            ):
                raise ValueError()
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError):
        raise HTTPException(
            503, "Nie można połączyć ze stylistką. Spróbuj ponownie lub wpisz pytanie."
        ) from None
    return {"signedUrl": url}
