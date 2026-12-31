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
            # These full-site visual assets are intentionally absent from the local source server,
            # and are not part of the reviewer runtime. Never mask any other HTTP/page error.
            visual_assets = {
                "/transition-v12.css", "/assets/particle-v11/home.webp", "/assets/particle-v11/sentinel.webp"
            }
            assert all(status == 404 and urlparse(url).path in visual_assets for status, url in missing), missing
            assert not errors, errors
            assert len(console_errors) <= len(missing), console_errors
            assert all("404 (Not Found)" in message for message in console_errors), console_errors
            if missing:
                print("Known local-only visual asset omissions:", sorted({urlparse(url).path for _, url in missing}))
            print(viewport, "PASS controlled template invalid, positive control, isolated distribution-shift block")
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
