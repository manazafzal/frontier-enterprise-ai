"""Local browser check of fictional decision inventory; no external requests."""
import http.server
import json
import os
from pathlib import Path
import threading
from functools import partial
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=str(ROOT / 'web')))
threading.Thread(target=server.serve_forever, daemon=True).start()
origin = f'http://127.0.0.1:{server.server_port}'
results = []
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.getenv('CHROMIUM_PATH', '/tmp/chromium-ed25519'),
            headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'],
        )
        for width, height in [(390, 844), (1024, 768), (1440, 900)]:
            page = browser.new_page(viewport={'width': width, 'height': height}, accept_downloads=True)
            errors, failed = [], []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('response', lambda r: failed.append([r.status, r.url]) if r.status >= 400 else None)
            page.goto(origin + '/decision-register/', wait_until='networkidle')
            page.wait_for_function("document.querySelector('#verdict').textContent.includes('Disclosure review')")
            assert page.locator('#policy-sole').inner_text().find('tenancy') >= 0
            page.select_option('#scenario', 'vendor-lease')
            assert 'lease' in page.locator('#policy-informed').inner_text()
            page.select_option('#fact-significant', 'unknown')
            assert 'HOLD' in page.locator('#verdict').inner_text()
            assert 'Not generated' in page.locator('#policy-data').inner_text()
            page.click('#reset')
            assert 'Disclosure review' in page.locator('#verdict').inner_text()
            page.select_option('#scenario', 'company-lease')
            assert 'Not triggered' in page.locator('#verdict').inner_text()
            page.select_option('#scenario', 'aml-broker')
            assert '1 July 2026' in page.locator('#aml-context').inner_text()
            page.select_option('#claim', 'leasing')
            page.click('#verify')
            assert 'CONTRADICTED' in page.locator('#claim-result').inner_text()
            assert '/demos/lease-evidence/' == page.locator('a[href="/demos/lease-evidence/"]').get_attribute('href')
            with page.expect_download() as download:
                page.click('#export')
            data = json.loads(Path(download.value.path()).read_text())
            assert data['caseId'] == 'aml-broker' and data['reviewed'] is False and data['disclosureOnly']
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert not errors and not failed, (errors, failed)
            results.append({'viewport': [width, height], 'scope_switch': 'PASS', 'reset': 'PASS',
                            'claim_mapping': 'PASS', 'json_export': 'PASS',
                            'overflow': False, 'page_errors': errors, 'failed_http': failed})
            page.close()
        print(json.dumps({'status': 'PASS', 'chromium': browser.version, 'checks': results}, indent=2))
        browser.close()
finally:
    server.shutdown()
