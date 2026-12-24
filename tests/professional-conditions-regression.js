'use strict';

const assert = require('node:assert/strict');
const { loadProduction, exportBlock } = require('./lib/load.js');

const win = loadProduction();
const source = `#include <Arduino.h>
bool ready = false; // in
int result = 0; // out
int limit = 1; // par
int libraryValue = 5; // par
bool blocked = false; // par
String label = "basic"; // par
bool sharedFlag = true; // par
int state = 0; // variable
void setup() { state = 1; }
void loop() { if (ready) result = state++; }
`;
const state = win.parseArduinoCode(source);
state.variables.sharedFlag.scope = 'common';
const compare = (parameter, value, operator = '==', not = false) => ({ parameter, value, operator, not });
const conditions = [
  { name: 'Shared feature', scope: 'common', parts: [compare('sharedFlag', true)] },
  { name: 'Fast mode', parts: [compare('limit', 2, '>='), 'and', compare('blocked', true, '==', true)] },
  { name: 'Label match', parts: [compare('label', ' A & B ')] },
  { name: 'Unused', parts: [compare('libraryValue', 5), 'and', compare('blocked', false), 'and', compare('limit', 1)] }
];
const codeParts = [
  { scope:'common', section:'declare', position:'start', name:'Shared include', source:'#include <Feature.h>',
    conditionType:'true', condition:'Shared feature' },
  { scope:'common', section:'setup', position:'start', name:'Shared fallback', source:'initFallback();',
    conditionType:'false', condition:'Shared feature' },
  { section:'declare', name:'Declarations', source:'int instanceMode = limit;',
    conditionType:'none' },
  { section:'setup', position:'start', name:'Fast setup', source:'state += 2;',
    conditionType:'true', condition:'Fast mode' },
  { section:'loop', position:'insert', name:'Slow fallback', source:'state += 3;',
    conditionType:'false', condition:'Fast mode' },
  { section:'loop', name:'Label output', source:'result = state;',
    conditionType:'true', condition:'Label match' },
  { section:'loop', name:'Shared from instance', source:'state += 4;',
    conditionType:'true', condition:'Shared feature' }
];
const options = {
  template:win.ino2ubiProfessionalTemplate, state, source, name:'Conditional export',
  setupCode:win.extractFunctionBody(source,'setup'), loopCode:win.extractFunctionBody(source,'loop'),
  allowMultipleInstances:true, conditions, codeParts
};
const attr = (node, key) => node?.getAttribute('sixx.'+key);
const named = (node, name) => Array.from(node.children).find(child => attr(child,'name') === name);
const build = overrides => win.ino2ubiProfessional.build({...options,...overrides});
const read = xml => {
  const doc=new win.DOMParser().parseFromString(xml,'application/xml');
  assert.equal(doc.querySelector('parsererror'),null);
  const nodes=Array.from(doc.getElementsByTagName('sixx.object'));
  const byId=new Map();
  for (const node of nodes) {
    const id=attr(node,'id'), ref=attr(node,'idref');
    if (id) {
      assert.ok(!byId.has(id),'duplicate SIXX id '+id);
      byId.set(id,node);
    }
    if (ref) assert.ok(byId.has(ref),'missing or forward SIXX idref '+ref);
  }
  const deref=node => attr(node,'idref')?byId.get(attr(node,'idref')):node;
  const field=(node,name)=>deref(named(node,name));
  const value=(node,name)=>field(node,name)?.textContent;
  const type=node=>attr(node,'type');
  const all=typeName=>nodes.filter(node=>type(node)===typeName);
  return {field,value,type,all,deref};
};
const tag='UserCodeMultiBlockUseInCodeStandartParametrTag';
const andType='UserCodeMultiBlockConditionOperator';
const equalType='UserCodeMultiBlockSubConditionEqualOperator class';
const greaterType='UserCodeMultiBlockSubConditionMoreOrEqualOperator class';
const conditionClass='UserCodeMultiBlockCondition';
const partClass='UserCodeMultiBlockCodePartsInstance';

try {
  const { xml }=build();
  const {field,value,type,all,deref}=read(xml);
  const inst=all('UserCodeMultiBlockBlockInstance')[0];
  const entries=name=>Array.from(field(field(inst,name),'items').children);
  const commonEntries=entries('commonConditionsLibrary');
  const privateEntries=entries('instanceConditionsLibrary');
  const names=list=>list.map(ref=>value(deref(ref),'name'));
  assert.deepEqual(names(commonEntries),['Shared feature']);
  assert.deepEqual(names(privateEntries),['Fast mode','Label match','Unused']);
  assert.ok(commonEntries.every(ref=>attr(ref,'idref')));
  assert.ok(privateEntries.slice(0,2).every(ref=>attr(ref,'idref')));
  assert.equal(type(privateEntries[2]),conditionClass);
  assert.equal(all(conditionClass).length,conditions.length);

  const parts=new Map(all(partClass).map(node=>[value(node,'codeName'),node]));
  const node=name=>parts.get(name);
  const conditionOf=name=>field(node(name),'condition');
  for (const [name,mode] of [['Shared include','true'],['Shared fallback','false'],['Fast setup','true'],
    ['Slow fallback','false'],['Label output','true'],['Shared from instance','true'],['Declarations','none']]) {
    assert.equal(value(node(name),'conditionType'),mode);
    if (mode==='none') {
      assert.equal(conditionOf(name),undefined);
      assert.equal(field(node(name),'conditionIsAvalible'),undefined);
    } else {
      assert.equal(type(conditionOf(name)),conditionClass);
      assert.equal(type(field(node(name),'conditionIsAvalible')),'True');
    }
  }
  assert.equal(type(named(node('Fast setup'),'condition')),conditionClass);
  assert.equal(type(named(node('Shared include'),'condition')),conditionClass);
  assert.ok(attr(named(node('Slow fallback'),'condition'),'idref'));
  assert.equal(conditionOf('Slow fallback'),conditionOf('Fast setup'));
  assert.equal(conditionOf('Shared fallback'),conditionOf('Shared include'));
  assert.equal(conditionOf('Shared from instance'),conditionOf('Shared include'));
  assert.equal(value(node('Slow fallback'),'position'),'insert');
  assert.equal(attr(node('Slow fallback').parentNode.parentNode,'name'),'inseptPart');
  assert.equal(type(field(node('Shared include'),'isCommon')),'True');
  assert.equal(type(field(node('Fast setup'),'isCommon')),'False');
  const includeText=field(node('Shared include'),'codeText').children[0];
  assert.equal(value(includeText,'value'),'#include <Feature.h>\n');

  const fast=Array.from(field(conditionOf('Fast setup'),'conditionParts').children);
  assert.deepEqual(fast.map(type),[andType,'UserCodeMultiBlockSubCondition',andType,'UserCodeMultiBlockSubCondition',andType]);
  assert.deepEqual([value(fast[0],'operator'), value(fast[2],'operator'), value(fast[4],'operator')],
    [undefined,'and',undefined]);
  const numeric=fast[1], negative=fast[3];
  assert.equal(type(field(numeric,'operator')),greaterType);
  assert.equal(type(field(negative,'operator')),equalType);
  assert.equal(type(field(numeric,'value')),'SmallInteger');
  assert.equal(value(numeric,'value'),'2');
  assert.equal(type(field(negative,'value')),'True');
  assert.equal(type(field(negative,'isNot')),'True');
  assert.equal(type(field(negative,'tagIsAvalible')),'True');
  assert.equal(type(field(numeric,'valueType')),'IntegerDataType class');
  assert.equal(type(field(negative,'valueType')),'BooleanDataType class');
  const target=sub=>field(field(sub,'operand'),'object');
  assert.equal(type(field(numeric,'operand')),tag);
  assert.equal(target(numeric),deref(entries('instanceParametrsLibrary')[0]));
  const sharedSub=field(conditionOf('Shared include'),'conditionParts').children[1];
  assert.equal(target(sharedSub),deref(entries('commonParametrsLibrary')[0]));
  assert.equal(type(named(field(sharedSub,'operand'),'object')),'UserCodeMultiBlockStandartParametr');
  const unusedParts=field(privateEntries[2],'conditionParts').children;
  const unusedSub=unusedParts[1];
  assert.ok(attr(named(field(unusedSub,'operand'),'object'),'idref'));
  assert.equal(value(target(unusedSub),'name'),'libraryValue');
  assert.ok(attr(named(unusedParts[4],'operator'),'idref'));
  assert.equal(field(unusedParts[4],'operator'),field(fast[2],'operator'));
  assert.equal(value(field(conditionOf('Label output'),'conditionParts').children[1],'value'),' A & B ');
  assert.equal(all(equalType).length,1);
  assert.equal(all(greaterType).length,1);

  // Exercise the encoded modes with different settings for two instances.
  function emitted(part, settings) {
    const mode=value(part,'conditionType');
    if (mode==='none') return true;
    const subconditions=Array.from(field(field(part,'condition'),'conditionParts').children)
      .filter(el=>type(el)!==andType);
    const matches=subconditions.every(sub=>{
      const actual=settings[value(target(sub),'name')], recorded=field(sub,'value');
      const literal=type(recorded)==='True'?true:type(recorded)==='False'?false:
        type(recorded)==='SmallInteger'?Number(recorded.textContent):recorded.textContent;
      const compared=type(field(sub,'operator'))===greaterType?actual>=literal:actual===literal;
      return type(field(sub,'isNot'))==='True'?!compared:compared;
    });
    return matches===(mode==='true');
  }
  const fastSettings={limit:3,blocked:false,sharedFlag:true,label:' A & B '};
  const slowSettings={...fastSettings,blocked:true};
  assert.ok(emitted(node('Fast setup'),fastSettings) && !emitted(node('Fast setup'),slowSettings));
  assert.ok(!emitted(node('Slow fallback'),fastSettings) && emitted(node('Slow fallback'),slowSettings));
  assert.ok(emitted(node('Declarations'),{}));
  assert.ok(emitted(node('Shared include'),fastSettings) && emitted(node('Shared fallback'),{sharedFlag:false}));
  assert.ok(all('UserCodeMultiBlockUseInCodeUUIDTag').length>0);

  const ordinary=exportBlock(win,source);
  assert.deepEqual(ordinary.errors,[]);
  const old=read(ordinary.xml);
  assert.equal(old.all(conditionClass).length,0);
  assert.ok(old.all(partClass).every(part=>old.value(part,'conditionType')==='none'));
  const oldTemplate=new win.DOMParser().parseFromString(options.template,'application/xml');
  for (const name of ['commonConditionsLibrary','instanceConditionsLibrary']) {
    oldTemplate.querySelector('[sixx\\.name="'+name+'"]').remove();
  }
  const oldResult=build({template:new win.XMLSerializer().serializeToString(oldTemplate),
    conditions:[],codeParts:[]});
  assert.equal(read(oldResult.xml).all(conditionClass).length,0);

  const invalidParts = spec=>[{...codeParts[3],...spec}];
  assert.throws(()=>build({codeParts:invalidParts({condition:'Missing'})}),/условие недоступно/);
  assert.throws(()=>build({codeParts:invalidParts({scope:'common',source:'noop();'})}),/условие недоступно/);
  assert.throws(()=>build({codeParts:invalidParts({conditionType:'none'})}),/неверный фрагмент/);
  assert.throws(()=>build({codeParts:invalidParts({conditionType:true})}),/неверный фрагмент/);
  assert.throws(()=>build({conditions:[conditions[0],conditions[0]]}),/повторное определение/);
  assert.throws(()=>build({conditions:[{...conditions[0],parts:[compare('limit',1)]}]}),/недоступен параметр/);
  assert.throws(()=>build({conditions:[{...conditions[1],parts:[compare('limit',1),'xor',compare('limit',2)]}]}),/логический оператор/);
  assert.throws(()=>build({conditions:[{...conditions[1],parts:[compare('limit',1,'<')]}]}),/неподдерживаемое сравнение/);

  const extendedSource=source.replace('void setup()',`byte mode = 1; // par
char command = 'P'; // par
void setup()`);
  const extendedState=win.parseArduinoCode(extendedSource);
  const markerGroup={parts:[compare('command','P'),'or',compare('command','A')]};
  const rangeGroup={not:true,parts:[compare('mode',5,'>'),'or',compare('mode',2,'<=')]};
  const extendedCondition={name:'Advanced',parts:[markerGroup,'and',rangeGroup,'or',compare('limit',1,'!=')]};
  extendedState.variables.label.condition='Advanced';
  extendedState.variables.label.conditionType='true';
  const advanced=build({
    source:extendedSource,state:extendedState,conditions:[extendedCondition],
    codeParts:invalidParts({condition:'Advanced'})
  });
  const parsed=read(advanced.xml);
  const fields=parsed.field, values=parsed.value, types=parsed.type;
  const partsOf=parent=>Array.from(fields(parent,'conditionParts').children,parsed.deref);
  const groupType='UserCodeMultiBlockConditionGroup';
  const groupFields=['id','name','conditionParts','isNot'];
  const [leading,marker,and,range,or,last,trailing]=partsOf(parsed.all(conditionClass)[0]);
  assert.deepEqual([leading,marker,and,range,or,last,trailing].map(types),
    [andType,groupType,andType,groupType,andType,'UserCodeMultiBlockSubCondition',andType]);
  assert.deepEqual([leading,and,or,trailing].map(n=>values(n,'operator')),[undefined,'and','or',undefined]);
  for (const group of [marker,range]) {
    assert.deepEqual(Array.from(group.children,n=>attr(n,'name')),groupFields);
    assert.equal(values(group,'name'),'');
    const [start,first,join,second,end]=partsOf(group);
    assert.deepEqual([start,join,end].map(types),[andType,andType,andType]);
    assert.deepEqual([start,join,end].map(n=>values(n,'operator')),[undefined,'or',undefined]);
    assert.equal(fields(join,'operator'),fields(or,'operator'));
    assert.ok([first,second].every(n=>types(n)==='UserCodeMultiBlockSubCondition'));
  }
  assert.deepEqual([marker,range].map(n=>types(fields(n,'isNot'))),['False','True']);
  const [,p,,a]=partsOf(marker);
  assert.deepEqual([p,a].map(n=>values(n,'value')),['P','A']);
  assert.equal(types(fields(p,'value')),'String');
  assert.equal(types(fields(p,'valueType')),'CharDataType class');
  const [,more,,lessEqual]=partsOf(range);
  assert.deepEqual([more,lessEqual,last].map(n=>types(fields(n,'operator'))),[
    'UserCodeMultiBlockSubConditionMoreOperator class',
    'UserCodeMultiBlockSubConditionLessOrEqualOperator class',
    'UserCodeMultiBlockSubConditionNotEqualOperator class'
  ]);
  assert.equal(types(fields(more,'valueType')),'IntegerDataType class');
  assert.equal(types(fields(fields(fields(more,'operand'),'object'),'type')),'ByteDataType class');
  assert.equal(types(fields(more,'value')),'SmallInteger');
  const labelParam=parsed.all('UserCodeMultiBlockStandartParametr').find(n=>values(n,'name')==='label');
  assert.equal(fields(labelParam,'condition'),parsed.all(conditionClass)[0]);
  assert.equal(fields(parsed.all(partClass).find(n=>values(n,'codeName')==='Fast setup'),'condition'),
    parsed.all(conditionClass)[0]);

  const byteOnly=build({
    state:{variables:{}},setupCode:'',loopCode:'',codeParts:[],
    parameters:{mode:{type:'byte',default:1}},
    conditions:[{name:'Root test',parts:[compare('mode',2,'>'),'or',compare('mode',1,'!=')]}],
    blocks:[{state:{variables:{localLimit:{role:'parameter',type:'int',default:1}}},
      name:'Uses integer type',setupCode:'',loopCode:'consume(localLimit);'}]
  });
  const inherited=read(byteOnly.xml);
  for (const sub of inherited.all('UserCodeMultiBlockSubCondition'))
    assert.equal(inherited.type(inherited.field(sub,'valueType')),'IntegerDataType class');

  const withGroup=parts=>build({conditions:[{...conditions[1],parts}],codeParts:[]});
  assert.throws(()=>withGroup([{parts:[compare('limit',1)]}]),/неверная группа/);
  assert.throws(()=>withGroup([{parts:[compare('limit',1),'or',compare('limit',2)],not:'true'}]),/неверная группа/);
  assert.throws(()=>withGroup([{parts:[compare('limit',1),'and',{parts:[compare('limit',1),'or',compare('limit',2)]}]}]),
    /неверная группа/);
  assert.throws(()=>build({conditions:[{...conditions[0],parts:[{parts:[compare('sharedFlag',true),'or',compare('limit',1)]}]}],
    codeParts:[]}),/недоступен параметр/);
  const cyclicState={...state,variables:{...state.variables,
    limit:{...state.variables.limit,conditionType:'true',condition:'Fast mode'}}};
  assert.throws(()=>build({state:cyclicState,conditions:[{...conditions[1],parts:[
    {parts:[compare('limit',1),'or',compare('blocked',true)]}
  ]}],codeParts:[]}),/цикл видимости/);
  console.log('PASS Professional conditions: native SIXX graphs, scopes, operands, operators, modes and backward references');
} finally {
  win.close();
}
