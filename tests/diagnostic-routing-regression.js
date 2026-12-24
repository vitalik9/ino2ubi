'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui.js');
const { root } = require('./lib/load.js');

const read = name => fs.readFileSync(path.join(root, 'examples', name), 'utf8');
const sketch = body => `void setup() {}\nvoid loop() {\n${body}\n}\n`;

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const operations = [() => ui.parse(), () => $('btnCheckEsp32').click(), () => assert.equal(ui.generate(), null)];
  function record() {
    const items = $('esp32Diagnostics').querySelectorAll('.diagnostic-item');
    assert.equal(items.length, 1, ui.diagnostics());
    const item = items[0];
    const label = item.querySelector('.diagnostic-message').textContent;
    assert.match(label, /^\[[A-Z][A-Z0-9-]+\] .+\./);
    assert.ok(item.querySelector('.diagnostic-advice').textContent);
    return { label, jump: item.querySelector('.diagnostic-line') };
  }
  function verify(source, code, offset) {
    ui.code = source;
    let previous;
    for (const action of operations) {
      action();
      const { label, jump } = record();
      assert.ok(label.startsWith(`[${code}]`), label);
      const fingerprint = [label, jump.textContent];
      if (previous) assert.deepEqual(fingerprint, previous);
      previous = fingerprint;
      jump.click();
      assert.equal(win.document.activeElement, $('codeInput'));
      assert.equal($('codeInput').selectionStart, offset);
      if (code === 'CPP-MISSING-SEMICOLON') assert.equal($('codeInput').selectionEnd, offset);
    }
  }
  try {
    const missing = sketch('  Serial.println(F("строка")) // комментарий\n\n  delay(1);');
    verify(missing, 'CPP-MISSING-SEMICOLON', missing.indexOf(' // комментарий'));
    ui.code = 'bool AllowRun = false; // in\nbool Running = false; // out\n' + sketch(
      '  bool sampled = Running;\n  sampled && AllowRun;\n  if (sampled && AllowRun == true) Running = true;');
    ui.parse();
    assert.equal(ui.status().error, false, ui.diagnostics());
    $('btnCheckEsp32').click();
    assert.equal($('esp32Diagnostics').querySelectorAll('.diagnostic-item').length, 0, ui.diagnostics());
    assert.ok(ui.generate(), ui.diagnostics());

    for (const section of ['setup', 'loop', 'helper']) {
      const declaration = '  UnknownType *Enable;';
      const body = '\n\n  // Enable здесь только в комментарии\n' + declaration + '\n';
      const source = '/* Проверка области имён */\nbool Enable = false; // in\n\n' +
        ['helper', 'setup', 'loop'].map(name => 'void ' + name + '() {' + (name === section ? body : '') + '}\n').join('');
      const offset = source.indexOf(declaration) + declaration.indexOf('Enable');
      verify(source, 'FLPROG-VALIDATION', offset);
      const { label, jump } = record();
      const line = source.slice(0, offset).split('\n').length;
      assert.ok(label.includes('строка скетча ' + line), label);
      assert.ok(jump.textContent.includes('Строка ' + line + ', столбец 16'), jump.textContent);
    }
    for (const [body, keyword, code] of [
      ['  auto ok = [] { return 1; };\n  return;', 'return;', 'FLPROG-SHARED-RETURN'],
      ['  for (;;) { auto stop = [] { break; }; }', 'break;', 'CPP-BREAK-CONTEXT'],
      ['  switch (1) { case 1: continue; }', 'continue;', 'CPP-CONTINUE-CONTEXT'],
      ['#if ACTIVE\n  break;\n#endif', 'break;', 'CPP-BREAK-CONTEXT']
    ]) {
      const source = (body.includes('#if ACTIVE') ? '#define ACTIVE 1\n' : '') + sketch(body);
      verify(source, code, source.lastIndexOf(keyword));
    }
    for (const body of [
      '  for (;;) { auto run = [] { for (;;) { continue; } }; break; }',
      '  do { switch (1) { case 1: continue; } } while (false);',
      '  auto run = [] { return 1; };\n  (void)run();',
      '#if 0\n  break;\n  return;\n#endif',
      '#if EXTERNAL_PROFILE\n  return;\n#endif'
    ]) {
      ui.code = sketch(body);
      ui.parse();
      assert.ok(ui.generate(), ui.diagnostics());
    }
    assert.equal(win.ino2ubiSyntax.check('int loop(int n) { return n; }\n' + sketch(''), { flow: true }), null);

    const remote = read('remote_test.ino').replace(/\r\n?/g, '\n');
    const mapped = remote.replace('RemoteXY.value_01 = RemoteXY.edit_03;',
      'RemoteXY.value_01 = RemoteXY.edit_03; ledcAttach(1, 2, 3);');
    verify(mapped, 'FLPROG-VALIDATION', mapped.indexOf('ledcAttach'));

    const fixture = JSON.parse(read('stage14_final_package.i2u.json'));
    fixture.package.shared.conditions = [{ name: 'Gate', scope: 'common',
      parts: [{ parameter: 'packageLimit', operator: '>=', value: 7 }] }];
    await ui.openProjectFile('good.i2u.json', JSON.stringify(fixture));
    assert.ok(!ui.status().error, ui.status().text);

    const badCondition = structuredClone(fixture);
    badCondition.package.shared.conditions[0].parts[0].parameter = 'missingParameter';
    await ui.openProjectFile('condition.i2u.json', JSON.stringify(badCondition));
    record().jump.click();
    assert.match($('generationEditor').textContent, /Редактирование условия/);
    assert.equal($('generationEditor').querySelector('input').value, 'Gate');

    const badContact = structuredClone(fixture);
    const block = badContact.package.blocks[0];
    const [name, contact] = Object.entries(block.workspace.state.variables).find(([, value]) => value.role === 'input');
    Object.assign(contact, { conditionType: 'true', condition: 'missingCondition' });
    await ui.openProjectFile('contact.i2u.json', JSON.stringify(badContact));
    const problem = record();
    assert.match(problem.label, /FLPROG-CONTACT-VISIBILITY/);
    problem.jump.click();
    assert.match($('generationEditor').textContent, new RegExp('Видимость входа ' + name));

    const badCommon = structuredClone(fixture);
    badCommon.package.shared.commonCode.loop = `  if (${name}) { ++packageCounter; }`;
    await ui.openProjectFile('common.i2u.json', JSON.stringify(badCommon));
    const scope = record();
    assert.match(scope.label, /FLPROG-CODE-SCOPE/);
    assert.match(scope.jump.textContent, /Строка 1, столбец 7/);
    scope.jump.click();
    assert.match($('generationEditor').textContent, /Общий код/);
    assert.equal(win.document.activeElement.dataset.syntaxField, 'loop');
    assert.equal(win.document.activeElement.selectionStart, 6);
    assert.ok(ui.generate(), ui.status().text);
    console.log('PASS unified diagnostic format, exact source maps, flow, and package settings navigation');
  } finally {
    ui.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
