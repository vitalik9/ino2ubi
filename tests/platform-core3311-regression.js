'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const ids = {
  '2.0.17': 'esp32-arduino-2.0.17',
  '3.3.11': 'esp32-arduino-3.3.11',
  '3.1.2': 'esp8266-arduino-3.1.2'
};
const experimental = /Экспериментальный — компиляция не подтверждена/;
const neutral = '#include <Arduino.h>\nint value = 0; // out\nvoid setup() {}\nvoid loop() { value = 1; }';

(async () => {
  const ui = await openApp(), { win, $ } = ui;
  try {
    const { ino2ubiCompat: compat, ino2ubiPlatformCompatibility: platform,
      ino2ubiReverseParser: reader, ino2ubiReverseProject: reverse, ino2ubiPlatformDetection: detection } = win;
    const current = () => $('coreVersion').value;
    const report = () => $('platformReport').textContent;
    const select = core => {
      $('coreVersion').value = core;
      $('coreVersion').dispatchEvent(new win.Event('change'));
      assert.equal(current(), core);
      assert.equal(experimental.test(report()), false, report());
    };
    const save = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const reopen = async project => {
      $('btnClear').click();
      $('status').textContent = '';
      await ui.openProjectFile('profile.i2u.json', JSON.stringify(project));
      assert.equal(ui.status().error, false, ui.status().text);
    };
    const generate = async format => {
      const file = ui.generate();
      assert.ok(file, ui.status().text + ' ' + ui.diagnostics());
      const bytes = Buffer.from(await ui.readBytes(file));
      assert.equal(reader.parse(bytes).format, format);
      return bytes;
    };
    const openNative = async (bytes, name, selection) => {
      $('btnClear').click();
      $('status').textContent = '';
      Object.defineProperty($('fileUbi'), 'files', { value: [{ name,
        arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i = 0; i < 250 && $('ubiPicker').hidden && !$('codeInput').value.includes('void loop') && !ui.status().error; i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      if (!$('ubiPicker').hidden) {
        const options = [...$('ubiChoice').options].filter(option => !option.disabled);
        const option = selection ? options.find(option => option.textContent.trim().startsWith(selection)) : options[0];
        assert.ok(option, selection || name);
        $('ubiChoice').value = option.value;
        $('ubiChoice').dispatchEvent(new win.Event('change'));
        $('btnImportUbi').click();
      }
      assert.equal(ui.status().error, false, ui.status().text);
      assert.match($('codeInput').value, /void loop/);
    };

    assert.equal(current(), '2.0.17');
    assert.deepEqual(Array.from($('coreVersion').options, option => option.value), [...Object.keys(ids), '3.0.0']);
    assert.equal(compat.profileForCore('3.3.11').board, 'ESP32');
    assert.equal(compat.profileForCore('2.0.17').board, 'ESP32');
    assert.ok(Object.keys(ids).every(core => platform.supported(compat.profileForCore(core))));
    ui.code = neutral; ui.parse();
    let oldProject;
    for (const [core, id] of Object.entries(ids)) {
      select(core);
      const saved = await save();
      assert.equal(saved.settings.targetProfile, id);
      assert.equal(saved.code, neutral);
      if (core === '2.0.17') oldProject = saved;
      select(core === '3.3.11' ? '2.0.17' : '3.3.11');
      await reopen(saved);
      assert.equal(current(), core);
      assert.equal(experimental.test(report()), false);
      assert.equal((await save()).settings.targetProfile, id);
      await generate('professional');
    }
    console.log('PASS three profiles, JSON round trip and Professional export');

    delete oldProject.settings.targetProfile;
    select('3.3.11');
    await reopen(oldProject);
    assert.equal(current(), '2.0.17');
    assert.equal((await save()).settings.targetProfile, ids['2.0.17']);
    const oldPackage = JSON.parse(fs.readFileSync(path.join(root, 'examples/stage14_final_package.i2u.json'), 'utf8'));
    await reopen(oldPackage);
    for (const block of oldPackage.package.blocks) {
      delete block.workspace.core;
      delete block.workspace.targetProfile;
    }
    delete oldPackage.settings.targetProfile;
    await reopen(oldPackage);
    assert.equal(current(), '2.0.17');
    await generate('professional');
    select('3.3.11');
    const newPackage = await save();
    assert.ok(newPackage.package.blocks.some(block => block.workspace?.targetProfile === ids['3.3.11']));
    await reopen(newPackage);
    assert.equal(current(), '3.3.11');
    assert.doesNotMatch(report(), experimental);
    console.log('PASS legacy standalone/package JSON and per-block 3.3.11 persistence');

    const guarded = '#include <flprogUtilites.h>\nvoid setup() {\n' +
      '#if defined(RT_HW_ESP32_CORE_V3)\nledcAttach(2, 1000, 8);\n' +
      '#elif defined(RT_HW_ESP32_CORE_V2)\nledcSetup(0, 1000, 8);\n' +
      '#elif defined(RT_HW_CORE_ESP8266)\nanalogWriteFreq(1000);\n#endif\n}\nvoid loop() {}';
    for (const core of Object.keys(ids)) {
      const profile = compat.profileForCore(core);
      const view = platform.inspect(guarded, profile);
      const expected = core === '3.3.11' ? 'ledcAttach' : core === '2.0.17' ? 'ledcSetup' : 'analogWriteFreq';
      for (const fn of ['ledcAttach', 'ledcSetup', 'analogWriteFreq']) assert.equal(view.definite.includes(fn), fn === expected);
      const checked = platform.analyze(guarded, win.parseArduinoCode(guarded), profile, {}, view);
      assert.equal(checked.issues.some(issue => issue.severity === 'error'), false, JSON.stringify(checked.issues));
      assert.equal(checked.issues.some(issue => issue.code === 'PLATFORM-EXPERIMENTAL'), false);
    }
    const oldCalls = 'void setup() { ledcSetup(0, 1000, 8); timerBegin(0, 80, true); }\nvoid loop() {}';
    const newCalls = 'void setup() { ledcAttach(2, 1000, 8); timerBegin(1000000); }\nvoid loop() {}';
    const check = (source, core) => platform.analyze(source, win.parseArduinoCode(source), compat.profileForCore(core));
    assert.ok(check(oldCalls, '3.3.11').issues.some(issue => issue.severity === 'error' && /3\.3\.11/.test(issue.message)));
    assert.ok(check(newCalls, '2.0.17').issues.some(issue => issue.severity === 'error' && /2\.0\.17/.test(issue.message)));
    const checked = check(newCalls, '3.3.11');
    assert.ok(!checked.issues.some(issue => issue.severity === 'error'));
    assert.ok(!checked.claims.some(claim => claim.key === 'timer:1000000'));
    const unverifiedLibraries = check('#include <AsyncMqttClient.h>\nAsyncMqttClient client;\nvoid setup() {}\nvoid loop() {}', '3.3.11');
    assert.equal(unverifiedLibraries.libraryReplacements.length, 0);
    assert.ok(!unverifiedLibraries.issues.some(issue => issue.comparison?.status === 'compatible'));
    $('btnClear').click(); ui.code = oldCalls; ui.parse(); select('3.3.11');
    assert.doesNotMatch(ui.diagnostics(), experimental);
    assert.match(ui.diagnostics(), /ledcSetup.*3\.3\.11/s);
    assert.ok(ui.status().error);
    select('2.0.17'); assert.equal(ui.status().error, false, ui.status().text);
    console.log('PASS selected diagnostic path, version macros, no legacy timer-index claim');

    $('btnClear').click(); ui.code = newCalls; ui.parse();
    assert.equal(current(), '3.3.11');
    const generated3 = await generate('professional');
    const result3 = reader.parse(generated3);
    const inferred3 = detection.fromUbi(result3, reverse.choices(result3)[0]);
    assert.equal(inferred3.kind, 'family');
    assert.equal(inferred3.board, 'ESP32');
    assert.equal(inferred3.profile, undefined);
    select('2.0.17');
    await openNative(generated3, 'core3-api-without-version.ubi');
    assert.equal(current(), '2.0.17');
    assert.match(report(), /Точная версия Core не установлена/);
    const doc = new win.DOMParser().parseFromString(result3.source.xml, 'application/xml');
    const catalogue = Buffer.from('<sixx.object sixx.type="BlocksLibraryGroup" sixx.id="core3-catalogue">' +
      '<sixx.object sixx.name="typeClass" sixx.type="UserBlockFolderDescriptor"><sixx.object sixx.name="name" sixx.type="String">Core test</sixx.object></sixx.object>' +
      '<sixx.object sixx.name="elements" sixx.type="OrderedCollection">' +
      new win.XMLSerializer().serializeToString(doc.documentElement) + '</sixx.object></sixx.object>');
    const catalogueModel = reader.parse(catalogue);
    const catalogueProfile = detection.fromUbi(catalogueModel, reverse.choices(catalogueModel)[0]);
    assert.equal(catalogueProfile.kind, 'family');
    assert.equal(catalogueProfile.profile, undefined);
    const neutralUbi = fs.readFileSync(path.join(root, 'examples/stage17/MatrixIsolation.ubi'));
    await openNative(neutralUbi, 'MatrixIsolation.ubi');
    assert.equal(current(), '2.0.17');
    assert.match(report(), /Исходная платформа — не определена/);
    select('3.3.11');
    await openNative(neutralUbi, 'MatrixIsolation.ubi');
    assert.equal(current(), '3.3.11');
    assert.match(report(), /Исходная платформа — не определена/);
    assert.doesNotMatch(report(), experimental);
    console.log('PASS ambiguous UBI cannot assign exact experimental source version');

    const ubl = fs.readFileSync(path.join(root, 'tests/user-samples/ECOINS-7-blocks-test.ubl'));
    select('2.0.17');
    await openNative(ubl, 'ECOINS-7-blocks-test.ubl', '10.10.03.');
    assert.equal(current(), '2.0.17');
    for (const core of Object.keys(ids)) {
      select(core);
      await generate('legacy');
    }
    console.log('PASS independent Basic block from UBL, all three target selections');
  } finally {
    ui.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
