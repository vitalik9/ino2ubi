'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');
const { root } = require('./lib/load');
const { normalizeIndependentIds } = require('./lib/native-graph');

const inputDir = path.join(root, 'examples', 'stage18.8.3.2');
const outputDir = path.join(root, 'examples', 'stage18.8.3.3');
const fixtureMode = process.argv.includes('--write-fixtures');
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setTimeout(resolve, 10));

function rows(ui, code, name) {
  return [...ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-item')].filter(row => {
    const message = row.querySelector('.diagnostic-message').textContent;
    return message.startsWith('[' + code + ']') && (!name || message.includes('«' + name + '»'));
  });
}

function parse(ui, source, core = '2.0.17') {
  ui.$('btnClear').click();
  ui.$('coreVersion').value = core;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
  ui.code = source;
  ui.parse();
}

function apply(ui, button, expected) {
  assert.ok(button, ui.diagnostics());
  button.click();
  assert.equal(ui.$('quickFixPreview').hidden, false, ui.status().text);
  assert.match(ui.$('quickFixChanges').textContent, expected);
  ui.$('applyQuickFix').click();
  assert.equal(ui.$('quickFixPreview').hidden, true, ui.$('quickFixStatus').textContent);
}

async function native(ui, file, core) {
  ui.$('btnClear').click();
  ui.$('coreVersion').value = core;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
  const bytes = fs.readFileSync(path.join(inputDir, file));
  const input = ui.$('fileUbi');
  Object.defineProperty(input, 'files', { configurable: true, value: [{ name: file,
    arrayBuffer: async () => Uint8Array.from(bytes).buffer }] });
  input.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 200 && ui.$('ubiPicker').hidden && ui.$('ubiImportInfo').hidden; i++) await tick();
  if (!ui.$('ubiPicker').hidden) ui.$('btnImportUbi').click();
  assert.equal(ui.$('ubiImportInfo').hidden, false, ui.status().text);
  return ui.win.ino2ubiReverseParser.parse(bytes);
}

function check(ui) {
  ui.$('btnCheckEsp32').click();
  assert.equal(ui.status().error, false, ui.diagnostics());
}

async function exportAndRead(ui, extension, filename) {
  const file = ui.generate();
  assert.ok(file, ui.diagnostics());
  assert.ok(file.name.endsWith(extension), file.name);
  const bytes = await ui.readBytes(file);
  if (fixtureMode && filename) fs.writeFileSync(path.join(outputDir, filename), bytes);
  const result = ui.win.ino2ubiReverseParser.parse(bytes);
  assert.deepEqual(plain(result.diagnostics), []);
  return result;
}

async function saveAndReopen(ui) {
  const json = await ui.readText(ui.saveProject());
  ui.$('btnClear').click();
  await ui.openProjectFile('cpp-warnings.i2u.json', json);
  assert.equal(ui.status().error, false, ui.status().text);
  return JSON.parse(json);
}

async function ordinary(ui) {
  const source = 'int counter;\nint side() { ++counter; return counter; }\n' +
    'void sent(uint8_t *mac_addr, uint8_t status) {}\nvoid setup() { int discarded = side(); }\n' +
    'void loop() { double conversion = side(); }\n';
  parse(ui, source);
  const discard = rows(ui, 'CPP-UNUSED-VARIABLE', 'discarded')[0];
  discard.querySelector('.diagnostic-line').click();
  const input = ui.$('codeInput');
  assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), 'discarded');
  assert.equal(rows(ui, 'CPP-UNUSED-PARAMETER').length, 2);
  const batch = ui.$('esp32Diagnostics').querySelector(':scope > .diagnostic-fix');
  batch.click();
  assert.equal(input.value, source);
  assert.match(ui.$('quickFixChanges').textContent, /\+.*side\(\);/);
  assert.match(ui.$('quickFixChanges').textContent, /\(void\)conversion;/);
  ui.$('applyQuickFix').click();
  assert.match(input.value, /void sent\(uint8_t \*mac_addr, uint8_t status\) \{\s*\(void\)mac_addr;\s*\(void\)status;/);
  assert.match(input.value, /void setup\(\) \{ side\(\); \}/);
  assert.match(input.value, /double conversion = side\(\);\s*\(void\)conversion;/);
  assert.equal(rows(ui, 'CPP-UNUSED-PARAMETER').length, 0);
  assert.equal(rows(ui, 'CPP-UNUSED-VARIABLE').length, 0);
  ui.$('undoQuickFix').click();
  assert.equal(input.value, source);
  assert.equal(rows(ui, 'CPP-UNUSED-VARIABLE').length, 2);

  const casts = 'struct Guard { ~Guard(); };\nGuard make();\nusing DeviceReg = volatile int;\n' +
    'void f(volatile int reg, DeviceReg another) { volatile int local = 1; Guard lifetime = make(); }\n' +
    'void setup() {}\nvoid loop() {}\n';
  parse(ui, casts);
  for (const name of ['reg', 'another', 'local']) {
    const row = rows(ui, name === 'local' ? 'CPP-UNUSED-VARIABLE' : 'CPP-UNUSED-PARAMETER', name)[0];
    assert.ok(row, ui.diagnostics());
    assert.equal(row.querySelector('.diagnostic-fix'), null, name);
  }
  apply(ui, rows(ui, 'CPP-UNUSED-VARIABLE', 'lifetime')[0].querySelector('.diagnostic-fix'), /\(void\)lifetime/);
  assert.match(input.value, /Guard lifetime = make\(\);/);
  const protectedCode = '#define READ_LOCAL() consume(macroUsed)\nvoid consume(int);\n' +
    'void callback(int used, int unreferenced) { consume(used); }\n' +
    'void setup() { int macroUsed = 2; READ_LOCAL();\n' +
    'int viaRef = 1; auto& ref = viaRef; consume(ref);\n' +
    'int viaPtr = 1; int* ptr = &viaPtr; consume(*ptr);\n' +
    'int captured = 1; auto lam = [&captured](int nested) { int inside = 3; consume(captured); }; lam(0);\n' +
    'int inactiveOnly = 0;\n#if defined(ARDUINO_ARCH_ESP8266)\n consume(inactiveOnly);\n#endif\n' +
    'const char* raw = R"tag(int phantom; ICONS[e];)tag";\nconsume(raw[0]);\n}\nvoid loop() {}';
  parse(ui, protectedCode);
  for (const name of ['macroUsed', 'used', 'viaRef', 'viaPtr', 'captured', 'inactiveOnly', 'phantom'])
    assert.equal([...rows(ui, 'CPP-UNUSED-VARIABLE', name), ...rows(ui, 'CPP-UNUSED-PARAMETER', name)].length, 0, name);
  assert.equal(rows(ui, 'CPP-UNUSED-VARIABLE', 'inside').length, 1);
  assert.equal(rows(ui, 'CPP-UNUSED-PARAMETER', 'nested').length, 1);
  assert.match(input.value, /R"tag\(int phantom; ICONS\[e\];\)tag"/);

  parse(ui, 'void first();\nvoid second();\nvoid setup() {}\nvoid loop() {\n  if (true)\n    first();\n    second();\n}\n');
  const indent = rows(ui, 'CPP-MISLEADING-INDENTATION')[0];
  assert.ok(indent, ui.diagnostics());
  assert.equal(indent.querySelector('.diagnostic-fix'), null);
  indent.querySelector('.diagnostic-line').click();
  assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), 'second');
  parse(ui, 'void first();\nvoid second();\nvoid setup() {}\nvoid loop() {\n  if (true) {\n    first();\n    second();\n  }\n}\n');
  assert.equal(rows(ui, 'CPP-MISLEADING-INDENTATION').length, 0);

  parse(ui, 'void f(String s, std::string t) { if (s == "a" || t == "a") {} }\n' +
    'void g(const char* p) { if (p != "a") {} }\nvoid setup() {}\nvoid loop() { int single = 3; }');
  const comparisons = rows(ui, 'PLATFORM-CSTRING-COMPARISON');
  assert.equal(comparisons.length, 1);
  assert.equal(comparisons[0].querySelector('.diagnostic-fix'), null);
  const original = await exportAndRead(ui, '.ubi');
  assert.equal(original.blocks.length, 1);
  const file = ui.generate();
  const inputFile = ui.$('fileUbi');
  const bytes = await ui.readBytes(file);
  ui.$('btnClear').click();
  Object.defineProperty(inputFile, 'files', { configurable: true, value: [{ name: 'ordinary.ubi',
    arrayBuffer: async () => Uint8Array.from(bytes).buffer }] });
  inputFile.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 200 && ui.$('ubiImportInfo').hidden; i++) await tick();
  assert.equal(ui.$('ubiImportInfo').hidden, false);
  check(ui);
  apply(ui, rows(ui, 'CPP-UNUSED-VARIABLE', 'single')[0]?.querySelector('.diagnostic-fix'), /\(void\)single/);
  assert.equal((await exportAndRead(ui, '.ubi')).blocks.length, 1);
}

async function espNow(ui, version, name, variable) {
  const before = await native(ui, name, version);
  check(ui);
  const result = rows(ui, variable ? 'CPP-UNUSED-VARIABLE' : 'CPP-UNUSED-PARAMETER', variable ? 'result' : 'sendStatus')[0];
  assert.ok(result, ui.diagnostics());
  assert.match(result.textContent, /дополнительной нативной ветке/);
  result.querySelector('.diagnostic-line').click();
  const field = ui.$('generationEditor').querySelector('textarea');
  assert.equal(field.value.slice(field.selectionStart, field.selectionEnd), variable ? 'result' : 'sendStatus');
  apply(ui, result.querySelector('.diagnostic-fix'), variable ? /\(void\)result/ : /\(void\)mac_addr[\s\S]*\(void\)sendStatus/);
  assert.equal(rows(ui, variable ? 'CPP-UNUSED-VARIABLE' : 'CPP-UNUSED-PARAMETER', variable ? 'result' : 'sendStatus').length, 0);
  ui.$('undoQuickFix').click();
  assert.ok(rows(ui, variable ? 'CPP-UNUSED-VARIABLE' : 'CPP-UNUSED-PARAMETER', variable ? 'result' : 'sendStatus').length);
  apply(ui, rows(ui, variable ? 'CPP-UNUSED-VARIABLE' : 'CPP-UNUSED-PARAMETER', variable ? 'result' : 'sendStatus')[0]
    .querySelector('.diagnostic-fix'), variable ? /\(void\)result/ : /\(void\)sendStatus/);
  const saved = await saveAndReopen(ui);
  check(ui);
  assert.equal(rows(ui, variable ? 'CPP-UNUSED-VARIABLE' : 'CPP-UNUSED-PARAMETER', variable ? 'result' : 'sendStatus').length, 0);
  const altered = saved.package.blocks[0].workspace.state.codeParts.find(part =>
    part.source.includes(variable ? '(void)result;' : '(void)sendStatus;'));
  altered.source += '\ndelay(1);';
  assert.throws(() => ui.win.ino2ubiNativePackage.build(saved.package), /только проверенное локальное подавление/);
  const after = await exportAndRead(ui, '.ubi', variable ? 'Stage18833_ESP_NOW_ESP32.ubi' : 'Stage18833_ESP_NOW_ESP8266.ubi');
  const graph = normalizeIndependentIds(before, after), expected = plain(before.graph.nodes);
  const edited = graph.filter((entry, i) => entry.text !== expected[i]?.text);
  assert.equal(edited.length, 1);
  assert.match(edited[0].text, variable ? /\(void\)result;/ : /\(void\)mac_addr;\s*\(void\)sendStatus;/);
  if (variable) assert.match(after.source.xml, /esp_err_t result = esp_now_send/);
  graph[edited[0].key].text = expected[edited[0].key].text;
  assert.deepEqual(graph, expected);
  await saveAndReopen(ui);
  assert.deepEqual(Buffer.from((await exportAndRead(ui, '.ubi')).source.bytes), Buffer.from(after.source.bytes));
}

async function mqtt(ui) {
  const original = await native(ui, 'Stage18832_MQTT_ESP8266.ubl', '3.1.2');
  const button = [...ui.$('packageTree').querySelectorAll('button')].find(item =>
    item.getAttribute('aria-label') === 'Открыть блок MQTT_ESP_Main_6_8');
  button.click();
  check(ui);
  assert.equal(rows(ui, 'PLATFORM-CSTRING-COMPARISON').length, 1);
  assert.ok(rows(ui, 'CPP-LIBRARY-SOURCE').some(row => row.textContent.includes('async-mqtt-client')));
  apply(ui, rows(ui, 'PLATFORM-CSTRING-COMPARISON')[0].querySelector('.diagnostic-fix'), /strcmp\(willTopic/);
  const saved = await saveAndReopen(ui);
  assert.match(ui.$('codeInput').value, /strcmp\(willTopic/);
  assert.equal(saved.package.reverseImport.files.length, 78);
  const after = await exportAndRead(ui, '.ubl', 'Stage18833_MQTT_ESP8266.ubl');
  assert.equal(after.blocks[2].code.functions.filter(fn => /strcmp\(willTopic/.test(fn.body.text)).length, 2);
  assert.equal(after.relatedDefinitions.length, 10);
  assert.equal(after.dependencies.length, 2);
  const payload = parsed => parsed.graph.nodes.filter(node => node.type === 'ByteArray').map(node => [node.id, node.text]);
  assert.equal(payload(after).length, 78);
  assert.deepEqual(plain(payload(after)), plain(payload(original)));

  await native(ui, 'Stage18832_MQTT_ESP32.ubl', '2.0.17');
  check(ui);
  const comparisons = rows(ui, 'PLATFORM-CSTRING-COMPARISON');
  assert.equal(comparisons.length, 8);
  assert.ok(comparisons.some(row => row.textContent.includes('v6.82.22')));
  assert.ok(comparisons.some(row => row.textContent.includes('v6.82.2')));
  assert.ok(comparisons.every(row => !row.querySelector('.diagnostic-fix')));
}

(async () => {
  if (fixtureMode) fs.mkdirSync(outputDir, { recursive: true });
  const ui = await openApp();
  try {
    await ordinary(ui);
    await mqtt(ui);
    await espNow(ui, '2.0.17', 'Stage18832_ESP_NOW.ubi', true);
    await espNow(ui, '3.1.2', 'Stage18832_ESP_NOW_ESP8266.ubi', false);
    console.log('PASS C++ local warnings, review/undo, saved project, and native MQTT/ESP-NOW');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
