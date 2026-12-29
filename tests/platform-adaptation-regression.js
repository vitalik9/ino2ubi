'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');
const { loadProduction, root } = require('./lib/load');
const { normalizeIndependentIds } = require('./lib/native-graph');

const origin8266 = { board: 'ESP8266', id: 'esp8266-arduino-3.1.2' };
const origin32 = { board: 'ESP32' };
const native8266 = [
  '#include <Arduino.h>',
  '#include /* retained */ <ESP8266WiFi.h>',
  '#include <ESP8266WebServer.h>',
  'ESP8266WebServer server(80);',
  'const char* fixtureText = "ESP8266WebServer #include <ESP8266WiFi.h>";',
  'const char* fixtureRaw = R"doc(',
  '#include <ESP8266WiFi.h>',
  'ESP8266WebServer server(80);',
  'WiFi.onStationModeGotIP(cb);',
  ')doc";',
  '// ESP8266WebServer WiFi.onStationModeGotIP stays',
  'bool Online = false; // out',
  'void setup() {',
  '  WiFi.mode(WIFI_STA);',
  '  server.on("/", HTTP_GET, [](){ server.send(200, "text/plain", "ESP8266WebServer"); });',
  '  server.begin();',
  '}',
  'void loop() { server.handleClient(); Online = WiFi.status() == WL_CONNECTED; }',
  ''
].join('\r\n');

// Deliberately independent of MQTT: an ordinary Wi-Fi status/event sketch.
const eventSketch = [
  '#include <Arduino.h>',
  '#define WIFI_SSID "ssid"',
  '#define WIFI_PASSWORD "password"',
  'WiFiEventHandler ipHandler;',
  'WiFiEventHandler disconnectHandler;',
  'WiFiEventHandler connectedHandler;',
  'void gotIP(const WiFiEventStationModeGotIP& event) { Serial.println("IP"); }',
  'void lostWiFi(const WiFiEventStationModeDisconnected& event) { Serial.println("Disconnected"); }',
  'void gotWiFi(const WiFiEventStationModeConnected& event) { Serial.println("Connected"); }',
  'bool Online = false; // out',
  'void setup() {',
  '  ipHandler = WiFi.onStationModeGotIP(gotIP);',
  '  disconnectHandler = WiFi.onStationModeDisconnected(lostWiFi);',
  '  connectedHandler = WiFi.onStationModeConnected(gotWiFi);',
  '  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);',
  '}',
  'void loop() { Online = WiFi.isConnected(); }',
  ''
].join('\n');

function moduleChecks() {
  const win = loadProduction();
  try {
    const plan = win.ino2ubiPlatformAdaptation.plan;
    const target8266 = win.ino2ubiCompat.profileForCore('3.1.2');
    for (const version of ['2.0.17', '3.3.11']) {
      const target = win.ino2ubiCompat.profileForCore(version);
      const adapted = plan(native8266, origin8266, target);
      assert.equal(adapted.edits.length, 3, JSON.stringify(adapted.diagnostics));
      assert.deepEqual(Array.from(adapted.diagnostics), []);
      assert.match(adapted.output, /#include \/\* retained \*\/ <WiFi.h>\r\n#include <WebServer.h>\r\nWebServer server\(80\);/);
      const protectedText = text => [...win.cppLexemes(text)].filter(token => token.kind).map(token => token.text);
      assert.deepEqual(protectedText(adapted.output), protectedText(native8266));
      assert.equal(adapted.output.split('\r\n').length, native8266.split('\r\n').length);
      const reverse = plan(adapted.output, { ...origin32, id: target.id }, target8266);
      assert.equal(reverse.output, native8266);
      assert.equal(reverse.edits.length, 3);
      assert.deepEqual(Array.from(reverse.diagnostics), []);
    }
    const esp32 = win.ino2ubiCompat.profileForCore('2.0.17');
    const migrate = source => plan(source, origin8266, esp32);
    const guarded = '#if defined(ESP8266)\n#include <ESP8266WiFi.h>\n#else\n#include <WiFi.h>\n#endif\n';
    assert.equal(migrate(guarded).output, guarded);
    assert.equal(migrate(guarded).diagnostics[0].kind, 'note');
    const wrongBranch = '#if defined(ESP32)\n#include <ESP8266WiFi.h>\n#endif\n';
    assert.equal(migrate(wrongBranch).output, wrongBranch);
    assert.equal(migrate(wrongBranch).diagnostics[0].kind, 'manual');
    const unknown = '#if CUSTOM_NETWORK\n#include <ESP8266WiFi.h>\n#endif\n';
    assert.equal(migrate(unknown).output, unknown);
    assert.equal(migrate(unknown).diagnostics[0].line, 2);
    assert.equal(migrate(unknown).diagnostics[0].kind, 'manual');
    assert.equal(migrate('#if 1\n#include <ESP8266WiFi.h>\n#endif').edits.length, 1);
    assert.equal(migrate('#if 1\n#include <ESP8266WiFi.h>').edits.length, 0);
    assert.equal(migrate('#if 0\n#include <espnow.h>\n#endif').diagnostics.length, 0);
    assert.equal(migrate('#include "ESP8266WiFi.h"').edits.length, 0);
    assert.equal(migrate('#include <ESP8266WiFi.h>\n#define READ() WiFi.isConnected()').edits.length, 0);
    assert.equal(migrate('#include <ESP8266WiFi.h>\n#define WL_CONNECTED 255\nbool f() { return WiFi.status() == WL_CONNECTED; }').edits.length, 0);
    assert.equal(migrate('#include <ESP8266WiFi.h>\nbool check() { return WiFi.status() > 5; }').edits.length, 0);
    assert.equal(migrate('#include <ESP8266WiFi.h>\nbool check() { return WiFi.status() == WL_CONNECTED + 1; }').edits.length, 0);
    assert.equal(migrate('#include <ESP8266WiFi.h>\nbool check() { return WL_CONNECTED != WiFi.status(); }').edits.length, 1);
    const guardedStatus = '#include <ESP8266WiFi.h>\nbool check(bool a, bool b) { return a || WiFi.status() == WL_CONNECTED && b; }';
    const guardedMigration = migrate(guardedStatus);
    assert.equal(guardedMigration.edits.length, 1);
    assert.equal(plan(guardedMigration.output, { board: 'ESP32' }, target8266).output, guardedStatus);
    assert.equal(migrate(guardedStatus.replace('||', '| |')).edits.length, 0);
    assert.equal(migrate('#include <ESP8266WiFi.h>\nvoid f() { WiFi.onStationModeGotIP(cb); }').edits.length, 0);
    const events = migrate(eventSketch);
    assert.equal(events.edits.length, 13, JSON.stringify(events.diagnostics));
    assert.match(events.output, /^#include <WiFi\.h>\n#include <Arduino\.h>/);
    assert.match(events.output, /wifi_event_id_t ipHandler;/);
    assert.match(events.output, /void gotIP\(arduino_event_id_t event\)/);
    assert.match(events.output, /WiFi\.onEvent\(gotIP, ARDUINO_EVENT_WIFI_STA_GOT_IP\)/);
    assert.match(events.output, /WiFi\.onEvent\(lostWiFi, ARDUINO_EVENT_WIFI_STA_DISCONNECTED\)/);
    assert.match(events.output, /WiFi\.onEvent\(gotWiFi, ARDUINO_EVENT_WIFI_STA_CONNECTED\)/);
    assert.equal(events.diagnostics.length, 1);
    assert.equal(events.diagnostics[0].kind, 'manual');
    assert.match(events.diagnostics[0].message, /синхронизацию/);
    const explicit = eventSketch.replace('#include <Arduino.h>', '#include <ESP8266WiFi.h>');
    assert.match(migrate(explicit).output, /^#include <WiFi\.h>/);
    const mqtt = eventSketch.replace('#include <Arduino.h>', '#include <AsyncMqttClient.h>');
    assert.equal(migrate(mqtt).edits.length, events.edits.length);
    assert.match(migrate(mqtt).output, /#include <AsyncMqttClient\.h>/);
    assert.equal(migrate(mqtt).diagnostics.length, 2);
    for (const unsupported of [
      explicit.replace('Serial.println("IP");', 'Serial.println(event.ip);'),
      explicit.replace('void loop() {', 'void loop() { ipHandler.reset();'),
      explicit.replace('WiFiEventHandler ipHandler;\n', '').replace('void setup() {', 'void setup() { WiFiEventHandler ipHandler;'),
      explicit.replace('ipHandler = WiFi', 'if (Online) ipHandler = WiFi'),
      explicit.replace('void setup() {', '#define OTHER gotIP\nvoid setup() {'),
      explicit.replace('void setup() {', '#define onEvent otherMethod\nvoid setup() {'),
      explicit.replace('const WiFiEventStationModeGotIP&', 'const /*keep*/ WiFiEventStationModeGotIP&'),
      explicit.replace('WiFi.begin(WIFI_SSID, WIFI_PASSWORD);', 'WiFi.begin(unknownSSID, unknownPassword);'),
      explicit.replace('WiFi.begin(WIFI_SSID, WIFI_PASSWORD);', '#undef WIFI_SSID\nWiFi.begin(WIFI_SSID, WIFI_PASSWORD);')
    ]) {
      const rejected = migrate(unsupported);
      assert.equal(rejected.edits.length, 0, unsupported);
      assert.equal(rejected.output, unsupported);
      assert.ok(rejected.diagnostics.some(issue => issue.kind === 'manual'));
    }
    const unsupportedVersion = plan(eventSketch, origin8266, win.ino2ubiCompat.profileForCore('3.3.11'));
    assert.equal(unsupportedVersion.edits.length, 0);
    const missing = migrate('void loop() { WiFi.isConnected(); WiFi.localIP(); }');
    assert.equal(missing.diagnostics.filter(d => /без явного/.test(d.message)).length, 1);
    assert.equal(missing.edits.length, 0);
    const unknownServer = migrate('#include <ESP8266WebServer.h>\nESP8266WebServer web(80);\nvoid f() { auto client = web.client(); }');
    assert.equal(unknownServer.edits.length, 0);
    assert.equal(unknownServer.diagnostics[0].line, 3);
    for (const [origin, target, header, expected] of [
      [origin8266, esp32, 'ESPAsyncTCP.h', 'AsyncTCP'],
      [{board:'ESP32', id:esp32.id}, target8266, 'AsyncTCP.h', 'ESPAsyncTCP']
    ]) {
      const source = '#include <' + header + '>\n#include <AsyncMqttClient.h>\n';
      const result = plan(source, origin, target);
      assert.equal(result.output, source);
      assert.equal(result.edits.length, 0);
      assert.equal(result.diagnostics.length, 2);
      assert.ok(result.diagnostics.every(issue => issue.kind === 'manual' && issue.message.includes(expected)));
    }
    const manual = migrate('#include <espnow.h>\n#include <ESPAsyncTCP.h>\nvoid f() { timer1_write(100); ESP.getChipId(); }');
    assert.equal(manual.edits.length, 0);
    assert.deepEqual(Array.from(manual.diagnostics, item => item.line), [1, 2, 3, 3]);
    assert.throws(() => plan(native8266, origin8266, target8266), /выберите исходную и целевую/i);
  } finally { win.close(); }
}

function target(ui, core) {
  ui.$('coreVersion').value = core;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
}
async function save(ui) { return JSON.parse(await ui.readText(ui.saveProject())); }
async function reopen(ui, project) {
  ui.$('status').textContent = '';
  await ui.openProjectFile('adapted.i2u.json', JSON.stringify(project));
  assert.match(ui.status().text, /Открыт (проект|пакет)/, ui.status().text);
}
function preview(ui) {
  assert.equal(ui.$('btnAdaptCode').hidden, false);
  ui.$('btnAdaptCode').click();
  assert.equal(ui.$('adaptationPreview').hidden, false, ui.status().text);
}
function apply(ui) {
  assert.equal(ui.$('btnApplyAdaptation').disabled, false, ui.$('adaptationIssues').textContent);
  ui.$('btnApplyAdaptation').click();
  assert.equal(ui.$('adaptationPreview').hidden, true, ui.$('adaptationStatus').textContent);
}

async function appChecks() {
  const ui = await openApp();
  try {
    const source = [
      '#include <ESP8266WiFi.h>',
      'bool Request = false; // in',
      'bool Online = false; // out',
      'int Limit = 9; // par: Порог | description: Верхняя граница',
      'bool network() { return WiFi.status() == WL_CONNECTED; }',
      'void setup() {}',
      'void loop() { if (Request) Online = network() && Limit > 1; }',
      ''
    ].join('\n');
    ui.code = source;
    ui.setBlockName('Network');
    ui.setEn(true);
    ui.setMultiple(true);
    ui.parse();
    assert.equal(ui.$('coreVersion').value, '3.1.2');
    assert.equal(ui.$('btnAdaptCode').hidden, true);
    const edited = await save(ui);
    edited.settings.blockDescription = 'Описание настройки';
    Object.assign(edited.parsed.variables.Limit, { alias: 'Вручную', description: 'Сохранить точно',
      default: '12', minimumValue: '0', maximumValue: '15' });
    edited.parsed.functions.network.body = 'return WiFi.isConnected();';
    await reopen(ui, edited);
    target(ui, '2.0.17');
    const before = await save(ui);
    preview(ui);
    assert.match(ui.$('adaptationChanges').textContent, /Строка 1.*ESP8266WiFi\.h → WiFi\.h/);
    assert.equal(ui.$('codeInput').value, source);
    ui.$('btnCancelAdaptation').click();
    assert.equal(ui.$('codeInput').value, source);
    assert.equal(ui.$('btnUndoAdaptation').hidden, true);
    preview(ui);
    apply(ui);
    const output = source.replace('<ESP8266WiFi.h>', '<WiFi.h>');
    assert.equal(ui.$('codeInput').value, output);
    assert.equal(ui.$('btnUndoAdaptation').hidden, false);
    const adapted = await save(ui);
    assert.equal(adapted.settings.sourceProfile, origin8266.id);
    assert.equal(adapted.settings.targetProfile, 'esp32-arduino-2.0.17');
    assert.equal(adapted.settings.blockDescription, edited.settings.blockDescription);
    assert.equal(adapted.parsed.variables.Request.role, 'input');
    assert.equal(adapted.parsed.variables.Online.role, 'output');
    assert.equal(adapted.parsed.variables.Limit.default, '12');
    assert.equal(adapted.parsed.variables.Limit.description, 'Сохранить точно');
    assert.equal(adapted.parsed.variables.Limit.alias, 'Вручную');
    assert.equal(adapted.parsed.variables.Limit.maximumValue, '15');
    assert.equal(adapted.parsed.functions.network.body, 'return WiFi.isConnected();');
    assert.equal(adapted.settings.enableInput, true);
    assert.equal(adapted.settings.allowMultipleInstances, true);
    assert.equal(adapted.adaptation.before.source, source);
    assert.ok(ui.generate(), ui.status().text);
    await reopen(ui, adapted);
    assert.equal(ui.$('codeInput').value, output);
    assert.equal(ui.$('coreVersion').value, '2.0.17');
    ui.parse();
    assert.equal(ui.$('coreVersion').value, '2.0.17');
    ui.$('btnUndoAdaptation').click();
    const recovered = await save(ui);
    assert.deepEqual(recovered, before);
    assert.equal(ui.$('btnAdaptCode').hidden, false);

    ui.$('btnClear').click();
    const opposite = [
      '#include <WiFi.h>',
      'bool Online = false; // out',
      'void setup() {}',
      'void loop() { Online = WiFi.isConnected(); }'
    ].join('\n');
    ui.code = opposite;
    ui.parse();
    target(ui, '3.1.2');
    preview(ui);
    apply(ui);
    const back = await save(ui);
    assert.equal(back.settings.sourcePlatform, 'ESP32');
    assert.equal(back.settings.sourceProfile, undefined);
    assert.equal(back.settings.targetProfile, origin8266.id);
    assert.equal(back.code, opposite.replace('<WiFi.h>', '<ESP8266WiFi.h>'));
    assert.ok(ui.generate(), ui.status().text);
    await reopen(ui, back);
    ui.$('btnUndoAdaptation').click();
    assert.equal(ui.$('codeInput').value, opposite);
    assert.equal(ui.$('coreVersion').value, '3.1.2');

    ui.$('btnClear').click();
    ui.code = '#include <ESP8266WiFi.h>\n#include <espnow.h>\nvoid setup() { WiFi.onStationModeGotIP(cb); }\nvoid loop() {}';
    ui.parse();
    target(ui, '2.0.17');
    preview(ui);
    assert.equal(ui.$('btnApplyAdaptation').disabled, true);
    assert.match(ui.$('adaptationIssues').textContent, /Строка 2.*ESP-NOW/);
    assert.match(ui.$('adaptationIssues').textContent, /Строка 3.*onStationModeGotIP/);
    ui.$('btnCancelAdaptation').click();

    ui.$('btnClear').click();
    ui.code = eventSketch;
    ui.parse();
    target(ui, '2.0.17');
    preview(ui);
    assert.match(ui.$('adaptationChanges').textContent, /ARDUINO_EVENT_WIFI_STA_GOT_IP/);
    apply(ui);
    const eventProject = await save(ui);
    assert.match(eventProject.code, /wifi_event_id_t ipHandler/);
    assert.equal(eventProject.parsed.variables.Online.role, 'output');
    assert.ok(ui.generate(), ui.status().text);
    await reopen(ui, eventProject);
    ui.$('btnUndoAdaptation').click();
    assert.equal(ui.$('codeInput').value, eventSketch);
    ui.$('btnClear').click();

    ui.code = source;
    ui.parse();
    ui.$('togglePackage').click();
    target(ui, '3.3.11');
    preview(ui);
    apply(ui);
    const packageFile = await save(ui);
    assert.equal(packageFile.package.blocks[0].workspace.adaptation.targetProfile, 'esp32-arduino-3.3.11');
    await reopen(ui, packageFile);
    ui.$('btnUndoAdaptation').click();
    assert.equal(ui.$('codeInput').value, source);
    assert.equal((await save(ui)).package.blocks[0].workspace.adaptation, undefined);
  } finally { ui.close(); }
}

async function nativeStandaloneExport() {
  const ui = await openApp();
  try {
    const bytes = fs.readFileSync(path.join(root, 'examples', 'stage18.8', 'Stage188_ESP8266.ubi'));
    const input = ui.$('fileUbi');
    Object.defineProperty(input, 'files', { value: [{ name: 'WiFi.ubi', arrayBuffer: async () => Uint8Array.from(bytes).buffer }] });
    input.dispatchEvent(new ui.win.Event('change'));
    for (let i = 0; i < 100 && !ui.$('codeInput').value; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.match(ui.status().text, /Открыта реконструкция/);
    assert.equal(ui.$('coreVersion').value, '3.1.2');
    const reader = ui.win.ino2ubiReverseParser, original = reader.parse(bytes);
    const before = await save(ui);
    target(ui, '2.0.17');
    preview(ui);
    apply(ui);
    const migrated = await save(ui);
    assert.deepEqual(Buffer.from(migrated.reverseImport.original, 'base64'), bytes);
    let exported32, graph32, headerKey;
    const verify = async () => {
      const file = ui.generate();
      assert.ok(file, ui.status().text);
      const exported = await ui.readBytes(file);
      if (exported32) assert.deepEqual(Buffer.from(exported), Buffer.from(exported32));
      else exported32 = exported;
      const checked = reader.parse(exported);
      if (process.env.INO2UBI_NATIVE_MIGRATION_OUTPUT) fs.writeFileSync(process.env.INO2UBI_NATIVE_MIGRATION_OUTPUT, exported);
      assert.equal(checked.format, 'professional');
      assert.equal(checked.diagnostics.length, 0);
      assert.equal(checked.graph.nodes.length, original.graph.nodes.length);
      const normalized = normalizeIndependentIds(original, checked);
      const changed = original.graph.nodes.filter((node, i) => node.text !== normalized[i].text);
      assert.equal(changed.length, 1);
      assert.match(changed[0].text, /#include <ESP8266WiFi\.h>/);
      headerKey = changed[0].key;
      assert.equal(normalized[headerKey].text, changed[0].text.replace('ESP8266WiFi.h', 'WiFi.h'));
      normalized[headerKey].text = changed[0].text;
      assert.deepEqual(normalized, JSON.parse(JSON.stringify(original.graph.nodes)));
      graph32 = checked;
      assert.equal(checked.blocks[0].includes[0].header, 'WiFi.h');
      assert.equal(ui.win.ino2ubiPlatformDetection.fromUbi(checked, ui.win.ino2ubiReverseProject.choices(checked)[0]).board, 'ESP32');
      const projected = ui.win.ino2ubiReverseProject.project(checked, ui.win.ino2ubiReverseProject.choices(checked)[0],
        { filename: 'WiFi.ubi', core: '2.0.17' }).workspace;
      assert.equal(projected.source, ui.$('codeInput').value);
      assert.deepEqual(Buffer.from((await save(ui)).reverseImport.original, 'base64'), bytes);
    };
    await verify();
    ui.$('toggleCodeLayout').click();
    assert.equal(ui.$('codeLayout').hidden, false, ui.status().text);
    assert.match(ui.$('codeLayout').textContent, /#include <WiFi\.h>/);
    await reopen(ui, migrated);
    await verify();
    // Editor changes must not be silently dropped by the header-only route.
    const modified = JSON.parse(JSON.stringify(migrated));
    modified.settings.blockDescription = 'Новое описание';
    await reopen(ui, modified);
    const file = ui.generate();
    assert.ok(file, ui.status().text);
    assert.equal(reader.parse(await ui.readBytes(file)).blocks[0].description.text, 'Новое описание');
    await reopen(ui, migrated);
    ui.$('btnUndoAdaptation').click();
    assert.equal(ui.$('codeInput').value, before.code);
    assert.deepEqual(Buffer.from((await save(ui)).reverseImport.original, 'base64'), bytes);
    const reverseUi = await openApp();
    try {
      const reverseInput = reverseUi.$('fileUbi');
      Object.defineProperty(reverseInput, 'files', { value: [{name: 'WiFi32.ubi', arrayBuffer: async () => Uint8Array.from(exported32).buffer}] });
      reverseInput.dispatchEvent(new reverseUi.win.Event('change'));
      for (let i = 0; i < 100 && !reverseUi.$('codeInput').value; i++) await new Promise(resolve => setTimeout(resolve, 10));
      target(reverseUi, '3.1.2');
      preview(reverseUi);
      apply(reverseUi);
      const result = reverseUi.generate();
      assert.ok(result, reverseUi.status().text);
      const checked = reader.parse(await reverseUi.readBytes(result));
      assert.equal(checked.diagnostics.length, 0);
      const normalized = normalizeIndependentIds(graph32, checked);
      const expected = JSON.parse(JSON.stringify(graph32.graph.nodes));
      expected[headerKey].text = original.graph.nodes[headerKey].text;
      assert.deepEqual(normalized, expected);
    } finally { reverseUi.close(); }
  } finally { ui.close(); }
}

async function mqttGuard() {
  const fixture = path.join(root, 'examples', 'stage18.8.3.3', 'Stage18833_MQTT_ESP8266.ubl');
  const filename = process.env.INO2UBI_MQTT_UBL || fixture;
  const ui = await openApp();
  try {
    const input = ui.$('fileUbi');
    const bytes = fs.readFileSync(filename);
    Object.defineProperty(input, 'files', { value: [{ name: 'MQTT.ubl', arrayBuffer: async () => Uint8Array.from(bytes).buffer }] });
    input.dispatchEvent(new ui.win.Event('change'));
    for (let i = 0; i < 100 && ui.$('ubiPicker').hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(ui.$('ubiPicker').hidden, false);
    ui.$('btnImportUbi').click();
    const saved = await save(ui);
    saved.settings.activeBlockId = saved.package.blocks.find(node => /Main/.test(node.name)).id;
    await reopen(ui, saved);
    target(ui, '2.0.17');
    preview(ui);
    assert.match(ui.$('adaptationIssues').textContent, /AsyncMqttClient|onStationModeGotIP/);
    const before = ui.$('codeInput').value;
    if (!process.env.INO2UBI_MQTT_UBL || !ui.$('btnApplyAdaptation').disabled) {
      assert.equal(ui.$('btnApplyAdaptation').disabled, false);
      assert.match(ui.$('adaptationChanges').textContent, /ARDUINO_EVENT_WIFI_STA_GOT_IP/);
      apply(ui);
      assert.match(ui.$('codeInput').value, /#include <WiFi\.h>/);
      assert.match(ui.$('codeInput').value, /wifiConnectHandler = WiFi\.onEvent\(onWifiConnect, ARDUINO_EVENT_WIFI_STA_GOT_IP\)/);
      assert.equal(ui.generate(), null); // Native cross-platform export still protected.
      assert.match(ui.status().text, /ESP8266 Core 3\.1\.2/);
      assert.equal((await save(ui)).package.reverseImport.links.length, 2);
      ui.$('btnUndoAdaptation').click();
      assert.equal(ui.$('codeInput').value, before);
    } else {
      ui.$('btnCancelAdaptation').click();
      assert.equal(ui.generate(), null);
      assert.match(ui.status().text, /ESP8266 Core 3\.1\.2/);
    }
  } finally { ui.close(); }
}

(async () => {
  moduleChecks();
  await appChecks();
  await nativeStandaloneExport();
  await mqttGuard();
  console.log('PASS adaptation: both directions, protected lexical ranges, conditional branches, preview, settings and undo after reload');
})().catch(error => { console.error(error); process.exitCode = 1; });
