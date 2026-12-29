import os, shutil
"""Validate native FLProg instance UUID tags and source round-trip."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import re
r=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path=os.environ.get("INO2UBI_BROWSER") or shutil.which("chromium"),args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(accept_downloads=True)
    html=(r/'index.html').read_text(encoding="utf-8")
    html=html[:re.search(r'<script\b',html).start()]+'</body></html>'
    page.set_content(html)
    for script in re.findall(r'<script\s+src="([^"?]+)(?:\?[^\"]*)?"', (r/"index.html").read_text(encoding="utf-8")):
        page.add_script_tag(content=(r/script).read_text(encoding="utf-8"))
    page.wait_for_function('!document.getElementById("btnParse").disabled')
    src='''/* UIID test */
int counter = 1; // variable
static int retries = 0;
int readings[3] = {1,2,3};
void setup() { counter = 2; retries = 1; readings[0] = 3; }
void loop() { counter++; retries++; readings[1] = counter; }
'''
    data=page.evaluate('''src => {
      const state=window.parseArduinoCode(src);
      return {state, staticDeclarations:state.static_declarations};
    }''',src)
    state=data['state']
    assert state['variables'].get('counter'),str(data)

    page.fill('#codeInput',src)
    page.click('#btnParse')
    page.locator('#allowMultipleInstances').set_checked(True)
    try:
        with page.expect_download(timeout=7000) as dl:
            page.click('#btnGenerate')
    except Exception:
        print('STATUS',page.locator('#status').inner_text(), 'REPORT',page.locator('#esp32Diagnostics').text_content()[:1500])
        raise
    content=Path(dl.value.path()).read_bytes()
    xml=content.decode('utf-16')
    print('Roundtrip:',page.locator('#esp32Diagnostics').text_content()[:200])
    assert xml.count('UserCodeMultiBlockUseInCodeUUIDTag')>=5,xml.count('UserCodeMultiBlockUseInCodeUUIDTag')
    assert 'counter_' in xml
    if state['static_declarations']:
      assert 'retries_' in xml or 'readings_' in xml
    print('PASS native instance UUID tags:',xml.count('UserCodeMultiBlockUseInCodeUUIDTag'),'static:',state['static_declarations'])
    browser.close()
