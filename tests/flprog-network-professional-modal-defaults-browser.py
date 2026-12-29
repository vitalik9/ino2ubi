"""29.2.8.2: exercise the visible UI in real Chromium, not hidden DOM rows.
Run with path to unpacked original Блоки_FLProg.zip; requires playwright + Chromium.
"""
import hashlib
import os
import re
from pathlib import Path
import shutil
import sys
import xml.etree.ElementTree as ET
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
fixtures = Path(sys.argv[1])

def original(name):
    return next(fixtures.rglob(name))

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True, executable_path=os.environ.get('INO2UBI_BROWSER') or shutil.which('chromium'),
                                args=['--no-sandbox', '--disable-dev-shm-usage'])
    try:
        page = browser.new_page(accept_downloads=True, viewport={'width': 1440, 'height': 1000})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        # Use the same local-content harness as instance-mode-browser.py.
        # It renders the original markup and styles and executes the actual scripts.
        html = (root/'index.html').read_text(encoding='utf-8')
        page.set_content(html[:re.search(r'<script\b', html).start()] + '</body></html>')
        page.add_style_tag(content=(root/'style.css').read_text(encoding='utf-8'))
        for src in re.findall(r'<script\s+src="([^"?]+)', html):
            page.add_script_tag(content=(root/src).read_text(encoding='utf-8'))
        page.wait_for_function('!document.getElementById("btnParse").disabled')
        page.wait_for_function('window.ino2ubiSyntax && window.ino2ubiSyntax.initialize()')
        def status_ok():
            assert 'error' not in (page.locator('#status').get_attribute('class') or '').split(), page.locator('#status').inner_text()
        def open_ubi(file):
            page.locator('#btnClear').click()
            page.locator('[data-tab="package"]').click()
            page.locator('#fileUbi').set_input_files(str(file))
            page.wait_for_function('document.getElementById("status").textContent && !document.getElementById("status").textContent.includes("Чтение UBI/UBL")')
            if page.locator('#ubiPicker').is_visible():
                page.locator('#btnImportUbi').click()
            status_ok()
        def verify_variables():
            assert page.locator('[data-tab="variables"]').evaluate('(x) => x.classList.contains("active")')
            assert page.locator('#tabVariables').is_visible()
            assert not page.locator('#tabPackage').is_visible()
        def flag_controls():
            assert page.locator('#allowMultipleInstances').is_enabled()
            assert page.locator('#enableInput').is_enabled()
        def export():
            with page.expect_download(timeout=20000) as download:
                page.locator('#btnGenerate').click()
            status_ok()
            return Path(download.value.path()).read_bytes()
        def flag(data):
            tree = ET.fromstring(data.decode('utf-16'))
            return [node.attrib['sixx.type'] for node in tree.iter() if node.attrib.get('sixx.name') == 'isUseItOnce']
        def role(name, target, default=None, check_auto=False):
            row = page.locator(f'#varBody tr[data-key="{name}"]')
            assert row.is_visible()
            row.dblclick()
            assert page.locator('#modalEdit').is_visible()
            page.locator('#editRole').select_option(target)
            if check_auto:
                assert page.locator('#editAlias').input_value() == 'CON'
                assert page.locator('#editDefault').input_value() == 'false'
            if default is not None:
                page.locator('#editDefault').fill(default)
            page.locator('#modalSave').click()
            assert not page.locator('#modalEdit').is_visible(), page.locator('#modalEditBody').inner_text()
            status_ok()
            assert row.locator('td').nth(2).inner_text() == target

        for name in ['FLProg_Network_MQTT_Core.ubi','FLProg_Network_MQTT_Core_Professional.ubi', 'FLProg_NTP_LocalTime_Professional.ubi']:
            path = original(name)
            if 'Core_Professional' in name and len(sys.argv)>2: path=Path(sys.argv[2])
            open_ubi(path)
            if not page.locator('#tabVariables').is_visible(): page.locator('[data-tab="variables"]').click()
            keys = ['NET_KIND'] if 'NTP' in name else ['CON','NET_KIND','Broker']
            native = 'Professional' in name
            for key in keys:
                row=page.locator(f'#varBody tr[data-key="{key}"]')
                row.dblclick()
                expected = 'false' if key=='CON' and native else '0' if key=='NET_KIND' and native else ''
                assert [page.locator('#'+x).input_value() for x in ['editRole','editAlias','editDefault']] == ['input',key,expected], name+key
                if native: page.locator('#modalSave').click(); assert not page.locator('#modalEdit').is_visible()
                else: page.locator('#modalCancel').click()
            if native:
                assert export()==path.read_bytes(), 'preview must not change original'
                page.locator('#varBody tr[data-key="NET_KIND"]').dblclick()
                blocked = page.locator('#editRole option[value="parameter"]')
                assert blocked.is_disabled() and 'альтернативной ветви' in blocked.get_attribute('title')
                page.locator('#modalCancel').click()
                assert export()==path.read_bytes(), 'blocked conditional edit must keep original'
                editable = 'PERIOD_S' if 'NTP' in name else 'Port'
                row=page.locator(f'#varBody tr[data-key="{editable}"]'); row.dblclick()
                option=page.locator('#editRole option[value="parameter"]')
                assert option.is_enabled(), option.get_attribute('title')
                page.locator('#editRole').select_option('parameter')
                page.locator('#editDefault').fill('2'); page.locator('#modalSave').click()
                assert not page.locator('#modalEdit').is_visible(),page.locator('#modalEditBody').inner_text()
                assert row.locator('td').nth(4).inner_text()=='2'
                import tempfile
                with tempfile.TemporaryDirectory() as tmp:
                    new=Path(tmp)/'new.ubi'; new.write_bytes(export()); open_ubi(new)
                    row=page.locator(f'#varBody tr[data-key="{editable}"]'); row.dblclick()
                    assert [page.locator('#'+x).input_value() for x in ['editRole','editAlias','editDefault']]==['parameter',editable,'2']
                    page.locator('#modalCancel').click()
            print('PASS', name, flush=True)
        assert not errors, errors
    finally:
        browser.close()
