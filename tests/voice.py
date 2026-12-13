"""Browser audio and presence tests, replacing only the same-origin device API."""

import json
import os
import shutil

from playwright.sync_api import expect, sync_playwright

url = os.getenv("TEST_ORIGIN", "https://localhost:3000").rstrip("/")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    )
    p = b.new_page(ignore_https_errors=True, viewport={"width": 720, "height": 1280})
    errors = []
    voice = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.route(
        "**/api/health",
        lambda route: route.fulfill(
            json={
                "services": {
                    "Sensor": "CONNECTED",
                    "Piper": "CONNECTED",
                    "Whisper": "CONNECTED",
                    "Ollama": "DISCONNECTED",
                },
                "idle": 180,
            }
        ),
    )
    p.route(
        "**/api/sensor/stream",
        lambda route: route.fulfill(
            content_type="text/event-stream",
            body="data: "
            + json.dumps(
                {
                    "connected": True,
                    "live": True,
                    "distance_cm": 88,
                    "age_s": 0.1,
                    "echo": True,
                }
            )
            + "\n\n",
        ),
    )

    def whisper(route):
        data = route.request.post_data_buffer
        assert (
            b"RIFF" in data
            and b"WAVEfmt " in data
            and len(data) > 2000
            and b"webm" not in data
        )
        route.fulfill(json={"text": "Dobierz zestaw na mecz do 600 zł"})

    def piper(route):
        voice.append(route.request.url)
        route.fulfill(
            body=bytes(2400),
            headers={"X-Sample-Rate": "22050"},
            content_type="audio/pcm",
        )

    p.route("**/api/speech/transcribe", whisper)
    p.route("**/api/speech/synthesize*", piper)
    p.goto(url)
    expect(p.locator(".near")).to_be_visible()
    assert not voice
    p.locator(".talk").click()
    p.locator(".quickBottom button").click()
    expect(p.get_by_text("Odtwórz głos")).to_be_visible(timeout=5000)
    assert voice
    voice.clear()
    for i in range(2):
        p.get_by_label("Włącz mikrofon").click()
        expect(p.get_by_label("Zatrzymaj i wyślij")).to_be_visible()
        p.wait_for_timeout(600)
        p.get_by_label("Zatrzymaj i wyślij").click()
        expect(p.locator(".assistant")).to_have_count(i + 1, timeout=30000)
        p.wait_for_timeout(900)
        assert len(voice) >= 3 * (i + 1)
    assert not errors, errors
    print(
        "OK: simulated presence, two microphone captures, PCM16 WAV, sequential speech"
    )
