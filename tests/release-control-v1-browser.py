"""Browser exercise of the versioned offline gate; automated, not human review."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = sys.argv[1] if len(sys.argv) > 1 else "/usr/bin/chromium"
source = (
    "import {cases} from './evidence/release-control-v1/cases.mjs';"
    "process.stdout.write(JSON.stringify(cases().filter(c=>['01-healthy-candidate',"
    "'05-quality-despite-shift'].includes(c.id))));"
)
samples = json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e", source], cwd=ROOT
))
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
base = f"http://127.0.0.1:{port}"
server = subprocess.Popen(["node", "local.mjs"], cwd=ROOT, env={
    "PATH": os.environ["PATH"], "HOME": os.environ["HOME"], "FRONTIER_LOCAL_PORT": str(port)
})
try:
    for _ in range(100):
        try:
            urllib.request.urlopen(base + "/api/frontier/v1/health", timeout=.2).close()
            break
        except OSError:
            time.sleep(.05)
    else:
        raise AssertionError("Canonical local API did not start")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox"])
        for viewport in [{"width": 1440, "height": 900}, {"width": 390, "height": 844}]:
            page = browser.new_page(viewport=viewport)
            errors, console_errors, missing = [], [], []
            # Local source does not bundle three unrelated cinematic assets. Stub only these exact
            # addresses so the reviewer test has no timing-dependent console/response race.
            from base64 import b64decode
            visual_assets = {
                "/transition-v12.css": ("text/css", b"/* local reviewer fixture only */"),
                "/assets/particle-v11/home.webp": ("image/webp", b64decode(
                    "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA")),
                "/assets/particle-v11/sentinel.webp": ("image/webp", b64decode(
                    "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA")),
            }
            intercepted = []
            def local_asset(route):
                path = urlparse(route.request.url).path
                if path not in visual_assets:
                    raise AssertionError("Unexpected local asset route: " + path)
                content_type, body = visual_assets[path]
                intercepted.append(path)
                route.fulfill(status=200, content_type=content_type, body=body)
            for path in visual_assets:
                page.route(base + path, local_asset)
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("response", lambda r: missing.append((r.status, r.url)) if r.status >= 400 else None)
            page.goto(base + "/frontier/?app=evaldiff")
            page.get_by_role("button", name="Use pinned control template").click()
            page.locator("#run").click()
            results = page.locator("#results")
            results.get_by_text("Pinned control decision — BLOCK", exact=True).wait_for()
            assert "Reference and evaluation partitions require" in results.inner_text()
            for sample in samples:
                page.locator("input[type=file]").set_input_files(files={
                    "name": "controlled.json", "mimeType": "application/json",
                    "buffer": json.dumps(sample["input"]).encode()
                })
                page.locator("#run").click()
                decision = sample["expected"]
                results.get_by_text("Pinned control decision — " + decision, exact=True).wait_for()
                assert results.locator(".decision").inner_text() == decision
                assert "Reference distribution check — " + decision in results.inner_text()
                assert "Control receipt:" in results.inner_text()
            assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
            # All other actual network responses and console/page errors are checked strictly.
            assert not missing, missing
            assert not errors, errors
            assert not console_errors, console_errors
            print("Explicit test-only visual asset stubs:", sorted(set(intercepted)))
            print(viewport, "PASS controlled template invalid, positive control, isolated distribution-shift block")
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
