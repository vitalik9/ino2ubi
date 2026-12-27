'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');
const { parseUbi, stableXmlHash } = require('./lib/ubi.js');

const source = `int Signal = 0;
int Result = 0;
int threshold = 9;
int Aux = 0;
int Removed = 0;
bool UseInput = false; // par
int Optional = 0; // out
#define LIMIT 3 // par: Лимит исходника
void setup() {}
void loop() { Result = LIMIT; }
`;

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const form = $('generationEditor');
  const click = id => $(id).click();
  const tab = name => win.document.querySelector(`[data-tab="${name}"]`).click();
  const button = (root, text) => Array.from(root.querySelectorAll('button')).find(node => node.textContent === text).click();
  const open = label => win.document.querySelector(`button[aria-label="${label}"]`).click();
  const field = label => Array.from(form.querySelectorAll('label')).find(node => node.firstChild.textContent === label).control;
  const change = (label, value) => {
    field(label).value = value;
    assert.equal(field(label).value, value, label);
    field(label).dispatchEvent(new win.Event('change', {bubbles:true}));
  };
  const saveGeneration = () => { button(form, 'Сохранить'); assert.ok(form.hidden, $('generationStatus').textContent); };
  const snapshot = () => ui.readText(ui.saveProject());
  const exportXml = async (app = ui) => {
    const ubi = app.generate();
    assert.ok(ubi, app.status().text);
    return app.readUbi(ubi);
  };
  try {
    ui.setBlockName('Reader');
    ui.code = source;
    ui.parse();
    // A legacy project may already contain explicit role overrides, including
    // contacts used only in a generation fragment that is configured later.
    // Load that saved state to test reparse compatibility independently of the
    // new safety checks on interactive role changes.
    const legacy=JSON.parse(await snapshot());
    for (const [name,role,alias] of [
      ['Signal','input','Signal_In'],['Result','output','Result_Out'],
      ['threshold','parameter','Порог'],['Aux','output','Aux_Out'],
      ['Removed','parameter','Удаляемый']
    ]) Object.assign(legacy.parsed.variables[name],{role,alias});
    $('status').textContent='';
    await ui.openProjectFile('legacy-roles.i2u.json',JSON.stringify(legacy));
    assert.ok(!ui.status().error,ui.status().text+' '+ui.diagnostics());
    open('Свойства параметра threshold');
    $('parameterDescription').value = 'Порог срабатывания';
    $('parameterDefault').value = '10';
    $('parameterMinimum').value = '5';
    $('parameterMaximum').value = '12';
    click('modalSave');
    assert.ok($('modalEdit').hidden, $('modalEditBody').textContent);
    open('Свойства параметра LIMIT');
    $('parameterName').value = 'Лимит проекта';
    $('parameterDescription').value = 'Общий лимит';
    $('parameterDefault').value = '4';
    $('parameterScope').value = 'common';
    click('modalSave');
    assert.ok($('modalEdit').hidden, $('modalEditBody').textContent);
    open('Свойства параметра UseInput');
    $('parameterForm').value = 'checkbox';
    $('parameterForm').dispatchEvent(new win.Event('change', {bubbles:true}));
    click('modalSave');
    assert.ok($('modalEdit').hidden, $('modalEditBody').textContent);

    tab('generation');
    click('addGenerationCondition');
    field('Имя условия').value = 'Показывать Optional';
    change('Параметр', 'UseInput');
    change('Булево значение', 'true');
    saveGeneration();
    Array.from($('generationContactVisibility').querySelectorAll('button'))
      .find(node => node.getAttribute('aria-label').startsWith('Изменить Optional ·')).click();
    change('Режим условия', 'true');
    change('Условие', 'Показывать Optional');
    saveGeneration();
    click('addValueSourceGroup');
    field('Имя группы').value = 'Источник';
    change('Параметр управления', 'UseInput');
    change('Параметр значения', 'threshold');
    change('Вход значения', 'Signal');
    field('Шаблон C++').value = 'Result += @value@;';
    saveGeneration();
    const before = JSON.parse(await snapshot()).parsed;

    const edited = 'int NewName = 0;\n' + source.replace('int Aux', 'long Aux').replace('int Removed = 0;\n', '')
      .replace('threshold = 9', 'threshold = 11').replace('false; // par', 'false; // par: Режим источника')
      .replace('Лимит исходника', 'Новая подпись в исходнике').replace('Result = LIMIT;', 'Result = LIMIT + 1;');
    ui.code = edited;
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text + '\n' + ui.diagnostics());
    assert.match(ui.status().text, /«Aux».*с int на long/);
    assert.match(ui.status().text, /«Removed».*удалено/);
    const editedState = JSON.parse(await snapshot()).parsed;
    const {position:oldPosition, ...oldThreshold} = before.variables.threshold;
    const {position:newPosition, ...newThreshold} = editedState.variables.threshold;
    assert.deepEqual(newThreshold, oldThreshold);
    assert.ok(newPosition > oldPosition);
    assert.equal(editedState.variables.Signal.role, 'input');
    assert.equal(editedState.variables.Signal.alias, 'Signal_In');
    assert.equal(editedState.variables.Result.role, 'output');
    assert.equal(editedState.variables.Aux.role, 'variable');
    assert.equal(editedState.variables.NewName.role, 'variable');
    assert.equal(editedState.variables.Removed, undefined);
    assert.equal(editedState.variables.Optional.condition, 'Показывать Optional');
    assert.equal(editedState.variables.UseInput.alias, 'Режим источника');
    assert.equal(editedState.variables.UseInput.species, 'checkbox');
    assert.deepEqual(editedState.visibilityGroups, before.visibilityGroups);
    assert.equal(editedState.defines[0].alias, 'Лимит проекта');
    assert.equal(editedState.defines[0].scope, 'common');
    assert.equal(editedState.defines[0].value, '4');
    const single = parseUbi(win, await exportXml());
    assert.equal(single.inputs[0].label, 'Signal_In');
    assert.ok(single.params.some(parameter => parameter.name === 'Лимит проекта'));
    assert.match(single.section('loop', 'display'), /<PAR:Порог>/);
    assert.match(single.section('loop', 'display'), /<IO:Signal>/);

    ui.code = edited.replace('int threshold', 'float threshold');
    ui.parse();
    assert.match(ui.status().text, /«threshold».*с int на float.*группах/);
    const invalidDraft = JSON.parse(await snapshot());
    assert.equal(invalidDraft.parsedSource, edited);
    assert.deepEqual(invalidDraft.parsed, editedState);
    assert.equal(ui.generate(), null);
    ui.code = edited;
    ui.parse();
    click('togglePackage');
    click('addPackageBlock');
    await ui.openProjectFile('second.ino', 'int threshold = 12; // par\nvoid setup() {}\nvoid loop() {}');
    open('Открыть блок Reader');
    const packageEdit = edited.replace('Result = LIMIT + 1;', 'Result = LIMIT + 2;');
    await ui.openProjectFile('reader-new.ino', packageEdit);
    assert.match(ui.status().text, /Загружен скетч блока «Reader»/);
    const savedPackage = await snapshot();
    const [reader, second] = JSON.parse(savedPackage).package.blocks;
    assert.equal(reader.workspace.parsedSource, packageEdit);
    assert.equal(reader.workspace.state.variables.threshold.alias, 'Порог');
    assert.equal(second.workspace.state.variables.threshold.alias, 'threshold');
    const packageXml = await exportXml();
    tab('generation');
    if ($('codeLayout').hidden) click('toggleCodeLayout');
    ui.assertCodePreview(packageXml, false, [0]);
    assert.match($('codeLayout').textContent, /__ino2ubi_numeric_LIMIT = <Лимит проекта>;/);
    assert.match($('codeLayout').textContent, /__ino2ubi_numeric_LIMIT \+ 2/);
    const reopened = await openApp();
    try {
      await reopened.openProjectFile('reparse.i2u.json', savedPackage);
      assert.equal(stableXmlHash(win, await exportXml(reopened)), stableXmlHash(win, packageXml));
      reopened.code = packageEdit.replace('Result = LIMIT + 2;', 'Result = LIMIT + 3;');
      reopened.parse();
      assert.ok(!reopened.status().error, reopened.status().text);
      assert.match(win.ino2ubiProfessional.inspectCodeLayout(await exportXml(reopened), false, [0]).instance.loop.map(part => part.text).join(''),
        /__ino2ubi_numeric_LIMIT \+ 3/);
    } finally { reopened.close(); }
  } finally { ui.close(); }
  console.log('PASS sketch reparse, retained roles and metadata, incompatibility diagnostics, package and UBI');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
