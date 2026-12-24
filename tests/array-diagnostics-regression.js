'use strict';
// Regression of the manually reproduced 17.5 cases: the production UI, not just
// the syntax grammar. Ambiguous initializers remain the compiler's job.
const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');
const { parseUbi, cppSyntax, topLevelNames } = require('./lib/ubi.js');

const source = decl => `${decl}\nvoid setup() {}\nvoid loop() {}\n`;
async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  let verified = 0;
  function reject(decl, message, expectedOffset, advice) {
    const sketch = source(decl);
    ui.code = sketch;
    let before;
    for (const action of [() => ui.parse(), () => $('btnCheckEsp32').click(), () => assert.equal(ui.generate(), null)]) {
      action();
      const item = Array.from($('esp32Diagnostics').querySelectorAll('.diagnostic-item')).find(item => message.test(item.querySelector('.diagnostic-message').textContent));
      assert.ok(item, ui.diagnostics());
      assert.match(item.querySelector('.diagnostic-message').textContent, /\[FLPROG-VALIDATION\]/);
      const jump = item.querySelector('.diagnostic-line');
      assert.ok(jump, item.textContent);
      assert.match(item.querySelector('.diagnostic-advice').textContent, advice);
      const snapshot = [item.textContent, jump.textContent];
      if (before) assert.deepEqual(snapshot, before);
      before = snapshot;
      jump.click();
      assert.equal($('codeInput').selectionStart, expectedOffset, item.textContent);
      verified++;
    }
  }
  try {
    for (const multi of [false, true]) {
      ui.setMultiple(multi);
      const overflow = '/* Массив Values[3] */\nint Values[3] = {10, 20, /* , */ 30, 40};';
      reject(overflow, /слишком много элементов инициализации \(4\)/, overflow.lastIndexOf('Values'), /Уменьшите число начальных элементов/);
      const direct = 'const float Values[1]{1.5f, -2.0f};';
      reject(direct, /слишком много элементов инициализации \(2\)/, direct.indexOf('Values'), /Уменьшите число/);
      const charArray = "char Values[1] = {',', 'a'};";
      reject(charArray, /слишком много элементов инициализации \(2\)/, charArray.indexOf('Values'), /Уменьшите число/);
      const conflict = '// Values[5] in comment\nint Values[5] = {0};\nint Values = 10;';
      reject(conflict, /Конфликт имени массива Values/, conflict.indexOf('Values[5] ='), /Переименуйте.*строка 3\./);
      const repeat = 'int Values[2], Values[3];';
      reject(repeat, /массив объявлен повторно/, repeat.lastIndexOf('Values'), /Переименуйте.*строка 1\./);
      const macro = '#define Values "test"\nint Values[2];';
      reject(macro, /Конфликт имени массива Values/, macro.lastIndexOf('Values'), /Переименуйте.*строка 1\./);
      const fn = 'int Values[2];\nint Values() { return 1; }';
      reject(fn, /Конфликт имени массива Values/, fn.indexOf('Values'), /Переименуйте.*строка 2\./);
      // The old literal-size restriction is still active in both modes.
      for (const decl of ['int Count = 2;\nint Values[Count];', 'int Values[] = {1,2};'])
        reject(decl, /размер явным положительным числом/, decl.indexOf('Values'), /положительное целое число/);
      for (const decl of ['int Values[3] = {1,2,3};', 'int Values[3] = {1,};', 'int Values[3] = {};',
        'char Values[2] = {\',\', \'a\'};', 'int Values[3] = {1, (2 + 3), 4};', 'int Values[2][3] = {{1,2,3},{4,5,6}};']) {
        ui.code = source(decl);
        ui.parse();
        assert.ok(ui.generate(), ui.diagnostics() || ui.status().text);
        verified++;
      }
      // Expressions and macros can change the number of initializers. Do not guess.
      for (const decl of ['int Values[1] = {1, EXPANSION};', 'int Values[1] = {1, f(2, 3)};',
        'char Values[1] = "ab";', 'int Values[1][2] = {{1,2,3}};']) {
        const sketch = source(decl);
        const parsed = win.parseArduinoCode(sketch);
        const checks = win.ino2ubiCompat.checkArrayAndDefineSafety(sketch, parsed);
        assert.ok(!checks.errors.some(e => /слишком много элементов/.test(e)), decl);
        verified++;
      }
    }
    // A supported multidimensional array is not a syntax error. Inspect the
    // actual UBI and construct a single C++ translation unit with two instances.
    ui.setMultiple(true);
    ui.code = 'int Matrix[2][3] = {{1,2,3},{4,5,6}};\nint Step = 0; // in\nint Result = 0; // out\nvoid setup() {}\nvoid loop() { Matrix[1][2] += Step; Result = Matrix[1][2]; }';
    ui.parse();
    const downloaded = ui.generate();
    assert.ok(downloaded, ui.diagnostics());
    const xml = await ui.readUbi(downloaded);
    assert.ok(win.ino2ubiCompat.inspectGeneratedXml(xml).valid);
    const ubi = parseUbi(win, xml);
    assert.equal(ubi.isUseItOnce, false);
    const ids = ['_A', '_B'];
    const part = (section, id) => ubi.section(section, 'syntax', 'instance', id);
    const combined = section => [ubi.section(section,'syntax','common'), ...ids.map(id => part(section,id))].join('\n');
    for (const id of ids) {
      assert.match(part('declare',id), new RegExp('int Matrix_'+id+'\\[2\\]\\[3\\]\\s*=\\s*\\{\\{1,2,3\\},\\{4,5,6\\}\\};'));
      assert.match(part('loop',id), new RegExp('Matrix_'+id+'\\[1\\]\\[2\\]\\s*\\+=\\s*io_Step'+id));
      assert.match(part('loop',id), new RegExp('io_Result'+id+'\\s*=\\s*Matrix_'+id+'\\[1\\]\\[2\\]'));
      assert.ok(!part('loop',id).includes('Matrix_'+ids.find(other => other !== id)));
    }
    const cpp = [combined('declare'), 'int io_Step_A, io_Step_B, io_Result_A, io_Result_B;', combined('function'),
      'void setup() {',combined('setup'),'}','void loop() {',combined('loop'),'}'].join('\n');
    assert.deepEqual((await cppSyntax(cpp)).problems, []);
    assert.deepEqual([...await topLevelNames(cpp)].filter(name => /^Matrix/.test(name)).sort(), ['Matrix__A','Matrix__B']);
    console.log(`PASS array diagnostics: ${verified} UI/static checks, multidimensional UBI + two-instance C++ grammar and UUID references`);
  } finally { ui.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
