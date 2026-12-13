"""Use an authorized fixture on an isolated local TEST_ORIGIN. Includes opt-in upload."""

import base64
import io
import os
import shutil
import sys
from pathlib import Path
from urllib.parse import urlsplit

import zxingcpp
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import expect, sync_playwright

origin = os.environ["TEST_ORIGIN"].rstrip("/")
if urlsplit(origin).hostname not in ("localhost", "127.0.0.1"):
    raise ValueError("Use the local test server")
shot_dir = os.getenv("CAPTURE_DIR")


def shot(page, name):
    if shot_dir:
        page.screenshot(path=str(Path(shot_dir) / (name + ".png")))


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(
        viewport={"width": 720, "height": 1280},
        has_touch=True,
        ignore_https_errors=True,
    )
    page.set_default_timeout(20000)
    errors = []
    posts = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "request",
        lambda r: posts.append(r.url) if r.url.endswith("/api/photos") else None,
    )
    page.goto(origin)
    page.evaluate(
        """async src=>{
      const im=new Image(); im.src=src; await im.decode();
      const c=document.createElement('canvas'),ctx=c.getContext('2d')
      c.width=1280;c.height=720
      function draw(){
       ctx.fillStyle="#888";ctx.fillRect(0,0,c.width,c.height)
       const w=im.naturalWidth/im.naturalHeight*c.height
       ctx.drawImage(im,(1280-w)/2,0,w,720)
      }
      draw();setInterval(draw,40)
      navigator.mediaDevices.getUserMedia=async()=>c.captureStream(25)
    }""",
        "data:image/webp;base64,"
        + base64.b64encode(Path(sys.argv[1]).read_bytes()).decode(),
    )

    def tap(name):
        page.get_by_role("button", name=name, exact=True).tap()

    page.locator(".rail button").nth(1).tap()
    page.locator(".quickBottom button").tap()
    tap("Włącz kamerę")
    expect(page.locator(".mirror>canvas")).to_have_attribute(
        "data-mode", "3d", timeout=45000
    )
    shot(page, "live")
    tap("Zrób zdjęcie")
    expect(page.locator(".shutter strong")).to_have_text("3")
    tap("Anuluj")
    assert not posts
    tap("Zrób zdjęcie")
    frame = page.locator(".fanFrame")
    expect(frame).to_be_visible(timeout=7000)
    shot(page, "preview")
    assert not posts
    tap("Wróć do lustra")
    tap("Zatrzymaj kadr")
    page.wait_for_timeout(500)
    tap("Zdjęcie QR")
    expect(frame).to_be_visible()
    assert not posts
    pixels = frame.evaluate(
        """async im=>{await im.decode();const r=await fetch(im.src);const buf=await r.blob();return new Promise(done=>{const f=new FileReader();f.onload=()=>done(f.result);f.readAsDataURL(buf)})}"""
    )
    before = Image.open(io.BytesIO(base64.b64decode(pixels.split(",")[1])))
    tap("Pokaż kod QR")
    qr = page.locator(".fanQR")
    expect(qr).to_be_visible(timeout=22000)
    assert len(posts) == 1
    shot(page, "qr")
    value = zxingcpp.read_barcode(Image.open(io.BytesIO(qr.screenshot()))).text
    link = urlsplit(value)
    assert link.path == "/photo" and link.fragment and not link.query
    phone = browser.new_page(
        viewport={"width": 390, "height": 844},
        has_touch=True,
        is_mobile=True,
        ignore_https_errors=True,
    )
    phone.on("pageerror", lambda e: errors.append(str(e)))
    # Production URLs can be owner-only. Rebase to the test origin if necessary.
    testurl = origin + link.path + "#" + link.fragment
    phone.goto(testurl)
    download = phone.get_by_role("link", name="Pobierz zdjęcie")
    expect(download).to_be_visible(timeout=10000)
    assert not urlsplit(phone.url).fragment
    shot(phone, "phone")
    with phone.expect_download() as save:
        download.tap()
    assert save.value.suggested_filename == "ONME.jpg"
    after = Image.open(save.value.path())
    assert after.format == "JPEG" and after.size == before.size
    assert max(ImageStat.Stat(ImageChops.difference(before, after)).mean) < 4
    for w, h in [(1080, 1920), (390, 844), (1366, 768)]:
        page.set_viewport_size({"width": w, "height": h})
        expect(qr).to_be_in_viewport(ratio=0.99)
        expect(page.get_by_text("Gotowe, zamknij kod")).to_be_in_viewport(ratio=0.99)
        assert (
            zxingcpp.read_barcode(Image.open(io.BytesIO(qr.screenshot()))).text == value
        )
    with page.expect_response("**/api/photos/revoke") as closed:
        tap("Gotowe, zamknij kod")
    assert closed.value.status == 204
    phone.goto(testurl)
    phone.reload()
    expect(phone.get_by_text("Zdjęcie niedostępne")).to_be_visible()
    assert (
        phone.request.post(
            origin + "/api/photos/read", data={"token": link.fragment}
        ).status
        == 410
    )
    assert not errors, errors
    print(
        "OK: opt-in camera snapshot, 4 layouts, QR scan, mobile JPEG",
        after.size,
        "revocation",
    )
    browser.close()
