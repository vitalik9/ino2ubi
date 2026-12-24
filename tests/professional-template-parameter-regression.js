'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {root,loadProduction,exportBlock}=require('./lib/load');
const {openApp}=require('./lib/ui');
const {target}=require('./lib/compilers');
const sample=path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes=fs.readFileSync(sample);
const plain=value=>JSON.parse(JSON.stringify(value));
const leaves=nodes=>nodes.flatMap(node=>node.blocks?leaves(node.blocks):[node]);
const compilers=['esp32','esp8266'].map(kind=>target(kind,['D:/FLProg_9.8.7/ideV8/portable/packages'])).filter(Boolean);
const filterName='Фильтр бегущего среднего';

function selected(win) {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject;
  const catalogue=reader.parse(bytes);
  const block=catalogue.blocks.find(item=>item.name.startsWith('1.9.'));
  return reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===block.key));
}
function project(win,result,option) {
  return win.ino2ubiReverseProject.project(result,option,{filename:'CORE.ubi',core:'2.0.17'});
}
function workspace(projected) { return projected.workspace || leaves(projected.package.blocks)[0].workspace; }
function preview(win,result,ws,configuration={}) {
  return win.ino2ubiReverseProject.generationPreview(result,result.blocks[0].key,ws,configuration,'ESP32',true,true,true,true,true,true);
}
function compile(source,expected) {
  for (const compiler of compilers) {
    const result=spawnSync(compiler,['-std=c++11','-pedantic-errors','-fsyntax-only','-x','c++','-'],
      {input:source,encoding:'utf8',windowsHide:true,timeout:15000});
    if (expected) assert.equal(result.status,0,`${compiler}: ${result.stderr || result.error}`);
    else { assert.notEqual(result.status,0); assert.match(result.stderr,/constant expression/); }
  }
}
function checkProjection(win,view,count) {
  assert.deepEqual(plain(view.unresolved),[]);
  assert.deepEqual(plain(view.diagnostics),[]);
  const state=win.parseArduinoCode(view.source), plan=state.nativeArrayPlan;
  assert.ok(plan,JSON.stringify(state.nativeOutputBindingErrors));
  assert.deepEqual(plain(plan.extents),[]);
  const [name]=plan.templateParameters;
  assert.equal(plan.templateParameters.length,1);
  const info=state.variables[name];
  assert.equal(info.type,'byte'); assert.equal(info.role,'parameter'); assert.equal(info.alias,filterName);
  assert.equal(info.default,String(count)); assert.equal(info.qualifiers,'const'); assert.equal(info.species,'input');
  assert.deepEqual(Object.keys(state.variables).filter(key=>state.variables[key].role==='parameter' && /\bconst\b/.test(state.variables[key].qualifiers || '')),[name]);
  assert.ok(view.source.includes(`const byte ${name} = ${count};`));
  const declaration=view.source.split('\n').find(line=>line.startsWith('RT_HW_FILTER_RING_AVERAGE<'));
  assert.ok(declaration.includes(`<uint32_t,${name}>`));
  const snippet=['#include <stdint.h>','using byte=uint8_t;',
    'template<typename TYPE,uint8_t vSize> struct RT_HW_FILTER_RING_AVERAGE { TYPE buffer[vSize]; };',
    `const byte ${name} = ${count};`,declaration].join('\n');
  compile(snippet,true);
  assert.equal(view.outputBindings.length,14);
  assert.equal(view.outputBindings.filter(binding=>binding.status==='unresolved').length,0);
  return {state,name};
}

function testModel(win) {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject, writer=win.ino2ubiNativePackage;
  const {result,option}=selected(win), original=project(win,result,option), ws=workspace(original);
  const first=preview(win,result,ws), filter=first.parameters.find(entry=>entry.name===filterName);
  assert.ok(filter);
  compile('#include <stdint.h>\nusing byte=uint8_t;\ntemplate<typename TYPE,uint8_t vSize> struct RT_HW_FILTER_RING_AVERAGE {};\nbyte n=5;\nRT_HW_FILTER_RING_AVERAGE<uint32_t,n> filterSpeed;',false);
  let last;
  for (const count of [1,5]) {
    const view=preview(win,result,ws,{[filter.key]:String(count)});
    const {state,name}=checkProjection(win,view,count);
    const converted=exportBlock(win,view.source,{state,core:'2.0.17',allowMultiple:false});
    assert.deepEqual(plain(converted.errors),[]);
    const checked=reader.parse(win.ino2ubiProfessional.utf16le(converted.xml));
    assert.deepEqual(plain(checked.diagnostics),[]);
    const block=checked.blocks[0], native=block.parameters.find(item=>item.name===filterName);
    assert.equal(native.dataType.type,'ByteDataType class');
    assert.equal(native.form.kind,'input'); assert.equal(native.form.defaultValue,String(count));
    const declare=block.code.fragments.find(fragment=>fragment.codeName==='Объекты');
    assert.equal(declare.conditionType,'true');
    assert.ok(declare.tokens.some(token=>token.tag?.kind==='parameter' && token.tag.target.key===native.key));
    assert.equal(block.conditions.length,result.blocks[0].conditions.length);
    assert.equal(block.code.fragments.length,result.blocks[0].code.fragments.length);
    assert.equal(block.outputs.filter(output=>output.hasVariable===false).length,14);
    const reopened=project(win,checked,reverse.choices(checked)[0]);
    const roundtrip=preview(win,checked,workspace(reopened));
    checkProjection(win,roundtrip,count);
    assert.deepEqual(plain(workspace(reopened).state.conditions),plain(ws.state.conditions));
    last={view,state,name,checked};
    console.log(`PASS CORE ${count}: const projection, all native conditions/outputs, reimport, C++11 checks`);
  }
  const changed=plain(last.state); changed.variables[last.name].default='1';
  const edited=exportBlock(win,last.view.source,{state:changed,core:'2.0.17',allowMultiple:false});
  assert.deepEqual(plain(edited.errors),[]);
  assert.equal(reader.parse(win.ino2ubiProfessional.utf16le(edited.xml)).blocks[0].parameters.find(item=>item.name===filterName).form.defaultValue,'1');
  changed.variables[last.name].default='0';
  assert.ok(exportBlock(win,last.view.source,{state:changed,core:'2.0.17',allowMultiple:false}).errors.length);
  const zero=preview(win,result,ws,{[filter.key]:'0'});
  assert.ok(zero.diagnostics.some(message=>message.includes('shed') && message.includes('30731')));
  assert.ok(zero.unresolved.length);
  assert.ok(exportBlock(win,zero.source,{core:'2.0.17',allowMultiple:false}).errors.length);
  assert.deepEqual(Buffer.from(writer.build(plain(original.package)).bytes),Buffer.from(result.source.bytes));
  console.log('PASS editable size, zero guard, original native export byte identity');
}

async function testUI() {
  const ui=await openApp();
  try {
    const {win,$}=ui;
    Object.defineProperty($('fileUbi'),'files',{value:[{name:path.basename(sample),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    const choice=Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith('1.9.'));
    assert.ok(choice);
    $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    let copied;
    Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}},configurable:true});
    $('btnCopyReconstructedCode').click();
    assert.ok(copied && win.parseArduinoCode(copied).nativeArrayPlan.templateParameters.length===1);
    const [name]=win.parseArduinoCode(copied).nativeArrayPlan.templateParameters;
    $('btnClear').click(); $('status').textContent='';
    ui.code=copied; ui.setEn(false); ui.setMultiple(false); ui.parse();
    assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
    const row=$('varBody').querySelector(`[data-key="${name}"]`);
    assert.ok(row); row.dispatchEvent(new win.Event('dblclick',{bubbles:true}));
    $('editDefault').value='1'; $('modalSave').click();
    assert.equal(ui.status().error,false,ui.status().text);
    const saved=await ui.readText(ui.saveProject());
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('core-template.i2u.json',saved);
    assert.equal(ui.status().error,false,ui.status().text);
    const download=ui.generate(); assert.ok(download,ui.status().text+' '+ui.diagnostics());
    const checked=win.ino2ubiReverseParser.parse(await ui.readBytes(download));
    assert.deepEqual(plain(checked.diagnostics),[]);
    assert.equal(checked.blocks[0].parameters.find(item=>item.name===filterName).form.defaultValue,'1');
    console.log('PASS CORE parameter editor, JSON reopen and new native UBI');
  } finally {ui.close();}
}

(async()=>{
  const win=loadProduction();
  try {testModel(win);} finally {win.close();}
  await testUI();
})().catch(error=>{console.error(error);process.exitCode=1;});
