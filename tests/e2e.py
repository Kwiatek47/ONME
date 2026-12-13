"""Run against the isolated test server. Pass a full-body photo to ffmpeg."""

import io
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlparse

import zxingcpp
from PIL import Image, ImageChops
from playwright.sync_api import expect, sync_playwright

url = os.getenv("TEST_ORIGIN", "https://localhost:3000").rstrip("/")
photo = Path(sys.argv[1]).resolve()
with tempfile.TemporaryDirectory() as work, sync_playwright() as pw:
    fixture = Path(work) / "camera.y4m"
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            str(photo),
            "-vf",
            "scale=-2:900,format=yuv420p",
            "-frames:v",
            "1",
            str(fixture),
        ],
        check=True,
    )
    b = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=[
            "--enable-unsafe-swiftshader",
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-video-capture={fixture}",
        ],
    )
    p = b.new_page(ignore_https_errors=True, viewport={"width": 1080, "height": 1920})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.goto(url)
    for w, h in [
        (720, 1280),
        (1080, 1920),
        (2160, 3840),
        (1080, 1650),
        (1366, 768),
        (1080, 1920),
    ]:
        p.set_viewport_size({"width": w, "height": h})
        expect(p.locator(".talk")).to_be_in_viewport(ratio=0.99)
        expect(p.locator(".rail button").nth(2)).to_be_in_viewport(ratio=0.99)
    p.locator(".start").click()
    p.get_by_role("button", name="Pokaż dodatkowe dane").click()
    p.get_by_label("Wzrost", exact=True).fill("178")
    p.get_by_label("Waga", exact=True).fill("75")
    p.locator(".quickBottom button").click()
    p.get_by_text("Włącz kamerę").click()
    expect(p.locator(".mirror>canvas")).to_be_visible(timeout=20000)
    assert p.locator(".mirror>canvas").bounding_box()["height"] >= 1920 * 0.70

    def capture():
        p.wait_for_timeout(600)
        return Image.open(io.BytesIO(p.locator("canvas").screenshot())).convert("RGB")

    expect(p.locator(".mirror>canvas")).to_have_attribute(
        "data-mode", "3d", timeout=45000
    )
    home = capture()
    if p.locator(".compactProduct").is_visible():
        p.locator(".compactProduct button").first.click()
    p.locator(".gridlist button").nth(1).click()
    away = capture()
    assert ImageChops.difference(home, away).getbbox()
    p.locator("input[type=file]").set_input_files(photo)
    expect(p.locator(".hint")).to_have_count(0, timeout=20000)
    if p.locator(".compactProduct").is_visible():
        p.locator(".compactProduct button").first.click()
    p.get_by_text("Porównaj").click()
    p.locator(".gridlist button").nth(0).click()
    p.wait_for_function(
        "document.querySelector('canvas').width > document.querySelector('canvas').height"
    )
    if p.locator(".compactProduct").is_visible():
        p.locator(".compactProduct button").first.click()
    p.get_by_text("Wyłącz", exact=True).click()
    if p.locator(".compactProduct").is_visible():
        p.locator(".compactProduct button").first.click()
    p.locator(".gridlist button").nth(1).click()
    p.get_by_text("Stylistka AI").click()
    p.locator(".compose input").fill(
        "Dobierz mi outfit na mecz reprezentacji, mam budżet 600 zł"
    )
    p.locator(".compose button").last.click()
    expect(p.locator(".suggest")).to_have_count(3, timeout=30000)
    p.locator(".assistant .btn").click()
    p.get_by_text("Przymierz zestaw", exact=True).click()
    expect(p.get_by_text("Podgląd zestawu", exact=False)).to_be_visible()
    p.locator(".bag").click()
    p.locator(".line select").first.select_option("L")
    p.locator(".cart .red").click()
    scan = zxingcpp.read_barcode(
        Image.open(io.BytesIO(p.locator(".qr img").screenshot()))
    )
    parsed = urlparse(scan.text)
    assert (
        parsed.scheme == "https"
        and parsed.hostname not in ["localhost", "127.0.0.1"]
        and parsed.path.startswith("/checkout/")
    )
    phone = b.new_page(ignore_https_errors=True, viewport={"width": 375, "height": 800})
    phone.on("pageerror", lambda e: errors.append(str(e)))
    phone.goto(scan.text if os.getenv("TEST_LAN") == "1" else url + parsed.path)
    expect(phone.locator(".line")).to_have_count(3)
    expect(phone.locator(".line").first).to_contain_text("Rozmiar L")
    expect(phone.locator(".total")).to_contain_text("555,97")
    assert phone.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    phone.get_by_text("Potwierdź zakup demo").click()
    expect(phone.locator(".complete")).to_be_visible()
    expect(p.locator(".complete")).to_be_visible(timeout=7000)
    p.get_by_text("Rozpocznij nową sesję").click()
    p.get_by_role("button", name="Pokaż dodatkowe dane").click()
    expect(p.get_by_label("Wzrost", exact=True)).to_have_value("")
    p.locator(".quickBottom button").click()
    expect(p.locator(".bag")).to_contain_text("0")
    expect(p.locator("canvas")).to_have_count(0)
    assert not errors, errors
    print(
        "OK: camera, MediaPipe, switch, upload, compare, chat, outfit, QR decode, mobile, session reset"
    )
