"""Tap-only, profile validation and both kiosk journeys. Synthetic data only."""

import os
import shutil

from playwright.sync_api import expect, sync_playwright

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = b.new_page(viewport={"width": 540, "height": 960}, has_touch=True)
    p.set_default_timeout(6000)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.route("**/api/analytics/events", lambda r: r.fulfill(json={}))
    p.goto(os.getenv("TEST_ORIGIN", "http://localhost:3000"))
    l = p.locator

    def tap(name):
        p.get_by_role("button", name=name, exact=True).tap()

    def digits(text):
        for d in text:
            tap(d)

    l(".talk").tap()
    expect(l(".metrics input")).to_have_count(1)
    p.get_by_label("Waga", exact=True).tap()
    digits("76")
    tap("Gotowe")
    expect(p.get_by_label("Waga", exact=True)).to_have_value("76")
    expect(l(".digits")).to_have_count(0)
    tap("Pokaż dodatkowe dane")
    digits("231")
    expect(l(".quickBottom button")).to_be_disabled()
    tap("Usuń cyfrę")
    digits("0")
    expect(l(".quickBottom button")).to_be_enabled()
    tap("Wróć")
    l(".talk").tap()
    expect(l(".metrics input")).to_have_count(1)
    tap("Pokaż dodatkowe dane")
    expect(p.get_by_label("Wzrost", exact=True)).to_have_value("")
    digits("180")
    tap("Zmień pole")
    digits("76")
    for choice in ["Mężczyzna", "L", "Swobodny"]:
        tap(choice)
    expect(p.get_by_label("Wzrost", exact=True)).to_have_value("180")
    expect(p.get_by_label("Waga", exact=True)).to_have_value("76")
    sizes = [
        (540, 960),
        (720, 1280),
        (1080, 1920),
        (390, 844),
        (820, 1180),
        (1366, 768),
    ]
    for w, h in sizes:
        p.set_viewport_size({"width": w, "height": h})
        expect(l(".quickBottom button")).to_be_in_viewport(ratio=0.99)
        assert l(".quick").evaluate("e=> e.scrollWidth<=e.clientWidth+1")
    l("header .circle").first.tap()
    l(".quickBottom button").tap()
    for w, h in sizes:
        p.set_viewport_size({"width": w, "height": h})
        expect(l(".chatWrap .intro")).to_be_in_viewport(ratio=0.99)
        expect(l(".chatWrap .compose")).to_be_in_viewport(ratio=0.99)
    p.set_viewport_size({"width": 540, "height": 960})
    expect(l(".intro")).to_contain_text("Rozmiar L")
    tap("Preferencje")
    assert "Swobodny" in l(".prefs select").evaluate_all("els=>els.map(e=>e.value)")
    tap("Kolekcja")
    expect(l(".sizes .chosen")).to_have_text("L")
    l(".measureLink").tap()
    expect(l(".quick .size button[aria-pressed=true]")).to_have_text("L")
    tap("Znam swoje obwody")
    expect(p.get_by_label("Wzrost w cm")).to_have_value("180")
    tap("Zamknij")
    tap("Zakończ")
    tap("Zakończ sesję")
    tap("Strona główna")
    l(".rail button").nth(1).tap()
    expect(l(".quick button[aria-pressed=true]")).to_have_count(0)
    tap("Pokaż dodatkowe dane")
    expect(p.get_by_label("Waga", exact=True)).to_have_value("")
    tap("Kobieta")
    l(".quickBottom button").tap()
    expect(l(".selection .between")).to_contain_text("Koszulka wyjazdowa")
    assert not errors, errors
    print(
        "PASS touch, validation, reset, six layouts, stylist preferences, selected product, measurements"
    )
