'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {root} = require('./lib/load');
const {openApp} = require('./lib/ui');
const obj = (type, name, contents='', id) => `<sixx.object sixx.type="${type}"${name ? ` sixx.name="${name}"` : ''}${id ? ` sixx.id="${id}"` : ''}>${contents}</sixx.object>`;
const str = (name, text) => obj('String',name,text);
const list = (name, contents='') => obj('OrderedCollection',name,contents);
const basic = (name, extra='') => obj('BlocksLibraryElement',null,obj('CodeUserBlock','typeClass',
  str('name',name)+str('label',name)+obj('False','hasEnableInput')+obj('False','notCanManyUse')+
  obj('CodeUserBlockDeclareCodePart','declareCodePart',list('code'))+
  obj('CodeUserBlockSetupCodePart','setupCodePart',str('code',''))+
  obj('CodeUserBlockLoopCodePart','loopCodePart',str('code','delay(1);'))+
  obj('CodeUserBlockFunctuinCodePart','functionCodePart',list('code'))+extra,name+'-block'),name+'-wrapper');
const fbd = obj('BlocksLibraryElement',null,obj('FBDUserBlock','typeClass',str('name','FBD sample'),'fbd'));
const catalogue = entries => obj('BlocksLibraryGroup',null,obj('UserBlockFolderDescriptor','typeClass',str('name','Library'))+list('elements',entries),'catalogue');
(async()=>{
  const ui=await openApp();
  try {
    const button=ui.$('btnExportFullUbl');
    const input=ui.$('fileUbi');
    const load=async(bytes,name)=>{
      Object.defineProperty(input,'files',{value:[{name,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
      input.dispatchEvent(new ui.win.Event('change'));
      for(let i=0;i<200 && ui.status().text.includes('Чтение UBI/UBL');i++) await new Promise(r=>setTimeout(r,10));
    };
    const pro=ui.win.ino2ubiReverseParser.parse(fs.readFileSync(path.join(root,'examples/stage17/MatrixIsolation.ubi'))).source.xml.replace(/^<\?xml[^?]*\?>\s*/, '');
    const mixed=Buffer.from(catalogue(basic('Alpha')+pro));
    const cases=[['mixed.ubl',mixed],['basic.ubl',Buffer.from(catalogue(basic('Alpha')+basic('Beta')))],['single.ubl',Buffer.from(catalogue(basic('Alpha')))],['opaque.ubl',Buffer.from(catalogue(basic('Alpha')+pro+fbd))]];
    for(const filename of process.argv.slice(2)) cases.push([path.basename(filename),fs.readFileSync(filename)]);
    for(const [name,bytes] of cases){
      await load(bytes,name);
      assert.equal(ui.status().error,false,ui.status().text);
      assert.equal(ui.$('ubiPicker').hidden,false,name);
      assert.equal(button.hidden,false,name);
      const choices=ui.$('ubiChoice');
      const enabled=[...choices.options].filter(o=>!o.disabled);
      assert.ok(enabled.length);
      choices.value=enabled.at(-1).value;
      const selected=choices.value;
      const before=ui.downloads.length;
      button.click();
      assert.equal(ui.downloads.length,before+1);
      const output=ui.downloads.at(-1);
      assert.equal(output.name,name);
      assert.deepEqual(Buffer.from(await ui.readBytes(output)),bytes);
      assert.equal(choices.value,selected);
      assert.equal(ui.$('ubiPicker').hidden,false);
      console.log('PASS exact full catalogue export:',name);
      ui.$('btnCancelUbi').click();
      assert.equal(button.hidden,true);
      button.click();assert.equal(ui.downloads.length,before+1);
    }
    // Existing selection/export path remains separate.
    await load(mixed,'mixed.ubl');
    const choices=ui.$('ubiChoice');
    choices.value=[...choices.options].find(o=>!o.disabled&&o.textContent.includes('Alpha')).value;
    ui.$('btnImportUbi').click();
    assert.equal(ui.$('ubiPicker').hidden,true,ui.status().text);
    assert.equal(button.hidden,true);
    const selected=ui.generate();assert.ok(selected,ui.status().text);assert.match(selected.name,/\.ubi$/);
    await load(Buffer.from(catalogue(basic('Alpha','<sixx.object sixx.name="broken" sixx.idref="missing"/>')+pro)),'bad.ubl');
    assert.equal(button.hidden,true);
    const before=ui.downloads.length;button.click();assert.equal(ui.downloads.length,before);
    await load(Buffer.from(pro),'single.ubi');assert.equal(button.hidden,true);
    await load(mixed,'mixed.ubl');assert.equal(button.hidden,false);
    ui.$('btnClear').click();assert.equal(button.hidden,true);button.click();assert.equal(ui.downloads.length,before);
    console.log('PASS separate block export, invalid graph, UBI, cancellation and clearing');
  }finally{ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
