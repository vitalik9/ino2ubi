'use strict';

const assert = require('node:assert/strict');
const { loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');

const sketch = (body, header = '') => header + 'void setup() {\n' + body + '\n}\nvoid loop() {}\n';

function diagnostics() {
  const win = loadProduction();
  try {
    const { ino2ubiCompat: compat, ino2ubiPlatformCompatibility: platform, ino2ubiDiagnostics: presentation } = win;
    function check(source, core = '2.0.17', options = {}) {
      const target = compat.profileForCore(core);
      const parsed = win.parseArduinoCode(source);
      const result = platform.analyze(source, parsed, target, options);
      return Array.from(presentation.enrich(source, result));
    }
    const guarded = sketch([
      '#if defined(RT_HW_CORE_ESP8266) && RT_HW_ARCH_CODE == 400',
      'timer1_write(40);',
      '#elif defined(RT_HW_CORE_ESP32) && defined(RT_HW_ESP32_CORE_V2)',
      'ledcSetup(0, 5000, 8);',
      '#else',
      '#error No supported profile',
      '#endif'
    ].join('\n'), '#include <flprogInternalEEPROM.h>\n');
    for (const core of ['2.0.17', '3.1.2']) {
      assert.equal(check(guarded, core).filter(i => i.severity === 'error').length, 0);
      const profile = compat.profileForCore(core);
      const view = platform.inspect(guarded, profile);
      assert.ok(view.confirmedDependencies.has('RT_HW_BASE.h'));
      assert.ok(view.confirmedDependencies.has('EEPROM.h'));
      assert.equal(view.definite.includes('timer1_write'), core === '3.1.2');
      assert.equal(view.definite.includes('ledcSetup'), core === '2.0.17');
    }
    const uncertain = sketch('#ifdef EXTERNAL_FEATURE\nledcAttach(4, 1000, 8);\n#endif');
    assert.ok(check(uncertain).some(i => i.severity === 'warning' && i.line === 3 && /ledcAttach/.test(i.message)));
    assert.ok(!check(uncertain).some(i => i.severity === 'error'));
    const coreSpecific = sketch('#if defined(ARDUINO_ARCH_ESP32)\n#error Invalid config\n#endif');
    assert.ok(check(coreSpecific).some(i => i.code === 'PLATFORM-CONDITION' && i.severity === 'error' && i.line === 3));
    assert.ok(!check(coreSpecific, '3.1.2').some(i => i.code === 'PLATFORM-CONDITION'));
    assert.ok(!check(sketch('#ifdef INPUT_PULLDOWN\n#endif'), '3.1.2').some(i => i.severity === 'error'));
    assert.ok(check(sketch('#if 1\n#error Invalid')).some(i => i.code === 'PLATFORM-CONDITION' && i.severity === 'warning'));
    assert.ok(check(sketch('timerBegin(0, 80, true);\ntimerBegin(1000000);'))
      .some(i => i.severity === 'error' && i.line === 3 && /timerBegin/.test(i.message)));
    assert.ok(!check(sketch('ledcAttach(1);\nobj.ledcAttach(1);', 'void ledcAttach(int n) {}\n'))
      .some(i => i.severity === 'error'));

    const protectedText = 'const char* sample = R"tag(\n#include <ESP8266WiFi.h>\nledcAttach(0); ICONS[e];\n)tag";\n' +
      'const char* ordinary = "analogRead(13);"; // ledcAttach(8);\n';
    assert.equal(check(sketch('', protectedText)).length, 0);
    const incompatible = check(sketch('', '#include <ESP8266HTTPClient.h>\n'));
    assert.ok(incompatible.some(i => i.code === 'PLATFORM-LIBRARY' && i.severity === 'error' && i.line === 1));
    const optional = sketch('', '#if SITE\n#include <ESP8266HTTPClient.h>\n#endif\n');
    assert.ok(check(optional).some(i => i.code === 'PLATFORM-LIBRARY' && i.severity === 'warning' && i.line === 2));
    assert.ok(!check(sketch('', '#include "ESP8266WiFi.h"\n')).some(i => i.severity === 'error'));

    const missing = '#include <RT_HW_Missing.h>\n';
    const audit = header => check(sketch('', header)).filter(issue => issue.code === 'PLATFORM-LIBRARY');
    const repeated = audit(missing + missing + missing);
    assert.deepEqual(repeated.map(issue => issue.line), [1, 2]);
    assert.match(repeated[0].message, /отсутствует в каталоге/);
    assert.match(repeated[1].message, /^Повторные #include/);
    assert.deepEqual(audit('#if SITE\n' + missing + '#else\n' + missing + '#endif\n').map(issue => issue.line), [2]);
    assert.deepEqual(audit('#if 0\n' + missing + '#endif\n' + missing).map(issue => issue.line), [4]);
    const optionalRepeat = audit('#if SITE\n' + missing + missing + '#endif\n');
    assert.equal(optionalRepeat.length, 2);
    assert.match(optionalRepeat[1].message, /^Возможно, повторный #include/);
    assert.equal(optionalRepeat[1].line, 3);
    assert.equal(audit('#include "SPI.h"\n#include <SPI.h>\n').length, 0);
    assert.equal(audit('#include <SPI.h>\n#include <SPI.h> // keep\n').length, 1);
    const wrongPath = audit('#include <missing/RT_HW_ADS1256.h>\n');
    assert.equal(wrongPath.length, 1);
    assert.match(wrongPath[0].message, /другим относительным путём/);
    assert.match(audit('#include <RT_HW_ADS1256.h>\n')[0].message, /в нескольких библиотеках/);
    const catalog = win.ino2ubiLibraryAudit;
    for (const targetProfile of ['esp32-arduino-2.0.17', 'esp8266-arduino-3.1.2']) {
      for (const [header, library] of [['utils.h', 'GTL-1.4.7'], ['utils/access.h', 'GyverDB-1.4.4']]) {
        const match = catalog.analyze(['#include <' + header + '>'], { targetProfile });
        assert.equal(match.includes[0].status, 'archive-match');
        assert.equal(match.includes[0].library, library);
        assert.equal(match.warnings.length, 0);
      }
      const nested = catalog.analyze(['#include <0100_API_ADS1256/API_ADS1256_101_func.hpp>'], { targetProfile });
      assert.equal(nested.includes[0].status, 'ambiguous');
      assert.deepEqual(Array.from(nested.includes[0].libraries),
        ['RT_HW_20_SENSORS', 'RT_HW_30_EXPANDERS']);
      assert.equal(nested.warnings.length, 1);
    }
    assert.equal(catalog.analyze(['#include <access.h>']).includes[0].status, 'different-path');
    for (const header of ['RT_HW_KEY_CONTROL_0400_pool_editNumber_cpp_ago1.hpp',
      'RT_HW_KEY_CONTROL_0410_pool_edit_int_cpp_ago1.hpp'])
      assert.equal(catalog.analyze(['#include <' + header + '>']).includes[0].status, 'unknown');

    const target32 = 'esp32-arduino-2.0.17';
    const target8266 = 'esp8266-arduino-3.1.2';
    const include = header => '#include <' + header + '>';
    const expectedAlternatives = {
      'AsyncMqttClient.h': ['manual-adaptation', 'flprogNetwork.h'],
      'PubSubClient.h': ['manual-adaptation', 'flprogNetwork.h'],
      'ESPAsyncTCP.h': ['manual-adaptation', 'flprogNetwork.h'],
      'AsyncTCP.h': ['manual-adaptation', 'flprogNetwork.h'],
      'ESPAsyncWebServer.h': ['manual-adaptation', 'flprogNetwork.h'],
      'NTPClient.h': ['manual-adaptation', 'flprogNTP.h'],
      'Ethernet.h': ['manual-adaptation', 'flprogEthernet.h', 'RT_HW_ETHERNET.h'],
      'math.h': ['keep'],
      'Arduino.h': ['optional', 'RT_HW_BASE.h', 'flprogUtilites.h'],
      'Preferences.h': ['optional', 'flprogInternalEEPROM.h']
    };
    assert.deepEqual(Object.keys(catalog.replacementCatalog), Object.keys(expectedAlternatives));
    for (const [name, [status, ...nativeHeaders]] of Object.entries(expectedAlternatives)) {
      const item = catalog.replacementCatalog[name];
      assert.equal(item.compatibility, status);
      assert.deepEqual(Array.from(item.headers), nativeHeaders);
      assert.equal(item.category, status === 'manual-adaptation' ? 'third-party' : 'system');
      assert.ok(item.limits && (status === 'keep' ? !item.analog : item.analog));
      const native = catalog.analyze(nativeHeaders.map(include), { targetProfile: target32 });
      assert.ok(native.includes.every(header => ['flprog', 'rt_hw'].includes(header.category)));
      assert.equal(native.replacementReports.length, 0);
    }
    const alternates = Object.keys(expectedAlternatives).map(include);
    for (const [targetProfile, unavailable] of [[target32, ['ESPAsyncTCP.h']], [target8266, ['AsyncTCP.h', 'Preferences.h']]]) {
      const result = catalog.analyze(alternates, { targetProfile });
      assert.deepEqual(Array.from(result.replacementReports, item => item.name),
        Object.keys(expectedAlternatives).filter(name => !unavailable.includes(name)));
    }
    const informational = check(sketch('', [
      '#include <Arduino.h>', '#include <math.h>', '#include <Preferences.h>',
      '#if 0', '#include <NTPClient.h>', '#endif',
      '#if EXTERNAL_FEATURE', '#include <NTPClient.h>', '#endif',
      '#include <NTPClient.h>', '#include <NTPClient.h>',
      '#include "Ethernet.h"'
    ].join('\n') + '\n'));
    assert.deepEqual(informational.filter(issue => issue.code === 'PLATFORM-LIBRARY-ALTERNATIVE')
      .map(issue => [issue.line, issue.severity]), [[1, 'info'], [2, 'info'], [3, 'info'], [10, 'info']]);
    assert.ok(!informational.some(issue => issue.line <= 3 && issue.severity !== 'info'));
    assert.match(informational.find(issue => issue.line === 2).advice, /Сохраните стандартный заголовок/);
    assert.equal(check(sketch('', 'const char* text = R"x(\n#include <NTPClient.h>\n)x";\n' +
      '/*\n#include <Ethernet.h>\n*/\n')).filter(issue => issue.code === 'PLATFORM-LIBRARY-ALTERNATIVE').length, 0);

    const mqttHeaders = '#include <AsyncMqttClient.h>\n#include <ESPAsyncWebServer.h>\n#include <PubSubClient.h>\n';
    const libraryNotices = check(sketch('', mqttHeaders), '3.1.2')
      .filter(issue => ['PLATFORM-TRANSPORT', 'PLATFORM-MQTT'].includes(issue.code));
    assert.equal(libraryNotices.length, 2);
    assert.ok(libraryNotices.some(issue => issue.code === 'PLATFORM-MQTT' && issue.line === 3));
    assert.match(libraryNotices.find(issue => issue.code === 'PLATFORM-TRANSPORT').message, /AsyncMqttClient и ESPAsyncWebServer.*ESPAsyncTCP\.h/);
    const wrongTransport = check(sketch('', '#include <AsyncTCP.h>\n'), '3.1.2');
    assert.equal(wrongTransport.filter(issue => issue.line === 1).length, 1);
    assert.ok(wrongTransport.some(issue => issue.code === 'PLATFORM-TRANSPORT' && issue.severity === 'warning'));
    assert.deepEqual(check(sketch('', '#include <AsyncTCP.h>\n')).map(issue => [issue.code, issue.severity]),
      [['PLATFORM-LIBRARY-ALTERNATIVE', 'info']]);
    const transportIssues = (header, core, embeddedLibraries) => check(sketch('', header), core, { embeddedLibraries })
      .filter(issue => issue.code === 'PLATFORM-TRANSPORT');
    const guardedTransports = '#if defined(ESP32)\n#include <AsyncTCP.h>\n#elif defined(ESP8266)\n#include <ESPAsyncTCP.h>\n#endif\n';
    for (const [core, right, wrong] of [
      ['2.0.17', 'AsyncTCP.h', 'ESPAsyncTCP.h'], ['3.1.2', 'ESPAsyncTCP.h', 'AsyncTCP.h']
    ]) {
      assert.equal(transportIssues('#include <' + right + '>\n', core).length, 0);
      const wrongIssues = transportIssues('#include <' + wrong + '>\n', core);
      assert.equal(wrongIssues.length, 1);
      assert.equal(wrongIssues[0].severity, 'warning');
      assert.ok(wrongIssues[0].message.includes(right));
      assert.equal(transportIssues(guardedTransports, core).length, 0);
      const opposite = transportIssues('#if FEATURE\n#include <' + wrong + '>\n#else\n#include <' + right + '>\n#endif\n', core);
      assert.deepEqual(opposite.map(issue => issue.severity), ['info']);
      const collision = transportIssues('#include <' + right + '>\n#include <' + wrong + '>\n', core);
      assert.deepEqual(collision.map(issue => [issue.line, issue.severity]), [[2, 'warning']]);
      assert.match(collision[0].message, /ASYNCTCP_H_/);
      const implicitCollision = transportIssues('#include <ESPAsyncWebServer.h>\n#include <' + wrong + '>\n', core);
      assert.equal(implicitCollision.length, 1);
      assert.match(implicitCollision[0].message, /ASYNCTCP_H_/);
      const routed = transportIssues(mqttHeaders, core);
      assert.equal(routed.length, 1);
      assert.equal(routed[0].severity, 'info');
      assert.ok(routed[0].message.includes(right));
    }
    const bundledTransport = (header, guard, contents = '', architectures = '*') => ({
      directory: { name: 'Bundled ' + header, entries: [
        { name: 'library', extension: '.properties', bytes: Buffer.from('architectures=' + architectures) },
        { name: header.slice(0, -2), extension: '.h',
          bytes: Buffer.from('#ifndef ' + guard + '\n#define ' + guard + '\n' + contents + '\n#endif\n') }
      ] }
    });
    const bothTransports = '#include <AsyncTCP.h>\n#include <ESPAsyncTCP.h>\n';
    const matchingGuards = [bundledTransport('AsyncTCP.h', 'ASYNCTCP_H_'), bundledTransport('ESPAsyncTCP.h', 'ASYNCTCP_H_')];
    assert.match(transportIssues(bothTransports, '3.1.2', matchingGuards)[0].message, /Во вложенных заголовках.*ASYNCTCP_H_/);
    const fork = bundledTransport('AsyncTCP.h', 'FORK_ASYNCTCP_H', [
      '#if defined(ESP32)', '#include "sdkconfig.h"', '#include "freertos/semphr.h"', '#endif'
    ].join('\n'), 'esp32,esp8266');
    assert.equal(transportIssues(bothTransports, '3.1.2', [fork, matchingGuards[1]]).length, 0);
    assert.equal(transportIssues('#include "AsyncTCP.h"\n', '3.1.2').length, 0);
    const mismatchedBundle = bundledTransport('ESPAsyncTCP.h', 'ASYNCTCP_H_', '', 'esp32');
    const viaClient = check(sketch('', '#include <AsyncMqttClient.h>\n'), '3.1.2', { embeddedLibraries: [mismatchedBundle] });
    assert.deepEqual(viaClient.filter(issue => issue.severity !== 'info').map(issue => [issue.code, issue.severity, issue.line]),
      [['PLATFORM-LIBRARY-ARCH', 'warning', 1]]);
    assert.ok(viaClient.some(issue => issue.code === 'PLATFORM-LIBRARY-ALTERNATIVE' && issue.severity === 'info'));
    const inlineMqtt = check(sketch('', '#include <AsyncMqttClient.h>\n'), '3.1.2',
      { embeddedLibraries: [bundledTransport('AsyncMqttClient.h', 'MQTT_LOCAL')] });
    assert.match(inlineMqtt.find(issue => issue.code === 'PLATFORM-LIBRARY-ALTERNATIVE').message, /во вложении UBI\/UBL/);

    const embedded = (properties, name = 'Bus', extra = []) => ({ directory: { name, entries: [
      { name: 'library', extension: '.properties', bytes: Buffer.from(properties) },
      { name: 'Bus', extension: '.h' }, ...extra
    ] } });
    const architectures = (header, core, embeddedLibraries) => check(sketch('', header), core, { embeddedLibraries })
      .filter(issue => issue.code === 'PLATFORM-LIBRARY-ARCH');
    const direct = '#include <Bus.h>\n';
    const only8266 = embedded('name=Bus\r\narchitectures = avr, esp8266\r\n');
    for (const core of ['2.0.17', '3.1.2']) {
      for (const properties of ['architectures=*', 'architectures=*,esp8266', 'architectures=esp8266,esp32',
        'name=NoArchitecture', 'architectures=\nname=Blank', 'architectures=esp8266\narchitectures=esp32'])
        assert.equal(architectures(direct, core, [embedded(properties)]).length, 0, properties);
      assert.equal(architectures(direct, core, [embedded('architectures=samd')])[0].severity, 'warning');
    }
    assert.equal(architectures(direct + direct, '2.0.17', [only8266]).length, 1);
    assert.equal(architectures(direct, '3.1.2', [only8266]).length, 0);
    assert.equal(architectures(direct, '3.1.2', [embedded('architectures=esp32')])[0].severity, 'warning');
    assert.equal(architectures(direct, '2.0.17', [only8266, embedded('architectures=*', 'Other')]).length, 0);
    assert.equal(architectures('#if defined(ARDUINO_ARCH_ESP8266)\n' + direct + '#endif\n', '2.0.17', [only8266]).length, 0);
    const maybe = architectures('#if EXTERNAL\n' + direct + '#endif\n', '2.0.17', [only8266]);
    assert.deepEqual(maybe.map(item => [item.line, item.severity]), [[2, 'info']]);
    assert.equal(architectures('#include "Bus.h"\n', '2.0.17', [only8266])[0].severity, 'info');
    const nested = embedded('architectures=esp8266', 'Nested', [{ name: 'src', entries: [
      { name: 'drivers', entries: [{ name: 'Bus', extension: '.h' }] }
    ] }]);
    assert.equal(architectures('#include <drivers/Bus.h>\n', '2.0.17', [nested]).length, 1);
    assert.equal(architectures(direct, '2.0.17', [nested]).length, 0);

    const bundledHeader = (header, architecture = '*') => ({
      directory: { name: 'Bundled', entries: [
        { name: 'library', extension: '.properties', bytes: Buffer.from('architectures=' + architecture) },
        { name: header.slice(0, -2), extension: '.h' }
      ] }
    });
    const imported = (header, core, libraries = [bundledHeader(header)]) =>
      check(sketch('', '#include <' + header + '>\n'), core, { embeddedLibraries: libraries });
    for (const core of ['2.0.17', '3.1.2']) {
      assert.equal(imported('flprogBundledProbe.h', core).length, 0);
      assert.equal(imported('flprogBundledProbe.h', core, [bundledHeader('elsewhere/flprogBundledProbe.h')])
        .filter(issue => /отсутствует в каталоге/.test(issue.message)).length, 1);
      assert.ok(imported('RT_HW_ADS1256.h', core).some(issue => /в нескольких библиотеках/.test(issue.message)));
      assert.doesNotMatch(imported('AsyncMqttClient.h', core).map(issue => issue.message).join('\n'),
        /Подключите совместимую|отдельную библиотеку/);
    }
    for (const [core, header, foreignArchitecture] of [
      ['2.0.17', 'ESP8266WiFi.h', 'esp8266'], ['2.0.17', 'Network.h', 'esp8266']
    ]) {
      assert.ok(imported(header, core, []).some(issue => issue.severity === 'error'), header);
      const possibleMatch = imported(header, core);
      assert.deepEqual(possibleMatch.map(issue => issue.severity), ['info'], header);
      assert.match(possibleMatch[0].message, /вложенной библиотеке/);
      const excluded = imported(header, core, [bundledHeader(header, foreignArchitecture)]);
      assert.deepEqual(excluded.map(issue => [issue.code, issue.severity]), [['PLATFORM-LIBRARY-ARCH', 'warning']], header);
    }

    const dependencyErrors = (source, core) => check(source, core, { dependencyScopeComplete: true })
      .filter(issue => issue.code === 'PLATFORM-MISSING-DEPENDENCY');
    const qualified = 'template <typename T> void f(T* storage) { storage->EEPROM.begin(1); T::LittleFS.begin(); }\n';
    const filesystem = sketch('SPIFFS.begin();\nSPIFFS.open("/data");');
    for (const core of ['2.0.17', '3.1.2']) {
      assert.equal(dependencyErrors(sketch('', qualified), core).length, 0);
      const eepromCalls = 'EEPROM.begin(16);\nEEPROM.commit();';
      const missingEeprom = dependencyErrors(sketch(eepromCalls), core);
      assert.equal(missingEeprom.length, 1);
      assert.match(missingEeprom[0].message, /<EEPROM\.h>/);
      assert.equal(dependencyErrors(sketch(eepromCalls, '#include <flprogInternalEEPROM.h>\n'), core).length, 0);
      assert.equal(dependencyErrors(sketch(eepromCalls, '#include "external_storage.h"\n'), core).length, 0);
    }
    assert.equal(dependencyErrors(filesystem, '2.0.17').length, 1);
    assert.equal(dependencyErrors(filesystem, '3.1.2').length, 0);

    const local8266 = sketch([
      'analogWriteFreq(1000);', 'analogRead(5);', 'pinMode(9, OUTPUT);', 'pinMode(12, INPUT_PULLDOWN_16);',
      'attachInterrupt(digitalPinToInterrupt(16), callback, CHANGE);', 'timer1_attachInterrupt(callback);',
      'initFlprogSystemTimer(callback);', 'HTTPClient http;', 'http.begin("http://test.local");',
      'LittleFS.format();', 'ESP.deepSleep(100000);', 'EEPROM.begin(0);'
    ].join('\n'), '#include <flprogSystemHardwareTimer.h>\n#include <ESP8266HTTPClient.h>\n#include <LittleFS.h>\nvoid callback() {}\n');
    const issues8266 = check(local8266, '3.1.2', { multiple: true });
    for (const code of ['PWM', 'ADC', 'GPIO', 'ISR', 'RESOURCE', 'HTTP', 'FILESYSTEM', 'SLEEP', 'EEPROM'])
      assert.ok(issues8266.some(i => i.code === 'PLATFORM-' + code && i.line > 0 && i.advice), code);
    assert.ok(issues8266.some(i => i.code === 'ESP8266-RESOURCE' && i.severity === 'warning'));
    assert.ok(!issues8266.some(i => i.severity === 'error'));
    const eeprom = check(sketch('storage.begin();\nEEPROM.begin(10);',
      '#include <flprogInternalEEPROM.h>\nFLProgInternalEEPROM storage;\n'), '3.1.2');
    assert.ok(eeprom.some(i => i.code === 'PLATFORM-EEPROM' && i.severity === 'info'));
    assert.ok(eeprom.some(i => i.code === 'PLATFORM-RESOURCE' && i.severity === 'warning'));
    const local32 = check(sketch('timerBegin(0, 80, true);\ninitFlprogSystemTimer(callback);\n' +
      'ledcAttachPin(16, 2);\nledcAttachPin(18, 2);\nLittleFS.begin(true);\nanalogSetPinAttenuation(32, ADC_11db);',
    '#include <flprogSystemHardwareTimer.h>\nvoid callback() {}\n'));
    assert.equal(local32.filter(i => i.code === 'PLATFORM-RESOURCE').length, 2);
    assert.ok(local32.some(i => i.code === 'PLATFORM-ADC' && i.severity === 'info'));
    assert.ok(local32.some(i => i.code === 'PLATFORM-FILESYSTEM' && i.severity === 'warning'));
    const mqtt = check(sketch('', '#include <flprogMqttUserBlocks.h>\nFLProgNetworkMqttClient mqtt;\n'));
    assert.ok(mqtt.some(i => i.code === 'PLATFORM-MQTT' && i.line === 2 && i.severity === 'info'));
    assert.ok(!mqtt.some(i => /явного #include/.test(i.message)));
    assert.ok(!check(sketch('WiFi.status();')).some(i => i.severity === 'error' || /явного #include/.test(i.message)));
  } finally {
    win.close();
  }
}

async function libraryUsage() {
  const win = loadProduction();
  try {
    await win.ino2ubiSyntax.initialize();
    const { ino2ubiCompat: compat, ino2ubiPlatformCompatibility: platform } = win;
    function uses(source, core = '2.0.17', settings = {}) {
      const result = platform.analyze(source, win.parseArduinoCode(source), compat.profileForCore(core), settings);
      const items = Array.from(result.issues).filter(issue => issue.code === 'PLATFORM-LIBRARY-API');
      assert.ok(items.every(issue => issue.severity === 'info' && issue.endOffset > issue.offset && !issue.edits));
      return items;
    }
    const source = [
      '#include <math.h>', '#include <Preferences.h>', '#include <PubSubClient.h>',
      '#include <AsyncMqttClient.h>', '#include <ESPAsyncWebServer.h>', '#include <NTPClient.h>',
      '#include <Ethernet.h>',
      'Preferences store;', 'Preferences *pointer = &store;', 'PubSubClient mqtt;',
      'AsyncMqttClient asyncMqtt;', 'AsyncWebServer server(80);', 'NTPClient clock;',
      'EthernetClient socket;', 'AsyncClient tcp;',
      'double sin(double x) { return x; }',
      'namespace Custom { double ceil(double x); }',
      'struct Local { void publish(); void digitalWrite(int, int); };',
      'void receiver(char*, unsigned char*, unsigned int);',
      'void route(AsyncWebServerRequest* request) { request->send(200); }',
      'void helper(Preferences& other) { other.isKey("key"); }',
      'void setup() {',
      '  store.begin("test"); store.getInt("key"); store.end();',
      '  pointer->putInt("key", 1); auto member = &Preferences::getInt;',
      '  mqtt.setCallback(&receiver); mqtt.publish("test", "a");',
      '  asyncMqtt.onConnect([](bool connected) { });',
      '  server.on("/", HTTP_GET, route);',
      '  clock.forceUpdate(); Ethernet.init(15); socket.connect("test", 80);',
      '  tcp.onData([](void*, AsyncClient*, void*, size_t) {});',
      '  std::sqrt(4.0); ::floor(4.1); sin(2.0); Custom::ceil(2.0);',
      '  pinMode(5, 1); digitalWrite(5, 1); analogRead(5); ledcWrite(0, 10); timerBegin(0, 80, true);',
      '  Local local; local.publish(); local.digitalWrite(5, 1);',
      '  { Local store; store.publish(); }',
      '  auto guessed = getClient(); guessed.publish("x", "y");',
      '  outer().publish("x", "y");',
      '  const char* quoted = "store.remove(1); cos(2)";',
      '  const char* raw = R"API(store.clear(); sqrt(2);)API";',
      '  /* store.clear(); analogWrite(1, 5); */',
      '#if defined(ESP8266)', '  analogWrite(5, 12);',
      '#else', '  digitalRead(5);', '#endif',
      '#if OPTIONAL_FEATURE', '  store.clear();', '#endif',
      '}', 'void loop() { mqtt.publish("test", "b"); }'
    ].join('\n');
    const items = uses(source);
    const find = subject => items.find(item => item.message.includes(subject));
    for (const subject of ['Класс или тип Preferences', 'Объект pointer (Preferences)', 'Объект Ethernet',
      'store.begin', 'store.getInt', 'store.end', 'pointer->putInt', 'Preferences::getInt', 'other.isKey',
      'mqtt.setCallback', 'mqtt.publish', 'asyncMqtt.onConnect', 'server.on', 'request->send', 'clock.forceUpdate',
      'socket.connect', 'tcp.onData', 'std::sqrt', '::floor', 'pinMode', 'Функция digitalWrite',
      'analogRead', 'ledcWrite', 'timerBegin', 'digitalRead'])
      assert.ok(find(subject), subject);
    assert.match(find('tcp.onData').message, /<AsyncTCP\.h>.*лямбда/);
    assert.match(find('mqtt.setCallback').message, /обработчик — receiver/);
    assert.match(find('server.on').message, /обработчик — route/);
    assert.match(find('guessed.publish').message, /не подтверждена/);
    assert.match(find('выражение.publish').message, /не подтверждена/);
    assert.equal(items.filter(item => item.message.includes('Метод mqtt.publish')).length, 1);
    assert.equal(source.slice(find('pointer->putInt').offset, find('pointer->putInt').endOffset), 'putInt');
    assert.doesNotMatch(items.map(item => item.message).join('\n'),
      /Функция sin\b|Custom::ceil|local\.publish|local\.digitalWrite|store\.publish|store\.clear|store\.remove|analogWrite|Функция cos\b/);
    for (const [subject, status, evidence] of [
      ['Объект pointer (Preferences)', 'partial', /begin\(\) → void.*NVS/],
      ['store.getInt', 'partial', /readLong.*RAM-буфер/],
      ['pointer->putInt', 'partial', /saveLong.*pool\(\)/],
      ['mqtt.setCallback', 'adaptation', /setMessageCallback.*const uint8_t/],
      ['mqtt.publish', 'adaptation', /QoS 0.*pool\(\)/],
      ['asyncMqtt.onConnect', 'partial', /takeEvents.*sessionPresent/],
      ['server.on', 'adaptation', /addHandler.*void \(\*\)\(FLProgNetworkHttpServer\*\)/],
      ['request->send', 'adaptation', /send\(int, contentType, body\) → bool/],
      ['clock.forceUpdate', 'adaptation', /syncNow.*принятие запроса/],
      ['Ethernet.init', 'adaptation', /FLProgWiznetInterface.*CS/],
      ['tcp.onData', 'partial', /available\(\)\/read\(\).*pbuf/],
      ['std::sqrt', 'absent', /Сохраните стандартный math.h/],
      ['::floor', 'unconfirmed', /родной математический API/],
      ['pinMode', 'adaptation', /FlprogDiscreteInputPin/],
      ['analogRead', 'partial', /uint16_t.*нормализованное/],
      ['timerBegin', 'partial', /один периодический таймер на ESP32/],
      ['guessed.publish', 'unconfirmed', /фактически подключённую библиотеку/]
    ]) {
      const comparison = find(subject).comparison;
      assert.equal(comparison.status, status, subject);
      assert.match(find(subject).advice, evidence, subject);
    }

    const limits = [
      '#include <AsyncMqttClient.h>', '#include <PubSubClient.h>', '#include <NTPClient.h>',
      '#include <Preferences.h>', '#include <ESPAsyncWebServer.h>', 'AsyncMqttClient client;',
      'PubSubClient pub;', 'NTPClient clock;', 'Preferences store;', 'AsyncWebSocket socket;',
      'void response(AsyncWebServerRequest* request) { request->send(fileSystem, filename, mime); }',
      'void setup() {',
      '  client.connected(); client.subscribe("a", 0); client.subscribe("a", 1);',
      '  client.publish("a", 0, false, "b"); client.publish("a", 1, false, "b");',
      '  client.setSecure(true); client.setWill("a", 0, false, "b");',
      '  pub.connect("id"); pub.connect("id", "will", 0, false, "payload");',
      '  clock.getDay(); clock.setTimeOffset(3600); store.remove("key");',
      '  char buffer[16]; store.getString("key"); store.getString("key", buffer, sizeof(buffer));',
      '}', 'void loop() {}'
    ].join('\n');
    const comparisons = uses(limits);
    const status = subject => comparisons.filter(issue => issue.message.includes(subject))
      .map(issue => issue.comparison.status);
    assert.deepEqual(status('client.connected'), ['compatible']);
    assert.deepEqual(status('client.subscribe'), ['adaptation', 'partial']);
    assert.deepEqual(status('client.publish'), ['adaptation', 'partial']);
    assert.deepEqual(status('client.setSecure'), ['absent']);
    assert.deepEqual(status('client.setWill'), ['absent']);
    assert.deepEqual(status('pub.connect'), ['adaptation', 'absent']);
    assert.deepEqual(status('request->send'), ['partial']);
    assert.deepEqual(status('Объект socket'), ['absent']);
    assert.deepEqual(status('store.remove'), ['absent']);
    const strings = comparisons.filter(issue => issue.message.includes('store.getString'));
    assert.deepEqual(strings.map(issue => issue.comparison.status), ['partial', 'partial']);
    assert.doesNotMatch(strings[0].advice, /буферная перегрузка/);
    assert.match(strings[1].advice, /буферная перегрузка возвращает size_t.*readString — String/);
    assert.match(comparisons.find(issue => issue.message.includes('clock.getDay')).advice, /weekDay.*день месяца/);
    assert.match(comparisons.find(issue => issue.message.includes('clock.setTimeOffset')).advice, /секунды.*минут/);

    const source8266 = [
      '#if defined(ESP8266)', '#include <ESPAsyncTCP.h>',
      '#else', '#include <AsyncTCP.h>', '#endif',
      'AsyncClient *socket;', 'void setup() {',
      '  socket->onConnect([](void*, AsyncClient*) {});',
      '  analogWrite(5, 12); timer1_write(5000);',
      '}', 'void loop() {}'
    ].join('\n');
    const info8266 = uses(source8266, '3.1.2').map(item => item.message).join('\n');
    assert.match(info8266, /socket->onConnect — <ESPAsyncTCP\.h>/);
    assert.match(info8266, /Функция analogWrite — <Arduino\.h>/);
    assert.match(info8266, /Функция timer1_write — <Arduino\.h>/);
    assert.match(uses(source8266, '3.1.2').find(item => item.message.includes('timer1_write')).advice,
      /один периодический таймер на ESP8266/);
    assert.doesNotMatch(info8266, /<AsyncTCP\.h>/);
    assert.ok(!uses(source8266).some(item => item.message.includes('timer1_write')));

    const shadow = [
      '#include <math.h>', '#include <Preferences.h>', '#include <NTPClient.h>', '#define tan replacement',
      'struct Preferences { void clear(); };',
      'void arduinoScope() { int pinMode = 0; pinMode(1, 2); }',
      'void setup() { Preferences local; local.clear(); tan(1.0); }',
      'void loop() {}'
    ].join('\n');
    assert.deepEqual(uses(shadow), []);
    const ambiguous = '#include <AsyncTCP.h>\n#include <ESPAsyncTCP.h>\nAsyncClient tcp;\n' +
      'void setup() { tcp.connect("host", 80); }\nvoid loop() {}';
    assert.match(uses(ambiguous).find(item => item.message.includes('tcp.connect')).message,
      /<AsyncTCP\.h>, <ESPAsyncTCP\.h>.*не подтверждена/);
    assert.equal(uses(ambiguous).find(item => item.message.includes('tcp.connect')).comparison.status, 'unconfirmed');
  } finally {
    win.close();
  }
}

async function editor() {
  const ui = await openApp();
  try {
    const { $, win } = ui;
    const getIssue = (code, severity) => [...$('esp32Diagnostics').querySelectorAll('.diagnostic-' + severity)]
      .find(item => item.textContent.includes('[' + code + ']'));
    assert.equal($('coreVersion').value, '2.0.17');
    const ntpSource = sketch('clock.update();', '#include <NTPClient.h>\nNTPClient clock;\n');
    ui.code = ntpSource;
    ui.parse();
    const alternative = getIssue('PLATFORM-LIBRARY-ALTERNATIVE', 'info');
    assert.equal(alternative, undefined);
    const usage = getIssue('PLATFORM-LIBRARY-API', 'info');
    assert.equal(usage, undefined);
    assert.equal($('esp32Diagnostics').querySelector('[data-replacement-header="NTPClient.h"]'), null);
    $('esp32Diagnostics').querySelector('[data-library-replacement-request]').click();
    const preview = $('esp32Diagnostics').querySelector('[data-replacement-header="NTPClient.h"]');
    assert.match(preview.textContent, /FLProgNetworkNtp.*Требуется адаптация API/s);
    const ntpBlock = ui.generate();
    assert.ok(ntpBlock, ui.status().text);
    const ntpXml = await ui.readUbi(ntpBlock);
    assert.match(ntpXml, /NTPClient\.h/);
    assert.doesNotMatch(ntpXml, /flprogNTP\.h/);
    assert.equal($('codeInput').value, ntpSource);
    ui.code = sketch('LittleFS.begin(true);\nanalogSetPinAttenuation(32, ADC_11db);', '#include <LittleFS.h>\n');
    const original = $('codeInput').value;
    ui.parse();
    assert.ok(getIssue('PLATFORM-ADC', 'info'), ui.diagnostics());
    $('btnCheckEsp32').click();
    const warning = getIssue('PLATFORM-FILESYSTEM', 'warning');
    assert.ok(warning, ui.diagnostics());
    warning.querySelector('button').click();
    assert.equal($('codeInput').selectionStart, original.indexOf('LittleFS.begin'));
    assert.ok(ui.generate(), ui.status().text);
    assert.equal($('codeInput').value, original);

    ui.code = sketch('timerBegin(0, 80);');
    ui.parse();
    assert.ok(getIssue('PLATFORM-API', 'error'), ui.diagnostics());
    assert.equal(ui.generate(), null);

    ui.code = sketch('#if CUSTOM_FEATURE\nledcAttach(2, 5000, 8);\n#endif');
    $('coreVersion').dispatchEvent(new win.Event('change'));
    ui.parse();
    assert.ok(getIssue('PLATFORM-API', 'warning'), ui.diagnostics());
    assert.ok(ui.generate(), ui.status().text);

    $('coreVersion').value = '3.1.2';
    $('coreVersion').dispatchEvent(new win.Event('change'));
    ui.code = sketch('timer1_write(8000);');
    ui.setMultiple(true);
    ui.parse();
    assert.ok(getIssue('ESP8266-RESOURCE', 'warning'), ui.diagnostics());
    assert.ok(ui.generate(), ui.status().text);

    $('coreVersion').value = '2.0.17';
    $('coreVersion').dispatchEvent(new win.Event('change'));
    const timer = sketch('timerBegin(0, 80, true);');
    ui.code = timer;
    ui.parse();
    $('togglePackage').click();
    $('addPackageBlock').click();
    $('packageNodeName').value = 'Второй таймер';
    [...$('packageNodeEditor').querySelectorAll('button')].find(button => button.textContent === 'Сохранить').click();
    await ui.openProjectFile('timer.ino', timer);
    assert.match(ui.status().text, /Загружен скетч блока/);
    $('btnCheckEsp32').click();
    const conflict = getIssue('PLATFORM-RESOURCE', 'warning');
    assert.match(conflict?.textContent || '', /аппаратный таймер 0.*строка 2/);
    assert.ok(ui.generate(), ui.status().text);
  } finally {
    ui.close();
  }
}

(async () => {
  diagnostics();
  await libraryUsage();
  await editor();
  console.log('PASS FLProg 9.8.7 compatibility: active macros, native APIs, dependencies, resource warnings and editor export');
})().catch(error => { console.error(error); process.exitCode = 1; });
