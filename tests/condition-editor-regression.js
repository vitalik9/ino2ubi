'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');

const source = [
  'bool sharedFlag = true; // par',
  'bool blocked = false; // par',
  'int level = 1; // par',
  'int threshold = 9; // par',
  'float gain = 2.5f; // par',
  'String caption = "Default"; // par',
  'int Out = 0; // out',
  'void setup() {}',
  'void loop() { Out = 1; }'
].join('\n');

function editor(ui) {
  const { $, win } = ui;
  const form = $('generationEditor');
  const open = (id, name) => Array.from($(id).querySelectorAll('button'))
    .find(button => button.getAttribute('aria-label').startsWith(`Изменить ${name} ·`)).click();
  const field = (name, container = form) => Array.from(container.querySelectorAll('label'))
    .find(label => label.firstChild.textContent === name).control;
  const change = (name, value, container) => {
    const control = field(name, container);
    control.value = value;
    assert.equal(control.value, value, name);
    control.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const button = (text, container = form) => Array.from(container.querySelectorAll('button')).find(item => item.textContent === text);
  const save = () => button('Сохранить').click();
  const comparison = (container, parameter, operator, value) => {
    change('Параметр', parameter, container);
    change('Сравнение', operator, container);
    const label = typeof value === 'boolean' ? 'Булево значение' : 'Значение';
    field(label, container).value = String(value);
  };
  const snapshot = () => ui.readText(ui.saveProject());
  return { form, open, field, change, button, save, comparison, snapshot };
}

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const e = editor(ui);
  const status = $('generationStatus');
  try {
    win.document.querySelector('[data-tab="generation"]').click();
    assert.ok($('generationControls').hidden);
    ui.code = source;
    ui.parse();
    assert.ok(!$('generationControls').hidden);
    $('varBody').querySelector('[data-key="sharedFlag"] button').click();
    $('parameterScope').value = 'common';
    $('modalSave').click();

    $('addGenerationCondition').click();
    e.field('Имя условия').value = 'Общее условие';
    e.change('Область условия', 'common');
    assert.deepEqual(Array.from(e.field('Параметр').options, option => option.value), ['', 'sharedFlag']);
    e.comparison(e.form, 'sharedFlag', '==', true);
    assert.deepEqual(Array.from(e.field('Сравнение').options, option => option.value), ['==']);
    e.save();
    assert.ok(e.form.hidden, status.textContent);

    $('varBody').querySelector('[data-key="threshold"] button').click();
    assert.equal($('parameterType').value, 'int');
    assert.equal($('parameterForm').value, 'input');
    assert.equal($('parameterDefault').value, '9');
    $('parameterMinimum').value = '5';
    $('parameterMaximum').value = '12';
    $('modalSave').click();
    assert.ok($('modalEdit').hidden, $('parameterEditorStatus')?.textContent);

    const beforeVisibility = await e.snapshot();
    e.open('generationVisibility', 'threshold');
    e.change('Режим условия', 'true');
    e.save();
    assert.match(status.textContent, /Выберите условие видимости для параметра «threshold»/);
    assert.ok(!e.form.hidden);
    assert.equal(await e.snapshot(), beforeVisibility);
    e.change('Условие', 'Общее условие');
    e.save();
    assert.ok(e.form.hidden, status.textContent);
    e.open('generationVisibility', 'threshold');
    assert.equal(e.field('Условие').value, 'Общее условие');
    e.change('Режим условия', 'false');
    e.save();
    assert.ok(e.form.hidden, status.textContent);

    $('addGenerationCondition').click();
    e.field('Имя условия').value = 'Рабочий режим';
    assert.ok(!Array.from(e.field('Параметр').options, option => option.value).includes('gain'));
    const outer = e.form.querySelector('.generation-expression');
    e.comparison(outer, 'level', '>=', '2');
    assert.deepEqual(new Set(Array.from(e.field('Сравнение', outer).options, option => option.value)), new Set(['==', '!=', '>=', '<=', '>']));
    e.button('Добавить группу', outer).click();
    const group = outer.querySelector('.generation-expression');
    assert.equal(e.button('Добавить группу', group), undefined);
    const groupRow = group.parentElement;
    e.change('Связка с предыдущим', 'or', groupRow);
    e.field('Отрицание группы', groupRow).checked = true;
    const [comparisonA, comparisonB] = group.firstElementChild.children;
    e.comparison(comparisonA, 'blocked', '==', true);
    e.field('Отрицание', comparisonA).checked = true;
    e.comparison(comparisonB, 'sharedFlag', '==', false);
    e.save();
    assert.ok(e.form.hidden, status.textContent);

    let saved = await e.snapshot();
    e.open('generationVisibility', 'level');
    e.change('Режим условия', 'true');
    e.change('Условие', 'Рабочий режим');
    e.save();
    assert.match(status.textContent, /цикл видимости/);
    assert.equal(await e.snapshot(), saved);
    e.button('Отмена').click();

    e.open('generationVisibility', 'sharedFlag');
    e.change('Режим условия', 'true');
    assert.deepEqual(Array.from(e.field('Условие').options, option => option.value), ['', 'Общее условие']);
    e.button('Отмена').click();

    e.open('generationVisibility', 'caption');
    e.change('Режим условия', 'true');
    e.change('Условие', 'Рабочий режим');
    e.save();
    assert.ok(e.form.hidden, status.textContent);

    $('addGenerationFragment').click();
    e.field('Имя фрагмента').value = 'Объявление';
    e.change('Область фрагмента', 'common');
    assert.deepEqual(Array.from(e.field('Позиция').options, option => option.value), ['start','stop']);
    e.change('Секция', 'declare');
    e.change('Позиция', 'start');
    e.field('Код C++').value = 'const int sharedSetting = 7;';
    e.change('Режим условия', 'true');
    e.change('Условие', 'Общее условие');
    e.save();
    assert.ok(e.form.hidden, status.textContent);

    $('addGenerationFragment').click();
    e.field('Имя фрагмента').value = 'Запасная ветвь';
    e.change('Позиция', 'insert');
    e.field('Код C++').value = 'Out += 3;';
    e.change('Режим условия', 'false');
    e.change('Условие', 'Рабочий режим');
    e.save();
    assert.ok(e.form.hidden, status.textContent);

    saved = await e.snapshot();
    e.open('generationConditions', 'Рабочий режим');
    e.field('Значение').value = 'некорректное число';
    e.save();
    assert.ok(status.classList.contains('error'));
    assert.equal(await e.snapshot(), saved);
    e.field('Значение').value = '2';
    e.field('Имя условия').value = 'Быстрый режим';
    e.save();
    assert.ok(e.form.hidden, status.textContent);
    saved = await e.snapshot();
    const expected = JSON.parse(saved).parsed;
    assert.equal(expected.variables.caption.condition, 'Быстрый режим');
    assert.equal(expected.codeParts[1].condition, 'Быстрый режим');
    assert.equal(expected.conditions[1].parts[1], 'or');
    assert.equal(expected.conditions[1].parts[2].not, true);
    assert.equal(expected.conditions[1].parts[2].parts[1], 'and');

    e.open('generationConditions', 'Быстрый режим');
    e.button('Удалить').click();
    assert.match(status.textContent, /недоступно/);
    assert.equal(await e.snapshot(), saved);
    e.button('Отмена').click();

    $('varBody').querySelector('[data-key="level"]').dispatchEvent(new win.MouseEvent('dblclick'));
    $('editRole').value = 'variable';
    $('modalSave').click();
    assert.ok(!$('modalEdit').hidden);
    assert.match($('modalEditBody').textContent, /Управляющий параметр условий генерации/);
    assert.equal(await e.snapshot(), saved);
    $('modalCancel').click();

    $('varBody').querySelector('[data-key="sharedFlag"] button').click();
    $('parameterScope').value = 'instance';
    $('modalSave').click();
    assert.ok(!$('modalEdit').hidden);
    assert.match($('parameterEditorStatus').textContent, /недоступен параметр/);
    assert.equal(await e.snapshot(), saved);
    $('modalCancel').click();

    const download = ui.generate();
    assert.ok(download, ui.status().text);
    const xml = await ui.readUbi(download);
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(xml).valid);
    const doc = new win.DOMParser().parseFromString(xml, 'application/xml');
    const nodes = Array.from(doc.getElementsByTagName('sixx.object'));
    const type = node => node.getAttribute('sixx.type');
    const named = (node, name) => Array.from(node.children).find(child => child.getAttribute('sixx.name') === name);
    const deref = node => node.hasAttribute('sixx.idref')
      ? nodes.find(target => target.getAttribute('sixx.id') === node.getAttribute('sixx.idref')) : node;
    const part = nodes.find(node => type(node) === 'UserCodeMultiBlockCodePartsInstance' && named(node, 'codeName')?.textContent === 'Запасная ветвь');
    const definition = deref(named(part,'condition'));
    assert.equal(named(definition,'name').textContent, 'Быстрый режим');
    assert.equal(named(part,'position').textContent, 'insert');
    assert.equal(named(part,'conditionType').textContent, 'false');
    const caption = nodes.find(node => type(node) === 'UserCodeMultiBlockStandartParametr' && named(node,'name').textContent === 'caption');
    assert.equal(deref(named(caption,'condition')), definition);
    assert.equal(named(caption,'conditionType').textContent, 'true');
    const threshold = nodes.find(node => type(node) === 'UserCodeMultiBlockStandartParametr' && named(node,'name').textContent === 'threshold');
    const thresholdSpecies = deref(named(threshold,'parametrSpecies'));
    assert.equal(type(thresholdSpecies), 'UserCodeMultiBlockInputFieldParametrSpecies');
    for (const [key, value] of [['defaultValue','9'], ['minimumValue','5'], ['maximumValue','12']])
      assert.equal(deref(named(thresholdSpecies,key)).textContent, value);
    assert.equal(deref(named(threshold,'conditionType')).textContent, 'false');
    assert.equal(deref(named(deref(named(threshold,'condition')),'name')).textContent, 'Общее условие');
    assert.ok(nodes.some(node => type(node) === 'UserCodeMultiBlockConditionGroup' && type(named(node,'isNot')) === 'True'));

    ui.parse();
    assert.equal(await e.snapshot(), saved);
    ui.code = source.replace('int level = 1; // par\n', '');
    ui.parse();
    assert.match(ui.status().text, /недоступен параметр/);
    ui.code = source;
    assert.equal(await e.snapshot(), saved);
    ui.code = source.replace('Out = 1;', 'Out = 2;');
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    assert.deepEqual(JSON.parse(await e.snapshot()).parsed.conditions, expected.conditions);

    const reopened = await openApp();
    try {
      await reopened.openProjectFile('conditions.i2u.json', saved);
      const r = editor(reopened);
      r.open('generationVisibility', 'threshold');
      assert.equal(r.field('Условие').value, 'Общее условие');
      assert.equal(r.field('Режим условия').value, 'false');
      r.button('Отмена').click();
      r.open('generationVisibility', 'caption');
      assert.equal(r.field('Условие').value, 'Быстрый режим');
      r.change('Режим условия', 'none');
      r.save();
      assert.ok(r.form.hidden, reopened.$('generationStatus').textContent);
      r.open('generationFragments', 'Запасная ветвь');
      r.change('Секция', 'setup');
      assert.deepEqual(Array.from(r.field('Позиция').options, option => option.value), ['start','stop']);
      r.change('Режим условия', 'none');
      r.save();
      assert.ok(r.form.hidden, reopened.$('generationStatus').textContent);
      const detached = JSON.parse(await r.snapshot()).parsed.codeParts[1];
      assert.equal(detached.section, 'setup');
      assert.equal(detached.conditionType, 'none');
      assert.equal(detached.condition, undefined);
      r.open('generationFragments', 'Запасная ветвь');
      r.button('Удалить').click();
      r.open('generationConditions', 'Быстрый режим');
      r.button('Удалить').click();
      const remaining = JSON.parse(await r.snapshot()).parsed;
      assert.deepEqual(remaining.conditions.map(item => item.name), ['Общее условие']);
      assert.deepEqual(remaining.codeParts.map(item => item.name), ['Объявление']);
      assert.equal(remaining.variables.caption.conditionType, 'none');
    } finally { reopened.close(); }
  } finally { ui.close(); }
  console.log('PASS Code Professional condition editor, scopes, bindings, rollback and export');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
