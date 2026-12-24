'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const compilers = require('./lib/compilers').discover();
const { loadProduction, exportBlock } = require('./lib/load');
const { parseUbi, translationUnit } = require('./lib/ubi');
const { openApp } = require('./lib/ui');

const source = `int value = 7;
struct Network { unsigned int port; };
struct Inner { int original; };
struct Outer {
  struct Inner {
    struct Reading { int value; };
    Reading reading;
    Network network;
  };
  Outer::Inner primary;
  Inner channels[2];
  ::Inner external;
  struct Flags { bool enabled; } flags;
};
struct Defaults {
  Network network = {80U};
  int values[2] = {3, 5};
};
typedef Outer::Inner Channel;
using Config = Outer;
using Reading = Config::Inner::Reading;
Config config = {{{1}, {80}}, {{{2}, {81}}, {{3}, {82}}}, {12}, {true}};
Channel channels[2] = {{{4}, {83}}, {{5}, {84}}};
Outer::Inner spare{{6}, {85}};
Reading measurements[2][2] = {{{7}, {8}}, {{9}, {10}}};
Defaults defaults[2] = {{}, {}};
Inner independent = {11};
void setup() { config.primary.network.port = defaults[0].network.port; }
void loop() {
  Outer::Inner* selected = &channels[0];
  { Outer::Inner* channels = selected; channels->reading.value++; }
  value = channels[1].reading.value + config.channels[0].network.port + spare.reading.value
    + measurements[0][1].value + independent.original;
}`;

const another = `struct Network { int port; };
struct Outer { struct Inner { int value; }; Network network; Inner channels[2]; };
Outer config = {{80}, {{1}, {2}}};
void setup() {}
void loop() { config.channels[0].value++; }`;

async function run() {
  const win = loadProduction();
  try {
    function build(code, allowMultiple) {
      const out = exportBlock(win, code, { allowMultiple, core: '2.0.17' });
      assert.deepEqual(out.errors, [], out.errors.join('\n'));
      assert.ok(win.ino2ubiCompat.inspectGeneratedXml(out.xml).valid);
      return parseUbi(win, out.xml);
    }
    const reusable = build(source, true);
    const first = translationUnit(reusable, '_A');
    const second = translationUnit(reusable, '_B');
    const unrelated = translationUnit(build(another, true), '_Other');
    assert.match(first, /struct Outer__A\s*\{\s*struct Inner\s*\{\s*struct Reading/);
    assert.match(first, /Reading reading;\s*Network__A network;/);
    assert.match(first, /Outer__A::Inner primary;\s*Inner channels\[2\];/);
    assert.match(first, /::Inner__A external;/);
    assert.match(first, /struct Flags \{ bool enabled; \} flags;/);
    assert.match(first, /typedef Outer__A::Inner Channel__A;/);
    assert.match(first, /using Reading__A = Config__A::Inner::Reading;/);
    assert.match(first, /Channel__A channels__A\[2\] = \{\{\{4\}, \{83\}\}, \{\{5\}, \{84\}\}\};/);
    assert.match(first, /Outer__A::Inner spare__A\{\{6\}, \{85\}\};/);
    assert.match(first, /Reading__A measurements__A\[2\]\[2\]/);
    assert.match(first, /Defaults__A defaults__A\[2\] = \{\{\}, \{\}\};/);
    assert.match(first, /Inner__A independent__A = \{11\};/);
    assert.match(first, /Outer__A::Inner\* channels__A = selected__A; channels__A->reading\.value\+\+;/);
    assert.match(first, /value__A = channels__A\[1\]\.reading\.value \+ config__A\.channels\[0\]\.network\.port/);
    assert.match(second, /Channel__B channels__B\[2\]/);
    assert.match(unrelated, /struct Outer__Other/);

    for (const invalid of [
      'struct Item { int value; }; Item items[] = {{1}};',
      'struct Item { int value; }; Item items[1] = {{1}, {2}};',
      'struct Item { int value; }; Item items[2] = {{1},, {2}};',
      'struct Item { int value = 1; }; Item items[1] = {{2}};',
      'struct Item { int value; }; struct Container { Item *item; };',
      'struct Container { Unknown::Item items[2]; };',
      'struct Container { Container self; };',
      'struct Outer { struct Inner { int value; }; }; Outer::Missing items[2];',
      'struct Item { int value; }; using Alias = Item; Alias items[SIZE];'
    ]) {
      const code = invalid + '\nvoid setup() {} void loop() {}';
      const state = win.parseArduinoCode(code);
      assert.ok(win.ino2ubiCompat.validateConverterInput(code, state, false, true).errors.length, invalid);
      assert.throws(() => win.ino2ubiProfessional.build({
        state, source: code, template: win.ino2ubiProfessionalTemplate, allowMultipleInstances: true,
        setupCode: '', loopCode: ''
      }), /CPP-(?:TYPE|STRUCT)-SCOPE|массив|глобальн/i, invalid);
    }

    const profiles = [
      ['2.0.17', compilers.esp32],
      ['3.1.2', compilers.esp8266]
    ];
    const ui = await openApp();
    try {
      for (const [core, compiler] of profiles) {
        const selector = ui.$('coreVersion');
        selector.value = core;
        selector.dispatchEvent(new ui.win.Event('change'));
        ui.code = source;
        ui.setMultiple(false);
        ui.parse();
        assert.equal(selector.value, core);
        assert.equal(ui.status().error, false, ui.diagnostics());
        const file = ui.generate();
        assert.ok(file, ui.status().text);
        const single = translationUnit(parseUbi(ui.win, await ui.readUbi(file)), '_Single');
        assert.match(single, /Outer__Single::Inner spare__Single/);
        if (!compiler) continue;
        for (const [label, cpp] of [
          ['single', single],
          ['two instances', first + '\n' + second],
          ['two blocks with identical type names', first + '\n' + unrelated]
        ]) {
          const result = spawnSync(compiler, ['-std=c++11', '-pedantic-errors', '-x', 'c++', '-S', '-o', '-', '-'],
            { input: cpp, encoding: 'utf8' });
          assert.equal(result.status, 0, core + ' ' + label + '\n' + (result.error?.message || result.stderr));
          assert.match(result.stdout, /\.text\b/);
        }
      }
    } finally { ui.close(); }
    console.log('PASS nested structures, arrays, initialization, aliases, UUID isolation and safety guards' +
      ' (C++11 toolchains: ' + profiles.filter(([,compiler])=>compiler).length + '/2)');
  } finally { win.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
