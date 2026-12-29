'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadProduction}=require('./lib/load');
const {openApp}=require('./lib/ui');
const samples=[
  ['FastPinMode','FastPinMode_8266_v2.1_(Code_-_Professional).ubi','3.1.2','ESP8266'],
  ['ESP-NOW','ESP-NOW_v1.3_(Code_-_Professional).ubi','2.0.17','ESP32'],
  ['FLProgHA','FLProgHA_V2.0b (Code - Professional).ubi','2.0.17','ESP32']
];
const previous=path.join(root,'examples/stage33.1.5.1');
const destination=path.join(root,'examples/stage33.1.5.2');
const fixtures=process.argv.includes('--fixtures');
const plain=x=>JSON.parse(JSON.stringify(x));
const leaves=nodes=>nodes.flatMap(n=>n.blocks?leaves(n.blocks):[n]);
function editorItems(model,block) {
  const nodes=model.graph.nodes,resolve=n=>n&&nodes[n.target??n.key];
  const field=(n,name)=>resolve((n?.children || []).map(k=>nodes[k]).find(n=>n.name===name));
  const items=field(nodes[block.editor.parameterView.key],'items');
  return {items,resolve,field,entries:items.children.map(k=>resolve(nodes[k]))};
}
function editorOrder(model,block) {
  const {entries,field,resolve}=editorItems(model,block);
  const blockName=field(model.graph.nodes[block.key],'name');
  function read(items) {
    return items.map(item=>item.type==='UserCodeMultiBlockEditorUserDataViewTreeFolder'?
      {folder:field(item,'name').text,blockName:field(item,'name').key===blockName.key,
        items:read(field(item,'items').children.map(k=>resolve(model.graph.nodes[k])))}:
      [field(field(item,'object'),'name').text,field(item,'altName').text]);
  }
  return plain(read(entries));
}
function semantic(model,block) {
  const shared=model.tree.shared;
  const lookup=new Map([shared,block].flatMap(c=>[...(c.parameters||[]),...(c.inputs||[]),...(c.outputs||[]),...(c.conditions||[])]).map(p=>[p.key,p.name]));
  const temporary=new Map();
  const tag=t=>{
    if(t?.kind==='temporary'){
      if(!temporary.has(t.key))temporary.set(t.key,temporary.size);
      return [t.kind,temporary.get(t.key),t.dataType.type];
    }
    return t && [t.kind,t.targetName??lookup.get(t.target?.key),t.characteristic?.type,
    t.kind==='instance-uuid'?t.target?.key===block.key:null];
  };
  const tokens=xs=>(xs||[]).map(t=>[t.kind,t.text,tag(t.tag),!!t.isComment,!!t.isTextConstant]);
  const parts=xs=>xs.map(p=>[p.kind,p.operator?.type??p.operator,p.comparison,p.value,p.valueType?.type,!!p.isNot,tag(p.operand),p.parts&&parts(p.parts)]);
  const context=c=>({
    settings:c.settings,
    parameters:(c.parameters||[]).map(p=>[p.name,p.kind,p.scope,p.dataType?.type,p.conditionType,lookup.get(p.condition?.key),
      p.description?.text,p.isInsertWithoutBrackets,p.filters?.map(f=>f.type),p.form?.kind,p.form?.defaultValue,p.form?.minimumValue,p.form?.maximumValue,
      p.form?.choices?.map(x=>[x.value,x.text,!!x.isDefault]),p.form?.booleanChoices?.map(x=>[x.value,x.text,!!x.isDefault])]).sort((a,b)=>a[0].localeCompare(b[0])),
    contacts:[...(c.inputs||[]),...(c.outputs||[])].map(p=>[p.name,p.label,p.role,p.dataType?.type,p.hasVariable,p.conditionType,
      lookup.get(p.condition?.key),tokens(p.code)]),
    conditions:c.conditions.map(x=>[x.name,x.scope,parts(x.parts)]),
    code:c.code.fragments.map(f=>[f.codeName,f.hostSection,f.hostPosition,f.scope,f.conditionType,lookup.get(f.condition?.key),!!f.isNotViewInclude,tokens(f.tokens)])
  });
  return plain([context(shared),context(block)]);
}
function save(file,data) { if(fixtures) fs.writeFileSync(path.join(destination,file),data); }

async function main() {
  const win=loadProduction(),reader=win.ino2ubiReverseParser,reverse=win.ino2ubiReverseProject,writer=win.ino2ubiNativePackage,builder=win.ino2ubiProfessional;
  if(fixtures) fs.mkdirSync(destination,{recursive:true});
  const uiSamples=[];
  const report=[];
  try {
    for(const [label,sample,core,board] of samples) {
      const bytes=fs.readFileSync(path.join(root,'examples',sample)),original=reader.parse(bytes),choice=reverse.choices(original)[0];
      const project=reverse.project(original,choice,{filename:sample,core});
      assert.deepEqual(Buffer.from(writer.build(plain(project.package)).bytes),bytes);
      const oldProjection=reverse.project(original,{...choice,nativeParameterOrderProjection:false},{filename:sample,core});
      assert.deepEqual(Buffer.from(writer.build(plain(oldProjection.package)).bytes),bytes);
      const prior=leaves(oldProjection.package.blocks);
      for(const node of leaves(project.package.blocks)){
        const old=original.blocks.find(b=>b.key===node.id),ws=node.workspace;
        const filename=label+'-'+node.name;
        const before=reader.parse(fs.readFileSync(path.join(previous,filename+'.ubi')));
        assert.equal(prior.find(n=>n.name===node.name).workspace.source,fs.readFileSync(path.join(previous,filename+'.ino'),'utf8'));
        const state=win.parseArduinoCode(ws.source);
        assert.equal(state.nativeContainerPlan.complete,true);
        assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
        assert.ok(state.nativeContainerPlan.block.parameterOrder);
        const options={template:win.ino2ubiProfessionalTemplate,name:node.name,source:ws.source,state,allowMultipleInstances:ws.multiple};
        const built=builder.build(options),exported=Buffer.from(builder.utf16le(built.xml)),round=reader.parse(exported),b=round.blocks[0];
        assert.equal(round.diagnostics.filter(d=>!writer.nativeWarning(round,d)).length,0);
        assert.deepEqual(plain(b.parameters.map(p=>p.name)),plain(old.parameters.map(p=>p.name)));
        assert.deepEqual(editorOrder(round,b),editorOrder(original,old));
        assert.notDeepEqual(editorOrder(before,before.blocks[0]),editorOrder(original,old));
        // Previous version already checked all semantic fields. Reordering must
        // leave the generated code and relationships exactly as they were.
        assert.deepEqual(semantic(round,b),semantic(before,before.blocks[0]));
        const reconstructed=reverse.project(round,reverse.choices(round)[0],{filename:filename+'.ubi',core});
        assert.deepEqual(Array.from(reverse.reconstructionIssues(leaves(reconstructed.package.blocks)[0].workspace.source)),[]);
        const oldPreview=reverse.generationPreview(original,old.key,prior.find(n=>n.name===node.name).workspace,{},board,true,true,true,true,true,true);
        const newPreview=reverse.generationPreview(original,old.key,ws,{},board,true,true,true,true,true,true);
        assert.deepEqual(plain(newPreview.diagnostics),plain(oldPreview.diagnostics));
        assert.equal(newPreview.source,oldPreview.source);
        const altered=plain(state);altered.nativeContainerPlan.block.parameterOrder.view.push({name:'unconfirmed',altName:''});
        assert.throws(()=>builder.build({...options,state:altered}),/нативн/);
        save(filename+'.ino',ws.source);save(filename+'.ubi',exported);
        report.push({label,name:node.name,before:editorOrder(before,before.blocks[0]),after:editorOrder(round,b),
          library:plain(b.parameters.map(p=>p.name)),warnings:plain(newPreview.diagnostics),semanticEqual:true});
        if(['Group_Out_8266','SendNOW','SwitchHA'].includes(node.name)) uiSamples.push({label,name:node.name,source:ws.source,core,multiple:ws.multiple});
        if(node.name==='SendNOW') {
          const renamed=reader.parse(builder.utf16le(builder.build({...options,name:'Renamed Send'}).xml));
          assert.ok(editorOrder(renamed,renamed.blocks[0]).some(item=>item.blockName&&item.folder==='Renamed Send'));
        }
        console.log('PASS '+node.name+' library, view, native graph and code unchanged apart from order');
      }
      // The view may intentionally differ from the parameter library. Exercise
      // that case and a view label without changing the original file.
      if(label==='FastPinMode') {
        const altered=plain(original),block=altered.blocks[0],view=editorItems(altered,block);
        view.items.children.reverse();
        view.field(view.entries[0],'altName').text='Probe label';
        const imported=reverse.project(altered,choice,{filename:sample,core});
        const node=leaves(imported.package.blocks)[0],state=win.parseArduinoCode(node.workspace.source);
        const built=builder.build({template:win.ino2ubiProfessionalTemplate,name:node.name,source:node.workspace.source,state,allowMultipleInstances:true});
        const round=reader.parse(builder.utf16le(built.xml));
        assert.deepEqual(editorOrder(round,round.blocks[0]),editorOrder(altered,block));
        assert.deepEqual(plain(round.blocks[0].parameters.map(p=>p.name)),plain(block.parameters.map(p=>p.name)));
      } else {
        const descriptors=leaves(project.package.blocks).map(node=>({name:node.name,source:node.workspace.source,
          state:win.parseArduinoCode(node.workspace.source),allowMultipleInstances:node.workspace.multiple}));
        const combined=Buffer.from(builder.utf16le(builder.build({template:win.ino2ubiProfessionalTemplate,name:label,blocks:descriptors}).xml));
        const round=reader.parse(combined);
        assert.equal(round.diagnostics.filter(d=>!writer.nativeWarning(round,d)).length,0);
        assert.equal(round.blocks.length,original.blocks.length);
        assert.equal(round.tree.shared.code.fragments.length,original.tree.shared.code.fragments.length);
        assert.equal(round.tree.shared.parameters.length,original.tree.shared.parameters.length);
        const shared=new Map(round.tree.shared.parameters.map(p=>[p.name,p.key]));
        for(const block of round.blocks) {
          const old=original.blocks.find(b=>b.name===block.name);
          assert.deepEqual(editorOrder(round,block),editorOrder(original,old));
          const previousBlock=reader.parse(fs.readFileSync(path.join(previous,label+'-'+block.name+'.ubi')));
          assert.deepEqual(semantic(round,block),semantic(previousBlock,previousBlock.blocks[0]));
          const {entries,field,resolve}=editorItems(round,block);
          function visit(items) {
            for(const item of items) {
              if(item.type==='UserCodeMultiBlockEditorUserDataViewTreeFolder')
                visit(field(item,'items').children.map(key=>resolve(round.graph.nodes[key])));
              else {
                const target=field(item,'object'),name=field(target,'name').text;
                if(shared.has(name)) assert.equal(target.key,shared.get(name));
              }
            }
          }
          visit(entries);
        }
        save(label+'-shared.ubi',combined);
        console.log('PASS '+label+' common container, shared parameter objects and all block views');
      }
      assert.deepEqual(fs.readFileSync(path.join(root,'examples',sample)),bytes);
      console.log('PASS '+label+' old archive and view protection');
    }
  } finally {win.close();}
  const ui=await openApp();
  try {
    for(const sample of uiSamples) {
      ui.$('btnClear').click();
      ui.$('coreVersion').value=sample.core;ui.$('coreVersion').dispatchEvent(new ui.win.Event('change'));
      ui.code=sample.source;ui.setBlockName(sample.name);ui.setMultiple(sample.multiple);ui.parse();
      assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
      const saved=await ui.readText(ui.saveProject());
      assert.ok(JSON.parse(saved).parsed.nativeContainerPlan.block.parameterOrder);
      ui.$('btnClear').click();ui.$('status').textContent='';
      await ui.openProjectFile(sample.name+'.i2u.json',saved);
      assert.equal(ui.status().error,false,ui.status().text);
      const file=ui.generate();assert.ok(file,ui.status().text+' '+ui.diagnostics());
      const m=ui.win.ino2ubiReverseParser.parse(Buffer.from(await ui.readBytes(file)));
      assert.deepEqual(editorOrder(m,m.blocks[0]),report.find(r=>r.name===sample.name).after);
      save(sample.label+'-'+sample.name+'.i2u.json',saved);
      console.log('PASS browser JSON reopen and parameter view export: '+sample.name);
    }
  }finally{ui.close();}
  save('parameter-order-comparison.json',JSON.stringify(report,null,2)+'\n');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
