'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process');
const {root,exportBlock}=require('./lib/load');
const {openApp}=require('./lib/ui');

const contactCorrection=process.argv.includes('--contact-graph');
const [zipPath,outputPath]=process.argv.slice(2).filter(arg=>arg!=='--contact-graph');
const zip=zipPath || path.join(root,'tests/user-samples/ECOINS-7-blocks-test.zip');
const originalZip=fs.readFileSync(zip);
const readUbl=()=>execFileSync('tar',['-xOf',zip,'ECOINS-7-blocks-test.ubl'],{maxBuffer:32*1024*1024});
const bytes=readUbl();

(async()=>{
  const ui=await openApp(), {win,$}=ui;
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject;
  async function open(data,filename,prefix) {
    $('btnClear').click(); $('status').textContent='';
    Object.defineProperty($('fileUbi'),'files',{value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(data).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<250 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    if(!$('ubiPicker').hidden){
      const available=[...$('ubiChoice').options].filter(option=>!option.disabled);
      const choice=available.find(option=>option.textContent.trim().startsWith(prefix)) || (reader.parse(data).blocks.length===1?available[0]:undefined);
      assert.ok(choice,prefix); $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    }
    assert.equal(ui.status().error,false,ui.status().text);
  }
  async function generate(){const file=ui.generate();assert.ok(file,ui.status().text+' '+ui.diagnostics());return Buffer.from(await ui.readBytes(file));}
  function slot(graph,key,name){const item=graph.nodes[key].children.map(index=>graph.nodes[index]).find(node=>node.name===name);return item && graph.nodes[item.target??item.key];}
  function checkNewIdentity(result,previous){
    const ids=block=>['id','oldId','nodeId'].map(name=>{
      const value=slot(block.graph,block.blocks[0].key,name);
      assert.equal(value.type,'SmallInteger');
      return value.text;
    });
    const current=ids(result), old=ids(previous);
    assert.equal(new Set(current).size,current.length);
    for(const id of current) assert.ok(!old.includes(id),'reused Professional identity '+id);
  }
  function checkStreamingGraph(result){
    assert.equal(result.graph.nodes.filter(node=>node.ref!==undefined && !(node.target<node.key)).length,0);
    for(const block of result.blocks) for(const item of [...block.inputs,...block.outputs]){
      assert.ok(item.logicalId?.value);
      assert.ok(item.sixxId);
      assert.equal(slot(result.graph,item.key,'conditionType').type,'Symbol');
      assert.equal(item.conditionIsAvalible,item.conditionType!=='none');
      for(const tag of item.tags) assert.equal(tag.target.key,item.key);
    }
  }
  function checkChar(result){
    for(const item of result.blocks[0].parameters.filter(parameter=>parameter.dataType?.type==='CharDataType class')){
      const form=item.form;
      const defaults=form.kind==='input'?[slot(result.graph,form.key,'defaultValue')]:form.choices.map(choice=>slot(result.graph,choice.key,'value'));
      assert.ok(defaults.length,item.name);
      for(const value of defaults){assert.equal(value.type,'String',`${item.name}: ${value.type} ${value.text}`);assert.equal([...value.text].length,1,item.name);}
    }
  }
  function parameters(result){return result.blocks[0].parameters.map(({name,dataType,form})=>({name,type:dataType.type,kind:form.kind,
    value:form.defaultValue,choices:form.choices.map(choice=>({value:choice.value,text:choice.text,default:choice.isDefault}))})).sort((a,b)=>a.name.localeCompare(b.name));}
  function preview(result,configuration={}){
    const project=reverse.project(result,reverse.choices(result)[0],{filename:'Controller.ubi',core:'3.1.2'});
    return reverse.generationPreview(result,result.blocks[0].key,project.workspace || project.package.blocks[0].workspace,
      configuration,'ESP8266',false,true,true,true,true,true).source;
  }
  function edit(name,role,value){
    const row=[...$('varBody').rows].find(row=>row.dataset.key===name);assert.ok(row,name);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    $('editRole').value=role;$('editRole').dispatchEvent(new win.Event('change'));
    if(value!==undefined)$('editDefault').value=value;
    $('modalSave').click();assert.equal($('modalEdit').hidden,true,$('modalEditBody').textContent);
  }
  function denied(name,role){
    const before=$('codeInput').value;
    const row=[...$('varBody').rows].find(row=>row.dataset.key===name); assert.ok(row,name);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    const option=$('editRole').querySelector(`option[value="${role}"]`);
    assert.ok(option.disabled,name); assert.match(option.title,/связана с нативными/);
    $('editRole').value=role; $('modalSave').click(); assert.equal($('modalEdit').hidden,false);
    assert.equal($('codeInput').value,before); $('modalCancel').click();
  }
  function compile(code){
    const packages='D:/FLProg_9.8.7/ideV8/portable/packages';
    const core=packages+'/esp8266/hardware/esp8266/3.1.2';
    const library='D:/Codex/FLProg_reference/9.9.0/libraries/RT_HW_00_BASE/src';
    const compiler=require('./lib/compilers').target('esp8266',[packages]);assert.ok(compiler);
    const includes=['cores/esp8266','variants/nodemcu','tools/sdk/include','tools/sdk/lwip2/include',
      'tools/sdk/libc/xtensa-lx106-elf/include','libraries/ESP8266WiFi/src','libraries/Wire','libraries/SPI','libraries/SoftwareSerial/src'];
    const args=['-fsyntax-only','-fdiagnostics-color=never','-std=gnu++17','-mlongcalls','-mtext-section-literals','-fno-exceptions','-fno-rtti',
      '-D__ets__','-DICACHE_FLASH','-U__STRICT_ANSI__','-D_GNU_SOURCE','-DESP8266','-DNONOSDK22x_190703=1','-DF_CPU=80000000L',
      '-DLWIP_OPEN_SRC','-DTCP_MSS=536','-DLWIP_FEATURES=1','-DLWIP_IPV6=0','-DARDUINO=10819','-DARDUINO_ARCH_ESP8266',
      '-DARDUINO_ESP8266_NODEMCU_ESP12E','-DFLP_BOARD_0','-DMMU_IRAM_SIZE=0x8000','-DMMU_ICACHE_SIZE=0x8000',
      ...includes.map(dir=>'-I'+core+'/'+dir),'-I'+library,'-x','c++','-'];
    const compiled=spawnSync(compiler,args,{input:code,encoding:'utf8',timeout:30000,windowsHide:true});
    assert.ifError(compiled.error);
    assert.equal(compiled.status,1,compiled.stderr);
    const errors=compiled.stderr.split('\n').filter(line=>line.includes('error:'));
    const members=errors.map(line=>line.match(/'class RT_HW_BASE' has no member named '([^']+)'/)?.[1]);
    assert.ok(members.length && members.every(Boolean),compiled.stderr);
    return [...new Set(members)].sort();
  }
  function editIndependent() {
    assert.equal($('btnFullAddVariable').hidden,false);
    $('btnFullAddVariable').click();
    $('editNativeName').value='temporaryEdit'; $('editAlias').value='temporaryEdit'; $('modalSave').click();
    const row=[...$('varBody').rows].find(item=>item.dataset.key==='temporaryEdit');
    assert.ok(row,ui.status().text);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true})); $('editFullDelete').click();
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.temporaryEdit,undefined,ui.status().text);
    ui.setMultiple(false);
  }
  try {
    const typed=[['byte','byteValue','7','SmallInteger','7'],['int','intValue','-2','SmallInteger','-2'],
      ['long','longValue','-12345','SmallInteger','-12345'],['unsigned long','unsignedValue','12345','SmallInteger','12345'],
      ['float','floatValue','1.25f','Float','1.25'],['String','stringValue','"Alpha & Beta"','String','Alpha & Beta'],
      ['char','charValue','90','String','Z']];
    const entryPoints='\nvoid setup() {}\nvoid loop() {}';
    if(contactCorrection){
      const expressionSource=[
        '// INO2UBI_FULL_COPY',
        'bool trigger; // in: trigger',
        '#define ubi_read_signal() (trigger) // out: signal | FLProg: выражение при чтении',
        '// INO2UBI_FULL_OUTPUT {"name":"signal","accessor":"ubi_read_signal","type":"bool","alias":"signal"}'
      ].join('\n')+entryPoints;
      const expression=exportBlock(win,expressionSource,{core:'2.0.17'});assert.deepEqual(expression.errors,[]);
      const graph=reader.parse(win.ino2ubiProfessional.utf16le(expression.xml));
      checkStreamingGraph(graph);
      const [input]=graph.blocks[0].inputs, [output]=graph.blocks[0].outputs;
      assert.equal(graph.graph.nodes[graph.graph.nodes[input.key].parent].name,'items');
      assert.equal(output.hasVariable,false);
      assert.ok(output.code.some(token=>token.tag?.target?.key===input.key));
      console.log('PASS contact used exclusively by a read-expression output');
    }
    const typedSource=typed.map(([type,name,value])=>`${type} ${name} = ${value}; // par`).join('\n')+'\nbool boolValue = true; // par'+entryPoints;
    const typedState=win.parseArduinoCode(typedSource);typedState.variables.boolValue.species='checkbox';
    const synthetic=exportBlock(win,typedSource,{state:typedState,core:'2.0.17'});assert.deepEqual(synthetic.errors,[]);
    const typedResult=reader.parse(win.ino2ubiProfessional.utf16le(synthetic.xml));
    for(const [,name,,type,value] of typed){
      const parameter=typedResult.blocks[0].parameters.find(item=>item.name===name);
      const actual=slot(typedResult.graph,parameter.form.key,'defaultValue');
      assert.equal(actual.type,type,name);assert.equal(actual.text,value,name);
    }
    const boolean=typedResult.blocks[0].parameters.find(item=>item.name==='boolValue');
    assert.equal(slot(typedResult.graph,boolean.form.key,'isEnabledByDefault').type,'True');
    assert.throws(()=>exportBlock(win,'char controlByte = 0; // par'+entryPoints,{core:'2.0.17'}),/CharDataType Professional/);
    console.log('PASS typed SIXX defaults including printable numeric char codes and unsupported control character rejection');
    await open(bytes,'ECOINS-7-blocks-test.ubl','15.03.');
    const native=await generate(); const original=reader.parse(native); checkChar(original);
    let prior;
    if(contactCorrection){
      prior=reader.parse(fs.readFileSync('D:/Codex/ino2ubi-stage29.2.8.6.3.13-practice-test/15.03-controller-full-edit-corrected.ubi'));
      checkStreamingGraph(original);
      const forward=prior.graph.nodes.filter(node=>node.target>node.key);
      assert.deepEqual(Array.from(forward,node=>prior.graph.nodes[node.target].type),[
        'UserCodeMultiBlockUseInCodeInputOutputTag','UserCodeMultiBlockInputOutput']);
      assert.equal(prior.graph.nodes[forward[1].parent].name,'items');
    }
    editIndependent(); assert.match($('codeInput').value,/INO2UBI_FULL_COPY/);
    assert.equal($('btnFullConfirmReview').hidden,true);
    const placementName='15.03.Вывод параметров контроллера (проверка FBD)';
    if(contactCorrection && outputPath) ui.setBlockName(placementName);
    const generated=await generate(); const result=reader.parse(generated);
    if(contactCorrection){
      checkStreamingGraph(result);
      checkNewIdentity(result,prior);
      assert.deepEqual(await generate(),generated);
      if(outputPath) assert.equal(result.blocks[0].name,placementName);
      console.log('PASS new id, oldId and nodeId, stable on repeated independent export');
    }
    assert.equal(result.blocks[0].parameters.filter(item=>item.dataType?.type==='CharDataType class').length,2);
    checkChar(result);
    assert.equal(JSON.stringify(parameters(result)),JSON.stringify(parameters(original)));
    const run=result.blocks[0].outputs.find(item=>item.label==='run');
    assert.equal(run.hasVariable,false);
    assert.ok(run.code.some(token=>token.tag?.kind==='contact' && token.tag.target.key===result.blocks[0].inputs[0].key));
    console.log('PASS original parameter forms, choices/defaults and native read-expression output');
    const model=win.parseArduinoCode($('codeInput').value);
    const [charName]=Object.entries(model.variables).find(([,value])=>value.type==='char');
    const [enable]=Object.entries(model.variables).find(([,value])=>value.role==='input');
    denied(charName,'input');
    denied(enable,'parameter');
    $('btnFullAddVariable').click(); $('editNativeName').value='roleProbe'; $('editAlias').value='roleProbe'; $('modalSave').click();
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.roleProbe.role,'input');
    edit('roleProbe','parameter','true');
    const rolePlan=win.parseArduinoCode($('codeInput').value).nativeContainerPlan;
    assert.equal(rolePlan.block.variables.roleProbe.role,'parameter');
    assert.equal(rolePlan.block.variables.roleProbe.default,'true');
    for (const field of ['conditions','codeParts','outputs']) assert.deepEqual(rolePlan.block[field],model.nativeContainerPlan.block[field]);
    const roleBytes=await generate(), roleCopy=reader.parse(roleBytes);
    checkStreamingGraph(roleCopy); checkChar(roleCopy);
    assert.equal(roleCopy.blocks[0].logicalId.value,result.blocks[0].logicalId.value);
    assert.equal(slot(roleCopy.graph,roleCopy.blocks[0].parameters.find(item=>item.name==='roleProbe').form.key,'isEnabledByDefault').type,'True');
    assert.ok(roleCopy.blocks[0].outputs.find(item=>item.label==='run').code.some(token=>token.tag?.kind==='contact'));
    const roleJson=await ui.readText(ui.saveProject()); $('btnClear').click();
    await ui.openProjectFile('role-container.i2u.json',roleJson);
    assert.equal(ui.status().error,false,ui.status().text); assert.deepEqual(await generate(),roleBytes);
    edit('roleProbe','parameter','false');
    const changedRole=reader.parse(await generate());
    assert.equal(slot(changedRole.graph,changedRole.blocks[0].parameters.find(item=>item.name==='roleProbe').form.key,'isEnabledByDefault').type,'False');
    const roleRow=[...$('varBody').rows].find(row=>row.dataset.key==='roleProbe');
    roleRow.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true})); $('editFullDelete').click();
    assert.equal(win.parseArduinoCode($('codeInput').value).variables.roleProbe,undefined);
    assert.deepEqual(await generate(),generated);
    await open(bytes,'ECOINS-7-blocks-test.ubl','15.03.');assert.deepEqual(await generate(),native);
    await open(generated,'Controller.ubi','');
    if(contactCorrection){
      const reexported=await generate();
      assert.deepEqual(reexported,generated);
      checkStreamingGraph(reader.parse(reexported));
    }
    console.log('PASS protected native char and expression bindings, sequential input/parameter edits, deletion, JSON and original bytes');
    if(!contactCorrection){
    const configured=model=>Object.fromEntries(['PROGMEM','сканируемых шин'].map(name=>
      [model.blocks[0].parameters.find(item=>item.name.includes(name)).key,'1']));
    const baseline=preview(original,configured(original)), exported=preview(result,configured(result));
    const directives=code=>win.cppDirectives(code).filter(item=>item.kind!=='define' || !item.raw.includes('ubi_read_')).map(item=>item.raw.trim());
    assert.equal(JSON.stringify(directives(exported)),JSON.stringify(directives(baseline)));
    const includes=result=>[result.tree.shared,result.blocks[0]].flatMap(context=>context.code.fragments
      .filter(fragment=>fragment.tokens.some(token=>token.text?.includes('#include')))
      .map(fragment=>[fragment.scope,fragment.hostSection,fragment.conditionType,fragment.isNotViewInclude]));
    assert.equal(JSON.stringify(includes(original)),JSON.stringify([['package','declare','none',false]]));
    assert.deepEqual(includes(result),includes(original));
    assert.equal(JSON.stringify(result.tree.shared.externalLibraries),JSON.stringify(original.tree.shared.externalLibraries));
    const failures=compile(baseline);assert.deepEqual(compile(exported),failures);
    for(const member of ['consoleBegin','console','mess','consoleBoardGeneral','consoleFromPGM','i2cScanBus'])assert.ok(failures.includes(member),member);
    console.log('PASS same directives and real RT_HW_BASE missing-member diagnostics in both: '+failures.join(', '));
    }

    await open(bytes,'ECOINS-7-blocks-test.ubl','15.04.');editIndependent();$('btnFullFixConfig').click();
    assert.equal($('btnFullConfirmReview').hidden,false);assert.equal(ui.generate(),null);
    $('btnFullConfirmReview').click();await generate();await generate();
    const saved=await ui.readText(ui.saveProject());$('status').textContent='';await ui.openProjectFile('review.i2u.json',saved);
    assert.equal(ui.status().error,false,ui.status().text);assert.equal($('btnFullConfirmReview').hidden,true);await generate();
    const changed=$('codeInput').value.replace('run = (extEN)','run = (extEN != 0)');
    assert.notEqual(changed,$('codeInput').value);
    $('codeInput').value=changed;$('codeInput').dispatchEvent(new win.Event('input'));$('btnParse').click();
    assert.equal($('btnFullConfirmReview').hidden,false);assert.equal(ui.generate(),null);$('btnFullConfirmReview').click();await generate();
    $('codeInput').value+='\n// INO2UBI_REVIEW: Не разрешена нативная привязка.\n';$('codeInput').dispatchEvent(new win.Event('input'));$('btnParse').click();
    $('btnFullConfirmReview').click();assert.equal(ui.generate(),null);assert.match(ui.status().text,/Не разрешена нативная привязка/);
    console.log('PASS confirmation UI, repeat export, JSON reopen, invalidation and hard blocker');
    assert.deepEqual(fs.readFileSync(zip),originalZip);assert.deepEqual(readUbl(),bytes);
    if(outputPath)fs.writeFileSync(outputPath,generated,{flag:'wx'});
    console.log('PASS immutable source ZIP and UBL');
  } finally{ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
