'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction, exportBlock } = require('./lib/load');
const { openApp } = require('./lib/ui');

const previous = require('../examples/stage33.1.1/comparison.json');
const priorDetails = require('../examples/stage33.1.1/reconstruction-details.json');
const labels = ['LCD','ESP-NOW','FastPinMode','NTC','FLProgHA'];
const destination = path.join(root,'examples/stage33.1.2');
const fixtures = process.argv.includes('--fixtures');
const leaves = tree => tree.flatMap(node=>node.blocks ? leaves(node.blocks) : [node]);
const plain = value => JSON.parse(JSON.stringify(value));
const workspace = result => result.workspace || leaves(result.package.blocks)[0].workspace;
const platform = label => label==='FastPinMode' ? 'ESP8266' : 'ESP32';
const sourceCore = label => label==='FastPinMode' ? '3.1.2' : '2.0.17';

function verifyVisibility(win, model, ws, block, controller, contact, board='ESP32') {
  const reverse = win.ino2ubiReverseProject;
  const preview = configuration => reverse.generationPreview(model,block.key,ws,configuration,board,true,true,true,true,true,true);
  const param = preview({}).parameters.find(item=>item.symbol===controller);
  assert.ok(param,controller);
  const result = [];
  for (const value of [false,true]) {
    const info = preview({[param.key]:value});
    const nativeContact = [...block.inputs,...block.outputs].find(item=>
      item.name===contact || item.label===contact);
    const visibility = info.visibility.find(item=>item.key===nativeContact?.key);
    assert.equal(visibility?.active,value,contact);
    assert.equal(info.diagnostics.length,0,info.diagnostics.join('\n'));
    const name = Object.entries(ws.state.variables).find(([name,spec])=>name===contact || spec.alias===contact)?.[0];
    assert.ok(name,contact);
    const token = new RegExp('\\b'+name+'\\b');
    if (value) assert.match(info.source,token); else assert.doesNotMatch(info.source,token);
    result.push({value,active:Array.from(info.active),inactive:Array.from(info.inactive),source:info.source});
  }
  const copy = reverse.generationPreview(model,block.key,ws,{[param.key]:true},board,true,true,true,true,true,true,true);
  assert.match(copy.source,/INO2UBI_GENERATION_V1/);
  assert.doesNotMatch(copy.source,/INO2UBI_FIXED|if\s*\(\s*(?:Use_Reload|Diagnostics)\s*==/);
  return result;
}

function testGroup(win) {
  const source='bool mode=true; // par\nlong limit=1883; // par\nString topic="x"; // par\nbool Hidden; // in\nint Out; // out\nvoid setup(){}\nvoid loop(){}';
  const state=win.parseArduinoCode(source);
  state.conditions=[{name:'Group',scope:'instance',fromIno:true,parts:[
    {parts:[{parameter:'limit',operator:'==',value:'1883',nativeValueType:'LongDataType'},
      'or',{parameter:'topic',operator:'!=',value:'x',nativeValueType:'StringDataType'}],not:true},
    'and',{parameter:'mode',operator:'==',value:true,nativeValueType:'BooleanDataType'}
  ]}];
  Object.assign(state.variables.Hidden,{condition:'Group',conditionType:'true'});
  Object.assign(state.variables.Out,{condition:'Group',conditionType:'false'});
  state.codeParts=[
    {name:'A',scope:'instance',section:'loop',position:'insert',condition:'Group',conditionType:'true',source:'if (Hidden) {}'},
    {name:'B',scope:'instance',section:'loop',position:'insert',condition:'Group',conditionType:'false',source:'Out = 7;'}
  ];
  const builder=win.ino2ubiProfessional, reverse=win.ino2ubiReverseProject, reader=win.ino2ubiReverseParser;
  const built=builder.build({template:win.ino2ubiProfessionalTemplate,name:'Conditions',source,state,setupCode:'',loopCode:'',
    allowMultipleInstances:false,enableInput:false,conditions:state.conditions,codeParts:state.codeParts});
  const model=reader.parse(builder.utf16le(built.xml));
  const ws=workspace(reverse.project(model,reverse.choices(model)[0],{filename:'groups.ubi',core:'2.0.17'}));
  assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
  const reparsed=win.parseArduinoCode(ws.source),group=reparsed.conditions.find(c=>c.name==='Group');
  assert.ok(group);
  assert.equal(group.parts[0].not,true);
  assert.equal(group.parts[0].parts[1],'or');
  assert.equal(group.parts[0].parts[0].nativeValueType,'LongDataType');
  assert.equal(group.parts[0].parts[2].operator,'!=');
  assert.equal(reparsed.variables.Out.conditionType,'false');
  const again=exportBlock(win,ws.source,{name:'Groups',state:reparsed,allowMultiple:false,core:'2.0.17'});
  assert.equal(again.errors.length,0,again.errors.join('\n'));
  const round=reader.parse(builder.utf16le(again.xml)),native=round.blocks[0].conditions.find(c=>c.name==='Group');
  const groupNode=native.parts.find(part=>part.kind==='group');
  assert.equal(groupNode.isNot,true);
  assert.equal(groupNode.parts.find(part=>part.kind==='comparison').valueType.type,'LongDataType class');
  assert.equal(round.blocks[0].outputs[0].conditionType,'false');
  const groupWs=workspace(reverse.project(round,reverse.choices(round)[0],{filename:'groups-roundtrip.ubi',core:'2.0.17'}));
  const base=reverse.generationPreview(round,round.blocks[0].key,groupWs,{},'ESP32',true,true,true,true,true,true);
  const limit=base.parameters.find(item=>item.symbol==='limit');
  for (const value of ['1883','1884']) {
    const checked=reverse.generationPreview(round,round.blocks[0].key,groupWs,{[limit.key]:value},'ESP32',true,true,true,true,true,true);
    assert.equal(checked.diagnostics.length,0,checked.diagnostics.join('\n'));
    assert.equal(checked.visibility.find(item=>item.name==='Hidden').active,value==='1884');
    assert.equal(checked.visibility.find(item=>item.name==='Out').active,value==='1883');
    assert.doesNotMatch(checked.source,value==='1883'?/\bHidden\b/:/\bOut\b/);
  }

  assert.throws(()=>win.parseArduinoCode(ws.source.replace(/^\/\/ INO2UBI_GENERATION_V1 .*$/m,'')),/INO/);
  const unsafeSource=ws.source.replace('void loop() {','void loop() {\nif (Hidden) {}\n');
  const unsafeState=win.parseArduinoCode(unsafeSource);
  assert.throws(()=>builder.build({template:win.ino2ubiProfessionalTemplate,name:'UnsafeHidden',source:unsafeSource,state:unsafeState,
    setupCode:win.extractFunctionBody(unsafeSource,'setup'),loopCode:win.extractFunctionBody(unsafeSource,'loop'),
    allowMultipleInstances:false,enableInput:false,conditions:unsafeState.conditions,codeParts:unsafeState.codeParts}),/visible:|Hidden/);

  console.log('PASS logical groups, negation, mutually exclusive true/false, string inequality and native value type');
}

async function testUI(samples) {
  const ui=await openApp(),{$,win}=ui;
  try {
    for (const {label,source,original} of samples) {
      $('btnClear').click();
      ui.code=source;
      ui.setBlockName(label+' generation roundtrip');
      ui.parse();
      assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
      const saved=await ui.readText(ui.saveProject());
      const data=JSON.parse(saved);
      assert.ok(data.parsed.conditions.length && data.parsed.codeParts.length);
      $('btnClear').click(); $('status').textContent='';
      await ui.openProjectFile(label+'.i2u.json',saved);
      assert.equal(ui.status().error,false,ui.status().text);
      assert.equal($('codeInput').value,source);
      const again=JSON.parse(await ui.readText(ui.saveProject()));
      assert.deepEqual(again.parsed.conditions,data.parsed.conditions);
      assert.deepEqual(again.parsed.codeParts,data.parsed.codeParts);
      const file=ui.generate();
      assert.ok(file,ui.status().text+' '+ui.diagnostics());
      const bytes=Buffer.from(await ui.readBytes(file));
      assert.equal(win.ino2ubiReverseParser.parse(bytes).diagnostics.length,0);
      if(fixtures) {
        fs.writeFileSync(path.join(destination,label+'.professional.ubi'),bytes);
        fs.writeFileSync(path.join(destination,label+'.i2u.json'),saved);
      }
      // The protected original is also round-trippable through the JSON editor.
      $('btnClear').click(); $('status').textContent='';
      Object.defineProperty($('fileUbi'),'files',{value:[{name:label+'.ubi',arrayBuffer:async()=>Uint8Array.from(original).buffer}],configurable:true});
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for(let i=0;i<300&&$('ubiPicker').hidden&&!$('codeInput').value.includes('INO2UBI_GENERATION_V1')&&!ui.status().error;i++)
        await new Promise(resolve=>setTimeout(resolve,10));
      if(!$('ubiPicker').hidden) $('btnImportUbi').click();
      assert.equal(ui.status().error,false,ui.status().text);
      const nativeSave=await ui.readText(ui.saveProject());
      $('btnClear').click(); $('status').textContent='';
      await ui.openProjectFile(label+'-native.i2u.json',nativeSave);
      assert.equal(ui.status().error,false,ui.status().text);
      assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),original);
      console.log('PASS '+label+' independent JSON / Professional UBI and protected native JSON roundtrip');
    }
  } finally { ui.close(); }
}

(async()=>{
  const win=loadProduction(),reader=win.ino2ubiReverseParser,reverse=win.ino2ubiReverseProject;
  const report=[],samples=[];
  try {
    if(fixtures) fs.mkdirSync(destination,{recursive:true});
    for(const [index,row] of previous.entries()){
      const label=labels[index],filename=row.sample,original=fs.readFileSync(path.join(root,'examples',filename));
      const model=reader.parse(original),choice=reverse.choices(model)[0];
      const imported=reverse.project(model,choice,{filename,core:sourceCore(label)});
      if (['LCD','NTC'].includes(label)) {
        const oldImport=reverse.project(model,{...choice,nativeGenerationProjection:false},{filename,core:sourceCore(label)});
        assert.equal(reverse.reconstructionIssues(workspace(oldImport).source).length,row.after);
        assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(oldImport.package).bytes),original);
      }
      const nodes=imported.package?leaves(imported.package.blocks):[{name:imported.workspace.name,id:model.blocks[0].key,workspace:imported.workspace}];
      const item={sample:filename,blocks:[],parserDiagnostics:plain(model.diagnostics)};
      if(label==='ESP-NOW') {
        assert.equal(win.ino2ubiNativePackage.recognize(model,choice.keys,choice.scopedBasic,choice.scopedProfessional), 'professional');
        assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(imported.package).bytes),original);
        item.nativeExport='PASS';
      } else {
        assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(imported.package).bytes),original);
        item.nativeExport='PASS';
      }
      for(const node of nodes) {
        const ws=node.workspace,block=model.blocks.find(b=>b.key===node.id);
        const after=Array.from(reverse.reconstructionIssues(ws.source));
        const old=priorDetails[index].blocks.find(b=>b.name===node.name).reconstruction.map(r=>r.message);
        assert.ok(after.length<=old.length && after.every(message=>old.includes(message) ||
          (label==='ESP-NOW' && (message==='Временные переменные требуют выделения в FLProg.' ||
            message.includes('UUID SIXX 129: UUID: неподтверждённое имя макроса в директиве #define'))) ||
          (label==='FastPinMode' && node.name==='in_8266' && message==='Выражения чтения выходов требуют нативного контекста.')),
          node.name+' new warning: '+after.join('\n'));
        const preview=reverse.generationPreview(model,node.id,ws,{},platform(label),true,true,true,true,true,true);
        const parsed=win.parseArduinoCode(ws.source);
        if(ws.state.nativeGenerationProjection) {
          assert.ok(parsed.conditions.length);
          assert.deepEqual(plain(parsed.codeParts),plain(ws.state.codeParts.filter(part=>parsed.codeParts.some(p=>p.nativeKey===part.nativeKey))));
        }
        const data={name:node.name,before:old.length,after:after.length,remaining:after,preview:Array.from(preview.diagnostics),
          conditions:plain(parsed.conditions||[]),visibility:plain(Object.entries(parsed.variables).filter(([,v])=>v.condition).map(([name,v])=>({name,condition:v.condition,mode:v.conditionType})))};
        if(['LCD','NTC'].includes(label)){
          assert.equal(after.length,0);
          const controller=label==='LCD'?'Use_Reload':'Diagnostics',contact=label==='LCD'?'in_reload':'out_C';
          assert.match(ws.source,/\| visible:/);
          data.variants=verifyVisibility(win,model,ws,block,controller,contact);
          const generated=exportBlock(win,ws.source,{name:label,state:parsed,allowMultiple:ws.multiple,core:'2.0.17'});
          assert.equal(generated.errors.length,0,generated.errors.join('\n'));
          const newModel=reader.parse(win.ino2ubiProfessional.utf16le(generated.xml));
          assert.equal(newModel.diagnostics.length,0);
          const newWs=workspace(reverse.project(newModel,reverse.choices(newModel)[0],{filename:label+'.ubi',core:'2.0.17'}));
          verifyVisibility(win,newModel,newWs,newModel.blocks[0],controller,contact);
          const sourceLoop=block.code.fragments.filter(f=>f.hostSection==='loop');
          const oldLoop=sourceLoop.map(f=>[f.codeName||parsed.codeParts.find(part=>part.nativeKey===f.key).name,f.hostPosition,f.conditionType]);
          const newLoop=newModel.blocks[0].code.fragments.filter(f=>f.hostSection==='loop'&&oldLoop.some(old=>old[0]===f.codeName)).map(f=>[f.codeName,f.hostPosition,f.conditionType]);
          assert.deepEqual(plain(newLoop),plain(oldLoop));
          samples.push({label,source:ws.source,original});
          if(fixtures) for(const variant of data.variants) fs.writeFileSync(path.join(destination,label+'-'+variant.value+'.preview.ino'),variant.source);
        } else if (label==='ESP-NOW' && node.name==='SendNOW') {
          const type=preview.parameters.find(param=>param.choices.some(choice=>choice.value==='float') &&
            param.choices.some(choice=>choice.value==='bool'));
          assert.ok(type,'data type parameter');
          data.variants=[];
          for (const value of ['bool','float','string']) {
            const checked=reverse.generationPreview(model,node.id,ws,{[type.key]:value},platform(label),true,true,true,true,true,true);
            const ports=block.inputs.filter(port=>port.name.startsWith('Data_'));
            for (const port of ports) {
              assert.equal(checked.visibility.find(item=>item.key===port.key).active,port.name==='Data_'+value);
              if (port.name!=='Data_'+value) assert.doesNotMatch(checked.source,new RegExp('\\b'+port.name+'\\b'));
            }
            data.variants.push({value,visibility:Array.from(checked.visibility),unresolved:Array.from(checked.unresolved)});
          }
        } else if (label==='FastPinMode' && node.name==='Group_Out_8266') {
          const condition=block.conditions.find(c=>c.name==='_2');
          const key=condition.parts.find(part=>part.kind==='comparison').operand.target.key;
          const fragment=block.code.fragments.find(part=>part.condition?.key===condition.key);
          data.variants=[];
          for (const value of [false,true]) {
            const checked=reverse.generationPreview(model,node.id,ws,{[key]:value},platform(label),true,true,true,true,true,true);
            const pin=checked.visibility.find(port=>port.name.endsWith('_2'));
            assert.ok(pin);
            assert.equal(pin.active,value);
            assert.equal(checked.inactive.includes(fragment.key),!value);
            if(value) assert.ok(checked.unresolved.includes(fragment.key));
            data.variants.push({value,visibility:Array.from(checked.visibility),unresolved:Array.from(checked.unresolved)});
          }
        } else if(label==='FLProgHA'&&node.name==='DeviceHA'){
          const port=preview.parameters.find(p=>String(p.value)==='1883');
          assert.ok(port,'MQTT port');
          const shared=model.tree.shared || model.tree.items.find(n=>n.shared)?.shared;
          const standard=shared.conditions.find(c=>c.parts.some(p=>p.comparison==='=='&&p.value==='1883'));
          const alternate=shared.conditions.find(c=>c.parts.some(p=>p.comparison==='!='&&p.value==='1883'));
          assert.ok(standard&&alternate);
          const a=shared.code.fragments.find(f=>f.condition?.key===standard.key),b=shared.code.fragments.find(f=>f.condition?.key===alternate.key);
          data.ports=[];
          for(const value of ['1883','1884']){
            const checked=reverse.generationPreview(model,node.id,ws,{[port.key]:value},'ESP32',true,true,true,true,true,true);
            assert.ok(checked.inactive.includes(value==='1883'?b.key:a.key));
            assert.ok(!checked.inactive.includes(value==='1883'?a.key:b.key));
            data.ports.push({value,activeCondition:value==='1883'?standard.name:alternate.name,unresolved:Array.from(checked.unresolved)});
          }
        }
        item.blocks.push(data);
        if(fixtures) fs.writeFileSync(path.join(destination,label+(nodes.length>1?'-'+node.name.replace(/[^\w.-]+/g,'_'):'')+'.ino'),ws.source);
        console.log('PASS '+label+'/'+node.name+' '+old.length+' -> '+after.length);
      }
      assert.deepEqual(fs.readFileSync(path.join(root,'examples',filename)),original);
      report.push(item);
    }
    testGroup(win);
  } finally { win.close(); }
  await testUI(samples);
  if(fixtures) fs.writeFileSync(path.join(destination,'comparison.json'),JSON.stringify(report,null,2)+'\n');
  console.log('PASS native generation and visibility, five samples, JSON and independent Professional export');
})().catch(error=>{console.error(error);process.exitCode=1;});
