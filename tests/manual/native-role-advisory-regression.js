'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root}=require('../lib/load');
const {openApp}=require('../lib/ui');

(async()=>{
  const ui=await openApp(),{$,win}=ui;
  try {
    const reverse=win.ino2ubiReverseProject,reader=win.ino2ubiReverseParser,writer=win.ino2ubiNativePackage;
    const source='int x; // in: x\nint out; // out: out\nvoid setup(){}\nvoid loop(){out=(int)x;}';
    const strict=win.ino2ubiVariableRoles.analyzeEditable(source,win.parseArduinoCode(source),'x').result.variables.find(v=>v.name==='x');
    assert.match(strict.categories.parameter.reasons.join(' '),/Не доказана безопасная подстановка/);
    ui.code=source;ui.parse();
    const original=Buffer.from(await ui.readBytes(ui.generate()));
    $('btnClear').click();$('status').textContent='';
    Object.defineProperty($('fileUbi'),'files',{configurable:true,value:[{name:'RoleCast.ubi',arrayBuffer:async()=>Uint8Array.from(original).buffer}]});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<250&&$('ubiPicker').hidden&&!$('codeInput').value&&!ui.status().error;i++)await new Promise(r=>setTimeout(r,10));
    if(!$('ubiPicker').hidden){
      const choice=[...$('ubiChoice').options].find(o=>!o.disabled);
      $('ubiChoice').value=choice.value;$('ubiChoice').dispatchEvent(new win.Event('change'));$('btnImportUbi').click();
    }
    assert.equal(ui.status().error,false,ui.status().text);
    const move=role=>{
      const row=[...$('varBody').rows].find(r=>r.dataset.key==='x');assert.ok(row);
      row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
      const opt=[...$('editRole').options].find(o=>o.value===role);assert.ok(!opt.disabled,opt.title);
      $('editRole').value=role;$('editRole').dispatchEvent(new win.Event('change'));
      if(role==='parameter')$('editDefault').value='5';
      $('modalSave').click();assert.ok($('modalEdit').hidden,$('modalEditBody').textContent+' '+ui.status().text);
    };
    const exported=async()=>{const file=ui.generate();assert.ok(file,ui.status().text);return reader.parse(await ui.readBytes(file)).blocks[0];};
    move('parameter');assert.ok((await exported()).parameters.some(p=>p.name==='x'));
    move('input');assert.ok((await exported()).inputs.some(p=>p.name==='x'));
    console.log('PASS native Professional input with exact missing-proof message, actual UBI exports both directions');

    const sample=fs.readFileSync(process.argv[2] || path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl'));
    const model=reader.parse(sample);
    const {package:p}=reverse.project(model,reverse.choices(model).find(o=>o.title.startsWith('10.10.03.')),{filename:'ECOINS.ubl',core:'2.0.17'});
    const archive=p.reverseImport.original,originalNative=writer.inspect(p.reverseImport).result;
    const block=originalNative.blocks[0],item=block.inputs.find(i=>i.name==='pin'),ws=p.blocks[0].workspace;
    const originalSource=ws.source;
    ws.source=ws.parsedSource=ws.source.replace('v=digitalRead(vPin)','v=!digitalRead(vPin)');
    assert.notEqual(ws.source,originalSource);
    assert.notDeepEqual(Buffer.from(writer.build(p).bytes),Buffer.from(originalNative.source.bytes));
    const changed=writer.editInterface(p,block.key,item.key,{role:'parameter',defaultValue:'4'});
    const after=writer.inspect(changed.reverseImport).result.blocks[0];
    assert.ok(after.parameters.some(x=>x.name==='pin'));
    assert.match(changed.blocks[0].workspace.source,/v=!digitalRead/);
    const reverted=writer.editInterface(changed,after.key,after.parameters.find(x=>x.name==='pin').key,{role:'input'});
    assert.match(reverted.blocks[0].workspace.source,/v=!digitalRead/);
    assert.equal(p.reverseImport.original,archive);
    assert.ok(writer.inspect(reverted.reverseImport).result.blocks[0].inputs.some(x=>x.name==='pin'));
    console.log('PASS ECOINS Basic pending code edit and both native role changes, immutable original archive');
  }finally{ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
