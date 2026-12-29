'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');
const { parseUbi, translationUnit, cppSyntax } = require('./lib/ubi.js');

async function checkProperties(ui) {
  const { $, win } = ui;
  const source = [
    'static const int threshold = 4;',
    'bool debugEnabled = false;',
    'int legacy = 2; // par',
    'int Out = 0; // out',
    'void setup() {}',
    'void loop() { if (debugEnabled) Out = threshold + legacy; }'
  ].join('\n');
  const snapshot = () => ui.readText(ui.saveProject());
  const search = () => $('btnSuggestParameters').click();
  const save = () => $('modalSave').click();
  const confirm = () => $('btnApplyParameterCandidates').click();
  const edit = (table, name) => $(table).querySelector(`button[aria-label="Свойства параметра ${name}"]`).click();
  const select = (id, value) => {
    const input = $(id);
    input.value = value;
    assert.equal(input.value, value, id);
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const forms = () => Array.from($('parameterForm').options, option => option.value);
  const addChoice = (value, label) => {
    $('btnAddParameterChoice').click();
    const fields = $('parameterChoiceRows').lastElementChild.children;
    fields[0].value = value;
    fields[1].value = label;
  };
  const choose = name => $('parameterCandidatesBody').querySelector(`input[aria-label="Выбрать ${name}"]`).click();
  const exportBlock = async (app = ui) => {
    const ubi = app.generate();
    assert.ok(ubi, app.status().text);
    return parseUbi(app.win, await app.readUbi(ubi));
  };
  const field = (node, name) => Array.from(node.children).find(item => item.getAttribute('sixx.name') === name);
  const type = node => node.getAttribute('sixx.type');
  const exportParam = (ubi, name) => Array.from(ubi.doc.getElementsByTagName('sixx.object')).find(node =>
    type(node) === 'UserCodeMultiBlockStandartParametr' && field(node, 'name').textContent === name);

  ui.code = source;
  ui.parse();
  const initial = await snapshot();
  search();
  edit('parameterCandidatesBody', 'threshold');
  assert.deepEqual(forms(), ['input', 'select', 'radio']);
  assert.equal($('parameterDefault').value, '4');
  $('parameterName').value = 'Отменённое имя';
  $('modalCancel').click();
  edit('parameterCandidatesBody', 'threshold');
  assert.equal($('parameterName').value, 'threshold');
  select('parameterForm', 'select');
  assert.ok(!$('parameterChoices').hidden && $('parameterBounds').hidden);
  addChoice('4', 'Low');
  addChoice('6', 'High');
  select('parameterType', 'byte');
  assert.deepEqual(forms(), ['input', 'select', 'radio']);
  assert.equal($('parameterForm').value, 'select');
  assert.ok(!$('parameterChoices').hidden && $('parameterBounds').hidden);
  select('parameterForm', 'input');
  assert.ok($('parameterChoices').hidden && !$('parameterBounds').hidden);
  $('parameterName').value = 'Порог <A>';
  $('parameterDefault').value = '5';
  const descriptionText = 'Описание порога\nЗначение < 9 & > 1';
  $('parameterDescription').value = descriptionText;
  $('parameterMinimum').value = '1';
  $('parameterMaximum').value = '4';
  select('parameterScope', 'common');
  save();
  assert.ok($('modalEdit').hidden);
  assert.equal(await snapshot(), initial);

  edit('parameterCandidatesBody', 'debugEnabled');
  assert.deepEqual(forms(), ['checkbox', 'select', 'radio']);
  assert.equal($('parameterForm').value, 'checkbox');
  assert.ok($('parameterDefault').hidden && !$('parameterBooleanDefault').hidden);
  select('parameterForm', 'select');
  assert.ok(!$('parameterChoices').hidden && $('parameterBounds').hidden);
  assert.equal($('parameterChoiceRows').children.length, 2);
  $('parameterChoiceRows').firstElementChild.children[1].value = 'Включено';
  select('parameterBooleanDefault', 'true');
  save();

  choose('Порог <A>');
  choose('debugEnabled');
  confirm();
  assert.match($('parameterCandidatesStatus').textContent, /вне заданных границ/);
  assert.equal(await snapshot(), initial);
  edit('parameterCandidatesBody', 'threshold');
  $('parameterMaximum').value = '9';
  save();
  confirm();
  assert.ok($('parameterCandidates').hidden, $('parameterCandidatesStatus').textContent);
  const ubi = await exportBlock();
  const threshold = exportParam(ubi, 'Порог <A>');
  const thresholdForm = field(threshold, 'parametrSpecies');
  assert.equal(type(thresholdForm), 'UserCodeMultiBlockInputFieldParametrSpecies');
  const description = field(threshold, 'description');
  assert.equal(type(description), 'Text');
  assert.equal(field(description, 'string').textContent, descriptionText);
  const runs = field(description, 'runs');
  assert.equal(type(runs), 'RunArray');
  assert.equal(field(runs, 'runs').firstElementChild.textContent, String(descriptionText.length));
  assert.equal(type(field(runs, 'values').firstElementChild), 'UndefinedObject');
  assert.equal(field(thresholdForm, 'minimumValue').textContent, '1');
  assert.equal(field(thresholdForm, 'maximumValue').textContent, '9');
  assert.equal(field(thresholdForm, 'defaultValue').textContent, '5');
  const commonItem = field(field(ubi.inst, 'commonParametrsLibrary'), 'items').firstElementChild;
  assert.ok(commonItem === threshold || commonItem.getAttribute('sixx.idref') === threshold.getAttribute('sixx.id'));
  const flag = field(exportParam(ubi, 'debugEnabled'), 'parametrSpecies');
  assert.equal(type(flag), 'UserCodeMultiBlockComboBoxParametrSpecies');
  assert.match(field(flag, 'booleanChoices').textContent, /Включено/);

  const approved = await snapshot();
  edit('varBody', 'threshold');
  assert.equal($('parameterType').value, 'byte');
  select('parameterForm', 'radio');
  addChoice('5', 'Средний');
  addChoice('6', 'Высокий');
  $('parameterDefault').value = '8';
  save();
  assert.ok(!$('modalEdit').hidden);
  assert.match($('parameterEditorStatus').textContent, /отсутствует в choices/);
  assert.equal(await snapshot(), approved);
  $('parameterDefault').value = '6';
  save();
  assert.ok($('modalEdit').hidden);
  const radio = field(exportParam(await exportBlock(), 'Порог <A>'), 'parametrSpecies');
  assert.equal(type(radio), 'UserCodeMultiBlockRadioButtonParametrSpecies');
  assert.equal(field(radio, 'maximumValue'), undefined);
  const selected = Array.from(field(radio, 'choices').children).find(item => type(field(item, 'isDefault')) === 'True');
  assert.equal(field(selected, 'value').textContent, '6');
  edit('varBody', 'threshold');
  select('parameterForm', 'select');
  save();
  assert.ok($('modalEdit').hidden);
  const byteSelect = field(exportParam(await exportBlock(), 'Порог <A>'), 'parametrSpecies');
  assert.equal(type(byteSelect), 'UserCodeMultiBlockComboBoxParametrSpecies');
  assert.deepEqual(Array.from(field(byteSelect,'choices').children, choice=>[
    type(field(choice,'value')),field(choice,'value').textContent,field(choice,'text').textContent,type(field(choice,'isDefault'))
  ]), [['SmallInteger','5','Средний','False'],['SmallInteger','6','Высокий','True']]);

  edit('varBody', 'debugEnabled');
  select('parameterForm', 'checkbox');
  assert.ok($('parameterChoices').hidden);
  save();
  assert.equal(type(field(exportParam(await exportBlock(), 'debugEnabled'), 'parametrSpecies')),
    'UserCodeMultiBlockCheckBoxParametrSpecies');

  edit('varBody', 'legacy');
  assert.ok($('parameterType').disabled);
  $('parameterName').value = 'Предустановленный';
  $('parameterMaximum').value = '7';
  save();
  const legacy = field(exportParam(await exportBlock(), 'Предустановленный'), 'parametrSpecies');
  assert.equal(field(legacy, 'maximumValue').textContent, '7');
  assert.equal($('codeInput').value, source);

  ui.code = 'static const String caption = "Ready";\nint Out = 0; // out\nvoid setup() {}\nvoid loop() { if (caption == "Ready") Out = 1; }';
  ui.parse();
  search();
  edit('parameterCandidatesBody', 'caption');
  assert.ok($('parameterBounds').hidden);
  select('parameterForm', 'select');
  addChoice('Ready', 'Готов');
  addChoice('Pause', 'Пауза');
  $('parameterDefault').value = 'Pause';
  save();
  choose('caption');
  confirm();
  assert.ok($('parameterCandidates').hidden, $('parameterCandidatesStatus').textContent);
  const caption = field(exportParam(await exportBlock(), 'caption'), 'parametrSpecies');
  assert.equal(type(caption), 'UserCodeMultiBlockComboBoxParametrSpecies');
  assert.match(field(caption, 'choices').textContent, /Пауза/);

  const annotated = `int threshold = 9; // par: Порог срабатывания | description: Порог включения выхода
int Out = 0; // out
void setup() {}
void loop() { Out = threshold; }
`;
  ui.code = annotated;
  ui.parse();
  function checkLabel(ubi, label, expectedDescription) {
    const parameter = exportParam(ubi, label);
    assert.ok(parameter, label);
    assert.ok(!exportParam(ubi, 'threshold'));
    const description = field(parameter, 'description');
    assert.equal(type(description), 'Text');
    assert.equal(field(description, 'string').textContent, expectedDescription);
    const runs = field(description, 'runs');
    assert.equal(type(runs), 'RunArray');
    assert.equal(field(runs, 'runs').firstElementChild.textContent, String(expectedDescription.length));
    assert.ok(ubi.section('loop', 'display', 'instance').includes(`<PAR:${label}>`));
  }
  checkLabel(await exportBlock(), 'Порог срабатывания', 'Порог включения выхода');
  edit('varBody', 'threshold');
  assert.equal($('parameterName').value, 'Порог срабатывания');
  assert.equal($('parameterDescription').value, 'Порог включения выхода');
  $('parameterName').value = 'Ручное имя <A>';
  save();
  assert.ok($('modalEdit').hidden, $('parameterEditorStatus')?.textContent);
  checkLabel(await exportBlock(), 'Ручное имя <A>', 'Порог включения выхода');

  edit('varBody', 'threshold');
  $('parameterDescription').value = 'Изменённое описание';
  save();
  const namedProject = await snapshot();
  const parsed = JSON.parse(namedProject);
  assert.equal(parsed.code, annotated);
  assert.equal(parsed.parsed.variables.threshold.alias, 'Ручное имя <A>');
  assert.equal(parsed.parsed.variables.threshold.description, 'Изменённое описание');
  const reopened = await openApp();
  try {
    await reopened.openProjectFile('parameter-label.i2u.json', namedProject);
    checkLabel(await exportBlock(reopened), 'Ручное имя <A>', 'Изменённое описание');
    const row = reopened.$('varBody').querySelector('[data-key="threshold"]');
    assert.equal(row.cells[0].textContent, 'threshold');
    assert.equal(row.cells[3].textContent, 'Ручное имя <A>');
  } finally { reopened.close(); }
}

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const source = [
    'static const int threshold = 4;',
    'bool debugEnabled = false;',
    'int Out = 0; // out',
    'void setup() {}',
    'void loop() { if (debugEnabled) Out = threshold; }'
  ].join('\n');
  const search = () => $('btnSuggestParameters').click();
  const confirm = $('btnApplyParameterCandidates');
  const panel = $('parameterCandidates');
  const status = $('parameterCandidatesStatus');
  const rows = () => Array.from($('parameterCandidatesBody').rows);
  const snapshot = () => ui.readText(ui.saveProject());
  const exportParameters = async (app) => {
    const ubi = app.generate();
    assert.ok(ubi, app.status().text);
    return parseUbi(app.win, await app.readUbi(ubi)).params.map(param => param.name).sort();
  };
  const changeOutputAlias = (alias) => {
    $('varBody').querySelector('[data-key="Out"]').dispatchEvent(new win.MouseEvent('dblclick'));
    $('editAlias').value = alias;
    $('modalSave').click();
  };

  try {
    search();
    assert.match(status.textContent, /Парсить код/);
    ui.code = 'void setup() {}\nvoid loop() {}';
    ui.parse();
    search();
    assert.ok(panel.hidden);
    assert.match(status.textContent, /не найдены/);
    ui.code = '#define RemoteXY_CONF_PROGMEM';
    search();
    assert.ok(panel.hidden);
    assert.match(status.textContent, /Парсить код/);

    ui.code = source;
    ui.setEn(true);
    ui.setMultiple(true);
    ui.parse();
    const initial = await snapshot();
    search();
    assert.ok(!panel.hidden);
    assert.ok(confirm.disabled);
    assert.deepEqual(rows().map(row => Array.from(row.cells).slice(1, 7).map(cell => cell.textContent)), [
      ['threshold', 'int', '4', 'Поле ввода', 'Экземпляр', 'Порог'],
      ['debugEnabled', 'bool', 'false', 'Флажок', 'Экземпляр', 'Флаг']
    ]);
    assert.deepEqual(await exportParameters(ui), []);
    rows()[0].querySelector('input').click();
    $('btnCancelParameterCandidates').click();
    assert.ok(panel.hidden);
    assert.equal(await snapshot(), initial);

    search();
    rows()[0].querySelector('input').click();
    ui.code = source.replace('= 4', '= 5');
    confirm.click();
    assert.ok(panel.hidden);
    assert.match(status.textContent, /Скетч изменился/);
    ui.code = source;
    assert.equal(await snapshot(), initial);

    changeOutputAlias('debugEnabled');
    const beforeFailure = await snapshot();
    search();
    for (const row of rows()) row.querySelector('input').click();
    confirm.click();
    assert.ok(status.classList.contains('error'));
    assert.match(status.textContent, /занятое имя/);
    assert.ok(!panel.hidden);
    assert.equal(await snapshot(), beforeFailure);

    rows()[1].querySelector('input').click();
    confirm.click();
    assert.ok(panel.hidden, status.textContent);
    assert.match(status.textContent, /Применено параметров: 1/);
    assert.deepEqual(await exportParameters(ui), ['threshold']);
    assert.equal($('varBody').querySelector('[data-key="threshold"]').cells[2].textContent, 'parameter');
    assert.equal($('codeInput').value, source);
    const approved = await snapshot();
    ui.parse();
    assert.equal(await snapshot(), approved);

    ui.code = 'static int marker = 0;\n' + source.replace('Out = threshold; }', 'Out = threshold; Out += 1; }');
    ui.parse();
    assert.equal($('varBody').querySelector('[data-key="threshold"]')?.cells[2].textContent, 'parameter');
    assert.deepEqual(await exportParameters(ui), ['threshold']);
    const moved = JSON.parse(await snapshot()).parsed;
    assert.equal(moved.variables.threshold.candidateRawDeclaration.index, 1);
    assert.deepEqual(moved.static_declarations, ['static int marker = 0;', '']);
    ui.code = source.replace('Out = threshold;', 'Out = 0;');
    ui.parse();
    assert.deepEqual(await exportParameters(ui), ['threshold']);
    $('varBody').querySelector('button[aria-label="Свойства параметра threshold"]').click();
    assert.ok(!$('modalEdit').hidden);
    $('modalCancel').click();
    ui.code = source;
    ui.parse();
    assert.deepEqual(JSON.parse(await snapshot()), JSON.parse(approved));

    const reopened = await openApp();
    try {
      const saved = await snapshot();
      await reopened.openProjectFile('candidates.i2u.json', saved);
      assert.deepEqual(await exportParameters(reopened), ['threshold']);
      reopened.$('btnSuggestParameters').click();
      const remaining = reopened.$('parameterCandidatesBody');
      assert.equal(remaining.rows.length, 1);
      assert.equal(remaining.rows[0].cells[1].textContent, 'debugEnabled');
      reopened.$('varBody').querySelector('[data-key="Out"]').dispatchEvent(new reopened.win.MouseEvent('dblclick'));
      reopened.$('editAlias').value = 'Out';
      reopened.$('modalSave').click();
      remaining.querySelector('input').click();
      reopened.$('btnApplyParameterCandidates').click();
      assert.deepEqual(await exportParameters(reopened), ['debugEnabled', 'threshold']);
      reopened.code = source.replace('Out = threshold;', 'Out = *(&threshold);');
      reopened.parse();
      assert.match(reopened.status().text, /«threshold».*не проходит проверку безопасной подстановки/);
      assert.deepEqual(await exportParameters(reopened), ['debugEnabled']);
    } finally {
      reopened.close();
    }

    ui.code = '#define STEP 3\nint Out = 0; // out\nvoid setup() {}\nvoid loop() { Out = STEP; }';
    ui.parse();
    assert.equal(ui.status().error, false, ui.status().text);
    win.document.querySelector('[data-tab="generation"]').click();
    $('toggleCodeLayout').click();
    assert.equal($('codeLayout').querySelector('.error'), null, $('codeLayout').textContent);
    const stepBlock = ui.generate();
    assert.ok(stepBlock, ui.status().text);
    const stepXml = await ui.readUbi(stepBlock);
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(stepXml).valid);
    ui.assertCodePreview(stepXml);
    const stepUbi = parseUbi(win, stepXml);
    assert.deepEqual(stepUbi.params, []);
    const stepCpp = translationUnit(stepUbi);
    assert.match(stepCpp, /^#define STEP__UID 3$/m);
    assert.match(stepCpp, /\bio_Out(?:_UID)?\s*=\s*STEP__UID;/);
    assert.deepEqual((await cppSyntax(stepCpp)).problems, []);
    win.document.querySelector('[data-tab="variables"]').click();
    search();
    assert.equal(rows()[0].cells[1].textContent, 'STEP');
    rows()[0].querySelector('input').click();
    confirm.click();
    assert.ok(!ui.status().error);
    assert.deepEqual(await exportParameters(ui), ['STEP']);
    const promotedXml = await ui.readUbi(ui.generate());
    ui.assertCodePreview(promotedXml);
    const promotedCpp = translationUnit(parseUbi(win, promotedXml));
    assert.doesNotMatch(promotedCpp, /^#define\s+STEP\b|^#define\s+STEP__UID\b/m);
    assert.match(promotedCpp, /\bint\s+(__ino2ubi_numeric_STEP__UID)\s*=\s*par_STEP(?:_UID)?;\s*io_Out(?:_UID)?\s*=\s*\1;/);
    assert.deepEqual((await cppSyntax(promotedCpp)).problems, []);
    editMacroProperties();
    assert.deepEqual(await exportParameters(ui), ['Шаг']);

    $('btnClear').click();
    await checkProperties(ui);

    function editMacroProperties() {
      $('varBody').querySelector('button[aria-label="Свойства параметра STEP"]').click();
      $('parameterName').value = 'Шаг';
      $('parameterDefault').value = '4';
      $('modalSave').click();
      assert.ok($('modalEdit').hidden);
    }
  } finally {
    ui.close();
  }
  console.log('PASS parameter candidates UI');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
