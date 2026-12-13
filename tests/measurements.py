"""Profile is optional, local and scoped to one kiosk session."""

import os
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

url = os.getenv("TEST_ORIGIN", "https://localhost:3014")
with sync_playwright() as pw:
    b = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    p = b.new_page(
        ignore_https_errors=True,
        viewport={"width": 1080, "height": 1920},
        has_touch=True,
    )
    p.set_default_timeout(10000)
    posts = []
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "request",
        lambda r: posts.append(r.post_data or "") if r.method == "POST" else None,
    )
    p.goto(url)
    p.locator(".rail button").nth(1).tap()
    p.locator(".quickBottom button").tap()

    def snap(key):
        if folder := os.getenv("CAPTURE_DIR"):
            p.screenshot(path=str(Path(folder) / (key + ".jpg")), quality=95)

    def hit(name):
        p.get_by_role("button", name=name, exact=True).tap()

    def numbers(value):
        for d in str(value):
            p.locator(".measureKeys").get_by_role("button", name=d, exact=True).tap()

    def open_form():
        if p.locator(".compactProduct").is_visible():
            p.locator(".compactProduct button").first.tap()
        p.locator(".measureLink").tap()
        hit("Znam swoje obwody")
        expect(p.locator(".measureForm")).to_be_visible()

    snap("beforeForm")
    open_form()
    numbers(108)
    expect(p.locator(".chestEase")).to_contain_text("Szacunek")
    expect(p.locator(".chestEase .suggested")).to_contain_text("L")
    expect(p.locator(".measureAdvice")).to_contain_text("L")
    for value in [92, 186]:
        hit("Następny wymiar")
        numbers(value)
    assert p.locator(".measureFields input").evaluate_all(
        "els=>els.map(e=>e.value)"
    ) == ["108", "92", "186"]
    snap("profilePortrait")
    for w, h in [(720, 1280), (1366, 768), (390, 844), (1080, 1920)]:
        p.set_viewport_size({"width": w, "height": h})
        snap("measure" + str(w))
        assert p.locator("dialog[open]").evaluate("e=>e.scrollWidth<=e.clientWidth+1")
        expect(p.locator(".measureChoices .red")).to_be_in_viewport()
    hit("Wybierz L")
    expect(p.locator(".sizes .chosen")).to_have_text("L")
    snap("afterForm")
    open_form()
    hit("Usuń wymiary")
    expect(p.locator(".measureLink")).to_have_attribute("aria-pressed", "false")
    p.locator("input[type=file]").set_input_files(Path(sys.argv[1]).resolve())
    c = p.locator(".mirror>canvas")
    expect(c).to_have_attribute("data-mode", "3d", timeout=20000)
    a = c.evaluate("c=>c.toDataURL()")
    open_form()
    p.get_by_label("Klatka piersiowa w cm").fill("19")
    expect(p.get_by_text("Zastosuj wymiary")).to_be_disabled()
    p.get_by_label("Klatka piersiowa w cm").fill("110")
    p.get_by_label("Talia w cm").fill("82")
    expect(p.locator(".measureAdvice")).to_contain_text("inny zakres")
    hit("Tylko wymiary")
    p.wait_for_timeout(320)
    assert c.evaluate("c=>c.toDataURL()") != a
    snap("fitted")
    hit("Resetuj widok")
    open_form()
    assert p.locator(".measureFields input").evaluate_all("els=>els.every(e=>!e.value)")
    hit("Zamknij")
    assert all(
        not any(
            term in body for term in ['"chest"', '"height"', '"shoulders"', '"waist"']
        )
        for body in posts
    )
    assert not errors, errors
    print(
        "OK keypad, sizes, breakpoints, 3D model deformation, reset, no measurement fields posted"
    )
    b.close()
