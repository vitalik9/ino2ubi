'use strict';
const {openApp}=require('../lib/ui'),fs=require('fs'),assert=require('node:assert/strict'),crypto=require('crypto');
(async()=>{
  const file=process.argv[2]; if(!file) throw new Error('Pass the original WS2812 Basic UBI as argument.');
  const ui=await openApp(),{$,win}=ui;
  const reader=win.ino2ubiReverseParser;
  const bytes=fs.readFileSync(file);
  async function open(data,name){
    $('btnClear').click();$('status').textContent='';
    Object.defineProperty($('fileUbi'),'files',{configurable:true,value:[{name,arrayBuffer:async()=>Uint8Array.from(data).buffer}]});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<300&&$('ubiPicker').hidden&&!$('codeInput').value&&!ui.status().error;i++)await new Promise(r=>setTimeout(r,10));
    if(!$('ubiPicker').hidden){const choice=[...$('ubiChoice').options].find(o=>!o.disabled);$('ubiChoice').value=choice.value;$('ubiChoice').dispatchEvent(new win.Event('change'));$('btnImportUbi').click();}
    assert.equal(ui.status().error,false,ui.status().text);
  }
  function move(n,r,d){
    const row=[...$('varBody').rows].find(r=>r.dataset.key===n||r.cells[0].textContent===n);assert.ok(row,n);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    const opt=[...$('editRole').options].find(o=>o.value===r);assert.ok(!opt.disabled,n+' '+opt.title+' '+$('modalEditBody').textContent);
    $('editRole').value=r;$('editRole').dispatchEvent(new win.Event('change'));if(d!==undefined)$('editDefault').value=d;
    $('modalSave').click();assert.ok($('modalEdit').hidden,$('modalEditBody').textContent+' '+ui.status().text);
  }
  function manifest(block){
    const entries=[];function visit(e,parent){const p=parent+e.name+(e.extension??'');entries.push([e.type,p,e.bytes?crypto.createHash('sha256').update(e.bytes).digest('hex'):null]);for(const c of e.entries||[])visit(c,p+'/');}
    for(const l of block.libraries)visit(l.directory,'');return JSON.stringify(entries);
  }
  async function exported(){const f=ui.generate();assert.ok(f,ui.status().text);return Buffer.from(await ui.readBytes(f));}
  try {
    const original=reader.parse(bytes).blocks[0], libraries=manifest(original);
    await open(bytes,'WS2812.ubi');
    for(const [name,value] of [['EN','true'],['Brightness','100'],['Speed','20'],['Color','123'],['Effects','1']])move(name,'parameter',value);
    const generated=await exported(),model=reader.parse(generated),block=model.blocks[0];
    assert.equal(block.parameters.length,7);assert.equal(manifest(block),libraries);
    assert.equal(block.settings.isReadOnly,false);assert.equal(model.tree.shared.settings.isReadOnly,false);
    console.log('PASS original five inputs to parameters, all embedded library files preserved');
    await open(generated,'WS2812-edit.ubi');
    for(const name of ['EN','Brightness','Speed','Color','Effects'])move(name,'input');
    const restored=reader.parse(await exported()).blocks[0];
    assert.equal(restored.inputs.length,5);assert.equal(manifest(restored),libraries);
    console.log('PASS reopened generated UBI, five parameters restored as inputs, libraries preserved');
  }finally{ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
