'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { root, loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');
const { parseUbi } = require('./lib/ubi');

const profileId = 'esp8266-arduino-3.1.2';
const sketch = [
  '#include <Arduino.h>',
  '#include <ESP8266WiFi.h>',
  '#include <Ticker.h>',
  'bool Sample = false; // in',
  'byte Strength = 0; // out',
  'float Scale = 1.5f; // par',
  'uint32_t SampleCount = 0;',
  'bool networkAvailable() { return WiFi.status() == WL_CONNECTED; }',
  'void setup() {}',
  'void loop() { if (Sample) { ++SampleCount; Strength = networkAvailable() ? byte(Scale) : 0; } }'
].join('\n');

function checkProfiles() {
  const win = loadProduction();
  try {
    const { ino2ubiEsp8266: esp8266, ino2ubiEsp32: esp32, ino2ubiCompat: compat } = win;
    const check = (code, options) => esp8266.check(code, win.parseArduinoCode(code), options);
    const body = (stmt, include = '') => include + '\nvoid setup() { ' + stmt + ' }\nvoid loop() {}';
    assert.equal(esp8266.target.id, profileId);
    assert.equal(compat.restoreSettings({}).targetProfile, 'esp32-arduino-2.0.17');
    for (const id of [profileId, 'esp32-arduino-2.0.17', 'esp32-arduino-3.3.11']) {
      assert.equal(compat.restoreSettings({ targetProfile: id }).targetProfile, id);
    }
    assert.equal(compat.profileForId(profileId).core, '3.1.2');
    assert.equal(compat.restoreSettings({ targetProfile: 'esp8266-arduino-2.7.4' }).targetProfile, 'esp32-arduino-2.0.17');
    assert.deepEqual(Array.from(check(sketch).errors), []);
    assert.deepEqual(Array.from(check(body('analogWriteRange(255); analogWriteFreq(1000); analogWrite(5, 127); pinMode(16, INPUT_PULLDOWN_16);')).errors), []);
    assert.deepEqual(Array.from(check(body('esp_now_add_peer(mac, 1, 0, nullptr, 0);', '#include <espnow.h>')).errors), []);
    assert.match(check(body('esp_now_add_peer(&peer);')).errors.join('\n'), /принимает 5/);
    assert.deepEqual(Array.from(check(body('timer1_write((100));')).errors), []);
    assert.match(check(body('esp_now_recv_info_t info; ledcWrite(0, 128); pinMode(5, INPUT_PULLDOWN);')).errors.join('\n'), /esp_now_recv_info_t[\s\S]*ledcWrite[\s\S]*INPUT_PULLDOWN/);
    const sharedTimer = check(body('timer1_enable(TIM_DIV16, TIM_EDGE, TIM_LOOP);'), { multiple: true });
    assert.match(sharedTimer.warnings.join('\n'), /единственный timer1/);
    assert.deepEqual(Array.from(sharedTimer.errors), []);
    assert.deepEqual(Array.from(check(body('timer1_enable(TIM_DIV16, TIM_EDGE, TIM_LOOP);')).errors), []);
    for (const header of ['WiFi.h', 'Preferences.h', 'freertos/FreeRTOS.h', 'BLEDevice.h', 'HTTPClient.h']) {
      assert.match(check(body('', '#include <' + header + '>')).errors[0], /ESP8266-LIBRARY/);
    }
    assert.match(check(body('', '#include "WiFi.h"')).warnings[0], /ESP8266-LIBRARY/);
    assert.deepEqual(Array.from(check(body('const char* sample = "ledcWrite(0,1);"; /* INPUT_PULLDOWN */', '// #include <WiFi.h>')).errors), []);
    assert.deepEqual(Array.from(check('void timerBegin(int a) { (void)a; }\n' + body('timerBegin(4);')).errors), []);
    assert.match(check('double Reading = 0; // out\n' + body('')).errors.join('\n'), /FloatDataType/);
    assert.deepEqual(Array.from(check('double Accumulator = 0;\n' + body('')).errors), []);
    assert.match(check('float Large = 3.5e38; // par\nchar Negative = -1; // par\n' + body('')).errors.join('\n'),
      /Large[\s\S]*Negative/);
    assert.match(check('float Tiny = 1e-500; // par\n' + body('')).errors[0], /округления до нуля/);
    assert.deepEqual(Array.from(check('float Zero = 0e-500; // par\n' + body('')).errors), []);
    assert.deepEqual(Array.from(check('char Valid = 255; // par\n' + body('')).errors), []);
    const audit = win.ino2ubiLibraryAudit;
    assert.equal(audit.analyze(['#include <ESP8266WiFi.h>'], { targetProfile: profileId }).includes[0].status, 'core');
    assert.equal(audit.analyze(['#include <Preferences.h>']).includes[0].status, 'core');
    assert.notEqual(audit.analyze(['#include <Preferences.h>'], { targetProfile: profileId }).includes[0].status, 'core');
    const s2 = body('ledcSetup(0, 5000, 8); ledcAttachPin(2, 0);', '#include <WiFi.h>');
    const s3 = body('ledcAttach(2, 5000, 8);', '#include <WiFi.h>');
    for (const [core, supported, rejected] of [['2.0.17', s2, s3], ['3.3.11', s3, s2]]) {
      if (process.env.ESP32_CORE && core !== process.env.ESP32_CORE) continue;
      const esp32Check = source => esp32.checkEsp32Core(source, win.parseArduinoCode(source), core);
      assert.equal(esp32Check(supported).ok, true);
      assert.equal(esp32Check(rejected).ok, false);
      assert.equal(esp32Check(sketch).ok, false);
      assert.equal(check(supported).ok, false);
    }
  } finally { win.close(); }
}

function compileWithLocalCore(ubi) {
  const found = require('./lib/compilers').esp8266Core();
  if (!found) {
    console.log('SKIP local ESP8266 GCC/core: set INO2UBI_FLPROG or INO2UBI_PACKAGES');
    return false;
  }
  const {packageDir, compiler} = found;
  const core = path.join(packageDir, 'hardware', 'esp8266', '3.1.2');
  assert.match(fs.readFileSync(path.join(core, 'platform.txt'), 'utf8'), /^version=3\.1\.2\s*$/m);
  const includes = [path.join(core, 'cores', 'esp8266'), path.join(core, 'variants', 'nodemcu'),
    path.join(core, 'tools', 'sdk', 'include'), path.join(core, 'tools', 'sdk', 'lwip2', 'include'),
    path.join(core, 'tools', 'sdk', 'libc', 'xtensa-lx106-elf', 'include'),
    ...['ESP8266WiFi', 'Ticker'].map(lib => path.join(core, 'libraries', lib, 'src'))];
  const suffixes = ['A', 'B'];
  const declarations = suffixes.map(suffix => 'bool io_En' + suffix + ' = true, io_Sample' + suffix +
    ' = true; uint8_t io_Strength' + suffix + '; constexpr float par_Scale' + suffix + ' = 1.5f;');
  const body = section => suffixes.map(suffix => ubi.section(section, 'syntax', 'instance', suffix)).join('\n');
  const unit = [
    ubi.section('declare', 'syntax', 'common'), ...declarations, body('declare'), body('function'),
    'static_assert(sizeof(int) == 4 && sizeof(long) == 4 && sizeof(float) == 4 && sizeof(double) == 8);',
    "static_assert(char(-1) == 255);",
    'void setup() {', body('setup'), '}', 'void loop() {', body('loop'), '}'
  ].join('\n');
  const args = ['-fsyntax-only', '-fdiagnostics-color=never', '-std=gnu++17', '-mlongcalls', '-mtext-section-literals',
    '-fno-exceptions', '-fno-rtti', '-D__ets__', '-DICACHE_FLASH', '-U__STRICT_ANSI__', '-D_GNU_SOURCE', '-DESP8266',
    '-DNONOSDK22x_190703=1', '-DF_CPU=80000000L', '-DLWIP_OPEN_SRC', '-DTCP_MSS=536', '-DLWIP_FEATURES=1', '-DLWIP_IPV6=0',
    '-DARDUINO=10819', '-DARDUINO_ARCH_ESP8266',
    '-DARDUINO_ESP8266_NODEMCU_ESP12E', '-DFLP_BOARD_0', '-DMMU_IRAM_SIZE=0x8000', '-DMMU_ICACHE_SIZE=0x8000',
    ...includes.map(dir => '-I' + dir), '-x', 'c++', '-'];
  const result = spawnSync(compiler, args, { input: unit, encoding: 'utf8', timeout: 30000 });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr + '\n' + unit);
  console.log('PASS local ESP8266 GCC: two generated UBI instances, native headers and ABI');
  return true;
}

async function selectCore(ui, core) {
  ui.$('coreVersion').value = core;
  ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
}

async function save(ui) {
  return JSON.parse(await ui.readText(ui.saveProject()));
}

async function reopen(ui, project) {
  ui.$('status').textContent = '';
  await ui.openProjectFile('profile.i2u.json', JSON.stringify(project));
  assert.equal(ui.status().error, false, ui.status().text);
}

async function openUbi(ui, name, bytes, option) {
  const input = ui.$('fileUbi');
  Object.defineProperty(input, 'files', { value: [{ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
  input.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 100 && ui.status().text === 'Чтение UBI/UBL…'; i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  if (option) {
    assert.equal(ui.$('ubiPicker').hidden, false, ui.status().text);
    const entry = [...ui.$('ubiChoice').options].find(choice => choice.textContent.includes(option));
    assert.ok(entry);
    ui.$('ubiChoice').value = entry.value;
    ui.$('btnImportUbi').click();
  }
  assert.match(ui.status().text, /Открыта реконструкция/);
}

async function run() {
  checkProfiles();
  const ui = await openApp();
  try {
    await selectCore(ui, '3.1.2');
    assert.equal(ui.$('btnCheckEsp32').textContent, 'Проверить ESP8266');
    ui.setBlockName('WiFiProbe');
    ui.code = sketch;
    ui.setEn(true);
    ui.setMultiple(true);
    ui.parse();
    assert.equal(ui.status().error, false, ui.status().text);
    const download = ui.generate();
    assert.ok(download, ui.status().text);
    const bytes = await ui.readBytes(download);
    const model = parseUbi(ui.win, await ui.readUbi(download));
    assert.deepEqual(model.inputs.map(({ name, type }) => [name, type]), [['Sample', 'BooleanDataType'], ['En', 'BooleanDataType']]);
    assert.equal(model.outputs[0].type, 'ByteDataType');
    assert.equal(model.params[0].type, 'FloatDataType');
    assert.match(model.section('declare', 'syntax', 'common'), /#include <ESP8266WiFi\.h>/);
    assert.match(model.section('declare', 'display'), /SampleCount_<UID>/);
    const compiledLocalCore = compileWithLocalCore(model);
    let saved = await save(ui);
    assert.equal(saved.settings.targetProfile, profileId);
    await selectCore(ui, process.env.ESP32_CORE || '3.3.11');
    await reopen(ui, saved);
    assert.equal(ui.$('coreVersion').value, '3.1.2');
    assert.equal(ui.$('btnCheckEsp32').textContent, 'Проверить ESP8266');
    const pkg = structuredClone(saved);
    pkg.package = { name: 'WiFiPackage', layout: 'flat', shared: {
      variables: {}, functions: {}, defines: [], commonCode: { declare: 'void incompatible() { ledcWrite(0, 1); }' }
    }, blocks: [{ id: 1, name: 'WiFiProbe', workspace: { source: saved.code, parsedSource: saved.code, state: saved.parsed,
      en: true, multiple: true, core: '3.1.2' } }] };
    await reopen(ui, pkg);
    assert.equal(ui.generate(), null);
    assert.match(ui.diagnostics(), /ESP8266-API.*Пакет «WiFiPackage».*ledcWrite/);
    assert.equal((await save(ui)).package.blocks[0].workspace.targetProfile, profileId);
    await reopen(ui, saved);

    // UBI carries no profile ID. The imported code now supplies the signal.
    await selectCore(ui, '2.0.17');
    await openUbi(ui, 'WiFiProbe.ubi', bytes);
    assert.equal(ui.$('coreVersion').value, '3.1.2');
    await selectCore(ui, '2.0.17');
    assert.equal(ui.generate(), null);
    assert.match(ui.diagnostics(), /\[PLATFORM-LIBRARY\].*ESP8266WiFi\.h.*ESP32 Core 2\.0\.17/);
    await selectCore(ui, '3.1.2');
    assert.ok(ui.generate(), ui.status().text);
    await openUbi(ui, 'WiFiProbe.ubi', bytes);
    saved = await save(ui);
    assert.equal(saved.settings.targetProfile, profileId);
    assert.deepEqual(saved.reverseImport.blockers, []);
    await selectCore(ui, process.env.ESP32_CORE || '3.3.11');
    await reopen(ui, saved);
    assert.equal(ui.$('coreVersion').value, '3.1.2');
    assert.ok(ui.generate(), ui.status().text);

    const withFragment = structuredClone(saved);
    withFragment.parsed.codeParts.push({ name: 'ESP32 fragment', section: 'loop', position: 'insert',
      scope: 'instance', source: 'ledcWrite(0, 128);' });
    await reopen(ui, withFragment);
    assert.equal(ui.generate(), null);
    assert.match(ui.diagnostics(), /ESP8266-API.*ledcWrite/);

    const mqttPath = process.env.INO2UBI_MQTT_UBL || path.join(root, '..', 'FLProg_reference', 'Reverse', 'MQTT.ubl');
    if (process.env.INO2UBI_MQTT_UBL || fs.existsSync(mqttPath)) {
      await openUbi(ui, 'MQTT.ubl', fs.readFileSync(mqttPath), 'Пакет');
      saved = await save(ui);
      assert.equal(saved.settings.targetProfile, profileId);
      assert.equal(saved.package.blocks.length, 3);
      assert.equal(saved.package.reverseImport.links.length, 2);
      for (const node of saved.package.blocks) {
        assert.equal(node.workspace.targetProfile, profileId);
        assert.equal(node.workspace.core, '3.1.2');
      }
      await selectCore(ui, '2.0.17');
      await reopen(ui, saved);
      assert.equal(ui.$('coreVersion').value, '3.1.2');
      assert.equal(ui.generate()?.name, 'MQTT.ubl', ui.status().text);
    } else console.log('SKIP MQTT.ubl: set INO2UBI_MQTT_UBL to the local reference');
    console.log('PASS ESP8266 profile, ESP32 compatibility, UBI export, import and JSON round trips' + (compiledLocalCore ? '; native ESP8266 headers/ABI compile PASS' : '; SKIP native ESP8266 compiler/core')); 
  } finally { ui.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
