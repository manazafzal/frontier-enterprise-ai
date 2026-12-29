"""Simulated reviewer exercises actual loopback API and web interface (not a human review)."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import urllib.request
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
CHROMIUM=sys.argv[1] if len(sys.argv)>1 else os.environ.get("CHROMIUM_BIN","/usr/bin/chromium")
with socket.socket() as sock:
    sock.bind(("127.0.0.1",0))
    port=sock.getsockname()[1]
base=f"http://127.0.0.1:{port}"
server=subprocess.Popen(["node","local.mjs"],cwd=ROOT,env=dict(os.environ,FRONTIER_LOCAL_PORT=str(port)))
try:
    for _ in range(100):
        try:
            urllib.request.urlopen(base+"/api/frontier/v1/health",timeout=.2).close()
            break
        except OSError:
            time.sleep(.05)
    else:
        raise AssertionError("Local reviewer API did not start")
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=CHROMIUM,args=["--no-sandbox"])
        for viewport in [{"width":1440,"height":900},{"width":390,"height":844}]:
            page=browser.new_page(viewport=viewport)
            errors=[]
            page.on("pageerror",lambda error:errors.append(str(error)))
            page.goto(base+"/frontier/?app=evaldiff")
            page.get_by_role("button",name="Use custom review template").wait_for()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            assert page.locator("#results .decision").inner_text()=="BLOCK"
            assert "standard: 800 complete / 800 submitted / 800 intended" in page.locator("#results").inner_text()
            assert "BUNDLED SYNTHETIC FIXTURE" in page.locator("#results").inner_text()
            page.get_by_role("button",name="Use custom review template").click()
            assert "Review inputs changed" in page.locator("#results").inner_text()
            assert page.locator("#json").is_visible()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            out=page.locator("#results").inner_text()
            assert "priority: 1 complete / 2 submitted / 2 intended" in out
            assert "DIAGNOSTIC ONLY" in out and "WITHHOLD" in out
            malformed={"mode":"paired","expectedPairsBySlice":{"standard":1,"priority":1},"rows":[]}
            page.locator("input[type=file]").set_input_files(
                files={"name":"incomplete.json","mimeType":"application/json",
                       "buffer":json.dumps(malformed).encode()})
            assert "Review inputs changed" in page.locator("#results").inner_text()
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            assert "count mismatch" in page.locator("#results").inner_text()
            assert page.locator("#results .decision").inner_text()=="BLOCK"
            page.locator("#json").fill('{"mode":"fixture","policy":{"recallMargn":0.1}}')
            page.locator("#run").click()
            page.locator("#results").get_by_text("Review gates and evidence coverage").wait_for()
            assert "Unknown or malformed paired policy setting." in page.locator("#results").inner_text()
            assert not page.evaluate("document.documentElement.scrollWidth > innerWidth")
            assert not errors,errors
            print(viewport,"PASS fixture/template/file/invalid prediction/count mismatch/typo")
            page.close()
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=10)
