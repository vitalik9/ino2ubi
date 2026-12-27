'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

(async () => {
  const ui = await openApp(), { win, $ } = ui;
  try {
    const compat = win.ino2ubiCompat, platform = win.ino2ubiPlatformCompatibility;
    const profile = compat.profileForCore('3.3.11');
    const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
    const check = (source, target = profile, settings = {}) =>
      Array.from(platform.analyze(source, win.parseArduinoCode(source), target, settings).issues);
    const api = issues => issues.filter(issue => issue.code === 'PLATFORM-API');
    const errors = issues => issues.filter(issue => issue.severity === 'error');
    const expect = (issues, pattern, severity = 'error') => {
      const issue = issues.find(i => i.severity === severity && pattern.test(i.message));
      assert.ok(issue, JSON.stringify(issues.map(i => [i.severity, i.message])));
      assert.ok(Number.isInteger(issue.offset) && issue.offset >= 0, issue.message);
      assert.match(issue.message, /3\.3\.11/);
      assert.ok(issue.advice);
      return issue;
    };
    const sketch = (body, headers = '#include <Arduino.h>', globals = '') =>
      headers + '\n' + globals + '\nvoid setup() {\n' + body + '\n}\nvoid loop() {}';
    const fixture = file => fs.readFileSync(path.join(root, file));
    const project = file => {
      const model = reader.parse(fixture(file));
      const choice = reverse.choices(model)[0];
      return { model, ...reverse.project(model, choice, { filename: path.basename(file), core: '3.3.11' }) };
    };

    const ble = project('examples/BLE_MAC_Presence.ubi').workspace.source;
    const reference = fixture('tests/ble_presence_reference.ino').toString('utf8');
    for (const source of [ble, reference]) {
      assert.match(source, /BLEAdvertisedDeviceCallbacks/);
      const result = check(source);
      assert.deepEqual(errors(result), [], JSON.stringify(result));
      assert.ok(!api(result).some(issue => /BLEScan::start.*не подтверждена|onResult.*несовместим|callback.*несовместим/.test(issue.message)));
    }
    const headers = '#include <BLEDevice.h>\n#include <BLEScan.h>\n#include <BLECharacteristic.h>';
    const badBle = sketch([
      'BLEScanResults r = scanner->start(2, false);',
      'scanner->start(2, badComplete, false);',
      'std::string value = characteristic->getValue();',
      'characteristic->setValue(value);'
    ].join('\n'), headers, 'BLEScan *scanner;\nBLECharacteristic *characteristic;\n' +
      'void badComplete(BLEScanResults* results) {}\n' +
      'class Bad : public BLEAdvertisedDeviceCallbacks { void onResult(BLEAdvertisedDevice* d) override {} };');
    const badBleIssues = api(check(badBle));
    for (const pattern of [/scanner->start.*BLEScanResults\*/, /scanner->start.*Тип аргумента.*callback/,
      /characteristic->getValue.*std::string/, /characteristic->setValue.*std::string/, /onResult.*несовместима/])
      expect(badBleIssues, pattern);
    const goodBle = sketch('BLEScanResults *r = scanner->start(2, false);\nscanner->start(2, complete, false);\n' +
      'String value = characteristic->getValue();\nstd::string compatible = characteristic->getValue().c_str();', headers,
      'BLEScan *scanner;\nBLECharacteristic *characteristic;\nvoid complete(BLEScanResults results) {}\n' +
      'class Good : public BLEAdvertisedDeviceCallbacks { void onResult(const BLEAdvertisedDevice d) override {} };');
    assert.deepEqual(errors(check(goodBle)), []);
    const scanDirect = sketch('BLEScanResults result = BLEDevice::getScan()->start(2);', headers);
    expect(api(check(scanDirect)), /BLEDevice::getScan\(\)->start.*BLEScanResults\*/);
    const address = sketch('std::string mac = device.getAddress().toString();', headers, 'BLEAdvertisedDevice device;');
    expect(api(check(address)), /getAddress.*toString.*std::string/);
    const boolScan = sketch('bool keep = false; BLEScanResults *result = scanner->start(2, keep);', headers, 'BLEScan *scanner;');
    assert.deepEqual(api(check(boolScan)), []);
    console.log('PASS original BLE_MAC_Presence reconstruction, BLE_Presence, scan overloads, types and callback signatures');

    const oldPwm = sketch('ledcSetup(0,1000,8);\nledcAttachPin(2,0);\nledcWrite(0,5);\n' +
      'timerBegin(0,80,true);\ntimerAlarmWrite(timer,100,true);\ntimerAlarmEnable(timer);\nanalogWriteFrequency(1000);');
    const oldPwmIssues = api(check(oldPwm));
    for (const pattern of [/ledcSetup/, /ledcAttachPin/, /timerBegin/, /timerAlarmWrite/, /timerAlarmEnable/, /analogWriteFrequency/])
      expect(oldPwmIssues, pattern);
    const gpio = expect(oldPwmIssues, /ledcWrite.*канал LEDC/, 'warning');
    assert.equal(oldPwm.slice(gpio.offset, gpio.offset + 9), 'ledcWrite');
    const twice = sketch('ledcSetup(0,1,8);\nledcSetup(1,1,8);');
    assert.deepEqual(api(check(twice)).filter(i => i.severity === 'error').map(i => i.offset),
      [twice.indexOf('ledcSetup'), twice.lastIndexOf('ledcSetup')]);
    const newPwm = sketch('ledcAttach(2,1000,8);\nledcWrite(2,5);\nledcWriteChannel(0,5);\n' +
      'timerBegin(1000000);\ntimerAlarm(timer,100,true,0);\nanalogWriteFrequency(2,1000);');
    assert.deepEqual(api(check(newPwm)), []);
    for (const file of ['examples/FIX38_PWM_COMPILE.ino', 'examples/FIX37_API_VALID_TIMER.ino'])
      assert.deepEqual(errors(check(fixture(file).toString('utf8'))), []);
    console.log('PASS PWM/timer removed APIs, changed arity, GPIO semantics, exact locations and FLProg wrappers');

    const peripherals = sketch('analogSetClockDiv(2);\nadcAttachPin(4);\nanalogSetVRefPin(5);\nanalogReadRaw(4);\n' +
      'rmt_obj_t* obj;\nrmtInit(4,true,RMT_MEM_NUM_BLOCKS_1,1000000);\nrmtSetTick(obj,100);\n' +
      'rmtWrite(obj,data,4);\naudio.begin(0,44100,16);', '#include <ESP_I2S.h>', 'I2SClass audio;');
    for (const pattern of [/analogSetClockDiv/, /adcAttachPin/, /analogSetVRefPin/, /analogReadRaw/, /rmt_obj_t/,
      /rmtInit/, /rmtSetTick/, /rmtWrite/, /audio.begin/])
      expect(api(check(peripherals)), pattern);
    const supported = sketch('analogRead(4); analogReadResolution(12);\n' +
      'rmtInit(5,RMT_TX_MODE,RMT_MEM_NUM_BLOCKS_1,1000000);\nrmtWriteAsync(5,data,4);\n' +
      'audio.begin(I2S_MODE_STD,44100,I2S_DATA_BIT_WIDTH_16BIT,I2S_SLOT_MODE_STEREO);', '#include <ESP_I2S.h>', 'I2SClass audio;');
    assert.deepEqual(api(check(supported)), []);
    expect(api(check(sketch('', '#include <driver/i2s.h>'))), /I2S API не подтверждена/, 'warning');
    console.log('PASS ADC, RMT and I2S exact tagged API, unresolved legacy driver');

    const network = sketch('client.flush(); server.available(); server.write(1);\n' +
      'esp_now_register_recv_cb(oldRecv); esp_now_register_send_cb(oldSend);',
      '#include <WiFi.h>\n#include <esp_now.h>', 'WiFiClient client; WiFiServer server;\n' +
      'void oldRecv(const uint8_t* mac,const uint8_t* data,int len){}\n' +
      'void oldSend(const uint8_t* mac,esp_now_send_status_t status){}');
    const networkIssues = api(check(network));
    for (const pattern of [/server.write/, /esp_now_register_recv_cb.*несовместим/, /esp_now_register_send_cb.*несовместим/])
      expect(networkIssues, pattern);
    expect(networkIssues, /client.flush/, 'warning');
    expect(networkIssues, /server.available/, 'warning');
    const udp = api(check(sketch('udp.flush();', '#include <WiFiUdp.h>', 'WiFiUDP udp;')));
    expect(udp, /UDP flush.*всё ещё вызывает clear/, 'warning');
    assert.ok(!udp.some(issue => /больше не очищает/.test(issue.message)));
    const goodNow = sketch('esp_now_register_recv_cb(onRecv); esp_now_register_send_cb(onSend);',
      '#include <esp_now.h>', 'void onRecv(esp_now_recv_info_t const* info,const uint8_t* data,int len){}\n' +
      'void onSend(const wifi_tx_info_t* info,esp_now_send_status_t status){}');
    assert.deepEqual(errors(check(goodNow)), []);
    const nativeNow = project('examples/stage18.8.3.3/Stage18833_ESP_NOW_ESP32.ubi');
    assert.equal(nativeNow.model.format, 'professional');
    const nativeNode = nativeNow.workspace ?? nativeNow.package.blocks[0].workspace;
    const nativePreview = reverse.generationPreview(nativeNow.model, nativeNow.model.blocks[0].key, nativeNode,
      {}, 'ESP32', true, true, true, true, true);
    assert.ok(nativePreview.inactive.length > 0);
    assert.ok(nativePreview.unresolved.length > 0, 'Known unresolved native controller conditions must not be treated as active');
    // The actual ESP-NOW block requires native placement context. Never concatenate its Send/Rec alternatives.
    console.log('PASS WiFi/Network semantics and ESP-NOW IDF 5.5.5 callbacks, existing native ESP-NOW fixture');

    const mqttSource = sketch('', '#include <AsyncMqttClient.h>\n#include <ESPAsyncWebServer.h>\n#include <AsyncTCP.h>');
    const reports = check(mqttSource).filter(issue => issue.code === 'PLATFORM-LIBRARY-3311');
    assert.equal(reports.length, 3);
    for (const issue of reports) assert.match(issue.message, /Совместимость не подтверждена/);
    assert.match(reports.find(issue => issue.message.includes('<ESPAsyncWebServer.h>')).message, /1\.2\.3.*Mbed TLS/);
    const nested = text => new win.TextEncoder().encode(text);
    const provider = { directory: { name: 'WebFork', entries: [
      { name: 'library', extension: '.properties', bytes: nested('name=WebFork\nversion=9.5.0\narchitectures=esp32\ndepends=AsyncTCP (>= 3.0.0)') },
      { name: 'ESPAsyncWebServer', extension: '.h', bytes: nested('#include <AsyncTCP.h>') },
      { name: 'WebAuthentication', extension: '.cpp', bytes: nested('#if defined(ESP32)\nvoid f() { mbedtls_md5_starts_ret(&ctx); }\n#endif') }
    ] } };
    const bundled = check(sketch('', '#include <ESPAsyncWebServer.h>'), profile, { embeddedLibraries: [provider] });
    const actual = bundled.find(issue => issue.code === 'PLATFORM-LIBRARY-3311');
    assert.match(actual.message, /WebFork.*9\.5\.0.*ESP32.*AsyncTCP.*mbedtls_md5_starts_ret/);
    assert.doesNotMatch(actual.message, /справочный пакет ESPAsyncWebServer 1\.2\.3/);
    const mqtt = project('examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubi');
    const mqttNode = mqtt.workspace ?? mqtt.package.blocks[0].workspace;
    const mqttPreview = reverse.generationPreview(mqtt.model, mqtt.model.blocks[0].key, mqttNode,
      {}, 'ESP32', true, true, true, true, true);
    assert.ok(mqttPreview.inactive.length > 0);
    assert.equal(mqttPreview.unresolved.length, 0);
    assert.equal(mqttPreview.diagnostics.length, 0);
    assert.match(mqttPreview.source, /AsyncMqttClient/);
    const mqttIssues = check(mqttPreview.source, profile, { embeddedLibraries: mqtt.model.blocks[0].libraries });
    assert.ok(mqttIssues.some(issue => issue.code === 'PLATFORM-LIBRARY-3311' && /AsyncMqttClient/.test(issue.message)), JSON.stringify(mqttIssues));
    assert.ok(!mqttIssues.some(issue => issue.code === 'PLATFORM-LIBRARY-ALTERNATIVE' || issue.comparison?.status === 'compatible'));
    const inactiveTransport = check(sketch('', '#if 0\n#include <AsyncTCP.h>\n#include <ESPAsyncWebServer.h>\n#endif'));
    assert.ok(!inactiveTransport.some(issue => issue.code === 'PLATFORM-LIBRARY-3311'));
    console.log('PASS MQTT/AsyncTCP/ESPAsyncWebServer version/provider and dependencies, attached Mbed TLS evidence');

    const conditional = sketch('#if ESP_ARDUINO_VERSION_MAJOR == 2\nledcSetup(0,1000,8);\ntimerBegin(0,80,true);\n' +
      '#elif ESP_ARDUINO_VERSION_MAJOR >= 3\nledcAttach(2,1000,8);\nledcWrite(2,5);\ntimerBegin(1000000);\n#endif\n' +
      '#if 0\nanalogReadRaw(1);\n#endif');
    assert.deepEqual(api(check(conditional)), []);
    assert.deepEqual(api(check(conditional, compat.profileForCore('2.0.17'))).filter(i => i.severity === 'error'), []);
    assert.ok(!win.ino2ubiEsp32.checkEsp32Core3311(conditional, win.parseArduinoCode(conditional)).errors.length);
    const unknown = sketch('#ifdef EXTERNAL_FEATURE\nadcAttachPin(1);\n#endif');
    expect(api(check(unknown)), /adcAttachPin.*ESP32 Core 3\.3\.11/, 'warning');
    assert.equal(errors(check(unknown)).length, 0);
    const shadowed = sketch('ledcSetup(1); Local server; server.write(1);', '#include <WiFi.h>',
      'void ledcSetup(int x){}\nclass Local {public: void write(int x){} };');
    assert.deepEqual(api(check(shadowed)), []);
    assert.deepEqual(api(check(sketch('const char* s = "ledcSetup(1)"; // adcAttachPin(1)'))), []);
    console.log('PASS active/unknown/inactive branches, user-defined functions, strings and comments');

    const cascade = fixture('examples/CascadeLine10_v15.ino').toString('utf8');
    assert.deepEqual(errors(check(cascade)), []);
    assert.deepEqual(api(check(cascade)), []);
    const old8266 = check(sketch('analogWriteFreq(1000); timer1_write(80);', '#include <ESP8266WiFi.h>'), compat.profileForCore('3.1.2'));
    assert.ok(!old8266.some(issue => /3\.3\.11|LIBRARY-3311/.test(issue.message)));
    const old32 = check(sketch('ledcSetup(0,1000,8); ledcAttachPin(2,0); ledcWrite(0,5);'), compat.profileForCore('2.0.17'));
    assert.deepEqual(errors(old32), []);
    assert.ok(!old32.some(issue => /3\.3\.11|LIBRARY-3311/.test(issue.message)));
    console.log('PASS CascadeLine10 and isolation of the two reference profiles');

    ui.code = oldPwm; ui.parse();
    $('coreVersion').value = '3.3.11'; $('coreVersion').dispatchEvent(new win.Event('change'));
    assert.match(ui.diagnostics(), /ledcSetup.*3\.3\.11/s);
    assert.match(ui.diagnostics(), /строка/);
    assert.equal($('codeInput').value, oldPwm);
    assert.equal(ui.generate(), null);
    console.log('PASS UI diagnostics, export rejection on confirmed errors and unchanged source');

    async function nativeFile(name, bytes) {
      $('btnClear').click(); $('status').textContent = '';
      selectCore('2.0.17');
      Object.defineProperty($('fileUbi'), 'files', { value: [{ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i = 0; i < 250 && $('ubiPicker').hidden && !$('codeInput').value.includes('void loop') && !ui.status().error; i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      if (!$('ubiPicker').hidden) $('btnImportUbi').click();
      assert.match($('codeInput').value, /void loop/);
      selectCore('3.3.11');
      $('btnCheckEsp32').click();
    }
    function selectCore(core) {
      $('coreVersion').value = core;
      $('coreVersion').dispatchEvent(new win.Event('change'));
    }
    await nativeFile('Stage18832_MQTT_ESP32.ubi', fixture('examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubi'));
    assert.match(ui.diagnostics(), /AsyncMqttClient.*3\.3\.11.*Совместимость не подтверждена/s);
    await nativeFile('Stage18833_ESP_NOW_ESP32.ubi', fixture('examples/stage18.8.3.3/Stage18833_ESP_NOW_ESP32.ubi'));
    assert.match(ui.diagnostics(), /Совместимость нативных условных секций не подтверждена/);
    console.log('PASS native MQTT generation context and unresolved ESP-NOW conditional sections in the editor');
  } finally {
    ui.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
