"""Chromium Web Crypto smoke test. Requires Python Playwright and Chromium."""
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "evidence/phase5/receipt-browser-server.mjs"
proc = subprocess.Popen(["node", str(SCRIPT)], stdout=subprocess.PIPE, text=True)
try:
    port = int(proc.stdout.readline().strip())
    origin = f"http://127.0.0.1:{port}"
    results = []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH", "/tmp/chromium-ed25519"),
            args=["--no-sandbox", "--disable-dev-shm-usage"]
        )
        browser_version = browser.version
        for width, height in [(390, 844), (1440, 900)]:
            page = browser.new_page(viewport={"width": width, "height": height})
            errors = []
            failed_http = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: failed_http.append([r.status, r.url]) if r.status >= 400 else None)
            page.goto(origin + "/frontier/agent-gateway/verify/")
            page.wait_for_function("!document.getElementById('verify').disabled")
            page.locator("#verify").click()
            page.wait_for_function("document.getElementById('verification').dataset.state === 'valid'")
            historical = json.loads(page.locator("#receipt").input_value())
            page.locator("#tamper").click()
            page.wait_for_function("document.getElementById('verification').dataset.state === 'invalid'")
            modified = json.loads(page.locator("#receipt").input_value())
            before, after = historical["receiptJson"], modified["receiptJson"]
            assert len(before) == len(after)
            assert sum(a != b for a, b in zip(before, after)) == 1
            assert modified["signature"] == historical["signature"]
            assert "Signature does not match exact receipt bytes" in page.locator("#verification").inner_text()
            page.locator("#key-source").select_option("live")
            page.wait_for_function("!document.getElementById('verify').disabled")
            live = page.request.get(origin + "/test/envelope").json()
            page.locator("#receipt").fill(json.dumps(live))
            page.locator("#verify").click()
            page.wait_for_function("document.getElementById('verification').dataset.state === 'valid'")
            page.locator("#receipt").fill(json.dumps(historical))
            page.locator("#verify").click()
            page.wait_for_function("document.getElementById('verification').dataset.state === 'invalid'")
            assert "Key or envelope rejected" in page.locator("#verification").inner_text()
            assert not errors, errors
            assert not failed_http, failed_http
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            results.append({
                "viewport": [width, height],
                "historical_verified": True, "one_character_tamper_rejected": True,
                "same_origin_test_key_verified": True, "wrong_key_rejected": True,
                "horizontal_overflow": False, "page_errors": errors, "failed_http": failed_http,
            })
            page.close()
        browser.close()
    print(json.dumps({
        "scope": "Chromium headless, recorded synthetic gateway receipt and isolated local test key",
        "browser_version": browser_version,
        "checks": results,
        "status": "PASS"
    }, indent=2))
finally:
    proc.terminate()
    proc.wait(timeout=5)
