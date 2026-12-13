import os
import tempfile

import pytest

testdir = tempfile.TemporaryDirectory()
os.environ.update(
    DATA_DIR=testdir.name,
    ADMIN_PIN="test-pin",
    ELEVENLABS_API_KEY="",
    ELEVENLABS_AGENT_ID="",
    PUBLIC_APP_URL="https://192.0.2.10:3000",
    LLM_MODEL="preferred",
    TTS_VOICE="gosia",
    KIOSK_HTTPS="true",
)


@pytest.fixture
def client(monkeypatch):
    from fastapi.testclient import TestClient

    from backend.app import app, cfg

    for name in ["ollama", "sensor", "tts", "stt"]:
        monkeypatch.setattr(cfg, name, "")
    with TestClient(app) as c:
        yield c
