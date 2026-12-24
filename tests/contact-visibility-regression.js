'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui.js');
const { parseUbi, stableXmlHash } = require('./lib/ubi.js');

const source = `bool ShowContacts = true; // par
int ProbeIn = 0; // in
int ProbeOut = 0; // out
void setup() {}
void loop() { ProbeOut = ProbeIn + 1; }
`;
const fixture = path.join(__dirname, '..', 'examples', 'stage14_2_3_contacts.ubi');
const conditionName = 'Show contacts';

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const form = $('generationEditor');
  const status = $('generationStatus');
  const field = name => Array.from(form.querySelectorAll('label')).find(label => label.firstChild.textContent === name).control;
  const change = (name, value) => {
    const control = field(name);
    control.value = value;
    assert.equal(control.value, value);
    control.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const press = text => Array.from(form.querySelectorAll('button')).find(button => button.textContent === text).click();
  const save = () => { press('Сохранить'); assert.ok(form.hidden, status.textContent); };
  const open = name => Array.from($('generationContactVisibility').querySelectorAll('button'))
    .find(button => button.getAttribute('aria-label').startsWith(`Изменить ${name} ·`)).click();
  const snapshot = () => ui.readText(ui.saveProject());
  const exportUbi = async (app = ui) => {
    const download = app.generate();
    assert.ok(download, app.status().text);
    return { download, xml: await app.readUbi(download) };
  };

  function checkGraph(xml, inputMode, outputMode, hasFragment, name = conditionName) {
    const {doc, inst, section} = parseUbi(win, xml);
    const objects = Array.from(doc.getElementsByTagName('sixx.object'));
    const attr = (object, name) => object?.getAttribute('sixx.' + name);
    const byId = new Map();
    for (const object of objects) {
      const id = attr(object, 'id');
      const ref = attr(object, 'idref');
      if (ref) assert.ok(byId.has(ref), 'absent or forward SIXX reference ' + ref);
      if (id) { assert.ok(!byId.has(id)); byId.set(id, object); }
    }
    const resolve = object => byId.get(attr(object, 'idref')) || object;
    const get = (object, name) => resolve(Array.from(object.children).find(child => attr(child, 'name') === name));
    const items = (object, name) => Array.from(get(get(object, name), 'items').children, resolve);
    const [condition] = items(inst, 'instanceConditionsLibrary');
    assert.equal(attr(condition, 'type'), 'UserCodeMultiBlockCondition');
    assert.equal(get(condition, 'name').textContent, name);
    for (const [library, mode, direction] of [['inputsLibrary', inputMode, 'True'], ['outputsLibrary', outputMode, 'False']]) {
      const [pin] = items(inst, library);
      assert.equal(attr(get(pin, 'isInput'), 'type'), direction);
      assert.equal(get(pin, 'conditionType').textContent, mode);
      assert.equal(get(pin, 'condition'), mode === 'none' ? undefined : condition);
      assert.equal(attr(get(pin, 'conditionIsAvalible'), 'type'), mode === 'none' ? 'False' : 'True');
      for (const tag of Array.from(get(pin, 'useInCodeTags').children, resolve))
        assert.equal(get(tag, 'object'), pin);
    }
    const fragment = objects.find(object => attr(object, 'type') === 'UserCodeMultiBlockCodePartsInstance' &&
      get(object, 'codeName')?.textContent === 'Guarded probe');
    assert.equal(Boolean(fragment), hasFragment);
    if (fragment) {
      assert.equal(get(fragment, 'condition'), condition);
      assert.equal(get(fragment, 'conditionType').textContent, 'true');
      const loop = section('loop', 'display', 'instance');
      assert.match(loop, /<IO:ProbeOut> = <IO:ProbeIn> \+ 1/);
      assert.match(loop, /<IO:ProbeOut> = <IO:ProbeIn> \+ 2/);
    }
  }

  try {
    ui.code = source;
    ui.setBlockName('stage14_2_3_contacts');
    ui.parse();
    win.document.querySelector('[data-tab="generation"]').click();
    $('addGenerationCondition').click();
    field('Имя условия').value = conditionName;
    change('Параметр', 'ShowContacts');
    change('Булево значение', 'true');
    save();

    const before = await snapshot();
    open('ProbeIn');
    change('Режим условия', 'false');
    press('Сохранить');
    assert.match(status.textContent, /Выберите условие видимости для входа «ProbeIn»/);
    assert.equal(await snapshot(), before);
    change('Условие', conditionName);
    save();
    checkGraph((await exportUbi()).xml, 'false', 'none', false);

    $('generationConditions').querySelector('button').click();
    press('Удалить');
    assert.match(status.textContent, /контакту недоступно условие видимости/);
    press('Отмена');
    open('ProbeIn');
    change('Режим условия', 'true');
    save();
    open('ProbeOut');
    assert.deepEqual(Array.from(field('Режим условия').options, option => option.value), ['none', 'true', 'false']);
    change('Режим условия', 'false');
    change('Условие', conditionName);
    save();
    checkGraph((await exportUbi()).xml, 'true', 'false', false);
    const renamedCondition = 'Show renamed contacts';
    $('generationConditions').querySelector('button').click();
    field('Имя условия').value = renamedCondition;
    save();
    checkGraph((await exportUbi()).xml, 'true', 'false', false, renamedCondition);
    const beforeDelete = await snapshot();
    $('generationConditions').querySelector('button').click();
    press('Удалить');
    assert.match(status.textContent, /контакту недоступно условие видимости/);
    assert.equal(await snapshot(), beforeDelete);
    field('Имя условия').value = conditionName;
    save();
    open('ProbeOut');
    change('Режим условия', 'true');
    save();

    ui.code = source.replace('+ 1', '+ 3');
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    checkGraph((await exportUbi()).xml, 'true', 'true', false);
    ui.code = source.replace(' // out', ' // variable');
    ui.parse();
    assert.match(ui.status().text, /отсутствует контакт с условием видимости: ProbeOut/);
    ui.code = source;
    ui.parse();

    $('addGenerationFragment').click();
    field('Имя фрагмента').value = 'Guarded probe';
    field('Код C++').value = 'ProbeOut = ProbeIn + 2;';
    change('Режим условия', 'true');
    change('Условие', conditionName);
    save();
    const {download, xml} = await exportUbi();
    checkGraph(xml, 'true', 'true', true);
    assert.match(ui.status().text, /ProbeIn». FLProg подставляет пустое значение скрытого входа/);
    assert.match(ui.status().text, /ProbeOut». FLProg не объявляет переменную скрытого выхода/);
    assert.doesNotMatch(ui.status().text, /Guarded probe/);
    if (process.argv.includes('--write-probe')) fs.writeFileSync(fixture, await ui.readBytes(download), { flag: 'wx' });
    const fixtureBytes = fs.readFileSync(fixture);
    assert.deepEqual([...fixtureBytes.subarray(0, 2)], [255, 254]);
    assert.equal(stableXmlHash(win, fixtureBytes.subarray(2).toString('utf16le')), stableXmlHash(win, xml));

    const restored = await openApp();
    try {
      await restored.openProjectFile('contacts.i2u.json', await snapshot());
      const reopened = (await exportUbi(restored)).xml;
      checkGraph(reopened, 'true', 'true', true);
      assert.equal(stableXmlHash(win, reopened), stableXmlHash(win, xml));
      await restored.openProjectFile('contacts-false.i2u.json', beforeDelete);
      checkGraph((await exportUbi(restored)).xml, 'true', 'false', false, renamedCondition);
    } finally { restored.close(); }

    const professional = win.ino2ubiProfessional;
    const template = win.ino2ubiProfessionalTemplate;
    const leaf = (name, condition) => {
      const state = win.parseArduinoCode(source);
      Object.assign(state.variables.ProbeOut, { conditionType: 'true', condition });
      return { name, source, state };
    };
    const first = leaf('First', conditionName);
    first.conditions = [{name: conditionName, parts: [{parameter: 'ShowContacts', value: true}]}];
    assert.throws(() => professional.build({template, blocks: [first, leaf('Second', conditionName)]}),
      /контакту недоступно условие видимости: ProbeOut/);
    first.state.variables.ProbeOut.conditionType = 'sometimes';
    assert.throws(() => professional.build({template, blocks: [first]}), /Контакт ProbeOut: недопустимое условие/);
  } finally { ui.close(); }
  console.log('PASS contact visibility editor, SIXX references, scope, persistence and manual UBI probe');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
