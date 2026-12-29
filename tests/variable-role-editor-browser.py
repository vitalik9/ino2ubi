"""Targeted stage 31.2 check of the actual variable editor in Chromium."""
import os
import re
import shutil
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
output = Path(sys.argv[1]) if len(sys.argv)>1 else None
if output:
    output.mkdir(parents=True, exist_ok=True)
chrome = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
executable = os.environ.get('INO2UBI_BROWSER') or shutil.which('chromium') or (str(chrome) if chrome.exists() else None)
source = 'int sensor = 3;\nint result = 0;\nint state = 0;\nvoid setup() {}\nvoid loop() { result = sensor + state; ++state; }'
html=(root/'index.html').read_text(encoding='utf-8')
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True, executable_path=executable,args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
        for width,height in [(1440,900),(390,844)]:
            page=browser.new_page(viewport={'width':width,'height':height})
            errors=[]
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.set_content(html[:re.search(r'<script\b',html).start()]+'</body></html>')
            page.add_style_tag(content=(root/'style.css').read_text(encoding='utf-8'))
            for src in re.findall(r'<script\s+src="([^"?]+)',html):
                page.add_script_tag(content=(root/src).read_text(encoding='utf-8'))
            page.wait_for_function('window.ino2ubiSyntax.initialize()')
            page.locator('#codeInput').fill(source)
            page.locator('#btnParse').click()
            page.locator('[data-tab="variables"]').click()
            page.locator('#varBody tr[data-key="state"]').dblclick()
            dialog=page.locator('#modalEdit .modal-box')
            assert dialog.is_visible()
            assert not page.locator('#editRole option[value="input"]').is_disabled()
            assert not page.locator('#editRole option[value="output"]').is_disabled()
            assert not page.locator('#editRole option[value="parameter"]').is_disabled()
            page.locator('#editRole').select_option('input')
            assert page.locator('#editRoleReasons').is_visible()
            assert 'Рекомендации' in page.locator('#editRoleReasons').inner_text()
            assert 'запис' in page.locator('#editRole option[value="input"]').get_attribute('title')
            bounds=dialog.bounding_box()
            assert bounds and bounds['x']>=0 and bounds['x']+bounds['width']<=width+1,bounds
            assert page.locator('#modalSave').is_visible()
            if output: page.screenshot(path=str(output/f'blocked-{width}.png'))
            page.locator('#modalCancel').click()
            page.locator('#varBody tr[data-key="sensor"]').dblclick()
            assert not page.locator('#editRole option[value="input"]').is_disabled()
            assert not page.locator('#editRole option[value="parameter"]').is_disabled()
            assert not page.locator('#editRole option[value="output"]').is_disabled()
            if output: page.screenshot(path=str(output/f'available-{width}.png'))
            page.locator('#editRole').select_option('input')
            page.locator('#modalSave').click()
            assert page.locator('#modalEdit').is_hidden(),page.locator('#modalEditBody').inner_text()
            assert page.locator('#varBody tr[data-key="sensor"] td').nth(2).inner_text()=='input'
            assert '// in: sensor' in page.locator('#codeInput').input_value()
            assert not errors,errors
            print(f'PASS Chromium {width}x{height}: manual choices, Russian recommendations, visible modal, role change')
            page.close()
    finally:
        browser.close()
