"""Use an authorized front-facing full-body fixture, e.g. tests/scanner.py sample.jpg."""

import base64
import os
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("TEST_ORIGIN", "https://localhost:3000").rstrip("/")
photo = Path(sys.argv[1]).resolve()

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(
        ignore_https_errors=True, viewport={"width": 1080, "height": 1920}
    )
    page.set_default_timeout(15000)
    errors, posts = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: posts.append(r) if r.method == "POST" else None)
    page.goto(url)
    # Simulate the landscape feed of a camera above a portrait screen.
    page.evaluate(
        """async src=>{
          const im=new Image(); im.src=src; await im.decode();
          const c=document.createElement('canvas'),ctx=c.getContext('2d')
          c.width=1280;c.height=720
          window.xPos=0;window.absent=false;window.count=0
          const orig=CanvasRenderingContext2D.prototype.drawImage
          CanvasRenderingContext2D.prototype.drawImage=function(...args){
            if(this.canvas.isConnected && args[0].width===1280 && args[0].height===720)
                window.count++
            return orig.apply(this,args)
          }
          function feed(){
            ctx.fillStyle="#888";ctx.fillRect(0,0,c.width,c.height)
            if(!window.absent){
              const w=im.naturalWidth/im.naturalHeight*c.height
              ctx.drawImage(im,(1280-w)/2+window.xPos,0,w,720)
            }
          }
          setInterval(feed,40)
          navigator.mediaDevices.getUserMedia=async()=>window.live=c.captureStream(25)
        }""",
        "data:image/jpeg;base64," + base64.b64encode(photo.read_bytes()).decode(),
    )
    page.locator(".rail button").nth(1).click()
    page.locator(".quickBottom button").click()
    assert page.evaluate("!window.live")
    page.get_by_text("Włącz kamerę").click()
    chip = page.locator(".scanOk")
    expect(chip).to_have_text("Sylwetka wykryta", timeout=20000)
    canvas = page.locator("canvas")
    page.wait_for_timeout(800)
    assert canvas.evaluate("c=>c.width<c.height")
    page.evaluate("window.count=0")
    for x in range(-65, 76, 10):
        page.evaluate("x=>window.xPos=x", x)
        page.wait_for_timeout(110)
    assert page.evaluate("window.count") > 3
    expect(chip).to_be_visible()
    page.get_by_label("Zatrzymaj kadr").click()
    expect(chip).to_have_text("Kadr zatrzymany")
    page.wait_for_timeout(350)

    def data():
        return canvas.evaluate("c=>c.toDataURL()")

    stopped = data()
    page.evaluate("window.absent=true")
    page.wait_for_timeout(520)
    assert data() == stopped
    page.get_by_text("Dopasuj", exact=True).click()
    page.locator("input[type=range]").first.fill("114")
    page.wait_for_timeout(200)
    assert data() != stopped
    page.get_by_text("Automatycznie", exact=True).click()
    page.wait_for_timeout(200)
    assert data() == stopped
    page.get_by_text("Gotowe", exact=True).click()
    page.get_by_label("Powiększ lustro").click()
    expect(page.get_by_label("Zmniejsz lustro")).to_be_in_viewport()
    assert canvas.bounding_box()["height"] > 1400
    page.get_by_label("Zmniejsz lustro").click()
    page.get_by_label("Wznów podgląd").click()
    expect(chip).to_have_count(0, timeout=5000)
    expect(page.locator(".hint")).to_be_visible()
    assert canvas.evaluate("c=>c.width===1280")
    page.evaluate("window.absent=false")
    expect(chip).to_be_visible(timeout=9000)
    page.get_by_label("Resetuj widok").click()
    page.wait_for_function("!window.live.active")
    expect(canvas).to_have_count(0)
    page.route("**/vision/body.tflite", lambda r: r.abort())
    page.locator("input[type=file]").set_input_files(photo)
    expect(chip).to_have_text("Dopasowanie podstawowe", timeout=15000)
    page.get_by_label("Resetuj widok").click()
    assert not errors, errors
    assert all(
        len(r.post_data_buffer or b"") < 2048
        and "image/" not in r.headers.get("content-type", "")
        for r in posts
    )
    print(
        "OK: 16:9 camera, tracking, pause, adjust, reset, zoom, absence, reacquire, camera stopped, fallback, no photo POST"
    )
    browser.close()
