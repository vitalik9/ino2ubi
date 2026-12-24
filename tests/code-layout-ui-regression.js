'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');
const { parseUbi } = require('./lib/ubi.js');

const source = `#include <Arduino.h>
const int probeStart = 5;
int probeCounter = probeStart;
bool Reset = false; // in
int Out = 0; // out
int limit = 9; // par
int probeAdvance() {
  if (probeCounter < 9) ++probeCounter;
  return probeCounter;
}
void setup() { probeCounter = static_cast<int>(probeStart); }
void loop() {
  if (Reset) probeCounter = static_cast<int>(probeStart);
  Out = probeAdvance();
}`;

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const form = $('generationEditor');
  const status = $('generationStatus');
  const field = name => Array.from(form.querySelectorAll('label')).find(label => label.firstChild.textContent === name).control;
  const change = (name, value) => {
    const input = field(name);
    input.value = value;
    assert.equal(input.value, value, name);
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const button = text => Array.from(form.querySelectorAll('button')).find(element => element.textContent === text);
  const save = () => button('Сохранить').click();
  const snapshot = () => ui.readText(ui.saveProject());
  const cell = (scope, section) => $('codeLayout').querySelector(`[data-scope="${scope}"][data-section="${section}"]`);

  try {
    ui.code = source;
    ui.parse();
    ui.setMultiple(true);
    win.document.querySelector('[data-tab="generation"]').click();
    assert.ok($('autoCommonCode').checked);
    $('toggleCodeLayout').click();
    assert.equal($('codeLayout').querySelectorAll('[data-section]').length, 8, $('codeLayout').textContent);
    assert.match(cell('common', 'declare').textContent, /const int probeStart<UUID мультиблока> = 5/);
    assert.match(cell('instance', 'declare').textContent, /int probeCounter_<UUID экземпляра> = probeStart<UUID мультиблока>/);
    assert.match(cell('instance', 'loop').textContent, /probeAdvance_<UUID экземпляра>\(\)/);
    ui.setMultiple(false);
    assert.doesNotMatch(cell('common', 'declare').textContent, /probeStart/);
    ui.setMultiple(true);

    $('autoCommonCode').click();
    assert.doesNotMatch(cell('common', 'declare').textContent, /probeStart/);
    assert.match(cell('instance', 'declare').textContent, /const int probeStart_<UUID экземпляра> = 5/);
    const disabled = await snapshot();
    assert.equal(JSON.parse(disabled).parsed.autoCommonCode, false);
    const reopened = await openApp();
    try {
      await reopened.openProjectFile('auto-off.i2u.json', disabled);
      assert.ok(!reopened.$('autoCommonCode').checked);
    } finally { reopened.close(); }
    $('autoCommonCode').click();
    assert.match(cell('common', 'declare').textContent, /probeStart/);

    const previous = await snapshot();
    $('editCommonCode').click();
    field('Setup').value = 'probeCounter++;';
    save();
    assert.match(status.textContent, /имя экземпляра: probeCounter/);
    assert.equal(await snapshot(), previous);
    field('Setup').value = '';
    field('Declare').value = 'int sharedValue = probeCounter;';
    field('Общие имена C++ из Declare и Functions').value = 'sharedValue';
    save();
    assert.match(status.textContent, /имя экземпляра: probeCounter/);
    assert.equal(await snapshot(), previous);
    field('Declare').value = 'int probeCounter = 0;';
    field('Общие имена C++ из Declare и Functions').value = 'probeCounter';
    save();
    assert.match(status.textContent, /занятое имя/);
    assert.equal(await snapshot(), previous);

    field('Declare').value = 'const int sharedValue = 3;\nint sharedOffset();';
    field('Setup').value = 'int setupLocal = sharedOffset();';
    field('Loop').value = 'int loopLocal = sharedOffset();';
    field('Functions').value = 'int sharedOffset() { return sharedValue; }';
    field('Общие имена C++ из Declare и Functions').value = 'sharedValue, sharedOffset';
    save();
    assert.ok(form.hidden, status.textContent);
    assert.doesNotMatch(cell('common', 'declare').textContent, /probeStart/);
    assert.match(cell('common', 'setup').textContent, /sharedOffset<UUID мультиблока>/);
    assert.match(cell('common', 'loop').textContent, /int loopLocal/);
    assert.match(cell('common', 'function').textContent, /return sharedValue<UUID мультиблока>/);

    $('addGenerationCondition').click();
    field('Имя условия').value = 'Режим';
    change('Параметр', 'limit');
    field('Значение').value = '9';
    save();
    assert.ok(form.hidden, status.textContent);
    $('addGenerationFragment').click();
    field('Имя фрагмента').value = 'Добавочная функция';
    change('Секция', 'function');
    change('Режим условия', 'false');
    change('Условие', 'Режим');
    field('Код C++').value = 'void extra() {}';
    save();
    assert.ok(form.hidden, status.textContent);
    assert.match(cell('instance', 'function').textContent, /Режим \(если ложно\).*void extra/s);

    const download = ui.generate();
    assert.ok(download, ui.status().text);
    const xml = await ui.readUbi(download);
    ui.assertCodePreview(xml);
    const ubi = parseUbi(win, xml);
    assert.match(ubi.section('function', 'syntax', 'common'), /int sharedOffset_BLOCK_ID\(\)/);
    assert.match(ubi.section('function', 'syntax', 'instance'), /void extra\(\)/);
    const declarations = ubi.section('declare', 'syntax', 'instance');
    assert.match(declarations, /const int probeStart__UID = 5;\s*int probeCounter__UID = probeStart__UID;/);

    const configured = await snapshot();
    ui.parse();
    assert.equal(await snapshot(), configured);
    $('generationFragments').querySelector('button').click();
    button('Удалить').click();
    $('editCommonCode').click();
    for (const name of ['Declare', 'Setup', 'Loop', 'Functions', 'Общие имена C++ из Declare и Functions']) field(name).value = '';
    save();
    assert.ok(form.hidden, status.textContent);
    assert.match(cell('common', 'declare').textContent, /const int probeStart<UUID мультиблока> = 5/);

    $('addGenerationFragment').click();
    field('Имя фрагмента').value = 'Дополнительное чтение';
    change('Режим условия', 'true');
    change('Условие', 'Режим');
    field('Код C++').value = 'probeCounter = static_cast<int>(probeStart);';
    save();
    assert.ok(form.hidden, status.textContent);
    assert.match(cell('common', 'declare').textContent, /const int probeStart<UUID мультиблока> = 5/);
    $('generationFragments').querySelector('button').click();
    field('Код C++').value = 'const int *address = &probeStart; probeCounter = *address;';
    save();
    assert.ok(form.hidden, status.textContent);
    assert.doesNotMatch(cell('common', 'declare').textContent, /probeStart/);
    assert.match($('codeLayout').textContent, /probeStart» остаётся у экземпляра.*Дополнительное чтение/);
    assert.ok(ui.generate(), ui.status().text);
    assert.match(ui.status().text, /probeStart» остаётся у экземпляра/);
  } finally { ui.close(); }
  console.log('PASS Code Professional code layout, shared code, automatic isolation and conditional fragments');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
