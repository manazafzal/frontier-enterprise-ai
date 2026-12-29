"""Test the actual live local proxy receipt in a modern browser (not a fixture)."""
import json
import sys
from playwright.sync_api import sync_playwright

args = json.load(sys.stdin)
with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=args["executable"], headless=True,
        args=["--no-sandbox", "--disable-dev-shm-usage"],
    )
    page = browser.new_page(viewport={"width":390, "height":844})
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(args["origin"] + "/frontier/agent-gateway/verify/", wait_until="networkidle")
    page.select_option("#key-source", "live")
    page.wait_for_function("document.querySelector('#key-status').textContent.includes('same-origin')")
    page.fill("#receipt", json.dumps(args["envelope"]))
    page.click("#verify")
    page.wait_for_function("document.querySelector('#verification').textContent.startsWith('VERIFIED')")
    before = json.loads(page.input_value("#receipt"))
    page.click("#tamper")
    page.wait_for_function("document.querySelector('#verification').textContent.startsWith('TAMPER REJECTED')")
    after = json.loads(page.input_value("#receipt"))
    a, b = before["receiptJson"], after["receiptJson"]
    assert len(a) == len(b) and sum(x != y for x,y in zip(a,b)) == 1
    assert before["signature"] == after["signature"]
    assert not errors, errors
    assert page.evaluate("document.documentElement.scrollWidth") <= 390
    print(json.dumps({"verified":True, "tamperRejected":True, "changedCharacters":1,
                      "signatureUnchanged":True, "pageErrors":errors, "width":390}))
    browser.close()
