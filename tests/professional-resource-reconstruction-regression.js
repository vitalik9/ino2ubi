'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadProduction,exportBlock}=require('./lib/load');
const {main}=require('./professional-container-reconstruction-regression');
const baseline=require('../examples/stage33.1.3/comparison.json');
const plain=value=>JSON.parse(JSON.stringify(value));
const leaves=nodes=>nodes.flatMap(node=>node.blocks?leaves(node.blocks):[node]);

function temporaryLayout(block) {
  const identities=new Map();
  return plain(block.code.fragments.flatMap(fragment=>{
    const tags=fragment.tokens.flatMap((token,index)=>{
      const {tag}=token;
      if(tag?.kind!=='temporary') return [];
      if(!identities.has(tag.key)) identities.set(tag.key,identities.size);
      return [[index,identities.get(tag.key),tag.dataType.type]];
    });
    return tags.length ? [[fragment.scope,fragment.hostSection,fragment.hostPosition,fragment.codeName,tags]] : [];
  }));
}
function verifyRoundtrip({win,label,node,entry,old,round}) {
  const block=round.blocks[0],reverse=win.ino2ubiReverseProject;
  assert.deepEqual(temporaryLayout(block),temporaryLayout(old));
  for(const fragment of block.code.fragments) for(const {tag} of fragment.tokens)
    if(tag?.kind==='instance-uuid') assert.equal(tag.target.key,block.key);
  assert.deepEqual(plain(block.outputs.map(o=>[o.label,o.hasVariable])),plain(old.outputs.map(o=>[o.label,o.hasVariable])));
  if(label==='ESP-NOW') {
    const shared=entry.state.nativeContainerPlan.shared.codeParts.map(p=>p.source).join('\n');
    assert.match(shared,/#define ESPNOW_LOCK\(\) portENTER_CRITICAL\(&espnow_mux\)/);
    assert.match(shared,/#define ESPNOW_UNLOCK\(\) portEXIT_CRITICAL\(&espnow_mux\)/);
    assert.match(shared,/#define ESPNOW_LOCK\(\) noInterrupts\(\)/);
    if(node.name==='SendNOW') {
      const tags=block.code.fragments.flatMap(f=>f.tokens.filter(t=>t.tag?.kind==='temporary').map(t=>t.tag));
      assert.equal(new Set(tags.map(t=>t.key)).size,8);
      assert.equal(new Set(tags.map(t=>t.logicalId.value)).size,8);
      assert.ok(tags.length>8);
      assert.ok(win.ino2ubiNativePackage.temporaryArchive(round));
    }
  }
  if(node.name==='in_8266') {
    assert.equal(block.outputs[0].hasVariable,false);
    const native=block.outputs[0].code;
    assert.deepEqual(plain(native.map(t=>t.text ?? t.tag.kind)),plain(old.outputs[0].code.map(t=>t.text ?? t.tag.kind)));
    assert.equal(native.find(t=>t.tag)?.tag.target.key,block.key);
    assert.equal(entry.state.nativeOutputBindings[0].status,'active');
    assert.equal(reverse.portableOutputErrors(entry.state,entry.state,entry.source).length,0);
  }
  if(label==='ESP-NOW' || label==='FastPinMode') {
    const imported=reverse.project(round,reverse.choices(round)[0],{filename:node.name+'.ubi'});
    const ws=imported.workspace || leaves(imported.package.blocks)[0].workspace;
    assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
  }
}

function verifySample({win,label,model,choice,nodes,bytes,save}) {
  if(!['ESP-NOW','FastPinMode'].includes(label)) return;
  const reverse=win.ino2ubiReverseProject,writer=win.ino2ubiNativePackage,builder=win.ino2ubiProfessional;
  const old=reverse.project(model,{...choice,nativeContainerResourceProjection:false},{filename:label+'.ubi'});
  assert.deepEqual(Buffer.from(writer.build(plain(old.package)).bytes),bytes);
  const count=leaves(old.package.blocks).reduce((sum,node)=>sum+reverse.reconstructionIssues(node.workspace.source).length,0);
  assert.equal(count,label==='ESP-NOW'?3:1);
  if(label==='ESP-NOW') {
    const blocks=nodes.map(node=>({name:node.name,source:node.workspace.source,state:win.parseArduinoCode(node.workspace.source),
      allowMultipleInstances:node.workspace.multiple,enableInput:false}));
    const combined=builder.build({template:win.ino2ubiProfessionalTemplate,name:'ESP-NOW',blocks});
    const exported=Buffer.from(builder.utf16le(combined.xml)),round=win.ino2ubiReverseParser.parse(exported);
    assert.equal(round.blocks.length,2);
    assert.equal(round.diagnostics.filter(d=>!writer.nativeWarning(round,d)).length,0);
    assert.deepEqual(temporaryLayout(round.blocks[0]),temporaryLayout(model.blocks[0]));
    assert.equal(round.tree.shared.code.fragments.length,model.tree.shared.code.fragments.length);
    save('ESP-NOW-shared.ubi',exported);
    for(const node of nodes) {
      const preview=reverse.generationPreview(model,node.id,node.workspace,{},'ESP32',true,true,true,true,true,true);
      assert.match(preview.source,/#define ESPNOW_LOCK\(\) portENTER_CRITICAL\(&espnow_mux\)/);
      assert.ok(!preview.diagnostics.some(d=>d.includes('UUID:')));
      save('ESP-NOW-'+node.name+'.preview.ino',preview.source);
    }
  }
}

function directMacro() {
  const win=loadProduction();
  try {
    const source='bool enabled=true;\n#define ENABLED enabled\nvoid setup(){}\nvoid loop(){if(ENABLED){} }';
    const result=exportBlock(win,source,{allowMultiple:false,core:'2.0.17'});
    assert.equal(result.errors.length,0,result.errors.join('\n'));
    const model=win.ino2ubiReverseParser.parse(win.ino2ubiProfessional.utf16le(result.xml));
    const fragment=model.blocks[0].code.fragments.find(f=>f.tokens.some(t=>t.text?.includes('#define')));
    assert.match(fragment.tokens.map(t=>t.text??'<UUID>').join(''),/#define ENABLED_<UUID> enabled_<UUID>/);
    const reverse=win.ino2ubiReverseProject,imported=reverse.project(model,reverse.choices(model)[0],{filename:'binding.ubi'});
    assert.deepEqual(Array.from(reverse.reconstructionIssues((imported.workspace || imported.package.blocks[0].workspace).source)),[]);
    for(const unsafe of [source.replace('if(ENABLED)','bool enabled=false; if(ENABLED)'),
      source.replace('if(ENABLED)','if(object.ENABLED)'),
      source.replace('if(ENABLED){}','bool ENABLED=false;'),
      source.replace('void setup(){}','#define OUTER ENABLED\nvoid setup(){}').replace('if(ENABLED)','if(OUTER)')]) {
      const rejected=exportBlock(win,unsafe,{core:'2.0.17'});
      assert.ok(rejected.errors.some(e=>e.includes('CPP-MACRO-BINDING')));
    }
    const helperSource=source.replace('void setup(){}','void helper(){if(ENABLED){}}\nvoid setup(){}');
    const edited=win.parseArduinoCode(helperSource);
    edited.functions.helper.body='bool enabled=false; if(ENABLED){}';
    assert.throws(()=>exportBlock(win,helperSource,{state:edited,core:'2.0.17'}),/CPP-MACRO-BINDING/);
    console.log('PASS macro replacement bound to the instance global; local capture and unproved indirect expansion rejected');
    // A temp-only block with an empty common library uses the same native
    // tag writer and projection, including the second reference to the tag.
    const builder=win.ino2ubiProfessional,reader=win.ino2ubiReverseParser;
    const generated=builder.build({template:win.ino2ubiProfessionalTemplate,name:'Temporary probe',
      source:'',state:{variables:{Out:{role:'output',type:'bool',alias:'Out'}}},
      allowMultipleInstances:true,nativeContainerLayout:true,codeParts:[{name:'Temp',nativeName:'Temp',
        section:'loop',position:'insert',nativePosition:'insert',scope:'instance',conditionType:'none',
        source:'',nativeTokens:[{kind:'temporary',key:1,type:'bool'},{text:' = true;\n'},{kind:'contact',name:'Out'},
          {text:' = '},{kind:'temporary',key:1,type:'bool'},{text:';\n'}]}]});
    const temporary=reader.parse(builder.utf16le(generated.xml));
    const tempProject=reverse.project(temporary,reverse.choices(temporary)[0],{filename:'temporary.ubi'});
    const ws=tempProject.workspace || leaves(tempProject.package.blocks)[0].workspace;
    assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
    const parsed=win.parseArduinoCode(ws.source);
    assert.equal(parsed.nativeContainerPlan.complete,true);
    const repeated=builder.build({template:win.ino2ubiProfessionalTemplate,name:'Temporary probe',
      source:ws.source,state:parsed,allowMultipleInstances:true});
    const round=reader.parse(builder.utf16le(repeated.xml));
    assert.deepEqual(temporaryLayout(round.blocks[0]),temporaryLayout(temporary.blocks[0]));
    assert.ok(win.ino2ubiNativePackage.temporaryArchive(round));
    console.log('PASS temporary tag reconstruction with an empty common library');
  } finally { win.close(); }
}

directMacro();
if(!process.argv.includes('--macro-only'))
  main({baseline,output:path.join(root,'examples/stage33.1.4'),requireComplete:true,verifyRoundtrip,verifySample,additionalUI:true})
    .catch(error=>{console.error(error);process.exitCode=1;});
