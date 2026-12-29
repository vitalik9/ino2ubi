'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui.js');
const { cppSyntax, parseUbi, stableXmlHash, assertHistoricalFixture } = require('./lib/ubi.js');

const fixtures = path.join(__dirname, '..', 'examples', 'stage11');
const writeFixtures = process.argv.includes('--write-fixtures');

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const downloads = [];
  const tab = name => win.document.querySelector(`[data-tab="${name}"]`).click();
  const click = node => {
    assert.ok(node && !node.closest('[hidden]') && !node.disabled, node?.textContent);
    const panel = node.closest('.tab-content');
    if (panel) assert.ok(panel.classList.contains('active'), panel.id);
    node.click();
  };
  const press = id => click($(id));
  const choose = label => click(win.document.querySelector(`button[aria-label="${label}"]`));
  const button = (id, title) => click(Array.from($(id).querySelectorAll('button')).find(node => node.textContent === title));
  const set = (field, value) => {
    field.value = value;
    assert.equal(field.value, value, field.id);
    field.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const gen = (label, value) => set(Array.from($('generationEditor').querySelectorAll('label'))
    .find(node => node.firstChild.textContent === label).control, value);
  const saveGeneration = () => {
    button('generationEditor', 'Сохранить');
    assert.ok($('generationEditor').hidden, $('generationStatus').textContent);
  };
  const rename = name => { set($('packageNodeName'), name); button('packageNodeEditor', 'Сохранить'); };
  const property = (name, list = 'varBody') => click($(list).querySelector(`button[aria-label="Свойства параметра ${name}"]`));
  const editGeneration = (list, name) => click(Array.from($(list).querySelectorAll('button'))
    .find(node => node.getAttribute('aria-label').startsWith(`Изменить ${name} ·`)));
  const ensurePreview = () => { if ($('codeLayout').hidden) press('toggleCodeLayout'); };
  const load = async name => {
    const sketch = fs.readFileSync(path.join(fixtures, name), 'utf8');
    const syntax = await cppSyntax(sketch);
    assert.ok(syntax.ok, JSON.stringify(syntax.problems));
    await ui.openProjectFile(name, sketch);
    assert.ok(!ui.status().error, ui.status().text);
    return sketch;
  };
  const capture = async (file, packageScope = false, blockPath) => {
    const ubi = ui.generate();
    assert.ok(ubi, ui.status().text);
    assert.equal(ubi.name, file);
    const xml = await ui.readUbi(ubi);
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(xml).valid);
    ui.assertCodePreview(xml, packageScope, blockPath);
    const project = await ui.readText(ui.saveProject());
    const reopened = await openApp();
    try {
      await reopened.openProjectFile('roundtrip.i2u.json', project);
      const exportAgain = reopened.generate();
      assert.ok(exportAgain, reopened.status().text);
      assert.equal(stableXmlHash(reopened.win, await reopened.readUbi(exportAgain)), stableXmlHash(win, xml), file);
    } finally { reopened.close(); }
    downloads.push({ file, ubi, xml });
    return xml;
  };

  try {
    await load('stage11_counter.ino');
    assert.equal(ui.generate(), null);
    assert.match(ui.status().text, /Парсить код/);
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    ui.setBlockName('stage11_single');
    ui.setEn(true);
    ui.setMultiple(true);

    press('btnSuggestParameters');
    property('threshold', 'parameterCandidatesBody');
    set($('parameterName'), 'Threshold');
    set($('parameterForm'), 'radio');
    for (const [value, label] of [['7', 'Early'], ['9', 'Normal'], ['12', 'Late']]) {
      press('btnAddParameterChoice');
      const [choiceValue, choiceLabel] = $('parameterChoiceRows').lastElementChild.children;
      set(choiceValue, value);
      set(choiceLabel, label);
    }
    press('modalSave');
    click($('parameterCandidatesBody').querySelector('input[aria-label="Выбрать Threshold"]'));
    press('btnApplyParameterCandidates');
    assert.ok($('parameterCandidates').hidden, $('parameterCandidatesStatus').textContent);
    property('DebugEnabled');
    set($('parameterForm'), 'checkbox');
    press('modalSave');

    tab('generation');
    press('addGenerationCondition');
    gen('Имя условия', 'Show threshold');
    gen('Параметр', 'DebugEnabled');
    gen('Булево значение', 'true');
    saveGeneration();
    editGeneration('generationVisibility', 'Threshold (threshold)');
    gen('Режим условия', 'true');
    gen('Условие', 'Show threshold');
    saveGeneration();
    ensurePreview();
    const single = parseUbi(win, await capture('stage11_single.ubi'));
    assert.deepEqual(single.inputs.map(pin => pin.name).sort(), ['En', 'Reset']);
    assert.deepEqual(single.outputs.map(pin => pin.name), ['Out', 'Reached']);
    assert.deepEqual(single.params.map(parameter => parameter.name).sort(), ['DebugEnabled', 'Threshold']);
    assert.match(single.section('declare', 'syntax', 'common'), /const int probeStart_BLOCK_ID = 5/);
    assert.match(single.section('declare', 'syntax', 'instance'), /int probeCounter__UID = probeStart_BLOCK_ID/);
    assert.match(single.section('loop', 'display', 'instance'), /<PAR:Threshold>/);

    tab('package');
    press('togglePackage');
    const legacy = JSON.parse(await ui.readText(ui.saveProject()));
    delete legacy.package.layout;
    await ui.openProjectFile('stage11-legacy.i2u.json', JSON.stringify(legacy));
    set($('packageName'), 'stage11_package');
    choose('Настроить stage11_single');
    rename('Counter');
    press('addPackageFolder');
    rename('Diagnostics');
    press('addPackageFolder');
    rename('Indicators');
    press('addPackageBlock');
    rename('Lamp');
    const lamp = await load('stage11_lamp.ino');
    set($('packageParameterKey'), 'rootLimit');
    press('addPackageParameter');
    set($('parameterDefault'), '7');
    press('modalSave');
    press('editPackageGeneration');
    press('addGenerationCondition');
    gen('Имя условия', 'Extra pulse');
    gen('Параметр', 'rootLimit');
    gen('Сравнение', '>=');
    gen('Значение', '7');
    saveGeneration();
    press('editCommonCode');
    gen('Declare', 'const int packageBias = 2;');
    gen('Общие имена C++ из Declare и Functions', 'packageBias');
    saveGeneration();

    tab('package');
    choose('Открыть блок Counter');
    tab('generation');
    press('addGenerationFragment');
    gen('Имя фрагмента', 'Bias step');
    gen('Позиция', 'insert');
    gen('Код C++', 'probeCounter += packageBias;');
    gen('Режим условия', 'true');
    gen('Условие', 'Extra pulse');
    saveGeneration();
    ensurePreview();
    const xml = await capture('stage11_package.ubi', false, [0]);
    assert.match($('codeLayout').textContent, /Bias step.*Extra pulse/s);

    tab('package');
    choose('Открыть блок Lamp');
    tab('generation');
    ensurePreview();
    ui.assertCodePreview(xml, false, [1, 0, 0]);
    assert.match($('codeLayout').textContent, /lampTicks/);
    tab('package');
    press('editPackageGeneration');
    ensurePreview();
    ui.assertCodePreview(xml, true);
    assert.match($('codeLayout').textContent, /packageBias/);

    tab('package');
    choose('Открыть блок Lamp');
    press('btnClear');
    assert.equal(ui.generate(), null);
    assert.match(ui.status().text, /Разберите скетч блока «Diagnostics \/ Indicators \/ Lamp»/);
    assert.match($('packageActiveBlock').textContent, /«Lamp»/);
    await ui.openProjectFile('stage11_lamp.ino', lamp);
    assert.ok(ui.generate(), ui.status().text);
    press('togglePackage');
    assert.equal($('blockName').value, 'stage11_single');
    press('btnClear');
    assert.equal($('blockName').value, '');

    for (const { file, ubi, xml } of downloads) {
      const target = path.join(fixtures, file);
      if (writeFixtures) fs.writeFileSync(target, await ui.readBytes(ubi), { flag: 'wx' });
      const bytes = fs.readFileSync(target);
      assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe], file);
      const saved = new TextDecoder('utf-16le').decode(bytes);
      assertHistoricalFixture(win, saved, xml, file);
    }
  } finally { ui.close(); }
  console.log('PASS stage 11 workflow from INO upload to both checked UBI fixtures');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
