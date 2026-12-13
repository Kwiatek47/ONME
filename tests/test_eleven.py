"""No calls to ElevenLabs. Run against both disabled and enabled configurations."""

import httpx
import pytest

from backend import eleven
from backend.setup_eleven import payload

URL = "/api/eleven/session"
BODY = {"sid": "stand-test-0123"}


@pytest.fixture
def voice(monkeypatch, client):
    monkeypatch.setitem(eleven.cfg.env, "ELEVENLABS_API_KEY", "test-secret")
    monkeypatch.setitem(eleven.cfg.env, "ELEVENLABS_AGENT_ID", "agent_test")
    monkeypatch.setitem(eleven.cfg.env, "VERCEL", "")
    monkeypatch.setattr(eleven, "_next_start", 0)
    return client


def test_sign(voice, monkeypatch):
    async def get(self, url, params, headers):
        assert url == "https://api.elevenlabs.io/v1/convai/conversation/get-signed-url"
        assert params == {"agent_id": "agent_test"}
        assert headers == {"xi-api-key": "test-secret"}
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={"signed_url": "wss://api.elevenlabs.io/test", "extra": "test-secret"},
        )

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    health = voice.get("/api/health")
    assert health.json()["voiceReady"] and health.json()["eleven"]
    assert "test-secret" not in health.text
    result = voice.post(URL, json=BODY)
    assert result.json() == {"signedUrl": "wss://api.elevenlabs.io/test"}
    assert result.headers["cache-control"] == "no-store"
    assert voice.post(URL, json=BODY).status_code == 429


@pytest.mark.parametrize(
    "status,target",
    [
        (200, "https://api.elevenlabs.io/"),
        (200, "wss://api.elevenlabs.io.example.com"),
        (401, "test-secret"),
    ],
)
def test_bad_upstream(voice, monkeypatch, status, target):
    async def get(self, url, **kwargs):
        return httpx.Response(
            status,
            request=httpx.Request("GET", url),
            json={"signed_url": target, "detail": "test-secret"},
        )

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    result = voice.post(URL, json=BODY)
    assert result.status_code == 503 and "test-secret" not in result.text


def test_disabled_and_cross_site(voice, monkeypatch):
    assert (
        voice.post(URL, json=BODY, headers={"Sec-Fetch-Site": "cross-site"}).status_code
        == 403
    )
    assert voice.post(URL, json={"sid": "!"}).status_code == 422
    monkeypatch.setitem(eleven.cfg.env, "ELEVENLABS_API_KEY", "")
    assert not voice.get("/api/health").json()["eleven"]
    assert voice.post(URL, json=BODY).status_code == 503


def test_hackathon_voice_without_activation(voice, monkeypatch):
    monkeypatch.setitem(eleven.cfg.env, "VERCEL", "1")
    voice.base_url = "https://testserver"

    async def get(self, url, **kwargs):
        return httpx.Response(
            200,
            request=httpx.Request("GET", url),
            json={"signed_url": "wss://api.elevenlabs.io/test"},
        )

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    assert voice.get("/api/health").json()["voiceReady"]
    assert voice.post("/api/eleven/pair").status_code in (404, 405)
    assert voice.post(URL, json=BODY).is_success
    assert not voice.cookies
    assert voice.get("/api/analytics/summary").status_code == 403


def test_agent_config():
    conf = payload()
    assert conf["name"].startswith("ONME")
    assert "ONME" in conf["conversation_config"]["agent"]["prompt"]["prompt"]
    platform = conf["platform_settings"]
    assert platform["auth"]["enable_auth"] and not platform["privacy"]["record_voice"]
    assert (
        platform["privacy"]["retention_days"] == 0
        and platform["privacy"]["delete_transcript_and_pii"]
    )
    assert platform["call_limits"]["agent_concurrency_limit"] == 1
    agent = conf["conversation_config"]["agent"]
    assert agent["language"] == "pl"
    assert all(p["name"] in agent["prompt"]["prompt"] for p in eleven.cfg.products)
    assert {t["name"] for t in agent["prompt"]["tools"]} == {
        "tryOnProduct",
        "changeSize",
        "createOutfit",
        "compareProducts",
        "takePhoto",
        "addToCart",
        "showCart",
    }
