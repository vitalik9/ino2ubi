'use strict';

const assert = require('node:assert/strict');
const { loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');

async function main() {
  const win = loadProduction();
  try {
    await win.ino2ubiSyntax.initialize();
    const registry = win.ino2ubiLibraryReplacementRules;
    const { replacementCatalog } = win.ino2ubiLibraryAudit;
    const profile = win.ino2ubiCompat.profileForCore('2.0.17');
    const esp8266 = win.ino2ubiCompat.profileForCore('3.1.2');
    const system = ['Arduino.h', 'math.h', 'Preferences.h'];
    assert.deepEqual(Object.keys(registry.rules).sort(), Object.keys(replacementCatalog).sort());
    for (const [header, rule] of Object.entries(registry.rules)) {
      assert.equal(rule.source.header, header);
      assert.equal(rule.native.name, replacementCatalog[header].analog);
      assert.equal(rule.native.flprog, '9.8.7');
      assert.deepEqual(rule.native.headers, replacementCatalog[header].headers);
      assert.ok(rule.limits && Object.isFrozen(rule) && Object.isFrozen(rule.mappings));
      assert.equal(rule.dependencies.unresolved, 'block');
      assert.equal(rule.dependencies.attachments, 'preserve');
      assert.equal(rule.informational, system.includes(header));
      assert.equal(rule.modes.manual.active, !rule.informational);
      assert.equal(rule.modes.direct.active, false);
      assert.equal(rule.modes.adapter.active, false);
      assert.equal(rule.modes.direct.scope, 'operation');
      assert.equal(rule.modes.adapter.scope, 'operation');
      assert.equal(rule.modes.adapter.requiresAdapter, true);
      assert.equal(rule.modes.direct.requiresAdapter, false);
      assert.ok(Object.values(rule.modes).every(mode => mode.compilation.status === 'not-run' &&
        mode.compilation.profiles.length === 0));
      assert.ok(rule.mappings.every(mapping => mapping.arguments.detail && mapping.returns.detail &&
        mapping.requiresAdapter === (mapping.mode === 'adapter')));
    }
    assert.deepEqual(Array.from(registry.rules['AsyncTCP.h'].profiles, p => p.core), ['2.0.17']);
    assert.deepEqual(Array.from(registry.rules['ESPAsyncTCP.h'].profiles, p => p.core), ['3.1.2']);
    assert.deepEqual(Array.from(registry.rules['Preferences.h'].profiles, p => p.core), ['2.0.17']);
    assert.match(registry.rules['AsyncMqttClient.h'].service[0], /pool\(\)/);

    function check(statements, settings, selectedProfile = profile, includes = '#include <AsyncMqttClient.h>\n') {
      const source = includes + 'AsyncMqttClient mqtt;\nvoid setup() {\n' + statements + '\n}\nvoid loop() {}';
      return win.ino2ubiPlatformCompatibility.analyze(source, win.parseArduinoCode(source), selectedProfile, settings);
    }

    const source = 'mqtt.connected(); mqtt.publish("a", 0, false, "b");';
    const plans = check(source).libraryReplacements;
    const plan = plans.find(item => item.header === 'AsyncMqttClient.h');
    assert.ok(plan.manualReview);
    assert.equal(plan.mode, null);
    assert.equal(plan.automatic, false);
    assert.ok(plan.blockers.includes('usage-incomplete'));
    assert.ok(plan.blockers.includes('source-unverified'));
    assert.ok(plan.blockers.includes('dependencies-unverified'));
    const connected = plan.matches.find(item => item.use.symbol === 'connected');
    const publish = plan.matches.find(item => item.use.symbol === 'publish');
    assert.equal(connected.comparison.status, 'compatible');
    assert.equal(connected.mapping.mode, 'direct');
    assert.equal(connected.mapping.returns.kind, 'identity');
    assert.equal(publish.mapping.mode, 'adapter');
    assert.equal(publish.mapping.arguments.kind, 'adapter');
    assert.ok(plans.some(item => item.header === 'AsyncTCP.h' && item.blockers.includes('source-unverified')));

    const bestCaseEvidence = { directInclude: true, providerVerified: true, completeUsage: true, dependenciesVerified: true };
    for (const usage of [connected.use, publish.use]) {
      const single = registry.assess(plan.header, profile, { ...bestCaseEvidence, usages: [usage] });
      assert.equal(single.automatic, false);
      assert.deepEqual(Array.from(single.blockers), ['automatic-mode-unverified']);
    }
    assert.ok(registry.assess(plan.header, esp8266, { ...bestCaseEvidence, usages: [connected.use] }).manualReview);
    for (const wrong of [win.ino2ubiCompat.profileForCore('3.3.11'), { ...profile, core: '3.1.2' }]) {
      const unsupported = registry.assess(plan.header, wrong, bestCaseEvidence);
      assert.ok(unsupported.blockers.includes('profile-unverified'));
      assert.equal(unsupported.manualReview, false);
    }
    assert.deepEqual(Array.from(registry.assess('Unrecognized.h', profile).blockers), ['no-rule']);

    const uncertain = check('mqtt.mystery(); createClient().publish("a", "b"); mqtt.setWill("a", 0, false, "b");')
      .libraryReplacements.find(item => item.header === plan.header);
    assert.equal(uncertain.automatic, false);
    for (const reason of ['api-unconfirmed', 'api-unsupported', 'mapping-missing'])
      assert.ok(uncertain.blockers.includes(reason), reason);
    assert.ok(uncertain.matches.some(item => item.use.symbol === 'mystery' && !item.use.confirmed));
    assert.ok(uncertain.matches.some(item => item.use.symbol === 'setWill' && item.comparison.status === 'absent'));
    assert.ok(uncertain.matches.some(item => item.use.subject.includes('выражение.publish') && !item.use.confirmed));

    const qos = check('mqtt.publish("a", 1, false, "b");').libraryReplacements.find(item => item.header === plan.header);
    assert.ok(qos.blockers.includes('api-unsupported'));
    assert.ok(qos.matches.some(item => item.use.symbol === 'publish' && item.mapping && item.comparison.status === 'partial'));
    const missingMapping = check('mqtt.setCredentials("name", "value");').libraryReplacements.find(item => item.header === plan.header);
    assert.ok(missingMapping.blockers.includes('mapping-missing'));
    assert.ok(missingMapping.matches.some(item => item.use.symbol === 'setCredentials' &&
      item.comparison.status === 'adaptation' && !item.mapping));
    const conditional = check('', {}, profile, '#if FEATURE\n#include <AsyncMqttClient.h>\n#endif\n').libraryReplacements;
    assert.ok(conditional.find(item => item.header === plan.header).blockers.includes('source-unverified'));
    const inactive = check('', {}, profile, '#if 0\n#include <AsyncMqttClient.h>\n#endif\n').libraryReplacements;
    assert.ok(!inactive.some(item => item.header === plan.header));
    for (const header of system) {
      const item = registry.assess(header, profile, bestCaseEvidence);
      assert.ok(item.blockers.includes('information-only'));
      assert.equal(item.automatic, false);
      assert.equal(item.manualReview, false);
    }

    const payload = Uint8Array.from([0x61, 0x62, 0x63]);
    const attached = [{ directory: { name: 'async-mqtt-client', entries: [
      { name: 'AsyncMqttClient', extension: '.h', bytes: payload }
    ] } }];
    const withAttachments = check('mqtt.connected();', { embeddedLibraries: attached })
      .libraryReplacements.find(item => item.header === plan.header);
    assert.ok(withAttachments.blockers.includes('attachments-present'));
    assert.deepEqual(Array.from(payload), [0x61, 0x62, 0x63]);
    assert.equal(win.ino2ubiLibraryReplacementRules.apply, undefined);
    console.log('PASS library replacement registry, three modes, exact profiles, and fail-closed preflight');
  } finally {
    win.close();
  }
}

async function preview() {
  const ui = await openApp();
  try {
    const { $, win } = ui;
    const source = [
      '#include <AsyncMqttClient.h>', '#include <NTPClient.h>', '#include <Preferences.h>', '#include <math.h>',
      'AsyncMqttClient mqtt;', 'NTPClient timeClient;', 'Preferences store;',
      'void notify(char*, char*, AsyncMqttClientMessageProperties, size_t, size_t, size_t) {}',
      'void setup() {',
      '  if (mqtt.connected()) mqtt.publish("a", 0, false, "b");',
      '  mqtt.onMessage(notify); mqtt.mystery(); timeClient.forceUpdate();',
      '  store.putInt("key", 1); volatile double value = 4; (void)std::sqrt(value);',
      '  pinMode(5, OUTPUT);',
      '}', 'void loop() {}'
    ].join('\n');
    ui.code = source;
    ui.setBlockName('Предпросмотр API');
    ui.setEn(true);
    ui.parse();
    const readProject = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const before = await readProject();
    assert.equal($('esp32Diagnostics').querySelector('[data-library-replacements]'), null);
    const request = $('esp32Diagnostics').querySelector('[data-library-replacement-request]');
    assert.ok(request, ui.diagnostics());
    request.click();
    const plan = $('esp32Diagnostics').querySelector('[data-library-replacements]');
    assert.ok(plan, ui.diagnostics());
    assert.equal(plan.open, true);
    const row = header => plan.querySelector('[data-replacement-header="' + header + '"]');
    const mqttPlan = row('AsyncMqttClient.h');
    mqttPlan.querySelector('summary').click();
    assert.equal(mqttPlan.open, true);
    const details = mqttPlan.textContent;
    assert.match(details, /ESP32 Core 2\.0\.17/);
    assert.match(details, /<AsyncMqttClient\.h>.*<flprogNetwork\.h>/s);
    assert.match(details, /Подтверждённые соответствия отдельных операций.*mqtt\.connected/s);
    assert.match(details, /Рекомендации для ручной адаптации.*mqtt\.publish.*Требуется адаптер/s);
    assert.match(details, /Обработчик notify/);
    assert.match(details, /Неподтверждённые соответствия.*mqtt\.mystery/s);
    assert.match(details, /pool\(\).*<AsyncTCP\.h>/s);
    assert.doesNotMatch(details, /\.\.|Автоматический режим для всей библиотеки не подтверждён/);
    assert.match(row('NTPClient.h').textContent, /timeClient\.forceUpdate.*syncNow/s);
    for (const header of ['Arduino.h', 'math.h', 'Preferences.h']) {
      assert.equal(row(header), null);
    }
    const library = plan.querySelector('[data-replacement-library]');
    const choose = header => {
      library.value = header;
      library.dispatchEvent(new win.Event('change'));
      assert.equal(plan.querySelector('[data-replacement-action="apply"]').disabled, true);
      assert.equal(plan.querySelector('[data-replacement-confirmation]').hidden, true);
      return plan.querySelector('[data-replacement-status]').textContent;
    };
    assert.match(choose('AsyncMqttClient.h'), /Автоматический режим для всей библиотеки не подтверждён/);
    assert.equal(plan.querySelector('textarea, input, [contenteditable]'), null);
    assert.equal($('codeInput').value, source);
    assert.deepEqual(await readProject(), before);
    const ub = await ui.readUbi(ui.generate());
    assert.match(ub, /AsyncMqttClient\.h/);
    assert.doesNotMatch(ub, /flprogNetwork\.h/);
    assert.equal($('codeInput').value, source);
    $('coreVersion').value = '3.3.11';
    $('coreVersion').dispatchEvent(new win.Event('change'));
    assert.equal($('esp32Diagnostics').querySelector('[data-library-replacements]'), null);
    $('coreVersion').value = '2.0.17';
    $('coreVersion').dispatchEvent(new win.Event('change'));
    assert.ok($('esp32Diagnostics').querySelector('[data-library-replacement-request]'));
    ui.code = source + '\n// edited';
    $('codeInput').dispatchEvent(new win.Event('input'));
    assert.equal($('esp32Diagnostics').querySelector('[data-library-replacements]'), null);
    assert.equal($('esp32Diagnostics').querySelector('[data-library-replacement-request]'), null);
    ui.code = '#include <Arduino.h>\n#include <math.h>\n#include <Preferences.h>\n' +
      '#include <flprogMqttUserBlocks.h>\nFLProgNetworkMqttClient client;\n' +
      'void setup() { (void)millis(); (void)sqrt(4.0); }\nvoid loop() {}';
    ui.parse();
    assert.equal($('esp32Diagnostics').querySelector('[data-library-replacements]'), null);
    assert.doesNotMatch(ui.diagnostics(), /millis|LIBRARY-API|LIBRARY-ALTERNATIVE|PLATFORM-MQTT/);
    console.log('PASS read-only library replacement preview, project snapshots and unchanged UBI includes');
  } finally {
    ui.close();
  }
}

main().then(preview).catch(error => { console.error(error); process.exitCode = 1; });
