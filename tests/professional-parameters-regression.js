'use strict';

const assert = require('node:assert/strict');
const { indexScripts, loadWindow } = require('./lib/load.js');
const { parseUbi } = require('./lib/ubi.js');

const win=loadWindow([...indexScripts(),'roundtrip.js']);
const sketch=`#include <Arduino.h>
int threshold = 4; // par: Порог
bool switchFlag = true; // par
bool sharedFlag = true; // par
bool sharedChoice = false; // par
bool boolChoice = false; // par
int level = 2; // par
float gain = 2.5f; // par
String frame = "FRAME_A"; // par
String caption = "Control"; // par
int legacy = 1; // par
#define MODE "MODE_A" // par: Mode
int output = 0; // out
void setup() { applyFrame(frame); }
void loop() { output = threshold + level; applyCaption(caption); applyMode(MODE); }
`;
const state=win.parseArduinoCode(sketch);
const vars=state.variables;
Object.assign(vars.threshold,{species:'input',minimumValue:'0x1',maximumValue:8,
  folder:['Настройки','Числа'],description:'Диапазон\n<от 1 до 8>',descriptionFormat:'text',
  conditionType:'true',condition:'Visible controls'});
Object.assign(vars.switchFlag,{species:'checkbox',checkboxText:'Включить настройку'});
Object.assign(vars.sharedFlag,{scope:'common',species:'checkbox'});
Object.assign(vars.sharedChoice,{scope:'common',species:'checkbox',conditionType:'false',condition:'Shared visibility'});
Object.assign(vars.boolChoice,{species:'select',choices:[{value:true,label:'On'},{value:false,label:'Off'}]});
Object.assign(vars.level,{species:'select',folder:['Настройки','Числа'],
  choices:[{value:1,label:'Low'},{value:2,label:'High'}]});
Object.assign(vars.gain,{species:'input',minimumValue:0});
Object.assign(vars.frame,{species:'radio',isInsertWithoutBrackets:true,conditionType:'false',condition:'Visible controls',
  choices:[{value:'FRAME_A',label:'A'},{value:'FRAME_B',label:'B'}]});
Object.assign(vars.legacy,{choices:[{value:0,label:'Off'},{value:1,label:'On'}]});
const def=state.defines.find(x=>x.name==='MODE');
assert.ok(def && def.role==='parameter');
Object.assign(def,{species:'select',isInsertWithoutBrackets:true,
  choices:[{value:'MODE_A',label:'Mode A'},{value:'MODE_B',label:'Mode B'}]});

const options={
  template:win.ino2ubiProfessionalTemplate,source:sketch,state,name:'Parameter species',
  setupCode:win.extractFunctionBody(sketch,'setup'),loopCode:win.extractFunctionBody(sketch,'loop'),
  allowMultipleInstances:true,commonCode:{setup:'applyShared(sharedChoice);'},
  conditions:[
    {name:'Visible controls',parts:[{parameter:'switchFlag',value:true}]},
    {name:'Shared visibility',scope:'common',parts:[{parameter:'sharedFlag',value:true}]}
  ]
};
const build=(override={})=>win.ino2ubiProfessional.build({...options,...override});
const attr=(node,name)=>node?.getAttribute('sixx.'+name);
const type=node=>attr(node,'type');
const named=(node,name)=>Array.from(node.children).find(child=>attr(child,'name')===name);
const overrides=(name,override)=>({state:{...state,variables:{...vars,[name]:{...vars[name],...override}}}});

try {
  const {xml}=build();
  const ubi=parseUbi(win,xml);
  const nodes=Array.from(ubi.doc.getElementsByTagName('sixx.object'));
  const byId=new Map();
  for (const node of nodes) {
    const id=attr(node,'id'),ref=attr(node,'idref');
    if (id) {
      assert.ok(!byId.has(id),'duplicate object ID '+id);
      byId.set(id,node);
    }
    if (ref) assert.ok(byId.has(ref),'missing or forward reference '+ref);
  }
  const deref=node=>attr(node,'idref')?byId.get(attr(node,'idref')):node;
  const field=(node,name)=>deref(named(node,name));
  const value=(node,name)=>field(node,name)?.textContent;
  const children=(node,name)=>Array.from(field(node,name).children,deref);
  const params=new Map(nodes.filter(node=>type(node)==='UserCodeMultiBlockStandartParametr')
    .map(p=>[value(p,'name'),p]));
  const species=name=>field(params.get(name),'parametrSpecies');
  const mode=name=>type(species(name));
  const choices=(name,collection)=>children(species(name),collection).map(choice=>[
    value(choice,'text'),type(field(choice,'value')),value(choice,'value'),type(field(choice,'isDefault'))
  ]);
  const expected={
    input:'UserCodeMultiBlockInputFieldParametrSpecies',
    select:'UserCodeMultiBlockComboBoxParametrSpecies',
    radio:'UserCodeMultiBlockRadioButtonParametrSpecies',
    checkbox:'UserCodeMultiBlockCheckBoxParametrSpecies'
  };
  assert.equal(mode('Порог'),expected.input);
  assert.equal(value(species('Порог'),'minimumValue'),'1');
  assert.equal(value(species('Порог'),'maximumValue'),'8');
  assert.equal(type(field(species('Порог'),'minimumValue')),'SmallInteger');
  assert.equal(type(field(species('gain'),'defaultValue')),'Float');
  assert.equal(type(field(species('gain'),'minimumValue')),'SmallInteger');
  assert.equal(mode('switchFlag'),expected.checkbox);
  assert.equal(value(species('switchFlag'),'text'),'Включить настройку');
  assert.equal(type(field(species('switchFlag'),'isEnabledByDefault')),'True');
  assert.equal(type(field(species('sharedChoice'),'isEnabledByDefault')),'False');
  assert.equal(mode('boolChoice'),expected.select);
  assert.deepEqual(choices('boolChoice','choices'),[]);
  assert.deepEqual(choices('boolChoice','booleanChoices'),[
    ['On','True','','False'],['Off','False','','True']
  ]);
  assert.equal(mode('level'),expected.select);
  assert.deepEqual(choices('level','choices'),[
    ['Low','SmallInteger','1','False'],['High','SmallInteger','2','True']
  ]);
  assert.equal(mode('frame'),expected.radio);
  assert.deepEqual(choices('frame','choices'),[
    ['A','String','FRAME_A','True'],['B','String','FRAME_B','False']
  ]);
  assert.equal(mode('Mode'),expected.select);
  assert.equal(mode('legacy'),expected.radio);
  assert.equal(type(field(params.get('frame'),'isInsertWithoutBrackets')),'True');
  assert.equal(type(field(params.get('Mode'),'isInsertWithoutBrackets')),'True');
  assert.equal(type(field(params.get('caption'),'isInsertWithoutBrackets')),'False');

  const library=field(ubi.inst,'instanceParametrsLibrary');
  const folder=children(library,'items').find(n=>type(n)==='UserCodeMultiBlockLibraryesFolder');
  assert.equal(value(folder,'name'),'Настройки');
  const nested=children(folder,'items')[0];
  assert.equal(value(nested,'name'),'Числа');
  assert.equal(field(nested,'library'),library);
  assert.deepEqual(children(nested,'items'),[params.get('Порог'),params.get('level')]);
  const common=field(ubi.inst,'commonParametrsLibrary');
  assert.deepEqual(children(common,'items'),[params.get('sharedFlag'),params.get('sharedChoice')]);
  const description=field(params.get('Порог'),'description');
  assert.equal(type(description),'Text');
  const descriptionText=value(description,'string');
  assert.equal(descriptionText,'Диапазон\n<от 1 до 8>');
  const runs=field(description,'runs');
  assert.equal(children(runs,'runs')[0].textContent,String(descriptionText.length));
  assert.equal(type(children(runs,'values')[0]),'UndefinedObject');

  const visible=params.get('Порог'), opposite=params.get('frame');
  assert.equal(value(visible,'conditionType'),'true');
  assert.equal(value(opposite,'conditionType'),'false');
  assert.equal(type(field(visible,'conditionIsAvalible')),'True');
  assert.equal(field(visible,'condition'),field(opposite,'condition'));
  assert.equal(value(field(params.get('sharedChoice'),'condition'),'name'),'Shared visibility');
  assert.equal(type(named(opposite,'condition')),'UserCodeMultiBlockCondition');
  assert.ok(attr(named(visible,'condition'),'idref'));
  assert.equal(value(params.get('caption'),'conditionType'),'none');
  assert.equal(named(params.get('caption'),'condition'),undefined);
  assert.equal(type(field(params.get('caption'),'description')),'String');
  assert.equal(value(params.get('caption'),'description'),'');
  assert.deepEqual(children(field(ubi.inst,'userDataParametrsView'),'items')
    .map(item=>field(item,'object')).filter(Boolean).length,params.size);
  const tags=nodes.filter(n=>type(n)==='UserCodeMultiBlockUseInCodeStandartParametrTag');
  assert.ok(tags.some(tag=>field(tag,'object')===params.get('frame')));
  assert.ok(tags.some(tag=>field(tag,'object')===params.get('sharedChoice')));
  assert.match(ubi.section('setup','display','instance'),/applyFrame\(<PAR:frame>\)/);
  assert.match(ubi.section('loop','display','instance'),/applyMode\(<PAR:Mode>\)/);
  assert.match(ubi.section('loop','display','instance'),/String __ino2ubi_string_caption = <PAR:caption>/);
  assert.match(ubi.section('setup','display','common'),/<PAR:sharedChoice>/);
  assert.deepEqual([...win.ino2ubiRoundtrip.compareProfessional(xml,sketch,state,false).errors],[]);

  assert.throws(()=>build(overrides('threshold',{minimumValue:5})),/вне заданных границ/);
  assert.throws(()=>build(overrides('caption',{minimumValue:1})),/несовместимые свойства/);
  assert.throws(()=>build(overrides('level',{species:'checkbox'})),/несовместимые свойства/);
  assert.throws(()=>build(overrides('caption',{species:'array'})),/неподтверждённая разновидность/);
  assert.throws(()=>build(overrides('threshold',{isInsertWithoutBrackets:true})),/несовместимые свойства/);
  assert.throws(()=>build(overrides('sharedChoice',{condition:'Visible controls'})),/недоступно условие видимости/);
  assert.throws(()=>build(overrides('switchFlag',{conditionType:'true',condition:'Visible controls'})),/цикл видимости/);
  assert.throws(()=>build({...overrides('threshold',{condition:'Unknown'})}),/недоступно условие видимости/);
  const unusedState={variables:{
    privateValue:{role:'parameter',type:'int',default:2},
    commonValue:{role:'parameter',type:'int',default:3,scope:'common'}
  }};
  const unusedUbi=parseUbi(win,build({state:unusedState,conditions:[],commonCode:{},setupCode:'',loopCode:''}).xml);
  const commonParam=named(named(named(unusedUbi.inst,'commonParametrsLibrary'),'items').children[0],'type');
  const privateParam=named(named(named(unusedUbi.inst,'instanceParametrsLibrary'),'items').children[0],'type');
  assert.equal(type(commonParam),'IntegerDataType class');
  assert.equal(attr(privateParam,'idref'),attr(commonParam,'id'));

  const packageUbi=parseUbi(win,build({
    name:'Parameter descriptions package',
    conditions:[],commonCode:{},
    parameters:{packageLimit:{type:'int',default:3,description:'Предел\r\nпакета',descriptionFormat:'string'}},
    blocks:['Main','Other'].map(name=>({name,source:'void setup() {}\nvoid loop() {}'}))
  }).xml);
  const main=named(packageUbi.doc.documentElement,'mainBlock');
  const packageParam=named(named(main,'commonParametrsLibrary'),'items').firstElementChild;
  const packageDescription=named(packageParam,'description');
  assert.equal(type(packageDescription),'Text');
  const packageText=named(packageDescription,'string').textContent;
  assert.equal(packageText,'Предел\nпакета');
  assert.equal(named(named(packageDescription,'runs'),'runs').firstElementChild.textContent,String(packageText.length));
  console.log('PASS Professional parameter species, properties, scope, visibility, tags and backward SIXX references');
} finally {
  win.close();
}
