'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const fixture = 'Stage18833_MQTT_ESP8266.ubl';
const original = fs.readFileSync(path.join(root, 'examples', 'stage18.8.3.3', fixture));
const expected = ['properties', 'index', 'total', 'event', 'event', 'reason', 'sessionPresent'];

async function open(ui, bytes, option) {
  ui.$('btnClear').click();
  const input = ui.$('fileUbi');
  Object.defineProperty(input, 'files', { configurable: true, value: [
    { name: fixture, arrayBuffer: async () => Uint8Array.from(bytes).buffer }
  ] });
  input.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; ui.$('ubiPicker').hidden && i < 200; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.$('ubiPicker').hidden, false, ui.status().text);
  ui.$('ubiChoice').selectedIndex = option;
  ui.$('btnImportUbi').click();
  assert.equal(ui.$('coreVersion').value, '3.1.2');
}

function rows(ui) {
  return Array.from(ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-item')).filter(row =>
    row.querySelector('.diagnostic-message').textContent.startsWith('[CPP-UNUSED-PARAMETER]'));
}

function check(ui) {
  ui.$('btnCheckEsp32').click();
  assert.equal(ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-error').length, 0, ui.diagnostics());
  assert.equal(ui.status().error, false, ui.status().text);
  assert.deepEqual(rows(ui).map(row => /«([^»]+)» не используется/.exec(row.textContent)[1]), expected);
}

function main(ui) {
  const button = ui.$('packageTree').querySelector('[aria-label="Открыть блок MQTT_ESP_Main_6_8"]');
  assert.ok(button);
  button.click();
}

function payload(result) {
  return Array.from(result.graph.nodes.filter(node => node.type === 'ByteArray'), node => [node.id, node.text]);
}

(async () => {
  const ui = await openApp();
  try {
    await open(ui, original, 3);
    check(ui);
    assert.equal(ui.$('ubiImportInfo').open, false);
    assert.match(ui.$('ubiTechnicalMessages').textContent, /повторный экспорт блока в исходном формате/);
    assert.deepEqual(rows(ui).map(row=>Boolean(row.querySelector('.diagnostic-fix'))),
      expected.map(name=>name==='event'));
    const scoped = ui.generate();
    assert.ok(scoped?.name.endsWith('.ubi'), ui.status().text);
    const scopedReader = ui.win.ino2ubiReverseParser;
    const scopedBytes = Buffer.from(await ui.readBytes(scoped));
    const scopedModel = scopedReader.parse(scopedBytes);
    assert.deepEqual(Array.from(scopedModel.blocks, block=>block.name), ['MQTT_ESP_Main_6_8']);
    const catalogue=scopedReader.parse(original), reverse=ui.win.ino2ubiReverseProject;
    const mainChoice=reverse.choices(catalogue).find(choice=>choice.individual && choice.title==='MQTT_ESP_Main_6_8');
    assert.deepEqual(scopedBytes,Buffer.from(reverse.select(catalogue,mainChoice).result.source.bytes));
    assert.deepEqual(payload(scopedModel),payload(catalogue));
    assert.equal(rows(ui).length, expected.length);

    await open(ui, original, 0);
    main(ui);
    check(ui);
    const transportNotes = [...ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-message')]
      .filter(item => item.textContent.startsWith('[PLATFORM-TRANSPORT]'));
    assert.equal(transportNotes.length, 0);
    assert.match(ui.$('platformReport').textContent, /Целевая платформа — ESP8266 Core 3\.1\.2.*Исходная платформа — ESP8266 Core 3\.1\.2/s);
    const input = ui.$('codeInput'), before = input.value;
    const readProject = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const projectBefore = await readProject();
    const blocked = ui.win.ino2ubiLibraryReplacementApply.prepare(projectBefore, 'AsyncMqttClient.h');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.code, 'native-graph-unverified');
    assert.equal(blocked.project, undefined);
    const request = ui.$('esp32Diagnostics').querySelector('[data-library-replacement-request]');
    assert.ok(request, ui.diagnostics());
    request.click();
    const preview = ui.$('esp32Diagnostics').querySelector('[data-library-replacements]');
    assert.ok(preview, ui.diagnostics());
    preview.querySelector('summary').click();
    const mqtt = preview.querySelector('[data-replacement-header="AsyncMqttClient.h"]');
    mqtt.querySelector('summary').click();
    assert.match(mqtt.textContent, /ESP8266 Core 3\.1\.2/);
    assert.match(mqtt.textContent, /Файлов в пакете — 78/);
    assert.match(mqtt.textContent, /Связанные вложения async-mqtt-client · файлов 51/);
    assert.match(mqtt.textContent, /Связанные вложения ESPAsyncTCP · файлов 27/);
    assert.match(mqtt.textContent, /<ESPAsyncTCP\.h>/);
    assert.equal(mqtt.querySelector('button, input, textarea'), null);
    const library = preview.querySelector('[data-replacement-library]');
    library.value = 'AsyncMqttClient.h';
    library.dispatchEvent(new ui.win.Event('change'));
    assert.equal(preview.querySelector('[data-replacement-action="apply"]').disabled, true);
    assert.match(preview.querySelector('[data-replacement-status]').textContent, /нативного графа.*заблокировано/);
    assert.equal(input.value, before);
    assert.deepEqual(await readProject(), projectBefore);
    const reader = ui.win.ino2ubiReverseParser;
    const unmodified = reader.parse(await ui.readBytes(ui.generate()));
    const originalPackage = reader.parse(original);
    assert.equal(payload(unmodified).length, 78);
    assert.deepEqual(payload(unmodified), payload(originalPackage));
    assert.deepEqual(Array.from(unmodified.graph.byId.keys()), Array.from(originalPackage.graph.byId.keys()));
    const warnings = rows(ui);
    assert.deepEqual(warnings.map(row=>Boolean(row.querySelector('.diagnostic-fix'))),expected.map(name=>name==='event'));
    assert.equal(ui.$('esp32Diagnostics').querySelectorAll('.diagnostic-info .diagnostic-fix').length, 0);
    const fixable=warnings[expected.indexOf('event')];
    fixable.querySelector('.diagnostic-line').click();
    assert.equal(input.value.slice(input.selectionStart, input.selectionEnd), 'event');
    fixable.querySelector('.diagnostic-fix').click();
    assert.ok(ui.$('quickFixChanges').textContent.includes('(void)event;'));
    assert.equal(input.value, before);
    ui.$('cancelQuickFix').click();
    assert.equal(input.value, before);
    const applyAll = () => {
      ui.$('esp32Diagnostics').querySelector(':scope > .diagnostic-fix').click();
      const diff=ui.$('quickFixChanges').textContent;
      assert.ok(diff.includes('(void)event;'));
      for (const name of expected.filter(name=>name!=='event')) assert.ok(!diff.includes('(void)' + name + ';'), name);
      assert.equal(input.value, before);
      ui.$('applyQuickFix').click();
      assert.equal(ui.$('quickFixPreview').hidden, true, ui.$('quickFixStatus').textContent);
      assert.equal(rows(ui).length, 5);
      assert.ok(rows(ui).every(row=>!row.querySelector('.diagnostic-fix')));
    };
    applyAll();
    ui.$('undoQuickFix').click();
    assert.equal(input.value, before);
    assert.equal(rows(ui).length, expected.length);
    applyAll();

    const file = ui.generate();
    assert.ok(file.name.endsWith('.ubl'));
    const output = await ui.readBytes(file);
    const old = reader.parse(original), updated = reader.parse(output);
    assert.equal(updated.diagnostics.length, 0);
    assert.equal(updated.blocks.length, 3);
    assert.equal(updated.relatedDefinitions.length, 10);
    assert.equal(updated.dependencies.length, 2);
    assert.equal(payload(updated).length, 78);
    assert.deepEqual(payload(updated), payload(old));
    const logicalIds = result => new Set(result.graph.nodes.filter(node=>
      ['id','oldId','nodeId'].includes(node.name) && ['String','SmallInteger'].includes(node.type)).map(node=>node.text));
    const oldIds=logicalIds(old), newIds=logicalIds(updated);
    assert.equal(newIds.size,oldIds.size);
    assert.deepEqual([...newIds].filter(id=>oldIds.has(id)),[]);
    assert.ok([...old.graph.byId.keys()].every(id => updated.graph.byId.has(id)));
    const previousFns = old.blocks[2].code.functions, newFns = updated.blocks[2].code.functions;
    assert.deepEqual(Array.from(newFns, fn => fn.prototype), Array.from(previousFns, fn => fn.prototype));
    for (const [index,fn] of newFns.entries()) {
      const before=previousFns[index].body.text.trim(), after=fn.body.text.trim();
      if (fn.name==='onWifiConnect' || fn.name==='onWifiDisconnect') {
        assert.match(after,/^\(void\)event;/);
        assert.equal(after.replace(/^\(void\)event;\s*/,''),before);
      } else assert.equal(after,before);
    }
    assert.equal(newFns.filter(fn => fn.body.text.includes('strcmp(willTopic')).length, 2);
    await open(ui, output, 0);
    main(ui);
    ui.$('btnCheckEsp32').click();
    assert.deepEqual(rows(ui).map(row=>/«([^»]+)» не используется/.exec(row.textContent)[1]),expected.filter(name=>name!=='event'));

    ui.$('btnClear').click();
    ui.code = 'void f(AsyncMqttClientMessageProperties p) {}\nvoid setup() {}\nvoid loop() {}';
    ui.parse();
    assert.equal(rows(ui).length, 1);
    assert.equal(rows(ui)[0].querySelector('.diagnostic-fix'), null);
    console.log('PASS scoped and full MQTT diagnostics, two safe parameter fixes, callback guards, undo, native graph and 78 attachments');
  } finally {
    ui.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
