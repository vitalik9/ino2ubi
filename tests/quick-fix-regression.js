'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');
const { root } = require('./lib/load');

const sketch = (body, prefix = '') => prefix + 'void setup() {}\nvoid loop() {\n' + body + '\n}\n';
const readProject = async ui => JSON.parse(await ui.readText(ui.saveProject()));
const fixButton = (ui, code) => [...ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-item')]
  .find(item => item.querySelector('.diagnostic-message').textContent.startsWith('[' + code + ']'))
  ?.querySelector('.diagnostic-fix');
const batchButton = ui => ui.$('esp32Diagnostics').querySelector(':scope > .diagnostic-fix');

function enter(ui, source, core = '2.0.17') {
  ui.$('btnClear').click();
  ui.code = source;
  ui.$('coreVersion').value = core;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
  ui.parse();
}

function preview(ui, button) {
  assert.ok(button, ui.diagnostics());
  const source = ui.$('codeInput').value;
  button.click();
  assert.equal(ui.$('quickFixPreview').hidden, false, ui.status().text);
  assert.equal(ui.$('codeInput').value, source);
  return ui.$('quickFixChanges').textContent;
}

function apply(ui) {
  ui.$('applyQuickFix').click();
  assert.equal(ui.$('quickFixPreview').hidden, true, ui.$('quickFixStatus').textContent);
  assert.equal(ui.$('undoQuickFix').hidden, false);
}

async function syntaxAndPersistence(ui) {
  const prefix = [
    'bool Request = false; // in: Запрос',
    'bool Running = false; // out: Выход',
    'int Limit = 6; // par: Предел | description: Значение',
    ''
  ].join('\n');
  const literals = [
    'const char* Text = "ICONS[e]; WiFi.h";',
    'const char* Raw = R"doc(unchanged',
    '#include <ESP8266WiFi.h>',
    'ICONS[e];',
    ')doc";',
    ''
  ].join('\n');
  const before = sketch('  Serial.println(F("строка")); // сохранить ;\n  Running = Request && Limit > 0;', prefix)
    .replace('void setup() {}', 'void setup() {\n' + literals + '}');
  enter(ui, before);
  ui.setBlockName('QuickTest');
  ui.$('blockDesc').value = 'Пользовательское описание';
  ui.setMultiple(true);
  ui.setEn(true);
  const broken = before.replace(')); // сохранить', ')) // сохранить');
  ui.code = broken;
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input'));
  ui.parse();
  const jump = ui.$('esp32Diagnostics').querySelector('.diagnostic-line');
  jump.click();
  assert.equal(ui.$('codeInput').selectionStart, broken.indexOf(' // сохранить'));
  const changes = preview(ui, fixButton(ui, 'CPP-MISSING-SEMICOLON'));
  assert.match(changes, /\+ .*Serial\.println\(F\("строка"\)\); \/\/ сохранить/);
  ui.$('cancelQuickFix').click();
  assert.equal(ui.$('codeInput').value, broken);
  preview(ui, fixButton(ui, 'CPP-MISSING-SEMICOLON'));
  apply(ui);
  assert.equal(ui.$('codeInput').value, before);
  assert.equal(fixButton(ui, 'CPP-MISSING-SEMICOLON'), undefined);
  const project = await readProject(ui);
  assert.equal(project.parsed.variables.Request.role, 'input');
  assert.equal(project.parsed.variables.Running.role, 'output');
  assert.equal(project.parsed.variables.Limit.description, 'Значение');
  assert.equal(project.parsed.variables.Limit.default, '6');
  assert.equal(project.settings.blockName, 'QuickTest');
  assert.equal(project.settings.blockDescription, 'Пользовательское описание');
  assert.equal(project.settings.enableInput, true);
  assert.equal(project.settings.allowMultipleInstances, true);
  ui.$('undoQuickFix').click();
  assert.equal(ui.$('codeInput').value, broken);
  assert.ok(fixButton(ui, 'CPP-MISSING-SEMICOLON'));
  assert.equal(ui.$('coreVersion').value, '2.0.17');
  await ui.openProjectFile('fixed.i2u.json', JSON.stringify(project));
  assert.equal(ui.$('codeInput').value, before);
  assert.ok(ui.generate(), ui.status().text);
}

function platformAndDependencies(ui) {
  const source = [
    '#include /* comment */ <ESP8266WiFi.h>',
    '#include <ESP8266WebServer.h>',
    'ESP8266WebServer web(80);',
    'const char* note = R"x(ESP8266WiFi.h ESP8266WebServer)x";',
    'void setup() { WiFi.mode(WIFI_STA); web.begin(); }',
    'void loop() { web.handleClient(); }',
    ''
  ].join('\n');
  enter(ui, source);
  assert.match(preview(ui, batchButton(ui)), /WiFi\.h[\s\S]*WebServer/);
  apply(ui);
  assert.match(ui.$('codeInput').value, /#include \/\* comment \*\/ <WiFi\.h>\n#include <WebServer\.h>\nWebServer web/);
  assert.match(ui.$('codeInput').value, /R"x\(ESP8266WiFi\.h ESP8266WebServer\)x"/);
  assert.equal(ui.$('coreVersion').value, '2.0.17');
  ui.$('undoQuickFix').click();
  assert.equal(ui.$('codeInput').value, source);
  preview(ui, fixButton(ui, 'PLATFORM-LIBRARY'));
  ui.code = source + '// changed after preview\n';
  ui.$('applyQuickFix').click();
  assert.match(ui.$('quickFixStatus').textContent, /изменились/);
  assert.equal(ui.$('codeInput').value, source + '// changed after preview\n');
  ui.$('cancelQuickFix').click();

  const back = source.replace('ESP8266WiFi.h>', 'WiFi.h>').replace('ESP8266WebServer.h>', 'WebServer.h>').replace('ESP8266WebServer web', 'WebServer web');
  enter(ui, back, '3.1.2');
  preview(ui, batchButton(ui));
  apply(ui);
  assert.equal(ui.$('codeInput').value, source);

  enter(ui, sketch('  LittleFS.begin();\n  timerBegin(1, 80);'));
  assert.match(preview(ui, fixButton(ui, 'PLATFORM-MISSING-DEPENDENCY')), /#include <LittleFS\.h>/);
  apply(ui);
  assert.match(ui.diagnostics(), /PLATFORM-API[\s\S]*Строка 5/);
  assert.doesNotMatch(ui.diagnostics(), /MISSING-DEPENDENCY/);
  assert.equal((ui.$('codeInput').value.match(/#include <LittleFS\.h>/g) || []).length, 1);

  enter(ui, sketch('  EEPROM.begin(16);\n  LittleFS.begin();'));
  assert.equal(ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-fix').length, 2);
  assert.equal(batchButton(ui), null, 'two inserts at the same offset are not batched');
  preview(ui, fixButton(ui, 'PLATFORM-MISSING-DEPENDENCY'));
  apply(ui);
  assert.ok(fixButton(ui, 'PLATFORM-MISSING-DEPENDENCY'), ui.diagnostics());
  assert.equal(batchButton(ui), null);

  for (const item of [
    sketch('  EEPROM.begin(16);', '#include <flprogInternalEEPROM.h>\n'),
    sketch('  EEPROM.begin(16);', '#include "user_storage.h"\n'),
    sketch('  EEPROM.begin(16);', '#include <EEPROM.h>\n'),
    sketch('  LittleFS.begin();', 'LocalStorage LittleFS;\n'),
    sketch('  #ifdef CONFIG\n  LittleFS.begin();\n  #endif\n'),
    sketch('  WiFi.onStationModeGotIP(handler);', '#include <ESP8266WiFi.h>\n'),
    sketch('  client.connect();', '#include <ESP8266HTTPClient.h>\n'),
    sketch('  Serial.println("a") // parser recovery must not add ; after }'),
    sketch('  consume(ICONS[e]);', 'int ICONS[e];\n')
  ]) {
    enter(ui, item);
    assert.equal(ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-fix').length, 0, ui.diagnostics());
  }
  assert.match(ui.diagnostics(), /ICONS\[e\]/);
}

async function nativePackage(ui) {
  const filename = process.env.INO2UBI_MQTT_UBL || path.join(root, '..', 'FLProg_reference', 'Reverse', 'MQTT.ubl');
  const bytes = fs.readFileSync(filename);
  const input = ui.$('fileUbi');
  Object.defineProperty(input, 'files', { configurable: true, value: [
    { name: 'MQTT.ubl', arrayBuffer: async () => Uint8Array.from(bytes).buffer }
  ] });
  input.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 100 && ui.$('ubiPicker').hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.$('ubiPicker').hidden, false);
  ui.$('btnImportUbi').click();
  const before = await readProject(ui);
  const code = ui.$('codeInput').value.replace('packetId, rTrig);', 'packetId, rTrig) // export\nint local = 0;');
  ui.code = code;
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input'));
  ui.parse();
  preview(ui, fixButton(ui, 'CPP-MISSING-SEMICOLON'));
  apply(ui);
  assert.match(ui.$('codeInput').value, /rTrig\); \/\/ export/);
  const after = await readProject(ui);
  assert.deepEqual(after.package.reverseImport, before.package.reverseImport);
  assert.equal(after.package.reverseImport.links.length, 2);
  assert.equal(after.package.reverseImport.files.length, 78);
  const exported = ui.generate();
  assert.equal(exported?.name, 'MQTT.ubl', ui.status().text);
  const result = ui.win.ino2ubiReverseParser.parse(await ui.readBytes(exported));
  const original = ui.win.ino2ubiReverseParser.parse(bytes);
  assert.equal(result.relatedDefinitions.length, 10);
  assert.equal(result.blocks.length, 3);
  assert.equal(result.dependencies.length, 2);
  assert.match(result.blocks[0].code.loop.text, /rTrig\); \/\/ export/);
  for (const file of before.package.reverseImport.files)
    assert.equal(result.graph.nodes[file.key].text, original.graph.nodes[file.key].text, file.path);
}

(async () => {
  const ui = await openApp();
  try {
    await syntaxAndPersistence(ui);
    platformAndDependencies(ui);
    await nativePackage(ui);
    console.log('PASS Quick Fix preview, independent batch, recheck, undo, persistence, lexical safety and native MQTT');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
