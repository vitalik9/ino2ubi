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
    const profile = compat.profileForCore('3.0.0'), catalog = win.ino2ubiLibraryAudit;
    const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
    const sketch = (includes, body = '', declarations = '') =>
      includes + '\n' + declarations + '\nvoid setup(){' + body + '}\nvoid loop(){}\n';
    const check = (source, embeddedLibraries = [], target = profile) =>
      Array.from(platform.analyze(source, win.parseArduinoCode(source), target, { embeddedLibraries }).issues);
    const libraryIssues = issues => issues.filter(i => /^PLATFORM-(?:LIBRARY|API)/.test(i.code));
    const errors = issues => issues.filter(i => i.severity === 'error');
    const expect = (issues, code, pattern, severity) => {
      const issue = issues.find(i => i.code === code && pattern.test(i.message) && (!severity || i.severity === severity));
      assert.ok(issue, JSON.stringify(issues));
      assert.ok(Number.isInteger(issue.offset), JSON.stringify(issue));
      assert.ok(issue.advice, JSON.stringify(issue));
      return issue;
    };
    const nativeHeaders = ['Arduino.h', 'Wire.h', 'SPI.h', 'EEPROM.h', 'HardwareSerial.h', 'Serial.h',
      'HardwareTimer.h', 'stm32f1xx.h', 'stm32f1xx_hal.h', 'stm32f1xx_hal_gpio.h', 'core_cm3.h', 'stm32_def.h',
      'stdint.h', 'string', 'vector', 'avr/pgmspace.h'];
    const native = sketch(nativeHeaders.map(h => '#include <' + h + '>').join('\n'),
      'Wire.begin(); Wire.setClock(100000); SPI.begin(); EEPROM.write(0,1); EEPROM.get(0,value); ' +
      'Serial1.begin(9600); uart.begin(9600,SERIAL_8N1); HardwareTimer timer(TIM2); timer.setOverflow(1000); timer.setCaptureCompare(1, 50); HAL_Delay(1);',
      'int value; Uart uart(PA3, PA2);');
    assert.deepEqual(libraryIssues(check(native)), []);
    const nativeAudit = catalog.analyze(nativeHeaders.map(h => '#include <' + h + '>'), { targetProfile: profile.id });
    assert.ok(nativeAudit.includes.every(h => h.status === 'core'), JSON.stringify(nativeAudit.includes));
    const badApi = sketch('#include <Arduino.h>\n#include <EEPROM.h>\n#include <SPI.h>\n#include <Wire.h>',
      'ledcSetup(0,1000,8); timerBegin(0,80,true); ESP.getEfuseMac(); EEPROM.begin(512); EEPROM.commit(); ' +
      'SPI.begin(1,2,3,4); Wire.setPins(1,2); Serial1.begin(9600,0,1,2);',
      'HardwareSerial oldSerial(2);');
    const api = check(badApi);
    for (const symbol of [/ledcSetup/, /timerBegin/, /ESP.getEfuseMac/, /EEPROM.begin/, /EEPROM.commit/,
      /SPI.begin/, /Wire.setPins/, /Serial1.begin/, /oldSerial.*HardwareSerial/])
      expect(api, 'PLATFORM-API', symbol, 'error');
    const timerApi = sketch('#include <HardwareTimer.h>', 'timer.begin(); timer.setOverflow(1,2,3);', 'HardwareTimer timer(TIM2);');
    expect(check(timerApi), 'PLATFORM-API', /timer.begin/, 'error');
    expect(check(timerApi), 'PLATFORM-API', /timer.setOverflow/, 'error');
    const shadow = sketch('#include <Arduino.h>', 'ledcSetup(0,1000,8); fake.commit();',
      'void ledcSetup(int a,int b,int c){} struct Local { void commit(){} }; Local fake;');
    assert.deepEqual(libraryIssues(check(shadow)), []);
    const validSerial = sketch('#include <HardwareSerial.h>', '', 'void use(HardwareSerial& port){port.begin(9600);}');
    assert.deepEqual(libraryIssues(check(validSerial)), []);
    console.log('PASS STM32duino/CMSIS/HAL standard headers, valid APIs, definite ESP and incompatible overloads, scoped names');

    const flprog = sketch('#include <flprogUtilites.h>\n#include <flprogSystemHardwareTimer.h>\n#include <flprogHardwarePwm.h>\n#include <flprogInternalEEPROM.h>\n#include <RT_HW_BASE.h>\n#include <flprogRtcStm32.h>',
      'Wire.begin(); SPI.begin();');
    assert.deepEqual(libraryIssues(check(flprog)), []);
    const dependencies = catalog.dependencies(['flprogSystemHardwareTimer.h'], profile);
    for (const name of ['flprogUtilites.h','RT_HW_BASE.h','HardwareTimer.h','Wire.h','SPI.h'])
      assert.ok(dependencies.has(name), name);
    const rtu = check(sketch('#include <flprogModbusRTU.h>'));
    assert.ok(libraryIssues(rtu).every(issue => issue.severity === 'info'), JSON.stringify(rtu));
    assert.ok(catalog.dependencies(['flprogModbusRTU.h'], profile).has('RT_HW_BASE.h'));
    const other = check(sketch('#include <AsyncMqttClient.h>\n#include <AsyncTCP.h>\n#include <ESPAsyncTCP.h>\n#include <ESPAsyncWebServer.h>\n#include <ESP8266WiFi.h>\n#include <Preferences.h>\n#include <ArduinoJson.h>\n#include <MissingExample_32_3.h>'));
    for (const name of [/AsyncMqttClient/, /AsyncTCP 1\.1\.1/, /ESP AsyncTCP/, /ESP Async WebServer/, /ESP8266WiFi/, /Preferences/])
      expect(other, 'PLATFORM-LIBRARY-ARCH', name, 'error');
    expect(other, 'PLATFORM-LIBRARY-MISSING', /MissingExample_32_3/, 'warning');
    expect(other, 'PLATFORM-LIBRARY-UNCONFIRMED', /ArduinoJson/, 'info');
    assert.equal(platform.analyze(flprog, win.parseArduinoCode(flprog), profile).libraryReplacements.length, 0);
    console.log('PASS verified FLProg paths, transitive local dependencies, installed incompatible versions, absent and unconfirmed libraries');

    const guarded = sketch('#include <flprogSystemHardwareTimer.h>\n#if defined(RT_HW_CORE_ESP32)\n#include <AsyncTCP.h>\n#elif STM32_CORE_VERSION_MAJOR == 3 && defined(STM32F103xB)\n#include <Wire.h>\n#endif\n#if 0\n#include <NotInstalled_32_3.h>\n#endif');
    assert.deepEqual(libraryIssues(check(guarded)), []);
    const unknown = check(sketch('#if MAYBE_EXTERNAL\n#include <ESP8266WiFi.h>\n#endif'));
    expect(unknown, 'PLATFORM-LIBRARY-ARCH', /Возможно активная ветвь/, 'warning');
    assert.deepEqual(errors(unknown), []);
    const groupGuard = sketch('#if defined(STM32F103x6)\n#include <AsyncTCP.h>\n#endif');
    assert.deepEqual(libraryIssues(check(groupGuard)), []);
    expect(check(groupGuard, [], compat.profileForCore('3.0.0','STM32F103x6')), 'PLATFORM-LIBRARY-ARCH', /AsyncTCP/, 'error');
    console.log('PASS active, inactive and unresolved conditional includes, selected STM32 group and RT_HW dependency macros');

    const enc = new win.TextEncoder();
    const entry = (name, extension, contents) => ({ name, extension, bytes: enc.encode(contents) });
    const library = (name, arch, entries, depends = '', version = '1.2.0') => ({ directory: { name, entries: [
      entry('library','.properties','name='+name+'\nversion='+version+'\narchitectures='+arch+'\ndepends='+depends),
      { name: 'src', entries }
    ] } });
    const bundle = library('Bundle','stm32',[entry('Bundle','.h',
      '#ifndef BUNDLE_H\n#define BUNDLE_H\n#include <flprogUtilites.h>\n#if defined(ESP32)\n#include <ESP8266WiFi.h>\n#endif\n#include "inner/dep.h"\n#endif'),
      { name: 'inner', entries: [entry('dep','.h','#pragma once\n#include <Other.h>')] }], 'Other (>= 1.0.0)');
    const otherLib = library('Other','stm32',[entry('Other','.h','#pragma once\n#include <SPI.h>')]);
    const bundledSource = sketch('#include <Bundle.h>\n#if defined(RT_HW_CORE_ESP32)\n#include <AsyncTCP.h>\n#endif');
    assert.deepEqual(libraryIssues(check(bundledSource, [bundle, otherLib])), []);
    const conditionalBundle = library('Configurable','stm32',[entry('Configurable','.h',
      '#if USE_ESP\n#include <AsyncTCP.h>\n#else\n#include <Wire.h>\n#endif')]);
    assert.deepEqual(libraryIssues(check(sketch('#define USE_ESP 0\n#include <Configurable.h>'),[conditionalBundle])), []);
    expect(check(sketch('#define USE_ESP 1\n#include <Configurable.h>'),[conditionalBundle]), 'PLATFORM-LIBRARY-ARCH', /AsyncTCP/, 'error');
    const missing = libraryIssues(check(bundledSource, [bundle]));
    expect(missing, 'PLATFORM-LIBRARY-MISSING', /Other\.h.*Bundle\.h/, 'warning');
    assert.equal(missing.filter(i=>i.code==='PLATFORM-LIBRARY-MISSING').length, 1);
    const incompatible = library('Other','esp32',[entry('Other','.h','#include <Preferences.h>')]);
    expect(check(bundledSource, [bundle, incompatible]), 'PLATFORM-LIBRARY-ARCH', /Other.*ESP32/, 'error');
    const old = library('Other','stm32',[entry('Other','.h','#include <SPI.h>')], '', '0.5.0');
    expect(check(bundledSource,[bundle,old]), 'PLATFORM-LIBRARY-DEPENDENCY', /0\.5\.0.*>= 1\.0\.0/, 'warning');
    const manifestOnly = library('OnlyManifest','stm32',[entry('OnlyManifest','.h','#pragma once')], 'Helper');
    const helper = library('Helper','stm32',[entry('Helper','.cpp','#include <SPI.h>')]);
    assert.deepEqual(libraryIssues(check(sketch('#include <OnlyManifest.h>'),[manifestOnly,helper])), []);
    const override = library('PortableAsync','stm32',[entry('AsyncTCP','.h','#pragma once\nclass AsyncClient {};')]);
    assert.deepEqual(libraryIssues(check(sketch('#include <AsyncTCP.h>'), [override])), []);
    const wild = library('Portable','*',[entry('Portable','.h','#include <Arduino.h>')]);
    const wildIssues = check(sketch('#include <Portable.h>'),[wild]);
    expect(wildIssues, 'PLATFORM-LIBRARY-UNCONFIRMED', /Portable/, 'info');
    assert.equal(wildIssues.filter(i=>i.severity !== 'info').length,0);
    const cpp = library('Actual','stm32',[entry('Actual','.h','#pragma once'),
      entry('Actual','.cpp','#include "Actual.h"\n#include <esp_task_wdt.h>')]);
    expect(check(sketch('#include <Actual.h>'),[cpp]), 'PLATFORM-LIBRARY-ARCH', /esp_task_wdt\.h.*Actual\.cpp/, 'error');
    const duplicates = library('Alternate','stm32',[entry('Other','.h','#pragma once')]);
    expect(check(bundledSource,[bundle,otherLib,duplicates]), 'PLATFORM-LIBRARY-UNCONFIRMED', /Other\.h.*поставщиков/, 'warning');
    console.log('PASS attached headers, relative includes, manifest versions, missing transitive dependency, wildcard, actual source and provider ambiguity');

    const bytes = fs.readFileSync(path.join(root, 'examples/PWM_STM32.ubl'));
    const model = reader.parse(bytes);
    assert.equal(model.blocks.length,15);
    for (const block of model.blocks) {
      const choice=reverse.choices(model).find(c=>c.individual&&c.activeId===block.key);
      const result=reverse.project(model,choice,{filename:'PWM_STM32.ubl',core:'3.0.0'});
      const source=(result.workspace||result.package.blocks[0].workspace).source;
      for (const selected of ['STM32F103x6','STM32F103xB','STM32F103xE','STM32F103xG'])
        assert.deepEqual(libraryIssues(check(source,block.libraries,compat.profileForCore('3.0.0',selected))), [], block.name + ' ' + selected);
    }
    console.log('PASS all 15 original PWM blocks in four F103 groups, no new library warnings');

    function select(target) { $('coreVersion').value=target; $('coreVersion').dispatchEvent(new win.Event('change')); }
    ui.code=sketch('#include <Arduino.h>\n#include <ESP8266WiFi.h>','ledcSetup(0,1000,8);');
    ui.parse(); select('3.0.0');
    assert.match(ui.diagnostics(), /ESP8266WiFi\.h/);
    assert.match(ui.diagnostics(), /ledcSetup/);
    assert.ok(ui.status().error);
    assert.equal(ui.generate(),null);
    ui.code=native; ui.parse(); select('3.0.0');
    assert.equal(ui.status().error,false,ui.status().text);
    console.log('PASS STM32 editor diagnostic positions and export rejection on confirmed API errors');

    $('btnClear').click();
    const mqtt = fs.readFileSync(path.join(root, 'examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubi'));
    Object.defineProperty($('fileUbi'), 'files', { value: [{ name: 'Stage18832_MQTT_ESP32.ubi',
      arrayBuffer: async () => Uint8Array.from(mqtt).buffer }], configurable: true });
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0; i<250 && $('ubiPicker').hidden && !$('codeInput').value.includes('void loop') && !ui.status().error; i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    if (!$('ubiPicker').hidden) $('btnImportUbi').click();
    const originalSource = $('codeInput').value;
    assert.match(originalSource, /void loop/);
    select('3.0.0');
    $('btnCheckEsp32').click();
    assert.match(ui.diagnostics(), /PLATFORM-LIBRARY-ARCH.*AsyncMqttClient/s);
    assert.doesNotMatch(ui.diagnostics(), /PLATFORM-LIBRARY-MISSING\][^\[]*AsyncMqttClient\.h/);
    assert.equal(ui.status().error, true);
    assert.equal($('codeInput').value, originalSource);
    console.log('PASS actual native MQTT UBI diagnostic path under STM32, original source preserved');
  } finally { ui.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
