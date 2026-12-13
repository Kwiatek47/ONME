"""Run with front and rear full-body images of a consenting subject."""

import base64
import os
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("TEST_ORIGIN", "https://localhost:3000").rstrip("/")
out = os.getenv("CAPTURE_DIR")
photos = [
    "data:image/webp;base64," + base64.b64encode(Path(s).read_bytes()).decode()
    for s in sys.argv[1:3]
]

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(
        ignore_https_errors=True, viewport={"width": 1080, "height": 1920}
    )
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(12000)
    page.goto(url)
    page.locator(".rail button").nth(1).click()
    page.locator(".quickBottom button").click()

    def button(text):
        return page.get_by_role("button", name=text, exact=True)

    def snap(name):
        if out:
            page.screenshot(path=str(Path(out) / (name + ".jpg")), quality=95)

    def same_size():
        assert page.locator(".mirrorTools").evaluate(
            "el=>el.scrollWidth<=el.clientWidth+1"
        )

    snap("product")
    for idx in [1, 0, 2, 4, 5, 6]:
        page.locator(".gridlist button").nth(idx).click()
        button("Obejrzyj w 3D").click()
        surface = page.locator(".turntable canvas")
        expect(surface).to_be_visible()
        expect(page.locator(".turntable p")).to_have_count(0)

        def unique(surface=surface):
            return surface.evaluate("c=>c.toDataURL('image/jpeg',0.35)")

        angles = set()
        for i, angle in enumerate(["Przód", "Bok", "Tył", "Drugi bok"]):
            button(angle).click()
            page.wait_for_timeout(175)
            angles.add(unique())
            if idx == 1 and i < 3:
                snap("model" + str(i))
        assert len(angles) == 4 and min(map(len, angles)) > 9000, (
            idx,
            list(map(len, angles)),
        )
        box = surface.bounding_box()
        page.mouse.move(box["x"] + 20, box["y"] + 100)
        page.mouse.down()
        page.mouse.move(box["x"] + box["width"] * 0.4, box["y"] + 100, steps=4)
        page.mouse.up()
        page.wait_for_timeout(200)
        assert unique() not in angles
        if idx == 1:
            snap("swipe")
        button("Zamknij model").click()
        expect(surface).to_have_count(0)
    print("OK: six GLBs, 24 views, pointer rotation and model disposal")
    page.locator(".gridlist button").nth(1).click()
    page.evaluate(
        """async photos=>{
      const ims=await Promise.all(photos.map(async src=>{const im=new Image();im.src=src;await im.decode();return im}))
      const c=document.createElement('canvas'),ctx=c.getContext('2d')
      c.width=1280;c.height=720
      window.rear=false
      // Only for the second half of the sizing test. Supply side-on
      // world landmarks and a narrower projected chest at the worker boundary.
      window.profile=false
      window.Worker=class extends Worker {
        constructor(...args){
          super(...args)
          this.addEventListener('message',({data})=>{
            if(!window.profile||!data)return
            if(data.worlds?.length){
              for(const j of [11,23]){
                const a=data.worlds[0][j],b=data.worlds[0][j+1]
                const x=(a.x+b.x)*.5
                a.x=x; b.x=x; a.z=.19; b.z=-.19
                const l=data.poses[0][j],r=data.poses[0][j+1]
                l.x=r.x=(l.x+r.x)/2
              }
            }else if(data.data?.length){
               for(let y=0;y<data.h;y++){
                 for(let x=0;x<data.w;x++){
                    const i=y*data.w+x
                    if(data.data[i]===4&&Math.abs(x/data.w-.5)>.123)data.data[i]=0
                 }
               }
            }
          })
        }
      }
      const feed=()=>{
        ctx.fillStyle="#ddd";ctx.fillRect(0,0,c.width,c.height)
        const im=ims[+rear]
        const w=im.naturalWidth/im.naturalHeight*c.height
        ctx.drawImage(im,(1280-w)/2,0,w,720)
      }
      feed()
      setInterval(feed,40)
      navigator.mediaDevices.getUserMedia=async()=>window.live=c.captureStream(25)
    }""",
        photos,
    )
    button("Włącz kamerę").click()
    c = page.locator(".mirror>canvas")
    expect(page.locator(".calibrating")).to_be_visible(timeout=14000)
    expect(c).to_have_attribute("data-mode", "camera")
    page.wait_for_timeout(780)
    snap("calibration")
    expect(c).to_have_attribute("data-mode", "3d", timeout=20000)
    expect(page.locator(".calibrating")).to_have_count(0)
    same_size()
    snap("live3")
    page.wait_for_timeout(5200)
    print("Camera 1280x720, 25Hz feed, software GL", c.evaluate("c=>({...c.dataset})"))
    button("Skan 3D").click()
    snap("menu3")
    button("Dopasuj ponownie").click()
    expect(page.locator(".calibrating")).to_be_visible()
    expect(c).to_have_attribute("data-mode", "camera")
    expect(c).to_have_attribute("data-mode", "3d", timeout=9000)
    button("Skan 3D").click()
    button("Tabela rozmiarów").click()
    page.locator(".scanActions button").last.click()
    button("Skan 3D").click()
    button("Zobacz plecy").click()
    page.wait_for_timeout(600)
    page.evaluate("window.rear=true")
    chip = page.locator(".scanOk")
    try:
        expect(chip).to_contain_text("Widok z tyłu", timeout=10500)
    except AssertionError:
        snap("fail3")
        print(page.locator(".mirror").inner_text())
        raise
    before = c.evaluate("c=>c.toDataURL()")
    page.evaluate("window.rear=false")
    page.wait_for_timeout(750)
    assert c.evaluate("c=>c.toDataURL()") == before
    snap("back3")
    button("Wznów podgląd").click()
    expect(chip).to_contain_text("Sylwetka wykryta")
    page.wait_for_timeout(900)
    button("Skan 3D").click()
    button("Dobierz rozmiar").click()
    button("Zwiększ wzrost").click()
    expect(page.locator(".heightInput b")).to_have_text("176 cm")
    snap("height3")
    button("Rozpocznij skan").click()
    try:
        expect(page.locator(".scanPanel h2")).to_contain_text("Bok")
    except AssertionError:
        snap("failSize")
        print(page.locator(".mirror").inner_text())
        raise
    snap("side3")
    page.evaluate("window.profile=true")
    expect(page.locator(".scanPanel h2")).to_contain_text("Sprawdź")
    snap("result3")
    page.evaluate("window.profile=false")
    selected = page.locator(".scanActions .red").first
    size = selected.inner_text().split()[-1]
    selected.click()
    expect(page.locator(".sizes .chosen")).to_have_text(size)
    button("Skan 3D").click()
    button("Wróć").click()
    button("Resetuj widok").click()
    page.wait_for_function("!window.live.active")
    page.route("**/models/*", lambda r: r.abort())
    button("Włącz kamerę").click()
    expect(c).to_have_attribute("data-mode", "2d", timeout=12000)
    expect(chip).to_be_visible()
    button("Skan 3D").click()
    expect(button("Zobacz plecy")).to_have_count(0)
    button("Wróć").click()
    button("Resetuj widok").click()
    assert not errors, errors
    print(
        "OK: 3D mode, rear hold, resume, front capture and synthetic profile, size selection, cancel, stop, GLB error fallback"
    )
    browser.close()
