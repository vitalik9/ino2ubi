'use strict';
/* Every sketch in examples/ and tests/*.ino goes through the production pipeline in all four
 * setting combinations. Invariants (not a hand-maintained table of results):
 *   - the pipeline never throws;
 *   - a sketch is either REFUSED with located diagnostics, or exported to a well-formed .ubi whose
 *     isUseItOnce / En input match the settings and whose C++ is syntactically valid;
 *   - En alone only changes acceptance when automatic visibility splitting cannot safely wrap Loop.
 * The --two-instances mode checks one reusable export per source and assembles two copies. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('./lib/load.js');
const U = require('./lib/ubi.js');

async function checkTwoInstances(win, code, result, ubi, file) {
  const ids=['_FIRST','_SECOND'];
  const common=section=>ubi.section(section,'syntax','common');
  const individual=(section,id)=>ubi.section(section,'syntax','instance',id);
  const section=part=>[common(part),...ids.map(id=>individual(part,id))].join('\n');
  const combined=[
    section('declare'),section('function'),
    'void setup() {',section('setup'),'}',
    'void loop() {',section('loop'),'}'
  ].join('\n');
  const grammar=await U.cppSyntax(U.stripArduinoAttributes(combined));
  assert(grammar.ok,file+': C++ for two instances '+JSON.stringify(grammar.problems));
  const decoded=win.ino2ubiRoundtrip.compareProfessional(result.xml,code,result.parsed,false);
  assert.deepStrictEqual([...decoded.errors],[],file+': round trip');

  const names=id=>U.topLevelNames(U.stripArduinoAttributes(['declare','function']
    .map(part=>id?individual(part,id):common(part)).join('\n')));
  const [shared,first,second]=await Promise.all([names(),...ids.map(names)]);
  assert.deepStrictEqual([...first].filter(name=>second.has(name)||shared.has(name)),[],file+': duplicate names');
  assert.deepStrictEqual([...second].filter(name=>shared.has(name)),[],file+': common name in second instance');
  const expectedOrder=Array.from(result.parsed.declaration_order)
    .filter(entry=>entry.kind==='variable' && result.parsed.variables[entry.name].role==='variable')
    .map(entry=>entry.name).filter(name=>!shared.has(name+'_BLOCK_ID'));
  for (const [id,declared] of [[ids[0],first],[ids[1],second]]) {
    const expected=expectedOrder.map(name=>name+'_'+id);
    assert.deepStrictEqual([...declared].filter(name=>expected.includes(name)),expected,file+': global declaration order');
  }
  if (path.basename(file)==='FIX39_TWO_OBJECTS_TEST.ino') {
    for (const id of ids) {
      const text=individual('declare',id);
      const pwm=text.indexOf('pwm_'+id+'(nullptr, 255)');
      assert(pwm>=0 && text.indexOf('master_'+id+'(0, 1, nullptr)')>pwm,file+': object initialization order');
    }
  }
  if (/\binitFlprogSystemTimer\s*\(\s*onHardwareTick\b/.test(code)) {
    assert(result.checks.warnings.some(w=>w.includes('[MULTI-RESOURCE]') && w.includes('initFlprogSystemTimer')),
      file+': missing singleton timer diagnostic');
    for (const id of ids)
      assert(individual('setup',id).includes('initFlprogSystemTimer(onHardwareTick_'+id+')'),file+': callback binding');
  }
}

(async () => {
  const twoInstances=process.argv.includes('--two-instances');
  const win = twoInstances?L.loadWindow([...L.indexScripts(),'roundtrip.js']):L.loadProduction();
  const files = [
    ...fs.readdirSync(path.join(L.root, 'examples')).filter(f => f.endsWith('.ino')).map(f => path.join('examples', f)),
    ...fs.readdirSync(path.join(L.root, 'tests')).filter(f => f.endsWith('.ino')).map(f => path.join('tests', f))
  ];
  let exported = 0, refused = 0;
  for (const file of files) {
    const code = fs.readFileSync(path.join(L.root, file), 'utf8');
    const outcomeByMode = {};
    for (const multi of twoInstances?[true]:[true,false]) for (const en of twoInstances?[false]:[false,true]) {
      const tag = `${file} [multi=${multi}, En=${en}]`;
      let r;
      try { r = L.exportBlock(win, code, { enableInput: en, allowMultiple: multi }); }
      catch (error) {
        if (twoInstances) throw new Error(tag+': '+error.message,{cause:error});
        r = { errors: [error.message] }; // a generator refusal (thrown message) is a refusal too
      }
      if (r.errors.length) {
        refused++;
        const located = win.ino2ubiDiagnostics.enrich(code, { errors: r.errors });
        assert(located.every(d => d.message && typeof d.advice === 'string'), `${tag}: malformed diagnostics`);
      } else {
        exported++;
        const ubi = U.parseUbi(win, r.xml);
        assert.strictEqual(ubi.isUseItOnce, !multi, `${tag}: isUseItOnce`);
        assert.strictEqual(ubi.inputs.some(i => i.name === 'En'), en, `${tag}: En input`);
        assert(win.ino2ubiCompat.inspectGeneratedXml(r.xml).valid, `${tag}: SIXX references`);
        if (twoInstances) await checkTwoInstances(win,code,r,ubi,file);
        else {
          const syntax = await U.cppSyntax(U.translationUnit(ubi));
          assert(syntax.ok, `${tag}: C++ syntax ${JSON.stringify(syntax.problems)}`);
        }
      }
      (outcomeByMode[multi] = outcomeByMode[multi] || {})[en] = r.errors;
    }
    if (!twoInstances) for (const multi of [true, false]) {
      const disabled=outcomeByMode[multi][false], enabled=outcomeByMode[multi][true];
      if (!disabled.length && enabled.length) {
        assert.match(code, /\bvisible\s*:/i, file);
        assert.deepStrictEqual(Array.from(enabled), ['visible: автоматическое разбиение loop недоступно с EN. Используйте явные условные фрагменты.'], file);
      } else assert.strictEqual(Boolean(disabled.length), Boolean(enabled.length), `${file}: En unexpectedly changed acceptance (multi=${multi})`);
    }
  }
  assert(exported > 0 && refused > 0, 'the corpus must contain both accepted and refused sketches');
  win.close();
  if (twoInstances) {
    console.log('PASS '+files.length+' sketches: '+exported+' two-instance assemblies, '+refused+' refused with diagnostics');
    return;
  }
  console.log(`PASS examples: ${files.length} sketches x 4 combinations -> ${exported} exported (valid C++), ${refused} refused with diagnostics`);
})().catch(error => { console.error(error); process.exit(1); });
