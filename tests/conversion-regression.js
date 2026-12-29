'use strict';
/* Conversion-safety regression: every scenario runs through the PRODUCTION bundle (index.html script
 * order) in jsdom, the same validation the UI performs, followed by the real Code Professional export,
 * an XML integrity check and a C++ grammar check of the generated code.
 * Run: node tests/conversion-regression.js */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const L = require('./lib/load.js');
const U = require('./lib/ubi.js');

(async () => {
  const win = L.loadWindow([...L.indexScripts(), 'roundtrip.js']);
  let checked = 0;
  const core = process.env.ESP32_CORE || win.ino2ubiEsp32.target.core;
  const exportBlock = (src, options) => L.exportBlock(win, src, { core, ...options });
  const check = (src, multi = true) => {
    const parsed = win.parseArduinoCode(src);
    return { parsed, ...L.runChecks(win, src, parsed, false, multi, core) };
  };
  function expectError(src, id, multi = true) {
    const r = check(src, multi);
    assert(r.errors.some(m => m.includes('[' + id + ']')), `Missing ${id}:\n${r.errors.join('\n')}`);
    const diag = win.ino2ubiDiagnostics.enrich(src, { errors: r.errors });
    assert(diag.some(d => d.message.includes('[' + id + ']') && d.line != null && d.snippet != null), `Source line missing for ${id}`);
    checked++;
  }
  async function good(src, opts = {}) {
    const r = exportBlock(src, opts);
    assert.deepStrictEqual(r.errors, [], `Unexpected errors: ${r.errors.join('\n')}`);
    assert(win.ino2ubiCompat.inspectGeneratedXml(r.xml).valid, 'SIXX references');
    const ubi = U.parseUbi(win, r.xml);
    const syntax = await U.cppSyntax(U.translationUnit(ubi));
    assert(syntax.ok, 'Generated C++ is not syntactically valid: ' + JSON.stringify(syntax.problems));
    checked += 3;
    return { ...r, ubi, sections: ubi.sections('display') };
  }
  const base = '/* Basic */\nbool inReady = false; // in\nbool outReady = false; // out\nvoid setup() {}\nvoid loop() { outReady = inReady; }';
  const withGlobal = text => base.replace('void setup()', text + '\nvoid setup()');
  const withLoop = text => base.replace('void loop() { outReady = inReady; }', text);

  await good(base);
  await good(base.replace('/* Basic */', '/* Documentation: \n #ifdef OFF \n #endif \n */'));

  // --- Conditional compilation (#ifdef) -------------------------------------------------------
  // Outside functions the generator would keep both branches and lose the condition: blocked, with a line.
  expectError(withGlobal('#ifdef ESP32'), 'CPP-CONDITION');
  expectError(withGlobal('#if defined(ESP32)\n#endif'), 'CPP-CONDITION');
  expectError(withGlobal('#ifndef FOO\n#define FOO\n#endif'), 'CPP-CONDITION');
  expectError(withGlobal('#ifdef ESP32'), 'CPP-CONDITION', false); // the block is wrong in both modes
  // Inside a function body the directives are copied verbatim (A-05): accepted with a review warning.
  {
    const src = withLoop('void loop() {\n#ifdef ESP32\n  outReady = inReady;\n#else\n  outReady = false;\n#endif\n}');
    const r = await good(src);
    assert(r.checks.warnings.some(w => w.includes('Условная компиляция')), 'in-function conditional must warn');
    assert(/#ifdef ESP32[\s\S]*#else[\s\S]*#endif/.test(r.sections.loop), 'directives must reach the generated loop verbatim:\n' + r.sections.loop);
    checked += 2;
  }

  // --- Macros, defaults, function pointers, unnamed parameters (relaxed for Professional) -------
  expectError(withGlobal('#define BROKEN 1 + \\\n  2'), 'CPP-MULTILINE');
  {
    const r = await good(withGlobal('#define ADD(x) ((x)+1)'));
    assert(r.sections.declare.includes('#define ADD_<UID>(x) ((x)+1)'), r.sections.declare);
    assert(r.checks.warnings.some(w => w.includes('Функциональный макрос')));
    const d = await good(withGlobal('int add(int a, int b=2) { return a+b; }')); // A-01: default stays only in the prototype
    assert(d.sections.declare.includes('int add_<UID>(int a, int b=2);'), d.sections.declare);
    assert(d.sections.declare.includes('int add_<UID>(int a, int b) {'), d.sections.declare);
    assert(d.checks.warnings.some(w => w.includes('параметры по умолчанию')));
    const f = await good(withGlobal('int apply(void (*fn)(int)) { return 0; }'));
    assert(f.checks.warnings.some(w => w.includes('требующие ручной проверки')));
    const u = await good(withGlobal('int compute(int) { return 1; }'));
    assert(u.sections.declare.includes('int compute_<UID>(int)'), u.sections.declare);
    checked += 7;
  }

  // --- Preprocessor order, literal replacement text and macro instance isolation ---
  {
    const source=[
      '# include <Arduino.h>', '/* #define HIDDEN wrong */', 'int seed = 3;',
      '# define URL "https://example.test/path//info"', '#define APPLY(seed) ((seed)+1)',
      '#define WRAP(value) APPLY(value)', '#define ENABLE true', 'int initialized = WRAP(seed);',
      'void setup() {}', 'void loop() {', '#if defined(ENABLE)',
      '  initialized = WRAP(initialized);', '#endif', '  consume(URL);', '}'
    ].join('\n');
    const result=await good(source);
    const {declare,loop}=result.sections;
    assert.deepEqual(Array.from(result.parsed.defines,d=>d.name),['URL','APPLY','WRAP','ENABLE']);
    assert.match(declare,/# define URL_<UID> "https:\/\/example\.test\/path\/\/info"/);
    assert(declare.indexOf('seed_<UID> = 3')<declare.indexOf('# define URL_<UID>'));
    assert.match(declare,/#define APPLY_<UID>\(seed\) \(\(seed\)\+1\)/);
    assert.match(declare,/#define WRAP_<UID>\(value\) APPLY_<UID>\(value\)/);
    assert.match(declare,/initialized_<UID> = WRAP_<UID>\(seed_<UID>\)/);
    assert.match(loop,/#if defined\(ENABLE_<UID>\)[\s\S]*WRAP_<UID>\(initialized_<UID>\)/);
    assert.match(loop,/consume\(URL_<UID>\);/);
    const cpp=U.translationUnit(result.ubi,'_Left')+U.translationUnit(result.ubi,'_Right');
    assert((await U.cppSyntax(cpp)).ok);
    assert(cpp.includes('#define APPLY__Left(seed)') && cpp.includes('#define APPLY__Right(seed)'));
    assert.deepEqual([...win.ino2ubiRoundtrip.compareProfessional(result.xml,source,result.parsed,false).errors],[]);
    const oldState=win.parseArduinoCode(source);
    oldState.defines.find(d=>d.name==='URL').raw='# define URL "https:';
    const edited=oldState.defines.find(d=>d.name==='APPLY');
    delete edited.raw;
    edited.value='(seed) ((seed)+2)';
    const migrated=await good(source,{state:oldState});
    assert.match(migrated.sections.declare,/# define URL_<UID> "https:\/\/example\.test\/path\/\/info"/);
    assert.match(migrated.sections.declare,/#define APPLY_<UID>\(seed\) \(\(seed\)\+2\)/);
    edited.value='(seed) #seed';
    assert.throws(()=>exportBlock(source,{state:oldState}),/CPP-MACRO-TOKENS.*APPLY/);
    expectError('#define API_CONFIG true\n#include "mode.hpp"\n'+base,'CPP-INCLUDE-ORDER');
    expectError(withLoop('void loop() {\n#define LATER true\n}'),'CPP-MACRO-SCOPE');
    expectError(withGlobal('bool early = LATE;\n#define LATE true'),'CPP-MACRO-ORDER');
    expectError(withGlobal('#define TEXT(x) #x'),'CPP-MACRO-TOKENS');
    expectError(withGlobal('bool enabled = true;\n#define ENABLED enabled'),'CPP-MACRO-BINDING');
    expectError('#define INNER (counter + 1)\n#define OUTER INNER\n'+
      withLoop('void loop() { int counter = 1; consume(OUTER); }'),'CPP-MACRO-BINDING');
    expectError(withGlobal('#define DECLARE(Type, name) Type name'),'CPP-MACRO-TOKENS');
    expectError(withGlobal('#pragma pack(1)'),'CPP-DIRECTIVE');
    expectError(withLoop('void loop() {\n#if defined(FLAG)\n#endif\n}').replace('void setup()','#define FLAG true // par\nvoid setup()'),
      'CPP-PARAM-MACRO');
  }

  if (process.argv.includes('--macros-only')) {
    win.close();
    console.log('PASS targeted preprocessor and macro checks: '+checked);
    return;
  }

  // --- C++ aliases, template arguments and overload visibility ---
  {
    const source=[
      'typedef int Count;', 'using Pair = std::pair<Count, Count>;', 'Count counter = 3;',
      'Pair record{counter, 5};', 'Pair::first_type select(Count);', 'int before = select(counter);',
      'Pair::first_type select(Count value) { return value; }',
      'double select(double value) { return value + 0.5; }',
      'bool same = std::is_same_v<Count, int>, another = same;',
      'int fromPair(const std::pair<Count, Count>& value, int add = 1) { return value.first + add; }',
      'void setup() { counter = fromPair(record); }', 'void loop() { consume(select(1.0)); }'
    ].join('\n');
    const result=await good(source);
    const {declare,setup,loop}=result.sections;
    assert.equal(result.parsed.functions.fromPair.parsed_params.length,2);
    assert.match(declare,/typedef int Count_<UID>;/);
    assert.match(declare,/using Pair_<UID> = std::pair<Count_<UID>, Count_<UID>>;/);
    assert.match(declare,/Pair_<UID>::first_type select_<UID>\(Count_<UID>\);/);
    assert.match(declare,/fromPair_<UID>\(const std::pair<Count_<UID>, Count_<UID>>& value, int add = 1\);/);
    assert.match(declare,/bool same_<UID> = std::is_same_v<Count_<UID>, int>;/);
    assert.match(declare,/bool another_<UID> = same_<UID>;/);
    assert(declare.indexOf('int before_<UID> = select_<UID>')<declare.indexOf('double select_<UID>'));
    assert.match(setup,/counter_<UID> = fromPair_<UID>\(record_<UID>\)/);
    assert.match(loop,/select_<UID>\(1.0\)/);
    assert((await U.cppSyntax(U.translationUnit(result.ubi,'_A')+U.translationUnit(result.ubi,'_B'))).ok);
    const plainAlias=await good(withGlobal('using Count = int;\nCount scratch;'));
    assert.match(plainAlias.ubi.section('declare','display','common'),/using Count<MULTIBLOCK_UID> = int;/);
    assert.match(plainAlias.ubi.section('declare','display','instance'),/Count<MULTIBLOCK_UID> scratch_<UID>;/);
    expectError(withGlobal('typedef int Count;\nint pick(Count n) { return n; }\nint pick(const int n) { return n; }'),'NAME-COLLISION');
    expectError(withGlobal('using namespace std;'),'CPP-TYPE-SCOPE');
    expectError(withGlobal('template <typename T> T identity(T value) { return value; }'),'CPP-TYPE-SCOPE');
    expectError(withGlobal('auto identity(int value) -> int { return value; }'),'CPP-SIGNATURE');
    expectError(withGlobal('typedef int A, B;'),'CPP-TYPE-ALIAS');
    assert.throws(()=>exportBlock(withGlobal('int v = pick(1);\nint pick(int x) { return x; }\nlong pick(long x) { return x; }')),
      /CPP-OVERLOAD.*pick/);
    assert.throws(()=>exportBlock(withGlobal('int v = pick();\nconst int seed = 1;\nint pick(int x = seed) { return x; }')),
      /CPP-INIT-ORDER.*pick.*seed/);
    const mqtt=await good(withGlobal('Client transport(1);\nPubSubClient mqtt(transport);\nint initial = mqtt.state();'));
    assert.match(mqtt.sections.declare,/PubSubClient mqtt_<UID>\(transport_<UID>\);/);
    assert(!mqtt.sections.setup.includes('.setClient('));
  }

  // --- Name collisions and reserved names -----------------------------------------------------
  expectError(withGlobal('int inReady(int a) { return a; }'), 'NAME-COLLISION');
  expectError(withGlobal('#define outReady value'), 'NAME-COLLISION');
  expectError(withGlobal('bool __ino2ubi_string_inReady = false; // variable'), 'NAME-RESERVED');

  // --- Initialisation inside loop() -----------------------------------------------------------
  expectError(withLoop('void loop() { BLEDevice::init(""); outReady = inReady; }'), 'INIT-LOOP');
  expectError(withLoop('void loop() { esp_now_init(); outReady = inReady; }'), 'INIT-LOOP');
  // A one-shot initialisation guarded by a state flag is legitimate.
  await good(withGlobal('bool started=false; // variable').replace('void loop() { outReady = inReady; }', 'void loop() { if (!started) { esp_now_init(); started=true; } outReady=inReady; }'), { allowMultiple: false });

  // --- Callbacks touching FLProg contacts -----------------------------------------------------
  expectError(withGlobal('void onReceived(const uint8_t* mac, const uint8_t* data, int len) { outReady = true; }').replace('void setup() {}', 'void setup() { esp_now_register_recv_cb(onReceived); }'), 'CALLBACK-SCOPE');
  expectError(withGlobal('void onWifi(WiFiEvent_t e) { if (inReady) {} }').replace('void setup() {}', 'void setup() { WiFi.onEvent(onWifi); }'), 'CALLBACK-SCOPE');
  const espNowEvent = '/* Event */\nbool outReady = false; // out\nbool eventSeen = false; // variable\nvoid recv(const esp_now_recv_info_t* info, const uint8_t* buf, int len) { eventSeen = true; } /* Core 3.3.11 signature */\nvoid setup() { esp_now_register_recv_cb(recv); }\nvoid loop() { outReady = eventSeen; }';
  const incompatibleEvent = exportBlock(espNowEvent, { allowMultiple: false, core: '2.0.17' });
  assert(incompatibleEvent.errors.some(error => /esp_now_recv_info_t.*2\.0\.17/.test(error)));
  checked++;
  await good(espNowEvent, { allowMultiple: false, core: '3.3.11' });

  expectError(withGlobal('\x01'), 'XML-CHAR');

  // --- Declaration order (H3): dependent initialisers keep their source order ------------------
  {
    const r = await good(withGlobal('int threshold=2; // variable\nstatic int twice = threshold * 2; // variable'), { allowMultiple: false });
    const decl = r.sections.declare;
    assert(decl.indexOf('threshold_<UID> = 2') >= 0 && decl.indexOf('threshold_<UID> = 2') < decl.indexOf('static int twice'), decl);
    const a = await good(withGlobal('int threshold=2; // variable\nint table[2] = {threshold, 3}; // variable'), { allowMultiple: false });
    assert(a.sections.declare.indexOf('threshold_<UID> = 2') < a.sections.declare.indexOf('int table_<UID>[2]'), a.sections.declare);
    checked += 2;
    // Simple static globals are now UUID-isolated in multi mode.
    assert(!check(withGlobal('int threshold=2; // variable\nstatic int twice = threshold * 2; // variable'), true).errors.some(m => m.includes('Глобальная static')));
    // Primitive arrays are isolated per instance now: no error, and the initializer keeps its source order.
    assert(!check(withGlobal('int threshold=2; // variable\nint table[2] = {threshold, 3}; // variable'), true).errors.some(m => m.includes('Глобальный массив')));
    const multiArr = await good(withGlobal('int threshold=2; // variable\nint table[2] = {threshold, 3}; // variable'), { allowMultiple: true });
    assert(multiArr.sections.declare.includes('int table_<UID>[2] = {threshold_<UID>, 3};'), multiArr.sections.declare);
    checked += 3;
  }

  // Declarations and helpers keep their source order across Arduino entry points.
  {
    const source=`int seed = 2;
int lateHelper(int arg = 3) noexcept;
int earlyHelper(int seed) { return seed + 1; }
const int size{earlyHelper(seed)};
void setup() { seed += earlyHelper(size); }
static int persistent{size};
int initialized = lateHelper();
void loop() { persistent += initialized; }
int lateHelper(int arg) noexcept { return arg + persistent; }
const int tail = lateHelper(1);
`;
    const result=await good(source);
    const {declare,setup,loop,function:functionSection}=result.sections;
    assert.deepStrictEqual(Object.keys(result.parsed.variables),['seed','initialized','tail']);
    assert.strictEqual(result.parsed.functions.lateHelper.suffix,' noexcept');
    const ordered=[
      'int seed_<UID> = 2;', 'int lateHelper_<UID>(int arg = 3) noexcept;',
      'int earlyHelper_<UID>(int seed) {', 'const int size_<UID>{earlyHelper_<UID>(seed_<UID>)};',
      'static int persistent_<UID>{size_<UID>};', 'int initialized_<UID> = lateHelper_<UID>();',
      'int lateHelper_<UID>(int arg) noexcept {', 'const int tail_<UID> = lateHelper_<UID>(1);'
    ];
    let previous=-1;
    for (const text of ordered) {
      const position=declare.indexOf(text);
      assert(position>previous, `Incorrect order for ${text}:\n${declare}`);
      previous=position;
    }
    assert.match(declare,/return seed \+ 1;/);
    assert.match(declare,/return arg \+ persistent_<UID>;/);
    assert.match(setup,/seed_<UID> \+= earlyHelper_<UID>\(size_<UID>\)/);
    assert.match(loop,/persistent_<UID> \+= initialized_<UID>/);
    assert.equal(functionSection,'');
    const cpp=U.translationUnit(result.ubi,'_First')+U.translationUnit(result.ubi,'_Second');
    assert((await U.cppSyntax(cpp)).ok);
    const names=await U.topLevelNames(cpp);
    for (const suffix of ['_First','_Second'])
      for (const name of ['seed','persistent','earlyHelper','lateHelper','size','tail'])
        assert(names.has(name+'_'+suffix), name+suffix);
  }
  {
    const source=`int selected = fetch();
void setup() {}
void loop() {}
constexpr int fallback() { return 5; }
int fetch() { return fallback(); }
int useTag(const char* text = "left{right}") { return text[0]; }
`;
    const {sections}=await good(source);
    assert(sections.declare.indexOf('int fetch_<UID>();')<
      sections.declare.indexOf('int selected_<UID> = fetch_<UID>();'));
    assert.match(sections.declare,/const char\* text = "left\{right\}"/);
    const early=source.replace('constexpr int fallback() { return 5; }\nint fetch() { return fallback(); }',
      'int fetch() { return fallback(); }\nconstexpr int fallback() { return 5; }');
    const forward=await good(early);
    assert(forward.sections.declare.indexOf('constexpr int fallback_<UID>();')<
      forward.sections.declare.indexOf('int fetch_<UID>() {'));
  }
  {
    const source=`int option = 12; // par
int helper(int option) { return option; }
int status = 0;
void setup() { status = helper(option); }
void loop() {}
`;
    const {sections}=await good(source);
    assert.match(sections.declare,/int helper_<UID>\(int option\) \{\s*return option;/);
    assert(!sections.declare.includes('<PAR:option>'));
    assert.match(sections.setup,/<PAR:option>/);
    for (const allowMultiple of [false,true]) {
      const shadow=source.replace('void loop() {}','void loop() { int option = 2; status = option; }');
      const {sections:local}=await good(shadow,{allowMultiple});
      const option=allowMultiple?'option_<UID>':'option';
      assert(local.loop.includes('int '+option+' = 2;'));
      assert(local.loop.includes('status_<UID> = '+option+';'));
      assert(!local.loop.includes('<PAR:option>'));
    }
    assert.equal(win.extractFunctionBody('struct Fake { void setup() { wrong(); } };\n'+source,'setup'),
      'status = helper(option);');
  }

  {
    const source=`int option = 12; // par
int count = 1;
int output = 0; // out
int samples[2] = {1,2};
int readCount(int count) { return count + ::count; }
int selected = [](int count) { return count + ::count; }(2);
int localRead() { int lateRead = 2; return lateRead; }
int lateRead() { return count; }
void setup() {}
void loop() {
  int first = count, second = first + 1;
  { int count = second, option = count; output += option; }
  output += count + option;
  for (int option = 0, stop = 1; option < stop; ++option) output += option;
  for (auto &option : samples) { output += option; }
  for (auto samples : samples) output += samples;
  if (int count = second; count > 0) output += count;
  output += count;
  { [[maybe_unused]] decltype(::count) option = 4; output += option; }
  auto lambda = [second, option = option](int count) { int copy = count; return copy + option + second + ::count; };
  output += lambda(3);
  output += option;
  output += board.output + boardPtr->output + HW::output + Device<int>::output;
  output += first > ::count;
  output += first < 10 && second > ::count;
  output += ::option;
  output += ::output;
  const char* text = R"raw({ "count" // option
#if misleading
  })raw";
}
`;
    for (const allowMultiple of [false,true]) {
      const result=await good(source,{allowMultiple});
      const {loop,declare}=result.sections;
      const local=name=>name+(allowMultiple?'_<UID>':'');
      const snapshot=local('__ino2ubi_numeric_option');
      assert.match(declare,/return count \+ ::count_<UID>;/);
      assert.match(declare,/int selected_<UID> = \[\]\(int count\) \{ return count \+ ::count_<UID>; \}/);
      assert.match(declare,/int localRead_<UID>\(\) \{\s*int lateRead = 2; return lateRead;/);
      assert(declare.indexOf('int localRead_<UID>() {')<declare.indexOf('int lateRead_<UID>();'));
      assert(loop.includes('int '+local('first')+' = count_<UID>, '+local('second')+' = '+local('first')+' + 1;'));
      assert(loop.includes('int '+local('count')+' = '+local('second')+', '+local('option')+' = '+local('count')));
      assert(loop.includes('<IO:output> += count_<UID> + '+snapshot));
      assert(loop.includes('for (int '+local('option')+' = 0, '+local('stop')+' = 1; '+local('option')+' < '+local('stop')));
      assert(loop.includes('for (auto &'+local('option')+' : samples_<UID>)'));
      assert(loop.includes('for (auto '+local('samples')+' : samples_<UID>) <IO:output> += '+local('samples')));
      assert(loop.includes('if (int '+local('count')+' = '+local('second')+'; '+local('count')+' > 0)'));
      assert(loop.includes('<IO:output> += count_<UID>;'));
      assert(loop.includes('decltype(::count_<UID>) '+local('option')+' = 4;'));
      assert(loop.includes('['+local('second')+', '+local('option')+' = '+snapshot+'](int count)'));
      assert(loop.includes('return '+local('copy')+' + '+local('option')+' + '+local('second')+' + ::count_<UID>'));
      assert(loop.includes('board.output + boardPtr->output + HW::output + Device<int>::output'));
      assert(loop.includes(local('first')+' > ::count_<UID>'));
      assert(loop.includes(local('first')+' < 10 && '+local('second')+' > ::count_<UID>'));
      assert(loop.includes('<IO:output> += <IO:output>;'));
      assert(loop.includes('R"raw({ "count" // option\n#if misleading\n  })raw"'));
      assert.equal((loop.match(/<PAR:option>/g)||[]).length,1);
      assert.deepEqual([...win.ino2ubiRoundtrip.compareProfessional(result.xml,source,result.parsed,false).errors],[]);
      if (allowMultiple) {
        const combined=U.translationUnit(result.ubi,'_One')+U.translationUnit(result.ubi,'_Two');
        assert((await U.cppSyntax(combined)).ok);
        assert(combined.includes('first__One > ::count__One') && combined.includes('first__Two > ::count__Two'));
      }
    }
    const simple=body=>`int option = 12; // par
void setup() {}
void loop() { ${body} }
`;
    const structured=await good(simple('auto&& [option, other] = values(); consume(option, other);'));
    assert.match(structured.sections.loop,/auto&& \[option_<UID>, other_<UID>\]/);
    assert(!structured.sections.loop.includes('<PAR:option>'));
    const lambda=await good(simple('auto call = []<typename T>(T option) { return option; }; consume(call(0));'));
    assert.match(lambda.sections.loop,/\(T option\) \{ return option; \}/);
    assert.throws(()=>exportBlock(simple('auto call = []() { return option; }; consume(call());')),
      /«option»: параметр FLProg в теле или прямом захвате лямбды/);
    assert.throws(()=>exportBlock(simple('auto call = [&option]() {}; call();')),
      /«option»: параметр FLProg в теле или прямом захвате лямбды/);
    assert.throws(()=>exportBlock(simple('Type *option; consume(option);')),
      /«option»: неоднозначная область имени \(тип или выражение\)/);
    assert.throws(()=>exportBlock(simple('Type option(OtherType());')),
      /«option»: неоднозначная область имени \(объявление функции или объекта\)/);
    assert.throws(()=>exportBlock(simple('\n#if ONE\nint option = 1;\n#endif\nconsume(option);')),
      /«option»: неоднозначная область имени \(объявление в ветке препроцессора\)/);
    const extra=simple('');
    const {xml}=win.ino2ubiProfessional.build({
      template:win.ino2ubiProfessionalTemplate,state:win.parseArduinoCode(extra),source:extra,
      name:'Scoped function',setupCode:'',loopCode:'',allowMultipleInstances:true,
      codeParts:[{section:'function',name:'Scoped',source:'int read(int option) { int saved = option; return saved; }'}]
    });
    assert.match(U.parseUbi(win,xml).section('function','display'),
      /int read\(int option\) \{ int saved = option; return saved; \}/);
  }

  {
    const source=`#define ExternalReady true
#define ExternalMask HIGH
bool Enable = false; // in
bool Ready = false; // in
bool Running = false; // out
bool Allowed = true; // par
bool pending = false;
int mask = 3;
int bits = 1; // in
void sample(bool fresh) { fresh && Enable; }
void setup() {
  bool initial = Ready;
  initial && Enable;
}
void loop() {
  bool sampled = Ready;
  sampled && Enable;
  Ready && Enable;
  ::Ready && Enable;
  Allowed && Enable;
  pending && Running;
  sampled && Allowed;
  sampled && pending;
  mask & bits;
  mask * bits;
  if (ExternalReady && Enable == true) Running = true;
  if (ExternalReady && Enable) Running = true;
  if (ExternalMask & bits > 0) Running = true;
  if (bool gate = Ready; gate && Enable) gate && Enable;
  { bool Enable = true; sampled && Enable; Running = Enable; }
  Running = Enable;
}
`;
    for (const allowMultiple of [false,true]) {
      const {sections,ubi}=await good(source,{allowMultiple});
      const local=name=>name+(allowMultiple?'_<UID>':'');
      assert(sections.declare.includes('fresh && <IO:Enable>;'));
      assert(sections.setup.includes(local('initial')+' && <IO:Enable>;'));
      for (const expression of [
        local('sampled')+' && <IO:Enable>;',
        '<IO:Ready> && <IO:Enable>;',
        local('__ino2ubi_numeric_Allowed')+' && <IO:Enable>;',
        'pending_<UID> && <IO:Running>;',
        local('sampled')+' && '+local('__ino2ubi_numeric_Allowed')+';',
        local('sampled')+' && pending_<UID>;',
        'mask_<UID> & <IO:bits>;',
        'mask_<UID> * <IO:bits>;',
        'ExternalReady_<UID> && <IO:Enable> == true',
        'ExternalReady_<UID> && <IO:Enable>)',
        'ExternalMask_<UID> & <IO:bits> > 0',
        local('gate')+' && <IO:Enable>) '+local('gate')+' && <IO:Enable>;',
        local('sampled')+' && '+local('Enable')+'; <IO:Running> = '+local('Enable')+';',
        '<IO:Running> = <IO:Enable>;'
      ]) assert(sections.loop.includes(expression), expression+'\n'+sections.loop);
      assert.equal(sections.loop.split('<IO:Ready> && <IO:Enable>;').length-1,2);
      if (allowMultiple) {
        const combined=U.translationUnit(ubi,'_One')+U.translationUnit(ubi,'_Two');
        assert((await U.cppSyntax(combined)).ok);
        for (const suffix of ['_One','_Two']) {
          assert(combined.includes('sampled_'+suffix+' && Enable_'+suffix));
          const loop=ubi.section('loop','syntax','instance',suffix);
          assert(loop.includes('pending_'+suffix+' && io_Running'+suffix));
          assert(loop.includes('io_Running'+suffix+' = io_Enable'+suffix));
        }
      }
    }
    for (const statement of [
      'Unknown && Enable;', 'Unknown & Running = read();', 'Unknown *pending[2];',
      'Unknown *pending __attribute__((unused));',
      'if (Unknown *bits = read()) {}', '{ bool Outside = true; } Outside && Allowed;'
    ]) {
      const ambiguous=source.replace('void setup()', 'using Word = int;\nvoid setup()')
        .replace('sampled && Enable;',statement);
      assert.throws(()=>exportBlock(ambiguous),/неоднозначная область имени \(тип или выражение\)/);
      checked++;
    }
    // A registered alias is now a known type, not an ambiguous multiplication.
    const knownAlias=source.replace('void setup()', 'using Word = int;\nvoid setup()')
      .replace('sampled && Enable;', 'Word *pending;');
    const result=await good(knownAlias);
    assert.match(result.sections.loop,/Word_<UID> \*pending_<UID>;/);
    checked++;
  }

  // --- requiresSingleInstance helper ----------------------------------------------------------
  const safety = win.ino2ubiConversionSafety;
  assert(safety.requiresSingleInstance('void setup(){esp_now_init();}', { ble_callbacks: [] }));
  assert(safety.requiresSingleInstance('void setup(){WiFi.begin("a","b");}', { ble_callbacks: [] }));
  assert(!safety.requiresSingleInstance(base, { ble_callbacks: [] }));
  assert(safety.requiresSingleInstance('void setup(){Wire.begin();}', { ble_callbacks: [] }));
  assert(safety.requiresSingleInstance('void setup(){SPI.begin();}', { ble_callbacks: [] }));
  checked += 5;

  // --- Numeric / bool / char / float parameters: no silent fallback to zero/false ---------------
  for (const [declaration, text] of [['bool P = maybe; // par', 'bool допускает только'], ['float P = 1/2; // par', 'конечное числовое значение'], ["char P = 'AB'; // par", 'ожидался целочисленный литерал C++']]) {
    const src = '/* Params */\n' + declaration + '\nvoid setup() {}\nvoid loop() {}';
    const r = check(src);
    assert(r.errors.some(e => e.includes(text)), declaration + ': ' + r.errors.join('; '));
    const diag = win.ino2ubiDiagnostics.enrich(src, { errors: r.errors }).find(d => d.message.includes(text));
    assert(diag && diag.line === 2, 'parameter error must point at its declaration line');
    assert(exportBlock(src).errors.length > 0, 'export must be blocked');
    checked += 3;
  }
  const n = win.ino2ubiNumberLiterals;
  assert.strictEqual(n.normalizeValue("'A'", 'char', 'esp32', 'C'), '65');
  assert.strictEqual(n.normalizeValue("'\\n'", 'char', 'esp32', 'C'), '10');
  assert.strictEqual(n.normalizeValue('1.25F', 'float', 'esp32', 'F'), '1.25');
  assert.strictEqual(n.normalizeValue('true', 'bool', 'esp32', 'B'), '1');
  checked += 4;

  // --- XML escaping and numeric defaults in the real .ubi -------------------------------------
  {
    const src = '/* String and XML */\nString P = "alpha&beta"; // par\nbool Enabled = true; // par\nchar Letter = \'A\'; // par\nfloat Ratio = 1.25F; // par\nvoid setup() {}\nvoid loop() { if (Enabled) { String x = P; } }';
    const r = await good(src);
    assert(r.xml.includes('alpha&amp;beta'), 'ampersand must be escaped');
    assert.match(r.xml, /sixx.name="defaultValue" sixx.type="String"[^>]*>A<\/sixx.object>/, 'Professional char default must be textual');
    assert(r.xml.includes('>1.25</sixx.object>'), 'float suffix must be stripped');
    checked += 3;
  }

  // The verified BLE callback is supported in the tested Core 2.0.17 single-instance mode.
  // The dedicated BLE suite materializes parameter literals and compiles the result.
  {
    const reference = fs.readFileSync(path.join(__dirname, 'ble_presence_reference.ino'), 'utf8');
    const r = L.exportBlock(win,reference,{core:'2.0.17',allowMultiple:false});
    assert.deepStrictEqual(r.errors,[]);
    assert(win.ino2ubiCompat.inspectGeneratedXml(r.xml).valid);
    assert.match(U.parseUbi(win,r.xml).section('declare','display'),/class BLEPresenceAdvertisedCallbacks/);
    const multiple=L.exportBlock(win,reference,{core:'2.0.17',allowMultiple:true});
    assert(multiple.errors.some(message=>message.includes('[BLE-SINGLE-INSTANCE]')));
    checked += 4;
  }
  console.log(`PASS conversion regression: ${checked} checks`);
})().catch(error => { console.error(error); process.exit(1); });
