'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');
const { root } = require('./lib/load');

function begin(ui, text, version = '2.0.17') {
  ui.$('btnClear').click();
  ui.code = text;
  ui.$('coreVersion').value = version;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
  ui.parse();
}

function findings(ui) {
  return [...ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-item')].filter(row =>
    row.querySelector('.diagnostic-message').textContent.startsWith('[PLATFORM-CSTRING-COMPARISON]'));
}

function fix(ui, row = findings(ui)[0]) {
  const button = row?.querySelector('.diagnostic-fix');
  assert.ok(button, ui.diagnostics());
  const before = ui.$('codeInput').value;
  button.click();
  assert.equal(ui.$('codeInput').value, before, 'preview must not mutate the code');
  assert.match(ui.$('quickFixChanges').textContent, /strcmp/);
  ui.$('applyQuickFix').click();
  assert.equal(ui.$('quickFixPreview').hidden, true, ui.$('quickFixStatus').textContent);
  assert.notEqual(ui.$('codeInput').value, before);
  return ui.$('codeInput').value;
}

async function regular(ui) {
  const body = '  bool a = "default" /* left */ == /* right */ "default";\n' +
    '  const char *note = R"tag("default" == "default"; ICONS[e];)tag";\n' +
    '  // "example" != "example"\n';
  const source = 'void setup() {}\nvoid loop() {\n' + body + '}\n';
  begin(ui, source);
  assert.equal(findings(ui).length, 1, ui.diagnostics());
  const row = findings(ui)[0];
  row.querySelector('.diagnostic-line').click();
  assert.equal(ui.$('codeInput').selectionStart, source.indexOf('\"default\"'));
  assert.equal(ui.$('codeInput').value.slice(ui.$('codeInput').selectionStart, ui.$('codeInput').selectionEnd),
    '\"default\" /* left */ == /* right */ \"default\"');
  const edited = fix(ui, row);
  assert.match(edited, /^#include <string\.h>\n/);
  assert.match(edited, /\(::strcmp\("default" \/\* left \*\/ , \/\* right \*\/ "default"\) == 0\)/);
  assert.match(edited, /R"tag\("default" == "default"; ICONS\[e\];\)tag"/);
  assert.match(edited, /\/\/ "example" != "example"/);
  assert.equal(findings(ui).length, 0);
  ui.$('undoQuickFix').click();
  assert.equal(ui.$('codeInput').value, source);
  assert.equal(findings(ui).length, 1);

  for (const [include, call] of [['#include <Arduino.h>', '::strcmp'], ['#include <string.h>', '::strcmp'],
    ['#include <cstring>', '::std::strcmp'], ['#include <flprogUtilites.h>', '::strcmp']]) {
    const test = include + '\nvoid setup() {}\nvoid loop() { const char data[8] = "default"; bool differs = data != "default"; }';
    begin(ui, test, '3.1.2');
    const changed = fix(ui);
    assert.match(changed, new RegExp(call + '\\(data, "default"\\) != 0'));
    assert.ok(changed.startsWith(include + '\n'));
    assert.equal((changed.match(/#include/g) || []).length, 1, changed);
  }

  begin(ui, '#include <Arduino.h>\nvoid setup() {}\nvoid loop() { const char* const p = "default"; bool same = p == "default"; }');
  assert.match(fix(ui), /strcmp\(p, "default"\) == 0/);
  begin(ui, 'void setup() {}\nvoid loop() { const char p[] = "default"; bool same = (p) == ("default"); }');
  assert.match(fix(ui), /strcmp\(\(p\), \("default"\)\) == 0/);
  const batch = '#include <string.h>\nvoid setup() {}\nvoid loop() { bool a = "a" == "a"; bool b = "b" != "c"; }';
  begin(ui, batch);
  ui.$('esp32Diagnostics').querySelector(':scope > .diagnostic-fix').click();
  ui.$('applyQuickFix').click();
  assert.match(ui.$('codeInput').value, /strcmp\("a", "a"\) == 0.*strcmp\("b", "c"\) != 0/);
  assert.equal(findings(ui).length, 0);
  ui.$('undoQuickFix').click();
  assert.equal(ui.$('codeInput').value, batch);
  for (const source of [
    'void f(const char* p) { if (p == "default") {} }',
    'void f() { char a[8] = "default"; if (a == "default") {} }',
    'void f() { const char a[] = "a", b[] = "b"; if (a == b) {} }',
    'void f() { constexpr bool same = "default" == "default"; }',
    'void f() { if constexpr ("default" == "default") {} }',
    'constexpr bool f() { return "default" == "default"; }',
    '#define strcmp other\nvoid f() { bool same = "default" == "default"; }',
    '#include "opaque.h"\nvoid f() { bool same = "default" == "default"; }',
    'void f() { bool same = "a\\0b" == "a"; }'
  ]) {
    begin(ui, source + '\nvoid setup() {}\nvoid loop() {}\n');
    assert.equal(findings(ui).length, 1, ui.diagnostics());
    assert.equal(findings(ui)[0].querySelector('.diagnostic-fix'), null, source);
  }
  for (const source of [
    'void f(String value) { if (value == "default") {} }',
    'String value = "default"; // par\nvoid f() { if (value == "default") {} }',
    'String value; // in\nvoid f() { if (value == "default") {} }',
    'const char name[] = "default"; void f() { String name; if (name != "other") {} }',
    'void f(const char* a, const char* b) { if (a != b) {} }',
    'void f(const char* a) { if ((const void*)a == (const void*)"default") {} }',
    'void f() { int n = 3; if (n != 5) {} }',
    'void f() { const char* text = R"x("a" == "a")x"; }',
    'void f() { const char* text = "\"a\" != \"b\""; /* "a"=="b" */ }'
  ]) {
    begin(ui, source + '\nvoid setup() {}\nvoid loop() {}\n');
    assert.equal(findings(ui).length, 0, ui.diagnostics());
  }
}

async function mqtt(ui) {
  const filename = path.join(root, 'examples', 'stage18.8', 'Stage188_MQTT.ubl');
  const bytes = fs.readFileSync(filename);
  const original = ui.win.ino2ubiReverseParser.parse(bytes);
  const serializer = ui.win.XMLSerializer.prototype;
  const serialize = serializer.serializeToString;
  // Unlike jsdom, Chromium retains the declaration on an imported XML document.
  serializer.serializeToString = function (node) {
    const xml = serialize.call(this, node);
    if (node.documentElement?.getAttribute('sixx.type') === 'BlocksLibraryGroup' && !/^<\?xml\s/.test(xml))
      return '<?xml version="1.0" encoding="UTF-16"?>' + xml;
    return xml;
  };
  try {
    await mqttWithBrowserSerializer(ui, bytes, original);
  } finally {
    serializer.serializeToString = serialize;
  }
}

async function mqttWithBrowserSerializer(ui, bytes, original) {
  Object.defineProperty(ui.$('fileUbi'), 'files', { value: [{ name: 'Stage188_MQTT.ubl', arrayBuffer: async () => Uint8Array.from(bytes).buffer }] });
  ui.$('fileUbi').dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 100 && ui.$('ubiPicker').hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.$('ubiPicker').hidden, false, ui.status().text);
  ui.$('ubiChoice').selectedIndex = 0;
  ui.$('btnImportUbi').click();
  assert.equal(ui.$('blockName').value, 'MQTT_ESP_Pub_6_8');
  assert.equal(ui.$('coreVersion').value, '3.1.2');
  for (const role of ['Main', 'Sub', 'Pub', 'Main']) {
    const name = 'MQTT_ESP_' + role + '_6_8';
    ui.win.document.querySelector('[aria-label="Открыть блок ' + name + '"]').click();
    assert.equal(ui.$('blockName').value, name);
    ui.$('btnCheckEsp32').click();
    assert.equal(ui.status().error, false, ui.diagnostics());
  }
  const source = ui.$('codeInput').value;
  ui.parse();
  const comparison = /willTopic == "default"/g;
  assert.equal((source.match(comparison) || []).length, 2);
  assert.equal(findings(ui).length, 2, ui.diagnostics());

  // The legacy parameter's lifetime and type do not apply to a local shadow.
  ui.code = source.replace('void loop() {', 'void loop() {\n  String willTopic = "local";\n' +
    '  bool local = willTopic == "default";\n  bool input = mqttServer == "default";');
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input'));
  ui.parse();
  assert.equal(findings(ui).length, 2, ui.diagnostics());
  ui.code = source;
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input'));
  ui.parse();
  ui.$('btnCheckEsp32').click();
  assert.equal(ui.status().error, false, ui.diagnostics());
  assert.equal(findings(ui).length, 2, ui.diagnostics());
  const changed = fix(ui, findings(ui)[0]);
  assert.match(changed, /strcmp\(willTopic, "default"\) == 0/);
  assert.match(changed, /willTopic == "default"/);
  assert.equal(findings(ui).length, 1, ui.diagnostics());
  assert.doesNotMatch(changed, /#include <string\.h>/);
  ui.$('undoQuickFix').click();
  assert.equal(ui.$('codeInput').value, source);
  assert.equal(findings(ui).length, 2, ui.diagnostics());
  ui.$('esp32Diagnostics').querySelector(':scope > .diagnostic-fix').click();
  assert.equal(ui.$('codeInput').value, source);
  ui.$('applyQuickFix').click();
  assert.equal(ui.$('quickFixPreview').hidden, true, ui.$('quickFixStatus').textContent);
  assert.equal(findings(ui).length, 0, ui.diagnostics());
  assert.equal((ui.$('codeInput').value.match(/strcmp\(willTopic, "default"\) == 0/g) || []).length, 2);
  const json = JSON.parse(await ui.readText(ui.saveProject()));
  const archive = json.package.reverseImport;
  assert.deepEqual(Buffer.from(archive.original, 'base64'), bytes);
  ui.$('status').textContent = '';
  await ui.openProjectFile('mqtt-strcmp.i2u.json', JSON.stringify(json));
  assert.match(ui.status().text, /Открыт пакет/);
  const output = ui.generate();
  assert.equal(output?.name, 'MQTT.ubl', ui.status().text);
  const exported = await ui.readBytes(output);
  assert.equal((Buffer.from(exported).toString('utf16le').match(/<\?xml\s/g) || []).length, 1);
  const parsed = ui.win.ino2ubiReverseParser.parse(exported);
  assert.equal(parsed.diagnostics.length, 0);
  assert.equal(parsed.blocks.length, 3);
  assert.equal(parsed.relatedDefinitions.length, 10);
  const links = result => Array.from(result.dependencies, link =>
    [result.graph.nodes[link.from].id, link.symbol, result.graph.nodes[link.target].id]);
  assert.deepEqual(links(parsed), links(original));
  assert.equal(parsed.dependencies.length, 2);
  assert.equal(archive.files.length, 78);
  assert.equal(parsed.blocks[2].code.functions.filter(fn => /strcmp\(willTopic, "default"\) == 0/.test(fn.body.text)).length, 2);
  const parameter = parsed.blocks[2].parameters.find(parameter => parameter.name === 'willTopic');
  assert.equal(parameter.dataType.type, 'StringDataType');
  assert.equal(parameter.pasteWithoutBrackets, false);
  assert.equal(parameter.defaultValue, 'default');
  for (const file of archive.files) {
    const id = original.graph.nodes[file.key].id;
    assert.equal(parsed.graph.nodes[parsed.graph.byId.get(id)].text, original.graph.nodes[file.key].text, file.path);
  }
}

(async () => {
  const ui = await openApp();
  try {
    await regular(ui);
    await mqtt(ui);
    console.log('PASS C-string comparisons, safe Quick Fix/undo, Arduino String and pointer guards, native MQTT dependencies and 78 attachments');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
