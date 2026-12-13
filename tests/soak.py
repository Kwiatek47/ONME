"""Kiosk session turnover with real idle timers, synthetic profiles and no analytics."""

import argparse
import json
import shutil
import time

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--origin", default="http://localhost:3000")
parser.add_argument("--hours", type=float, default=3)
args = parser.parse_args()
started = time.monotonic()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(has_touch=True, viewport={"width": 540, "height": 960})
    page.set_default_timeout(10000)
    page.route("**/api/analytics/events", lambda route: route.fulfill(json={}))
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(args.origin)
    session = 0
    while time.monotonic() - started < args.hours * 3600:
        width, height = [
            (540, 960),
            (720, 1280),
            (1080, 1920),
            (390, 844),
            (1366, 768),
        ][session % 5]
        page.set_viewport_size({"width": width, "height": height})
        ai = session % 3 == 2
        page.locator(".talk" if ai else ".start").tap()
        page.get_by_role("button", name="Pokaż dodatkowe dane").tap()
        expect(page.get_by_label("Wzrost", exact=True)).to_have_value("")
        expect(page.get_by_label("Waga", exact=True)).to_have_value("")
        expect(page.locator(".quick button[aria-pressed=true]")).to_have_count(0)
        for digit in "180":
            page.get_by_role("button", name=digit, exact=True).tap()
        page.get_by_label("Zmień pole").tap()
        for digit in "72":
            page.get_by_role("button", name=digit, exact=True).tap()
        expect(page.get_by_label("Waga", exact=True)).to_have_value("72")
        page.get_by_text("L", exact=True).tap()
        if session % 3:
            page.locator("header .circle").first.tap()
            page.locator(".quickBottom button").tap()
            expect(page.locator(".chatWrap" if ai else ".shop")).to_be_visible()
            expect(page.locator(".bag")).to_contain_text("0")
            if not ai:
                expect(page.locator(".sizes .chosen")).to_have_text("L")
                page.locator(".selection .red").tap()
                expect(page.locator(".bag")).to_contain_text("1")
        print("started", session + 1, width, height, flush=True)
        expect(page.locator(".complete")).to_be_visible(timeout=205000)
        expect(page.locator(".welcome")).to_be_visible(timeout=20000)
        assert not errors, errors
        session += 1
        print(
            json.dumps(
                {
                    "sessions": session,
                    "seconds": round(time.monotonic() - started),
                    "nodes": page.locator("*").count(),
                    "heap": page.evaluate("performance.memory?.usedJSHeapSize"),
                }
            ),
            flush=True,
        )
    browser.close()
    print("PASS", session, flush=True)
