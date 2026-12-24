'use strict';

const assert = require('node:assert/strict');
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
    assert.equal(version, '2.24.1');
    assert.match(date, /^\d{4}-\d{2}-\d{2}$/);
    const dateLabel = date.split('-').reverse().join('.');
    assert.equal($('versionSpan').textContent, version);
    assert.equal($('lastUpdatedSpan').dateTime, date);
    assert.equal($('lastUpdatedSpan').textContent, dateLabel);
    assert.equal(filename, 'INO2UBI_AI_GUIDE_v15.txt');
    assert.ok(text.includes(`Редакция v15 для INO2UBI ${version}. Дата обновления конвертера ${dateLabel}.`));
    assert.match(text, /10\. RemoteXY/);
    assert.match(text, /Tree-sitter/);
    assert.match(text, /Семантическая проверка компилятором в INO2UBI отложена/);
    assert.match(text, /Поддерживаемый пользовательский код экспортируется и без параметров/);
    assert.match(text, /слишком много|избыточное количество/);
    assert.match(text, /#define REMOTEXY_CLOUD_TOKEN ""/);
    assert.match(text, /if \(threshold > 0\) \{ RemoteXY\.value_01 = RemoteXY\.edit_03; \}/);
    assert.doesNotMatch(text, /MQTT/);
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
  } finally { ui.close(); }
  console.log('PASS local AI guide, copy fallbacks, UTF-8 TXT, single block and linked-package examples');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
