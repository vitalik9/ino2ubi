'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { root, exportBlock }=require('./lib/load');
const { openApp }=require('./lib/ui');

(async()=>{
 const ui=await openApp(),{win}=ui,reader=win.ino2ubiReverseParser,reverse=win.ino2ubiReverseProject;
 try{
  const source=['#include <Arduino.h>','#define MASK 0b0001U','#define ADD(x) ((x)+MASK)',
    '#define WRAP(v) ADD(v)','#define ENABLE 1','int Out; // out','void setup(){}','void loop(){',
    '#if defined(ENABLE)','Out=WRAP(Out);','#endif','}'].join('\n');
  const generated=exportBlock(win,source,{name:'Macro reconstruction'});
  assert.equal(generated.errors.length,0,generated.errors.join('\n'));
  const model=reader.parse(win.ino2ubiProfessional.utf16le(generated.xml));
  const imported=reverse.project(model,reverse.choices(model)[0],{filename:'macro.ubi',core:'2.0.17'});
  const ws=imported.workspace||imported.package.blocks[0].workspace;
  assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
  for(const expression of [/#define MASK 0b0001U/,/#define ADD\(x\) \(\(x\)\+MASK\)/,
    /#define WRAP\(v\) ADD\(v\)/,/#if defined\(ENABLE\)/,/Out=WRAP\(Out\)/])assert.match(ws.source,expression);
  const preview=reverse.generationPreview(model,model.blocks[0].key,ws,{},'ESP32',true,true,true,true,true,true);
  assert.equal(preview.diagnostics.length+preview.unresolved.length,0,JSON.stringify(preview.diagnostics));
  assert.match(preview.source,/#define WRAP\(v\) ADD\(v\)/);
  assert.match(preview.source,/#if defined\(ENABLE\)/);
  console.log('PASS generic object/function UUID macros, replacement references and conditional directives in both projections');

  const file=path.join(root,'examples/stage32.5/PeripheralTypes.professional.ubi');
  const original=fs.readFileSync(file),stm=reader.parse(original);
  const choice=reverse.choices(stm)[0],p=reverse.project(stm,choice,{filename:path.basename(file),core:'3.0.0'});
  const native=win.ino2ubiNativePackage.build(p.package);
  assert.deepEqual(Buffer.from(native.bytes),original);
  assert.match(p.package.blocks[0].workspace.source,/#define MASK 0b0001U/);
  assert.doesNotMatch(p.package.blocks[0].workspace.source,/MASK_\/\*/);
  const frag=stm.blocks[0].code.fragments.find(f=>f.tokens.some(t=>t.text?.includes('#define MASK_')));
  assert.ok(frag);
  const token=frag.tokens.find(t=>t.text?.includes('#define MASK_'));
  token.text=token.text.replace('#define MASK_','#include MASK_');
  const unsafe=reverse.project(stm,choice,{filename:'unsupported.ubi',core:'3.0.0'});
  const unsafeWs=unsafe.workspace||unsafe.package.blocks[0].workspace;
  assert.match(unsafeWs.source,/INO2UBI_RECONSTRUCTION_INCOMPLETE/);
  const unresolved=reverse.generationPreview(stm,stm.blocks[0].key,unsafeWs,{},'STM32F103',true,true,true,true,true,true);
  assert.ok(unresolved.diagnostics.length&&unresolved.unresolved.length);
  assert.deepEqual(fs.readFileSync(file),original);
  console.log('PASS STM32 MASK and byte-identical native export, unsupported directive remains explicit and unresolved');
 }finally{ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
