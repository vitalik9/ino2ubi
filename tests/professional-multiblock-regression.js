'use strict';

const assert = require('node:assert/strict');
const { loadProduction, exportBlock } = require('./lib/load.js');
const { cppSyntax } = require('./lib/ubi.js');

const win=loadProduction();
const tagPrefix='UserCodeMultiBlockUseInCode';
const blockType='UserCodeMultiBlockBlockInstance';
const folderType='UserCodeMultiBlockLibraryesBlockInstancesFolder';
const source=`#include <Arduino.h>
int counter = 0; // variable
int limit = 2; // par
int advance(int n) { return n + rootLimit; }
void setup() { counter = limit; }
void loop() { counter = advance(counter) + sharedCount; }
`;
const block=(name,marker)=>{
  const state=win.parseArduinoCode(source);
  state.variables.limit={...state.variables.limit,scope:'common'};
  return {
    name,state,source,allowMultipleInstances:true,
    commonCode:{setup:'common'+marker+'(limit);'},
    conditions:[{name:'Local mode',parts:[{parameter:'limit',operator:'>=',value:2}]}],
    codeParts:[
      {name:'Local '+marker,section:'loop',position:'insert',source:'counter += 1;',
        conditionType:'true',condition:'Local mode'},
      {name:'Package '+marker,scope:'common',section:'setup',source:'package'+marker+'();',
        conditionType:'false',condition:'Root mode'}
    ]
  };
};
const options={
  template:win.ino2ubiProfessionalTemplate,name:'Native package',
  parameters:{rootLimit:{type:'int',default:10}},
  commonCode:{declare:'int sharedCount = 0;',symbols:['sharedCount']},
  conditions:[{name:'Root mode',parts:[{parameter:'rootLimit',value:10}]}],
  codeParts:[{name:'Root gated',section:'setup',source:'rootSetup(rootLimit);',
    conditionType:'true',condition:'Root mode'}],
  blocks:[block('Direct','A'),{name:'Displays',blocks:[
    {...block('Panel','B'),altName:'Panel UI',label:'Panel pin'},
    {name:'Indicators',blocks:[block('Lamp','C')]}
  ]}]
};
const attr=(node,n)=>node?.getAttribute('sixx.'+n);
const type=node=>attr(node,'type');
const named=(node,n)=>Array.from(node.children).find(c=>attr(c,'name')===n);
const read=xml=>{
  const doc=new win.DOMParser().parseFromString(xml,'application/xml');
  assert.equal(doc.querySelector('parsererror'),null);
  const nodes=Array.from(doc.getElementsByTagName('sixx.object'));
  const ids=new Map();
  for (const node of nodes) {
    const id=attr(node,'id'),ref=attr(node,'idref');
    if (id) {
      assert.ok(!ids.has(id),'duplicate ID '+id);
      ids.set(id,node);
    }
    if (ref) assert.ok(ids.has(ref),'missing or forward idref '+ref);
  }
  const deref=node=>attr(node,'idref')?ids.get(attr(node,'idref')):node;
  const field=(node,name)=>deref(named(node,name));
  const value=(node,name)=>field(node,name)?.textContent;
  const entries=node=>Array.from(field(node,'items').children,deref);
  const all=(node,cls)=>Array.from(node.getElementsByTagName('sixx.object')).filter(x=>type(x)===cls);
  return {main:field(doc.documentElement,'mainBlock'),nodes,field,value,entries,all};
};

async function main() {
  const result=win.ino2ubiProfessional.build(options);
  assert.equal(result.filename,'Native_package');
  const {main,nodes,field,value,entries,all}=read(result.xml);
  const library=field(main,'blockInstancesLibrary');
  const [direct,folder]=entries(library);
  const [panel,nested]=entries(folder);
  const [lamp]=entries(nested);
  assert.deepEqual([type(direct),type(folder),type(panel),type(nested),type(lamp)],
    [blockType,folderType,blockType,folderType,blockType]);
  assert.deepEqual([direct,folder,panel,nested,lamp].map(e=>value(e,'name')),
    ['Direct','Displays','Panel','Indicators','Lamp']);
  assert.equal(field(folder,'library'),undefined);
  assert.equal(field(nested,'library'),folder);
  assert.equal(value(panel,'label'),'Panel pin');
  const view=field(library,'userDataBlocksView');
  assert.equal(field(view,'blockInstanceLibrary'),library);
  assert.equal(field(view,'name'),field(field(main,'mainParametrs'),'folderName'));
  const [directView,folderView]=entries(view);
  assert.equal(field(directView,'object'),direct);
  assert.equal(type(folderView),'UserCodeMultiBlockEditorUserDataViewTreeFolder');
  assert.equal(field(folderView,'name'),field(folder,'name'));
  const [panelView,nestedView]=entries(folderView);
  assert.equal(field(panelView,'object'),panel);
  assert.equal(value(panelView,'altName'),'Panel UI');
  assert.equal(field(nestedView,'name'),field(nested,'name'));
  assert.equal(field(entries(nestedView)[0],'object'),lamp);

  const rootCode=field(main,'codeData');
  const rootParamBranch=field(main,'commonParametrsLibrary');
  assert.equal(type(field(rootParamBranch,'isMain')),'True');
  const [rootParam]=entries(rootParamBranch);
  const [rootCondition]=entries(field(main,'conditionsLibrary'));
  assert.equal(value(rootParam,'name'),'rootLimit');
  assert.equal(value(rootCondition,'name'),'Root mode');
  const partType='UserCodeMultiBlockCodePartsInstance';
  const rootPart=all(rootCode,partType).find(n=>value(n,'codeName')==='Root gated');
  assert.equal(type(field(rootPart,'isMain')),'True');
  assert.equal(type(field(rootPart,'isCommon')),'True');
  assert.equal(field(rootPart,'condition'),rootCondition);
  assert.ok(all(rootCode,tagPrefix+'MultiBlockUUIDTag').length);
  assert.equal(all(rootCode,tagPrefix+'UUIDTag').length,0);
  assert.equal(all(main,blockType).length,3);
  const localParams=new Set();
  const localConditions=new Set();
  const logicalIds=new Set();
  for (const inst of [direct,panel,lamp]) {
    for (const id of ['id','oldId','nodeId']) logicalIds.add(value(inst,id));
    assert.equal(type(field(inst,'isUseItOnce')),'False');
    assert.equal(field(field(inst,'userDataParametrsView'),'blockInstance'),inst);
    const [param]=entries(field(inst,'commonParametrsLibrary'));
    const [condition]=entries(field(inst,'instanceConditionsLibrary'));
    localParams.add(param);
    localConditions.add(condition);
    assert.equal(value(param,'name'),'limit');
    assert.equal(value(condition,'name'),'Local mode');
    const sharedCode=field(inst,'commonCodeData'), instanceCode=field(inst,'codeData');
    const partWith=(data,prefix)=>all(data,partType).find(n=>value(n,'codeName').startsWith(prefix));
    assert.equal(field(partWith(sharedCode,'Package '),'condition'),rootCondition);
    assert.equal(field(partWith(instanceCode,'Local '),'condition'),condition);
    assert.equal(type(field(partWith(sharedCode,'Package '),'isMain')),'False');
    const paramTags=all(inst,tagPrefix+'StandartParametrTag');
    assert.ok(paramTags.some(n=>field(n,'object')===rootParam));
    assert.ok(paramTags.some(n=>field(n,'object')===param));
    const instanceTags=all(instanceCode,tagPrefix+'UUIDTag');
    assert.ok(instanceTags.length);
    assert.ok(instanceTags.every(n=>field(n,'object')===inst));
    assert.ok(all(instanceCode,tagPrefix+'MultiBlockUUIDTag').length);
  }
  assert.equal(logicalIds.size,9);
  assert.equal(localConditions.size,3);
  assert.equal(localParams.size,3);
  const second=read(win.ino2ubiProfessional.build(options).xml);
  assert.ok(second.all(second.main,blockType).every(n=>!logicalIds.has(second.value(n,'nodeId'))));
  assert.equal(nodes.filter(n=>type(n)==='UserCodeMultiBlockCondition').length,4);

  function renderSection(data,section,uid) {
    return all(field(data,section+'Section'),partType).map(part=>
      Array.from(field(part,'codeText').children,piece=>{
        const token=field(piece,'value');
        if (value(piece,'type')==='plainText') return token.textContent;
        if (type(token)===tagPrefix+'UUIDTag') return uid;
        if (type(token)===tagPrefix+'MultiBlockUUIDTag') return '_PACKAGE';
        return 'param_'+value(field(token,'object'),'name')+(field(token,'object')===rootParam?'':uid);
      }).join('')).join('\n');
  }
  const scopes=[direct,panel,lamp].map((inst,i)=>({
    common:field(inst,'commonCodeData'),individual:field(inst,'codeData'),uid:'BLOCK'+i
  }));
  const renderBlocks=section=>scopes.map(({common,individual,uid})=>
    renderSection(common,section,uid)+renderSection(individual,section,uid)).join('\n');
  const sketch=[
    renderSection(rootCode,'declare',''), renderBlocks('declare'),
    'void setup() {',renderSection(rootCode,'setup',''),renderBlocks('setup'),'}',
    'void loop() {',renderBlocks('loop'),'}'
  ].join('\n');
  const syntax=await cppSyntax(sketch);
  assert.ok(syntax.ok,JSON.stringify(syntax.problems));
  assert.equal((sketch.match(/int sharedCount_PACKAGE = 0;/g)||[]).length,1);
  for(const {uid} of scopes) assert.match(sketch,new RegExp('int counter_'+uid+' = 0;'));

  const inheritedOnly=read(win.ino2ubiProfessional.build({...options,codeParts:[]}).xml);
  assert.equal(inheritedOnly.entries(inheritedOnly.field(inheritedOnly.main,'conditionsLibrary')).length,1);
  const single=exportBlock(win,'void setup() {}\nvoid loop() {}');
  assert.deepEqual(single.errors,[]);
  const legacy=read(single.xml);
  assert.equal(legacy.entries(legacy.field(legacy.main,'blockInstancesLibrary')).length,1);
  assert.equal(legacy.all(legacy.main,folderType).length,0);
  assert.throws(()=>win.ino2ubiProfessional.build({...options,blocks:[]}),/пусты/);
  assert.throws(()=>win.ino2ubiProfessional.build({...options,blocks:[{name:'Group',blocks:[block('A','A')],
    conditions:[]}]}),/папка поддерживает/);
  assert.throws(()=>win.ino2ubiProfessional.build({...options,blocks:[block('Sibling','A'),{...block('Other','X'),conditions:[]}]}),
    /условие недоступно фрагменту: Local mode/);
  assert.throws(()=>win.ino2ubiProfessional.build({...options,blocks:[
    {...block('A','A'),commonCode:{declare:'int x = 0;',symbols:['x']}},
    {...block('B','B'),commonCode:{declare:'int x = 0;',symbols:['x']}}
  ]}),/одинаковое имя общего кода/);
  console.log('PASS Professional hierarchy, editor tree, root and block scopes, IDs and single-block compatibility');
}

main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>win.close());
