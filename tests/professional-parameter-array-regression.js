'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {root,loadProduction,exportBlock} = require('./lib/load');
const {openApp} = require('./lib/ui');
const {target} = require('./lib/compilers');
const sample=path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes=fs.readFileSync(sample);
const plain=value=>JSON.parse(JSON.stringify(value));
const leaves=nodes=>nodes.flatMap(node=>node.blocks?leaves(node.blocks):[node]);
const types={B:'uint8_t',W:'int16_t',L:'int32_t',F:'float'};
const configCounts=[1,5,10];
const packageRoot='D:/FLProg_9.8.7/ideV8/portable/packages';
const compilers=['esp32','esp8266'].map(kind=>target(kind,[packageRoot])).filter(Boolean);
const metadataPrefix='// INO2UBI_NATIVE_OUTPUTS_V1 ';

function selected(win) {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject;
  const catalogue=reader.parse(bytes);
  const block=catalogue.blocks.find(item=>item.name.startsWith('15.04.'));
  return reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===block.key));
}

function workspace(win,result,option) {
  const project=win.ino2ubiReverseProject.project(result,option,{filename:'plotter.ubi',core:'2.0.17'});
  return project.workspace || leaves(project.package.blocks)[0].workspace;
}

function preview(win,result,ws,config={}) {
  return win.ino2ubiReverseProject.generationPreview(result,result.blocks[0].key,ws,config,'ESP32',true,true,true,true,true,true);
}

function checkProjection(win,view,mode,count) {
  assert.deepEqual(plain(view.unresolved),[]);
  const state=win.parseArduinoCode(view.source);
  assert.ok(state.nativeArrayPlan,JSON.stringify(state.nativeOutputBindingErrors));
  const [extent]=state.nativeArrayPlan.extents;
  assert.equal(state.variables[extent].qualifiers,'const');
  assert.equal(state.variables[extent].default,String(count));
  const type=types[mode];
  assert.ok(view.source.includes(`${type} arr[${extent}]`));
  assert.ok(view.source.includes(`${type} buf[${extent}]`));
  assert.deepEqual([...view.source.matchAll(/^\s*buf\[(\d+)\]\s*=\s*ubi_input_\d+;/gm)].map(match=>Number(match[1])),
    Array.from({length:count},(_,index)=>index));
  assert.equal(state.nativeOutputBindings.length,1);
  assert.equal(state.nativeOutputBindings[0].expression,'extEN');
  assert.equal(state.variables[extent].choices.length,10);
  assert.equal(state.conditions.length,56);
  return {state,extent};
}

function compileSelected(win,source,extent) {
  const parsed=win.parseArduinoCode(source);
  const fn=Object.values(parsed.functions).find(item=>item.name==='readVar');
  assert.ok(fn);
  const declarations=source.split('\n').filter(line=>/^(?:const )?(?:bool|byte|char|int|long|unsigned long|float)\s+\w+.*; \/\/ (?:in|par):/.test(line));
  const arr=source.split('\n').find(line=>line.includes(`arr[${extent}]`));
  assert.ok(arr);
  const snippet=['#include <stdint.h>','typedef uint8_t byte;','#define HIGH 1',...declarations,arr,source.slice(fn.start,fn.end)].join('\n');
  for (const compiler of compilers) {
    const compiled=spawnSync(compiler,['-std=c++11','-pedantic-errors','-Werror=vla','-fsyntax-only','-x','c++','-'],
      {input:snippet,encoding:'utf8',windowsHide:true,timeout:15000});
    assert.equal(compiled.status,0,`${compiler}: ${compiled.stderr || compiled.error}`);
  }
}

function testConfigurations(win) {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject, writer=win.ino2ubiNativePackage;
  const {result,option}=selected(win);
  const original=reverse.project(result,option,{filename:'plotter.ubl',core:'2.0.17'}).package;
  const ws=leaves(original.blocks)[0].workspace;
  const initial=preview(win,result,ws);
  const sizeKey=initial.parameters.find(entry=>entry.name==='Количество переменных').key;
  const modeKey=initial.parameters.find(entry=>entry.name==='Тип переменных').key;
  const originalConditions=plain(ws.state.conditions);
  let generatedExample;
  for (const mode of Object.keys(types)) for (const count of configCounts) {
    const view=preview(win,result,ws,{[sizeKey]:String(count),[modeKey]:mode});
    const {state,extent}=checkProjection(win,view,mode,count);
    const converted=exportBlock(win,view.source,{state,core:'2.0.17',allowMultiple:false});
    assert.deepEqual(plain(converted.errors),[]);
    const checked=reader.parse(win.ino2ubiProfessional.utf16le(converted.xml));
    assert.deepEqual(plain(checked.diagnostics),[]);
    const block=checked.blocks[0];
    assert.equal(block.code.fragments.length,66);
    assert.equal(checked.tree.shared.code.fragments.length,1);
    assert.equal(block.conditions.length,56);
    const countParam=block.parameters.find(item=>item.name==='Количество переменных');
    assert.equal(countParam.form.kind,'radio');
    assert.deepEqual(plain(countParam.form.choices.map(choice=>choice.value)),Array.from({length:10},(_,i)=>String(i+1)));
    assert.equal(countParam.form.choices.find(choice=>choice.isDefault).value,String(count));
    const modeParam=block.parameters.find(item=>item.name==='Тип переменных');
    assert.deepEqual(plain(modeParam.form.choices.map(choice=>choice.value)),Object.keys(types));
    assert.equal(modeParam.form.choices.find(choice=>choice.isDefault).value,mode);
    const arrayFragments=block.code.fragments.filter(fragment=>fragment.tokens.some((token,index)=>
      token.tag?.kind==='parameter' && token.tag.target?.key===countParam.key && fragment.tokens[index-1]?.text?.endsWith('[') && fragment.tokens[index+1]?.text?.startsWith(']')));
    assert.equal(arrayFragments.length,8); // four arr and four buf definitions, all native variants retained.
    assert.equal(block.outputs.filter(output=>!output.hasVariable).length,1);
    const reopened=workspace(win,checked,reverse.choices(checked)[0]);
    const roundtrip=preview(win,checked,reopened);
    const after=checkProjection(win,roundtrip,mode,count);
    assert.deepEqual(plain(after.state.conditions),originalConditions);
    compileSelected(win,roundtrip.source,after.extent);
    if (!generatedExample) generatedExample={checked,reopened,roundtrip};
    console.log(`PASS ${mode}/${count}: native generation, conditions, reimport, ${compilers.length} C++11 checks`);
  }
  // A single newly generated UBI can still select all other modes/counts.
  const {checked,reopened,roundtrip}=generatedExample;
  const nextSize=roundtrip.parameters.find(entry=>entry.name==='Количество переменных').key;
  const nextMode=roundtrip.parameters.find(entry=>entry.name==='Тип переменных').key;
  for (const mode of Object.keys(types)) for (const count of configCounts)
    checkProjection(win,preview(win,checked,reopened,{[nextSize]:String(count),[nextMode]:mode}),mode,count);
  assert.deepEqual(Buffer.from(writer.build(plain(original)).bytes),Buffer.from(result.source.bytes));
  const source=initial.source, state=win.parseArduinoCode(source);
  const noMetadata=source.split('\n').filter(line=>!line.startsWith(metadataPrefix)).join('\n');
  assert.ok(exportBlock(win,noMetadata,{core:'2.0.17',allowMultiple:false}).errors.length);
  assert.ok(exportBlock(win,source.replace('buf[0]=','buf[1]='),{core:'2.0.17',allowMultiple:false}).errors.length);
  const bad=plain(state); bad.variables[bad.nativeArrayPlan.extents[0]].default='0';
  assert.ok(exportBlock(win,source,{state:bad,core:'2.0.17',allowMultiple:false}).errors.length);
  const changed=plain(state); changed.variables[changed.nativeArrayPlan.extents[0]].default='5';
  const resized=exportBlock(win,source,{state:changed,core:'2.0.17',allowMultiple:false});
  assert.deepEqual(plain(resized.errors),[]);
  const resizedNative=reader.parse(win.ino2ubiProfessional.utf16le(resized.xml));
  checkProjection(win,preview(win,resizedNative,workspace(win,resizedNative,reverse.choices(resizedNative)[0])),'B',5);
  const corrupt=source.split('\n').map(line=>{
    if (!line.startsWith(metadataPrefix)) return line;
    const meta=JSON.parse(line.slice(metadataPrefix.length));
    meta.arrayPlan.fragments[0].tokens[0].text+='// changed';
    return metadataPrefix+JSON.stringify(meta);
  }).join('\n');
  assert.ok(exportBlock(win,corrupt,{core:'2.0.17',allowMultiple:false}).errors.some(error=>error.includes('целостность метаданных')));
  const editedFunction=plain(state);
  Object.values(editedFunction.functions).find(item=>item.name==='readVar').body+='\nreturn true;';
  assert.throws(()=>exportBlock(win,source,{state:editedFunction,core:'2.0.17',allowMultiple:false}),/правки C\+\+/);
  const ordinary='int count = 5;\nint arr[count];\nvoid setup() {}\nvoid loop() {}';
  assert.ok(exportBlock(win,ordinary,{core:'2.0.17',allowMultiple:false}).errors.some(error=>error.includes('Массив arr')));
  console.log('PASS all 12 configurations of one new UBI, unchanged native export and unsafe extent guards');
}

async function testUI() {
  const ui=await openApp();
  try {
    const {win,$}=ui;
    Object.defineProperty($('fileUbi'),'files',{value:[{name:path.basename(sample),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    const choice=Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith('15.04.'));
    assert.ok(choice);
    $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    for (const [name,value] of [['Количество переменных','10'],['Тип переменных','F']]) {
      const label=Array.from($('generationPreviewParameters').querySelectorAll('label')).find(label=>label.textContent.startsWith(name));
      const input=label.querySelector('select'); input.value=value; input.dispatchEvent(new win.Event('change'));
    }
    let copied;
    Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}},configurable:true});
    $('btnCopyReconstructedCode').click();
    assert.ok(copied && win.parseArduinoCode(copied).nativeArrayPlan);
    $('btnClear').click(); $('status').textContent='';
    ui.code=copied; ui.setEn(false); ui.setMultiple(false); ui.parse();
    assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
    const saved=await ui.readText(ui.saveProject());
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('plotter-arrays.i2u.json',saved);
    assert.equal(ui.status().error,false,ui.status().text);
    const download=ui.generate();
    assert.ok(download,ui.status().text+' '+ui.diagnostics());
    const checked=win.ino2ubiReverseParser.parse(await ui.readBytes(download));
    assert.deepEqual(plain(checked.diagnostics),[]);
    const ws=workspace(win,checked,win.ino2ubiReverseProject.choices(checked)[0]);
    checkProjection(win,preview(win,checked,ws),'F',10);
    console.log('PASS UI F/10: copy, parse, JSON reopen, native UBI');
  } finally {ui.close();}
}

(async()=>{
  const win=loadProduction();
  try {testConfigurations(win);} finally {win.close();}
  await testUI();
})().catch(error=>{console.error(error);process.exitCode=1;});
