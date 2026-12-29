'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction, exportBlock } = require('./lib/load');
const { openApp } = require('./lib/ui');
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const sample = path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes = fs.readFileSync(sample);
const occurrences = (text,pattern) => [...text.matchAll(pattern)].length;

function project(win,result,option,core='2.0.17') {
  return win.ino2ubiReverseProject.project(result,option,{filename:'test.ubl',core}).package;
}
function checkNative(win,result,pkg) {
  assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(plain(pkg)).bytes),Buffer.from(result.source.bytes));
}
function preview(win,result,node,configuration={},board='ESP32') {
  return win.ino2ubiReverseProject.generationPreview(result,node.id,node.workspace,configuration,board,true,true,true,true);
}
function checkReferences(info) {
  assert.equal(info.references.filter(entry=>entry.active!==false && entry.reason).length,0,info.diagnostics.join('\n'));
  assert.equal(info.unresolved.length,0,info.diagnostics.join('\n'));
  assert.equal(new Set(info.projected).size,info.projected.length);
  for (const entry of info.references.filter(entry=>entry.active===true)) assert.ok(entry.identifier);
}

function testSamples(win) {
  const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
  const catalogue = reader.parse(bytes);
  let references = 0, activeReferences = 0;
  let bindings = 0, activeBindings = 0;
  for (const block of catalogue.blocks) {
    const {result,option} = reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===block.key));
    const pkg = project(win,result,option), node = leaves(pkg.blocks)[0], before = plain(pkg);
    if (block.format === 'professional') {
      const info = preview(win,result,node);
      checkReferences(info);
      const nativeBlock = result.blocks.find(item=>item.key===node.id);
      const nativeOutputs = nativeBlock.outputs.filter(item=>item.hasVariable===false);
      const ordinary = node.workspace.state.nativeOutputBindings || [];
      assert.equal(ordinary.length,nativeOutputs.length,block.name);
      assert.equal(info.outputBindings.length,nativeOutputs.length,block.name);
      for (const binding of ordinary) {
        assert.notEqual(binding.status,'unresolved',binding.reason);
        assert.ok(binding.expression);
        assert.equal(node.workspace.state.variables[binding.name].role,'output');
        assert.ok(node.workspace.source.includes(binding.line));
        assert.doesNotMatch(node.workspace.source,new RegExp(`^\\s*(?:bool|byte|int|long|unsigned long)\\s+${binding.name}\\s*;`,'m'));
        const projected=info.outputBindings.find(item=>item.key===binding.key);
        assert.equal(projected.expression,binding.expression);
        assert.notEqual(projected.status,'unresolved',projected.reason);
        assert.ok(info.source.includes(projected.line));
        if (projected.status==='active') assert.ok(projected.line.startsWith(`#define ${binding.accessor}()`));
        else assert.ok(projected.line.startsWith('//'));
      }
      bindings += ordinary.length;
      activeBindings += info.outputBindings.filter(item=>item.status==='active').length;
      if (nativeOutputs.length) {
        const previous = project(win,result,{...option,nativeOutputProjection:false});
        assert.equal(previous.reverseImport.nativeOutputProjection,undefined);
        assert.equal(leaves(previous.blocks)[0].workspace.state.nativeOutputBindings,undefined);
        checkNative(win,result,previous);
      }
      if (block.name.startsWith('15.03.')) {
        assert.equal(ordinary[0].status,'active');
        assert.equal(ordinary[0].expression,Object.keys(node.workspace.state.variables).find(name=>node.workspace.state.variables[name].role==='input'));
      } else if (block.name.startsWith('15.04.')) {
        assert.equal(ordinary[0].status,'conditional');
        assert.equal(info.outputBindings[0].status,'inactive');
        const en=info.parameters.find(item=>item.name.includes('Разрешение входа EN'));
        const enabled=preview(win,result,node,{[en.key]:'1'});
        assert.equal(enabled.outputBindings[0].status,'active');
        assert.equal(enabled.outputBindings[0].expression,'extEN');
        const partial=reverse.generationPreview(result,node.id,node.workspace,{[en.key]:'1'},'ESP32',true,false,true,true);
        assert.equal(partial.outputBindings[0].status,'active');
        assert.ok(partial.source.includes(enabled.outputBindings[0].line));
      } else if (block.name.startsWith('1.9.')) {
        assert.equal(ordinary.filter(item=>item.status==='conditional').length,14);
        assert.equal(info.outputBindings.filter(item=>item.status==='active').length,6);
        const all = Object.fromEntries(nativeOutputs.map(item=>{
          const condition=nativeBlock.conditions.find(c=>c.key===item.condition.key);
          return [condition.parts.find(part=>part.kind==='comparison').operand.target.key,'1'];
        }));
        const enabled=preview(win,result,node,all);
        assert.equal(enabled.outputBindings.filter(item=>item.status==='active').length,14,enabled.diagnostics.join('\n'));
        assert.ok(enabled.outputBindings.some(item=>item.expression==='shed.blink10'));
        assert.ok(enabled.outputBindings.some(item=>item.expression==='shed.quick.num'));
        const filter=info.parameters.find(item=>item.name.includes('Фильтр бегущего среднего'));
        const missing=preview(win,result,node,{...all,[filter.key]:'0'});
        assert.ok(missing.outputBindings.some(item=>item.status==='unresolved' && item.reason.includes('shed')));
        assert.equal(missing.outputBindings.filter(item=>item.status==='unresolved').length,14);
      } else {
        assert.equal(ordinary.length,0);
        for (const port of Object.values(node.workspace.state.variables).filter(item=>item.role==='output')) assert.ok(port.type);
        assert.doesNotMatch(node.workspace.source,/#define ubi_read_/);
      }
      const expectedIncludes = block.name.startsWith('12.04.') ? 0 : 1;
      for (const source of [node.workspace.source,info.source])
        assert.equal(occurrences(source,/#include "RT_HW_BASE\.h"/g),expectedIncludes,block.name);
      assert.equal(pkg.reverseImport.ordinaryProjectionFix,true);
      const charParameters = Object.entries(node.workspace.state.variables).filter(([,info])=>info.role==='parameter' && info.type==='char');
      for (const [name,parameter] of charParameters) {
        for (const source of [node.workspace.source,info.source])
          assert.ok(source.includes(`char ${name} = '${parameter.default}';`),name+' '+parameter.default);
      }
      if (block.name.startsWith('15.03.') || block.name.startsWith('15.04.')) {
        const previous = project(win,result,{...option,ordinaryProjectionFix:false});
        const oldSource = leaves(previous.blocks)[0].workspace.source;
        assert.notEqual(oldSource,node.workspace.source);
        assert.equal(previous.reverseImport.ordinaryProjectionFix,undefined);
        checkNative(win,result,previous); // old JSON retains its original baseline
      }
      if (block.name.startsWith('15.03.')) {
        assert.match(info.source,/consoleHead\(String\(F\("[^"\n]+"\)\)/);
        assert.doesNotMatch(info.source,/F\("ubi_parameter_/);
      }
      if (block.name.startsWith('15.04.')) {
        assert.match(info.source,/int period; \/\/ in:/);
        assert.doesNotMatch(info.source,/uint16_t period\s*=/);
        const uuid = info.references.find(entry=>entry.kind==='instance-uuid' && entry.identifier?.includes('_period'));
        assert.ok(uuid);
        const ordinary = node.workspace.source;
        assert.equal(pkg.reverseImport.nativeUuidProjection,true);
        assert.match(ordinary,/int period; \/\/ in: period/);
        assert.doesNotMatch(ordinary,/uint16_t period\s*=/);
        assert.match(ordinary,new RegExp('uint16_t '+uuid.identifier+'=500'));
        assert.equal(node.workspace.state.variables.period.alias,'period');
        const checked = new Set();
        for (const reference of info.references.filter(entry=>entry.kind==='instance-uuid')) {
          const fragment = nativeBlock.code.fragments.find(item=>item.key===reference.fragmentKey);
          const base = /([A-Za-z_]\w*_)$/.exec(fragment?.tokens[reference.tokenIndex-1]?.text ?? '')?.[1]?.slice(0,-1);
          if (!['period','readVar','id','arr','vMode'].includes(base)) continue;
          const part = node.workspace.state.codeParts.find(item=>item.nativeKey===fragment.key);
          const text = part?.source ?? (node.workspace.state.nativeMainFragments.includes(fragment.key) ? ordinary : '');
          assert.ok(win.cppTokens(text).some(token=>token.text===reference.identifier),`${base} · ${fragment.codeName}`);
          if (base!=='period') assert.equal(reference.identifier,base);
          checked.add(base);
        }
        assert.deepEqual([...checked].sort(),['arr','id','period','readVar','vMode']);
        const partial = reverse.generationPreview(result,node.id,node.workspace,{},'ESP32',true,false,true);
        assert.match(partial.source,new RegExp('uint16_t '+uuid.identifier+'=500'));
        assert.doesNotMatch(partial.source,/uint16_t period\s*=/);
        const layout=reverse.nativeLayout(result,nativeBlock.sixxId,false,{nativeUuidProjection:true});
        assert.ok(layout.instance.declare.some(part=>part.text.includes('uint16_t '+uuid.identifier+'=500')));
        const previous = project(win,result,{...option,nativeUuidProjection:false});
        assert.match(leaves(previous.blocks)[0].workspace.source,/uint16_t period\s*=500/);
        assert.equal(previous.reverseImport.nativeUuidProjection,undefined);
        checkNative(win,result,previous);
        assert.match(info.source,new RegExp('uint16_t '+uuid.identifier+'=500'));
        assert.match(info.source,new RegExp('setTaskID\\(id,[^;]+,'+uuid.identifier+'\\)'));
        const code = info.source.split('\n// INO2UBI_NATIVE_OUTPUTS_V1 ')[0];
        assert.equal(occurrences(code,/bool readVar\(\)\s*\{/g),1);
        const mode = info.parameters.find(item=>item.choices.some(choice=>choice.value==='W'));
        const changed = preview(win,result,node,{[mode.key]:'W'});
        checkReferences(changed);
        assert.match(changed.source,/int16_t arr\[/);
        assert.doesNotMatch(changed.source,/uint8_t arr\[/);
      }
      references += info.references.length;
      activeReferences += info.references.filter(entry=>entry.active===true).length;
      console.log('PASS ECOINS',block.name,info.projected.length,'fragments',info.references.length,'tags');
    } else {
      assert.equal(reverse.generationPreviewAvailable(result,node.id,true),false);
      console.log('PASS Basic',block.name);
    }
    assert.deepEqual(plain(pkg),before);
    checkNative(win,result,pkg);
  }
  assert.equal(bindings,16);
  assert.equal(activeBindings,7);
  console.log('PASS 16 native output expressions, 7 active and 9 inactive at default settings');
  const mqtt = reader.parse(fs.readFileSync(path.join(root,'examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubl')));
  const pkg = project(win,mqtt,reverse.choices(mqtt)[0]);
  const mqttNames = new Set();
  let dependencies = 0;
  for (const node of leaves(pkg.blocks)) {
    for (const board of ['ESP32','ESP8266']) {
      const info = preview(win,mqtt,node,{},board);
      checkReferences(info);
      if (/Pub|Sub/.test(node.name)) {
        assert.equal(info.links.length,1);
        assert.equal(info.links[0].targets.length,2);
        assert.ok(info.references.some(entry=>entry.kind==='instance-uuid' && entry.identifier.startsWith('ubi_uuid_')));
        assert.doesNotMatch(info.source,/\/\* тег UBI/);
        assert.match(info.source,/(?:pub|sub)\(/);
        const partial=reverse.generationPreview(mqtt,node.id,node.workspace,{},board,true,false,true);
        assert.equal(partial.unresolved.length,0,node.name);
        assert.match(partial.source,/(?:pub|sub)\(/);
        assert.doesNotMatch(partial.source,/\/\* тег UBI/);
        for (const entry of info.references.filter(entry=>entry.active===true && entry.kind==='instance-uuid'))
          assert.ok(win.cppTokens(partial.source).some(token=>token.text===entry.identifier),entry.identifier);
        for (const entry of info.references.filter(entry=>entry.kind==='instance-uuid')) mqttNames.add(entry.identifier);
      } else {
        assert.equal(occurrences(info.source,/#include <AsyncMqttClient\.h>/g),1);
        assert.equal(occurrences(info.source,/#include <Ticker\.h>/g),1);
        assert.doesNotMatch(info.source,/"ubi_parameter_\w+"/);
      }
      if (board==='ESP32') {
        dependencies += info.links.length;
        references += info.references.length;
        activeReferences += info.references.filter(entry=>entry.active===true).length;
      }
    }
    console.log('PASS MQTT Professional',node.name);
  }
  assert.equal(dependencies,2);
  assert.equal(mqttNames.size,15);
  checkNative(win,mqtt,pkg);
  const oldMqtt = reader.parse(fs.readFileSync(path.join(root,'examples/stage18.8/Stage188_MQTT.ubl')));
  const oldProject = project(win,oldMqtt,reverse.choices(oldMqtt)[0],'3.1.2');
  assert.equal(oldProject.reverseImport.files.length,78);
  checkNative(win,oldMqtt,oldProject);
  const library = path.join(root,'../FLProg_reference/9.9.0/libraries/FLProg_Network/user_blocks');
  for (const file of ['MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Core_Professional.ubi',
    'MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Publish_Professional.ubi',
    'MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Subscribe_Professional.ubi',
    'NTP_TimeZones_v0_1/Professional/FLProg_NTP_LocalTime_Professional.ubi']) {
    const result = reader.parse(fs.readFileSync(path.join(library,file)));
    const pkg = project(win,result,reverse.choices(result)[0]), node = leaves(pkg.blocks)[0];
    const info = preview(win,result,node);
    checkReferences(info);
    assert.ok(win.extractFunctionBody(info.source,'loop').trim());
    const generated = exportBlock(win,info.source,{name:node.name,core:'2.0.17',allowMultiple:node.workspace.multiple});
    assert.deepEqual(plain(generated.errors),[],node.name);
    checkNative(win,result,pkg);
    references += info.references.length;
    activeReferences += info.references.filter(entry=>entry.active===true).length;
    console.log('PASS standalone Professional',node.name);
  }
  console.log('REFERENCE TOTAL',references,'tags,',activeReferences,'active, 0 unresolved native tags,',dependencies,'ambiguous cross-container calls');
  assert.deepEqual(fs.readFileSync(sample),bytes);
}

function testOutputExpression(win) {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject;
  const catalogue=reader.parse(bytes);
  const sourceBlock=catalogue.blocks.find(item=>item.name.startsWith('15.03.'));
  const scoped=reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===sourceBlock.key)).result;
  const output=scoped.blocks[0].outputs.find(item=>item.hasVariable===false);
  function withExpression(prefix,suffix,internal) {
    const doc=new win.DOMParser().parseFromString(scoped.source.xml,'application/xml');
    const contact=Array.from(doc.getElementsByTagName('sixx.object')).find(element=>element.getAttribute('sixx.id')===output.sixxId);
    const code=Array.from(contact.children).find(element=>element.getAttribute('sixx.name')==='code');
    function text(value) {
      const token=doc.createElement('sixx.object'); token.setAttribute('sixx.type','UserCodeMultiBlockEditorCodeObject');
      for (const [name,type,content] of [['type','Symbol','plainText'],['value','String',value]]) {
        const field=doc.createElement('sixx.object'); field.setAttribute('sixx.name',name); field.setAttribute('sixx.type',type);
        field.textContent=content; token.append(field);
      }
      return token;
    }
    code.insertBefore(text(prefix),code.firstElementChild);
    code.append(text(suffix));
    if (internal) {
      const token=doc.createElement('sixx.object'); token.setAttribute('sixx.type','UserCodeMultiBlockEditorCodeObject');
      const type=doc.createElement('sixx.object'); type.setAttribute('sixx.name','type'); type.setAttribute('sixx.type','Symbol'); type.textContent='codeTag';
      const tag=doc.createElement('sixx.object'); tag.setAttribute('sixx.name','value'); tag.setAttribute('sixx.type','UserCodeMultiBlockUseInCodeUUIDTag');
      const ref=doc.createElement('sixx.object'); ref.setAttribute('sixx.name','object'); ref.setAttribute('sixx.idref',scoped.blocks[0].sixxId);
      tag.append(ref); token.append(type,tag); code.append(text(' + '+internal+'_'),token);
    }
    const result=reader.parse(win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(doc)));
    assert.equal(result.diagnostics.filter(issue=>issue.severity==='error').length,0);
    const pkg=project(win,result,{...reverse.choices(result)[0],scopedProfessional:true});
    return {result,pkg,node:leaves(pkg.blocks)[0]};
  }
  const expression=withExpression('(',' ? 7 : 0) + 1');
  const binding=expression.node.workspace.state.nativeOutputBindings[0];
  assert.equal(binding.status,'active');
  assert.match(binding.expression,/^\(ubi_input_\d+ \? 7 : 0\) \+ 1$/);
  const expanded=preview(win,expression.result,expression.node).outputBindings[0];
  assert.equal(expanded.line,binding.line);
  assert.match(binding.line,/^#define \w+\(\) \(\(ubi_input_\d+ \? 7 : 0\) \+ 1\)/);
  const source=expression.node.workspace.source;
  const edited=source.replace(binding.line,binding.line.replace(' + 1',' + 2'));
  assert.throws(()=>win.parseArduinoCode(edited),/Метаданные нативного контейнера изменены/);
  assert.throws(()=>reverse.restoreOutputBindingState(win.parseArduinoCode(source),edited,
    expression.node.workspace.state.nativeOutputBindings,expression.node.workspace.state.variables),/привязка|выражение выхода/);
  checkNative(win,expression.result,expression.pkg);
  const internal=withExpression('','','run');
  const internalBinding=internal.node.workspace.state.nativeOutputBindings[0];
  assert.equal(internalBinding.status,'active');
  assert.match(internalBinding.expression,/^ubi_input_\d+ \+ run$/);
  assert.equal(preview(win,internal.result,internal.node).outputBindings[0].expression,internalBinding.expression);
  checkNative(win,internal.result,internal.pkg);
  const unsafe=withExpression('','; unexpected()');
  const rejected=unsafe.node.workspace.state.nativeOutputBindings[0];
  assert.equal(rejected.status,'unresolved');
  assert.match(rejected.nativeExpression,/unexpected/);
  assert.doesNotMatch(unsafe.node.workspace.source,new RegExp('#define '+rejected.accessor+'\\(\\)'));
  assert.ok(preview(win,unsafe.result,unsafe.node).diagnostics.some(message=>message.includes('SIXX') && message.includes('выражении выхода')));
  checkNative(win,unsafe.result,unsafe.pkg);
  console.log('PASS read-time arithmetic/internal UUID expressions and unsupported output statement rejection');
}

function testSynthetic(win) {
  const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
  const original = reader.parse(fs.readFileSync(path.join(root,'examples/stage11/stage11_package.ubi')));
  const doc = new win.DOMParser().parseFromString(original.source.xml,'application/xml');
  const field = (node,name)=>Array.from(node.children).find(child=>child.getAttribute('sixx.name')===name);
  function object(type,name,value) {
    const element = doc.createElement('sixx.object');
    element.setAttribute('sixx.type',type);
    if (name) element.setAttribute('sixx.name',name);
    if (value!==undefined) element.textContent=value;
    return element;
  }
  function ref(name,id) {
    const element=doc.createElement('sixx.object');
    element.setAttribute('sixx.name',name); element.setAttribute('sixx.idref',id);
    return element;
  }
  const main=field(doc.documentElement,'mainBlock'), instance=field(field(main,'blockInstancesLibrary'),'items').firstElementChild;
  const holder=(container,section,position)=>field(field(field(field(container,'codeData'),section+'Section'),position),'items');
  function fragment(container,section,position,name,parts,mode='none',condition) {
    const element=object('UserCodeMultiBlockCodePartsInstance'), code=object('OrderedCollection','codeText');
    for (const part of parts) {
      const token=object('UserCodeMultiBlockEditorCodeObject');
      if (typeof part==='string') token.append(object('Symbol','type','plainText'),object('String','value',part));
      else token.append(object('Symbol','type','codeTag'),part);
      code.append(token);
    }
    element.append(code,object('String','codeName',name),object('Symbol','section',section),
      object('Symbol','position',position==='codePart'?'neitral':position==='inseptPart'?'insert':position.replace('Part','')),
      object('Symbol','conditionType',mode));
    if (condition) element.append(ref('condition',condition));
    holder(container,section,position).append(element);
  }
  const sharedTag=()=>object('UserCodeMultiBlockUseInCodeMultiBlockUUIDTag','value');
  fragment(main,'declare','startPart','Shared include',['#include <Arduino.h>\n']);
  const sharedCondition=original.tree.shared.conditions[0].sixxId;
  fragment(main,'declare','startPart','Conditional shared A',['#include <shared-active.h>\n'],'true',sharedCondition);
  fragment(main,'declare','startPart','Conditional shared B',['#include <shared-inactive.h>\n'],'false',sharedCondition);
  fragment(main,'declare','stopPart','Shared type',['struct SharedState { int value; };\nSharedState sharedObject',sharedTag(),' = {3};\n']);
  fragment(main,'function','codePart','Shared function',['int readShared',sharedTag(),'() { return sharedObject',sharedTag(),'.value; }\n']);
  const condition=original.blocks[0].conditions[0].sixxId;
  fragment(instance,'declare','startPart','Conditional include A',['#include <active.h>\n'],'true',condition);
  fragment(instance,'declare','startPart','Conditional include B',['#include <inactive.h>\n'],'false',condition);
  const missing=object('UserCodeMultiBlockUseInCodeUUIDTag','value');
  missing.append(ref('object',instance.getAttribute('sixx.id')));
  fragment(instance,'loop','inseptPart','Unbound UUID',['missingVariable_',missing,'++;\n']);
  function instanceTag(owner=instance) {
    const tag=object('UserCodeMultiBlockUseInCodeUUIDTag','value');
    tag.append(ref('object',owner.getAttribute('sixx.id')));
    return tag;
  }
  fragment(instance,'declare','stopPart','Collision declaration',[
    'struct CollisionState { int Reset; };\nCollisionState collisionObject;\nint Reset_',instanceTag(),' = 3;\n']);
  fragment(instance,'loop','inseptPart','Collision reference',[
    'collisionObject.Reset = Reset_',instanceTag(),';\nconst char* collisionText = "Reset"; // Reset\n']);
  const sibling=Array.from(doc.getElementsByTagName('sixx.object')).find(element=>
    element.getAttribute('sixx.id')===original.blocks[1].sixxId);
  assert.ok(sibling);
  fragment(sibling,'declare','stopPart','Sibling declaration',['int Reset_',instanceTag(sibling),' = 4;\n']);
  const result=reader.parse(win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(doc)));
  assert.equal(result.diagnostics.filter(issue=>issue.severity==='error').length,0);
  const pkg=project(win,result,reverse.choices(result)[0]), node=leaves(pkg.blocks)[0];
  const info=preview(win,result,node);
  const collision=info.references.find(entry=>entry.kind==='instance-uuid' && entry.identifier?.includes('_Reset'));
  assert.ok(collision);
  for (const text of [node.workspace.source,info.source]) {
    assert.match(text,/bool Reset; \/\/ in: Reset/);
    assert.match(text,new RegExp('int '+collision.identifier+' = 3;'));
    assert.match(text,new RegExp('collisionObject\\.Reset = '+collision.identifier+';'));
    assert.match(text,/struct CollisionState \{ int Reset; \};/);
    assert.match(text,/"Reset"; \/\/ Reset/);
  }
  const sharedUuid=info.references.find(entry=>entry.kind==='multiblock-uuid' && entry.identifier?.includes('packageBias'));
  assert.ok(sharedUuid);
  assert.ok(pkg.shared.commonCode.declare.includes(sharedUuid.identifier));
  assert.ok(node.workspace.state.codeParts.some(part=>part.source.includes(sharedUuid.identifier)));
  const siblingNode=leaves(pkg.blocks)[1], siblingPreview=preview(win,result,siblingNode);
  const siblingUuid=siblingPreview.references.find(entry=>entry.kind==='instance-uuid' && entry.identifier?.includes('_Reset'));
  assert.ok(siblingUuid);
  assert.notEqual(siblingUuid.identifier,collision.identifier);
  for (const text of [siblingNode.workspace.source,siblingPreview.source])
    assert.match(text,new RegExp('int '+siblingUuid.identifier+' = 4;'));
  assert.equal(occurrences(node.workspace.source,/#include <Arduino\.h>/g),1);
  assert.doesNotMatch(node.workspace.source,/#include <(?:active|inactive)\.h>/);
  assert.doesNotMatch(node.workspace.source,/#include <shared-(?:active|inactive)\.h>/);
  assert.equal(info.references.filter(entry=>entry.reason).length,1,info.diagnostics.join('\n'));
  assert.doesNotMatch(info.source,/missingVariable/);
  assert.equal(occurrences(info.source,/#include <Arduino\.h>/g),1);
  assert.match(info.source,/#include <active\.h>/);
  assert.doesNotMatch(info.source,/#include <inactive\.h>/);
  assert.match(info.source,/#include <shared-active\.h>/);
  assert.doesNotMatch(info.source,/#include <shared-inactive\.h>/);
  assert.equal(occurrences(info.source,/struct SharedState/g),1);
  const sharedObject=info.references.find(entry=>entry.identifier?.includes('sharedObject')).identifier;
  assert.ok(info.source.indexOf('struct SharedState')<info.source.indexOf('SharedState '+sharedObject));
  assert.match(info.source,new RegExp('return '+sharedObject+'\\.value;'));
  const parameter=info.parameters.find(item=>item.name==='DebugEnabled');
  assert.ok(parameter);
  const changed=preview(win,result,node,{[parameter.key]:'false'});
  assert.match(changed.source,/#include <inactive\.h>/);
  assert.doesNotMatch(changed.source,/#include <active\.h>/);
  const rootLimit=info.parameters.find(item=>item.name==='rootLimit');
  assert.ok(rootLimit);
  const sharedChanged=preview(win,result,node,{[rootLimit.key]:'6'});
  assert.match(sharedChanged.source,/#include <shared-inactive\.h>/);
  assert.doesNotMatch(sharedChanged.source,/#include <shared-active\.h>/);
  checkNative(win,result,pkg);
  console.log('PASS shared/local/sibling UUID identities, member/string/comment preservation, conditional includes and unbound UUID rejection');
}

function testCharDefaults(win) {
  const source = "char code = 'A'; // par: code\nchar zero = 48; // par: zero\nbool equal = false; // out: equal\nvoid setup() {}\nvoid loop() { equal = code == zero; }";
  const generated = exportBlock(win,source,{name:'CharDefaults',core:'2.0.17'});
  assert.deepEqual(plain(generated.errors),[]);
  const result = win.ino2ubiReverseParser.parse(win.ino2ubiProfessional.utf16le(generated.xml));
  const imported = win.ino2ubiReverseProject.project(result,win.ino2ubiReverseProject.choices(result)[0],{filename:'char.ubi',core:'2.0.17'});
  const workspace = imported.workspace ?? leaves(imported.package.blocks)[0].workspace;
  assert.match(workspace.source,/char code = 'A';/);
  assert.match(workspace.source,/char zero = '0';/);
  const expanded = win.ino2ubiReverseProject.generationPreview(result,result.blocks[0].key,workspace,{},'ESP32',true,true);
  assert.match(expanded.source,/char code = 'A';/);
  assert.match(expanded.source,/char zero = '0';/);
  const doc = new win.DOMParser().parseFromString(result.source.xml,'application/xml');
  for (const [name,value,type] of [['code',"'",'String'],['zero','0','SmallInteger']]) {
    const parameter = result.blocks[0].parameters.find(item=>item.name===name);
    const owner = Array.from(doc.getElementsByTagName('sixx.object')).find(element=>element.getAttribute('sixx.id')===parameter.form.sixxId);
    const field = Array.from(owner.children).find(element=>element.getAttribute('sixx.name')==='defaultValue');
    field.setAttribute('sixx.type',type);
    field.textContent=value;
  }
  const textual = win.ino2ubiReverseParser.parse(win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(doc)));
  const restored = win.ino2ubiReverseProject.project(textual,win.ino2ubiReverseProject.choices(textual)[0],{filename:'char.ubi',core:'2.0.17'});
  const textWorkspace = restored.workspace ?? leaves(restored.package.blocks)[0].workspace;
  for (const text of [textWorkspace.source,win.ino2ubiReverseProject.generationPreview(textual,textual.blocks[0].key,textWorkspace,{},'ESP32',true,true).source]) {
    assert.ok(text.includes("char code = '\\\'';"));
    assert.match(text,/char zero = 0;/);
  }
  console.log('PASS integer SIXX char codes, textual digit and escaped quote in both modes');
}

async function testUI() {
  const ui=await openApp();
  try {
    const {win,$}=ui;
    Object.defineProperty($('fileUbi'),'files',{value:[{name:path.basename(sample),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    const choice=Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith('15.04.'));
    assert.ok(choice);
    $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    const view=()=>$('generationPreviewCode').querySelector('code').textContent;
    assert.equal($('importCodeView').value,'generation');
    assert.match(view(),/#include "RT_HW_BASE\.h"/);
    assert.match(view(),/uint16_t ubi_uuid_\w+_period=500/);
    const source=$('codeInput').value;
    const runRow=$('varBody').querySelector('[data-key="run"]');
    assert.ok(runRow);
    assert.match(runRow.textContent,/extEN/);
    assert.match(source,/\/\/ FLProg: выход run .*\(extEN\)/);
    assert.doesNotMatch(source,/#define ubi_read_run\(\)/);
    assert.doesNotMatch(view(),/#define ubi_read_run\(\)/);
    const en=Array.from($('generationPreviewParameters').querySelectorAll('label')).find(label=>label.textContent.includes('Разрешение входа EN'))?.querySelector('select,input');
    assert.ok(en);
    en.value='1'; en.dispatchEvent(new win.Event('change'));
    assert.match(view(),/#define ubi_read_run\(\) \(extEN\)/);
    assert.equal($('codeInput').value,source);
    assert.match(source,/int period; \/\/ in: period/);
    assert.doesNotMatch(source,/uint16_t period\s*=/);
    const period=/uint16_t (ubi_uuid_\w+_period)=500/.exec(source)?.[1];
    assert.ok(period);
    assert.match(view(),new RegExp('uint16_t '+period+'=500'));
    assert.match(source,/#include "RT_HW_BASE\.h"/);
    assert.match(source,/char ubi_parameter_\d+ = 'B';/);
    assert.match(view(),/char ubi_parameter_\d+ = 'B';/);
    let copied;
    Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}},configurable:true});
    $('btnCopyReconstructedCode').click(); assert.equal(copied,view());
    $('btnCodeReconstruction').click();
    assert.equal($('editorFrame').hidden,false);
    $('btnCopyReconstructedCode').click(); assert.equal(copied,source);
    $('btnCodeGeneration').click();
    const saved=JSON.parse(await ui.readText(ui.saveProject()));
    const original=Buffer.from(win.ino2ubiReverseProject.decode(saved.package.reverseImport.original));
    assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),original);
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('full-context.i2u.json',JSON.stringify(saved));
    assert.equal(ui.status().error,false,ui.status().text);
    assert.match(view(),/#include "RT_HW_BASE\.h"/);
    assert.match(view(),/#define ubi_read_run\(\) \(extEN\)/);
    assert.equal($('codeInput').value,source);
    assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),original);
    $('btnCodeReconstruction').click();
    $('codeInput').value=source+'\n// local draft';
    $('codeInput').dispatchEvent(new win.Event('input',{bubbles:true}));
    $('btnCodeGeneration').click();
    assert.match(view(),/\/\/ local draft/);
    assert.match($('generationPreviewIssues').textContent,/Расширенная реконструкция требует/);
    assert.match($('codeInput').value,/\/\/ local draft/);
    console.log('PASS UI full context, copy, JSON, unchanged editable source and native export');
  } finally {ui.close();}
}

(async()=>{
  const win=loadProduction();
  if (process.argv.includes('--char-defaults')) {
    try {testCharDefaults(win);} finally {win.close();}
    return;
  }
  try {testSamples(win);testOutputExpression(win);testSynthetic(win);testCharDefaults(win);} finally {win.close();}
  await testUI();
})().catch(error=>{console.error(error);process.exitCode=1;});
