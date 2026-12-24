'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const compilers = require('./lib/compilers').syntheticCompilers();
const { loadProduction, exportBlock } = require('./lib/load');
const { parseUbi, translationUnit, cppSyntax } = require('./lib/ubi');
const { openApp } = require('./lib/ui');

const source = `int value = 7;
int seed = 12;
int advance() { return seed; }
int readExternal() { return value; }
class Counter {
private:
  int value = 1;
  int fallback{2};
protected:
  int offset = 0;
public:
  Counter() {}
  explicit Counter(int value) : value(value), fallback{::value} {}
  void advance(int value) { this->value += value; }
  void advanceAgain() { advance(1); }
  void store(int seed) { value = seed; }
  int seedValue() const { return seed; }
  int read() const {
    int saved = value;
    { int value = 4; saved += value; }
    return saved + this->fallback + offset + ::value + readExternal();
  }
};
Counter object(3);
Counter untouched;
using CounterAlias = Counter;
CounterAlias spare{4};
void setup() { object.advance(2); }
void loop() {
  Counter local(5);
  local.advanceAgain();
  object.advanceAgain();
  value = object.read() + local.read() + untouched.read() + spare.read();
}`;
const another = `class Counter {
  int value = 10;
public:
  int read() const { return this->value; }
} object;
int result = 0;
void setup() {}
void loop() { result = object.read(); }`;
const otherTypes = `struct Point { int x=1; };
typedef Point PointAlias;
using OtherPoint = PointAlias;
enum Mode { off=0, on=1 };
enum class Scoped { off=0, on=1 };
OtherPoint point;
Mode mode=off;
Scoped scoped=Scoped::off;
void setup() {}
void loop() { point.x++; mode=Mode::on; scoped=Scoped::on; }`;

async function run() {
  const win = loadProduction();
  try {
    function build(code, multiple) {
      const out = exportBlock(win, code, { allowMultiple: multiple, core: '2.0.17' });
      assert.deepEqual(out.errors, [], out.errors.join('\n'));
      assert.ok(win.ino2ubiCompat.inspectGeneratedXml(out.xml).valid);
      return parseUbi(win, out.xml);
    }
    function reject(code, reason) {
      const sketch = code + '\nvoid setup() {} void loop() {}';
      const parsed = win.parseArduinoCode(sketch);
      const checks = win.ino2ubiCompat.validateConverterInput(sketch, parsed, false, true);
      const buildDirectly = () => win.ino2ubiProfessional.build({
        state: parsed, source: sketch, template: win.ino2ubiProfessionalTemplate, allowMultipleInstances: true,
        setupCode: '', loopCode: ''
      });
      assert.throws(buildDirectly, reason, code + '\n' + checks.errors.join('\n'));
    }
    const single = translationUnit(build(source, false), '_Single');
    const oneObject = translationUnit(build(another, false), '_One');
    const reusable = build(source, true);
    const first = translationUnit(reusable, '_A');
    const second = translationUnit(reusable, '_B');
    const unrelated = translationUnit(build(another, true), '_Other');
    const existing = translationUnit(build(otherTypes, true), '_LegacyTypes');
    assert.match(first, /class Counter__A/);
    assert.match(first, /private:\s*int value = 1;/);
    assert.match(first, /protected:\s*int offset = 0;/);
    assert.match(first, /explicit Counter__A\(int value\) : value\(value\), fallback\{::value__A\}/);
    assert.match(first, /void advance\(int value\) \{ this->value \+= value; \}/);
    assert.match(first, /void advanceAgain\(\) \{ advance\(1\); \}/);
    assert.match(first, /int advance__A\(\)/);
    assert.match(first, /void store\(int seed\) \{ value = seed; \}/);
    assert.match(first, /int seedValue\(\) const \{ return seed__A; \}/);
    assert.match(first, /int value = 4; saved \+= value;/);
    assert.match(first, /offset \+ ::value__A \+ readExternal__A\(\)/);
    assert.match(first, /Counter__A object__A\(3\);/);
    assert.match(first, /Counter__A untouched__A;/);
    assert.match(first, /CounterAlias__A spare__A\{4\};/);
    assert.match(first, /object__A\.advanceAgain\(\)/);
    assert.match(first, /object__A\.read\(\)/);
    assert.match(second, /class Counter__B/);
    assert.match(unrelated, /\} object__Other;/);
    assert.match(existing, /struct Point__LegacyTypes/);
    assert.match(existing, /enum class Scoped__LegacyTypes/);
    assert.match(existing, /typedef Point__LegacyTypes PointAlias__LegacyTypes/);
    assert.match(existing, /using OtherPoint__LegacyTypes = PointAlias__LegacyTypes/);
    for (const [label, cpp] of [
      ['single object', oneObject], ['single block instance', single], ['two instances', first + '\n' + second],
      ['two blocks with equal class names', first + '\n' + unrelated], ['preserved existing types', existing]
    ]) {
      assert.deepEqual((await cppSyntax(cpp)).problems, [], label);
      for (const compiler of compilers) {
        const result = spawnSync(compiler, ['-std=c++11', '-pedantic-errors', '-x', 'c++', '-S', '-o', '-', '-'],
          { input: cpp, encoding: 'utf8' });
        assert.equal(result.status, 0, label + '\n' + (result.error?.message || result.stderr));
        assert.match(result.stdout, /\.text\b/, label);
      }
    }
    const header = 'class Counter { int x=0; public: Counter() {} };';
    for (const code of [
      'class Counter : public Base { int x; };',
      'class Counter final { int x; };',
      'template<class T> class Counter { T x; };',
      'class Counter { class Child {}; };',
      'class Counter { static int x; };',
      'class Counter { virtual int f() { return 0; } };',
      'class Counter { public: Counter() : Counter(1) {} };',
      'class Counter { public: ~Counter() {} };',
      'class Counter { public: int f(); }; int Counter::f() { return 0; }',
      header + ' Counter::Counter() {}',
      header + ' Counter\n :: ~Counter() {}',
      header + ' Counter object[2];',
      header + ' Counter *object;',
      header + ' Counter object(OtherType);'
    ]) reject(code, /CPP-(?:TYPE|STRUCT)-SCOPE|глобальная конструкция/);
    reject('struct Point { int x; }; class Counter { int Point; };', /скрывает пользовательский тип/);
    reject('#define value 1\nclass Counter { int value; };', /CPP-STRUCT-SCOPE/);
    const ui = await openApp();
    try {
      ui.code = source;
      ui.setMultiple(true);
      ui.parse();
      assert.equal(ui.status().error, false, ui.diagnostics());
      const file = ui.generate();
      assert.ok(file, ui.status().text);
      assert.match(translationUnit(parseUbi(ui.win, await ui.readUbi(file)), '_UI'), /class Counter__UI/);
    } finally { ui.close(); }
    console.log('PASS named classes: members, constructors, scope, UUID, existing user types and safety guards' +
      (compilers.length ? ', C++11 compilers: '+compilers.join(', ') : ', SKIP C++11: no compiler found'));
  } finally { win.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
