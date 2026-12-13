"""Check the nine products and both accessory layers on the actual kiosk canvas."""

import json
import os
import shutil
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

catalog = json.loads(
    (Path(__file__).resolve().parents[1] / "backend/products.json").read_text()
)
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader"]
    )
    page = browser.new_page(viewport={"width": 720, "height": 1280}, has_touch=True)
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route("**/api/analytics/events", lambda r: r.fulfill(json={}))
    page.goto(os.getenv("TEST_ORIGIN", "http://localhost:3000"))
    find = page.locator
    canvas = find(".mirror>canvas")

    def tap(name):
        page.get_by_role("button", name=name, exact=True).tap()

    def shop():
        if find(".compactProduct").is_visible():
            find(".compactProduct button").first.tap()

    find(".start").tap()
    find(".quickBottom button").tap()
    find("input[type=file]").set_input_files(Path(sys.argv[1]).resolve())
    expect(canvas).to_have_attribute("data-mode", "3d", timeout=40000)
    snapshots = set()

    def shot(name):
        page.wait_for_timeout(450)
        data = canvas.evaluate("c=>c.toDataURL('image/jpeg',.91)")
        assert len(data) > 2000 and data not in snapshots, name
        snapshots.add(data)
        if len(sys.argv) > 2:
            import base64

            Path(sys.argv[2], name + ".jpg").write_bytes(
                base64.b64decode(data.split(",")[1])
            )

    for p in catalog:
        shop()
        tap("Przymierz " + p["name"])
        expect(canvas).to_have_attribute(
            "data-mode", "3d" if p.get("model3D") else "accessory"
        )
        shot(p["id"])
        if p["id"] in ["home", "scarf", "cap"]:
            shop()
            tap("Dodaj do zestawu")
            tap("Przymierz zestaw" if p["id"] == "cap" else "Wróć do kolekcji")
    expect(canvas).to_have_attribute("data-mode", "3d")
    expect(find(".selection")).to_contain_text(
        "Koszulka domowa + Szalik Polska + Czapka Polska"
    )
    shot("outfit")
    assert not errors, errors
    print("OK", len(snapshots), "distinct previews")
    browser.close()
