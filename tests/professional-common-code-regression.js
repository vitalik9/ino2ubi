'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, indexScripts, loadWindow, exportBlock } = require('./lib/load.js');
const { parseUbi, cppSyntax, stableXmlHash, topLevelNames } = require('./lib/ubi.js');

const sketch = `#include <Arduino.h>
#include "Shared.hpp"
#define STEP(x) ((x) + 3)
bool enabled = false; // in
int output = 0; // out
int gain = 2; // par
int counter = 0; // variable
int advance(int value) { return value + gain; }
void setup() { counter = 1; }
void loop() {
  static int ticks = 0;
  if (enabled) counter = advance(counter) + STEP(ticks++);
  output = counter;
}
`;

const type = node => node.getAttribute('sixx.type');
const field = (node, name) => Array.from(node.children).find(el => el.getAttribute('sixx.name') === name);
const byType = (node, name) => Array.from(node.getElementsByTagName('sixx.object')).filter(el => type(el) === name);
const texts = (ubi, scope) => Object.fromEntries(['declare', 'setup', 'loop', 'function']
  .map(name => [name, ubi.section(name, 'syntax', scope)]));

async function main() {
  const win = loadWindow([...indexScripts(), 'roundtrip.js']);
  const template = fs.readFileSync(path.join(root, 'professional-template.xml'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(win.ino2ubiProfessionalTemplate, template);

  // The ordinary INO entry point separates includes and preserves isolation.
  const { errors, xml } = exportBlock(win, sketch, { allowMultiple: true });
  assert.deepEqual(errors, []);
  const defaultUbi = parseUbi(win, xml);
  assert.equal(defaultUbi.section('declare', 'syntax', 'common').trim(),
    '#include <Arduino.h>\n#include "Shared.hpp"');
  assert.match(defaultUbi.section('declare', 'display', 'instance'), /#define STEP_<UID>\(x\) \(\(x\) \+ 3\)/);
  assert.match(defaultUbi.section('loop', 'display', 'instance'), /ticks_<UID>\+\+/);
  assert.equal(defaultUbi.section('setup', 'syntax', 'common'), '');
  assert.equal(byType(defaultUbi.doc, 'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag').length, 0);

  const sharedSketch = sketch.replace('advance(counter) + STEP', 'advance(counter) + sharedOffset() + STEP');
  const options = {
    template, source: sharedSketch, name: 'Shared and individual',
    state: win.parseArduinoCode(sharedSketch),
    setupCode: win.extractFunctionBody(sharedSketch, 'setup'),
    loopCode: win.extractFunctionBody(sharedSketch, 'loop'),
    allowMultipleInstances: true,
    enableInput: true,
    commonCode: {
      declare: 'int sharedSeed = 2;\nint sharedOffset();',
      setup: 'sharedSeed += 1;',
      loop: 'sharedSeed += 4;',
      function: 'int sharedOffset() { return sharedSeed; }',
      symbols: ['sharedSeed', 'sharedOffset']
    }
  };
  const result = win.ino2ubiProfessional.build(options);
  const ubi = parseUbi(win, result.xml);
  const mainBlock = field(ubi.doc.documentElement, 'mainBlock');
  for (const [data, common, mainScope] of [
    [field(mainBlock, 'codeData'), 'True', 'True'],
    [field(ubi.inst, 'commonCodeData'), 'True', 'False'],
    [field(ubi.inst, 'codeData'), 'False', 'False']
  ]) {
    const types = ['UserCodeMultiBlockCodePartsLibrary', 'UserCodeMultiBlockCodePartsInstance'];
    const sections = Array.from(data.children).filter(el => type(el)?.startsWith('UserCodeMultiBlockCodeData'));
    for (const el of [data, ...sections, ...types.flatMap(name => byType(data, name))]) {
      assert.equal(type(field(el, 'isCommon')), common);
      assert.equal(type(field(el, 'isMain')), mainScope);
    }
  }
  const commonData = field(ubi.inst, 'commonCodeData');
  const functionPart = byType(field(commonData, 'functionSection'), 'UserCodeMultiBlockCodePartsInstance')[0];
  assert.equal(field(functionPart, 'position').textContent, 'neitral');
  const includePart = byType(field(field(commonData, 'declareSection'), 'startPart'),
    'UserCodeMultiBlockCodePartsInstance')[0];
  assert.equal(field(includePart, 'position').textContent, 'start');

  const sharedTags = byType(ubi.doc, 'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag');
  const instanceTags = byType(ubi.doc, 'UserCodeMultiBlockUseInCodeUUIDTag');
  assert.equal(sharedTags.length, 7);
  assert.ok(byType(field(ubi.inst, 'codeData'), 'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag').length);
  assert.ok(instanceTags.length > 6);
  assert.equal(byType(commonData, 'UserCodeMultiBlockUseInCodeUUIDTag').length, 0);
  for (const tag of sharedTags) {
    assert.equal(tag.getAttribute('sixx.env'), 'Arduino');
    assert.deepEqual(Array.from(tag.children, node => node.getAttribute('sixx.name')), ['id']);
    assert.equal(type(field(tag, 'id')), 'SmallInteger');
    assert.equal(field(tag.parentElement, 'type').textContent, 'codeTag');
    assert.match(field(tag.parentElement.previousElementSibling, 'value').textContent, /shared(?:Seed|Offset)$/);
  }
  for (const tag of instanceTags) {
    assert.equal(field(tag, 'object').getAttribute('sixx.idref'), ubi.inst.getAttribute('sixx.id'));
  }
  assert.equal(new Set([...sharedTags, ...instanceTags].map(tag => field(tag, 'id').textContent)).size,
    sharedTags.length + instanceTags.length);
  assert.ok(win.ino2ubiCompat.inspectGeneratedXml(result.xml).valid);
  assert.equal(Buffer.from(win.ino2ubiProfessional.utf16le(result.xml)).toString('utf16le'), '\ufeff'+result.xml);
  assert.match(ubi.section('loop', 'display', 'instance'), /if \(<IO:En>\)/);
  const checked = win.ino2ubiRoundtrip.compareProfessional(result.xml, sharedSketch, options.state, true);
  assert.deepEqual([...checked.errors], []);

  // Emulate a compiled sketch with one common copy and two distinct instance UUIDs.
  const common = texts(ubi, 'common');
  const individual = texts(ubi, 'instance');
  const byInstance = id => name => individual[name].replaceAll('_UID', id);
  const a = byInstance('_FIRST'), b = byInstance('_SECOND');
  const code = [
    common.declare, a('declare'), b('declare'), common.function,
    'void setup() {', common.setup, a('setup'), b('setup'), '}',
    'void loop() {', common.loop, a('loop'), b('loop'), '}'
  ].join('\n');
  const syntax = await cppSyntax(code);
  assert.ok(syntax.ok, JSON.stringify(syntax.problems));
  const names = [...await topLevelNames(code)];
  for (const id of ['FIRST', 'SECOND']) {
    assert.ok(names.includes('counter__'+id));
    assert.ok(names.includes('advance__'+id));
    assert.match(code, new RegExp('ticks__'+id+'\\+\\+'));
  }
  assert.equal(names.filter(name => name === 'sharedSeed_BLOCK_ID').length, 1);
  assert.equal((code.match(/int sharedSeed_BLOCK_ID = 2;/g) || []).length, 1);
  assert.equal((code.match(/sharedSeed_BLOCK_ID \+= 4;/g) || []).length, 1);
  assert.equal((code.match(/#include <Arduino\.h>/g) || []).length, 1);
  assert.match(a('loop'), /sharedOffset_BLOCK_ID\(\)/);
  assert.match(b('loop'), /sharedOffset_BLOCK_ID\(\)/);

  const single = parseUbi(win, win.ino2ubiProfessional.build({...options, allowMultipleInstances:false}).xml);
  assert.equal(single.isUseItOnce, true);
  assert.match(single.section('loop', 'display', 'instance'), /static int ticks = 0;/);
  assert.throws(() => win.ino2ubiProfessional.build({...options, commonCode:{setup:'counter++;'}}), /имя экземпляра: counter/);
  assert.throws(() => win.ino2ubiProfessional.build({...options, commonCode:{declare:'int counter;', symbols:['counter']}}), /занятое имя/);
  assert.throws(() => win.ino2ubiProfessional.build({...options, commonCode:{symbols:['missing']}}), /общем объявлении/);

  const automaticSource=[
    '#include <Arduino.h>',
    'typedef int CounterWord;',
    'using Count = CounterWord;',
    'Count count = 0;',
    'bool enabled = false; // in',
    'int output = 0; // out',
    'int gain = 2; // par',
    'const int Seed = 7;',
    'const int Scale = Seed;',
    'const int Branch = 1;',
    'int initialized = Scale;',
    'int readCounter() { return count; }',
    'const int Dynamic = readCounter();',
    'const int ParamValue = gain;',
    'const int ContactValue = enabled;',
    'const int MutableValue = count;',
    'const int ByReference = 3;',
    'const int Dependent = ByReference;',
    'const int Wrapped = 5;',
    'const int MaybeRef = 6;',
    'const int Unused = 9;',
    'int dependentCopy = Dependent;',
    'int earlier() { int Later = 11; return Later; }',
    'const int Later = 12;',
    'int laterCopy = Later;',
    'void setup() { count += static_cast<int>(Scale); }',
    'void loop() {',
    '  static int calls = 0;',
    '  if (Branch) { output = readCounter() + calls++; }',
    '  consume(&ByReference);',
    '  consume(static_cast<int>(Wrapped));',
    '  observe(MaybeRef);',
    '}'
  ].join('\n');
  const automatic=exportBlock(win,automaticSource);
  assert.deepEqual(automatic.errors,[]);
  const autoUbi=parseUbi(win,automatic.xml);
  const autoCommon=texts(autoUbi,'common'), autoIndividual=texts(autoUbi,'instance');
  assert.match(autoCommon.declare,/^#include <Arduino\.h>/);
  assert.match(autoCommon.declare,/typedef int CounterWord_BLOCK_ID;\nusing Count_BLOCK_ID = CounterWord_BLOCK_ID;/);
  assert.match(autoCommon.declare,/const int Seed_BLOCK_ID = 7;\nconst int Scale_BLOCK_ID = Seed_BLOCK_ID;/);
  assert.match(autoCommon.declare,/const int Branch_BLOCK_ID = 1;/);
  assert.equal(autoCommon.setup,'');
  assert.equal(autoCommon.loop,'');
  assert.equal(autoCommon.function,'');
  assert.equal(autoIndividual.function,'');
  assert.match(autoIndividual.declare,/Count_BLOCK_ID count__UID = 0;/);
  assert.match(autoIndividual.declare,/int initialized__UID = Scale_BLOCK_ID;/);
  assert.match(autoIndividual.declare,/const int Dynamic__UID = readCounter__UID\(\);/);
  assert.match(autoIndividual.declare,/const int ParamValue__UID = par_gain;/);
  assert.match(autoIndividual.declare,/const int ContactValue__UID = io_enabled;/);
  assert.match(autoIndividual.declare,/const int MutableValue__UID = count__UID;/);
  assert.match(autoIndividual.declare,/const int Dependent__UID = ByReference__UID;/);
  assert.match(autoIndividual.declare,/const int Unused__UID = 9;/);
  assert.match(autoIndividual.declare,/const int Later__UID = 12;\nint laterCopy__UID = Later__UID;/);
  assert.match(autoIndividual.setup,/count__UID \+= static_cast<int>\(Scale_BLOCK_ID\)/);
  assert.match(autoIndividual.loop,/static int calls__UID = 0;/);
  assert.match(autoIndividual.loop,/consume\(&ByReference__UID\);/);
  assert.match(autoIndividual.loop,/consume\(static_cast<int>\(Wrapped__UID\)\);/);
  assert.match(autoIndividual.loop,/observe\(MaybeRef__UID\);/);
  const autoData=field(autoUbi.inst,'commonCodeData');
  assert.equal(byType(autoData,'UserCodeMultiBlockUseInCodeUUIDTag').length,0);
  assert.ok(byType(autoData,'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag').length>0);
  assert.deepEqual([...win.ino2ubiRoundtrip.compareProfessional(automatic.xml,automaticSource,automatic.parsed,false).errors],[]);
  const copies=['_ONE','_TWO'].map(id=>Object.fromEntries(Object.entries(autoIndividual)
    .map(([section,text])=>[section,text.replaceAll('_UID',id)])));
  const combined=[
    autoCommon.declare,...copies.map(instance=>instance.declare),
    'void setup() {',...copies.map(instance=>instance.setup),'}',
    'void loop() {',...copies.map(instance=>instance.loop),'}'
  ].join('\n');
  const grammar=await cppSyntax(combined);
  assert.ok(grammar.ok,JSON.stringify(grammar.problems));
  const symbols=await topLevelNames(combined);
  for (const id of ['ONE','TWO'])
    for (const name of ['count','initialized','readCounter','Dynamic','ByReference'])
      assert(symbols.has(name+'__'+id),name+id);
  for (const name of ['CounterWord','Count','Seed','Scale','Branch']) {
    assert.equal((autoCommon.declare.match(new RegExp('^(?:typedef int |using |const int )'+name+'_BLOCK_ID\\b','gm'))||[]).length,1);
    assert(!combined.includes(name+'__ONE')&&!combined.includes(name+'__TWO'));
  }

  const automaticOptions={
    template,state:automatic.parsed,source:automaticSource,allowMultipleInstances:true,
    setupCode:win.extractFunctionBody(automaticSource,'setup'),loopCode:win.extractFunctionBody(automaticSource,'loop')
  };
  for (const override of [{autoCommonCode:false},{allowMultipleInstances:false},{commonCode:{declare:'// authored'}}]) {
    const kept=parseUbi(win,win.ino2ubiProfessional.build({...automaticOptions,...override}).xml);
    assert.match(kept.section('declare','syntax','instance'),/const int Scale__UID = Seed__UID;/);
    assert(!kept.section('declare','syntax','common').includes('Scale'));
  }
  const hierarchy=win.ino2ubiProfessional.build({
    template,blocks:['One','Two'].map(name=>({...automaticOptions,name}))
  });
  const hierarchyDoc=parseUbi(win,hierarchy.xml).doc;
  assert.equal(byType(hierarchyDoc,'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag').length,0);
  const macroSource=automaticSource.replace('#include <Arduino.h>','#include <Arduino.h>\n#define OPEN (');
  const unknownMacro=exportBlock(win,macroSource);
  assert.deepEqual(unknownMacro.errors,[]);
  const macroUbi=parseUbi(win,unknownMacro.xml);
  assert.match(macroUbi.section('declare','syntax','instance'),/const int Scale__UID = Seed__UID;/);
  assert(!macroUbi.section('declare','syntax','common').includes('Scale'));

  const fragmentSketch=`bool EnableExtra = true; // par
const int Base = 7;
const int FragmentOnly = 8;
const int Addressed = 9;
const int Copy = Addressed;
int counter = Base;
int perInstance = Copy;
int Out = 0; // out
void setup() {}
void loop() { Out = counter + perInstance; }
`;
  const fragmentOptions={template,source:fragmentSketch,name:'stage14_3_common',allowMultipleInstances:true,
    state:win.parseArduinoCode(fragmentSketch),setupCode:'',loopCode:win.extractFunctionBody(fragmentSketch,'loop'),
    conditions:[{name:'Extra enabled',parts:[{parameter:'EnableExtra',value:true}]}],codeParts:[
      {name:'Read shared values',section:'loop',position:'insert',condition:'Extra enabled',conditionType:'true',
        source:'counter = static_cast<int>(Base); perInstance = static_cast<int>(FragmentOnly);'},
      {name:'Use instance address',section:'loop',position:'insert',condition:'Extra enabled',conditionType:'false',
        source:'const int *sample = &Addressed; counter += *sample;'}
    ]};
  const fragmentResult=win.ino2ubiProfessional.build(fragmentOptions);
  const withFragments=parseUbi(win,fragmentResult.xml);
  const sharedWithFragments=withFragments.section('declare','syntax','common');
  const individualWithFragments=texts(withFragments,'instance');
  for (const name of ['Base','FragmentOnly']) assert.match(sharedWithFragments,new RegExp(`const int ${name}_BLOCK_ID`));
  assert.doesNotMatch(sharedWithFragments,/Addressed|Copy/);
  assert.match(individualWithFragments.declare,/const int Addressed__UID = 9;\s*const int Copy__UID = Addressed__UID;/);
  assert.match(individualWithFragments.loop,/static_cast<int>\(Base_BLOCK_ID\).*static_cast<int>\(FragmentOnly_BLOCK_ID\)/);
  assert.match(individualWithFragments.loop,/&Addressed__UID/);
  const {loop:fragmentLoop}=win.ino2ubiProfessional.inspectCodeLayout(fragmentResult.xml).instance;
  assert.deepEqual(Array.from(fragmentLoop.filter(part=>part.conditionType!=='none'),part=>[part.name,part.conditionType,part.condition]),[
    ['Read shared values','true','Extra enabled'],['Use instance address','false','Extra enabled']
  ]);
  assert.ok(fragmentResult.warnings.some(w=>w.includes('Addressed')&&w.includes('Use instance address')));
  assert.ok(fragmentResult.warnings.some(w=>w.includes('Copy')&&w.includes('Addressed')));
  const separate=['_FIRST','_SECOND'].map(id=>Object.fromEntries(Object.entries(individualWithFragments)
    .map(([section,text])=>[section,text.replaceAll('_UID',id).replaceAll('io_Out','io_Out'+id)])));
  const linked=[sharedWithFragments,'int io_Out_FIRST, io_Out_SECOND;',...separate.map(instance=>instance.declare),
    'void loop() {',...separate.map(instance=>instance.loop),'}'].join('\n');
  assert.deepEqual((await cppSyntax(linked)).problems,[]);
  const linkedNames=await topLevelNames(linked);
  for (const name of ['Base_BLOCK_ID','FragmentOnly_BLOCK_ID','Addressed__FIRST','Addressed__SECOND','counter__FIRST','counter__SECOND'])
    assert.ok(linkedNames.has(name),name);

  const singleWithFragments=win.ino2ubiProfessional.build({...fragmentOptions,allowMultipleInstances:false});
  assert.doesNotMatch(parseUbi(win,singleWithFragments.xml).section('declare','syntax','common'),/Base|FragmentOnly/);
  const packaged=win.ino2ubiProfessional.build({template,blocks:['First','Second'].map(name=>({...fragmentOptions,name}))});
  assert.equal(byType(parseUbi(win,packaged.xml).doc,'UserCodeMultiBlockUseInCodeMultiBlockUUIDTag').length,0);
  assert.ok(packaged.warnings.some(w=>w.includes('области общих имён каждого блока')));
  const early=win.ino2ubiProfessional.build({...fragmentOptions,codeParts:[...fragmentOptions.codeParts,
    {name:'Before declaration',section:'declare',position:'start',source:'int early = static_cast<int>(Base);'}]});
  assert.doesNotMatch(parseUbi(win,early.xml).section('declare','syntax','common'),/Base/);
  assert.ok(early.warnings.some(w=>w.includes('Before declaration')&&w.includes('до исходного объявления')));
  const directive=win.ino2ubiProfessional.build({...fragmentOptions,codeParts:[...fragmentOptions.codeParts,
    {name:'Preprocessor',section:'declare',position:'start',source:'#define PROBE_MACRO 1'}]});
  assert.doesNotMatch(parseUbi(win,directive.xml).section('declare','syntax','common'),/Base|FragmentOnly/);
  assert.ok(directive.warnings.some(w=>w.includes('Preprocessor')&&w.includes('препроцессора')));
  const commonFragment={name:'Shared setup read',scope:'common',section:'setup',position:'start',
    condition:'Extra enabled',conditionType:'true',source:'int sample = static_cast<int>(Base);'};
  const scopedOptions={...fragmentOptions,codeParts:[...fragmentOptions.codeParts,commonFragment]};
  assert.throws(()=>win.ino2ubiProfessional.build(scopedOptions),/условие недоступно фрагменту/);
  const sharedState={...fragmentOptions.state,variables:{...fragmentOptions.state.variables,
    EnableExtra:{...fragmentOptions.state.variables.EnableExtra,scope:'common'}}};
  const scopedResult=win.ino2ubiProfessional.build({...scopedOptions,state:sharedState,
    conditions:fragmentOptions.conditions.map(condition=>({...condition,scope:'common'}))});
  assert.match(parseUbi(win,scopedResult.xml).section('setup','syntax','common'),/static_cast<int>\(Base_BLOCK_ID\)/);

  const fixture=path.join(root,'examples','stage14_3_common.ubi');
  if (process.argv.includes('--write-probe'))
    fs.writeFileSync(fixture,win.ino2ubiProfessional.utf16le(fragmentResult.xml.replace(/\r?\n/g,'\r\n')),{flag:'wx'});
  const bytes=fs.readFileSync(fixture);
  assert.deepEqual([...bytes.subarray(0,2)],[255,254]);
  assert.equal(stableXmlHash(win,bytes.subarray(2).toString('utf16le')),stableXmlHash(win,fragmentResult.xml));
  win.close();
  console.log('PASS Professional common code, conditional fragments, safe fallback and two independent instances');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
