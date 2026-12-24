'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {openApp} = require('./lib/ui');
const {root} = require('./lib/load');

(async () => {
  const ui = await openApp(), {$, win} = ui;
  const editor = win.ino2ubiEditorUI, input = $('codeInput');
  const source = [
    'const char* page = R"raw(', 'void fake() { ICONS[e]; }', ')raw";',
    '// void fake2() { }', 'void setup() {}', 'void helper() {', '  if (true) {', '    delay(1);', '  }', '}',
    'void loop() {', '  helper();', '  bool eq = "a" == "a";', '}', ''
  ].join('\n');
  try {
    ui.code = source; editor.refresh(true);
    const functions = [...$('editorFunction').options].slice(1).map(o => o.textContent);
    assert.equal(functions.length, 3, functions.join('\n'));
    assert.ok(functions.some(name => name.includes('helper()')));
    assert.ok(!functions.some(name => name.includes('fake')));
    const helper = [...$('editorFunction').options].find(o => o.textContent.includes('helper()'));
    $('editorFunction').value = helper.value;
    $('editorFunction').dispatchEvent(new win.Event('change'));
    assert.equal(input.selectionStart, source.indexOf('void helper'));
    assert.match($('editorLocation').textContent, /функция 6–10/);
    assert.deepEqual([...$('editorLines').querySelectorAll('.boundary')].map(n => n.textContent), ['6','10']);
    const bracket = source.indexOf('{', source.indexOf('if (true)'));
    editor.reveal(bracket);
    assert.equal($('editorHighlights').querySelectorAll('.editor-bracket-highlight').length, 2);
    editor.reveal(source.indexOf('{ ICONS'));
    assert.equal($('editorHighlights').querySelectorAll('.editor-bracket-highlight').length, 0);
    editor.reveal(source.indexOf('void helper'));
    $('editorFold').click();
    assert.equal(input.hidden,true);
    assert.equal($('editorFolded').hidden,false);
    assert.match($('editorFolded').textContent,/тело функции свёрнуто/);
    assert.equal(input.value,source);
    $('editorFold').click();
    assert.equal(input.hidden,false);
    assert.equal(input.value,source);
    ui.parse();
    const row = [...$('esp32Diagnostics').querySelectorAll('.diagnostic-item')].find(r=>r.textContent.includes('PLATFORM-CSTRING-COMPARISON'));
    assert.ok(row,ui.diagnostics());
    row.querySelector('.diagnostic-line').click();
    assert.equal(input.value.slice(input.selectionStart,input.selectionEnd),'"a" == "a"');
    row.querySelector('.diagnostic-fix').click();
    assert.ok($('quickFixChanges').querySelector('.diff-old').textContent.includes('"a" == "a"') || $('quickFixChanges').textContent.includes('"a" == "a"'));
    assert.match($('quickFixChanges').textContent,/strcmp\("a", "a"\) == 0/);
    assert.equal(input.value,source);
    $('cancelQuickFix').click();
    const broken=source.replace('delay(1);','delay(1)');
    ui.code=broken; editor.refresh(true);
    assert.ok([...$('editorFunction').options].some(o=>o.textContent.includes('helper()')),'balanced function navigation with syntax error');
    ui.parse();
    const semi=[...$('esp32Diagnostics').querySelectorAll('.diagnostic-item')].find(r=>r.textContent.includes('CPP-MISSING-SEMICOLON'));
    assert.ok(semi,ui.diagnostics());
    editor.reveal(broken.indexOf('void helper')); $('editorFold').click();
    semi.querySelector('.diagnostic-line').click();
    assert.equal(input.hidden,false);
    assert.equal(input.selectionStart,input.selectionEnd);
    assert.equal(input.value,broken);
    const net='#include <ESP8266WiFi.h>\nvoid setup() { WiFi.mode(WIFI_STA); }\nvoid loop() {}';
    ui.code=net; ui.parse();
    $('coreVersion').value='2.0.17'; $('coreVersion').dispatchEvent(new win.Event('change'));
    $('btnAdaptCode').click();
    assert.equal($('adaptationPreview').hidden,false);
    assert.equal($('adaptationChanges').querySelector('.diff-old').textContent,'ESP8266WiFi.h');
    $('adaptationChanges').querySelector('button').click();
    assert.equal($('adaptationPreview').hidden,true);
    assert.equal(input.value.slice(input.selectionStart,input.selectionEnd),'ESP8266WiFi.h');
    assert.equal(input.value,net);
    const bytes=fs.readFileSync(path.join(root,'examples/stage18.8/Stage188_MQTT.ubl'));
    Object.defineProperty($('fileUbi'),'files',{configurable:true,value:[{name:'Stage188_MQTT.ubl',arrayBuffer:async()=>Uint8Array.from(bytes).buffer}]});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<100&&$('ubiPicker').hidden;i++) await new Promise(r=>setTimeout(r,10));
    assert.equal($('ubiPicker').hidden,false,ui.status().text);
    $('btnImportUbi').click();
    assert.equal(input.hidden,false);
    const imported=input.value;
    assert.ok(imported.length>0);
    const saved=JSON.parse(await ui.readText(ui.saveProject()));
    assert.equal(saved.package.reverseImport.files.length,78);
    assert.equal(saved.package.reverseImport.links.length,2);
    assert.ok(ui.generate(),ui.status().text);
    console.log('PASS editor navigation, exact fix ranges, raw/comment guards, fold/unfold, syntax errors, adaptation preview, native package');
  } finally {ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
