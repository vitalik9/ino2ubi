'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load.js');
const { openApp } = require('./lib/ui.js');
const { cppSyntax, parseUbi } = require('./lib/ubi.js');

function example(guide, name, ending) {
  const marker = `--- ${name} ---\n`;
  const start = guide.indexOf(marker);
  assert.notEqual(start, -1, name);
  const end = guide.indexOf(`\n--- ${ending} ---`, start);
  assert.notEqual(end, -1, name);
  return guide.slice(start + marker.length, end) + '\n';
}

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  try {
    const { text, filename } = win.ino2ubiAiGuide;
    const { version, date } = win.eval('({ version: VERSION, date: LAST_UPDATED })');
    assert.equal(version, '2.25');
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    const dateLabel = date.split('-').reverse().join('.');
    assert.equal($('versionSpan').textContent, version);
    assert.equal($('lastUpdatedSpan').dateTime, date);
    assert.equal($('lastUpdatedSpan').textContent, dateLabel);
    assert.equal(filename, 'INO2UBI_AI_GUIDE_v16.txt');
    assert.ok(text.includes(`Редакция v16 для INO2UBI ${version}. Дата обновления конвертера ${dateLabel}.`));
    assert.match(text, /10\. RemoteXY/);
    assert.match(text, /Tree-sitter/);
    assert.match(text, /Семантическая проверка компилятором в INO2UBI отложена/);
    assert.match(text, /Поддерживаемый пользовательский код экспортируется и без параметров/);
    assert.match(text, /слишком много|избыточное количество/);
    assert.match(text, /#define REMOTEXY_CLOUD_TOKEN ""/);
    assert.match(text, /if \(threshold > 0\) \{ RemoteXY\.value_01 = RemoteXY\.edit_03; \}/);
    const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(text, read(filename));
    for (const token of ['2.0.17', '3.3.11', '3.1.2', 'STM32duino Core 3.0.0',
      'STM32F103x6', 'STM32F103xB', 'STM32F103xE', 'STM32F103xG', 'C++17',
      'HardwareTimer', 'CMSIS', 'TIM4', 'visible:', 'BLEAdvertisedDeviceCallbacks',
      'ledcAttachChannel', 'AsyncMqttClient']) {
      assert.ok(text.includes(token), token);
    }
    assert.match($('btnAiGuide').textContent, /v16/);
    assert.match($('btnDownloadAiGuide').textContent, /v16/);
    assert.match(read('README.md'), /\(INO2UBI_AI_GUIDE_v16\.txt\)/);
    assert.doesNotMatch(read('README.md'), /INO2UBI_AI_GUIDE(?:_v(?:7|8|9|10|13|15))?\.txt/);
    assert.match(text, /Новые блоки STM32F103 из INO создаются только в формате Code Professional/);
    const guideText = $('aiGuideText');
    const copy = $('btnCopyAiGuide');
    const status = $('aiGuideStatus');
    assert.ok($('modalHelp').hidden);
    $('btnAiGuide').click();
    assert.ok(!$('modalHelp').hidden && $('aiGuide').open && !$('helpOverview').open);
    assert.equal(win.document.activeElement, copy);
    assert.ok(guideText.readOnly);
    assert.equal(guideText.value, text);
    assert.match(text, /FLProg 9\.8\.7/);

    let clipboard;
    Object.defineProperty(win.navigator, 'clipboard', { configurable:true,
      value:{ writeText: async value => { clipboard = value; } } });
    copy.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(clipboard, text);
    assert.match(status.textContent, /скопирована/);
    Object.defineProperty(win.navigator, 'clipboard', { configurable:true,
      value:{ writeText: async () => { throw new Error('Clipboard permission denied'); } } });
    win.document.execCommand = command => {
      assert.equal(command, 'copy');
      assert.equal(win.document.activeElement, guideText);
      assert.equal(guideText.selectionStart, 0);
      assert.equal(guideText.selectionEnd, text.length);
      return true;
    };
    copy.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(status.textContent, /скопирована/);
    Object.defineProperty(win.navigator, 'clipboard', { configurable:true, value:undefined });
    win.document.execCommand = undefined;
    copy.click();
    assert.match(status.textContent, /Ctrl\+C/);
    assert.equal(guideText.selectionEnd, text.length);

    $('btnDownloadAiGuide').click();
    const download = ui.downloads.at(-1);
    assert.equal(download.name, filename);
    assert.equal(download.blob.type, 'text/plain;charset=utf-8');
    assert.equal(await ui.readText(download), text);
    win.document.dispatchEvent(new win.KeyboardEvent('keydown', { key:'Escape', bubbles:true }));
    assert.ok($('modalHelp').hidden);
    assert.equal(win.document.activeElement, $('btnAiGuide'));
    $('btnHelp').click();
    assert.ok(!$('modalHelp').hidden && $('helpOverview').open && !$('aiGuide').open);
    const helpDate = $('helpOverview').querySelector('time[data-release-date]');
    assert.equal($('helpOverview').querySelector('[data-release-version]').textContent, version);
    assert.equal(helpDate.dateTime, date);
    assert.equal(helpDate.textContent, dateLabel);
    $('modalHelpClose').click();

    const singleSource = example(text, 'ThresholdGate.ino', 'Конец файла');
    assert.deepEqual((await cppSyntax(singleSource)).problems, []);
    ui.code = singleSource;
    ui.parse();
    const singleDownload = ui.generate();
    assert.ok(singleDownload, ui.status().text);
    const single = parseUbi(win, await ui.readUbi(singleDownload));
    assert.deepEqual(single.inputs.map(input => input.name), ['signal']);
    assert.deepEqual(single.outputs.map(output => output.name), ['reached']);
    assert.deepEqual(single.params.map(parameter => parameter.name), ['Порог срабатывания']);

    const professional = win.ino2ubiProfessional;
    const writerSource = example(text, 'PackageWriter.ino', 'Конец файла');
    const readerSource = example(text, 'PackageReader.ino', 'Конец файла');
    const result = professional.build({template:win.ino2ubiProfessionalTemplate, name:'GuidePackage',
      parameters:{packageLimit:{type:'int', default:7, minimumValue:0, maximumValue:1000}},
      commonCode:{declare:example(text,'Общий Declare','Конец секции'),
        function:example(text,'Общие Functions','Конец секции'), symbols:['packageCounter','getPackageLimit']},
      blocks:[{name:'PackageWriter', source:writerSource}, {name:'PackageReader', source:readerSource}]});
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(result.xml).valid);
    const shared = professional.inspectCodeLayout(result.xml, true).common;
    const writer = professional.inspectCodeLayout(result.xml, false, [0]).instance;
    const reader = professional.inspectCodeLayout(result.xml, false, [1]).instance;
    const render = (parts, suffix = '') => Array.from(parts, part => part.text
      .replaceAll('<UUID мультиблока>', '_package').replaceAll('<UUID экземпляра>', suffix)
      .replace(/<(packageLimit|tick|countOut|atLimit)>/g, '$1')).join('\n');
    assert.match(render(shared.declare), /int packageCounter_package = 0;/);
    assert.match(render(shared.function), /getPackageLimit_package\(\).*return packageLimit/s);
    assert.match(render(writer.loop, 'writer'), /\+\+packageCounter_package/);
    assert.match(render(reader.loop, 'reader'), /countOut = packageCounter_package/);
    assert.match(render(reader.loop, 'reader'), /atLimit = countOut >= getPackageLimit_package\(\)/);
    const translationUnit = [
      'int packageLimit = 7, countOut = 0; bool tick = false, atLimit = false;',
      render(shared.declare), render(writer.declare, 'writer'), render(reader.declare, 'reader'), render(shared.function),
      'void setup() {', render(writer.setup, 'writer'), render(reader.setup, 'reader'), '}',
      'void loop() {', render(writer.loop, 'writer'), render(reader.loop, 'reader'), '}'
    ].join('\n');
    assert.deepEqual((await cppSyntax(translationUnit)).problems, []);

    const samples = [
      ['DigitalAnalog.ino', 'stage32.5', ['professional']],
      ['HardwareTimer.ino', 'stage32.5', ['professional']],
      ['PeripheralTypes.ino', 'stage32.5', ['professional']],
      ['Visible.ino', 'stage32.5', ['professional']],
      ['HardwareTimer.basic.ino', 'stage32.6', ['professional']]
    ];
    for (const [name, directory, modes] of samples) {
      const label = directory === 'stage32.6' ? name + ' (\u0440\u0435\u043a\u043e\u043d\u0441\u0442\u0440\u0443\u043a\u0446\u0438\u044f)' : name;
      const source = example(text, label, '\u041a\u043e\u043d\u0435\u0446 \u0444\u0430\u0439\u043b\u0430');
      assert.equal(source, read('examples/' + directory + '/' + name).trimEnd() + '\n', name);
      for (const mode of modes) {
        $('btnClear').click();
        ui.code = source;
        $('coreVersion').value = '3.0.0';
        $('coreVersion').dispatchEvent(new win.Event('change'));
        $('stm32Group').value = 'STM32F103xB';
        $('stm32Group').dispatchEvent(new win.Event('change'));
        ui.setBlockName('Guide_' + name.split('.')[0]);
        ui.parse();
        assert.equal(ui.status().error, false, ui.status().text);
        assert.equal($('stm32ExportFormat').hidden, true);
        assert.equal($('exportMode').value, 'professional');
        const output = ui.generate();
        assert.ok(output, name + ' ' + mode + ': ' + ui.status().text);
        const model = win.ino2ubiReverseParser.parse(await ui.readBytes(output));
        assert.equal(model.format, mode === 'basic' ? 'legacy' : 'professional');
        assert.equal(model.blocks.length, 1);
        assert.equal(model.diagnostics.length, 0);
        const choice = win.ino2ubiReverseProject.choices(model)[0];
        const detected = win.ino2ubiPlatformDetection.fromUbi(model, choice);
        assert.equal(detected.profile?.id, 'stm32f103-arduino-3.0.0');
        assert.equal(detected.controllerGroup, 'STM32F103xB');
      }
    }
  } finally { ui.close(); }
  console.log('PASS local AI guide, copy fallbacks, UTF-8 TXT, single block, linked-package and STM32F103 examples');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
