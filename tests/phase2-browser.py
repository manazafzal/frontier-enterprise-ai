"""Check actual loopback Frontier app formatting, input refusal, and bundled fonts."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium")
QA = os.environ.get("PHASE2_QA_DIR")
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    PORT = sock.getsockname()[1]
BASE = f"http://127.0.0.1:{PORT}"
env = dict(os.environ, FRONTIER_LOCAL_PORT=str(PORT))
server = subprocess.Popen(["node", "local.mjs"], cwd=ROOT, env=env)
checks = []
try:
    for _ in range(100):
        try:
            urllib.request.urlopen(BASE + "/api/frontier/v1/health", timeout=0.2).close()
            break
        except OSError:
            time.sleep(0.05)
    else:
        raise AssertionError("Local Frontier did not start")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox"])
        for width, height in [(360, 800), (1440, 900)]:
            page = browser.new_page(viewport={"width": width, "height": height})
            errors = []
            failed = []
            font_responses = {}
            post_requests = []
            page.on("pageerror", lambda e: errors.append(str(e)))

            def on_response(response):
                if "/fonts/" in response.url and response.url.endswith(".woff2"):
                    font_responses[response.url.split("/")[-1]] = response.status
                if response.status >= 400:
                    failed.append([response.status, response.url.replace(BASE, "")])

            page.on("response", on_response)
            page.on("request", lambda r: post_requests.append(r.url) if r.method == "POST" else None)
            page.goto(BASE + "/frontier/?app=evaldiff")
            page.locator("#run").click()
            page.locator("#results .decision").get_by_text("BLOCK", exact=True).wait_for()
            metric = page.locator("#results .metric")
            cards = metric.evaluate_all(
                "(rows) => Object.fromEntries(rows.map(r => [r.querySelector('small').textContent,"
                "r.querySelector('strong').textContent]))"
            )
            assert cards["baseline Accuracy"] == "90%", cards
            assert cards["candidate Accuracy"] == "91.5%", cards
            assert cards["paired Delta"] == "+1.5 pp", cards
            assert cards["baseline Loss"] == "0.1", cards
            assert cards["candidate Loss"] == "0.535", cards
            assert len(post_requests) == 1
            page.locator("details").first.locator("summary").click()
            raw = page.locator("#json")
            raw.fill("{")
            page.locator("#input-validation").get_by_text("Invalid request JSON", exact=False).wait_for()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Invalid JSON.", exact=True).wait_for()
            assert len(post_requests) == 1 and raw.input_value() == "{"
            raw.fill("null")
            assert raw.get_attribute("aria-invalid") == "true"
            page.locator("#reset").click()
            assert raw.get_attribute("aria-invalid") == "false"
            assert json.loads(raw.input_value()) == {"mode": "fixture"}
            page.locator("#run").click()
            page.locator("#results .decision").get_by_text("BLOCK", exact=True).wait_for()

            def font_state():
                return page.evaluate(
                    """async () => {
                      await document.fonts.ready;
                      return {
                        body: getComputedStyle(document.body).fontFamily,
                        size: getComputedStyle(document.body).fontSize,
                        heading: getComputedStyle(document.querySelector('h1')).fontFamily,
                        loaded: [...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family),
                        overflow: document.documentElement.scrollWidth>innerWidth
                      };
                    }"""
                )

            frontier = font_state()
            assert "Inter" in frontier["body"] and frontier["size"] == "17px", frontier
            assert "Space" in frontier["heading"], frontier
            assert {"Inter", "Space"}.issubset(frontier["loaded"]), frontier
            assert not frontier["overflow"], frontier
            if QA:
                page.screenshot(path=str(Path(QA) / f"evaldiff-{width}.png"), full_page=True)
            page.goto(BASE + "/decision-register/")
            decision = font_state()
            assert "Inter" in decision["body"] and decision["size"] == "17px", decision
            assert "Space" in decision["heading"] and not decision["overflow"], decision
            assert {"Inter", "Space"}.issubset(decision["loaded"]), decision
            assert font_responses and all(x == 200 for x in font_responses.values()), font_responses
            assert not errors, errors
            # The standalone source intentionally omits portfolio-only images/transitions.
            # These are not font, app route, or API failures; record them instead of masking them.
            unexpected = [
                row for row in failed
                if not (row[0] == 404 and (
                    row[1].startswith("/assets/particle-v11/") or row[1] == "/transition-v12.css"
                ))
            ]
            assert not unexpected, unexpected
            if QA:
                page.screenshot(path=str(Path(QA) / f"decision-{width}.png"), full_page=True)
            checks.append({
                "viewport": [width, height], "actualMetrics": cards,
                "invalidInputRejectedBeforeRequest": True,
                "frontierFonts": frontier, "decisionFonts": decision,
                "fontResponses": font_responses,
                "knownUnbundledAssets": failed, "pageErrors": errors,
            })
            page.close()
        browser.close()
    print(json.dumps({"status": "PASS", "checks": checks}, indent=2))
finally:
    server.terminate()
    server.wait(timeout=10)
