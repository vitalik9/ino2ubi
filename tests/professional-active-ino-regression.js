'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadProduction}=require('./lib/load');
const {openApp}=require('./lib/ui');

const filename='MQTT_ESP_Main_v6.82.2_(Code_-_Professional).ubi';
const original=fs.readFileSync(path.join(root,'examples',filename));
const output=path.join(root,'examples','stage33.2.6');
const fixtures=process.argv.includes('--fixtures');
const exampleValue='mqtt/"quoted"/\\topic';
const plain=value=>JSON.parse(JSON.stringify(value));
const artifact=(name,value)=>{ if (fixtures) fs.writeFileSync(path.join(output,name),value); };

function openModel(win,bytes=original,core='3.1.2') {
  const reverse=win.ino2ubiReverseProject;
  const model=win.ino2ubiReverseParser.parse(bytes);
  assert.equal(model.diagnostics.length,0,JSON.stringify(model.diagnostics));
  const imported=reverse.project(model,reverse.choices(model)[0],{filename,core});
  return {model,block:model.blocks[0],workspace:imported.workspace || imported.package.blocks[0].workspace,imported};
}

function parameterKey(block,fragmentName) {
  const fragment=block.code.fragments.find(item=>item.codeName===fragmentName);
  return block.conditions.find(item=>item.key===fragment.condition.key).parts.find(item=>item.kind==='comparison').operand.target.key;
}

function layout(win,source,block,board,defaults) {
  const state=win.parseArduinoCode(source);
  const plan=state.nativeContainerPlan;
  assert.equal(plan.complete,true);
  assert.equal(plan.block.codeParts.length,14);
  assert.equal(plan.activeGeneration.active.length,8);
  assert.equal(plan.activeGeneration.inactive.length,6);
  assert.equal(plan.activeGeneration.unresolved.length,0);
  const wanted=board==='ESP8266' ? ['const','setup','all','a2'] : ['const1','setup1','all1','a21'];
  wanted.push('lib','broker',...(defaults ? ['set2','a11'] : ['set1','a1']));
  const names=keys=>Array.from(keys,key=>block.code.fragments.find(part=>part.key===key).codeName).sort();
  assert.deepEqual(names(plan.activeGeneration.active),wanted.sort());
  assert.deepEqual(names(plan.activeGeneration.inactive),Array.from(block.code.fragments,part=>part.codeName).filter(name=>!wanted.includes(name)).sort());
  assert.equal(win.ino2ubiReverseProject.reconstructionIssues(source).length,0);
  const cpp=source.split('// INO2UBI_CONTAINER_REQUIRED')[0];
  assert.match(cpp,/void setup\(\) \{[\s\S]*mqttClient\.onConnect/);
  assert.match(cpp,/void loop\(\) \{[\s\S]*mqttServer = \(String \("mqttServer"\)\)/);
  assert.match(cpp,/^String mqttServer;$/m);
  for (const pattern of [/^String mqttServer;$/gm, /\bvoid connectToMqtt\(\)\s*\{/g, /\bvoid onMqttConnect\(/g])
    assert.equal([...cpp.matchAll(pattern)].length,1);
  if (board==='ESP8266') {
    assert.match(cpp,/WiFi\.onStationModeGotIP/);
    assert.doesNotMatch(cpp,/SYSTEM_EVENT_STA_GOT_IP/);
  } else {
    assert.match(cpp,/SYSTEM_EVENT_STA_GOT_IP/);
    assert.doesNotMatch(cpp,/WiFi\.onStationModeGotIP/);
  }
  return state;
}

function cases() {
  const win=loadProduction();
  try {
    const platform=win.ino2ubiPlatformCompatibility;
    const reverse=win.ino2ubiReverseProject;
    const input=openModel(win);
    const {model,block,workspace,imported}=input;
    const config=(esp,defaults)=>({[parameterKey(block,'const')]:esp,[parameterKey(block,'a1')]:defaults});
    const display=(options,board)=>reverse.projectActiveContainer(model,block.key,workspace,options,board);
    assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(plain(imported.package)).bytes),original);
    const fromBackup=reverse.project(model,{...reverse.choices(model)[0],activeNativeProjection:false},{filename,core:'3.1.2'});
    assert.doesNotMatch(fromBackup.package.blocks[0].workspace.source.split('// INO2UBI_CONTAINER_REQUIRED')[0],/^String mqttServer;$/m);
    assert.equal(imported.package.reverseImport.files.length,0);
    for (const board of ['ESP8266','ESP32']) for (const defaults of [true,false]) {
      const core=board==='ESP8266' ? '3.1.2' : '2.0.17';
      const result=display(config(board==='ESP8266',defaults),board);
      assert.equal(result.diagnostics.length,0,result.diagnostics.join('\n'));
      const {source}=result.workspace;
      const state=layout(win,source,block,board,defaults);
      const builder=win.ino2ubiProfessional;
      const independent=Buffer.from(builder.utf16le(builder.build({template:win.ino2ubiProfessionalTemplate,
        source,state,name:workspace.name,allowMultipleInstances:false}).xml));
      const rebuilt=openModel(win,independent,core);
      layout(win,rebuilt.workspace.source,rebuilt.block,board,defaults);
      assert.deepEqual(Array.from(rebuilt.block.code.fragments,part=>part.codeName),Array.from(block.code.fragments,part=>part.codeName));
      const visible=result.preview.visibility.filter(item=>item.active);
      assert.equal(visible.length,defaults ? 0 : 8);
      const native=plain(imported.package);
      native.blocks[0].workspace={...native.blocks[0].workspace,...result.workspace,core};
      native.reverseImport.generationPreviewConfig=Object.entries(config(board==='ESP8266',defaults))
        .map(([parameterKey,value])=>({blockKey:block.key,parameterKey:Number(parameterKey),value}));
      assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(native).bytes),original);
      const other=win.ino2ubiCompat.profileForCore(board==='ESP8266'?'2.0.17':'3.1.2');
      if (board==='ESP32') assert.ok(platform.analyze(source,state,other).issues.some(issue=>
        issue.severity==='error' && issue.message.includes('SYSTEM_EVENT_')));
      artifact(`${board}-${defaults?'default':'custom'}.ino`,source);
      if (board==='ESP8266' && defaults) artifact('MQTT-Professional-independent.ubi',independent);
      console.log(`PASS ${board} Core ${core}, ${defaults?'default':'custom'}: 8 active / 14 retained, INO and Professional export`);
    }
    const fields=reverse.generationPreview(model,block.key,workspace,{},'ESP8266',true,true,true,true,true).parameters;
    const stringKey=fields.find(item=>item.symbol==='willTopic').key;
    const typed=display({...config(true,false),[stringKey]:exampleValue},'ESP8266');
    assert.match(typed.workspace.source.split('// INO2UBI_CONTAINER_REQUIRED')[0],/mqttClient\.setWill\("mqtt\/\\"quoted\\"\/\\\\topic"/);
    const edited=reverse.editActiveContainerParameter(workspace.source,'ubi_parameter_8','false');
    const editedState=win.parseArduinoCode(edited);
    assert.equal(editedState.nativeContainerPlan.block.codeParts.length,14);
    assert.equal(editedState.nativeContainerPlan.activeGeneration.active.length,8);
    assert.match(edited.split('// INO2UBI_CONTAINER_REQUIRED')[0],/mqttClient\.setKeepAlive/);
    const unknown=plain(model);
    unknown.blocks[0].conditions.find(item=>item.key===block.code.fragments.find(part=>part.codeName==='const').condition.key)
      .parts.find(item=>item.operand).valueType={type:'UnsupportedDataType class'};
    const unsafe=reverse.projectActiveContainer(unknown,block.key,workspace,config(true,true),'ESP8266');
    assert.ok(unsafe.diagnostics.some(issue=>issue.includes('условие не определено')));
    const safe=win.parseArduinoCode(unsafe.workspace.source).nativeContainerPlan;
    assert.equal(safe.activeGeneration.active.length,0);
    assert.equal(safe.block.codeParts.length,14);
    assert.doesNotMatch(unsafe.workspace.source.split('// INO2UBI_CONTAINER_REQUIRED')[0],/mqttClient/);
    console.log('PASS string values and undefined conditions preserve all native alternatives');
  } finally { win.close(); }
}

async function editor() {
  const ui=await openApp(), {win,$}=ui;
  try {
    Object.defineProperty($('fileUbi'),'files',{value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(original).buffer}]});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<500 && $('ubiPicker').hidden && !$('codeInput').value && !ui.status().error;i++)
      await new Promise(resolve=>setTimeout(resolve,10));
    if (!$('ubiPicker').hidden) { $('ubiChoice').selectedIndex=0; $('btnImportUbi').click(); }
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal($('coreVersion').value,'3.1.2');
    assert.equal($('platformCompatibility').dataset.status,'clear',$('platformCompatibility').textContent);
    assert.match($('platformCompatibility').textContent,/Платформа совместима\. Адаптация кода не требуется/);
    assert.equal($('btnAdaptCode').hidden,true);
    const model=win.ino2ubiReverseParser.parse(original), block=model.blocks[0];
    const select=(key,value)=>{
      const control=$('generationPreviewParameters').querySelector(`[data-parameter-key="${key}"]`);
      assert.ok(control);
      control.value=value;
      control.dispatchEvent(new win.Event('change'));
    };
    $('btnCodeGeneration').click();
    select(parameterKey(block,'a1'),'false');
    layout(win,$('codeInput').value,block,'ESP8266',false);
    select(parameterKey(block,'const'),'false');
    layout(win,$('codeInput').value,block,'ESP32',false);
    assert.equal($('platformCompatibility').dataset.status,'incompatible',$('platformCompatibility').textContent);
    $('coreVersion').value='2.0.17';
    $('coreVersion').dispatchEvent(new win.Event('change'));
    const source=$('codeInput').value;
    const state=layout(win,source,block,'ESP32',false);
    assert.equal(state.nativeContainerPlan.activeGeneration.selection.ubi_parameter_2,'false');
    assert.equal($('platformCompatibility').dataset.status,'clear',$('platformCompatibility').textContent);
    const saved=await ui.readText(ui.saveProject());
    $('btnClear').click();
    $('status').textContent='';
    await ui.openProjectFile('active-mqtt.i2u.json',saved);
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal($('codeInput').value,source);
    const file=ui.generate();
    assert.ok(file,ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(file)),original);
    console.log('PASS native editor parameter changes, mismatch, target switch, saved JSON, and exact native export');
  } finally { ui.close(); }
}

if (fixtures) fs.mkdirSync(output,{recursive:true});
Promise.resolve().then(cases).then(editor).catch(error=>{ console.error(error); process.exitCode=1; });
