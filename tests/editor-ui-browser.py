from pathlib import Path
import re
import os
import shutil
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
shots=os.environ.get('INO2UBI_SCREENSHOTS')
if shots: Path(shots).mkdir(parents=True,exist_ok=True)
executable=os.environ.get('INO2UBI_BROWSER') or shutil.which('chromium')
with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path=executable,args=['--no-sandbox'])
    ctx=browser.new_context(viewport={'width':1720,'height':1040},offline=True)
    page=ctx.new_page(); errors=[]; remote=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda r:remote.append(r.url) if r.url.startswith(('http:','https:','ws:','wss:')) else None)
    ctx.route('http**/*',lambda route:route.abort())
    # Exercise exact local HTML, CSS and scripts without network access.
    # This test intentionally does not assert file:// resource loading.
    html=(root/'index.html').read_text(encoding="utf-8")
    scripts=re.findall(r'<script\s+src="([^"?]+)(?:\?[^\"]*)?"\s*></script>',html)
    html=re.sub(r'<script\s+src="[^"]+"\s*></script>','',html)
    html=re.sub(r'<link\s+[^>]+>','',html)
    page.set_content(html)
    page.add_style_tag(content=(root/'style.css').read_text(encoding="utf-8"))
    for f in scripts:page.add_script_tag(content=(root/f).read_text(encoding="utf-8"))
    page.wait_for_function('!document.getElementById("btnParse").disabled')
    code='const char* raw = R"raw(void fake() { ICONS[e]; })raw";\nvoid setup() {}\nvoid helper() {\n  if (true) {\n    delay(1);\n  }\n}\nvoid loop() {\n  helper();\n  bool same = "a" == "a";\n}\n'
    page.locator('#codeInput').fill(code);page.locator('#btnParse').click()
    page.wait_for_function('document.getElementById("editorFunction").options.length===4')
    page.locator('#editorFunction').select_option(label='3: helper()')
    assert page.locator('#editorLocation').inner_text().find('3–7')>=0
    page.evaluate("ino2ubiEditorUI.reveal(document.getElementById('codeInput').value.indexOf('{',document.getElementById('codeInput').value.indexOf('if (true)')))")
    assert page.locator('.editor-bracket-highlight').count()==2
    page.locator('#editorFold').click();assert page.locator('#editorFolded').is_visible()
    assert page.locator('#codeInput').input_value()==code
    page.locator('#editorFold').click();assert page.locator('#codeInput').is_visible()
    row=page.locator('.diagnostic-item').filter(has_text='PLATFORM-CSTRING-COMPARISON')
    row.locator('.diagnostic-line').click()
    sel=page.locator('#codeInput').evaluate('(el)=>el.value.slice(el.selectionStart,el.selectionEnd)')
    assert sel=='"a" == "a"',sel
    if shots: page.screenshot(path=str(Path(shots)/'ino2ubi-stage18.8.3-editor.png'),animations='disabled')
    row.locator('.diagnostic-fix').click()
    assert 'strcmp("a", "a") == 0' in page.locator('#quickFixChanges').inner_text()
    assert page.locator('.diff-new').count()>=1
    page.locator('#applyQuickFix').click();assert 'strcmp' in page.locator('#codeInput').input_value()
    page.locator('#undoQuickFix').click();assert page.locator('#codeInput').input_value()==code
    page.locator('#fileUbi').set_input_files(root/'examples/stage18.8/Stage188_MQTT.ubl')
    page.locator('#ubiPicker').wait_for(state='visible');page.locator('#btnImportUbi').click()
    page.wait_for_function('document.getElementById("coreVersion").value==="3.1.2"')
    page.locator('[data-tab="package"]').click()
    page.locator('button[aria-label="Открыть блок MQTT_ESP_Main_6_8"]').click()
    main=page.locator('#codeInput').input_value()
    assert 'willTopic' in main
    page.locator('#btnCheckEsp32').click()
    mqtt=page.locator('.diagnostic-item').filter(has_text='PLATFORM-CSTRING-COMPARISON')
    assert mqtt.count()==2
    mqtt.first.locator('.diagnostic-line').click()
    assert page.locator('#codeInput').evaluate('(el)=>el.value.slice(el.selectionStart,el.selectionEnd)')=='willTopic == "default"'
    assert page.locator('#codeInput').input_value()==main
    page.locator('#coreVersion').select_option('2.0.17')
    page.locator('#btnAdaptCode').wait_for(state='visible')
    buttons=page.evaluate('''() => {const a=document.getElementById('btnAdaptCode').getBoundingClientRect(),p=document.querySelector('.code-adapt-actions').getBoundingClientRect(),c=document.getElementById('btnCheckEsp32').getBoundingClientRect();return {a:a.toJSON(),p:p.toJSON(),c:c.toJSON()}}''')
    assert abs(buttons['a']['right']-buttons['p']['right'])<=2,buttons
    assert buttons['a']['top']>=buttons['c']['bottom']-1,buttons
    assert page.evaluate("getComputedStyle(document.getElementById('btnAdaptCode'),'::before').maskImage")!='none'
    page.evaluate('window.scrollTo(0,0)')
    if shots: page.screenshot(path=str(Path(shots)/'ino2ubi-stage18.8.3-toolbar.png'),animations='disabled')
    page.set_viewport_size({'width':760,'height':900});assert page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'),page.evaluate('document.documentElement.scrollWidth')
    assert not errors, errors
    assert not remote, remote
    print('PASS Chromium offline local source injection: toolbar right alignment, icons, narrow viewport, brackets, fold, exact selection, Quick Fix/undo, MQTT import')
    print('Browser version:',browser.version)
    browser.close()
