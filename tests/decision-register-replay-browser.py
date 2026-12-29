"""Browser response-loss/replay regression using an explicit mocked API."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium")
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
origin = f"http://127.0.0.1:{port}"
env = dict(os.environ, FRONTIER_LOCAL_PORT=str(port))
server = subprocess.Popen(["node", "local.mjs"], cwd=ROOT, env=env)
fixture = json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e",
     "import {classify,CASES} from './web/decision-register/register.mjs'; "
     "const facts=CASES.find(c=>c.id==='individual-lease').assumptions; "
     "console.log(JSON.stringify({facts,classification:classify('individual-lease',facts)}))"],
    cwd=ROOT, text=True,
))
rid = "10000000-0000-4000-8000-000000000001"
base = {
    "id": rid, "workspace": "fictional-workspace", "authorId": "demo-author",
    "caseId": "individual-lease", "assumptions": fixture["facts"],
    "classification": fixture["classification"],
    "policyVersions": {"vendor": "vendor-v1", "data": "data-v1", "rules": "rules-v1"},
    "holdReason": None, "approval": None, "headHash": "illustrative-test-head",
}
in_review = {**base, "state": "IN_REVIEW", "version": 5}
historical = {
    **base, "state": "APPROVED", "version": 6,
    "approval": {"reviewerId": "demo-reviewer", "approvedVersion": 6,
                 "approvedAt": "2026-12-29T00:00:00.000Z", "scopeHash": "illustrative-test-hash"},
}
current = {
    **base, "state": "DRAFT", "version": 8,
    "policyVersions": {**base["policyVersions"], "vendor": "vendor-v2"},
}
results = []
try:
    for _ in range(60):
        try:
            urlopen(origin + "/decision-register/", timeout=0.5).close()
            break
        except OSError:
            time.sleep(0.1)
    else:
        raise AssertionError("Local mock-browser static server failed to start")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox", "--disable-dev-shm-usage"])
        for width, height, fail_latest in [(1440, 900, False), (390, 844, True)]:
            page = browser.new_page(viewport={"width": width, "height": height})
            errors, failed_http, calls = [], [], []
            counters = {"approve": 0, "get": 0, "replay": 0}
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: failed_http.append(r.status) if r.status >= 400 else None)

            def mock(route):
                path = route.request.url.split("/api/decision-register/v1")[-1]
                method = route.request.method
                if path == "/health":
                    route.fulfill(json={"status": "LOCAL_RESEARCH", "scope": "mock test only"})
                elif path == "/session":
                    route.fulfill(json={"actor": {
                        "id": "demo-reviewer", "workspace": "fictional-workspace", "roles": ["reviewer"]}})
                elif path == "/records":
                    route.fulfill(json={"records": [in_review]})
                elif path == "/records/" + rid and method == "GET":
                    counters["get"] += 1
                    if counters["get"] == 1:
                        route.fulfill(json={"record": in_review})
                    elif fail_latest and counters["get"] == 2:
                        route.fulfill(status=503, json={"error": {
                            "code": "UNAVAILABLE", "message": "Simulated latest state unavailable"}})
                    else:
                        route.fulfill(json={"record": current})
                elif path == "/records/" + rid + "/review" and method == "POST":
                    counters["approve"] += 1
                    calls.append({"key": route.request.header_value("Idempotency-Key"),
                                  "body": route.request.post_data_json})
                    if counters["approve"] == 1:
                        route.fulfill(status=503, json={"error": {
                            "code": "UNAVAILABLE", "message": "Simulated response lost"}})
                    else:
                        counters["replay"] += 1
                        route.fulfill(json={"record": historical, "replayed": True})
                else:
                    raise RuntimeError((method, path))

            page.route("**/api/decision-register/v1/**", mock)
            page.goto(origin + "/decision-register/")
            page.locator("#review-login").wait_for()
            page.locator("#review-token").fill("fictional-test-token-only-000000000000")
            page.locator("#connect-review").click()
            page.locator("#review-interface").wait_for()
            page.wait_for_function("()=>!document.querySelector('#connect-review').disabled")
            page.locator("#review-record").select_option(rid)
            page.wait_for_function(
                "()=>document.querySelector('#review-state').dataset.state==='IN_REVIEW' "
                "&& !document.querySelector('#approve-review').disabled")
            page.locator("#approve-review").click()
            page.locator("#retry-wrap").wait_for()
            assert page.locator("#approve-review").is_disabled()
            page.locator("#retry-review").click()
            page.wait_for_function(
                "()=>document.querySelector('#review-message').textContent.includes('historical version 6') "
                "&& document.querySelector('#retry-wrap').hidden")
            assert len(calls) == 2 and calls[0] == calls[1] and counters["replay"] == 1
            if fail_latest:
                page.wait_for_function(
                    "()=>document.querySelector('#review-state').dataset.state==='UNVERIFIED' "
                    "&& !document.querySelector('#refresh-review').disabled")
                assert page.locator("#review-state").inner_text() == "Latest state unverified"
                assert page.locator("#review-approval").inner_text() == "—"
                assert page.locator("#review-version").inner_text() == "—"
                assert page.locator("#review-server-classification").is_hidden()
                for control in ("save-review", "submit-review", "approve-review", "return-review",
                                "publish-review", "inspect-chain", "export-chain", "new-review",
                                "review-record", "review-case", "review-vendor"):
                    assert page.locator("#" + control).is_disabled(), control
                page.locator("#refresh-review").click()
            page.wait_for_function(
                "()=>document.querySelector('#review-state').dataset.state==='DRAFT' "
                "&& !document.querySelector('#refresh-review').disabled")
            assert page.locator("#review-version").inner_text() == "8"
            assert page.locator("#review-approval").inner_text() == "—"
            assert page.locator("#review-vendor").input_value() == "vendor-v2"
            assert "Latest server-confirmed version 8" in page.locator("#review-message").inner_text()
            assert page.locator("#approve-review").is_disabled()
            assert page.locator("#review-token").input_value() == ""
            assert page.evaluate("()=>localStorage.length===0 && sessionStorage.length===0")
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert not errors and failed_http == ([503, 503] if fail_latest else [503]), (errors, failed_http)
            results.append({"viewport": [width, height], "historicalVersion": 6, "latestVersion": 8,
                            "approvalCleared": True, "sameKeyAndBody": True, "expectedFailures": failed_http})
            page.close()
        browser.close()
    print(json.dumps({"status": "PASS", "mockReplay": results}, indent=2))
finally:
    server.terminate()
    server.wait(timeout=10)
