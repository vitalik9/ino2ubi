'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root}=require('./lib/load');
const {openApp}=require('./lib/ui');
const artifactDirectory=process.argv[2];
if (artifactDirectory) fs.mkdirSync(artifactDirectory,{recursive:true});
const artifact=(name,value)=>{if(artifactDirectory) fs.writeFileSync(path.join(artifactDirectory,name),value,{flag:'wx'});};
(async()=>{
  const ui=await openApp(),{win,$}=ui;
  try {
    const row=name=>[...$('varBody').rows].find(r=>r.dataset.key===name);
    const edit=name=>{assert.ok(row(name),name);row(name).dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));assert.ok(!$('modalEdit').hidden);};
    const option=role=>[...$('editRole').options].find(o=>o.value===role);
    const choose=role=>{$('editRole').value=role;$('editRole').dispatchEvent(new win.Event('change',{bubbles:true}));};
    const save=async()=>JSON.parse(await ui.readText(ui.saveProject()));
    const commit=()=>{$('modalSave').click();assert.ok($('modalEdit').hidden,$('modalEditBody').textContent+' '+ui.status().text);};
    const move=(name,role)=>{edit(name);assert.equal(option(role).disabled,false,option(role).title);choose(role);commit();assert.equal(row(name).cells[2].textContent,role);};
    const exportBytes=async()=>{const file=ui.generate();assert.ok(file,ui.status().text+' '+ui.diagnostics());return Buffer.from(await ui.readBytes(file));};
    const source=`int sensor = 3; // value from sensor
int result = 0;
int gain = 2;
int state = 0;
void setup() {}
void loop() { result = sensor * gain + state; ++state; }`;
    ui.code=source;ui.parse();assert.equal(ui.status().error,false,ui.status().text);
    const bodies=()=>['setup','loop'].map(fn=>win.extractFunctionBody($('codeInput').value,fn));
    const before=bodies();
    move('sensor','input');assert.match($('codeInput').value,/int sensor = 3; \/\/ in: sensor/);move('sensor','variable');
    move('result','output');move('result','variable');
    move('gain','parameter');move('gain','variable');
    move('sensor','input');move('sensor','parameter');move('sensor','input');
    assert.deepEqual(bodies(),before);assert.match($('codeInput').value,/value from sensor/);
    console.log('PASS INO variable/input/output/parameter roundtrips, annotations and algorithm');
    edit('state');assert.equal(option('input').disabled,false);assert.match(option('input').title,/запис|состояни/);
    choose('input');assert.match($('editRoleReasons').textContent,/Рекомендации.*запис/);commit();
    assert.equal(row('state').cells[2].textContent,'input');
    assert.equal(win.ino2ubiVariableRoles.analyze($('codeInput').value).variables.find(v=>v.name==='state').categories.parameter.allowed,false);
    move('state','variable');assert.deepEqual(bodies(),before);
    const snapshot=await save();
    edit('gain');choose('parameter');$('editDefault').value='invalid';$('modalSave').click();assert.ok(!$('modalEdit').hidden);assert.deepEqual(await save(),snapshot);$('modalCancel').click();
    console.log('PASS manual draft role choice, unchanged analysis and atomic invalid default');
    const include='#include <flprogMqttUserBlocks.h>';
    const call='flpMqttBlocks().control(nullptr,true,Connect,false,Broker,1883,"id","","",0,0);';
    const mqtt=[include,'bool Connect; // in','String Broker; // in','void setup() {}','void loop() {',call,'}'].join('\n');
    const eligibility=(source,name='Connect')=>win.ino2ubiVariableRoles.analyze(source).variables.find(item=>item.name===name).categories.parameter;
    assert.equal(eligibility(mqtt).allowed,true);
    for (const source of [mqtt.replace(include,''),mqtt.replace(include,'')+'\n'+include,mqtt.replace(include,'#ifdef EXTERNAL\n'+include+'\n#endif'),
      mqtt.replace('control(', 'other('), mqtt.replace(',0,0);',',0);'),
      mqtt.replace(call,'auto flpMqttBlocks = adapter;\n'+call),
      mqtt.replace(call,'consume(&Connect);\n'+call),mqtt.replace(call,'#ifdef EXTERNAL\n'+call+'\n#endif')])
      assert.equal(eligibility(source).allowed,false,source);
    assert.equal(eligibility(mqtt,'Broker').allowed,false);
    console.log('PASS FLProg scalar call proof, unknown signatures, references, shadowing and preprocessor guards');
    move('result','output');move('gain','parameter');
    const project=await save();const bytes=await exportBytes();
    artifact('role-test.ino',source);artifact('role-test.i2u.json',JSON.stringify(project,null,2));artifact('role-test-Professional.ubi',bytes);
    const model=win.ino2ubiReverseParser.parse(bytes);
    assert.equal(model.format,'professional');assert.equal(model.blocks[0].inputs.length,1);assert.equal(model.blocks[0].outputs.length,1);assert.equal(model.blocks[0].parameters.length,1);
    $('btnClear').click();$('status').textContent='';await ui.openProjectFile('roles.i2u.json',JSON.stringify(project));
    assert.equal(row('sensor').cells[2].textContent,'input');assert.equal(row('gain').cells[2].textContent,'parameter');assert.deepEqual(bodies(),before);
    $('varBody').querySelector('button[aria-label="Свойства параметра gain"]').click();
    $('parameterDefault').value='7';commit();move('gain','variable');
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.gain.default,'7');
    console.log('PASS Professional UBI and JSON reopen with roles');
    $('btnClear').click();ui.code=fs.readFileSync(path.join(root,'examples','CascadeLine10_v15.ino'),'utf8');ui.parse();
    const cascade=await save();edit('activeCount');assert.equal(option('input').disabled,false,option('input').title);choose('input');assert.equal($('editDetachVisibility').parentElement.hidden,false);$('modalSave').click();assert.equal($('modalEdit').hidden,false);assert.deepEqual(await save(),cascade);$('modalCancel').click();
    edit('fb2');assert.equal(option('variable').disabled,false,option('variable').title);choose('variable');assert.equal($('editDetachVisibility').parentElement.hidden,false);$('modalCancel').click();
    move('fb2','parameter');
    const changedCascade=win.ino2ubiReverseParser.parse(await exportBytes());
    assert.equal(changedCascade.blocks[0].inputs.length,Object.values(cascade.parsed.variables).filter(v=>v.role==='input').length-1);
    assert.equal(changedCascade.blocks[0].conditions.length,9);
    move('fb2','input');
    move('cmdStart','parameter');move('cmdStart','input');const after=await save();
    assert.deepEqual(after.parsed.conditions,cascade.parsed.conditions);assert.equal((after.code.match(/visible:/g)||[]).length,(cascade.code.match(/visible:/g)||[]).length);
    assert.equal(win.extractFunctionBody(after.code,'loop'),win.extractFunctionBody(cascade.code,'loop'));
    const cascadeBytes=await exportBytes();artifact('CascadeLine10-roles.i2u.json',JSON.stringify(after,null,2));
    const cascadeUbi=win.ino2ubiReverseParser.parse(cascadeBytes);assert.equal(cascadeUbi.blocks[0].conditions.length,9);
    console.log('PASS CascadeLine10 explicit visibility detachment, conditional input/parameter roundtrip and export');
    async function openNative(data,filename,selection) {
      $('btnClear').click();$('status').textContent='';
      Object.defineProperty($('fileUbi'),'files',{value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(data).buffer}],configurable:true});
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for(let i=0;i<250&&$('ubiPicker').hidden&&!ui.status().error;i++) await new Promise(r=>setTimeout(r,10));
      if(!$('ubiPicker').hidden) {
        const available=[...$('ubiChoice').options].filter(o=>!o.disabled),choice=available.find(o=>o.textContent.trim().startsWith(selection))||available[0];
        assert.ok(choice,selection);$('ubiChoice').value=choice.value;$('ubiChoice').dispatchEvent(new win.Event('change'));$('btnImportUbi').click();
      }
      assert.equal(ui.status().error,false,ui.status().text);
    }
    await openNative(cascadeBytes,'CascadeLine10.ubi','');
    let testedHiddenReasons=false;
    for (const name of [...$('varBody').rows].filter(r=>r.cells[2].textContent==='input').map(r=>r.dataset.key)) {
      edit(name);
      const unavailable=[...$('editRole').options].filter(o=>o.disabled);
      if(unavailable.length) {
        assert.ok(unavailable.every(o=>o.title),'individual reasons remain available');
        assert.equal($('editRoleReasons').textContent,'');
        assert.equal($('editRoleReasons').hidden,true);
        assert.equal($('editRole').title,'');
        testedHiddenReasons=true;
      }
      $('modalCancel').click();
      if(testedHiddenReasons) break;
    }
    assert.ok(testedHiddenReasons,'native input must exercise unavailable alternative roles');
    console.log('PASS native input does not show reasons for unselected roles');
    const ubl=fs.readFileSync(path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl'));
    await openNative(ubl,'ECOINS-7-blocks-test.ubl','10.10.03.');
    const legacyBefore=win.ino2ubiReverseParser.parse(await exportBytes());assert.equal(legacyBefore.format,'legacy');
    const pin=legacyBefore.blocks[0].inputs[0];assert.ok(pin);
    move('pin','parameter');const basicBytes=await exportBytes();artifact('pin-parameter-Basic.ubi',basicBytes);
    let legacy=win.ino2ubiReverseParser.parse(basicBytes);assert.equal(legacy.format,'legacy');assert.notEqual(legacy.blocks[0].parameters[0].logicalId.value,pin.logicalId.value);
    const independentPinId=legacy.blocks[0].parameters[0].logicalId.value;
    move('pin','input');legacy=win.ino2ubiReverseParser.parse(await exportBytes());assert.equal(legacy.blocks[0].inputs[0].logicalId.value,independentPinId);assert.equal(legacy.blocks[0].code.loop.text,legacyBefore.blocks[0].code.loop.text);
    console.log('PASS Basic independent block from UBL, role roundtrip, SIXX identity and code');
    await openNative(bytes,'Roles.ubi','');
    const nativeBefore=await save();
    const nativeInput=[...$('varBody').rows].find(r=>r.cells[2].textContent==='input');assert.ok(nativeInput);
    const key=nativeInput.dataset.key;move(key,'parameter');move(key,'input');
    const nativeAfter=win.ino2ubiReverseParser.parse(await exportBytes());assert.equal(nativeAfter.format,'professional');assert.equal(nativeAfter.blocks[0].inputs.length,1);
    assert.ok(nativeBefore);
    console.log('PASS independent Professional UBI role roundtrip');
    // Build a catalogue from the verified simple UBI, with an explicitly editable native fixture.
    const nativeDoc=new win.DOMParser().parseFromString(bytes.toString('utf16le').replace(/^\uFEFF/,''),'application/xml');
    for (const node of nativeDoc.getElementsByTagName('sixx.object')) if(node.getAttribute('sixx.name')==='isReadOnly') node.setAttribute('sixx.type','False');
    const catalogue=Buffer.from('<sixx.object sixx.type="BlocksLibraryGroup" sixx.id="stage31-catalogue">'+
      '<sixx.object sixx.name="typeClass" sixx.type="UserBlockFolderDescriptor"><sixx.object sixx.name="name" sixx.type="String">Roles</sixx.object></sixx.object>'+
      '<sixx.object sixx.name="elements" sixx.type="OrderedCollection">'+new win.XMLSerializer().serializeToString(nativeDoc.documentElement)+'</sixx.object></sixx.object>');
    await openNative(catalogue,'Roles.ubl','Custom Block');
    const scopedBefore=await save();assert.ok(scopedBefore.package?.reverseImport.scopedProfessional);
    const scopedInput=[...$('varBody').rows].find(r=>r.cells[2].textContent==='input');
    const scopedKey=scopedInput.dataset.key;move(scopedKey,'parameter');move(scopedKey,'input');
    const scopedAfter=win.ino2ubiReverseParser.parse(await exportBytes());assert.equal(scopedAfter.format,'professional');
    assert.equal(scopedAfter.blocks[0].inputs.length,1);
    console.log('PASS Professional independent native block isolated from UBL');
    $('btnClear').click();ui.code='int left=1, right=2; int target=0; void setup(){} void loop(){target=left+right;}';ui.parse();
    move('left','input');move('left','variable');move('target','output');
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.right.default,'2');
    console.log('PASS compact source and multiple declarators, neighbour preserved');
    $('btnClear').click();
    ui.code='String token = "abc"; // par: token\nbool enabled = false; // variable\nint spare = 7;\nvoid configure(const String &s) {}\nvoid setup(){configure(token); if(enabled){} }\nvoid loop(){}';
    ui.parse();
    const complexBodies=bodies();
    move('token','input');move('token','parameter');move('enabled','input');move('enabled','parameter');move('spare','parameter');move('spare','input');
    assert.deepEqual(bodies(),complexBodies);
    const complex=await save();
    $('btnClear').click();await ui.openProjectFile('manual-roles.i2u.json',JSON.stringify(complex));
    assert.equal(row('token').cells[2].textContent,'parameter');assert.equal(row('spare').cells[2].textContent,'input');
    assert.deepEqual(bodies(),complexBodies);
    console.log('PASS String in setup, bool in setup, unused scalar and JSON manual role transitions');
    $('btnClear').click();
    ui.code='#include <ESP8266WiFi.h>\nbool unused;\nvoid setup(){}\nvoid loop(){}';
    ui.parse();move('unused','input');move('unused','parameter');
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.unused.default,'false');
    console.log('PASS unrelated platform error does not prevent editing a draft');
    $('btnClear').click();
    ui.code='bool debugEnabled = false;\nint Out=0; // out\nvoid setup(){}\nvoid loop(){if(debugEnabled)Out=1;}';
    ui.parse();$('btnSuggestParameters').click();
    $('parameterCandidatesBody').querySelector('input[aria-label="Выбрать debugEnabled"]').click();
    $('btnApplyParameterCandidates').click();
    assert.equal(row('debugEnabled').cells[2].textContent,'parameter');
    move('debugEnabled','input');move('debugEnabled','parameter');move('debugEnabled','variable');
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.debugEnabled.type,'bool');
    console.log('PASS automatically suggested scalar parameter returns to input and variable');
    // Exercise actual .ino file loading, not merely the textarea, and verify
    // both directions in the downloaded UBI while the changed roles are active.
    $('btnClear').click();
    const fileSource='bool enable = true; // par: Разрешение\nbool signal = false; // in: signal\nbool result = false; // out: result\nvoid setup(){}\nvoid loop(){result=enable && signal;}';
    Object.defineProperty($('fileIno'),'files',{value:[{name:'RoleFile.ino',
      arrayBuffer:async()=>new TextEncoder().encode(fileSource).buffer}],configurable:true});
    $('fileIno').dispatchEvent(new win.Event('change'));
    for(let i=0;i<100&&!$('codeInput').value.includes('bool enable');i++) await new Promise(r=>setTimeout(r,10));
    ui.parse();
    const blockModel=async()=>win.ino2ubiReverseParser.parse(await exportBytes()).blocks[0];
    const originalFileBlock=await blockModel();
    move('enable','input');move('signal','parameter');
    const swapped=await blockModel();
    assert.ok(swapped.inputs.some(i=>i.name==='enable'));
    assert.ok(swapped.parameters.some(i=>i.name==='signal'));
    assert.equal(swapped.inputs.length,originalFileBlock.inputs.length);
    assert.equal(swapped.parameters.length,originalFileBlock.parameters.length);
    move('signal','input');move('enable','parameter');
    const returned=await blockModel();
    assert.ok(returned.inputs.some(i=>i.name==='signal'));
    assert.ok(returned.parameters.some(i=>i.name==='enable'));
    assert.equal(win.extractFunctionBody($('codeInput').value,'loop'),win.extractFunctionBody(fileSource,'loop'));
    console.log('PASS actual INO file load, parameter/input swap and both UBI exports');
    $('btnClear').click();
    ui.code='int count = 2; // par: count\nbool in1 = false; // in: in1 | visible: count >= 1\nbool out1 = false; // out: out1 | visible: count >= 1\nvoid setup(){}\nvoid loop(){if (count >= 1) { out1 = in1; }}';
    ui.parse();
    const bodyBefore=bodies();
    const visibleOriginal=await blockModel();
    edit('count');assert.equal(option('input').disabled,false,option('input').title);choose('input');
    assert.equal($('editDetachVisibility').parentElement.hidden,false);
    $('editDetachVisibility').checked=true;commit();
    assert.equal(row('count').cells[2].textContent,'input');
    const detached=await blockModel();
    assert.equal(detached.inputs.length,visibleOriginal.inputs.length+1);
    assert.equal(detached.parameters.length,visibleOriginal.parameters.length-1);
    assert.equal(detached.conditions.length,0);
    assert.deepEqual(bodies(),bodyBefore);
    move('count','parameter');
    const restored=await blockModel();
    assert.equal(restored.inputs.length,visibleOriginal.inputs.length);
    assert.equal(restored.parameters.length,visibleOriginal.parameters.length);
    assert.deepEqual(bodies(),bodyBefore);
    console.log('PASS explicit detachment of generation-time visibility, actual UBI export and reverse role change');

  }finally{ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
