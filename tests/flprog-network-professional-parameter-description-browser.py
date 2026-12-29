"""29.2.8.4: exercise parameter description editing in the visible UI in real Chromium, not hidden DOM rows.
Run with path to unpacked original Блоки_FLProg.zip and optional path to edited MQTT_Core_Pro.ubi; requires playwright + Chromium.
"""
import os
import re
from pathlib import Path
import shutil
import sys
import tempfile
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
        def export():
            with page.expect_download(timeout=20000) as download:
                page.locator('#btnGenerate').click()
            status_ok()
            return Path(download.value.path()).read_bytes()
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

        def parameter(data, name):
            tree = ET.fromstring(data.decode('utf-16'))
            def field(node, key):
                return next(x for x in node if x.attrib.get('sixx.name') == key)
            matches = [node for node in tree.iter() if node.attrib.get('sixx.type') == 'UserCodeMultiBlockStandartParametr' and field(node, 'name').text == name]
            assert len(matches) == 1, (name, len(matches))
            node = matches[0]
            desc = field(node, 'description')
            return (field(desc, 'string').text or '') if desc.attrib.get('sixx.type') == 'Text' else (desc.text or '')
        def edit_parameter(name, desc, previous=None):
            page.locator(f'#varBody tr[data-key="{name}"] button').click()
            assert page.locator('#modalEdit').is_visible(), page.locator('#parameterCandidatesStatus').inner_text() if page.locator('#parameterCandidatesStatus').count() else ''
            if previous is not None:
                assert page.locator('#parameterDescription').input_value() == previous
            page.locator('#parameterDescription').fill(desc)
            page.locator('#modalSave').click()
            assert not page.locator('#modalEdit').is_visible(), page.locator('#modalEditBody').inner_text()
            status_ok()
        desc = 'Подключение к брокеру.\nОписание: <тест> & "да".'
        path = original('FLProg_Network_MQTT_Core_Professional.ubi')
        original_bytes = path.read_bytes()
        open_ubi(path)
        verify_variables()
        role('CON','parameter',check_auto=True)
        edit_parameter('CON',desc)
        data = export()
        assert parameter(data,'CON') == desc
        print('PASS created parameter description XML',flush=True)
        with page.expect_download() as download:
            page.locator('#btnSaveProject').click()
        saved = Path(download.value.path()).read_bytes()
        page.locator('#btnClear').click()
        page.locator('[data-tab="package"]').click()
        page.locator('#fileIno').set_input_files({'name':'saved.i2u.json','mimeType':'application/json','buffer':saved})
        page.wait_for_function('document.getElementById("status").textContent.startsWith("Открыт пакет") || document.getElementById("status").classList.contains("error")')
        status_ok(); verify_variables()
        assert parameter(export(),'CON') == desc
        edit_parameter('CON',desc+'\nДополнение',previous=desc)
        assert parameter(export(),'CON') == desc+'\nДополнение'
        role('CON','input')
        assert export()
        print('PASS JSON and reverse role after description',flush=True)
        with tempfile.TemporaryDirectory() as td:
            generated = Path(td)/'reopened.ubi'; generated.write_bytes(data)
            open_ubi(generated); verify_variables()
            edit_parameter('CON','Повторное редактирование',previous=desc)
            assert parameter(export(),'CON') == 'Повторное редактирование'
            edit_parameter('CON','',previous='Повторное редактирование')
            assert parameter(export(),'CON') == ''
        print('PASS reopened UBI and clear',flush=True)
        if len(sys.argv)>2:
            user_file = Path(sys.argv[2]); before = user_file.read_bytes()
            open_ubi(user_file); verify_variables()
            block_desc = page.locator('#blockDesc').input_value()
            edit_parameter('CON',desc)
            edit_parameter('NET_KIND','2 — Wi-Fi')
            changed = export()
            assert parameter(changed,'CON') == desc
            assert parameter(changed,'NET_KIND') == '2 — Wi-Fi'
            assert block_desc in description(changed)
            assert user_file.read_bytes() == before
            print('PASS user MQTT_Core_Pro.ubi and original unchanged',flush=True)
        assert path.read_bytes() == original_bytes
        open_ubi(original('FLProg_NTP_LocalTime_Professional.ubi'))
        verify_variables(); role('PERIOD_S','parameter','3600')
        edit_parameter('PERIOD_S','Период: 3600 секунд')
        assert parameter(export(),'PERIOD_S') == 'Период: 3600 секунд'
        print('PASS NTP Professional',flush=True)
        open_ubi(original('FLProg_Network_MQTT_Core.ubi'))
        verify_variables(); role('CON','parameter','false')
        edit_parameter('CON',desc)
        assert parameter(export(),'CON') == desc
        print('PASS Basic',flush=True)
        assert not errors, errors
    finally:
        browser.close()
