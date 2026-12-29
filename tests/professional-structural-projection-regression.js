'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction, exportBlock } = require('./lib/load');
const win = loadProduction();
const reader = win.ino2ubiReverseParser;
const reverse = win.ino2ubiReverseProject;
const writer = win.ino2ubiNativePackage;
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const options = filename => ({ filename, core:'2.0.17' });
const position = ['start','insert','stop','neitral'];

function verify(result, project, block) {
  const workspace = leaves(project.blocks).find(node => node.id === block.key).workspace;
  const { source, state } = workspace;
  const instance = block.code.fragments.filter(fragment => fragment.scope === 'instance');
  const main = state.nativeMainFragments || [];
  const deferred = state.codeParts.filter(part => part.scope === 'instance');
  const plan = state.nativeContainerPlan;
  const selection = plan?.activeGeneration;
  const usesFullPlan = plan?.complete && (plan.editableQuotedStrings || plan.activeGeneration);
  assert.equal(new Set(main).size, main.length, block.name);
  assert.equal(new Set(deferred.map(part=>part.nativeKey)).size, deferred.length, block.name);
  if (usesFullPlan) {
    // The plan inventories all native fragments. Main keys identify the
    // materialized source ranges and may therefore also appear in the plan.
    const expected = instance.map(fragment=>fragment.key);
    assert.deepEqual(Array.from(deferred, part=>part.nativeKey), Array.from(expected));
    assert.deepEqual(Array.from(plan.block.codeParts.filter(part=>part.scope==='instance'), part=>part.nativeKey), Array.from(expected));
  }
  const keys = [...main, ...deferred.map(part=>part.nativeKey).filter(key=>!usesFullPlan || !main.includes(key))];
  const nonempty = instance.filter(fragment => fragment.tokens.some(token => token.kind !== 'text' || token.text?.trim()));
  assert.equal(new Set(keys).size, keys.length, block.name);
  assert.ok(nonempty.every(fragment => keys.includes(fragment.key)), block.name);
  assert.ok(main.every(key=>instance.find(fragment=>fragment.key===key)?.conditionType === 'none'), block.name);
  for (const fragment of nonempty.filter(fragment=>(fragment.conditionType??'none')!=='none')) {
    const part = deferred.find(entry=>entry.nativeKey===fragment.key);
    assert.ok(part,fragment.codeName);
    assert.equal(part.conditionType,fragment.conditionType);
    assert.equal(part.section,fragment.hostSection);
    assert.equal(part.position,fragment.hostPosition);
    assert.ok(part.condition);
    if (!selection) assert.ok(source.includes('FLProg · '+fragment.codeName));
  }
  if (selection) {
    const active = reverse.generationPreview(result,block.key,workspace,{},selection.board,true,true,true,true,true,false);
    assert.deepEqual(Array.from(active.diagnostics),[]);
    assert.deepEqual(Array.from(selection.unresolved),[]);
    assert.deepEqual(Array.from(selection.active),Array.from(active.projected));
    assert.deepEqual(Array.from(selection.inactive),Array.from(active.inactive));
    assert.equal(source.split('// INO2UBI_CONTAINER_REQUIRED')[0],active.source);
  }
  for (const section of ['declare','function','setup','loop']) {
    const expected = instance.filter(fragment=>fragment.hostSection===section && main.includes(fragment.key))
      .sort((a,b)=>position.indexOf(a.hostPosition)-position.indexOf(b.hostPosition)).map(fragment=>fragment.key);
    assert.deepEqual(Array.from(main.filter(key=>expected.includes(key))),Array.from(expected),block.name+' '+section);
  }
  const before = result.source.bytes;
  const exported = writer.build(plain(project));
  if (project.blocks.length === result.blocks.length || leaves(project.blocks).length === result.blocks.length)
    assert.deepEqual(Buffer.from(exported.bytes),Buffer.from(before),block.name+' original native bytes');
  return workspace;
}

try {
  const filename = path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
  const bytes = fs.readFileSync(filename);
  const catalogue = reader.parse(bytes);
  const choices = reverse.choices(catalogue);
  let total = 0;
  for (const block of catalogue.blocks) {
    const choice = choices.find(entry => entry.individual && entry.activeId===block.key);
    const selected = reverse.select(catalogue,choice);
    const project = reverse.project(selected.result,selected.option,options(filename)).package;
    const nativeBlock = selected.result.blocks.find(item=>item.sixxId===block.sixxId);
    if (block.format === 'legacy') {
      const previous = reverse.project(selected.result,{...selected.option,structuralCodeProjection:false},options(filename)).package;
      assert.deepEqual(plain(project),plain(previous));
      assert.deepEqual(Buffer.from(writer.build(plain(project)).bytes),Buffer.from(selected.result.source.bytes));
      console.log('PASS Basic unchanged',block.name);
      continue;
    }
    const workspace = verify(selected.result,project,nativeBlock);
    const setup = win.extractFunctionBody(workspace.source,'setup');
    const loop = win.extractFunctionBody(workspace.source,'loop');
    if (block.name.startsWith('12.04.')) assert.match(setup,/RT_HW_Base\.readArrPGM/);
    else if (block.name.startsWith('1.4.')) assert.match(loop,/ubi_output_1\s*=\s*!ubi_output_1/);
    else if (block.name.startsWith('15.03.')) assert.match(loop,/consoleBoardGeneral/);
    else if (block.name.startsWith('15.04.')) assert.match(loop,/RT_HW_Base\.directTask/);
    else assert.match(loop,/RT_HW_Base\.sheduler/);
    if (block.name.startsWith('1.9.')) assert.equal(setup.trim(),'');
    if (block.name.startsWith('15.04.')) {
      assert.ok(!workspace.state.functions.readVar);
      assert.ok(workspace.state.codeParts.some(part=>part.section==='function' && part.conditionType==='true'));
    }
    total += nativeBlock.code.fragments.length;
    assert.ok(project.reverseImport.structuralCodeProjection);
    console.log('PASS Professional',block.name,workspace.state.nativeMainFragments.length,'main',
      workspace.state.codeParts.length,'deferred');
  }
  assert.equal(total,95);
  assert.deepEqual(fs.readFileSync(filename),bytes);

  const library = path.join(root,'../FLProg_reference/9.9.0/libraries/FLProg_Network/user_blocks');
  const files = [
    ['MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Core_Professional.ubi','Core'],
    ['MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Publish_Professional.ubi','Publish'],
    ['MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Subscribe_Professional.ubi','Subscribe'],
    ['NTP_TimeZones_v0_1/Professional/FLProg_NTP_LocalTime_Professional.ubi','NTP']
  ];
  for (const [file, name] of files) {
    const result = reader.parse(fs.readFileSync(path.join(library,file)));
    const choice = reverse.choices(result)[0];
    const project = reverse.project(result,choice,options(file)).package;
    const block = result.blocks[0];
    const workspace = verify(result,project,block);
    assert.ok(win.extractFunctionBody(workspace.source,'loop').trim(),name);
    assert.equal(workspace.state.codeParts.length,0,name+' standalone');
    assert.equal(project.reverseImport.standaloneCodeProjection,true);
    const generated = exportBlock(win,workspace.source,{name:workspace.name,allowMultiple:workspace.multiple,core:'2.0.17'});
    assert.deepEqual(plain(generated.errors),[],name);
    assert.equal(reader.parse(win.ino2ubiProfessional.utf16le(generated.xml)).diagnostics.length,0,name);
    assert.doesNotThrow(()=>writer.build(plain(project)));
    console.log('PASS existing FLProg Professional',name);
  }
  const mqttFile = path.join(root,'examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubl');
  const mqtt = reader.parse(fs.readFileSync(mqttFile));
  const project = reverse.project(mqtt,reverse.choices(mqtt)[0],options('MQTT.ubl')).package;
  for (const block of mqtt.blocks) {
    const workspace = verify(mqtt,project,block);
    const loop = win.extractFunctionBody(workspace.source,'loop');
    assert.ok(loop.trim());
    if (/Main/.test(block.name)) {
      assert.match(loop,/mqttServer\s*=/);
      const setup = win.maskComments(win.extractFunctionBody(workspace.source,'setup')).trim();
      if (workspace.state.nativeContainerPlan?.activeGeneration) assert.match(setup,/WiFi\.on(?:StationModeGotIP|Event)\(/);
      else assert.equal(setup,'');
    } else {
      assert.ok(workspace.state.codeParts.some(part=>part.conditionType!=='none'));
      assert.equal(win.maskComments(loop).trim(),'');
    }
  }
  console.log('PASS native MQTT UBL, guarded platform fragments and exact export');

  const base = reader.parse(fs.readFileSync(path.join(root,'examples/stage11/stage11_package.ubi')));
  const document = new win.DOMParser().parseFromString(base.source.xml,'application/xml');
  const field = (node,name) => Array.from(node.children).find(child=>child.getAttribute('sixx.name')===name);
  const main = field(document.documentElement,'mainBlock');
  const instance = field(field(main,'blockInstancesLibrary'),'items').firstElementChild;
  const codeData = field(instance,'codeData');
  const holder = field(field(field(codeData,'functionSection'),'codePart'),'items');
  function object(type,name,text) {
    const node = document.createElement('sixx.object');
    node.setAttribute('sixx.type',type);
    if (name) node.setAttribute('sixx.name',name);
    if (text !== undefined) node.textContent=text;
    return node;
  }
  const fragment = object('UserCodeMultiBlockCodePartsInstance');
  const codeText = object('OrderedCollection','codeText');
  const token = object('UserCodeMultiBlockEditorCodeObject');
  token.append(object('Symbol','type','plainText'),object('String','value','int structuralHelper() { return 42; }\n'));
  codeText.append(token);
  fragment.append(codeText,object('String','codeName','Arbitrary function name'),
    object('Symbol','section','function'),object('Symbol','position','neitral'),object('Symbol','conditionType','none'));
  holder.append(fragment);
  const synthetic = reader.parse(win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(document)));
  assert.equal(synthetic.diagnostics.length,0);
  const syntheticProject = reverse.project(synthetic,reverse.choices(synthetic)[0],options('functions.ubi')).package;
  const workspace = verify(synthetic,syntheticProject,synthetic.blocks[0]);
  assert.equal(win.maskComments(workspace.source).split('int structuralHelper()').length-1,1);
  assert.ok(workspace.state.functions.structuralHelper);
  const recorded = workspace.state.codeParts.filter(part=>part.name==='Arbitrary function name');
  assert.equal(recorded.length,workspace.state.nativeContainerPlan?.activeGeneration ? 1 : 0);
  console.log('PASS arbitrarily named function projected once into global function declarations');
} finally { win.close(); }
