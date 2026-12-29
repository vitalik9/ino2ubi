'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {root, loadProduction, exportBlock} = require('./lib/load');
const {openApp} = require('./lib/ui');
const previous = require('../examples/stage33.1.2/comparison.json');
const destination = path.join(root,'examples/stage33.1.3');
const fixtures = process.argv.includes('--fixtures');
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node=>node.blocks ? leaves(node.blocks) : [node]);
const labels = ['LCD','ESP-NOW','FastPinMode','NTC','FLProgHA'];
const order = fragments => plain(fragments.map(f=>[f.codeName || '',f.hostSection,f.hostPosition,f.position,f.conditionType,f.isNotViewInclude]));
const tokenLayout = fragments => plain(fragments.map(f=>f.tokens.map(t=>[
  t.kind, t.text, t.tag?.kind, t.tag?.targetName, t.tag?.characteristic?.type,
  Boolean(t.isComment), Boolean(t.isTextConstant)
])));
function conditionsLayout(conditions, contexts) {
  const names=new Map(contexts.flatMap(c=>c.parameters).map(p=>[p.key,p.name]));
  function parts(items) {
    return items.map(p=>[p.kind,p.operator?.type ?? p.operator,p.comparison,p.value,p.valueType?.type,
      Boolean(p.isNot),names.get(p.operand?.target?.key),p.parts && parts(p.parts)]);
  }
  return plain(conditions.map(c=>[c.name,parts(c.parts)]));
}
const parameterLayout = params => plain(params.map(p=>[
  p.name,p.kind,p.scope,p.dataType?.type,p.conditionType,p.form?.kind,p.form?.defaultValue,
  p.form?.minimumValue,p.form?.maximumValue,p.form?.choices?.map(c=>[c.value,c.text,Boolean(c.isDefault)]),
  p.form?.booleanChoices?.map(c=>[c.value,c.text,Boolean(c.isDefault)])
]));

async function main({baseline=previous,output=destination,requireComplete=false,verifyRoundtrip,verifySample,additionalUI=false}={}) {
  const win = loadProduction(), reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject;
  const native=win.ino2ubiNativePackage, builder=win.ino2ubiProfessional, report=[];
  const uiSamples=[];
  if(fixtures) fs.mkdirSync(output,{recursive:true});
  function descriptor(node) {
    const ws=node.workspace;
    return {name:node.name,source:ws.source,state:win.parseArduinoCode(ws.source),allowMultipleInstances:ws.multiple,enableInput:false};
  }
  function save(name,bytes) {
    if(fixtures) fs.writeFileSync(path.join(output,name),bytes);
  }
  try {
    for(const [index,row] of baseline.entries()) {
      const label=labels[index],file=path.join(root,'examples',row.sample),bytes=fs.readFileSync(file);
      const model=reader.parse(bytes),choice=reverse.choices(model)[0];
      const pkg=reverse.project(model,choice,{filename:row.sample,core:label==='FastPinMode'?'3.1.2':'2.0.17'}).package;
      const nodes=leaves(pkg.blocks), result={sample:row.sample,blocks:[],nativeExport:'PASS'};
      assert.deepEqual(Buffer.from(native.build(plain(pkg)).bytes),bytes);
      if(label==='ESP-NOW') {
        assert.ok(native.temporaryArchive(model));
        const occurrences=model.blocks[0].code.fragments.flatMap(f=>f.tokens.filter(t=>t.tag?.kind==='temporary').map(t=>t.tag.key));
        assert.ok(occurrences.length>new Set(occurrences).size);
        assert.throws(()=>native.build(plain(pkg),nodes[0].id));
        const changed=plain(pkg); leaves(changed.blocks)[0].workspace.source+='\n// changed';
        assert.throws(()=>native.build(changed));
      }
      for(const node of nodes) {
        const entry=descriptor(node),plan=entry.state.nativeContainerPlan;
        const warnings=Array.from(reverse.reconstructionIssues(entry.source));
        const before=row.blocks.find(b=>b.name===node.name).after;
        assert.ok(warnings.length<=before);
        if(requireComplete) assert.equal(warnings.length,0,warnings.join('\n'));
        const old=model.blocks.find(b=>b.key===node.id);
        if(plan?.complete) {
          const rebuilt=builder.build({template:win.ino2ubiProfessionalTemplate,...entry});
          const exported=Buffer.from(builder.utf16le(rebuilt.xml)),round=reader.parse(exported);
          assert.equal(round.diagnostics.filter(d=>!native.nativeWarning(round,d)).length,0);
          assert.deepEqual(order(round.tree.shared.code.fragments),order(model.tree.shared.code.fragments));
          assert.deepEqual(order(round.blocks[0].code.fragments),order(old.code.fragments));
          assert.deepEqual(tokenLayout(round.tree.shared.code.fragments),tokenLayout(model.tree.shared.code.fragments));
          assert.deepEqual(tokenLayout(round.blocks[0].code.fragments),tokenLayout(old.code.fragments));
          assert.deepEqual(parameterLayout(round.tree.shared.parameters),parameterLayout(model.tree.shared.parameters));
          assert.deepEqual(conditionsLayout(round.tree.shared.conditions,[round.tree.shared]),conditionsLayout(model.tree.shared.conditions,[model.tree.shared]));
          assert.deepEqual(conditionsLayout(round.blocks[0].conditions,[round.tree.shared,round.blocks[0]]),conditionsLayout(old.conditions,[model.tree.shared,old]));
          assert.equal(round.blocks[0].settings.allowMultipleInstances,old.settings.allowMultipleInstances);
          assert.equal(round.tree.shared.conditions.length,model.tree.shared.conditions.length);
          assert.equal(round.tree.shared.parameters.length,model.tree.shared.parameters.length);
          const pins=old.parameters.filter(p=>p.kind==='physical-pin');
          const newPins=round.blocks[0].parameters.filter(p=>p.kind==='physical-pin');
          assert.deepEqual(plain(newPins.map(p=>[p.name,p.filters[0].type,p.conditionType])),plain(pins.map(p=>[p.name,p.filters[0].type,p.conditionType])));
          verifyRoundtrip?.({win,label,node,entry,old,model,round,exported});
          save(label+'-'+node.name+'.ubi',exported);
          assert.throws(()=>win.parseArduinoCode(entry.source.replace('void loop() {','void loop() {\n// changed')));
          const removed=plain(entry); delete removed.state.nativeContainerPlan;
          assert.throws(()=>builder.build({template:win.ino2ubiProfessionalTemplate,...removed}));
          const changed=plain(entry); changed.state.codeParts=[...(changed.state.codeParts || []),{source:'changed'}];
          assert.throws(()=>builder.build({template:win.ino2ubiProfessionalTemplate,...changed}));
          if(label==='FLProgHA'&&node.name==='SwitchHA' || additionalUI && ['SendNOW','RecNOW','in_8266'].includes(node.name))
            uiSamples.push({label,entry});
        } else if(plan) {
          assert.ok(!requireComplete,'Incomplete container: '+node.name);
          assert.ok(warnings.length);
          assert.throws(()=>builder.build({template:win.ino2ubiProfessionalTemplate,...entry}));
        } else if(!warnings.length) {
          const generated=exportBlock(win,entry.source,{name:node.name,state:entry.state,allowMultiple:entry.allowMultipleInstances,core:'2.0.17'});
          assert.equal(generated.errors.length,0);
          const exported=Buffer.from(builder.utf16le(generated.xml));
          const round=reader.parse(exported);
          assert.equal(round.diagnostics.filter(d=>!native.nativeWarning(round,d)).length,0);
          verifyRoundtrip?.({win,label,node,entry,old,model,round,exported});
          save(label+'.ubi',exported);
        }
        const preview=reverse.generationPreview(model,node.id,node.workspace,{},label==='FastPinMode'?'ESP8266':'ESP32',true,true,true,true,true,true);
        save(label+(nodes.length>1?'-'+node.name:'')+'.ino',entry.source);
        result.blocks.push({name:node.name,before,after:warnings.length,warnings,preview:plain(preview.diagnostics),complete:plan?.complete ?? !warnings.length});
        console.log('PASS '+label+'/'+node.name+' '+before+' -> '+warnings.length);
      }
      if(label==='FLProgHA') {
        const entries=['DeviceHA','SwitchHA','ButtonHA'].map(name=>descriptor(nodes.find(n=>n.name===name)));
        const rebuilt=builder.build({template:win.ino2ubiProfessionalTemplate,name:'Shared HA',blocks:entries});
        const exported=Buffer.from(builder.utf16le(rebuilt.xml)),round=reader.parse(exported);
        assert.equal(round.diagnostics.length,0);
        assert.equal(round.blocks.length,3);
        assert.deepEqual(order(round.tree.shared.code.fragments),order(model.tree.shared.code.fragments));
        assert.deepEqual(tokenLayout(round.tree.shared.code.fragments),tokenLayout(model.tree.shared.code.fragments));
        assert.deepEqual(parameterLayout(round.tree.shared.parameters),parameterLayout(model.tree.shared.parameters));
        assert.equal(round.tree.shared.parameters.length,model.tree.shared.parameters.length);
        assert.equal(round.tree.shared.conditions.length,model.tree.shared.conditions.length);
        assert.equal(round.blocks[0].settings.allowMultipleInstances,false);
        assert.throws(()=>builder.build({template:win.ino2ubiProfessionalTemplate,...entries[0],allowMultipleInstances:true}));
        const device=nodes.find(n=>n.name==='DeviceHA');
        const preview=configuration=>reverse.generationPreview(model,device.id,device.workspace,configuration,'ESP32',true,true,true,true,true,true);
        const port=preview({}).parameters.find(p=>String(p.value)==='1883');
        assert.ok(port);
        const branches=model.tree.shared.code.fragments.filter(f=>f.condition?.key &&
          model.tree.shared.conditions.some(c=>c.key===f.condition.key && c.parts.some(p=>p.value==='1883')));
        assert.equal(branches.length,2);
        for(const value of ['1883','1884']) {
          const chosen=preview({[port.key]:value});
          assert.equal(branches.filter(f=>chosen.active.includes(f.key)).length,1);
          assert.equal(branches.filter(f=>chosen.inactive.includes(f.key)).length,1);
          assert.equal(branches.filter(f=>chosen.unresolved.includes(f.key)).length,0);
          save('FLProgHA-port-'+value+'.preview.ino',chosen.source);
        }
        save('FLProgHA-shared.ubi',exported);
      }
      assert.deepEqual(fs.readFileSync(file),bytes);
      verifySample?.({win,label,model,choice,pkg,nodes,bytes,save});
      report.push(result);
    }
  } finally { win.close(); }
  const ui=await openApp();
  try {
    for(const {label,entry} of uiSamples) {
      ui.$('btnClear').click();
      const profile=ui.$('coreVersion');
      profile.value=label==='FastPinMode'?'3.1.2':'2.0.17';
      profile.dispatchEvent(new ui.win.Event('change'));
      ui.code=entry.source; ui.setBlockName(entry.name); ui.setMultiple(entry.allowMultipleInstances); ui.parse();
      assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
      const saved=await ui.readText(ui.saveProject());
      assert.ok(JSON.parse(saved).parsed.nativeContainerPlan.complete);
      ui.$('btnClear').click(); ui.$('status').textContent='';
      await ui.openProjectFile(entry.name+'.i2u.json',saved);
      assert.equal(ui.status().error,false,ui.status().text);
      const again=JSON.parse(await ui.readText(ui.saveProject()));
      assert.deepEqual(again.parsed.nativeContainerPlan,JSON.parse(saved).parsed.nativeContainerPlan);
      const file=ui.generate();
      assert.ok(file,ui.status().text+' '+ui.diagnostics());
      const bytes=Buffer.from(await ui.readBytes(file));
      const model=ui.win.ino2ubiReverseParser.parse(bytes);
      assert.equal(model.diagnostics.filter(d=>!ui.win.ino2ubiNativePackage.nativeWarning(model,d)).length,0);
      save(label+'-'+entry.name+'.i2u.json',saved);
      console.log('PASS JSON and browser Professional export: '+entry.name);
    }
  } finally { ui.close(); }
  save('comparison.json',JSON.stringify(report,null,2)+'\n');
  console.log('PASS shared native layout, multiple blocks, native archive and reparsing');
}
if(require.main===module) main().catch(error=>{console.error(error);process.exitCode=1;});
module.exports={main};
