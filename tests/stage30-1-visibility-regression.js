'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {openApp}=require('./lib/ui');
const {spawnSync}=require('node:child_process');
const {syntheticCompilers}=require('./lib/compilers');
const {cppSyntax,parseUbi,stableXmlHash}=require('./lib/ubi');
const fixture=path.join(__dirname,'../examples/stage30_1_channels');
const source=fs.readFileSync(fixture+'.ino','utf8');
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
    const selected=setting[value(param,'name')==='Активных каналов'?'activeCount':value(param,'name')];
    if (type(field(comparison,'operator')).endsWith('MoreOrEqualOperator class')) return selected>=Number(valueNode.textContent);
    assert.match(type(field(comparison,'operator')),/EqualOperator class$/);
    return selected===(type(valueNode)==='True');
  };
  const active=(node,setting)=>{
    const mode=value(node,'conditionType');
    if (type(node)==='UserCodeMultiBlockInputOutput')
      assert.equal(type(field(node,'conditionIsAvalible')),mode==='none'?'False':'True');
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
        return value(target,'name')==='Инверсия канала 10'?'false':value(target,'name');
      }).join('');
    }).join('\n');
    return {inputs:inputs.map(node=>value(node,'name')),outputs:outputs.map(node=>value(node,'name')),
      params:parameters.map(node=>value(node,'name')),body};
  };
  return {inspect, params, field, value};
}


(async()=>{
  const ui=await openApp();
  try {
    const {win,$}=ui;
    ui.code=source;
    ui.setBlockName('stage30_1_channels');
    ui.parse();
    assert.ok(!ui.status().error,ui.status().text);
    const download=ui.generate();
    assert.ok(download,ui.status().text);
    const xml=await ui.readUbi(download);
    const bytes=await ui.readBytes(download);
    const native=win.ino2ubiReverseParser.parse(bytes);
    assert.equal(native.blocks.length,1);
    assert.equal(native.diagnostics.length,0);
    const reverse=win.ino2ubiReverseProject;
    const {workspace:nativeWorkspace}=reverse.project(native,reverse.choices(native)[0],{filename:'stage30_1_channels.ubi',core:'2.0.17'});
    assert.equal(nativeWorkspace.state.conditions.length,9);
    const nativeRebuilt=win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,state:nativeWorkspace.state,
      source:nativeWorkspace.source,conditions:nativeWorkspace.state.conditions,codeParts:nativeWorkspace.state.codeParts,
      setupCode:win.extractFunctionBody(nativeWorkspace.source,'setup'),loopCode:win.extractFunctionBody(nativeWorkspace.source,'loop')});
    const nativeModel=readModel(win,nativeRebuilt.xml);
    for (const activeCount of [1,3,5,10]) assert.equal(nativeModel.inspect({activeCount}).outputs.length,activeCount);
    const model=readModel(win,xml);
    const controller=model.params.find(param=>model.value(param,'name')==='Активных каналов');
    assert.equal(model.value(model.field(controller,'parametrSpecies'),'defaultValue'),'5');
    const compilers=syntheticCompilers();
    assert.ok(compilers.length,'No C++ compiler available');
    for (const activeCount of [1,3,5,10]) {
      const view=model.inspect({activeCount});
      assert.deepEqual(view.inputs,Array.from({length:activeCount},(_,i)=>'fb'+(i+1)));
      assert.deepEqual(view.outputs,Array.from({length:activeCount},(_,i)=>'out'+(i+1)));
      assert.equal(view.params.includes('Инверсия канала 10'),activeCount===10);
      assert.equal((view.body.match(/out\d+\s*=/g)||[]).length,activeCount);
      const declarations=[...view.inputs,...view.outputs].map(name=>`bool ${name}=false;`).join('\n');
      const cpp=`${declarations}\nvoid loop(){${view.body}}`;
      assert.deepEqual((await cppSyntax(cpp)).problems,[]);
      for (const compiler of compilers) {
        const result=spawnSync(compiler,['-x','c++','-std=c++11','-pedantic-errors','-fsyntax-only','-'],{input:cpp,encoding:'utf8',windowsHide:true,timeout:30000});
        assert.equal(result.status,0,result.error?.message || result.stderr);
      }
    }
    assert.equal($('generationConditions').querySelectorAll('button').length,9);
    const saved=await ui.readText(ui.saveProject());
    assert.equal(JSON.parse(saved).parsed.conditions.length,9);
    const reopened=await openApp();
    try {
      await reopened.openProjectFile('stage30_1_channels.i2u.json',saved);
      assert.ok(reopened.generate(),reopened.status().text);
      assert.equal(stableXmlHash(win,await reopened.readUbi(reopened.downloads.at(-1))),stableXmlHash(win,xml));
      reopened.code=source.replaceAll('activeCount >= 10','activeCount >= 9');
      reopened.parse();
      assert.ok(!reopened.status().error,reopened.status().text);
      assert.equal(readModel(win,await reopened.readUbi(reopened.generate())).inspect({activeCount:9}).outputs.length,10);
    } finally { reopened.close(); }
    const build=code=>win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,state:win.parseArduinoCode(code),source:code,
      setupCode:win.extractFunctionBody(code,'setup'),loopCode:win.extractFunctionBody(code,'loop')});
    assert.throws(()=>win.parseArduinoCode(source.replace('activeCount >= 2','unknown >= 2')),/visible:.*unknown/);
    assert.throws(()=>win.parseArduinoCode(source.replace('activeCount >= 2','activeCount < 2')),/visible:.*</);
    assert.throws(()=>win.parseArduinoCode(source.replace('long activeCount','bool activeCount')),/visible:/);
    assert.throws(()=>win.parseArduinoCode(source.replace('activeCount >= 2','activeCount >= 2147483648')),/activeCount/);
    assert.throws(()=>build(source.replace('out1 = fb1','out1 = fb2')),/visible:.*out1/);
    assert.throws(()=>build(source.replace('out2 = fb2','if (fb2) out2 = true')),/visible:.*loop/);
    assert.throws(()=>build(source.replace('out2 = fb2','out2 = fb3')),/fb3/);
    const macroSource=source.replace('long activeCount = 5;', '#define activeCount 5').replace('bool invert10 = false;', '#define invert10 false');
    assert.equal(readModel(win,build(macroSource).xml).inspect({activeCount:10}).outputs.length,10);
    const internalSource=source.replace('void setup()', 'bool internal2=false;\nvoid setup()')
      .replace('out2 = fb2;', 'internal2 = false; if (activeCount >= 2) internal2 = fb2; out2 = internal2;');
    const internal=readModel(win,build(internalSource).xml);
    assert.doesNotMatch(internal.inspect({activeCount:1}).body,/= fb2/);
    assert.match(internal.inspect({activeCount:3}).body,/= fb2/);
    const groupSource='int count=2; // par\nbool in1=false; // in\nbool in2=false; // in\nvoid setup(){}\nvoid loop(){}';
    const state=win.parseArduinoCode(groupSource);
    state.visibilityGroups=[{kind:'count',name:'Channels',selector:'count',inputs:['in1','in2'],outputs:[],parameters:[]}];
    const group=win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,state,source:groupSource,setupCode:'',loopCode:''});
    assert.deepEqual(readModel(win,group.xml).inspect({count:1}).inputs,['in1']);
    $('btnClear').click();
    ui.code=groupSource;
    ui.setBlockName('visibility_only_group');
    ui.parse();
    $('addChannelCountGroup').click();
    const editor=$('generationEditor');
    const control=label=>Array.from(editor.querySelectorAll('label')).find(node=>node.firstChild.textContent===label).control;
    control('Имя группы').value='Count';
    control('Параметр управления').value='count';
    for (const option of control('Входы').options) option.selected=true;
    editor.querySelector('button[type=submit]').click();
    assert.ok(editor.hidden,$('generationStatus').textContent);
    const savedGroup=JSON.parse(await ui.readText(ui.saveProject())).parsed.visibilityGroups[0];
    assert.equal(savedGroup.source,undefined);
    assert.equal(savedGroup.position,undefined);
    assert.ok(ui.generate(),ui.status().text);
    if (process.argv.includes('--write-examples')) {
      fs.writeFileSync(fixture+'.ubi',bytes);
      fs.writeFileSync(fixture+'.i2u.json',saved);
    }
    console.log(`PASS annotations, 1/3/5/10 SIXX and active C++ (${compilers.length*4} compiler checks), project roundtrip and reparse, validation, template-free count group`);
  } finally {ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
