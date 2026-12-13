import json
import os
import secrets
from pathlib import Path

env = {
    **{
        "MODEL_HOST": "",
        "MODEL_PORT": "11434",
        "LLM_MODEL": "qwen3.8:27b",
        "LLM_BASE_URL": "",
        "LLM_API_KEY": "",
        "LLM_TIMEOUT_SECONDS": "18",
        "STT_HOST": "",
        "STT_PORT": "8080",
        "TTS_HOST": "",
        "TTS_PORT": "5000",
        "TTS_VOICE": "gosia",
        "SENSOR_HOST": "",
        "SENSOR_PORT": "8765",
        "APP_HOST": "",
        "APP_PORT": "3000",
        "PUBLIC_APP_URL": "",
        "KIOSK_HTTPS": "true",
        "SESSION_IDLE_SECONDS": "180",
        "CHECKOUT_TTL_MINUTES": "30",
        "ADMIN_PIN": "",
    },
    **os.environ,
}
products = json.loads(Path(__file__).with_name("products.json").read_text())
catalog = {p["id"]: p for p in products}
admin_pin = env["ADMIN_PIN"] or secrets.token_hex(24)
ollama = env["LLM_BASE_URL"].rstrip("/")
headers = (
    {"Authorization": "Bearer " + env["LLM_API_KEY"]} if env["LLM_API_KEY"] else {}
)
stt, tts, sensor = (
    env.get(k + "_BASE_URL", "").rstrip("/") for k in ("STT", "TTS", "SENSOR")
)


def public_url():
    host = env.get("VERCEL_PROJECT_PRODUCTION_URL") or env.get("VERCEL_URL")
    return env["PUBLIC_APP_URL"].rstrip("/") or ("https://" + host if host else "")
