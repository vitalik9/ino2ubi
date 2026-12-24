'use strict';
// node tests/flprog-network-variable-roles-regression.js <unpacked original archive>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');
const { parseUbi } = require('./lib/ubi');
const directory = process.argv[2];
assert.ok(directory, 'Specify the directory with original FLProg blocks');
const paths = fs.readdirSync(directory, {recursive:true});
const fixtures = ['FLProg_NTP_LocalTime_Professional.ubi','FLProg_Network_MQTT_Subscribe_Professional.ubi'];
const win=loadProduction();
const samples=fixtures.map(name=>{
  const filename=paths.find(p=>path.basename(p)===name); assert.ok(filename,name);
  const bytes=fs.readFileSync(path.join(directory,filename));
  const result=win.ino2ubiReverseParser.parse(bytes);
  const p=win.ino2ubiReverseProject.project(result,win.ino2ubiReverseProject.choices(result)[0],{filename:name,core:'2.0.17'});
  return {name,filename,bytes,source:(p.workspace||p.package.blocks[0].workspace).source};
});win.close();
(async()=>{
  const ui=await openApp();const {$,win}=ui;
  try {
    const row=key=>[...$('varBody').rows].find(r=>r.dataset.key===key);
    const edit=key=>{assert.ok(row(key),key);row(key).dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));assert.ok(!$('modalEdit').hidden);};
    const role=value=>{$('editRole').value=value;$('editRole').dispatchEvent(new win.Event('change',{bubbles:true}));};
    const commit=()=>{$('modalSave').click();assert.ok($('modalEdit').hidden,$('modalEditBody').textContent);};
    const save=async()=>JSON.parse(await ui.readText(ui.saveProject()));
    const generate=async()=>{const file=ui.generate();assert.ok(file,ui.status().text+' '+ui.diagnostics());return parseUbi(win,await ui.readUbi(file));};
    ui.code=samples[0].source;ui.parse();assert.equal(ui.status().error,false,ui.status().text);
    const before=await save();assert.equal(Object.keys(before.parsed.variables).length,23);
    const defaults={NET_KIND:'2',NET_NUM:'1',SERVER:'pool.ntp.org',PERIOD_S:'3600',TIMEOUT_MS:'3000',UTC_MIN:'120',DST_MODE:'0'};
    // Reject invalid default without committing any changes.
    edit('PERIOD_S');role('parameter');$('editDefault').value='not-a-number';$('modalSave').click();assert.ok(!$('modalEdit').hidden);assert.deepEqual(await save(),before);$('modalCancel').click();
    // Reject duplicate display names before mutating the draft.
    edit('PERIOD_S');role('parameter');$('editAlias').value='NET_NUM';$('modalSave').click();assert.ok(!$('modalEdit').hidden);assert.deepEqual(await save(),before);$('modalCancel').click();
    // Boolean inputs use a valid checkbox default, and can return to input.
    edit('EN');role('parameter');assert.equal($('editDefault').value,'false');commit();
    let boolProject=await save();assert.equal(boolProject.parsed.variables.EN.default,'false');assert.equal(boolProject.parsed.variables.EN.species,'checkbox');
    let boolUbi=await generate();assert.equal(boolUbi.inputs.length,8);assert.equal(boolUbi.params.length,1);assert.ok(boolUbi.section('loop','display').includes('<PAR:EN>'));
    edit('EN');role('input');commit();boolUbi=await generate();assert.equal(boolUbi.inputs.length,9);assert.equal(boolUbi.params.length,0);
    for(const [key,value] of Object.entries(defaults)){
      edit(key);role('parameter');assert.equal($('editAlias').value,key);$('editDefault').value=value;commit();assert.equal(row(key).cells[2].textContent,'parameter');
    }
    let p=await save();assert.equal(p.code,samples[0].source);
    for(const [key,value] of Object.entries(defaults)){assert.equal(p.parsed.variables[key].type,before.parsed.variables[key].type);assert.equal(p.parsed.variables[key].default,value);}
    let ubi=await generate();assert.equal(ubi.inputs.length,2);assert.equal(ubi.outputs.length,14);assert.equal(ubi.params.length,7);
    for(const key of Object.keys(defaults)){assert.ok(ubi.params.some(x=>x.name===key),key);assert.ok(ubi.section('loop','display').includes('<PAR:'+key+'>'),key);assert.ok(!ubi.section('loop','display').includes('<IO:'+key+'>'),key);}
    // JSON round trip preserves explicit role overrides even though the INO is unchanged.
    $('btnClear').click();$('status').textContent='';await ui.openProjectFile('ntp-roles.i2u.json',JSON.stringify(p));
    assert.equal(row('SERVER').cells[2].textContent,'parameter');
    // Set a parameter-only field through the existing properties editor.
    $('varBody').querySelector('button[aria-label="Свойства параметра PERIOD_S"]').click();
    $('parameterMinimum').value='1';$('parameterMaximum').value='7200';commit();
    edit('PERIOD_S');role('input');commit();
    p=await save();assert.equal(p.parsed.variables.PERIOD_S.role,'input');assert.equal(p.parsed.variables.PERIOD_S.minimumValue,undefined);assert.equal(p.parsed.variables.PERIOD_S.maximumValue,undefined);assert.equal(p.parsed.variables.PERIOD_S.species,undefined);
    ubi=await generate();assert.equal(ubi.inputs.length,3);assert.equal(ubi.params.length,6);assert.ok(ubi.section('loop','display').includes('<IO:PERIOD_S>'));assert.ok(!ubi.section('loop','display').includes('<PAR:PERIOD_S>'));
    console.log('PASS NTP Professional: 9 inputs → 2 inputs + 7 parameters, JSON, defaults, reverse role, native tags');
    $('btnClear').click();ui.code=samples[1].source;ui.parse();assert.equal(ui.status().error,false,ui.status().text);
    const mqtt=await save();const key=Object.keys(mqtt.parsed.variables).find(k=>mqtt.parsed.variables[k].role==='input'&&mqtt.parsed.variables[k].type==='String');
    assert.ok(key,JSON.stringify(mqtt.parsed.variables));edit(key);role('parameter');$('editDefault').value='test/topic';commit();ubi=await generate();assert.equal(ubi.inputs.length,1);assert.equal(ubi.params.length,1);assert.ok(ubi.section('loop','display').includes('<PAR:'+key+'>'));
    edit(key);role('input');commit();ubi=await generate();assert.equal(ubi.inputs.length,2);assert.equal(ubi.params.length,0);assert.ok(ubi.section('loop','display').includes('<IO:'+key+'>'));
    console.log('PASS MQTT Subscribe Professional: String input ↔ parameter');
    for(const sample of samples)assert.deepEqual(fs.readFileSync(path.join(directory,sample.filename)),sample.bytes);
  }finally{ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
