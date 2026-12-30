"""Actual loopback Chromium workflow; automated simulated reviewer, not a human participant."""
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
CHROMIUM = sys.argv[1]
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
        raise AssertionError("Server failed to start")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox"])
        for viewport in [{"width": 1440, "height": 900}, {"width": 390, "height": 844}]:
            page = browser.new_page(viewport=viewport)
            errors, requests = [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("request", lambda req: requests.append(req.url) if "/run/evaldiff" in req.url else None)
            page.goto(base + "/frontier/?app=evaldiff")
            page.get_by_role("button", name="Use custom review template").click()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            before = len(requests)
            page.locator("input[type=file]").set_input_files(files={
                "name": "broken.json", "mimeType": "application/json", "buffer": b'{"broken"'
            })
            page.get_by_text("File not loaded").wait_for()
            page.locator("#run").click()
            page.get_by_text("Invalid JSON.", exact=True).wait_for(timeout=3000)
            assert len(requests) == before, "A rejected file must not rerun old review inputs"
            page.get_by_role("button", name="Use custom review template").click()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            before = len(requests)
            oversized = {"mode": "paired", "rows": [
                {"id": ("x" * 100) + str(i), "slice": "priority", "truth": 1, "baseline": 1, "candidate": 1}
                for i in range(3500)
            ], "expectedPairsBySlice": {"priority": 3500}}
            data = json.dumps(oversized).encode()
            assert len(data) > 524288
            page.locator("input[type=file]").set_input_files(files={
                "name": "oversize.json", "mimeType": "application/json", "buffer": data
            })
            page.get_by_text("File not loaded").wait_for()
            assert "512 KiB" in page.locator("#results").inner_text()
            page.locator("#run").click()
            page.get_by_text("Invalid JSON.", exact=True).wait_for()
            assert len(requests) == before
            # The same normalized byte guard applies to pasted JSON rather than just a file.
            page.get_by_role("button", name="Use custom review template").click()
            page.locator("#json").fill(data.decode())
            page.locator("#run").click()
            page.get_by_text("Request exceeds 512 KiB.", exact=False).wait_for()
            assert len(requests) == before
            page.locator("#reset").click()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            assert len(requests) == before + 1
            assert not errors, errors
            print(viewport, "PASS malformed file cannot replay, oversize preflight, reset recovers")
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
