'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const profiles = {
  '2.0.17': 'esp32-arduino-2.0.17',
  '3.3.11': 'esp32-arduino-3.3.11',
  '3.1.2': 'esp8266-arduino-3.1.2',
  '3.0.0': 'stm32f103-arduino-3.0.0'
};
const groups = ['STM32F103x6', 'STM32F103xB', 'STM32F103xE', 'STM32F103xG'];
const neutral = '#include <Arduino.h>\nint Value = 0; // out\nvoid setup() {}\nvoid loop() { Value = 1; }';

(async () => {
  const ui = await openApp(), { win, $ } = ui;
  try {
    const compat = win.ino2ubiCompat, detection = win.ino2ubiPlatformDetection;
    const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
    const platform = win.ino2ubiPlatformCompatibility;
    const seen = [];
    win.ino2ubiPlatformCompatibility = { ...platform, analyze(...args) {
      seen.push(args[2]);
      return platform.analyze(...args);
    } };
    const select = core => {
      $('coreVersion').value = core;
      $('coreVersion').dispatchEvent(new win.Event('change'));
      assert.equal($('coreVersion').value, core);
      assert.equal($('stm32GroupLabel').hidden, core !== '3.0.0');
    };
    const group = value => {
      $('stm32Group').value = value;
      $('stm32Group').dispatchEvent(new win.Event('change'));
      assert.equal($('stm32Group').value, value);
    };
    const save = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const reopen = async project => {
      $('status').textContent = '';
      await ui.openProjectFile('stm32-profile.i2u.json', JSON.stringify(project));
      assert.match(ui.status().text, /Открыт/, ui.status().text);
      assert.equal(ui.status().error, false, ui.status().text);
    };
    const exportArchive = async () => {
      const download = ui.generate();
      assert.ok(download, ui.status().text + ' ' + ui.diagnostics());
      return reader.parse(Buffer.from(await ui.readBytes(download)));
    };
    const openNative = async (bytes, name, title) => {
      $('btnClear').click();
      $('status').textContent = '';
      Object.defineProperty($('fileUbi'), 'files', { value: [{ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i = 0; i < 300 && $('ubiPicker').hidden && !$('codeInput').value.includes('void loop') && !ui.status().error; i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      if (!$('ubiPicker').hidden) {
        if (title) {
          const item = [...$('ubiChoice').options].find(option => !option.disabled && option.textContent.trim().startsWith(title));
          assert.ok(item, title);
          $('ubiChoice').value = item.value;
          $('ubiChoice').dispatchEvent(new win.Event('change'));
        }
        $('btnImportUbi').click();
      }
      assert.equal(ui.status().error, false, ui.status().text);
      assert.match($('codeInput').value, /void loop/);
    };

    assert.equal($('coreVersion').value, '2.0.17');
    assert.equal($('stm32GroupLabel').hidden, true);
    assert.deepEqual(Array.from($('coreVersion').options, option => option.value), Object.keys(profiles));
    assert.deepEqual(Array.from($('stm32Group').options, option => option.value), groups);
    ui.code = neutral; ui.parse();
    for (const [core, id] of Object.entries(profiles)) {
      select(core);
      assert.equal((await save()).settings.targetProfile, id);
      assert.ok(platform.supported(compat.profileForCore(core)));
    }
    assert.equal($('stm32Group').value, 'STM32F103xB');
    assert.equal(compat.profileForCore('3.0.0').controllerGroup, 'STM32F103xB');
    console.log('PASS four target profiles and default ESP32/STM32 groups');

    for (const selected of groups) {
      group(selected);
      const saved = await save();
      assert.equal(saved.settings.targetProfile, profiles['3.0.0']);
      assert.equal(saved.settings.controllerGroup, selected);
      assert.equal(seen.at(-1).controllerGroup, selected);
      assert.equal(seen.at(-1).board, 'STM32F103');
      await reopen(saved);
      assert.equal($('coreVersion').value, '3.0.0');
      assert.equal($('stm32Group').value, selected);
      assert.equal((await save()).settings.controllerGroup, selected);
    }
    const guarded = '#ifdef STM32F103x6\nint low;\n#else\nint other;\n#endif\n#ifdef ESP8266\nint wrong;\n#endif';
    const view = platform.inspect(guarded, compat.profileForCore('3.0.0', groups[0]));
    assert.match(view.definite, /int low/);
    assert.doesNotMatch(view.definite, /int other|int wrong/);
    const checked = platform.analyze(neutral, win.parseArduinoCode(neutral), compat.profileForCore('3.0.0', groups[3]));
    assert.equal(checked.controllerGroup, groups[3]);
    assert.equal(checked.libraryReplacements.length, 0);
    assert.equal(checked.claims.length, 0);
    const headers = win.ino2ubiLibraryAudit.analyze(['#include <WiFi.h>'], { targetProfile: profiles['3.0.0'] });
    assert.notEqual(headers.includes[0].status, 'core');
    assert.equal(headers.replacementReports.length, 0);
    assert.throws(() => win.ino2ubiPlatformAdaptation.plan(neutral, { board: 'STM32F103' }, compat.profileForCore('2.0.17')));
    assert.throws(() => win.ino2ubiPlatformAdaptation.plan(neutral, { board: 'ESP32' }, compat.profileForCore('3.0.0')));
    assert.equal(compat.profileForCore('3.0.0', 'STM32F407'), undefined);
    assert.equal(platform.supported({ ...compat.profileForCore('3.0.0'), controllerGroup: 'STM32F407' }), false);
    assert.throws(() => compat.restoreSettings({ targetProfile: profiles['3.0.0'], controllerGroup: 'STM32F407' }));
    console.log('PASS all group selections, JSON, selected group diagnostic context and invalid group rejection');

    const old = await save();
    delete old.settings.controllerGroup;
    delete old.settings.targetProfile;
    await reopen(old);
    assert.equal($('coreVersion').value, '2.0.17');
    assert.equal($('stm32GroupLabel').hidden, true);
    assert.equal((await save()).settings.controllerGroup, undefined);
    const legacy = JSON.parse(fs.readFileSync(path.join(root, 'examples/stage14_final_package.i2u.json'), 'utf8'));
    delete legacy.settings.targetProfile;
    await reopen(legacy);
    assert.equal($('coreVersion').value, '2.0.17');
    assert.equal($('stm32GroupLabel').hidden, true);
    assert.equal((await exportArchive()).format, 'professional');
    console.log('PASS old standalone and package JSON and Professional export');

    const bytes = fs.readFileSync(path.join(root, 'examples/PWM_STM32.ubl'));
    const model = reader.parse(bytes), choices = reverse.choices(model);
    assert.equal(model.blocks.length, 15);
    for (const choice of choices) {
      const found = detection.fromUbi(model, choice);
      assert.equal(found.board, 'STM32F103', choice.title);
      assert.equal(found.kind, 'family');
      assert.equal(found.profile, undefined);
      assert.equal(found.controllerGroup, undefined);
    }
    const individualMetadata = choices.find(choice => choice.individual);
    const blockKey = individualMetadata.keys[0];
    const nodes = [...model.graph.nodes];
    const versionKey = nodes.length;
    nodes.push({ key: versionKey, name: 'targetProfile', type: 'String', text: profiles['3.0.0'] });
    const groupKey = nodes.length;
    nodes.push({ key: groupKey, name: 'controller', type: 'String', text: 'STM32F103xE' });
    nodes[blockKey] = { ...nodes[blockKey], children: [...nodes[blockKey].children, versionKey, groupKey] };
    const explicit = detection.fromUbi({ ...model, graph: { ...model.graph, nodes } }, individualMetadata);
    assert.equal(explicit.profile.id, profiles['3.0.0']);
    assert.equal(explicit.controllerGroup, 'STM32F103xE');

    select('2.0.17');
    await openNative(bytes, 'PWM_STM32.ubl');
    assert.equal($('coreVersion').value, '3.0.0');
    assert.equal($('stm32Group').value, 'STM32F103xB');
    assert.match($('platformReport').textContent, /Группа контроллера не установлена/);
    group('STM32F103xE');
    const packageSaved = await save();
    assert.equal(packageSaved.settings.sourcePlatform, 'STM32F103');
    assert.equal(packageSaved.settings.sourceProfile, undefined);
    assert.equal(packageSaved.settings.sourceControllerGroup, undefined);
    assert.equal(packageSaved.package.blocks.length, 15);
    assert.equal(packageSaved.package.blocks[0].workspace.controllerGroup, 'STM32F103xE');
    assert.equal(packageSaved.package.blocks[1].workspace.controllerGroup, 'STM32F103xB');
    await reopen(packageSaved);
    assert.equal($('stm32Group').value, 'STM32F103xE');
    assert.equal((await save()).package.blocks[1].workspace.controllerGroup, 'STM32F103xB');
    const exported = await exportArchive();
    assert.equal(exported.format, 'legacy');
    assert.deepEqual(Array.from(exported.graph.byId.keys()).sort(), Array.from(model.graph.byId.keys()).sort());
    assert.equal(JSON.stringify(exported.tree), JSON.stringify(model.tree));
    assert.equal(JSON.stringify(exported.blocks), JSON.stringify(model.blocks));
    console.log('PASS original PWM UBL family detection, unknown origin version/group, per-block JSON and native IDs/structure');

    select('2.0.17');
    await openNative(bytes, 'PWM_STM32.ubl', 'PWM_PA6_PA7');
    assert.equal($('coreVersion').value, '3.0.0');
    assert.equal($('stm32Group').value, 'STM32F103xB');
    const individual = await exportArchive();
    assert.equal(individual.blocks.length, 1);
    const original = model.blocks.find(block => block.name === individual.blocks[0].name);
    assert.ok(original);
    assert.equal(individual.blocks[0].logicalId.value, original.logicalId.value);
    assert.equal(JSON.stringify(individual.blocks[0].settings), JSON.stringify(original.settings));
    const individualChoice = reverse.choices(individual)[0];
    const found = detection.fromUbi(individual, individualChoice);
    assert.equal(found.board, 'STM32F103');
    assert.equal(found.profile, undefined);
    assert.equal(found.controllerGroup, undefined);
    console.log('PASS independent PWM Basic UBI export and recognition, native logical ID preserved');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
