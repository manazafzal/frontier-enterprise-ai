"""Real browser, fictional static classifier only; no hosted service or participants."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import sys
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CHROMIUM = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("CHROMIUM_BIN", "/usr/bin/chromium")


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=ROOT / "web"))
Thread(target=server.serve_forever, daemon=True).start()
origin = "http://127.0.0.1:" + str(server.server_port)
results = []
expected = [
    ("individual-lease", "DISCLOSURE_REVIEW", None),
    ("vendor-lease", "DISCLOSURE_REVIEW", None),
    ("company-lease", "NOT_TRIGGERED", None),
    ("aml-broker", "DISCLOSURE_REVIEW", None),
    ("clerical-ai", "NOT_TRIGGERED", None),
    ("uncertain-llm", "HOLD", "Resolve unknown assumptions before review: appEntity, significant, role"),
]
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM, args=["--no-sandbox", "--disable-dev-shm-usage"])
        for width, height in [(1440, 900), (390, 844)]:
            page = browser.new_page(viewport={"width": width, "height": height}, accept_downloads=True)
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            # Static preview does not use the local review API. No record creation or other writes.
            page.route("**/api/decision-register/v1/health", lambda r: r.fulfill(json={"status": "STATIC_PREVIEW"}))
            # Capture the actual generated Blob for each scenario; avoid Chromium automatic-download throttling.
            # A representative no-hold and hold case per viewport still exercise a real file download.
            page.add_init_script("""(() => {
              window.__draftExport = null;
              window.__realDownload = false;
              const create = URL.createObjectURL.bind(URL);
              URL.createObjectURL = (blob) => {
                if (blob.type === 'application/json') blob.text().then(text => window.__draftExport = text);
                return create(blob);
              };
              const click = HTMLAnchorElement.prototype.click;
              HTMLAnchorElement.prototype.click = function() {
                if (this.download === 'fictional-decision-review.json' && !window.__realDownload) return;
                return click.call(this);
              };
            })()""")
            page.goto(origin + "/decision-register/")
            page.locator("#verdict[data-status]").wait_for()

            def observe(label, status, reason):
                assert page.locator("#verdict").get_attribute("data-status") == status, label
                note_label = "REVIEW HOLD" if reason else "HUMAN REVIEW REQUIRED"
                assert page.locator("#review-note-label").inner_text() == note_label, label
                note = page.locator("#review-note").inner_text()
                assert "qualified human review" in note, label
                if reason:
                    assert reason in note, (label, note)
                else:
                    assert "Resolve unknown assumptions" not in note, label
                real_download = label in ("individual-lease", "uncertain-llm")
                page.evaluate("real => {window.__draftExport=null; window.__realDownload=real;}", real_download)
                if real_download:
                    with page.expect_download() as dl:
                        page.locator("#export").click()
                    downloaded = json.loads(dl.value.path().read_text())
                else:
                    page.locator("#export").click()
                page.wait_for_function("window.__draftExport !== null")
                exported = json.loads(page.evaluate("window.__draftExport"))
                if real_download:
                    assert downloaded == exported, label
                assert exported["status"] == status, label
                assert exported["reviewStatus"] == ("HOLD" if reason else "HUMAN_REVIEW_REQUIRED"), label
                assert exported["reviewed"] is False and exported["legalAdvice"] is False, label
                if reason:
                    assert reason in exported["holdReason"] and exported["holdReason"] in note, label
                else:
                    assert exported["holdReason"] is None, label
                results.append({"viewport": [width, height], "case": label, "statutoryStatus": status,
                                "reviewStatus": exported["reviewStatus"], "exportMatchesDisplay": True,
                                "realDownload": real_download})

            for case, status, reason in expected:
                page.locator("#scenario").select_option(case)
                observe(case, status, reason)
            page.locator("#scenario").select_option("individual-lease")
            page.locator("#fact-role").select_option("substantial")
            observe("changed-role", "DISCLOSURE_REVIEW", "Changed program role leaves the actual decision kind")
            assert "confirm the actual decision kind" in page.locator("#policy-informed").inner_text()
            page.locator("#fact-appEntity").select_option("unknown")
            observe("unknown-coverage", "HOLD", "Resolve unknown assumptions before review: appEntity")
            assert "Not generated" in page.locator("#policy-data").inner_text()
            page.locator("#fact-personal").select_option("no")
            observe("negative-plus-unknown", "NOT_TRIGGERED", "Resolve unknown assumptions before review: appEntity")
            page.locator("#scenario").select_option("company-lease")
            page.locator("#fact-personal").select_option("yes")
            page.locator("#fact-significant").select_option("yes")
            observe("new-personal-categories", "DISCLOSURE_REVIEW", "New personal information categories")
            assert "categories must be confirmed" in page.locator("#policy-data").inner_text()
            page.locator("#scenario").select_option("individual-lease")
            page.locator("#fact-date").select_option("before")
            observe("pre-commencement-date", "NOT_TRIGGERED", None)
            page.locator("#reset").click()
            observe("reset", "DISCLOSURE_REVIEW", None)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            assert not errors, errors
            page.close()
        browser.close()
    print(json.dumps({"scope": "simulated browser tests; no human participant or hosted writes",
                      "status": "PASS", "checks": len(results), "results": results}, indent=2))
finally:
    server.shutdown()
    server.server_close()
