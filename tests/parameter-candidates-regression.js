'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadProduction,exportBlock}=require('./lib/load');
const {parseUbi,cppSyntax}=require('./lib/ubi');

const win=loadProduction();
const suggest=(source,options)=>Array.from(win.ino2ubiProfessional.suggestParameters(source,options));
const names=source=>suggest(source).map(x=>x.name);

async function run() {
try {
  const source=[
    '#include <Arduino.h>',
    '#define SAMPLE_PERIOD_MS 1000UL',
    '#define DEBUG_LOG true',
    '#define GAIN_STEP 0.5f',
    'const int threshold = 5;',
    'constexpr uint8_t maxRetries = 3;',
    'static const uint16_t scaleLimit = 90;',
    'float gain = 1.5f, offset = 2.0f;',
    'float out = 0; // out',
    'float scale(float value, float factor) { return value*factor; }',
    'int fromGlobal() { return threshold; }',
    'int shadow(int threshold) { return threshold; }',
    'void setup() { delay(SAMPLE_PERIOD_MS); }',
    'void loop() {',
    '  int sample = shadow(3);',
    '  { int threshold = 0; ++threshold; }',
    '  for (int i=0; i < maxRetries; ++i) {',
    '    if (DEBUG_LOG && sample >= threshold && sample < scaleLimit) out = scale(sample, gain) + offset + GAIN_STEP;',
    '  }',
    '  if (millis() > SAMPLE_PERIOD_MS) out = fromGlobal();',
    '}'
  ].join('\n');
  const found=suggest(source);
  assert.deepEqual(found.map(p=>p.name),['SAMPLE_PERIOD_MS','DEBUG_LOG','GAIN_STEP','threshold','maxRetries','scaleLimit','gain','offset']);
  const byName=new Map(found.map(p=>[p.name,p]));
  const shape=name=>{
    const {type,sourceValue,default:value,origin,scope,purpose,species}=byName.get(name);
    return [type,sourceValue,value,origin,scope,purpose,species];
  };
  assert.deepEqual(shape('SAMPLE_PERIOD_MS'),['unsigned long','1000UL','1000','define','instance','timing','input']);
  assert.deepEqual(shape('DEBUG_LOG'),['bool','true','true','define','instance','flag','checkbox']);
  assert.deepEqual(shape('GAIN_STEP'),['float','0.5f','0.5','define','instance','calibration','input']);
  assert.deepEqual(shape('threshold'),['int','5','5','constant','instance','threshold','input']);
  assert.deepEqual(shape('gain'),['float','1.5f','1.5','variable','instance','calibration','input']);
  assert.deepEqual(Array.from(byName.get('threshold').uses,u=>[u.section,u.function,u.kind]),[
    ['function','fromGlobal','return'],['loop','loop','condition']
  ]);
  assert.deepEqual(Array.from(byName.get('SAMPLE_PERIOD_MS').uses,u=>[u.section,u.kind]),[
    ['setup','argument'],['loop','condition']
  ]);
  assert.equal(byName.get('SAMPLE_PERIOD_MS').declaration.line,2);
  assert.equal(byName.get('SAMPLE_PERIOD_MS').declaration.column,9);
  assert.equal(byName.get('SAMPLE_PERIOD_MS').unit,'ms');
  assert(source.slice(byName.get('offset').declaration.start,byName.get('offset').declaration.end)
    .startsWith('float gain = 1.5f, offset'));

  const state=win.parseArduinoCode(source);
  state.variables.gain.role='parameter';
  state.defines.find(x=>x.name==='DEBUG_LOG').role='parameter';
  const saved=JSON.stringify(state);
  assert(!suggest(source,{state}).some(x=>['gain','DEBUG_LOG'].includes(x.name)));
  assert.equal(JSON.stringify(state),saved);

  const refused=[
    '#define COMPILE_FLAG 1',
    '#define TEXT "mode"',
    '#define USER_LIMIT 2U',
    '#define EDGE -0x80000000L',
    '#define DEFAULT_OFFSET (2+3)',
    'int counter = 0;',
    'float gain = 2.0f;',
    'int threshold = 2;',
    'int *pointer = nullptr;',
    'volatile int interruptLimit = 3;',
    'const int ledPin = 13;',
    'const int arraySize = 3;',
    'int table[arraySize];',
    'const int defaultLimit = 4;',
    'const int staticLimit = 5;',
    'const int lambdaLimit = 6;',
    'const int externalLimit = 8;',
    'const int caseValue = 9;',
    'const int addressLimit = 10;',
    'const int dependent = arraySize;',
    'int helper(int value = defaultLimit) { return value; }',
    'void update(float &value) { value++; }',
    'void setup() {}',
    'void loop() {',
    '#if COMPILE_FLAG',
    '  counter++;',
    '#endif',
    '  if (counter > threshold) threshold++;',
    '  if (counter > gain) counter++;',
    '  update(gain);',
    '  if (counter > interruptLimit) counter++;',
    '  if (counter > ledPin || counter > dependent || counter > defaultLimit) counter++;',
    '  if (counter > staticLimit) counter++;',
    '  if (counter > EDGE) counter++;',
    '  static int seed = staticLimit;',
    '  auto callback = []() { return lambdaLimit; };',
    '  if (counter > externalLimit) foreign(externalLimit);',
    '  switch (counter) { case caseValue: counter = 0; }',
    '  if (counter > addressLimit) hold(&addressLimit);',
    '}'
  ].join('\n');
  assert.deepEqual(names(refused),[]);
  const edges=[
    'int out = 0; // out',
    'const double precise = 0.1;',
    'const int safeLimit = 2;',
    'const int usedBefore = 4;',
    'int depends = usedBefore;',
    'const int tied = 5;',
    'int over(int value) { return value; }',
    'int over(const int& value) { return value; }',
    'void setup() {}',
    'void loop() { out = safeLimit + precise + usedBefore; out = over(tied); }'
  ].join('\n');
  assert.deepEqual(names(edges),['safeLimit']);
  const charSketch="const char marker = 'A';\nint out = 0; // out\nvoid setup() {}\nvoid loop() { out = marker; }\n";
  assert.deepEqual(suggest(charSketch).map(p=>[p.name,p.type,p.default]),[['marker','char','65']]);
  const overloadPrototype='void adjust(int& v);\nvoid adjust(unsigned int v) {}\n'+
    'int threshold = 2;\nint out = 0; // out\nvoid setup() {}\nvoid loop() { if (threshold > 0) out++; adjust(threshold); }\n';
  assert.deepEqual(names(overloadPrototype),[]);
  const macroScope='#define OPEN (\nconst int threshold=2;\nvoid setup() {}\nvoid loop() { if (threshold) {} }\n';
  assert.deepEqual(names(macroScope),[]);
  for (const file of ['FIX31_TYPED_PARAMETERS_TEST.ino','TWO_INSTANCES_HELPER_TEST.ino'])
    assert.deepEqual(names(fs.readFileSync(path.join(root,'examples',file),'utf8')),[],file);

  const exportSource=[
    'bool enabled = true;',
    'int threshold = 4;',
    'int out = 0; // out',
    'void setup() {}',
    'void loop() { if (enabled) out = threshold; }'
  ].join('\n');
  const exported=exportBlock(win,exportSource);
  assert.deepEqual(exported.errors,[]);
  const unchanged=parseUbi(win,exported.xml);
  const proposed=suggest(exportSource,{state:exported.parsed});
  assert.deepEqual(proposed.map(p=>p.name),['enabled','threshold']);
  const after=exportBlock(win,exportSource,{state:exported.parsed});
  assert.deepEqual(after.errors,[]);
  assert.deepEqual(parseUbi(win,after.xml).sections('display'),unchanged.sections('display'));
  assert.deepEqual(unchanged.params,[]);
  // Emulate explicit approval through the existing standard parameter metadata, not through the analyzer.
  for (const p of proposed) Object.assign(exported.parsed.variables[p.name],{role:'parameter',type:p.type,
    default:p.default,scope:p.scope,species:p.species});
  const approved=exportBlock(win,exportSource,{state:exported.parsed});
  assert.deepEqual(approved.errors,[]);
  const native=parseUbi(win,approved.xml);
  assert.deepEqual(native.params.map(p=>p.name),['enabled','threshold']);
  assert.match(native.section('loop','display'),/<PAR:enabled>/);
  assert.match(native.section('loop','display'),/<PAR:threshold>/);
  const macroExport='#define PERIOD_MS 1000UL\nint out=0; // out\nvoid setup() {}\nvoid loop() { out = PERIOD_MS; }\n';
  const macroState=win.parseArduinoCode(macroExport);
  const [macroCandidate]=suggest(macroExport,{state:macroState});
  assert.equal(macroState.defines[0].role,'global');
  Object.assign(macroState.defines[0],{role:'parameter',type:macroCandidate.type,value:macroCandidate.default,
    scope:macroCandidate.scope,species:macroCandidate.species});
  const reviewedMacro=exportBlock(win,macroExport,{state:macroState});
  assert.deepEqual(reviewedMacro.errors,[]);
  const macroUbi=parseUbi(win,reviewedMacro.xml);
  assert.deepEqual(macroUbi.params,[{name:'PERIOD_MS',type:'UnsignedLongDataType'}]);
  assert.match(macroUbi.section('loop','display'),/<PAR:PERIOD_MS>/);

  const propertiesSource=[
    '#define PROFILE "auto" // choices: auto=Automatic; manual=Manual | species: select',
    'String label = "Ready";',
    'String mode = "auto"; // choices: "auto"=Automatic; "manual"=Manual | description: Operating mode',
    'int threshold = 4; // minimumValue: 1 | maximumValue: 12 | unit: mV | description: Trigger level',
    'bool enabled = true;',
    'String copyText(String value) { return value; }',
    'void setup() { String copy = PROFILE; }',
    'void loop() {',
    '  String copy = copyText(label);',
    '  if (enabled && mode.equals("auto") && threshold > 1) { int count = copy.length(); }',
    '}'
  ].join('\n');
  const options=exportBlock(win,propertiesSource);
  assert.deepEqual(options.errors,[]);
  const clean=JSON.stringify(options.parsed);
  const properties=suggest(propertiesSource,{state:options.parsed});
  assert.equal(JSON.stringify(options.parsed),clean);
  assert.deepEqual(parseUbi(win,options.xml).params,[]);
  assert.deepEqual(properties.map(p=>[p.name,p.type,p.species,p.default]),[
    ['PROFILE','String','select','auto'],['label','String','input','Ready'],['mode','String','radio','auto'],
    ['threshold','int','input','4'],['enabled','bool','checkbox','true']
  ]);
  assert.deepEqual(Array.from(properties[2].choices,p=>[p.value,p.label]),[['auto','Automatic'],['manual','Manual']]);
  assert.equal(properties[2].description,'Operating mode');
  assert.deepEqual([properties[3].minimumValue,properties[3].maximumValue,properties[3].unit,properties[3].description],
    ['1','12','mV','Trigger level']);
  for (const p of properties) {
    const {name,type,scope,species,choices,description,minimumValue,maximumValue}=p;
    const metadata={role:'parameter',type,scope,species,choices,description,minimumValue,maximumValue};
    if (p.origin==='define') Object.assign(options.parsed.defines.find(d=>d.name===name),metadata,{value:p.default});
    else Object.assign(options.parsed.variables[name],metadata,{default:p.default});
  }
  const reviews=exportBlock(win,propertiesSource,{state:options.parsed});
  assert.deepEqual(reviews.errors,[]);
  const propertiesUbi=parseUbi(win,reviews.xml);
  const field=(node,name)=>Array.from(node.children).find(child=>child.getAttribute('sixx.name')===name);
  const nativeParameters=new Map(Array.from(propertiesUbi.doc.getElementsByTagName('sixx.object'))
    .filter(n=>n.getAttribute('sixx.type')==='UserCodeMultiBlockStandartParametr')
    .map(n=>[field(n,'name').textContent,n]));
  const species=name=>field(nativeParameters.get(name),'parametrSpecies');
  assert.equal(species('PROFILE').getAttribute('sixx.type'),'UserCodeMultiBlockComboBoxParametrSpecies');
  assert.equal(species('mode').getAttribute('sixx.type'),'UserCodeMultiBlockRadioButtonParametrSpecies');
  assert.deepEqual(Array.from(field(species('mode'),'choices').children,choice=>[
    field(choice,'value').textContent,field(choice,'text').textContent,field(choice,'isDefault').getAttribute('sixx.type')
  ]),[['auto','Automatic','True'],['manual','Manual','False']]);
  assert.equal(field(species('threshold'),'minimumValue').textContent,'1');
  assert.equal(field(species('threshold'),'maximumValue').textContent,'12');
  const description=field(nativeParameters.get('threshold'),'description');
  assert.equal(description.getAttribute('sixx.type'),'Text');
  assert.equal(field(description,'string').textContent,'Trigger level');
  assert.match(propertiesUbi.section('setup','display'),/<PAR:PROFILE>/);
  assert.match(propertiesUbi.section('loop','display'),/<PAR:mode>/);

  const unsafeStrings=[
    '#define RAW_TEXT "RAW"',
    '#define COMPARE_TEXT "RAW"',
    'String pointerText = "P";',
    'String mutableText = "M";',
    'String foreignText = "F";',
    'const String spaces = " padded ";',
    'const String escapes = "A\\nB";',
    'const String apostrophe = "A\'";',
    'const String dependentText = "D";',
    'String staticCopy = dependentText;',
    'void setup() {}',
    'void loop() {',
    '  const char* raw = RAW_TEXT;',
    '  const char* identity = pointerText.c_str();',
    '  mutableText += "X";',
    '  foreign(foreignText);',
    '  if (spaces.length() + escapes.length() + apostrophe.length() + dependentText.length()) {}',
    '  if (mutableText == COMPARE_TEXT) {}',
    '}'
  ].join('\n');
  assert.deepEqual(names(unsafeStrings),[]);
  const stringScope=[
    'const String profile = "active";',
    'void setup() { String profile = "local"; profile += "!"; }',
    'void loop() { if (::profile == "active") {} }'
  ].join('\n');
  assert.deepEqual(suggest(stringScope).map(p=>[p.name,p.origin,p.uses.length]),[['profile','constant',1]]);
  const customString='struct String { String(const char*); int length(); };\n'+
    'String label = "abc";\nvoid setup() {}\nvoid loop() { int count = label.length(); }';
  assert.deepEqual(names(customString),[]);

  const inferredForms=[
    'int level = 2; // choices: 1=Low; 2=High',
    'bool enabled = false; // choices: 0=Off; 1=On | form: select',
    'float gain = 1.5f; // max: 4',
    'void setup() {}',
    'void loop() { if (enabled) {} float result = level * gain; }'
  ].join('\n');
  const inferred=suggest(inferredForms);
  assert.deepEqual(inferred.map(p=>[p.name,p.species]),[['level','select'],['enabled','select'],['gain','input']]);
  assert.deepEqual(Array.from(inferred[1].choices,p=>[p.value,p.label]),[['false','Off'],['true','On']]);
  assert.equal(inferred[2].maximumValue,'4');
  const shadowedDelay='#include <Arduino.h>\nconst int period = 4;\n'+
    'void setup() { void delay(int); delay(period); }\nvoid loop() {}';
  assert.deepEqual(names(shadowedDelay),[]);
  const badMetadata=[
    '#include <Arduino.h>',
    'const int mode = 1; // choices: 1=One; 0x1=Also one',
    'const int level = 1; // choices: 2=Two; 3=Three',
    'const long gain = 1; // choices: 1=Low; 2=High | min: 3 | max: 2',
    'const int threshold = 2; // min: 0 | minimumValue: 1 | max: 10',
    'const long period = 10; // unit: s',
    'const float offset = 0.5f; // min: 0.25 | max: 1',
    'const int count = 3; const int retries = 4; // description: Retry count',
    'const int speed = 2, target = 3; // min: 0',
    'const int status = 3;',
    'void setup() { delay(period); delayMicroseconds(period); }',
    'void loop() { if (mode == 1 || level == 1 || status == 3 || status == 4) {}',
    '  float total = gain + threshold + offset + count + retries + speed + target; }'
  ].join('\n');
  const bad=new Map(suggest(badMetadata).map(p=>[p.name,p]));
  assert.equal(bad.size,11);
  for (const item of bad.values()) {
    assert.equal(item.species,'input');
    for (const key of ['choices','minimumValue','maximumValue','unit']) assert.equal(item[key],undefined,item.name+' '+key);
  }
  assert.equal(bad.get('count').description,undefined);
  assert.equal(bad.get('retries').description,'Retry count');

  const apply=win.ino2ubiProfessional.applyParameterCandidates;
  const promoteSource=[
    '#define STEP 3',
    'const int threshold = 4;',
    'static const uint16_t scaleLimit = 2;',
    'constexpr uint8_t maxRetries = 1;',
    'static const String label = "Ready";',
    'int count = 0;',
    'int readStep() { return STEP; }',
    'void setup() { count = scaleLimit; }',
    'void loop() {',
    '  int threshold = 99;',
    '  if (label == "Ready" && ::threshold < threshold) count += readStep() + maxRetries;',
    '}'
  ].join('\n');
  const promoteState=win.parseArduinoCode(promoteSource);
  const previous=JSON.stringify(promoteState);
  const toApprove=new Map(suggest(promoteSource).map(candidate=>[candidate.name,candidate]));
  const approval=(name,changes)=>({candidate:toApprove.get(name),changes});
  assert.deepEqual([...toApprove.keys()],['STEP','threshold','scaleLimit','maxRetries','label']);
  const first=apply(promoteSource,[approval('maxRetries'),approval('label',{
    species:'select',choices:[{value:'Ready',label:'Ready'},{value:'Idle',label:'Idle'}]
  })],{state:promoteState});
  const firstSnapshot=JSON.stringify(first);
  const applied=apply(promoteSource,[approval('STEP',{scope:'common'}),
    approval('threshold',{name:'Trigger level',type:'byte',minimumValue:0,maximumValue:10,
      description:'Trip threshold',folder:['Settings']}),approval('scaleLimit')],{state:first});
  assert.equal(JSON.stringify(promoteState),previous);
  assert.equal(first.variables.threshold.role,'variable');
  assert.equal(applied.variables.threshold.role,'parameter');
  assert.equal(applied.variables.threshold.default,'4');
  assert.equal(applied.variables.threshold.alias,'Trigger level');
  assert.equal(applied.variables.threshold.candidateSourceType,'int');
  assert.deepEqual(Array.from(applied.static_declarations),['','']);
  assert.deepEqual(Array.from(applied.extra_declarations),['']);
  const promotion=exportBlock(win,promoteSource,{state:applied});
  assert.deepEqual(promotion.errors,[]);
  const promoted=parseUbi(win,promotion.xml);
  assert.equal(promoted.isUseItOnce,false);
  assert.deepEqual(promoted.params.find(p=>p.name==='Trigger level'),{name:'Trigger level',type:'ByteDataType'});
  const commonItem=field(field(promoted.inst,'commonParametrsLibrary'),'items').firstElementChild;
  const shared=promoted.doc.querySelector('[sixx\\.id="'+commonItem.getAttribute('sixx.idref')+'"]');
  assert.equal(field(shared||commonItem,'name').textContent,'STEP');
  assert.doesNotMatch(promoted.section('declare','display'),/#define STEP|\b(?:constexpr|static const)\b|threshold_<UID>/);
  assert.match(promoted.section('loop','display'),/int __ino2ubi_numeric_threshold_<UID> = <PAR:Trigger level>/);
  assert.match(promoted.section('loop','display'),/\bint threshold_<UID> = 99;/);

  // Expand the actual SIXX tags with the exported defaults and distinct instance UUIDs.
  const defaults=new Map(Array.from(promoted.doc.getElementsByTagName('sixx.object'))
    .filter(n=>n.getAttribute('sixx.type')==='UserCodeMultiBlockStandartParametr').map(param=>{
      const editor=field(param,'parametrSpecies');
      const choice=field(editor,'choices') && Array.from(field(editor,'choices').children)
        .find(option=>field(option,'isDefault').getAttribute('sixx.type')==='True');
      const value=choice?field(choice,'value'):field(editor,'defaultValue');
      return [field(param,'name').textContent,value.getAttribute('sixx.type')==='String'?
        JSON.stringify(value.textContent):value.textContent];
    }));
  assert.deepEqual(Object.fromEntries(defaults),{'Trigger level':'4',STEP:'3',scaleLimit:'2',maxRetries:'1',label:'"Ready"'});
  const render=(section,id,changes={})=>promoted.section(section,'display','instance')
    .replaceAll('<UID>',id).replace(/<PAR:([^>]+)>/g,(_,key)=>changes[key]??defaults.get(key));
  const copyA=render('loop','A'),copyB=render('loop','B',{'Trigger level':'8',label:'"Idle"'});
  assert.match(copyA,/__ino2ubi_numeric_threshold_A = 4;/);
  assert.match(copyA,/__ino2ubi_string_label == "Ready" && __ino2ubi_numeric_threshold_A < threshold_A/);
  assert.equal(render('loop','B'),copyA.replaceAll('_A','_B'));
  assert.match(copyB,/__ino2ubi_numeric_threshold_B = 8;/);
  assert.match(copyB,/__ino2ubi_string_label = "Idle";/);
  assert.match(render('setup','A'),/count_A = __ino2ubi_numeric_scaleLimit_A;/);
  assert.match(render('declare','B'),/int __ino2ubi_numeric_STEP = 3;[\s\S]*return __ino2ubi_numeric_STEP;/);
  assert.match(copyA,/count_A \+= readStep_A\(\) \+ __ino2ubi_numeric_maxRetries_A;/);
  assert.match(copyB,/count_B \+= readStep_B\(\) \+ __ino2ubi_numeric_maxRetries_B;/);
  const syntax=await cppSyntax([render('declare','A'),render('declare','B'),'void setup() {',
    render('setup','A'),render('setup','B'),'}','void loop() {',copyA,copyB,'}'].join('\n'));
  assert.ok(syntax.ok,JSON.stringify(syntax.problems));

  const withEditedValue=apply(promoteSource,[approval('threshold',{type:'int16_t',default:6})],{state:first});
  assert.equal(withEditedValue.variables.threshold.default,'6');
  for (const [changes,message] of [
    [{type:'long'},/несовместим/], [{type:'bool'},/не представимо/], [{name:'STEP'},/занятое имя/],
    [{minimumValue:9},/вне заданных границ/], [{scope:'common',folder:['Invalid']},/несовместимые свойства/iu],
    [{species:'select',choices:[{value:40000,label:'Overflow'},{value:4,label:'OK'}]},/переносимом типе/]
  ]) {
    assert.throws(()=>apply(promoteSource,[approval('STEP'),approval('threshold',changes)],{state:first}),message);
    assert.equal(JSON.stringify(first),firstSnapshot);
  }
  assert.throws(()=>apply(promoteSource,[approval('label',{isInsertWithoutBrackets:true})],{state:promoteState}),/небезопасна/);
  assert.throws(()=>apply(promoteSource.replace('threshold = 4','threshold = 5'),[approval('threshold')]),/устарел/);
  assert.throws(()=>apply(promoteSource.replace('count += readStep()','::threshold++; count += readStep()'),
    [approval('threshold')]),/устарел|небезопасен/);
  const changed={...promoteState,variables:{...promoteState.variables,count:{...promoteState.variables.count,default:'threshold'}}};
  assert.throws(()=>apply(promoteSource,[approval('threshold')],{state:changed}),/глобальные объявления.*threshold/);
  const changedType={...promoteState,variables:{...promoteState.variables,count:{...promoteState.variables.count,type:'String'}}};
  assert.throws(()=>apply(promoteSource,[approval('threshold')],{state:changedType}),/Тип count.*исходного C\+\+/);
  const initSource=['const int threshold=4;','int readValue() { return threshold; }',
    'int wrapValue() { return readValue(); }','int seed=wrapValue();',
    'void setup() {}','void loop() {}'].join('\n');
  const [initCandidate]=suggest(initSource);
  assert.throws(()=>apply(initSource,[{candidate:initCandidate}]),/глобальные объявления.*threshold/);
  assert.throws(()=>apply(promoteSource,[approval('threshold')],{buildOptions:{additionalHeader:'extern int threshold;'}}),
    /дополнительных фрагментах.*threshold/);

  function applyExample(file,unmark,expected) {
    const original=fs.readFileSync(path.join(root,'examples',file),'utf8');
    const source=unmark(original), state=win.parseArduinoCode(source);
    const before=JSON.stringify(state);
    const candidates=suggest(source,{state});
    assert.deepEqual(candidates.map(p=>[p.name,p.type,p.species,p.default]),expected,file);
    assert(candidates.every(p=>p.scope==='instance'),file);
    const applied=apply(source,candidates.map(candidate=>({candidate})),{state});
    assert.equal(JSON.stringify(state),before,file);
    const marked=exportBlock(win,original), automated=exportBlock(win,source,{state:applied});
    assert.deepEqual([...marked.errors,...automated.errors],[],file);
    const baseline=parseUbi(win,marked.xml), result=parseUbi(win,automated.xml);
    assert.deepEqual(result.params,baseline.params,file);
    assert.deepEqual(result.sections('display'),baseline.sections('display'),file);
    return {baseline,result,candidates,source,state,before};
  }
  const removeRole=source=>source.replace(/\/\/\s*par\b[^\r\n]*/g,'');
  const typedExample=applyExample('FIX31_TYPED_PARAMETERS_TEST.ino',removeRole,[
    ['Level','uint8_t','input','200'],['Period','uint32_t','input','1000'],
    ['Gain','float','input','2.5'],['Enable','bool','checkbox','true']
  ]);
  const typedSelection=typedExample.candidates.map(candidate=>candidate.name==='Level'?
    {candidate,changes:{default:256}}:{candidate});
  assert.throws(()=>apply(typedExample.source,typedSelection.reverse(),{state:typedExample.state}),/Level.*256/);
  assert.equal(JSON.stringify(typedExample.state),typedExample.before);

  applyExample('SIMPLE_Professional_Test.ino',removeRole,[['gain','float','input','2.0']]);
  const modeExample=applyExample('ModeSelectorDemo.ino',source=>source.replace(/\/\/ par: Mode \| /,'// '),[
    ['Mode','uint8_t','radio','1']
  ]);
  const formChoices=(ubi,species)=>{
    const form=Array.from(ubi.doc.getElementsByTagName('sixx.object'))
      .find(node=>node.getAttribute('sixx.type')===species);
    return Array.from(field(form,'choices').children,choice=>[
      field(choice,'value').textContent,field(choice,'text').textContent,field(choice,'isDefault').getAttribute('sixx.type')
    ]);
  };
  const radio='UserCodeMultiBlockRadioButtonParametrSpecies';
  const expectedChoices=formChoices(modeExample.baseline,radio);
  assert.deepEqual(formChoices(modeExample.result,radio),expectedChoices);
  const selectSource=modeExample.source.replace('// choices:','// species: select | choices:');
  const selectState=win.parseArduinoCode(selectSource);
  const [selectCandidate]=suggest(selectSource,{state:selectState});
  assert.equal(selectCandidate.species,'select');
  const selectBlock=exportBlock(win,selectSource,{state:apply(selectSource,[{candidate:selectCandidate}],{state:selectState})});
  assert.deepEqual(selectBlock.errors,[]);
  assert.deepEqual(formChoices(parseUbi(win,selectBlock.xml),'UserCodeMultiBlockComboBoxParametrSpecies'),expectedChoices);
  const externalSketch=fs.readFileSync(path.join(root,'examples','FIX39_TWO_OBJECTS_TEST.ino'),'utf8');
  assert.deepEqual(names(removeRole(externalSketch)),[]);

  console.log('PASS Professional parameter candidates, safe properties, atomic approval and two isolated instances');
} finally {
  win.close();
}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
