"""Targeted stage 31.3.1 round trip through the actual Chromium editor."""
import os
import re
import shutil
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
stage31 = Path(sys.argv[1])
output = Path(sys.argv[2])
output.mkdir(parents=True, exist_ok=True)
chrome = Path(r'C:\Program Files\Google\Chrome\Application\chrome.exe')
executable = os.environ.get('INO2UBI_BROWSER') or shutil.which('chromium') or (str(chrome) if chrome.exists() else None)
html = (root / 'index.html').read_text(encoding='utf-8')
marker = 'INO2UBI_RECONSTRUCTION_INCOMPLETE'


def open_editor(browser):
    page = browser.new_page(accept_downloads=True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_content(html[:re.search(r'<script\b', html).start()] + '</body></html>')
    page.add_style_tag(content=(root / 'style.css').read_text(encoding='utf-8'))
    for src in re.findall(r'<script\s+src="([^"?]+)', html):
        page.add_script_tag(content=(root / src).read_text(encoding='utf-8'))
    page.wait_for_function('window.ino2ubiSyntax.initialize()')
    return page, errors


def reconstruct(page, path):
    page.locator('#fileUbi').set_input_files(path)
    page.wait_for_function('!document.querySelector("#ubiPicker").hidden || document.querySelector("#codeInput").value.includes("void loop") || document.querySelector("#status").classList.contains("error")')
    if page.locator('#ubiPicker').is_visible():
        page.locator('#btnImportUbi').click()
    page.locator('#btnCodeReconstruction').click()
    return page.locator('#codeInput').input_value()


def import_ino(page, path):
    page.locator('#btnClear').click()
    page.locator('#fileIno').set_input_files(path)
    page.wait_for_function('document.querySelector("#codeInput").value.includes("void loop")')
    page.locator('#allowMultipleInstances').uncheck()
    page.locator('#btnParse').click()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(headless=True, executable_path=executable, args=['--no-sandbox'])
    try:
        cases = [
            (root / 'examples/BLE_MAC_Presence.ubi', ['#include <Arduino.h>', '#include <BLEDevice.h>',
                '#include <BLEScan.h>', '#include <BLEAdvertisedDevice.h>', 'String ubi_local_86_1',
                'String ubi_local_86_2', 'int ubi_local_86_3', 'class MacAdrAdvertisedCallbacks',
                'MacAdrAdvertisedCallbacks macAdrCallbacks;', 'void macAdrScanComplete', 'void setup()', 'void loop()']),
            (stage31 / 'BLE_Presence.ubi', ['#include <BLEDevice.h>', 'class ', 'void setup()', 'void loop()']),
            (root / 'examples/stage17/MatrixIsolation.ubi', ['#include <Arduino.h>', 'void setup()', 'void loop()']),
            (root / 'tests/user-samples/GyverNTC_(Code_-_Basic).ubi', ['#include <GyverNTC.h>', 'void setup()', 'void loop()']),
        ]
        for path, expected in cases:
            page, errors = open_editor(browser)
            source = reconstruct(page, path)
            assert marker not in source, source
            positions = [source.index(text) for text in expected]
            assert positions == sorted(positions), (path.name, positions)
            assert not page.locator('#status').evaluate('(e) => e.classList.contains("error")')
            file = output / (path.stem + '-reconstructed.ino')
            file.write_text(source, encoding='utf-8')
            page.screenshot(path=str(output / (path.stem + '-reconstructed.png')))
            import_ino(page, file)
            assert 'Ошибок: 0' in page.locator('#status').inner_text(), page.locator('#status').inner_text()
            with page.expect_download(timeout=15000) as download:
                page.locator('#btnGenerate').click()
            exported = output / (path.stem + '-reexport.ubi')
            download.value.save_as(exported)
            assert exported.stat().st_size > 0
            page.locator('#btnClear').click()
            reopened = reconstruct(page, exported)
            assert marker not in reopened, reopened
            assert 'void setup()' in reopened and 'void loop()' in reopened
            assert not errors, errors
            print('PASS browser reconstruction, INO reimport, Professional UBI and reopen:', path.name, flush=True)
            page.close()

        page, errors = open_editor(browser)
        import_ino(page, stage31 / 'BLE_Presence.ino')
        assert 'Ошибок: 0' in page.locator('#status').inner_text()
        assert not errors, errors
        print('PASS original stage 31.3 INO import', flush=True)
        page.close()

        page, errors = open_editor(browser)
        source = reconstruct(page, root / 'examples/stage14_final_visibility.ubi')
        assert marker in source and 'условия' in source.lower(), source
        assert 'неполная' in page.locator('#codeCopyStatus').inner_text()
        partial = output / 'conditional-incomplete.ino'
        partial.write_text(source, encoding='utf-8')
        import_ino(page, partial)
        assert 'Реконструкция INO неполная' in page.locator('#esp32Diagnostics').inner_text()
        assert not errors, errors
        print('PASS conditional reconstruction: explicit reason and standalone import diagnostic', flush=True)
        page.close()
    finally:
        browser.close()
