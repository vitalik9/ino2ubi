import os, shutil
"""Browser regression for UUID rewriting of native C++ method/member names."""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parents[1]
src='''#include <BluetoothSerial.h>
#include <WiFi.h>
int mode = 1; // variable
int channel = 1; // variable
int h = 2; // variable
int length = 3; // variable
int status = 4; // variable
int size = 5; // variable
bool outReady = false; // out
String msg = ""; // variable
struct Peer { int channel; };
Peer peer;
void setup(){WiFi.mode(WIFI_STA); peer.channel = channel; peerPtr->channel = channel; Config::status(); outReady = (msg.length() > 0 || WiFi.status() || msg.size());}
void loop(){channel++;}
'''
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path=os.environ.get("INO2UBI_BROWSER") or shutil.which("chromium"),args=['--no-sandbox','--disable-dev-shm-usage'])
    page=browser.new_page(accept_downloads=True)
    html=(r/'index.html').read_text(encoding="utf-8")
    html=html[:re.search(r'<script\b',html).start()]+'</body></html>'
    page.set_content(html)
    for script in re.findall(r'<script\s+src="([^"?]+)(?:\?[^\"]*)?"', (r/"index.html").read_text(encoding="utf-8")):
        page.add_script_tag(content=(r/script).read_text(encoding="utf-8"))
    page.wait_for_function('!document.getElementById("btnParse").disabled')

    external_src=src.replace('struct Peer { int channel; };\nPeer peer;', 'esp_now_peer_info_t peer;')
    external_errors=page.evaluate('''src => ino2ubiCompat.validateConverterInput(src,parseArduinoCode(src),false,true).errors''',external_src)
    assert any('esp_now_peer_info_t peer;' in e for e in external_errors),external_errors
    page.fill('#codeInput',src)
    page.click('#btnParse')
    page.locator('#allowMultipleInstances').set_checked(True)
    errors=page.evaluate('''() => window.ino2ubiCompat.validateConverterInput(document.querySelector('#codeInput').value,window.parseArduinoCode(document.querySelector('#codeInput').value),false,true).errors''')
    assert not errors, errors
    with page.expect_download(timeout=12000) as dl:page.click('#btnGenerate')
    xml=Path(dl.value.path()).read_bytes().decode('utf-16')

    for literal in ['WiFi.mode(', '.channel = ', '-&gt;channel = ', 'Config::status()', '.length()', 'WiFi.status()', '.size()', '#include &lt;BluetoothSerial.h&gt;']:
        assert literal in xml, f'Missing original library/member token {literal}'
    for corrupt in ['WiFi.mode_', 'peer.channel_', 'peerPtr-&gt;channel_', 'Config::status_', 'msg.length_', 'WiFi.status_', 'msg.size_']:
        assert corrupt not in xml, f'Corrupted library/member token {corrupt}'
    assert 'UserCodeMultiBlockUseInCodeUUIDTag' in xml
    assert 'channel_' in xml
    print('PASS professional UUID member/include regression: 15 checks')
    browser.close()
