"""Real Chromium, local static receipt UI, harmless recorded receipts only."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse
import json
import threading
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser()
parser.add_argument('executable')
parser.add_argument('--source', default=str(Path(__file__).resolve().parents[1]))
args=parser.parse_args()
root=Path(args.source)/'web'/'agent-gateway'/'verify'
fixture=json.loads((root/'historical-receipt.json').read_text())
gate=threading.Event()
class LocalHandler(SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw):
        super().__init__(*a,directory=str(root),**kw)
    def log_message(self,*a):
        pass
    def do_GET(self):
        if self.path.startswith('/historical-receipt.json'):
            if not gate.wait(8):
                self.send_error(503)
                return
        if self.path.startswith('/api/frontier/v1/'):
            self.send_error(503)
            return
        super().do_GET()
server=ThreadingHTTPServer(('127.0.0.1',0),LocalHandler)
thread=threading.Thread(target=server.serve_forever,daemon=True)
thread.start()
origin=f'http://127.0.0.1:{server.server_port}'
results=[]
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=args.executable,args=['--no-sandbox','--disable-dev-shm-usage'])
        for width,height in [(1440,900),(390,844)]:
            gate.clear()
            page=browser.new_page(viewport={'width':width,'height':height})
            errors=[]
            page.on('pageerror',lambda x:errors.append(str(x)))
            page.goto(origin+'/',wait_until='domcontentloaded')
            page.locator('#receipt').fill('Pending receipt pasted before key loads')
            gate.set()
            page.wait_for_function("!document.querySelector('#verify').disabled")
            assert page.locator('#receipt').input_value()=='Pending receipt pasted before key loads'
            page.locator('#verify').click()
            page.wait_for_function("document.querySelector('#verification').textContent.includes('malformed')")
            page.locator('#historical').click()
            page.wait_for_function("document.querySelector('#receipt').value.startsWith('{')")
            page.locator('#verify').click()
            page.wait_for_function("document.querySelector('#verification').textContent.startsWith('VERIFIED')")
            page.select_option('#key-source','live')
            page.wait_for_function("document.querySelector('#verification').textContent.includes('No other key')")
            assert page.locator('#verify').is_disabled()
            page.locator('#historical').click()
            page.wait_for_function("!document.querySelector('#verify').disabled")
            page.locator('#verify').click()
            page.wait_for_function("document.querySelector('#verification').textContent.startsWith('VERIFIED')")
            assert not errors,errors
            assert page.evaluate("document.documentElement.scrollWidth")<=width
            results.append({'width':width,'height':height,'pastePreserved':True,'malformedRejected':True,
                            'recordedVerified':True,'unavailableHeld':True,'restoredVerified':True,'pageErrors':errors})
            page.close()
        browser.close()
finally:
    gate.set()
    server.shutdown()
    server.server_close()
print(json.dumps(results,indent=2))
