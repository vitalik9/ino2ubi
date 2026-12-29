"""29.2.8.3: exercise description editing in the visible UI in real Chromium, not hidden DOM rows.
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
        def description(data):
            tree = ET.fromstring(data.decode('utf-16'))
            return [child.text or '' for node in tree.iter() if node.attrib.get('sixx.name') == 'info'
                    for child in node if child.attrib.get('sixx.name') == 'string']
        def role(name, target, default=None, check_auto=False):
            row = page.locator(f'#varBody tr[data-key="{name}"]')
            assert row.is_visible()
            row.dblclick()
            assert page.locator('#modalEdit').is_visible()
            option = page.locator(f'#editRole option[value="{target}"]')
            assert option.is_enabled(), option.get_attribute('title')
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

        names = ['FLProg_Network_MQTT_Core_Professional.ubi', 'FLProg_NTP_LocalTime_Professional.ubi',
                 'FLProg_Network_MQTT_Publish_Professional.ubi', 'FLProg_Network_MQTT_Subscribe_Professional.ubi']
        for name in names:
            path = original(name)
            original_bytes = path.read_bytes()
            original_hash = hashlib.sha256(original_bytes).hexdigest()
            open_ubi(path)
            verify_variables()
            flag_controls()
            assert export() == original_bytes, name + ' unedited export'
            desc = 'Описание MQTT / NTP: входы и выходы\nСтрока 2: <тест> & кавычки "да".'
            assert page.locator('#blockDesc').is_editable()
            page.locator('#blockDesc').fill(desc)
            page.locator('#blockDesc').press('Tab')
            status_ok()
            assert desc in description(export()), description(export())
            initial = page.locator('#allowMultipleInstances').is_checked()
            page.locator('#allowMultipleInstances').set_checked(not initial)
            status_ok()
            assert flag(export()) == ['True' if initial else 'False'], name
            if 'Core_' in name:
                role('CON', 'parameter', check_auto=True)
                role('CON', 'input')
                role('Port', 'parameter', '1883')
            elif 'NTP_' in name:
                role('PERIOD_S', 'parameter', '3600')
                role('PERIOD_S', 'input')
                role('TIMEOUT_MS', 'parameter', '3000')
            # The changed usage mode must survive role edits and saved project reload.
            assert flag(export()) == ['True' if initial else 'False'], name
            with page.expect_download() as download:
                page.locator('#btnSaveProject').click()
            saved = Path(download.value.path()).read_bytes()
            page.locator('#btnClear').click()
            page.locator('[data-tab="package"]').click()
            page.locator('#fileIno').set_input_files({'name':'saved.i2u.json', 'mimeType':'application/json','buffer':saved})
            page.wait_for_function('document.getElementById("status").textContent.startsWith("Открыт пакет") || document.getElementById("status").classList.contains("error")')
            status_ok()
            verify_variables()
            flag_controls()
            assert page.locator('#blockDesc').input_value() == desc
            assert desc in description(export())
            assert page.locator('#allowMultipleInstances').is_checked() == (not initial)
            assert flag(export()) == ['True' if initial else 'False']
            page.locator('#allowMultipleInstances').set_checked(initial)
            status_ok()
            assert flag(export()) == ['False' if initial else 'True']
            page.locator('#blockDesc').fill('')
            page.locator('#blockDesc').press('Tab')
            status_ok()
            assert '' in description(export())
            assert hashlib.sha256(path.read_bytes()).hexdigest() == original_hash
            print('PASS Chromium:',name,'description edited/cleared, XML, JSON, settings, role edits (Core/NTP), original immutable',flush=True)

        open_ubi(original('FLProg_Network_MQTT_Core.ubi'))
        verify_variables(); flag_controls()
        assert page.locator('#blockDesc').is_editable()
        role('CON','parameter','false')
        assert export()
        print('PASS Chromium: Basic visible variables and unchanged role edit path',flush=True)

        # Existing linked project fixture, not one of the excluded WebUI / GyverNTC samples.
        linked = root/'examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubl'
        open_ubi(linked)
        assert page.locator('#tabPackage').is_visible()
        assert page.locator('#allowMultipleInstances').is_disabled()
        assert page.locator('#enableInput').is_disabled()
        assert not page.locator('#blockDesc').is_editable()
        print('PASS Chromium: linked Professional UBL retains package tab and disabled protected settings',flush=True)
        assert not errors, errors
    finally:
        browser.close()
