const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');
const { root } = require('./lib/load');

(async () => {
  const ui = await openApp(), { win, $ } = ui;
  try {
    const compat = win.ino2ubiCompat, adapt = win.ino2ubiPlatformAdaptation;
    const old = compat.profileForCore('2.0.17'), modern = compat.profileForCore('3.3.11');
    const origin = profile => ({ board: profile.board, id: profile.id });
    const forward = (source, options) => adapt.plan(source, origin(old), modern, options);
    const backward = source => adapt.plan(source, origin(modern), old);
    const sketch = (setup, loop = '', headers = '#include <Arduino.h>', globals = '') =>
      headers + '\n' + globals + '\nvoid setup(){' + setup + '}\nvoid loop(){' + loop + '}\n';
    const pwm = sketch('ledcSetup(0,1000,8);ledcAttachPin(2,0);', 'ledcWrite(0,Duty);',
      '#include <Arduino.h>', 'int Duty=128; // par: Duty\nint Show=1; // par: Show\nbool Online=false; // out: Online | visible: Show >= 1');
    const converted = forward(pwm);
    assert.equal(converted.edits.length, 3, JSON.stringify(converted.diagnostics));
    assert.match(converted.output, /ledcAttachChannel\(2, 1000, 8, 0\)/);
    assert.match(backward(converted.output).output, /ledcSetup\(0, 1000, 8\); ledcAttachPin\(2, 0\)/);
    assert.match(backward(converted.output.replace('ledcWriteChannel(0,Duty)', 'ledcWrite(2,Duty)')).output, /ledcWrite\(0,Duty\)/);
    const blocked = [pwm.replace('1000', 'frequency'), pwm.replace('ledcWrite(0,Duty);', 'if (ledcWrite(0,Duty)) {}'),
      pwm.replace('ledcAttachPin(2,0);', 'ledcAttachPin(2,0);ledcAttachPin(4,0);'),
      pwm.replace('ledcWrite(0,Duty);', 'ledcWrite(0,Duty);analogWrite(4,128);'),
      pwm.replace('#include <Arduino.h>', '#include <Arduino.h>\n#include <UnknownPWM.h>'),
      pwm.replace('ledcSetup(0,1000,8);', '\n#if ESP_ARDUINO_VERSION_MAJOR == 2\nledcSetup(0,1000,8);\n#endif\n')];
    for (const source of blocked) assert.equal(forward(source).output, source);
    assert.equal(forward(pwm, { allowEdits: false }).output, pwm);
    const guarded = '#include <Arduino.h>\nvoid setup(){\n#if ESP_ARDUINO_VERSION_MAJOR == 2\n' +
      'ledcSetup(0,1000,8);ledcAttachPin(2,0);\n#else\nledcAttachChannel(2,1000,8,0);\n#endif\n}' +
      '\nvoid loop(){\n#if ESP_ARDUINO_VERSION_MAJOR == 2\nledcWrite(0,128);\n#else\nledcWriteChannel(0,128);\n#endif\n}';
    assert.equal(forward(guarded).output, guarded);
    assert.deepEqual(Array.from(forward(guarded).diagnostics), []);
    assert.deepEqual(Array.from(backward(guarded).diagnostics), []);
    console.log('PASS atomic LEDC both directions, ambiguity and inactive branches');

    const address = sketch('std::string mac=addr.toString();', '', '#include <BLEDevice.h>', 'BLEAddress addr;');
    assert.match(forward(address).output, /addr.toString\(\).c_str\(\)/);
    const chained = sketch('std::string mac=device.getAddress().toString();', '', '#include <BLEDevice.h>', 'BLEAdvertisedDevice device;');
    assert.match(forward(chained).output, /device.getAddress\(\).toString\(\).c_str\(\)/);
    const newAddress = address.replace('std::string', 'String');
    assert.match(backward(newAddress).output, /addr.toString\(\).c_str\(\)/);
    const guardedAddress = sketch('std::string mac=addr.toString();', '', '#include <BLEDevice.h>',
      '#if ESP_ARDUINO_VERSION_MAJOR == 2\nBLEAddress addr;\n#else\nstruct Custom{std::string toString();}; Custom addr;\n#endif');
    assert.equal(forward(guardedAddress).output, guardedAddress);
    const scan = sketch('BLEScanResults result=scanner->start(2,false);', '', '#include <BLEDevice.h>\n#include <BLEScan.h>', 'BLEScan *scanner;');
    assert.equal(forward(scan).output, scan);
    assert.ok(forward(scan).diagnostics.some(i => i.kind === 'manual'));
    console.log('PASS BLE address values both directions, scan lifetime manual');

    const udp = sketch('udp.flush();', '', '#include <WiFi.h>', 'WiFiUDP udp;');
    assert.equal(backward(forward(udp).output).output, udp);
    const server = sketch('server.available();', '', '#include <WiFi.h>', 'WiFiServer server(80);');
    assert.match(forward(server).output, /server.accept\(\)/);
    assert.equal(backward(forward(server).output).edits.length, 0);
    const client = sketch('client.flush();', '', '#include <WiFi.h>', 'WiFiClient client;');
    assert.equal(forward(client).output, client);
    assert.ok(forward(client).diagnostics.some(i => i.kind === 'manual'));
    const callback = sketch('esp_now_register_send_cb(sent);', '', '#include <esp_now.h>',
      'void sent(const uint8_t* mac, esp_now_send_status_t status){(void)status;}');
    assert.match(forward(callback).output, /const esp_now_send_info_t\* mac/);
    assert.equal(backward(forward(callback).output).output, callback);
    const recv = sketch('esp_now_register_recv_cb(received);', '', '#include <esp_now.h>',
      'void received(const uint8_t* mac, const uint8_t* data, int len){(void)data;(void)len;}');
    assert.match(forward(recv).output, /const esp_now_recv_info_t\* mac/);
    assert.equal(backward(forward(recv).output).output, recv);
    const used = callback.replace('(void)status;', '(void)mac;');
    assert.equal(forward(used).output, used);
    const timer = sketch('timerBegin(0,80,true);');
    assert.equal(forward(timer).output, timer);
    assert.ok(forward(timer).diagnostics.some(i => i.kind === 'manual'));
    const reverseTimer = sketch('timerBegin(1000000);');
    assert.equal(backward(reverseTimer).output, reverseTimer);
    assert.ok(backward(reverseTimer).diagnostics.some(i => i.kind === 'manual'));
    const adc = sketch('analogSetClockDiv(2);');
    assert.equal(forward(adc).output, adc);
    assert.ok(forward(adc).diagnostics.some(i => i.kind === 'manual'));
    const reverseRmt = sketch('rmtWriteAsync(2,data,1);');
    assert.equal(backward(reverseRmt).output, reverseRmt);
    assert.ok(backward(reverseRmt).diagnostics.some(i => i.kind === 'manual'));
    const i2s = sketch('', '', '#include <ESP_I2S.h>');
    assert.ok(backward(i2s).diagnostics.some(i => i.kind === 'manual'));
    console.log('PASS UDP, ESP-NOW callbacks, manual timer');

    const fixture = file => fs.readFileSync(path.join(root, file));
    const project = file => {
      const model = win.ino2ubiReverseParser.parse(fixture(file));
      const result = win.ino2ubiReverseProject.project(model, win.ino2ubiReverseProject.choices(model)[0],
        { filename: path.basename(file), core: '2.0.17' });
      return (result.workspace ?? result.package.blocks[0].workspace).source;
    };
    const sources = [project('examples/BLE_MAC_Presence.ubi'), fixture('tests/ble_presence_reference.ino').toString('utf8'),
      fixture('examples/CascadeLine10_v15.ino').toString('utf8'),
      project('examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubi'),
      project('examples/stage18.8.3.3/Stage18833_ESP_NOW_ESP32.ubi')];
    for (const source of sources) assert.equal(forward(source, { allowEdits: false }).output, source);
    assert.equal(forward(sources[1]).output, sources[1]);
    assert.equal(forward(sources[2]).output, sources[2]);
    console.log('PASS BLE fixtures, CascadeLine10, native MQTT and ESP-NOW protection');

    const select = core => { $('coreVersion').value = core; $('coreVersion').dispatchEvent(new win.Event('change')); };
    ui.code = pwm;
    ui.parse();
    select('3.3.11');
    assert.equal($('btnAdaptCode').hidden, false);
    const before = JSON.parse(await ui.readText(ui.saveProject()));
    $('btnAdaptCode').click();
    assert.equal($('adaptationPreview').hidden, false, ui.status().text);
    assert.equal($('btnApplyAdaptation').disabled, false, $('adaptationIssues').textContent);
    assert.equal($('codeInput').value, pwm);
    $('btnCancelAdaptation').click();
    assert.equal($('codeInput').value, pwm);
    $('btnAdaptCode').click();
    $('btnApplyAdaptation').click();
    assert.equal($('adaptationPreview').hidden, true, $('adaptationStatus').textContent);
    assert.match($('codeInput').value, /ledcAttachChannel/);
    const saved = JSON.parse(await ui.readText(ui.saveProject()));
    assert.deepEqual(saved.parsed.variables, before.parsed.variables);
    assert.deepEqual(saved.parsed.conditions, before.parsed.conditions);
    const exported = ui.generate();
    assert.ok(exported, ui.status().text);
    const xml = await ui.readUbi(exported);
    assert.match(xml, /ledcAttachChannel/);
    assert.match(xml, /ledcWriteChannel/);
    $('status').textContent = '';
    await ui.openProjectFile('adapted.i2u.json', JSON.stringify(saved));
    assert.match(ui.status().text, /Открыт проект/);
    $('btnUndoAdaptation').click();
    assert.equal($('codeInput').value, pwm);
    console.log('PASS existing preview, cancel, confirm, JSON reopen and undo');

    select('3.3.11');
    const quick = Array.from(win.document.querySelectorAll('.diagnostic-fix'));
    assert.ok(quick.length, ui.diagnostics());
    quick[0].click();
    assert.equal($('quickFixPreview').hidden, false);
    $('cancelQuickFix').click();
    assert.equal($('codeInput').value, pwm);
    quick[0].click();
    $('applyQuickFix').click();
    assert.match($('codeInput').value, /ledcAttachChannel/);
    $('undoQuickFix').click();
    assert.equal($('codeInput').value, pwm);
    console.log('PASS diagnostic Quick Fix group, cancel, apply and undo');

    $('btnClear').click();
    ui.code = converted.output;
    ui.parse();
    select('2.0.17');
    $('btnAdaptCode').click();
    assert.equal($('btnApplyAdaptation').disabled, false, $('adaptationIssues').textContent);
    $('btnApplyAdaptation').click();
    assert.match($('codeInput').value, /ledcSetup/);
    assert.ok(ui.generate(), ui.status().text);
    $('btnUndoAdaptation').click();
    assert.equal($('codeInput').value, converted.output);

    $('btnClear').click();
    ui.code = sketch('', '', '#include <WiFi.h>');
    ui.parse();
    select('3.3.11');
    assert.equal($('btnAdaptCode').hidden, true);

    $('btnClear').click();
    ui.code = udp;
    ui.parse();
    select('3.3.11');
    assert.equal($('btnAdaptCode').hidden, false);
    $('btnAdaptCode').click();
    assert.equal($('adaptationPreview').hidden, false, ui.status().text);
    assert.equal($('btnApplyAdaptation').disabled, true);
    assert.equal($('adaptationSourceChoice').hidden, false);
    assert.equal($('adaptationSourceCore').value, '');
    assert.equal($('codeInput').value, udp);
    $('btnCancelAdaptation').click();
    $('btnAdaptCode').click();
    assert.equal($('btnApplyAdaptation').disabled, true);
    assert.equal($('adaptationSourceCore').value, '');
    $('adaptationSourceCore').value = old.id;
    $('adaptationSourceCore').dispatchEvent(new win.Event('change'));
    assert.equal($('btnApplyAdaptation').disabled, false, $('adaptationIssues').textContent);
    assert.equal($('codeInput').value, udp);
    $('btnApplyAdaptation').click();
    assert.match($('codeInput').value, /udp.clear/);
    const explicitSaved = JSON.parse(await ui.readText(ui.saveProject()));
    $('status').textContent = '';
    await ui.openProjectFile('explicit-source.i2u.json', JSON.stringify(explicitSaved));
    assert.match(ui.status().text, /Открыт проект/);
    $('btnUndoAdaptation').click();
    assert.equal($('codeInput').value, udp);
    console.log('PASS explicit source Core selection for an ambiguous standalone sketch');

    async function checkNative(file) {
      $('btnClear').click();
      $('status').textContent = '';
      select('2.0.17');
      const bytes = fixture(file);
      Object.defineProperty($('fileUbi'), 'files', { value: [{ name: path.basename(file),
        arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i = 0; i < 250 && $('ubiPicker').hidden && !$('codeInput').value.includes('void loop') && !ui.status().error; i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      if (!$('ubiPicker').hidden) $('btnImportUbi').click();
      const source = $('codeInput').value;
      assert.match(source, /void loop/);
      select('3.3.11');
      if (!$('btnAdaptCode').hidden) {
        $('btnAdaptCode').click();
        assert.equal($('btnApplyAdaptation').disabled, true);
        assert.equal($('adaptationSourceChoice').hidden, true);
        $('btnCancelAdaptation').click();
      }
      assert.equal($('codeInput').value, source);
    }
    await checkNative('examples/BLE_MAC_Presence.ubi');
    await checkNative('examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubi');
    await checkNative('examples/stage18.8.3.3/Stage18833_ESP_NOW_ESP32.ubi');
    console.log('PASS actual native imports: BLE, MQTT and ESP-NOW are protected');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
