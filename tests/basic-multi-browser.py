"""Exercise legacy Basic generation in Chromium without the removed Basic UI."""
import os, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parents[1]
src=(r/'tests/semena-two-instances-reference.ino').read_text(encoding='utf-8')
scripts=['constants.js','parser.js','string-params.js','number-literals.js','ble-support.js','basic-instance.js','generator.js','conversion-safety.js','runtime-safety.js','compat.js','roundtrip.js']
with sync_playwright() as p:
 b=p.chromium.launch(headless=True,executable_path=os.environ.get('INO2UBI_BROWSER') or shutil.which('chromium'),args=['--no-sandbox','--disable-dev-shm-usage'])
 page=b.new_page(); errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<html><body></body></html>')
 for script in scripts:page.add_script_tag(content=(r/script).read_text(encoding='utf-8'))
 results=page.evaluate('''src => {
  const s=parseArduinoCode(src);
  return [false,true].map(singleInstance=>{
   const xml=createUbiXmlSixx('Semena','',s.variables,s.functions,s.global_includes,s.defines,s.extra_declarations,s.static_declarations,extractFunctionBody(src,'setup'),extractFunctionBody(src,'loop'),false,{singleInstance,targetBoard:'esp32'});
   return {xml,integrity:ino2ubiCompat.inspectGeneratedXml(xml)};
  });
 }''',src)
 xml,single_xml=[x['xml'] for x in results]
 assert all(x['integrity']['valid'] for x in results),results
 assert 'static Preferences prefs;' in xml
 assert 'auto semenaSaveSet' in xml
 assert 'auto semenaUpdateProgress' in xml
 assert 'CodeUserBlockFunction"' not in xml
 assert 'sixx.name="notCanManyUse" sixx.type="True"' in single_xml
 assert 'CodeUserBlockFunction"' in single_xml
 assert not errors,errors
 print('PASS legacy Basic generator in Chromium: 15-function fixture, both instance modes, SIXX integrity')
 b.close()
