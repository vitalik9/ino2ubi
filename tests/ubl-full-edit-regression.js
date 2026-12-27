'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const zip = process.argv[2] || path.join(root,'tests/user-samples/ECOINS-7-blocks-test.zip');
const originalZip = fs.readFileSync(zip);
const read = () => execFileSync('tar',['-xOf',zip,'ECOINS-7-blocks-test.ubl'],{maxBuffer:32*1024*1024});
const source = read();

(async () => {
  const ui = await openApp(), {win,$} = ui;
  const reader = win.ino2ubiReverseParser;
  const code = () => $('codeInput').value;
  const parse = () => $('btnParse').click();
  const variable = alias => Object.entries(win.parseArduinoCode(code()).variables).find(([,info])=>info.alias===alias)?.[0];
  async function open(bytes, filename, prefix) {
    $('btnClear').click(); $('status').textContent='';
    Object.defineProperty($('fileUbi'),'files',{value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<250 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    if(!$('ubiPicker').hidden) {
      const available=[...$('ubiChoice').options].filter(option=>!option.disabled);
      const choice=available.find(option=>option.textContent.trim().startsWith(prefix)) || (reader.parse(bytes).blocks.length===1?available[0]:undefined);
      assert.ok(choice,prefix); $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    }
    assert.equal(ui.status().error,false,ui.status().text);
  }
  function full() {
    assert.equal($('btnFullEditCopy').hidden,false); $('btnFullEditCopy').click();
    assert.match(code(),/INO2UBI_FULL_COPY/,ui.status().text); assert.equal($('codeInput').readOnly,false);
  }
  function edit(key, changes) {
    const row=[...$('varBody').rows].find(row=>row.dataset.key===key); assert.ok(row,key);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    for(const [id,value] of Object.entries(changes)) {assert.ok($(id),id); $(id).value=value; $(id).dispatchEvent(new win.Event('change',{bubbles:true}));}
    $('modalSave').click(); assert.equal($('modalEdit').hidden,true,$('modalEditBody').textContent+' '+ui.status().text);
  }
  function denied(key,role,reason) {
    const before=code();
    const row=[...$('varBody').rows].find(row=>row.dataset.key===key); assert.ok(row,key);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    const option=[...$('editRole').options].find(option=>option.value===role);
    assert.equal(option.disabled,true,option.title); assert.match(option.title,reason);
    $('editRole').value=role; $('modalSave').click(); assert.equal($('modalEdit').hidden,false);
    assert.equal(code(),before); $('modalCancel').click();
  }
  function manualRole(key,role) {
    // The subsequent adaptation is an explicit INO edit by the user, after
    // changing the static algorithm, not an editor category conversion.
    const current=code(), info=win.parseArduinoCode(current).variables[key];
    assert.ok(info,key); const start=current.lastIndexOf('\n',info.position-1)+1;
    let end=current.indexOf('\n',info.position); if(end<0) end=current.length;
    const line=current.slice(start,end).replace(/\/\/.*$/,'// '+role+': '+key);
    $('codeInput').value=current.slice(0,start)+line+current.slice(end);
  }
  async function generate() {
    const download=ui.generate(); assert.ok(download,ui.status().text+' '+ui.diagnostics());
    assert.match(download.name,/\.ubi$/);
    return Buffer.from(await ui.readBytes(download));
  }
  function resolveReview() {
    parse();
    if (!$('btnFullConfirmReview').hidden) $('btnFullConfirmReview').click();
  }
  try {
    await open(source,'ECOINS-7-blocks-test.ubl','15.03.');
    const native=await generate(); full();
    const blanks=variable('Кол-во пустых строк перед выводом'), string=variable('Название проекта'), select=variable('Вывод название проекта');
    assert.ok(blanks && string && select); assert.match(code(),new RegExp('if \\(\\('+select+' == 1\\)\\)'));
    assert.match(code(),new RegExp(string+'\\.c_str\\(\\)'));
    assert.match(code(),/consoleShedulerParameters/);
    denied(blanks,'input',/неизвестная сигнатура|дополнительные|фрагменты/i);
    // Keep ambiguous contacts and parameter forms in the original roles.
    // Same-role editing of a declaration remains available in the detached copy.
    edit(string,{editRole:'parameter',editDefault:'"Новый проект"'});
    assert.equal(win.parseArduinoCode(code()).variables[string].default,'"Новый проект"');
    edit(blanks,{editRole:'parameter',editDefault:'3',editNativeType:'int',editNativeDescription:'Edited',editNativeName:'blankCount'});
    assert.equal(win.parseArduinoCode(code()).variables.blankCount.default,'3');
    $('btnFullAddVariable').click(); $('editNativeName').value='extraOutput'; $('editAlias').value='extraOutput'; $('editRole').value='output'; $('editNativeType').value='bool'; $('modalSave').click();
    assert.ok(win.parseArduinoCode(code()).variables.extraOutput);
    $('btnFullAddVariable').click(); $('editNativeName').value='unusedContact'; $('editAlias').value='unusedContact'; $('modalSave').click();
    edit('unusedContact',{editRole:'parameter',editDefault:'true'});
    assert.equal(win.parseArduinoCode(code()).variables.unusedContact.role,'parameter');
    const unused=[...$('varBody').rows].find(row=>row.dataset.key==='unusedContact'); assert.ok(unused);
    unused.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true})); $('editFullDelete').click();
    assert.equal(win.parseArduinoCode(code()).variables.unusedContact,undefined);
    $('codeInput').value=code().replace('void loop() {','void loop() {\nextraOutput = true;'); parse();
    assert.match(code(),/INO2UBI_FULL_OUTPUT/);
    const edited=await generate();
    const checked=reader.parse(edited); assert.equal(checked.blocks[0].format,'professional');
    assert.ok(checked.blocks[0].parameters.some(item=>item.name==='Название проекта'));
    assert.ok(checked.blocks[0].parameters.some(item=>item.name==='Кол-во пустых строк перед выводом'||item.name==='blankCount'));
    $('btnReturnNative').click(); assert.deepEqual(await generate(),native);
    full(); assert.equal(win.parseArduinoCode(code()).variables.blankCount.default,'3');
    await open(edited,'Controller.ubi',''); assert.equal(reader.parse(edited).blocks.length,1);
    console.log('PASS controller: ambiguous conversion refused, independent copy editing, contacts, native return and reopen');

    await open(source,'ECOINS-7-blocks-test.ubl','15.04.'); full();
    const count=variable('Количество переменных'), mode=variable('Тип переменных');
    assert.ok(count && mode); assert.match(code(),/uint8_t arr\[1\]/); assert.match(code(),/\/\/ int16_t arr\[/);
    const nativeResult = reader.parse(source), reverse=win.ino2ubiReverseProject;
    const selection=reverse.select(nativeResult,reverse.choices(nativeResult).find(option=>option.title.startsWith('15.04.')));
    const projected=reverse.project(selection.result,selection.option,{filename:'Plotter.ubl',core:'2.0.17'}).package;
    const block=selection.result.blocks[0], config={};
    config[block.parameters.find(parameter=>parameter.name==='Количество переменных').key]='5';
    config[block.parameters.find(parameter=>parameter.name==='Тип переменных').key]='W';
    const alternative=reverse.generationPreview(selection.result,block.key,projected.blocks[0].workspace,config,'ESP32',false,true,true,true,true,true,true);
    assert.match(alternative.source,/int16_t arr\[5\]/); assert.match(alternative.source,/int16_t buf\[5\]/);
    assert.match(alternative.source,/buf\[4\]=ubi_input_15/);
    denied(count,'input',/закреплённой конфигурацией|не доказана|чтения/);
    denied(mode,'input',/закреплённой конфигурацией|не доказана|чтения/);
    assert.equal(win.parseArduinoCode(code()).variables[count].role,'parameter');
    assert.equal(ui.generate(),null); assert.match(ui.status().text,/статической конфигурацией/);
    edit(mode,{editRole:'parameter',editDefault:"'B'"});
    // Manual adaptation of the selected byte variant to a dynamic size: the
    // storage is bounded by ten channels and every channel is initialized.
    const bounded='('+count+' < 10 ? '+count+' : 10)';
    $('codeInput').value=code().replace('uint8_t arr[1]','uint8_t arr[10]').replace('uint8_t buf[1]','uint8_t buf[10]')
      .replace('buf[0]=ubi_input_1;',Array.from({length:10},(_,i)=>`buf[${i}]=ubi_input_${i+1};`).join('\n'))
      .replace('i<'+count+';','i<'+bounded+';').replace(','+count+'); //--output var',','+bounded+'); //--output var')
      .replace(new RegExp('^// INO2UBI_FIXED .*"name":"'+count+'".*\\n','m'),'');
    manualRole(count,'in'); parse(); $('btnFullFixConfig').click(); resolveReview();
    assert.match(code(),new RegExp('const char '+mode+" = 'B'"),ui.status().text);
    const plotter=await generate();
    await open(plotter,'Plotter.ubi',''); assert.ok(reader.parse(plotter).blocks[0].inputs.some(item=>item.name===count));
    console.log('PASS Plotter: selected arrays, preserved alternatives, manual dynamic size adaptation and export/reopen');

    await open(source,'ECOINS-7-blocks-test.ubl','1.9.'); full();
    const filter=variable('Фильтр бегущего среднего'); assert.ok(filter);
    assert.match(code(),/RT_HW_FILTER_RING_AVERAGE<uint32_t,5>/);
    denied(filter,'input',/закреплённой конфигурацией|не доказана|чтения/); assert.equal(ui.generate(),null); assert.match(ui.status().text,/статической конфигурацией/);
    // A runtime value cannot be a template argument. Choose two compile-time
    // specializations manually and dispatch between them in the original code.
    $('codeInput').value=code().replace('RT_HW_FILTER_RING_AVERAGE<uint32_t,5> filterSpeed;',
      'RT_HW_FILTER_RING_AVERAGE<uint32_t,5> filterSpeed;\nRT_HW_FILTER_RING_AVERAGE<uint32_t,10> filterSpeed10;')
      .replace('filterSpeed.filtered(shed.cycle);',`if(${filter}==10) filterSpeed10.filtered(shed.cycle); else filterSpeed.filtered(shed.cycle);`)
      .replaceAll('filterSpeed.vr',`(${filter}==10 ? filterSpeed10.vr : filterSpeed.vr)`)
      .replace(new RegExp('^// INO2UBI_FIXED .*"name":"'+filter+'".*\\n','m'),'');
    manualRole(filter,'in'); resolveReview(); const core=await generate();
    await open(core,'CORE.ubi',''); assert.ok(reader.parse(core).blocks[0].inputs.some(item=>item.name===filter));
    console.log('PASS CORE: template selected, manual runtime dispatch and export/reopen');
    await open(source,'ECOINS-7-blocks-test.ubl','10.10.03.'); full();
    const pin=variable('pin'); assert.ok(pin);
    edit(pin,{editRole:'parameter',editDefault:'4'}); edit(pin,{editRole:'input'});
    const basic=await generate(); await open(basic,'BasicCopy.ubi','');
    assert.equal(reader.parse(basic).blocks[0].format,'professional');
    console.log('PASS Basic independent copy: role roundtrip and new UBI reopen');
    assert.deepEqual(fs.readFileSync(zip),originalZip); assert.deepEqual(read(),source);
    console.log('PASS original ZIP/UBL unchanged');
  } finally {ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
