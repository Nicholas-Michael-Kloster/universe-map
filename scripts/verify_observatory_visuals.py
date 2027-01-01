#!/usr/bin/env python3
"""Headless Chromium Playwright visual & WebGL2 audit for Nuclide Universe Observatory.

Starts the loopback server (`127.0.0.1:8794`), verifies zero console/page/WebGL errors,
verifies strict CSP header, tests live FTS5 search, captures desktop (1440x900) and
mobile (390x844) screenshots across cosmic scales & diagnostic overlays, and writes
a JSON audit report.
"""

from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = Path("./visual_audit")
OUT_DIR.mkdir(parents=True, exist_ok=True)
PORT = 8794


def wait_for_server(url: str, timeout: float = 15.0) -> None:
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(url, timeout=2) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise RuntimeError(f"Server failed to start at {url}")


def main() -> int:
    srv = subprocess.Popen(
        [sys.executable, "-m", "universe_map.cli", "serve", "--port", str(PORT)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    try:
        base_url = f"http://127.0.0.1:{PORT}/"
        wait_for_server(base_url)

        # Verify strict CSP header & API endpoints
        with urllib.request.urlopen(base_url, timeout=5) as r:
            csp = r.headers.get("Content-Security-Policy", "")
            assert "default-src 'self'" in csp and "unsafe-inline" not in csp, f"Unexpected CSP: {csp}"
        with urllib.request.urlopen(f"{base_url}api/search?q=Voyager+1&limit=5", timeout=5) as r:
            srch = json.loads(r.read().decode("utf-8"))
            assert srch["ok"] and srch["count"] >= 1, f"Search failed: {srch}"

        console_errors = []
        page_errors = []
        screenshots = []

        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path="/usr/bin/google-chrome",
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                    "--no-sandbox",
                ],
            )
            # 1. Desktop 1440x900 audit
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(base_url, wait_until="networkidle")
            page.wait_for_selector("#status-banner.hidden", state="attached", timeout=20000)
            page.wait_for_timeout(1200)

            kpi_total = page.locator("#kpi-total").inner_text()
            kpi_webgl = page.locator("#kpi-webgl").inner_text()
            assert kpi_total != "--" and kpi_webgl != "--"

            # Shot 1: Cosmic Web + Planck CMB Overview (Default 1440x900)
            s1 = OUT_DIR / "01_desktop_cosmic_web_overview.png"
            page.screenshot(path=str(s1))
            screenshots.append(str(s1))

            # Shot 2: Milky Way Stars (Scale 4) in Linear Shell Mode + Uncertainty Map + Completeness Diagnostics Tab
            page.locator('.scale-jump-btn[data-scale-id="4"]').click()
            page.locator("#btn-mode-proj").click()  # Switch to Linear Shell
            page.locator("#btn-uncertainty").click()
            page.locator('.panel-tab[data-tab="diagnostics"]').click()
            page.wait_for_timeout(1200)
            s2 = OUT_DIR / "02_desktop_milky_way_uncertainty_diagnostics.png"
            page.screenshot(path=str(s2))
            screenshots.append(str(s2))

            # Shot 3: Solar System (Scale 2) + Voyager 1 Search & Inspector
            page.locator("#btn-uncertainty").click()  # off
            page.locator('.panel-tab[data-tab="inspector"]').click()
            page.locator('.scale-jump-btn[data-scale-id="2"]').click()
            page.locator('#search-input').fill("Voyager 1")
            page.wait_for_selector("#search-results.open .search-item", timeout=5000)
            page.locator("#search-results .search-item").first.click()
            page.wait_for_timeout(1000)
            s3 = OUT_DIR / "03_desktop_solar_system_voyager1.png"
            page.screenshot(path=str(s3))
            screenshots.append(str(s3))

            # Shot 4: Zone of Avoidance + Cosmic Web Linear Shell (Scale 6)
            page.locator('.scale-jump-btn[data-scale-id="6"]').click()
            page.locator("#btn-zoe").click()
            page.wait_for_timeout(1000)
            s4 = OUT_DIR / "04_desktop_cosmic_web_zoe.png"
            page.screenshot(path=str(s4))
            screenshots.append(str(s4))
            page.close()

            # 2. Mobile 390x844 audit
            mpage = browser.new_page(viewport={"width": 390, "height": 844})
            mpage.on("console", lambda msg: console_errors.append(f"[mobile] {msg.text}") if msg.type == "error" else None)
            mpage.on("pageerror", lambda err: page_errors.append(f"[mobile] {err}"))
            mpage.goto(base_url, wait_until="networkidle")
            mpage.wait_for_selector("#status-banner.hidden", state="attached", timeout=20000)
            mpage.wait_for_timeout(1000)
            s5 = OUT_DIR / "05_mobile_390x844_universe.png"
            mpage.screenshot(path=str(s5))
            screenshots.append(str(s5))

            browser.close()

        report = {
            "ok": len(console_errors) == 0 and len(page_errors) == 0,
            "kpi_total": kpi_total,
            "kpi_webgl": kpi_webgl,
            "csp_header": csp,
            "api_search_voyager_hits": srch["count"],
            "console_errors": console_errors,
            "page_errors": page_errors,
            "screenshots": screenshots,
        }
        (OUT_DIR / "visual_audit_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2))
        assert report["ok"], f"Visual audit had errors: {console_errors} {page_errors}"
        return 0
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:
            srv.kill()


if __name__ == "__main__":
    raise SystemExit(main())
