"""Current Professional UI export and rejection of unsupported BLE."""
import re, os, shutil
from pathlib import Path
from xml.etree import ElementTree as ET
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path=os.environ.get('INO2UBI_BROWSER') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(accept_downloads=True)
 exceptions=[];downloads=[]
 page.on('pageerror',lambda e:exceptions.append(str(e)))
 page.on('download',lambda d:downloads.append(d))
 html=(r/'index.html').read_text(encoding='utf-8')
 files=re.findall(r'<script\s+src="([^"?]+)(?:\?[^\"]*)?"',html)
 page.set_content(html[:re.search(r'<script\b',html).start()]+'</body></html>')
 for f in files:page.add_script_tag(content=(r/f).read_text(encoding='utf-8'))
 page.wait_for_function('!document.getElementById("btnParse").disabled')
 sample='''bool inReady = false; // in
bool outReady = false; // out
unsigned long HoldTimeMs = 60000UL; // par
int value = 1; // variable
int helper(int x){ return x+value; }
void setup(){ value = 2; }
void loop(){ outReady = inReady && helper(value)>0; }'''
 for multiple in [False,True]:
  page.fill('#codeInput',sample);page.click('#btnParse')
  page.locator('#allowMultipleInstances').set_checked(multiple)
  with page.expect_download(timeout=15000) as dl:page.click('#btnGenerate')
  xml=Path(dl.value.path()).read_bytes().decode('utf-16');tree=ET.fromstring(xml)
  assert dl.value.suggested_filename.endswith('.ubi')
  assert 'UserCodeMultiBlockBlockInstance' in xml and 'helper_' in xml
  assert 'UserCodeMultiBlockUseInCodeUUIDTag' in xml
  ids=[n.get('sixx.id') for n in tree.iter() if n.get('sixx.id') is not None]
  refs=[n.get('sixx.idref') for n in tree.iter() if n.get('sixx.idref') is not None]
  assert len(ids)==len(set(ids)) and set(refs)<=set(ids)
  assert [n.get('sixx.type') for n in tree.iter() if n.get('sixx.name')=='isUseItOnce']==['False' if multiple else 'True']
 ble=(r/'tests/ble_presence_reference.ino').read_text(encoding='utf-8')
 page.fill('#codeInput',ble);page.click('#btnParse');page.locator('#allowMultipleInstances').set_checked(True)
 errors=page.evaluate('''src=>ino2ubiCompat.validateConverterInput(src,parseArduinoCode(src),false,true).errors''',ble)
 assert any('[BLE-SINGLE-INSTANCE]' in e for e in errors),errors
 before=len(downloads);page.click('#btnGenerate');page.wait_for_timeout(300)
 assert len(downloads)==before,'Unsupported BLE was exported'
 assert not exceptions,exceptions
 print('PASS Professional browser export, SIXX integrity, both instance modes, explicit BLE refusal')
 b.close()
