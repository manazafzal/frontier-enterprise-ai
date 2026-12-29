"""Actual ordinary guest navigation, local mock only."""
import json
import sys
from playwright.sync_api import sync_playwright, expect

origin, chromium = sys.argv[1:3]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chromium, headless=True, args=["--no-sandbox"])
    context = browser.new_context()
    page = context.new_page()
    page.goto(origin + "/guest")
    assert page.evaluate("document.cookie") == ""
    expect(page.get_by_text('Fictional records, opaque guest identifiers',exact=False)).to_be_visible()
    cookies = context.cookies()
    assert len(cookies) == 1 and cookies[0]["httpOnly"] and cookies[0]["secure"]
    page.get_by_role("button", name="Inventory review").click()
    expect(page.locator('#result')).to_have_text('Verified mock action')
    page.get_by_text("Technical evidence (receipt and audit)").click()
    result = json.loads(page.locator("#technical").inner_text())
    assert result["mockActions"] == 1 and result["proposal"]["payload"]["units"] == 17
    page.get_by_role("button", name="Quality rejection").click()
    expect(page.locator('#result')).to_have_text('Review declined — action stopped')
    assert json.loads(page.locator("#technical").inner_text())["mockActions"] == 0
    page.get_by_role("button", name="Inventory review").click()
    expect(page.locator('#result')).to_have_text('Already ran — no repeat')
    print("BROWSER_PASS: fictional inventory VERIFIED, quality ABORTED, repeat REPLAY; cookie HttpOnly Secure")
    browser.close()
