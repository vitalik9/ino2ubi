'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui.js');
const { cppSyntax, parseUbi, stableXmlHash } = require('./lib/ubi.js');

const channels = Array.from({length:9},(_,i)=>i+1);
const names = prefix=>channels.map(number=>prefix+number);
const sourceSketch = `bool UseInput = false; // par
int Value = 7; // par
int Signal = 0; // in
int Result = 0; // out
void setup() {}
void loop() {}
`;
const countSketch = [
  'int Channels = 3; // par',
  ...channels.flatMap(i=>[`int In${i} = 0; // in`,`int Out${i} = 0; // out`,`int Bias${i} = 0; // par`]),
  'void setup() {}','void loop() {}',''
].join('\n');

function controls(ui) {
  const {$,win}=ui;
  const form=$('generationEditor');
  const field=name=>Array.from(form.querySelectorAll('label')).find(label=>label.firstChild.textContent===name).control;
  const change=(label,value)=>{
    const control=field(label);
    control.value=value;
    assert.equal(control.value,value,label);
    control.dispatchEvent(new win.Event('change',{bubbles:true}));
  };
  const choose=(label,values)=>{
    const control=field(label);
    for (const option of control.options) option.selected=values.includes(option.value);
    assert.deepEqual(Array.from(control.selectedOptions,option=>option.value),values);
  };
  const press=text=>Array.from(form.querySelectorAll('button')).find(button=>button.textContent===text).click();
  const save=()=>{press('Сохранить'); assert.ok(form.hidden,$('generationStatus').textContent);};
  return {field,change,choose,press,save};
}

function readModel(win,xml) {
  const {doc,inst}=parseUbi(win,xml);
  const attr=(node,key)=>node?.getAttribute('sixx.'+key);
  const all=Array.from(doc.getElementsByTagName('sixx.object'));
  const ids=new Map();
  for (const node of all) {
    const id=attr(node,'id');
    const ref=attr(node,'idref');
    if (ref) assert.ok(ids.has(ref),'missing or forward SIXX reference '+ref);
    if (id) { assert.ok(!ids.has(id)); ids.set(id,node); }
  }
  const resolve=node=>ids.get(attr(node,'idref')) || node;
  const field=(node,name)=>resolve(Array.from(node.children).find(child=>attr(child,'name')===name));
  const value=(node,name)=>field(node,name)?.textContent;
  const library=(name)=>Array.from(field(field(inst,name),'items').children,resolve);
  const type=node=>attr(node,'type');
  const conditions=library('instanceConditionsLibrary');
  const evaluate=(condition,setting)=>{
    assert.ok(conditions.includes(condition));
    const expression=Array.from(field(condition,'conditionParts').children,resolve);
    assert.equal(expression.length,3);
    const comparison=expression[1];
    assert.equal(type(comparison),'UserCodeMultiBlockSubCondition');
    assert.equal(type(field(comparison,'isNot')),'False');
    const param=field(field(comparison,'operand'),'object');
    const valueNode=field(comparison,'value');
    const selected=setting[value(param,'name')];
    if (type(field(comparison,'operator')).endsWith('MoreOrEqualOperator class')) return selected>=Number(valueNode.textContent);
    assert.match(type(field(comparison,'operator')),/EqualOperator class$/);
    return selected===(type(valueNode)==='True');
  };
  const active=(node,setting)=>{
    const mode=value(node,'conditionType');
    return mode==='none' || evaluate(field(node,'condition'),setting)===(mode==='true');
  };
  const params=all.filter(node=>type(node)==='UserCodeMultiBlockStandartParametr');
  const parts=all.filter(node=>type(node)==='UserCodeMultiBlockCodePartsInstance');
  const inspect=(setting,suffix='_UID')=>{
    const visible=nodes=>nodes.filter(node=>active(node,setting));
    const inputs=visible(library('inputsLibrary'));
    const outputs=visible(library('outputsLibrary'));
    const parameters=visible(params);
    const available=new Set([...inputs,...outputs,...parameters]);
    const body=visible(parts).filter(node=>value(node,'section')==='loop').map(part=>{
      return Array.from(field(part,'codeText').children,item=>{
        const content=field(item,'value');
        if (value(item,'type')==='plainText') return content.textContent;
        const target=field(content,'object');
        if (type(content)==='UserCodeMultiBlockUseInCodeUUIDTag') {
          assert.equal(target,inst);
          return suffix;
        }
        assert.ok(available.has(target),'active tag of hidden object: '+value(target,'name'));
        return value(target,'name');
      }).join('');
    }).join('\n');
    return {inputs:inputs.map(node=>value(node,'name')),outputs:outputs.map(node=>value(node,'name')),
      params:parameters.map(node=>value(node,'name')),body};
  };
  return {inspect, params, field, value};
}

async function capture(ui,file) {
  const download=ui.generate();
  assert.equal(download?.name,file+'.ubi',ui.status().text);
  const xml=await ui.readUbi(download);
  const fixture=path.join(__dirname,'..','examples',download.name);
  if (process.argv.includes('--write-examples')) fs.writeFileSync(fixture,await ui.readBytes(download),{flag:'wx'});
  const bytes=fs.readFileSync(fixture);
  assert.deepEqual([...bytes.subarray(0,2)],[255,254]);
  const historical=parseUbi(ui.win,bytes.subarray(2).toString('utf16le')).doc;
  // The fixtures predate matching FLProg's availability flag for unconditional contacts.
  for (const node of historical.getElementsByTagName('sixx.object')) {
    if (node.getAttribute('sixx.type')!=='UserCodeMultiBlockInputOutput') continue;
    const field=name=>Array.from(node.children).find(child=>child.getAttribute('sixx.name')===name);
    if (field('conditionType')?.textContent==='none') field('conditionIsAvalible').setAttribute('sixx.type','False');
  }
  assert.equal(stableXmlHash(ui.win,new ui.win.XMLSerializer().serializeToString(historical)),stableXmlHash(ui.win,xml));
  return xml;
}

async function run() {
  const ui=await openApp();
  const {$,win}=ui;
  const c=controls(ui);
  const snapshot=()=>ui.readText(ui.saveProject());
  const start=(source,name)=>{
    $('btnClear').click();
    ui.code=source;
    ui.setBlockName(name);
    ui.parse();
    assert.ok(!ui.status().error,ui.status().text);
    win.document.querySelector('[data-tab="generation"]').click();
  };
  try {
    start(sourceSketch,'stage14_2_4_source');
    $('addValueSourceGroup').click();
    c.field('Имя группы').value='Signal source';
    c.change('Параметр управления','UseInput');
    c.change('Параметр значения','Value');
    c.change('Вход значения','Signal');
    const before=await snapshot();
    c.field('Шаблон C++').value='Result = @value@ + Signal;';
    c.press('Сохранить');
    assert.match($('generationStatus').textContent,/скрытый контакт или параметр «Signal»/);
    assert.equal(await snapshot(),before);
    c.field('Шаблон C++').value='Result = @value@;';
    c.save();
    const sourceXml=await capture(ui,'stage14_2_4_source');
    const sourceModel=readModel(win,sourceXml);
    for (const UseInput of [false,true]) {
      const model=sourceModel.inspect({UseInput});
      assert.deepEqual(model.inputs,UseInput?['Signal']:[]);
      assert.deepEqual(model.params.sort(),UseInput?['UseInput']:['UseInput','Value']);
      assert.match(model.body,UseInput?/Result = Signal;/:/Result = Value;/);
    }
    const sourceGroup=JSON.parse(await snapshot()).parsed.visibilityGroups[0];
    const macroSketch=sourceSketch.replace('int Value = 7; // par','#define Value 7 // par');
    const macroState=win.parseArduinoCode(macroSketch);
    macroState.visibilityGroups=[sourceGroup];
    const macroXml=win.ino2ubiProfessional.build({name:'Macro value',template:win.ino2ubiProfessionalTemplate,
      state:macroState,source:macroSketch,setupCode:'',loopCode:''}).xml;
    assert.match(readModel(win,macroXml).inspect({UseInput:false}).body,/Result = Value;/);
    const groupedState=win.parseArduinoCode(sourceSketch);
    groupedState.visibilityGroups=[{...sourceGroup,source:'Result = @value@ + SharedValue;'}];
    assert.throws(()=>win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,
      parameters:{SharedFlag:{type:'bool',default:false},SharedValue:{type:'int',default:10,
        conditionType:'true',condition:'Shared enabled'}},
      conditions:[{name:'Shared enabled',parts:[{parameter:'SharedFlag',value:true}]}],
      blocks:[{name:'Grouped',state:groupedState,source:sourceSketch}]}),/скрытый контакт или параметр «SharedValue»/);

    start(countSketch,'stage14_2_4_count');
    $('addChannelCountGroup').click();
    c.field('Имя группы').value='Channels';
    c.change('Параметр управления','Channels');
    c.choose('Входы',names('In'));
    c.choose('Выходы',names('Out'));
    c.choose('Параметры каналов',names('Bias'));
    c.field('Шаблон C++').value='@output@ = @input@ + @parameter@;';
    c.save();
    const countXml=await capture(ui,'stage14_2_4_count');
    const countModel=readModel(win,countXml);
    const controller=countModel.params.find(node=>countModel.value(node,'name')==='Channels');
    const species=countModel.field(controller,'parametrSpecies');
    assert.deepEqual(['minimumValue','maximumValue','defaultValue'].map(key=>countModel.value(species,key)),['0','9','3']);
    for (const Channels of [0,1,3,9]) {
      const model=countModel.inspect({Channels});
      for (const [key,prefix] of [['inputs','In'],['outputs','Out'],['params','Bias']])
        assert.deepEqual(model[key].filter(name=>name!=='Channels').sort(),names(prefix).slice(0,Channels));
      assert.equal((model.body.match(/Out\d+ = In\d+ \+ Bias\d+;/g)||[]).length,Channels);
      const declarations=[...model.inputs,...model.outputs,...model.params].map(name=>`int ${name}=0;`).join('\n');
      const syntax=await cppSyntax(`${declarations}\nvoid loop(){\n${model.body.replace(/\{\s*\}/g,'')}\n}`);
      assert.deepEqual(syntax.problems,[],JSON.stringify({Channels,declarations,body:model.body}));
    }

    const saved=await snapshot();
    const repeatState=JSON.parse(saved).parsed;
    repeatState.visibilityGroups[0].source='int reading = @input@; @output@ = reading + @parameter@;';
    const repeatXml=win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,
      state:repeatState,source:countSketch,setupCode:'',loopCode:'',allowMultipleInstances:true}).xml;
    assert.equal(parseUbi(win,repeatXml).isUseItOnce,false);
    const repeatModel=readModel(win,repeatXml);
    const firstInstance=repeatModel.inspect({Channels:3},'First');
    const secondInstance=repeatModel.inspect({Channels:1},'Second');
    assert.deepEqual(firstInstance.outputs,['Out1','Out2','Out3']);
    assert.deepEqual(secondInstance.outputs,['Out1']);
    for (const [model,suffix,count] of [[firstInstance,'First',3],[secondInstance,'Second',1]]) {
      const scoped=new RegExp(`\\{\\s*int reading_${suffix} = In\\d+; Out\\d+ = reading_${suffix} \\+ Bias\\d+;\\s*\\}`,'g');
      assert.equal((model.body.match(scoped)||[]).length,count,model.body);
    }
    const restored=await openApp();
    try {
      await restored.openProjectFile('channels.i2u.json',saved);
      const exportAgain=restored.generate();
      assert.ok(exportAgain,restored.status().text);
      assert.equal(stableXmlHash(win,await restored.readUbi(exportAgain)),stableXmlHash(win,countXml));
      restored.$('generationVisibilityGroups').querySelector('button').click();
      const edit=controls(restored);
      assert.equal(edit.field('Шаблон C++').value,'@output@ = @input@ + @parameter@;');
      edit.choose('Входы',names('In').slice(0,3));
      edit.choose('Выходы',names('Out').slice(0,3));
      edit.choose('Параметры каналов',names('Bias').slice(0,3));
      edit.save();
      const smaller=readModel(win,await restored.readUbi(restored.generate()));
      const quantity=smaller.params.find(node=>smaller.value(node,'name')==='Channels');
      assert.equal(smaller.value(smaller.field(quantity,'parametrSpecies'),'maximumValue'),'3');
      assert.match(smaller.inspect({Channels:3}).body,/Out3 = In3 \+ Bias3;/);
      assert.doesNotMatch(smaller.inspect({Channels:3}).body,/Out4 =/);
    } finally { restored.close(); }

    ui.code=countSketch.replace('void loop() {}','void loop() { Out9 = In9; }');
    ui.parse();
    assert.match(ui.status().text,/скрытый контакт или параметр/);
    ui.code=countSketch+'// Repeat parse\n';
    ui.parse();
    assert.ok(!ui.status().error,ui.status().text);
    assert.deepEqual(JSON.parse(await snapshot()).parsed.visibilityGroups,JSON.parse(saved).parsed.visibilityGroups);

    $('togglePackage').click();
    $('addPackageBlock').click();
    await ui.openProjectFile('second.ino','void setup() {}\nvoid loop() {}');
    const packageDownload=ui.generate();
    assert.ok(packageDownload,ui.status().text);
    const packageXml=await ui.readUbi(packageDownload);
    assert.equal(readModel(win,packageXml).inspect({Channels:3}).outputs.length,3);
    assert.equal(JSON.parse(await snapshot()).package.blocks.length,2);
  } finally { ui.close(); }
  console.log('PASS source selection and channel groups, active SIXX tags, project roundtrip and two manual UBI examples');
}

run().catch(error=>{console.error(error); process.exitCode=1;});
