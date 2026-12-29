"""Real Chromium and disposable SCRAM PostgreSQL; two simulated actors, not participants."""
import json
import os
from pathlib import Path
import selectors
import signal
import socket
import stat
import subprocess
import sys
import time
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium")


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


dbport, httpport = free_port(), free_port()
while dbport == httpport:
    httpport = free_port()
origin = f"http://127.0.0.1:{httpport}"
env = dict(os.environ, DECISION_REGISTER_DB_PORT=str(dbport), DECISION_REGISTER_PORT=str(httpport))
process = subprocess.Popen(
    ["bash", "scripts/run-decision-register-local.sh"], cwd=ROOT, env=env,
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True, bufsize=0,
)
actor_file = None
results = []
try:
    with selectors.DefaultSelector() as selection:
        selection.register(process.stdout, selectors.EVENT_READ)
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            if not selection.select(timeout=0.5):
                continue
            line = process.stdout.readline().decode().strip()
            if not line and process.poll() is not None:
                break
            if line.startswith("Disposable fictional actor tokens"):
                actor_file = Path(line.split(": ", 1)[1])
            if line.startswith("Local fictional Decision Register:"):
                break
        else:
            raise AssertionError("Disposable launcher did not start in time")
    assert actor_file and actor_file.exists() and stat.S_IMODE(actor_file.stat().st_mode) == 0o600
    actors = {a["id"]: a["token"] for a in json.loads(actor_file.read_text())}
    assert set(actors) == {"demo-author", "demo-reviewer"}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox", "--disable-dev-shm-usage"])
        for width, height in [(1440, 900), (390, 844)]:
            page = browser.new_page(viewport={"width": width, "height": height})
            errors, failed_http = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("response", lambda r: failed_http.append(r.status) if r.status >= 400 else None)
            page.goto(origin + "/decision-register/")
            page.locator("#review-login").wait_for()

            def connect(actor):
                page.locator("#review-token").fill(actors[actor])
                page.locator("#connect-review").click()
                page.wait_for_function(
                    "actor => document.querySelector('#review-actor').textContent.includes(actor) && "
                    "!document.querySelector('#connect-review').disabled", arg=actor)
                assert page.locator("#review-token").input_value() == ""

            def state(expected, version):
                page.wait_for_function(
                    "x => document.querySelector('#review-state').dataset.state===x[0] && "
                    "document.querySelector('#review-version').textContent===String(x[1]) && "
                    "!document.querySelector('#connect-review').disabled", arg=[expected, version])

            connect("demo-author")
            page.locator("#new-review").click()
            page.locator("#review-case").select_option("individual-lease")
            for field in ("appEntity", "arranged", "personal", "significant"):
                page.locator("#review-fact-" + field).select_option("yes")
            page.locator("#review-fact-role").select_option("sole")
            page.locator("#review-fact-date").select_option("current")
            page.locator("#save-review").click()
            state("DRAFT", 1)
            assert page.locator("#review-return-wrap").is_hidden()
            page.locator("#submit-review").click()
            state("IN_REVIEW", 2)
            assert page.locator("#approve-review").is_disabled()
            assert page.locator("#return-review").is_disabled()

            connect("demo-reviewer")
            state("IN_REVIEW", 2)
            assert page.locator("#review-return-wrap").is_visible()
            assert page.locator("#return-review").is_disabled()
            assert page.locator("#approve-review").is_enabled()
            page.locator("#review-return-reason").select_option("VERSION_EVIDENCE")
            assert page.locator("#return-review").is_enabled()
            page.locator("#return-review").click()
            state("DRAFT", 3)
            assert page.locator("#review-approval").inner_text() == "—"
            assert page.locator("#review-return-wrap").is_hidden()

            connect("demo-author")
            state("DRAFT", 3)
            note = page.locator("#review-return-context").inner_text()
            assert "demo-reviewer" in note and "version 2" in note and "version 3" in note
            assert "Confirm vendor, data or rules version evidence" in note
            page.locator("#review-vendor").select_option("vendor-v2")
            page.locator("#save-review").click()
            state("DRAFT", 4)
            assert "earlier reviewed scope" in page.locator("#review-return-context").inner_text()
            page.locator("#submit-review").click()
            state("IN_REVIEW", 5)
            assert page.locator("#review-return-context").is_hidden()

            connect("demo-reviewer")
            state("IN_REVIEW", 5)
            assert page.locator("#review-return-reason").input_value() == ""
            assert page.locator("#return-review").is_disabled()
            page.locator("#approve-review").click()
            state("APPROVED", 6)
            connect("demo-author")
            state("APPROVED", 6)
            page.locator("#publish-review").click()
            state("PUBLISHED", 7)
            page.locator("#inspect-chain").click()
            page.locator("#audit-details").wait_for()
            export = json.loads(page.locator("#audit-json").text_content())
            returned = export["events"][2]
            assert returned["eventType"] == "RETURNED"
            reason = returned["projection"]["returnReview"]
            assert reason["reasonCode"] == "VERSION_EVIDENCE"
            assert reason["reviewedVersion"] == 2 and reason["returnedVersion"] == 3
            assert reason["reviewerId"] == "demo-reviewer" and len(reason["scopeHash"]) == 64
            assert export["record"]["returnReview"] is None and export["chain"]["eventCount"] == 7
            assert export["chain"]["valid"] is True
            assert "Clarification: Confirm vendor, data or rules version evidence" in page.locator(
                "#audit-events").inner_text()
            assert not errors and not failed_http, (errors, failed_http)
            bounds = page.evaluate("""() => ({ width: innerWidth, document: document.documentElement.scrollWidth,
              offenders: [...document.querySelectorAll('body, body *')].filter(e => e.scrollWidth > e.clientWidth + 2)
                .slice(0,30).map(e => ({tag:e.tagName,id:e.id,cls:String(e.className),
                right:e.getBoundingClientRect().right,scroll:e.scrollWidth,client:e.clientWidth,
                overflow:getComputedStyle(e).overflowX,whiteSpace:getComputedStyle(e).whiteSpace})) })""")
            assert bounds["document"] <= bounds["width"], bounds
            assert all(token not in json.dumps(export) for token in actors.values())
            assert page.evaluate("localStorage.length===0 && sessionStorage.length===0")
            results.append({"viewport": [width, height], "state": "PUBLISHED_LOCAL_ONLY", "eventCount": 7,
                            "returnReasonCode": reason["reasonCode"], "reviewedVersion": 2, "returnedVersion": 3,
                            "authorSawReason": True, "reasonRetainedInAudit": True, "reasonResetOnResubmit": True,
                            "documentScrollWidth": bounds["document"], "viewportWidth": bounds["width"]})
            page.close()
        browser.close()
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=12)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=5)
        raise AssertionError("Disposable launcher did not shut down")
assert actor_file and not actor_file.exists(), "Disposable mock actor file must be removed"
print(json.dumps({"scope": "real local Chromium and SCRAM PostgreSQL, simulated actors only",
                  "status": "PASS", "results": results, "temporaryActorsRemoved": True}, indent=2))
