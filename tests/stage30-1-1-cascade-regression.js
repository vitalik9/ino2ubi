'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {openApp}=require('./lib/ui');
const {parseUbi,stableXmlHash}=require('./lib/ubi');
const {discover}=require('./lib/compilers');
const fixture=path.join(__dirname,'../examples/CascadeLine10_v15');
const source=fs.readFileSync(fixture+'.ino','utf8');
const parameterNames={'ID блока':'blockId','Активных каналов':'activeCount','Задержка шага (мс)':'delayTime','Таймаут обратной связи (мс)':'fbTimeout'};
const settings=count=>({activeCount:count,blockId:1,delayTime:2000,fbTimeout:3000,count});

function readModel(win,xml) {
  const {doc,inst}=parseUbi(win,xml);
  const attr=(node,key)=>node?.getAttribute('sixx.'+key);
  const type=node=>attr(node,'type');
  const all=Array.from(doc.getElementsByTagName('sixx.object'));
  const ids=new Map();
  for (const node of all) {
    const ref=attr(node,'idref'), id=attr(node,'id');
    if (ref) assert.ok(ids.has(ref),'Missing or forward SIXX idref '+ref);
    if (id) { assert.ok(!ids.has(id)); ids.set(id,node); }
  }
  const resolve=node=>ids.get(attr(node,'idref')) || node;
  const field=(node,name)=>resolve(Array.from(node?.children || []).find(child=>attr(child,'name')===name));
  const value=(node,name)=>field(node,name)?.textContent;
  const items=node=>Array.from(field(node,'items')?.children || [],resolve);
  const inputs=items(field(inst,'inputsLibrary'));
  const outputs=items(field(inst,'outputsLibrary'));
  const parameters=all.filter(node=>type(node)==='UserCodeMultiBlockStandartParametr');
  const conditions=items(field(inst,'instanceConditionsLibrary'));
  const parameterName=node=>parameterNames[value(node,'name')] || value(node,'name');
  const defaults=Object.fromEntries(parameters.map(node=>[parameterName(node),value(field(node,'parametrSpecies'),'defaultValue')]));
  const active=(node,config)=>{
    const mode=value(node,'conditionType');
    if (type(node)==='UserCodeMultiBlockInputOutput') assert.equal(type(field(node,'conditionIsAvalible')),mode==='none'?'False':'True');
    if (mode==='none') return true;
    const condition=field(node,'condition');
    assert.ok(conditions.includes(condition));
    const comparison=resolve(field(condition,'conditionParts').children[1]);
    assert.equal(type(comparison),'UserCodeMultiBlockSubCondition');
    assert.equal(type(field(comparison,'operator')),'UserCodeMultiBlockSubConditionMoreOrEqualOperator class');
    assert.equal(type(field(comparison,'isNot')),'False');
    const selected=config[parameterName(field(field(comparison,'operand'),'object'))];
    assert.notEqual(selected,undefined);
    return (selected>=Number(value(comparison,'value')))===(mode==='true');
  };
  function inspect(config,suffix='A',symbolic=false) {
    const available=new Set([...inputs,...outputs,...parameters].filter(node=>active(node,config)));
    const contactName=node=>value(node,'name')+'_'+suffix;
    function render(part) {
      return Array.from(field(part,'codeText').children,item=>{
        const content=field(item,'value');
        if (value(item,'type')==='plainText') return content.textContent;
        const target=field(content,'object');
        const tag=type(content);
        if (tag.endsWith('MultiBlockUUIDTag')) return '_PACKAGE';
        if (tag.endsWith('UUIDTag')) { assert.equal(target,inst); return suffix; }
        assert.ok(available.has(target),'Active code refers to hidden object '+value(target,'name'));
        if (tag.endsWith('InputOutputTag')) return contactName(target);
        assert.match(tag,/ParametrTag$/);
        const name=parameterName(target);
        const setting=config[name] ?? defaults[name];
        assert.notEqual(setting,undefined);
        return symbolic?name:String(setting);
      }).join('');
    }
    const section=(name,scope)=>{
      const definition=field(field(inst,scope==='common'?'commonCodeData':'codeData'),name+'Section');
      return ['startPart','inseptPart','stopPart','codePart'].flatMap(holder=>items(field(definition,holder)))
        .filter(part=>active(part,config)).map(render).join('\n');
    };
    const contacts=[...inputs,...outputs].filter(node=>available.has(node));
    const declarations=contacts.map(node=>{
      const kind=type(field(node,'type'));
      assert.ok(['BooleanDataType class','LongDataType class','IntegerDataType class'].includes(kind),kind);
      return `${kind==='BooleanDataType class'?'bool':'long'} ${contactName(node)} = 0;`;
    }).join('\n');
    return {inputs:inputs.filter(node=>available.has(node)).map(node=>value(node,'name')),
      outputs:outputs.filter(node=>available.has(node)).map(node=>value(node,'name')),section,declarations};
  }
  return {inspect,defaults,conditions};
}

function compileConfigs() {
  const found=discover();
  assert.ok(found.esp32 && found.esp8266,'ESP32 and ESP8266 compilers are required');
  const core32=found.roots.map(root=>path.join(root,'esp32/hardware/esp32/2.0.17')).find(dir=>fs.existsSync(path.join(dir,'platform.txt')));
  const core8266=found.roots.map(root=>path.join(root,'esp8266/hardware/esp8266/3.1.2')).find(dir=>fs.existsSync(path.join(dir,'platform.txt')));
  assert.ok(core32 && core8266);
  const flags=fs.readFileSync(path.join(core32,'platform.txt'),'utf8').match(/^compiler\.cpreprocessor\.flags\.esp32=(.*)$/m)[1];
  const sdkFlags=Array.from(flags.matchAll(/"(-I[^"\r\n]+)"|(\S+)/g),match=>(match[1] || match[2]).replace('{compiler.sdk.path}','tools/sdk/esp32'));
  return [
    {name:'ESP32 2.0.17',compiler:found.esp32,cwd:core32,args:['-std=gnu++11','-mlongcalls','-fexceptions','-fno-rtti',
      '-DESP32','-DARDUINO_ARCH_ESP32','-DARDUINO_ESP32_DEV','-DARDUINO=10819','-DCORE_DEBUG_LEVEL=0','-DF_CPU=240000000L',
      ...sdkFlags,'-Itools/sdk/esp32/dio_qspi/include','-Icores/esp32','-Ivariants/esp32','-Ilibraries/EEPROM/src']},
    {name:'ESP8266 3.1.2',compiler:found.esp8266,cwd:core8266,args:['-std=gnu++17','-mlongcalls','-mtext-section-literals','-fno-exceptions','-fno-rtti',
      '-D__ets__','-DICACHE_FLASH','-U__STRICT_ANSI__','-D_GNU_SOURCE','-DESP8266','-DNONOSDK22x_190703=1','-DF_CPU=80000000L',
      '-DLWIP_OPEN_SRC','-DTCP_MSS=536','-DLWIP_FEATURES=1','-DLWIP_IPV6=0','-DARDUINO=10819','-DARDUINO_ARCH_ESP8266',
      '-DARDUINO_ESP8266_NODEMCU_ESP12E','-DFLP_BOARD_0','-DMMU_IRAM_SIZE=0x8000','-DMMU_ICACHE_SIZE=0x8000',
      ...['cores/esp8266','variants/nodemcu','tools/sdk/include','tools/sdk/lwip2/include','tools/sdk/libc/xtensa-lx106-elf/include','libraries/EEPROM'].map(dir=>'-I'+dir)]}
  ];
}
function translationUnit(model,count,suffixes=['A']) {
  const views=suffixes.map(suffix=>model.inspect(settings(count),suffix));
  const common=name=>views[0].section(name,'common');
  const instance=name=>views.map(view=>view.section(name,'instance')).join('\n');
  return [common('declare'),...views.map(view=>view.declarations),instance('declare'),common('function'),instance('function'),
    'void setup(){',common('setup'),instance('setup'),'}','void loop(){',common('loop'),instance('loop'),'}'].join('\n');
}
function compile(configs,unit,label) {
  for (const config of configs) {
    const result=spawnSync(config.compiler,[...config.args,'-fsyntax-only','-fdiagnostics-color=never','-x','c++','-'],
      {cwd:config.cwd,input:unit,encoding:'utf8',timeout:30000,windowsHide:true});
    assert.ifError(result.error);
    assert.equal(result.status,0,`${label} ${config.name}\n${result.stderr}`);
  }
}
function compareAlgorithm(win,model,count,sketch=source) {
  const view=model.inspect(settings(count),'A',true);
  let expected=win.extractFunctionBody(sketch,'loop').replace(/^\s*if\s*\(activeCount >= (\d+)\) ([^\n]+);\s*$/gm,
    (_,channel,assignment)=>count>=Number(channel)?assignment+';':'');
  expected=expected.replace(/^\s*out(\d+)\s*=.*;\s*$/gm,(line,channel)=>count>=Number(channel)?line:'');
  const actual=view.section('loop','instance')
    .replace(/^\s*long\s+__ino2ubi_numeric_\w+\s*=\s*\w+;\s*$/gm,'')
    .replace(/\b__ino2ubi_numeric_(\w+)\b/g,'$1').replace(/_A\b/g,'');
  const tokens=text=>Array.from(win.cppTokens(text),token=>token.text);
  const actualTokens=tokens(actual);
  while (actualTokens[0]==='{' && actualTokens.at(-1)==='}') {actualTokens.shift();actualTokens.pop();}
  assert.deepEqual(actualTokens,tokens(expected),`Execution sequence for count=${count}`);
}

(async()=>{
  const ui=await openApp();
  try {
    const {win,$}=ui;
    ui.code=source;
    ui.setBlockName('CascadeLine10');
    ui.setMultiple(false);
    ui.parse();
    assert.ok(!ui.status().error,ui.status().text);
    assert.doesNotMatch(ui.diagnostics(),/MULTI-RESOURCE/);
    const download=ui.generate();
    assert.ok(download,ui.status().text);
    const xml=await ui.readUbi(download), bytes=await ui.readBytes(download);
    const model=readModel(win,xml), configs=compileConfigs();
    assert.equal(model.conditions.length,9);
    assert.equal(model.defaults.activeCount,'5');
    const native=win.ino2ubiReverseParser.parse(bytes);
    assert.equal(native.diagnostics.length,0);
    const reverse=win.ino2ubiReverseProject;
    const nativeProject=reverse.project(native,reverse.choices(native)[0],{filename:'CascadeLine10_v15.ubi',core:'2.0.17'}).package;
    assert.ok(nativeProject,'Interconnected fragments must preserve their native layout');
    assert.equal(nativeProject.reverseImport.blockers.length,0);
    const reexport=win.ino2ubiNativePackage.build(JSON.parse(JSON.stringify(nativeProject)));
    assert.deepEqual(Buffer.from(reexport.bytes),Buffer.from(bytes));
    for (const count of [1,3,5,10]) {
      const view=model.inspect(settings(count));
      assert.deepEqual(view.inputs.filter(name=>/^fb\d+$/.test(name)),Array.from({length:count},(_,i)=>'fb'+(i+1)));
      assert.deepEqual(view.outputs.filter(name=>/^out\d+$/.test(name)),Array.from({length:count},(_,i)=>'out'+(i+1)));
      compareAlgorithm(win,model,count);
      compile(configs,translationUnit(model,count),`Cascade ${count}, single instance`);
      console.log(`PASS Cascade count=${count}: SIXX, full original loop token order, ESP32/ESP8266 C++`);
    }
    const json=await ui.readText(ui.saveProject());
    assert.equal(JSON.parse(json).code,source);
    const reopened=await openApp();
    try {
      await reopened.openProjectFile('CascadeLine10_v15.i2u.json',json);
      assert.ok(!reopened.status().error,reopened.status().text);
      const again=reopened.generate();
      assert.ok(again,reopened.status().text);
      assert.equal(stableXmlHash(win,await reopened.readUbi(again)),stableXmlHash(win,xml));
    } finally {reopened.close();}
    ui.setMultiple(true);
    ui.parse();
    assert.ok(!ui.status().error,ui.status().text);
    ui.$('btnCheckEsp32').click();
    assert.match(ui.diagnostics(),/MULTI-RESOURCE.*EEPROM/);
    const multipleDownload=ui.generate();
    assert.ok(multipleDownload,ui.status().text);
    const multiple=readModel(win,await ui.readUbi(multipleDownload));
    for (const count of [1,3,5,10]) {
      compareAlgorithm(win,multiple,count);
      compile(configs,translationUnit(multiple,count,['A','B']),`Cascade ${count}, two instances`);
    }
    console.log('PASS two-instance C++ at 1/3/5/10; existing EEPROM warning retained');
    const build=code=>win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,
      state:win.parseArduinoCode(code),source:code,allowMultipleInstances:true,
      setupCode:win.extractFunctionBody(code,'setup'),loopCode:win.extractFunctionBody(code,'loop')});
    const arraySource=source.replace('out2 = outInternal2;','out2 = outs[1];');
    const arrayModel=readModel(win,build(arraySource).xml);
    for (const count of [1,10]) {
      compareAlgorithm(win,arrayModel,count,arraySource);
      compile(configs,translationUnit(arrayModel,count),`direct array output ${count}`);
    }
    const localSource=`long count = 5; // par
bool fb2 = false; // in: fb2 | visible: count >= 2
bool out1 = false; // out
bool out2 = false; // out: out2 | visible: count >= 2
void setup() {}
void loop() {
  int value = 0;
  bool copied = false;
  if (count >= 2) copied = fb2;
  for (int i = 0; i < 3; ++i) { value += i; }
  { bool fb2 = true; if (fb2) value++; }
  out1 = copied;
  out2 = copied;
}`;
    const localModel=readModel(win,build(localSource).xml);
    for (const count of [1,3]) {
      const body=localModel.inspect(settings(count)).section('loop','instance');
      assert.match(body,/bool copied_A = false;/);
      assert.match(body,/out1_A = copied_A;/);
      assert.equal(body.includes('copied_A = fb2_A;'),count>=2); // declaration is also renamed inside its local scope
      compile(configs,translationUnit(localModel,count,['A','B']),`cross-fragment local ${count}`);
    }
    for (const guarded of ['if (count >= 2) pass(fb2, copied);','if (count >= 2) { copied = fb2; value += 1; }']) {
      const variant=localSource.replace('void setup()', 'void pass(bool from, bool &to) { to = from; }\nvoid setup()')
        .replace('if (count >= 2) copied = fb2;',guarded);
      const guardedModel=readModel(win,build(variant).xml);
      for (const count of [1,3]) compile(configs,translationUnit(guardedModel,count),`explicit guarded body ${count}`);
    }
    const guide=win.ino2ubiAiGuide.text;
    const guideStart=guide.indexOf('long activeCount = 5; // par: Активных каналов');
    const guideDeclarations=guide.slice(guideStart,guide.indexOf('void loop()',guideStart));
    const guideArrays=guide.indexOf('bool fbs[2] = {false};',guideStart);
    const guideSketch=guideDeclarations+guide.slice(guideArrays,guide.indexOf('\n\n•',guideArrays));
    const guideModel=readModel(win,build(guideSketch).xml);
    for (const count of [1,2]) compile(configs,translationUnit(guideModel,count),`AI guide array ${count}`);
    assert.throws(()=>build(localSource.replace('if (count >= 2) copied = fb2;',
      'if (count >= 2) copied = fb2; else copied = true;')),/visible:.*loop/);
    assert.throws(()=>build(localSource.replace('bool copied = false;', 'volatile bool copied = false;')),/visible:.*loop/);
    assert.throws(()=>build(localSource.replace('if (count >= 2) copied = fb2;',
      'if (count >= 2) { inside: copied = fb2; } goto inside;')),/visible:.*loop/);
    assert.throws(()=>build(source.replace('out1 = outInternal1;','out1 = fb2;')),/visible:.*out1/);
    assert.throws(()=>build(source.replace('out2 = outInternal2;','out2 = outs[10];')),/visible:.*loop/);
    assert.throws(()=>build(source.replace('out2 = outInternal2;','out2 = outs[validCount];')),/visible:.*loop/);
    assert.throws(()=>build(source.replace('out2 = outInternal2;','out2 = millis();')),/visible:.*loop/);
    assert.throws(()=>build(source.replace('fbInternal2 = fb2;','fbInternal2 = fb3;')),/fb3/);
    if (process.argv.includes('--write-examples')) {
      fs.writeFileSync(fixture+'.ubi',bytes);
      fs.writeFileSync(fixture+'.i2u.json',json);
    }
    console.log('PASS JSON reopen, byte-identical native export, array element, local scope/shadowing, explicit guarded bodies, negative cases');
  } finally {ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
