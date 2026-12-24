'use strict';
// Only literal-initialized const char* arrays are newly supported.
// Synthetic fixtures; no dependency on external sketches or FLProg.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const compilers = require('./lib/compilers').syntheticCompilers();
const { loadProduction, exportBlock, runChecks } = require('./lib/load');
const { parseUbi, translationUnit } = require('./lib/ubi');
const { openApp } = require('./lib/ui');

const source = `const char* menuItems[] = {"Время", "Дата, полив", "a" "b", "{menuItems}", "a\\\"b",};
const char * const labels[3] = {"first", "second"};
static const char* staticMenu[] = {"s"};
int selected = 0;
char readItem(int index) { return menuItems[index][0]; }
int localName() { const char* menuItems[] = {"local"}; return menuItems[0][0]; }
void setup() { menuItems[0] = "changed"; }
void loop() { selected = readItem(0) + labels[0][0] + staticMenu[0][0] + localName(); }`;
const other = `const char* menuItems[2] = {"other", "second"};
static const char* staticMenu[] = {"other static"};
void setup() {} void loop() { menuItems[1] = staticMenu[0]; }`;
const wrap = decl => decl+'\nvoid setup() {} void loop() {}';

async function run() {
  const win = loadProduction();
  let compiled = 0;
  try {
    function build(code, multiple) {
      const out = exportBlock(win, code, { allowMultiple: multiple, core:'2.0.17' });
      assert.deepEqual(out.errors, [], out.errors.join('\n'));
      assert.ok(win.ino2ubiCompat.inspectGeneratedXml(out.xml).valid);
      return parseUbi(win, out.xml);
    }
    const state=win.parseArduinoCode(source);
    assert.equal(state.static_declarations.length,3);
    assert.ok(!Object.hasOwn(state.variables,'menuItems'));
    assert.ok(!Object.hasOwn(state.variables,'labels'));
    const reusable=build(source,true);
    assert.equal(reusable.isUseItOnce,false);
    assert.match(reusable.section('declare','display','instance'), /const char\* menuItems_<UID>\[\]/);
    assert.doesNotMatch(reusable.section('declare','display','common'), /menuItems/);
    const first=translationUnit(reusable,'_A'), second=translationUnit(reusable,'_B');
    const unrelated=translationUnit(build(other,true),'_Other');
    const single=translationUnit(build(source,false),'_Single');
    const singleOther=translationUnit(build(other,false),'_SingleOther');
    for (const [cpp,id] of [[first,'A'],[second,'B'],[single,'Single']]) {
      assert.ok(cpp.includes(`const char* menuItems__${id}[] = {"Время", "Дата, полив", "a" "b", "{menuItems}", "a\\\"b",};`),cpp);
      assert.ok(cpp.includes(`const char * const labels__${id}[3] = {"first", "second"};`),cpp);
      assert.ok(cpp.includes(`static const char* staticMenu__${id}[] = {"s"};`),cpp);
      assert.ok(cpp.includes(`menuItems__${id}[0] = "changed";`),cpp);
      assert.ok(cpp.includes(`return menuItems__${id}[index`),cpp);
      assert.ok(cpp.includes(`labels__${id}[0][0]`),cpp);
      assert.match(cpp,/const char\* menuItems(?:__\w+)?\[\] = \{"local"\};\s*return menuItems(?:__\w+)?\[0\]\[0\];/);
    }
    assert.doesNotMatch(first,/__B\b/);
    assert.doesNotMatch(second,/__A\b/);
    assert.ok(unrelated.includes('menuItems__Other[2]'));
    for (const compiler of compilers) for (const [label,cpp] of [
      ['one',single],['two instances',first+'\n'+second],
      ['two different blocks',first+'\n'+unrelated],
      ['two single-use blocks',single+'\n'+singleOther],
      ['instance independence expressions',first+'\n'+second+`\nint main(){ __setup_A(); return menuItems__A[0][0]=='c' && menuItems__B[0][0]!='c' && localName__A()=='l' && localName__B()=='l' ? 0:1; }`]
    ]) {
      const result=spawnSync(compiler,['-std=c++11','-pedantic-errors','-x','c++','-fsyntax-only','-'],{input:cpp,encoding:'utf8'});
      assert.equal(result.status,0,label+'\n'+(result.error?.message||result.stderr)+'\n'+cpp);
      compiled++;
    }
    for (const decl of [
      'int* p[2];', 'const char* p = "a";', 'char* p[] = {"a"};',
      'const char** p[2];', 'const char* p[] = {nullptr};',
      '#define TEXT "a"\nconst char* p[] = {TEXT};',
      'const char* p[1] = {"a", "b"};', 'const char* p[0] = {"a"};',
      'const char* p[01] = {"a"};', 'const char* p[] = {};',
      'const char* p[2][1] = {{"a"},{"b"}};',
      'const char* p[] = {"a",, "b"};', 'const char* p[] = {L"a"};',
      'const char* p[] = {"a"}, *other = "b";',
      'const char* safe[] = {"a"}; int* p[2];'
    ]) for (const multi of [false,true]) {
      const code=wrap(decl);
      assert.ok(runChecks(win,code,win.parseArduinoCode(code),false,multi).errors.length,decl);
    }
    const stale=win.parseArduinoCode(source);
    stale.extra_declarations.push(stale.static_declarations.shift());
    assert.ok(runChecks(win,source,stale,false,true).errors.some(e=>/старого парсера/.test(e)));
    assert.throws(()=>win.ino2ubiProfessional.build({state:stale, source,
      template:win.ino2ubiProfessionalTemplate, allowMultipleInstances:true}), /старого парсера/);
    for (const decl of ['const char* menuItems[] = {"a"};\nint menuItems=1;',
      'const char* menuItems[] = {"a"};\nconst char* menuItems[2] = {"b"};',
      'static const char* menuItems[] = {"a"};\nconst char* menuItems[2] = {"b"};']) {
      const code=wrap(decl);
      assert.ok(runChecks(win,code,win.parseArduinoCode(code),false,true).errors.some(e=>/Конфликт имени массива/.test(e)),decl);
    }
    const ui=await openApp();
    try {
      for (const core of ['2.0.17','3.1.2']) {
        ui.$('coreVersion').value=core;
        ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
        ui.code=source; ui.setMultiple(true); ui.parse();
        const file=ui.generate();
        assert.ok(file,core+' '+ui.diagnostics()+' '+ui.status().text);
        const ubi=parseUbi(ui.win,await ui.readUbi(file));
        assert.match(ubi.sections('display').declare,/const char\* menuItems_<UID>\[\]/);
      }
    } finally { ui.close(); }
    console.log('PASS literal string-pointer arrays, bounds, qualifiers, UI, UUID isolation, stale state and negative guards (C++11 compiler/unit checks: '+compiled+' units)');
  } finally { win.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
