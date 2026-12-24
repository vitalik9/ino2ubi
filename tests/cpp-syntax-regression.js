'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui.js');
const { root } = require('./lib/load.js');

const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');
const sketch = 'void setup() {}\nvoid loop() {\n  int probe = 1;\n  probe++;\n}\n';

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  const check = win.ino2ubiSyntax.check;
  function diagnostic(line, message) {
    assert.equal($('esp32Diagnostics').querySelectorAll('.diagnostic-item').length, 1);
    assert.match(ui.diagnostics(), message);
    assert.match(ui.diagnostics(), /Как исправить/);
    const jump = $('esp32Diagnostics').querySelector('.diagnostic-line');
    assert.ok(jump, ui.diagnostics());
    assert.match(jump.textContent, new RegExp('Строка ' + line + ','));
    return jump;
  }
  function currentLine(control) {
    return control.value.slice(0, control.selectionStart).split('\n').length;
  }
  try {
    assert.equal(win.location.protocol, 'file:');
    for (const [source, line, message] of [
      [sketch.replace('1;', '1'), 3, /точка с запятой/],
      ['int global = 1\n' + sketch, 1, /точка с запятой/],
      [sketch.replace('  probe++;', '  Serial.println("текст")'), 4, /точка с запятой/],
      [sketch.slice(0, -2), 2, /Не закрыта скобка \{/],
      [sketch.replace('int probe = 1;', 'if (true { int probe = 1; }'), 3, /Не закрыта скобка \(/],
      [sketch.replace('int probe = 1;', 'int probe[2 = {};'), 3, /Не закрыта скобка \[/],
      [sketch.replace('int probe = 1;', 'const char* probe = "test;'), 3, /Не закрыта строка/],
      [sketch.replace('int probe = 1;', '/*'), 3, /Не закрыт комментарий/],
      ['#define FOO "bad\n' + sketch, 1, /Не закрыта строка/],
      ['#define FOO 1 /*\n' + sketch, 1, /Не закрыт комментарий/],
      [sketch.replace('int probe = 1;', 'const char* probe = R"tag(test;'), 3, /Не закрыт сырой строковый литерал/],
      [sketch.replace('  probe++;', '#if 1\n  probe++;'), 4, /Не закрыта условная директива/]
    ]) {
      ui.code = source;
      ui.parse();
      assert.ok(ui.status().error);
      diagnostic(line, message).click();
      assert.equal(win.document.activeElement, $('codeInput'));
      assert.equal(currentLine($('codeInput')), line);
      assert.equal(ui.generate(), null);
      diagnostic(line, message);
      assert.doesNotMatch(ui.diagnostics(), /CPP-SIGNATURE|Не найдена функция/);
    }

    for (const source of [
      '#define CHANGE(x) \\\n  ((x) + 1)\nconst char text[] PROGMEM = "ok";\n' + sketch,
      '#define CHANGE 1 /* комментарий\n на двух строках */\n' + sketch,
      '#include <Vendor.h>\nvoid ARDUINO_ISR_ATTR setup() {}\nvoid loop() { CALL_VENDOR(1); }',
      'void setup() {}\nvoid loop() { const char* s = R"tag(a " } /*)tag"; auto x = 100\'000; }',
      'void setup() {}\nvoid loop() {\n#if 0\n return;\n#endif\n}',
      'void setup() {}\nvoid loop() {\n#if FEATURE\n int a = 0;\n#else\n int a = 1;\n#endif\n}',
      'void setup() {}\nvoid loop() {\n#if FEATURE\n vendorMacro();\n#else\n otherMacro();\n#endif\n}',
      'void setup() {}\nvoid loop() {\n#if 0\n int a =\n#else\n int a = 1;\n#endif\n}',
      'void setup() {}\nvoid loop() {\n // продолжение \\\n } " \n}'
    ]) assert.equal(check(source), null, source);
    // Stage 25.0: member comparisons must not become template_method errors.
    const memberSketch = condition => `void setup() {}\nvoid loop() { if (${condition}) settings.hour = 23; }`;
    for (const condition of [
      'settings.hour < 0', 'settings.hour > 23', 'settings.hour <= 0',
      'settings.hour >= 0', 'settings.hour == 0', 'settings.hour != 0',
      'settings.hour < limit', 'settings.hour < -1', 'settings.hour < 0.2f',
      'settings.hour < limit + 1', 'settings.hour < 0 || settings.minute > 59',
      'settings.hour < 0 && settings.minute < 0',
      'settings.hour < 0 || (settings.minute < 0)',
      'settings.duration[i] < 0', 'ptr->hour < 0',
      'settings.hour < 0 && object.method<1>(x)', 'object.template method<int>()'
    ]) assert.equal(check(memberSketch(condition)), null, condition);
    assert.equal(check('if (settings.hour < 0) settings.hour = 23;', { body: true }), null);
    assert.equal(check('void loop() { if (settings.hour < 0) return; }', { flow: true }).code, 'FLPROG-SHARED-RETURN');
    const missing = memberSketch('settings.hour < 0').replace('23;', '23');
    assert.equal(check(missing).code, 'CPP-MISSING-SEMICOLON');
    assert.equal(check(missing).offset, missing.indexOf('23') + 2);
    const bad = 'void f() {\n if (settings.hour < 0) x = 1;\n int bad = ;\n}';
    assert.equal(check(bad).code, 'CPP-SYNTAX');
    assert.equal(check(bad).line, 3);
    for (const source of [memberSketch('settings.hour <'), memberSketch('settings.hour < 0').replace('23;', ';'),
      memberSketch('settings.hour < 0 && object.template method<1()'),
      memberSketch('settings.hour < 0').replace('23;', '23; } }')])
      assert.ok(check(source), source);
    // The exact original forum sketch can be supplied without committing it.
    if (process.env.INO2UBI_C_MENU_INO) {
      const original = fs.readFileSync(process.env.INO2UBI_C_MENU_INO, 'utf8');
      assert.equal(check(original, { flow: true }), null, 'original c_menu.ino');
      ui.code = original;
      ui.parse();
      assert.doesNotMatch(ui.diagnostics(), /CPP-SYNTAX/);
      assert.equal($('codeInput').value, original.replace(/\r\n?/g, '\n'));
      console.log('PASS original c_menu.ino: syntax and UI, source preserved');
    }

    assert.equal(check('@output@ = @input@ + @parameter@;', { body: true, template: true }), null);
    const template = '@output@ = @value@';
    assert.equal(check(template, { body: true, template: true }).offset, template.length);
    const checkedFolders = ['examples', 'examples/stage11', 'tests'];
    let checked = 0;
    for (const folder of checkedFolders) for (const file of fs.readdirSync(path.join(root, folder))) {
      if (!file.endsWith('.ino')) continue;
      assert.equal(check(read(folder + '/' + file)), null, file);
      checked++;
    }

    ui.code = 'void setup() {}\nvoid loop() {\n#if 0\n return;\n#endif\n}';
    ui.parse();
    assert.ok(ui.generate(), ui.diagnostics());
    ui.code = sketch.replace('probe++;', 'return;');
    ui.parse();
    assert.match(ui.diagnostics(), /return внутри loop/);
    assert.equal(ui.generate(), null);

    const savedRemote = read('examples/remote_test.i2u.json');
    await ui.openProjectFile('remote_test.i2u.json', savedRemote);
    const remote = $('codeInput').value;
    ui.code = remote.replace('RemoteXY.value_01 = RemoteXY.edit_03;', 'RemoteXY.value_01 = RemoteXY.edit_03');
    const remoteLine = $('codeInput').value.split('\n').findIndex(line => line.includes('RemoteXY.value_01 =')) + 1;
    $('btnParseRemoteXY').click();
    diagnostic(remoteLine, /точка с запятой/);
    $('btnCheckEsp32').click();
    diagnostic(remoteLine, /точка с запятой/);
    assert.equal(ui.generate(), null);
    diagnostic(remoteLine, /точка с запятой/);
    ui.code = remote;
    ui.parse();
    assert.ok(ui.generate(), ui.status().text);

    const savedPackage = read('examples/stage14_final_package.i2u.json');
    const packageDraft = JSON.parse(savedPackage);
    packageDraft.package.shared.commonCode.loop = 'int C = 1\n++C;';
    await ui.openProjectFile('package.i2u.json', JSON.stringify(packageDraft));
    assert.ok(!ui.status().error, ui.status().text);
    assert.equal(ui.generate(), null);
    diagnostic(1, /Общий код loop.*точка с запятой/).click();
    const commonField = $('generationEditor').querySelector('[data-syntax-field="loop"]');
    assert.equal(win.document.activeElement, commonField);
    assert.equal(currentLine(commonField), 1);
    commonField.value = 'int C = 1\nC++;';
    $('generationEditor').requestSubmit();
    assert.match($('generationStatus').textContent, /точка с запятой/);
    $('generationStatus').querySelector('button').click();
    assert.equal(win.document.activeElement, commonField);
    commonField.value = 'int C = 1;\nC++;';
    $('generationEditor').requestSubmit();
    assert.ok(ui.generate(), ui.status().text);

    const inOtherBlock = JSON.parse(savedPackage);
    inOtherBlock.package.blocks[0].workspace.source += '\nint errorHere = 4';
    await ui.openProjectFile('package.i2u.json', JSON.stringify(inOtherBlock));
    assert.ok(!ui.status().error, ui.status().text);
    assert.equal(ui.generate(), null);
    const exact = inOtherBlock.package.blocks[0].workspace.source.split('\n').length;
    diagnostic(exact, /PackageWriter.*точка с запятой/).click();
    assert.equal(currentLine($('codeInput')), exact);
    assert.equal(win.document.activeElement, $('codeInput'));
    console.log(`PASS local C++ syntax, navigation, export gating and ${checked} existing sketches`);
  } finally {
    ui.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
