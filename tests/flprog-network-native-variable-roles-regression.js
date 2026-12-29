'use strict';
// Reproduce the actual UI scenario: open original UBI, edit the variable in
// its existing modal (without copying INO or pressing Parse), export new UBI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');
const { parseUbi } = require('./lib/ubi');
const directory = process.argv[2];
assert.ok(directory, 'Specify unpacked original Блоки_FLProg.zip');
const filenames = fs.readdirSync(directory, {recursive:true});
const fixtures = ['FLProg_Network_MQTT_Core_Professional.ubi', 'FLProg_NTP_LocalTime_Professional.ubi', 'FLProg_Network_MQTT_Core.ubi'];
const originals = fixtures.map(name => {
  const file = filenames.find(f => path.basename(f) === name); assert.ok(file,name);
  return {name, file:path.join(directory,file), bytes:fs.readFileSync(path.join(directory,file))};
});
(async()=>{
  const ui = await openApp(); const {$,win} = ui;
  try {
    const row = key => [...$('varBody').rows].find(r => r.dataset.key===key);
    const activeTab = () => win.document.querySelector('.tab.active')?.dataset.tab;
    const variablesVisible = () => { assert.equal(activeTab(),'variables');assert.ok($('tabVariables').classList.contains('active'));assert.ok(!$('tabPackage').classList.contains('active')); };
    const settingsAvailable = () => { assert.equal($('enableInput').disabled,false);assert.equal($('allowMultipleInstances').disabled,false); };
    const edit = key => { variablesVisible(); assert.ok(row(key), key); row(key).dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true})); assert.equal($('modalEdit').hidden,false); };
    const role = value => { $('editRole').value=value; $('editRole').dispatchEvent(new win.Event('change',{bubbles:true})); };
    const save = () => { $('modalSave').click(); assert.ok($('modalEdit').hidden, $('modalEditBody').textContent+'; '+ui.status().text); };
    const snapshot = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const generate = async () => { const file = ui.generate(); assert.ok(file,ui.status().text+' '+ui.diagnostics()); return {file, xml:await ui.readUbi(file)}; };
    const open = async sample => {
      $('btnClear').click();
      win.document.querySelector('[data-tab=package]').click();
      Object.defineProperty($('fileUbi'),'files',{value:[{name:sample.name,arrayBuffer:async()=>Uint8Array.from(sample.bytes).buffer}],configurable:true});
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for(let i=0;i<200 && ui.status().text.includes('Чтение UBI/UBL');i++) await new Promise(r=>setTimeout(r,10));
      if(!$('ubiPicker').hidden) $('btnImportUbi').click();
      assert.equal(ui.status().error,false,ui.status().text);
    };
    const checkRole = (key, wanted) => assert.equal(row(key).cells[2].textContent,wanted,key);
    const denied = async (key, reason) => {
      const before=await snapshot();
      edit(key);
      const option=$('editRole').querySelector('option[value="parameter"]');
      assert.ok(option.disabled,key); assert.match(option.title,reason);
      role('parameter'); $('modalSave').click();
      assert.ok(!$('modalEdit').hidden); assert.match($('modalEditBody').querySelector('.status').textContent,reason);
      $('modalCancel').click(); assert.deepEqual(await snapshot(),before);
    };
    await open(originals[0]);variablesVisible();settingsAvailable();
    let generated = await generate(); assert.deepEqual(Buffer.from(await ui.readBytes(generated.file)),originals[0].bytes,'Unchanged Professional export');
    const before = await snapshot();
    const originalMultiple = $('allowMultipleInstances').checked;
    const originalEn = $('enableInput').checked;
    $('allowMultipleInstances').click();
    assert.equal(ui.status().error,false,ui.status().text);assert.equal($('allowMultipleInstances').checked,!originalMultiple);
    generated=await generate();assert.equal(parseUbi(win,generated.xml).isUseItOnce,originalMultiple);
    $('allowMultipleInstances').click();assert.equal(ui.status().error,false,ui.status().text);
    generated=await generate();assert.equal(parseUbi(win,generated.xml).isUseItOnce,!originalMultiple);
    $('enableInput').click();assert.equal(ui.status().error,false,ui.status().text);assert.equal($('enableInput').checked,!originalEn);
    generated=await generate();const enabled=parseUbi(win,generated.xml);
    assert.equal(enabled.inputs.some(pin=>pin.name==='En'),!originalEn);
    $('enableInput').click();assert.equal(ui.status().error,false,ui.status().text);
    generated=await generate();assert.equal(parseUbi(win,generated.xml).inputs.some(pin=>pin.name==='En'),originalEn);
    console.log('PASS MQTT Professional visible Variables tab, two-way reuse flag and En controls, actual clicks and regenerated SIXX');
    // Reopen the source so the original native export remains the baseline for role tests.
    await open(originals[0]);variablesVisible();settingsAvailable();
    edit('CON');role('parameter');assert.equal($('editAlias').value,'CON');assert.equal($('editDefault').value,'false');
    $('editDefault').value='bad';$('modalSave').click();assert.equal($('modalEdit').hidden,false);assert.match($('modalEditBody').querySelector('.status').textContent,/bool/);$('modalCancel').click();
    assert.deepEqual(await snapshot(),before,'Invalid edit must not commit');
    edit('CON');role('parameter');save();checkRole('CON','parameter');
    await denied('Broker',/неизвестная сигнатура.*ссылке/i);
    edit('Port');role('parameter');$('editDefault').value='1883';save();checkRole('Port','parameter');
    generated=await generate();let ubi=parseUbi(win,generated.xml);
    assert.equal(ubi.inputs.length,10);assert.equal(ubi.outputs.length,7);assert.equal(ubi.params.length,2);
    for(const key of ['CON','Port'])assert.ok(ubi.section('loop','display').includes('<PAR:'+key+'>'),key);
    assert.ok(ubi.section('loop','display').includes('<IO:Broker>'));
    let saved=await snapshot();assert.equal(saved.package.roleReconstruction,true);assert.equal(saved.code,before.code);assert.equal(saved.package.reverseImport.original,before.package.reverseImport.original);
    $('btnClear').click();$('status').textContent='';await ui.openProjectFile('mqtt-roles.i2u.json',JSON.stringify(saved));
    assert.equal(ui.status().error,false,ui.status().text);variablesVisible();settingsAvailable();checkRole('Port','parameter');
    edit('CON');role('input');save();checkRole('CON','input');
    generated=await generate();ubi=parseUbi(win,generated.xml);assert.equal(ubi.inputs.length,11);assert.equal(ubi.params.length,1);assert.ok(ubi.section('loop','display').includes('<IO:CON>'));
    let count=ui.downloads.length;$('btnDownloadUbiSource').click();assert.equal(ui.downloads.length,count+1);assert.deepEqual(Buffer.from(await ui.readBytes(ui.downloads.at(-1))),originals[0].bytes);
    console.log('PASS MQTT Core Professional: CON bool, Port, protected Broker reference, JSON, reverse role and original bytes');
    await open(originals[1]);variablesVisible();settingsAvailable();
    const ntpMultiple = $('allowMultipleInstances').checked;
    $('allowMultipleInstances').click();assert.equal(ui.status().error,false,ui.status().text);
    generated=await generate();assert.equal(parseUbi(win,generated.xml).isUseItOnce,ntpMultiple);
    for (const key of ['NET_KIND','NET_NUM']) await denied(key,/альтернативной ветви/);
    await denied('SERVER',/неизвестная сигнатура.*ссылке/i);
    const values={PERIOD_S:'3600',TIMEOUT_MS:'3000',UTC_MIN:'120',DST_MODE:'0'};
    for(const [key,value] of Object.entries(values)){
      edit(key);role('parameter');$('editDefault').value=value;save();checkRole(key,'parameter');
    }
    generated=await generate();ubi=parseUbi(win,generated.xml);assert.equal(ubi.inputs.length,5);assert.equal(ubi.outputs.length,14);assert.equal(ubi.params.length,4);assert.equal(ubi.isUseItOnce,ntpMultiple);
    for(const key of Object.keys(values))assert.ok(ubi.section('loop','display').includes('<PAR:'+key+'>'),key);
    for(const key of ['NET_KIND','NET_NUM','SERVER'])assert.ok(ubi.section('loop','display').includes('<IO:'+key+'>'),key);
    edit('PERIOD_S');role('input');save();generated=await generate();ubi=parseUbi(win,generated.xml);assert.equal(ubi.inputs.length,6);assert.equal(ubi.params.length,3);assert.ok(ubi.section('loop','display').includes('<IO:PERIOD_S>'));
    console.log('PASS NTP Professional: 9 → 5 inputs + 4 parameters, reverse role and protected branches');
    await open(originals[2]);variablesVisible();settingsAvailable();edit('CON');role('parameter');$('editAlias').value='CON';$('editDefault').value='false';save();checkRole('CON','parameter');
    generated=await generate();ubi=parseUbi(win,generated.xml);assert.equal(ubi.inputs.length,11);assert.equal(ubi.params.length,1);
    console.log('PASS Basic existing flow');
    for(const original of originals)assert.deepEqual(fs.readFileSync(original.file),original.bytes);
  } finally {ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
