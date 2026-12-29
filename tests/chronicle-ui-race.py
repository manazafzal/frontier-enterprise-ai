"""Local Chromium regression: intentionally late compliance response cannot leak on public switch."""
import http.server
import json
import os
import pathlib
import subprocess
import threading
import sys
from playwright.sync_api import sync_playwright
browser_path = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('CHROMIUM_BIN', '/usr/bin/chromium')
root = pathlib.Path(__file__).resolve().parents[1]
js = """
import {run} from './apps/chronicle-v2.mjs';
const query='overnight hotel accommodation reimbursement cap';
const record = async (demoRole) => ({
  result: await run({mode:'fixture',demoRole,query}),durationMs:1,
  storage:'TEST',sources:[],receipt:{persisted:false}
});
console.log(JSON.stringify({compliance:await record('compliance'),public:await record('public')}));
"""
responses = json.loads(subprocess.check_output(
    ['node', '--input-type=module', '-e', js], cwd=root, text=True
))
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=root/'web',**kwargs)
    def log_message(self,*args):
        pass
server = http.server.ThreadingHTTPServer(('127.0.0.1',0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=browser_path,
                                   args=['--no-sandbox'])
        page = browser.new_page()
        # Intentionally ignore AbortSignal to exercise generation guard as well
        # as aborting the request. Output bodies are the real fixture engine.
        page.add_init_script(script='''
          (() => {
            const outputs = '''+json.dumps(responses)+''';
            const realFetch = window.fetch.bind(window);
            let hold = false;
            let useLegacy = false;
            window.useLegacy = () => {useLegacy=true;};
            window.holdCompliance = () => {hold=true;};
            window.releaseCompliance = null;
            window.fetch = (url, opts={}) => {
              if (!String(url).includes('/run/chronicle-v2')) return realFetch(url,opts);
              const b=JSON.parse(opts.body);
              if (useLegacy) {
                const legacy=structuredClone(outputs.compliance);
                delete legacy.result.details.demoRole;
                delete legacy.result.details.retrieval;
                return Promise.resolve(new Response(JSON.stringify(legacy),{
                  headers:{'content-type':'application/json'}}));
              }
              const response=()=>new Response(JSON.stringify(outputs[b.demoRole]),{
                headers:{'content-type':'application/json'}});
              if (hold && b.demoRole==='compliance') return new Promise(resolve=>{
                window.releaseCompliance=()=>resolve(response());
              });
              return Promise.resolve(response());
            };
          })();
        ''')
        page.goto(f'http://127.0.0.1:{server.server_port}/?app=chronicle-v2')
        role=page.locator('#input-demoRole')
        role.select_option('compliance')
        page.locator('#input-query').fill('overnight hotel accommodation reimbursement cap')
        page.locator('#run').click()
        page.locator('#results').get_by_text('$240',exact=False).first.wait_for()
        role.select_option('public')
        assert 'Scope changed' in page.locator('#results').inner_text()
        assert '$240' not in page.locator('#results').inner_text()
        role.select_option('compliance')
        page.evaluate('window.holdCompliance()')
        page.locator('#run').click()
        page.wait_for_function('window.releaseCompliance !== null')
        role.select_option('public')
        page.locator('#run').click()
        page.locator('#results').get_by_text('ABSTAIN',exact=True).wait_for()
        page.evaluate('window.releaseCompliance()')
        page.wait_for_timeout(200)
        final=page.locator('#results').inner_text()
        assert 'ABSTAIN' in final and '$240' not in final
        assert 'travel-2026-corrected' not in page.locator('#results').inner_html()
        page.evaluate('window.useLegacy()')
        page.locator('#run').click()
        page.locator('#results').get_by_text('Response scope mismatch or incompatible backend',exact=False).wait_for()
        assert '$240' not in page.locator('#results').inner_text()
        print('PASS: prior output cleared, late response ignored, missing role/retrieval metadata rejected')
        browser.close()
finally:
    server.shutdown()
