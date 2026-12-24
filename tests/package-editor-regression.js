'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');
const { stableXmlHash } = require('./lib/ubi.js');

const source = limit => `int level = ${limit}; // par
int Out = 0; // out
int counter = 0;
void setup() { counter = level; }
void loop() { Out = counter++ + rootLimit; }`;

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const click = id => $(id).click();
  const choose = label => win.document.querySelector(`button[aria-label="${label}"]`).click();
  const button = (id, text) => Array.from($(id).querySelectorAll('button')).find(node => node.textContent === text).click();
  const set = (id, value) => { $(id).value = value; $(id).dispatchEvent(new win.Event('change', { bubbles: true })); };
  const gen = (name, value) => {
    const field = Array.from($('generationEditor').querySelectorAll('label')).find(label => label.firstChild.textContent === name).control;
    field.value = value;
    assert.equal(field.value, value, name);
    field.dispatchEvent(new win.Event('change', { bubbles: true }));
  };
  const saveGeneration = () => {
    button('generationEditor', 'Сохранить');
    assert.ok($('generationEditor').hidden, $('generationStatus').textContent);
  };
  const snapshot = async () => JSON.parse(await ui.readText(ui.saveProject())).package;
  const rename = value => { $('packageNodeName').value = value; button('packageNodeEditor', 'Сохранить'); };

  async function checkFlatPackage() {
    set('packageName', 'Связанные блоки');
    assert.equal((await snapshot()).layout, 'flat');
    assert.ok($('addPackageFolder').hidden && $('addPackageFolder').disabled);
    choose('Настроить Custom Block');
    assert.ok($('packageNodeParent').closest('.form-row').hidden);
    rename('Main');

    $('packageParameterKey').value = 'rootLimit';
    click('addPackageParameter');
    $('parameterDefault').value = '7';
    click('modalSave');
    click('editPackageGeneration');
    click('addGenerationCondition');
    gen('Имя условия', 'Разрешено');
    gen('Параметр', 'rootLimit');
    gen('Значение', '7');
    saveGeneration();
    click('editCommonCode');
    gen('Declare', 'int packageCounter = 0;');
    gen('Functions', 'int getPackageLimit() { return rootLimit; }');
    gen('Общие имена C++ из Declare и Functions', 'packageCounter, getPackageLimit');
    saveGeneration();
    button('packageGenerationContext', 'К коду блока');

    await ui.openProjectFile('main.ino', source(2).replace('Out = counter++ + rootLimit;', 'packageCounter += counter++; Out = getPackageLimit();'));
    assert.match(ui.status().text, /Загружен скетч блока/);
    ui.setEn(true);
    ui.setMultiple(true);
    click('addGenerationFragment');
    gen('Имя фрагмента', 'Пакетное условие');
    gen('Код C++', 'packageCounter += 1;');
    gen('Режим условия', 'true');
    gen('Условие', 'Разрешено');
    saveGeneration();

    click('addPackageFolder');
    click('addPackageBlock');
    rename('Consumer');
    await ui.openProjectFile('consumer.ino', source(4).replace('counter++ + rootLimit', 'counter + packageCounter + getPackageLimit()'));
    assert.match(ui.status().text, /Загружен скетч блока/);
    assert.ok(!$('enableInput').checked && !$('allowMultipleInstances').checked);
    click('packageMoveUp');
    assert.deepEqual((await snapshot()).blocks.map(node => node.name), ['Consumer', 'Main']);
    click('packageMoveDown');

    const projectText = await ui.readText(ui.saveProject());
    const project = JSON.parse(projectText).package;
    assert.deepEqual(project.blocks.map(node => [node.name, node.workspace.en, node.workspace.multiple]),
      [['Main', true, true], ['Consumer', false, false]]);
    assert.ok(project.blocks.every(node => !Object.hasOwn(node, 'blocks')));
    const xml = await ui.readUbi(ui.generate());
    const doc = new win.DOMParser().parseFromString(xml, 'application/xml');
    const field = (node, name) => Array.from(node.children).find(child => child.getAttribute('sixx.name') === name);
    const main = field(doc.documentElement, 'mainBlock');
    assert.equal(field(field(main, 'mainParametrs'), 'folderName').textContent, 'Связанные блоки');
    const items = field(field(main, 'blockInstancesLibrary'), 'items');
    assert.deepEqual(Array.from(items.children, block => block.getAttribute('sixx.type')),
      ['UserCodeMultiBlockBlockInstance', 'UserCodeMultiBlockBlockInstance']);
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(xml).valid);
    const layout = win.ino2ubiProfessional.inspectCodeLayout;
    assert.match(layout(xml, true).common.declare.map(part => part.text).join(''), /int packageCounter<UUID мультиблока> = 0;/);
    assert.match(layout(xml, true).common.function.map(part => part.text).join(''), /getPackageLimit<UUID мультиблока>\(\).*return <rootLimit>/s);
    const writer = layout(xml, false, [0]).instance.loop;
    assert.equal(writer.find(part => part.name === 'Пакетное условие').condition, 'Разрешено');
    assert.match(writer.map(part => part.text).join(''), /packageCounter<UUID мультиблока> \+= counter_<UUID экземпляра>/);
    assert.match(layout(xml, false, [1]).instance.loop.map(part => part.text).join(''),
      /packageCounter<UUID мультиблока> \+ getPackageLimit<UUID мультиблока>\(\)/);

    click('togglePackage');
    click('togglePackage');
    assert.equal((await snapshot()).layout, 'flat');
    await ui.openProjectFile('flat.i2u.json', projectText);
    assert.ok($('addPackageFolder').hidden);
    assert.match($('packageActiveBlock').textContent, /«Consumer»/);
    assert.equal(stableXmlHash(win, await ui.readUbi(ui.generate())), stableXmlHash(win, xml));
    const invalid = JSON.parse(projectText);
    invalid.package.blocks = [{id:99, name:'Подпапка', blocks:invalid.package.blocks}];
    await ui.openProjectFile('invalid-flat.i2u.json', JSON.stringify(invalid));
    assert.match(ui.status().text, /только блоки в корне/);
    assert.deepEqual(await snapshot(), project);
  }

  try {
    ui.code = 'void setup() {}\nvoid loop() {}';
    ui.parse();
    click('togglePackage');
    const legacy = JSON.parse(await ui.readText(ui.saveProject()));
    delete legacy.package.layout;
    await checkFlatPackage();
    await ui.openProjectFile('legacy.i2u.json', JSON.stringify(legacy));
    assert.ok(!$('addPackageFolder').hidden && !$('addPackageFolder').disabled);
    set('packageName', 'Управление');
    choose('Настроить Custom Block');
    rename('Первый');
    $('packageParameterKey').value = 'rootLimit';
    click('addPackageParameter');
    assert.ok($('parameterScope').disabled);
    $('parameterDefault').value = '7';
    click('modalSave');
    assert.ok($('modalEdit').hidden, $('parameterEditorStatus')?.textContent);

    await ui.openProjectFile('first.ino', source(2));
    assert.match(ui.status().text, /Загружен скетч блока/);
    ui.setEn(true);
    ui.setMultiple(true);

    click('addPackageFolder');
    rename('Дисплеи');
    click('addPackageFolder');
    rename('Вложенная');
    click('addPackageBlock');
    rename('Второй');
    await ui.openProjectFile('second.ino', source(4).replace('int counter', 'static int privateSecond = 0;\nint counter'));
    assert.match(ui.status().text, /Загружен скетч блока/);
    assert.ok(!$('enableInput').checked);
    assert.ok(!$('allowMultipleInstances').checked);
    assert.equal($('varBody').querySelector('[data-key="level"]').cells[4].textContent, '4');

    choose('Открыть блок Первый');
    assert.ok($('enableInput').checked);
    assert.ok($('allowMultipleInstances').checked);
    assert.equal($('varBody').querySelector('[data-key="level"]').cells[4].textContent, '2');
    const goodSource = $('codeInput').value;
    await ui.openProjectFile('bad.ino', 'int broken = 1;');
    assert.match(ui.status().text, /setup\(\) и loop/);
    assert.equal($('codeInput').value, goodSource);
    await ui.openProjectFile('other-scope.ino', source(2).replace('counter++', 'privateSecond++'));
    assert.match(ui.status().text, /имени другого блока: privateSecond/);
    assert.equal($('codeInput').value, goodSource);

    click('editPackageGeneration');
    assert.ok($('generationContactVisibility').parentElement.hidden);
    click('addGenerationCondition');
    gen('Имя условия', 'Общий режим');
    gen('Параметр', 'rootLimit');
    gen('Значение', '7');
    saveGeneration();
    click('editCommonCode');
    gen('Setup', 'counter++;');
    button('generationEditor', 'Сохранить');
    assert.match($('generationStatus').textContent, /имени блока: counter/);
    gen('Setup', '');
    gen('Declare', 'const int sharedValue = 2;');
    gen('Общие имена C++ из Declare и Functions', 'sharedValue');
    saveGeneration();

    button('packageGenerationContext', 'К коду блока');
    $('generationContactVisibility').querySelector('button').click();
    gen('Режим условия', 'true');
    gen('Условие', 'Общий режим');
    saveGeneration();
    ui.code = goodSource + '\n// Проверка повторного разбора';
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    assert.equal((await snapshot()).blocks[0].workspace.state.variables.Out.condition, 'Общий режим');
    click('addGenerationFragment');
    gen('Имя фрагмента', 'Условная вставка');
    gen('Позиция', 'insert');
    gen('Код C++', 'counter += sharedValue;');
    gen('Режим условия', 'true');
    gen('Условие', 'Общий режим');
    saveGeneration();
    click('toggleCodeLayout');
    assert.match($('codeLayout').textContent, /Условная вставка/);

    click('editPackageGeneration');
    $('generationConditions').querySelector('button').click();
    gen('Имя условия', 'Режим пакета');
    saveGeneration();
    const saved = await snapshot();
    assert.equal(saved.blocks[0].workspace.state.codeParts[0].condition, 'Режим пакета');
    assert.equal(saved.blocks[0].workspace.state.variables.Out.condition, 'Режим пакета');
    assert.equal($('codeLayout').querySelectorAll('[data-scope="common"]').length, 4);
    const nestedXml = await ui.readUbi(ui.generate());
    ui.assertCodePreview(nestedXml, true);

    choose('Открыть блок Второй');
    ui.assertCodePreview(nestedXml, false, [1, 0, 0]);
    assert.match($('codeLayout').textContent, /privateSecond/);
    const secondCode = $('codeInput').value;
    ui.code = secondCode + '\n// Незавершённая правка';
    $('codeInput').dispatchEvent(new win.Event('input', { bubbles: true }));
    choose('Открыть блок Первый');
    click('toggleCodeLayout');
    const blockedPreview = $('codeLayout').querySelector('.error');
    assert.match(blockedPreview.textContent, /Дисплеи \/ Вложенная \/ Второй/);
    assert.equal(ui.generate(), null);
    assert.match(ui.status().text, /Разберите скетч блока «Дисплеи \/ Вложенная \/ Второй»/);
    choose('Открыть блок Второй');
    ui.code = secondCode;
    choose('Открыть блок Первый');
    if ($('codeLayout').hidden) click('toggleCodeLayout');
    ui.assertCodePreview(nestedXml, false, [0]);

    choose('Настроить Дисплеи');
    assert.deepEqual(Array.from($('packageNodeParent').options, option => option.value), ['']);
    win.confirm = () => false;
    click('deletePackageNode');
    assert.deepEqual(await snapshot(), saved);
    choose('Настроить Вложенная');
    set('packageNodeParent', '');
    rename('Перенос');
    assert.equal((await snapshot()).blocks.at(-1).name, 'Перенос');
    choose('Настроить Дисплеи');
    click('deletePackageNode');
    choose('Настроить Второй');
    set('packageNodeParent', '');
    rename('Второй');
    assert.equal((await snapshot()).blocks.at(-1).name, 'Второй');
    const folder = (await snapshot()).blocks.find(node => node.name === 'Перенос');
    set('packageNodeParent', String(folder.id));
    rename('Второй');

    const download = ui.generate();
    assert.ok(download, ui.status().text);
    const xml = await ui.readUbi(download);
    choose('Открыть блок Второй');
    ui.assertCodePreview(xml, false, [1, 0]);
    const doc = new win.DOMParser().parseFromString(xml, 'application/xml');
    const nodes = Array.from(doc.getElementsByTagName('sixx.object'));
    const type = node => node.getAttribute('sixx.type');
    const field = (node, name) => Array.from(node.children).find(child => child.getAttribute('sixx.name') === name);
    const ids = new Map(nodes.filter(node => node.hasAttribute('sixx.id')).map(node => [node.getAttribute('sixx.id'), node]));
    const resolve = node => node.hasAttribute('sixx.idref') ? ids.get(node.getAttribute('sixx.idref')) : node;
    const blocks = nodes.filter(node => type(node) === 'UserCodeMultiBlockBlockInstance');
    assert.deepEqual(blocks.map(node => field(node, 'name').textContent), ['Первый', 'Второй']);
    assert.equal(new Set(blocks.map(node => node.getAttribute('sixx.id'))).size, 2);
    assert.deepEqual(blocks.map(node => type(field(node, 'isUseItOnce'))), ['False', 'True']);
    const contactNames = (block, library) => Array.from(field(field(block, library), 'items').children,
      node => field(resolve(node), 'name').textContent);
    assert.deepEqual(blocks.map(block => contactNames(block, 'inputsLibrary')), [['En'], []]);
    assert.deepEqual(blocks.map(block => contactNames(block, 'outputsLibrary')), [['Out'], ['Out']]);
    const outputs = blocks.map(block => resolve(field(field(block, 'outputsLibrary'), 'items').firstElementChild));
    assert.equal(field(outputs[0], 'conditionType').textContent, 'true');
    assert.equal(field(outputs[1], 'conditionType').textContent, 'none');
    const main = field(doc.documentElement, 'mainBlock');
    const packageCondition = resolve(field(field(main, 'conditionsLibrary'), 'items').firstElementChild);
    assert.equal(resolve(field(outputs[0], 'condition')), packageCondition);
    for (const block of blocks) {
      const tags = Array.from(block.getElementsByTagName('sixx.object')).filter(node => type(node) === 'UserCodeMultiBlockUseInCodeUUIDTag');
      assert.ok(tags.length > 0);
      assert.ok(tags.every(tag => resolve(field(tag, 'object')) === block));
    }
    const definitions = nodes.filter(node => type(node) === 'UserCodeMultiBlockStandartParametr');
    assert.equal(definitions.filter(node => field(node, 'name').textContent === 'rootLimit').length, 1);
    assert.equal(definitions.filter(node => field(node, 'name').textContent === 'level').length, 2);
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(xml).valid);

    const project = ui.saveProject();
    const projectText = await ui.readText(project);
    const invalid = JSON.parse(projectText);
    invalid.package.blocks[1].blocks[0].workspace.multiple = 'false';
    await ui.openProjectFile('bad-settings.i2u.json', JSON.stringify(invalid));
    assert.match(ui.status().text, /Перенос \/ Второй.*недопустимые настройки/);
    assert.deepEqual(await snapshot(), JSON.parse(projectText).package);
    const invalidDraft = JSON.parse(projectText);
    const invalidWorkspace = invalidDraft.package.blocks[1].blocks[0].workspace;
    invalidWorkspace.parsedSource = null;
    invalidWorkspace.state.variables.Out = null;
    await ui.openProjectFile('bad-draft.i2u.json', JSON.stringify(invalidDraft));
    assert.match(ui.status().text, /Ошибка открытия.*повреждены данные/);
    assert.deepEqual(await snapshot(), JSON.parse(projectText).package);
    const reopened = await openApp();
    try {
      await reopened.openProjectFile('package.i2u.json', projectText);
      assert.ok(!reopened.$('packageControls').hidden, reopened.status().text);
      assert.match(reopened.$('packageActiveBlock').textContent, /«Второй»/);
      const exportHash = stableXmlHash(win, xml);
      assert.equal(stableXmlHash(reopened.win, await reopened.readUbi(reopened.generate())), exportHash);
      const ready = reopened.$('codeInput').value;
      const draft = ready + '\n// draft';
      reopened.code = draft;
      reopened.$('codeInput').dispatchEvent(new reopened.win.Event('input', { bubbles: true }));
      reopened.$('addPackageFolder').click();
      const savedDraft = await reopened.readText(reopened.saveProject());
      const emptyFolder = JSON.parse(savedDraft).package.blocks.at(-1);
      assert.deepEqual(emptyFolder.blocks, []);
      await reopened.openProjectFile('package.i2u.json', projectText);
      await reopened.openProjectFile('draft-package.i2u.json', savedDraft);
      assert.equal(reopened.$('codeInput').value, draft);
      assert.match(reopened.$('packageActiveBlock').textContent, /«Второй»/);
      assert.equal(reopened.generate(), null);
      assert.match(reopened.status().text, /Перенос \/ Второй/);
      reopened.code = ready;
      assert.equal(reopened.generate(), null);
      assert.match(reopened.status().text, /В папке .* нет блоков/);
      reopened.$('packageTree').querySelector(`button[aria-label="Настроить ${emptyFolder.name}"]`).click();
      reopened.$('deletePackageNode').click();
      assert.equal(stableXmlHash(reopened.win, await reopened.readUbi(reopened.generate())), exportHash);
    } finally { reopened.close(); }
    choose('Настроить Второй');
    click('deletePackageNode');
    assert.equal((await snapshot()).blocks.find(node => node.name === 'Перенос').blocks.length, 0);
    choose('Настроить Перенос');
    click('deletePackageNode');
    assert.ok(ui.generate(), ui.status().text);
    click('togglePackage');
    assert.equal($('codeInput').value, 'void setup() {}\nvoid loop() {}');
    assert.ok(ui.generate(), ui.status().text);
  } finally { ui.close(); }
  console.log('PASS flat and legacy packages, linked blocks, moves, rollback and export');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
