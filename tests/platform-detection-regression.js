'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const esp8266 = 'esp8266-arduino-3.1.2';
const esp32v2 = 'esp32-arduino-2.0.17';
const esp32v3 = 'esp32-arduino-3.3.11';
const universal = [
  '#if defined(ESP8266)',
  '#include <ESP8266WiFi.h>',
  '#elif defined(ARDUINO_ARCH_ESP32)',
  '#include <WiFi.h>',
  '#endif',
  'void setup() {}',
  'void loop() {',
  '#if defined(ESP32) && ESP_ARDUINO_VERSION_MAJOR >= 3',
  '  ledcAttach(2, 1000, 8);',
  '#elif defined(ESP32)',
  '  ledcSetup(0, 1000, 8);',
  '#else',
  '  analogWriteFreq(1000);',
  '#endif',
  '}'
].join('\n');
const sketch = head => head + '\nvoid setup() {}\nvoid loop() {}\n';

function sourceCases(detection) {
  const from = detection.fromSource;
  for (const [code, expected, signal] of [
    [sketch('#include <ESP8266WiFi.h>'), esp8266, 'ESP8266WiFi.h'],
    ['void setup() { WiFi.onStationModeGotIP(gotIp); }', esp8266, 'onStationModeGotIP'],
    ['void setup() { esp_now_add_peer(mac, 1, 0, nullptr, 0); }', esp8266, '5 арг.'],
    ['void setup() { ledcAttachPin(2, 0); }', esp32v2, 'ledcAttachPin'],
    ['void setup() { timerBegin(0, 80, true); }', esp32v2, '3 арг.'],
    ['void setup() { ledcAttach(2, 1000, 8); }', esp32v3, 'ledcAttach'],
    ['void setup() { timerBegin((1000000)); }', esp32v3, '1 арг.'],
    ['void callback(const esp_now_recv_info_t* info) {}', esp32v3, 'esp_now_recv_info_t'],
    ['#if !defined(ESP32) || ESP_ARDUINO_VERSION != ESP_ARDUINO_VERSION_VAL(3, 3, 11)\n#error Use the matching Core\n#endif',
      esp32v3, '#error'],
    ['#if !defined(ARDUINO_ESP8266_RELEASE_3_1_2)\n#error Wrong version\n#endif', esp8266, '#error'],
    ['#define FLAG OTHER\n#define OTHER 1\n#if FLAG\n#include <ESP8266WiFi.h>\n#endif', esp8266, 'ESP8266WiFi.h']
  ]) {
    const result = from(code);
    assert.equal(result.profile?.id, expected, code + '\n' + JSON.stringify(result));
    assert.ok(result.reasons.some(text => text.includes(signal)), JSON.stringify(result));
  }
  for (const code of [
    '#include <WiFi.h>', '#include <Preferences.h>', 'hw_timer_t* timer;',
    '#if !defined(ARDUINO_ARCH_ESP32)\n#error Wrong board\n#endif',
    '#include <esp_now.h>\n#if ESP_ARDUINO_VERSION_MAJOR >= 3\nvoid loop() { ledcAttach(2, 1000, 8); }\n#else\nvoid loop() { ledcSetup(0,1000,8); }\n#endif'
  ]) {
    const result = from(code);
    assert.equal(result.kind, 'family', code);
    assert.equal(result.board, 'ESP32');
    assert.equal(result.profile, undefined);
  }
  for (const code of [
    sketch('#include <Arduino.h>\n#include <Ticker.h>\nuint32_t count;'),
    universal,
    '#ifdef ESP8266\n#include <ESP8266WiFi.h>\n#endif',
    '#if 0\n#error Wrong\n#include <ESP8266WiFi.h>\n#endif',
    '/* #include <Preferences.h> */\n// ledcSetup(0, 1000, 8);\nconst char* s = "timer1_write()";',
    'const char* s = u8R"foo(\r\n#include <ESP8266WiFi.h>\r\n#if !defined(ESP32)\r\n#error fake\r\n#endif\r\nledcAttach(0, 1, 2);\r\n)foo";',
    'void ledcSetup(int, int, int) {}\nvoid loop() { ledcSetup(0, 1, 2); }\n',
    '#define ledcAttach(x, y, z) myFunction(x)\nvoid loop() { ledcAttach(2, 1, 2); }'
  ]) assert.equal(from(code).kind, 'neutral', code + '\n' + JSON.stringify(from(code)));
  for (const code of [
    '#include <ESP8266WiFi.h>\n#include <WiFi.h>',
    'void loop() { ledcSetup(0,1,2); ledcAttach(0,1,2); }',
    '#if !defined(ARDUINO_ESP8266_RELEASE_2_7_4)\n#error Wrong version\n#endif'
  ]) assert.equal(from(code).kind, 'conflict', code);
  for (const code of [
    '#ifdef CUSTOM_BOARD\n#include <ESP8266WiFi.h>\n#else\n#include <WiFi.h>\n#endif',
    '#if CUSTOM >= 1\n#include <NetworkClient.h>\n#endif',
    '#define V 0 || 1\n#if !V\n#include <ESP8266WiFi.h>\n#else\n#include <WiFi.h>\n#endif',
    '#if 1\n#include <ESP8266WiFi.h>'
  ]) assert.equal(from(code).kind, 'uncertain', code);
}

function makeUbiCases(win) {
  const detection = win.ino2ubiPlatformDetection;
  const fromBytes = bytes => {
    const result = win.ino2ubiReverseParser.parse(bytes);
    assert.equal(result.diagnostics.filter(issue => issue.severity === 'error').length, 0);
    return detection.fromUbi(result, win.ino2ubiReverseProject.choices(result)[0]);
  };
  const bytes = fs.readFileSync(path.join(root, 'examples', 'stage17', 'MatrixIsolation.ubi'));
  const source = new TextDecoder('utf-16le').decode(bytes);
  assert.equal(fromBytes(bytes).kind, 'neutral');
  const native = (fields) => {
    const doc = new win.DOMParser().parseFromString(source, 'application/xml');
    const block = [...doc.getElementsByTagName('sixx.object')]
      .find(node => node.getAttribute('sixx.type') === 'UserCodeMultiBlockBlockInstance');
    for (const [field, value] of Object.entries(fields)) {
      const node = doc.createElement('sixx.object');
      node.setAttribute('sixx.name', field);
      node.setAttribute('sixx.type', 'String');
      node.setAttribute('sixx.env', 'Core');
      node.textContent = value;
      block.appendChild(node);
    }
    return Buffer.from(new win.XMLSerializer().serializeToString(doc));
  };
  assert.equal(fromBytes(native({ targetProfile: esp32v3 })).profile.id, esp32v3);
  assert.equal(fromBytes(native({ platform: 'esp8266:esp8266:nodemcuv2' })).profile.id, esp8266);
  assert.equal(fromBytes(native({ architecture: 'espressif32', coreVersion: '2.0.17' })).profile.id, esp32v2);
  assert.equal(fromBytes(native({ platform: 'ESP32' })).kind, 'family');
  assert.equal(fromBytes(native({ targetProfile: 'esp32-arduino-3.0.0' })).kind, 'conflict');
  assert.equal(fromBytes(native({ nameOfDocumentation: esp8266 })).kind, 'neutral');

  const library = { directory: { name: 'HardwareSpecific', entries: [
    { name: 'library', extension: '.properties', bytes: Buffer.from('name=HardwareSpecific\narchitectures=esp8266\n') },
    { name: 'Bus', extension: '.h' }
  ] } };
  const legacy = { key: 0, format: 'legacy', libraries: [library], code: {
    declarations: [{ text: '#include <Bus.h>' }], functions: []
  } };
  const selected = { blocks: [legacy], tree: { key: 0, block: 0 }, graph: { nodes: [] } };
  assert.equal(detection.fromUbi(selected, { keys: [0] }).profile.id, esp8266);
  legacy.code.declarations[0].text = '#if 0\n#include <Bus.h>\n#endif';
  assert.equal(detection.fromUbi(selected, { keys: [0] }).kind, 'neutral');
  const manifest = library.directory.entries[0];
  const detectLibrary = (properties, header = '#include <Bus.h>') => {
    manifest.bytes = Buffer.from('name=HardwareSpecific\n' + properties);
    legacy.code.declarations[0].text = header;
    return detection.fromUbi(selected, { keys: [0] });
  };
  assert.equal(detectLibrary('architectures=avr, esp8266\n').profile.id, esp8266);
  assert.equal(detectLibrary('architectures=samd\n').kind, 'conflict');
  assert.equal(detectLibrary('architectures=esp32\n').kind, 'family');
  assert.equal(detectLibrary('architectures=*,esp8266\n').kind, 'neutral');
  assert.equal(detectLibrary('').kind, 'neutral');
  assert.equal(detectLibrary('architectures=\nname=Library\n').kind, 'neutral');
  assert.equal(detectLibrary('architectures=esp8266\n', '#include "Bus.h"').kind, 'neutral');
  legacy.libraries.push({ directory: { name: 'NeutralProvider', entries: [{ name: 'Bus', extension: '.h' }] } });
  assert.equal(detectLibrary('architectures=esp8266\n').kind, 'neutral');
  library.directory.entries[1].name = 'ESP8266WiFi';
  assert.equal(detectLibrary('architectures=*\n', '#include <ESP8266WiFi.h>').kind, 'neutral');
  assert.equal(detectLibrary('architectures=esp32\n', '#include <ESP8266WiFi.h>').board, 'ESP32');
  return native({ targetProfile: esp32v3 });
}

function manual(ui, version) {
  ui.$('coreVersion').value = version;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
}

async function file(ui, id, name, bytes) {
  const input = ui.$(id);
  Object.defineProperty(input, 'files', { value: [{ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
  ui.$('status').textContent = '';
  input.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 100; i++) {
    const status = ui.status().text;
    if (status && status !== 'Чтение UBI/UBL…') return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('File handler did not finish: ' + name);
}

async function uiCases(metadataUbi) {
  const ui = await openApp();
  try {
    const core = () => ui.$('coreVersion').value;
    const report = () => ui.$('platformReport').textContent;
    const source8266 = sketch('#include <ESP8266WiFi.h>');
    await file(ui, 'fileIno', 'esp8266.ino', Buffer.from(source8266));
    assert.equal(core(), '3.1.2');
    assert.match(report(), /Распознана платформа ESP8266[\s\S]*ESP8266WiFi\.h/);
    assert.equal(ui.$('codeInput').value, source8266);
    ui.parse();
    assert.equal(ui.status().error, false, ui.status().text);

    const source32 = ['#include <WiFi.h>', 'void setup() { ledcAttach(2, 1000, 8); }', 'void loop() {}'].join('\n');
    ui.code = source32;
    ui.parse();
    assert.equal(core(), '3.3.11');
    assert.match(report(), /ESP32 Core 3\.3\.11[\s\S]*ledcAttach/);
    assert.equal(ui.$('codeInput').value, source32);
    manual(ui, '2.0.17');
    ui.parse();
    assert.equal(core(), '2.0.17');
    assert.match(report(), /Ручной выбор/);

    ui.code = universal;
    ui.parse();
    assert.equal(core(), '2.0.17');
    assert.match(report(), /Условные ветви допускают несколько платформ/);
    assert.equal(ui.$('codeInput').value, universal);
    manual(ui, '3.1.2');
    ui.code = sketch('#include <WiFi.h>');
    ui.parse();
    assert.equal(core(), '3.1.2');
    assert.match(report(), /Распознана платформа ESP32[\s\S]*Версия Core не установлена/);
    ui.code = sketch('#include <WiFi.h>\n#include <ESP8266WiFi.h>');
    ui.parse();
    assert.equal(core(), '3.1.2');
    assert.match(report(), /противоречат/);

    manual(ui, '2.0.17');
    ui.code = fs.readFileSync(path.join(root, 'examples', 'remote_test.ino'), 'utf8').replace(/\r\n?/g, '\n')
      .replace('RemoteXY.value_01 = RemoteXY.edit_03;', 'RemoteXY.value_01 = RemoteXY.edit_03; ledcAttach(1, 2, 3);');
    ui.parse();
    assert.equal(core(), '2.0.17');
    assert.match(report(), /адаптер RemoteXY поддерживает только ESP32 Core 2\.0\.17/);
    assert.match(ui.diagnostics(), /ledcAttach/);

    await file(ui, 'fileUbi', 'metadata.ubi', metadataUbi);
    assert.equal(core(), '3.3.11');
    assert.match(report(), /метаданные targetProfile/);
    const badge = () => ui.$('platformCompatibility').dataset.status;
    assert.equal(badge(), 'review');
    manual(ui, '3.1.2');
    assert.equal(badge(), 'clear', ui.$('platformCompatibility').textContent);
    assert.match(report(), /Целевая платформа — ESP8266 Core 3\.1\.2.*Исходная платформа — ESP32 Core 3\.3\.11/s);
    manual(ui, '3.3.11');
    const saved = JSON.parse(await ui.readText(ui.saveProject()));
    assert.equal(saved.settings.targetProfile, esp32v3);
    saved.settings.targetProfile = esp32v2;
    await file(ui, 'fileIno', 'saved.i2u.json', Buffer.from(JSON.stringify(saved)));
    assert.equal(core(), '2.0.17');
    assert.match(report(), /Профиль из сохранённого проекта/);
    ui.parse();
    assert.equal(core(), '2.0.17');
    const neutralUbi = path.join(root, 'examples', 'stage17', 'MatrixIsolation.ubi');
    await file(ui, 'fileUbi', 'neutral.ubi', fs.readFileSync(neutralUbi));
    assert.match(report(), /Исходная платформа — не определена/);
    manual(ui, '3.1.2');
    assert.match(report(), /Исходная платформа — не определена/);
    const neutralProject = await ui.readText(ui.saveProject());
    await file(ui, 'fileIno', 'neutral.i2u.json', Buffer.from(neutralProject));
    assert.equal(core(), '3.1.2');
    assert.match(report(), /Исходная платформа — не определена/);
    ui.$('btnClear').click();
    assert.equal(ui.$('platformCompatibility').hidden, true);
    for (const [header, expected, reason] of [
      ['Preferences.h', 'incompatible', /Preferences\.h/],
      ['AsyncTCP.h', 'adapt', /AsyncTCP\.h/]
    ]) {
      manual(ui, '2.0.17');
      ui.code = sketch('#include <' + header + '>');
      ui.parse();
      const output = ui.generate();
      assert.ok(output, ui.status().text);
      await file(ui, 'fileUbi', header + '.ubi', await ui.readBytes(output));
      assert.equal(badge(), 'clear', ui.$('platformCompatibility').textContent);
      manual(ui, '3.1.2');
      assert.equal(badge(), expected, ui.$('platformCompatibility').textContent);
      assert.match(ui.$('platformCompatibility').textContent, reason);
      if (header === 'Preferences.h') {
        assert.equal(ui.$('esp32Diagnostics').querySelector('[data-library-replacements]'), null);
        assert.match(ui.diagnostics(), /Preferences\.h/);
      }
      manual(ui, '2.0.17');
      assert.equal(badge(), 'clear', ui.$('platformCompatibility').textContent);
      ui.$('btnClear').click();
    }
    ui.code = sketch('');
    ui.parse();
    ui.$('togglePackage').click();
    await file(ui, 'fileIno', 'package-child.ino', Buffer.from(source8266));
    assert.equal(core(), '3.1.2', ui.status().text);
    assert.match(report(), /Распознана платформа ESP8266/);
    const packageProject = JSON.parse(await ui.readText(ui.saveProject()));
    assert.equal(packageProject.package.blocks[0].workspace.targetProfile, esp8266);
    assert.equal(packageProject.package.blocks[0].workspace.platformReview, undefined);
    const mqtt = process.env.INO2UBI_MQTT_UBL || path.join(root, '..', 'FLProg_reference', 'Reverse', 'MQTT.ubl');
    if (process.env.INO2UBI_MQTT_UBL || fs.existsSync(mqtt)) {
      manual(ui, '2.0.17');
      await file(ui, 'fileUbi', 'MQTT.ubl', fs.readFileSync(mqtt));
      assert.equal(ui.$('ubiPicker').hidden, false);
      assert.equal(core(), '2.0.17');
      ui.$('btnImportUbi').click();
      assert.equal(core(), '3.1.2', ui.status().text);
      assert.match(report(), /onStationMode/);
      const pkg = JSON.parse(await ui.readText(ui.saveProject()));
      assert.ok(pkg.package.blocks.every(block => block.workspace.targetProfile === esp8266));
      assert.equal(pkg.package.reverseImport.links.length, 2);
      assert.equal(ui.generate()?.name, 'MQTT.ubl', ui.status().text);
      // Saving a manual per-block target carries it across workspace restoration.
      manual(ui, '3.3.11');
      const edited = JSON.parse(await ui.readText(ui.saveProject()));
      await file(ui, 'fileIno', 'mqtt.i2u.json', Buffer.from(JSON.stringify(edited)));
      assert.equal(core(), '3.3.11');
      assert.match(report(), /Профиль из сохранённого проекта/);
      assert.equal(ui.generate(), null);
      assert.match(ui.status().text, /ESP8266 Core 3\.1\.2/);
    } else console.log('SKIP MQTT.ubl: set INO2UBI_MQTT_UBL to the native reference');
  } finally { ui.close(); }
}

(async () => {
  const win = loadProduction();
  let metadataUbi;
  try {
    win.TextDecoder = TextDecoder;
    sourceCases(win.ino2ubiPlatformDetection);
    metadataUbi = makeUbiCases(win);
  } finally { win.close(); }
  await uiCases(metadataUbi);
  console.log('PASS platform detection: source and native metadata, conditional branches, UI selection and restored projects');
})().catch(error => { console.error(error); process.exitCode = 1; });
