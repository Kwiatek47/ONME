"""Simulated microphone and service, real ElevenLabs SDK. No credits or live audio."""

import json
import os
import shutil
import sys

from playwright.sync_api import expect, sync_playwright

origin = os.getenv("TEST_ORIGIN", "http://localhost:3000")
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=[
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            "--enable-unsafe-swiftshader",
        ],
    )
    page = browser.new_page(
        viewport={"width": 720, "height": 1280}, ignore_https_errors=True
    )
    page.set_default_timeout(6500)
    errors = []
    signed = []
    frames = []
    closed = []
    sockets = []
    forbidden = []
    page.on("pageerror", lambda e: errors.append(type(e).__name__))
    page.on(
        "request",
        lambda req: (
            forbidden.append(req.method)
            if "/api/speech/" in req.url
            or "/api/photos" in req.url
            or "/api/chat" in req.url
            else None
        ),
    )
    page.route("**/api/analytics/events", lambda r: r.fulfill(json={}))
    page.route(
        "**/api/health",
        lambda r: r.fulfill(json={"services": {}, "idle": 180, "eleven": True}),
    )

    def sign(r):
        signed.append(r.request.post_data_json)
        r.fulfill(
            json={
                "signedUrl": "wss://api.elevenlabs.io/v1/convai/conversation?token=simulated"
            }
        )

    page.route("**/api/eleven/session", sign)

    def socket(ws):
        sockets.append(ws)

        def handle(message):
            m = json.loads(message)
            if m.get("type") == "conversation_initiation_client_data":
                ws.send(
                    json.dumps(
                        {
                            "type": "conversation_initiation_metadata",
                            "conversation_initiation_metadata_event": {
                                "conversation_id": "test",
                                "agent_output_audio_format": "pcm_16000",
                                "user_input_audio_format": "pcm_16000",
                            },
                        }
                    )
                )
            elif "user_audio_chunk" not in m:
                frames.append(m)

        ws.on_message(handle)
        ws.on_close(lambda *a: closed.append(True))

    page.route_web_socket("wss://api.elevenlabs.io/**", socket)
    page.add_init_script("""window.tracks=[]; const open=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async (args)=>{
        if(window.deny&&args.audio)throw new DOMException("Test","NotAllowedError");
        const stream=await open(args); window.tracks.push(...stream.getAudioTracks());return stream;};""")
    page.goto(origin)
    l = page.locator
    l(".talk").click()
    l(".quickBottom button").click()
    button = l(".elevenButton")
    expect(button).to_be_visible()
    assert not signed and not page.evaluate("window.tracks.length")
    page.evaluate("window.deny=true")
    button.click()
    expect(l(".chat [role=alert]")).to_contain_text("mikrofonu")
    assert not signed
    page.evaluate("window.deny=false")

    def start():
        button.click()
        expect(l(".voiceState")).to_contain_text("Słucham")
        assert list(signed[-1]) == ["sid"]

    def command(name, **kwargs):
        sockets[-1].send(
            json.dumps(
                {
                    "type": "client_tool_call",
                    "client_tool_call": {
                        "tool_name": name,
                        "tool_call_id": name + str(len(frames)),
                        "parameters": kwargs,
                    },
                }
            )
        )

    def stopped():
        page.wait_for_function("window.tracks.every(t=>t.readyState==='ended')")
        expect(button).to_have_text("Mów")

    start()
    l(".compose input").fill("Przymierz wyjazdową")
    l(".compose input").press("Enter")
    expect(l(".user")).to_contain_text("wyjazdową")
    command("tryOnProduct", productId="away", size="L")
    expect(l(".focused")).to_contain_text("wyjazdowa · L")
    command("changeSize", size="XL")
    expect(l(".focused")).to_contain_text("wyjazdowa · XL")
    command("createOutfit", ids="scarf,club,cap")
    expect(l(".scanGuide img")).to_have_count(3)
    expect(l(".focused")).to_contain_text(
        "Bluza Nike Club + Szalik Polska + Czapka Polska"
    )
    command("compareProducts", ids="home,away")
    expect(l(".scanGuide img")).to_have_count(2)
    command("takePhoto")
    page.wait_for_timeout(250)
    assert any("Najpierw" in str(m.get("result", "")) for m in frames)
    assert any(m.get("type") == "user_message" for m in frames)
    assert not any(
        "waga" in str(m).lower() or "wzrost" in str(m).lower() for m in frames
    )
    button.click()
    stopped()
    start()
    page.get_by_role("button", name="Kolekcja", exact=True).click()
    stopped()
    page.get_by_role("button", name="Stylistka AI", exact=True).click()
    start()
    command("addToCart", ids="home,scarf", size="L")
    expect(l(".cart .line")).to_have_count(2)
    expect(l(".cart .line select").first).to_have_value("L")
    stopped()
    page.get_by_role("button", name="Zamknij", exact=True).click()
    page.get_by_role("button", name="Stylistka AI", exact=True).click()
    start()
    command("showCart")
    expect(l(".cart")).to_be_visible()
    stopped()
    if len(sys.argv) > 1:
        page.get_by_role("button", name="Zamknij", exact=True).click()
        page.get_by_role("button", name="Stylistka AI", exact=True).click()
        l('input[type="file"]').first.set_input_files(sys.argv[1])
        expect(l(".fanSnap")).to_be_visible(timeout=35000)
        start()
        command("takePhoto")
        expect(l(".fanDialog")).to_be_visible()
        stopped()
    page.wait_for_timeout(300)
    assert not errors and not forbidden, (errors, forbidden)
    assert len(closed) == len(signed), (len(closed), len(signed))
    print(
        "OK: 7 actions, privacy, denied microphone, cleanup, no upload, no external call"
    )
    browser.close()
