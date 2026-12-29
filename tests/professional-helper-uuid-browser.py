import os, shutil
"""Regression: FLProg Professional helper functions tagged per instance, parameter types preserved."""
import re
from pathlib import Path
from playwright.sync_api import sync_playwright
import xml.etree.ElementTree as ET
r=Path(__file__).resolve().parents[1]
src='''#include <Arduino.h>
#include <Preferences.h>
bool inEnable = false; // in
unsigned long outCounter = 0UL; // out
unsigned long StepValue = 1UL; // par: Step
unsigned long testCounter = 0UL; // variable
bool testCanIncrement() { return testCounter <= (0xFFFFFFFFUL - StepValue); }
void testIncrement() { if(testCanIncrement()) testCounter += StepValue; }
void testUpdateOutputs() { outCounter = testCounter; }
void setup() { testCounter = 0UL; }
void loop() { if(inEnable) { testIncrement(); testUpdateOutputs(); } }
'''
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path=os.environ.get("INO2UBI_BROWSER") or shutil.which("chromium"),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(accept_downloads=True)
 html=(r/'index.html').read_text(encoding="utf-8")
 html=html[:re.search(r'<script\b',html).start()]+'</body></html>'
 page.set_content(html)
 for script in re.findall(r'<script\s+src="([^"?]+)(?:\?[^\"]*)?"', (r/"index.html").read_text(encoding="utf-8")):
     page.add_script_tag(content=(r/script).read_text(encoding="utf-8"))
 page.wait_for_function('!document.getElementById("btnParse").disabled')

 external_src=src.replace('bool testCanIncrement()', 'Preferences testPrefs;\nbool testCanIncrement()')
 external_errors=page.evaluate('''src => ino2ubiCompat.validateConverterInput(src,parseArduinoCode(src),false,true).errors''',external_src)
 assert any('Preferences testPrefs;' in e for e in external_errors),external_errors
 page.fill('#codeInput',src)
 page.click('#btnParse')
 page.locator('#allowMultipleInstances').set_checked(True)
 with page.expect_download(timeout=14000) as dl:page.click('#btnGenerate')
 content=Path(dl.value.path()).read_bytes(); xml=content.decode('utf-16')
 ET.fromstring(xml)
 # One tag for each definition and call; testCanIncrement has internal cross-function call.
 for function in ('testCanIncrement','testIncrement','testUpdateOutputs'):
  assert xml.count(function+'_')>=2,(function,xml.count(function+'_'))
 assert xml.count('UserCodeMultiBlockUseInCodeUUIDTag')>=10
 assert 'unsigned long __ino2ubi_numeric_StepValue' in xml, 'Parameter snapshot changed unsigned long to int'
 assert 'auto __ino2ubi_numeric_StepValue' not in xml
 assert 'testCounter_' in xml
 print('PASS Professional helper function UUID, cross-calls, unsigned long parameter, XML parser')
 b.close()
