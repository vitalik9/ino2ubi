'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const archivePath = process.argv[2] || path.join(root, 'tests/user-samples/ECOINS-7-blocks-test.zip');
const originalArchive = fs.readFileSync(archivePath);
const readUbl = () => execFileSync('tar', ['-xOf', archivePath, 'ECOINS-7-blocks-test.ubl'], {maxBuffer:32*1024*1024});
const bytes = readUbl();

(async () => {
  const ui = await openApp();
  const { win, $ } = ui;
  const reader = win.ino2ubiReverseParser;
  const reverse = win.ino2ubiReverseProject;
  const parsed = reader.parse(bytes);
  const plain = value => JSON.parse(JSON.stringify(value));
  const row = key => [...$('varBody').rows].find(entry => entry.dataset.key === key);
  const save = async () => JSON.parse(await ui.readText(ui.saveProject())).package;
  const graph = project => reader.parse(reverse.decode(project.reverseImport.original));
  async function open(data, filename, selection) {
    $('btnClear').click(); $('status').textContent = '';
    Object.defineProperty($('fileUbi'), 'files', {value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(data).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    if (!$('ubiPicker').hidden) {
      const available = [...$('ubiChoice').options].filter(option=>!option.disabled);
      const choice = available.find(option => option.textContent.trim().startsWith(selection)) ||
        (reader.parse(data).blocks.length === 1 ? available[0] : undefined);
      assert.ok(choice, selection);
      $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    }
    assert.equal(ui.status().error,false,ui.status().text);
  }
  function edit(symbol, fields, error) {
    assert.ok(row(symbol), symbol);
    row(symbol).dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    assert.equal($('modalEdit').hidden,false);
    for (const [id,value] of Object.entries(fields)) {
      assert.ok($(id),id); $(id).value=value; $(id).dispatchEvent(new win.Event('change',{bubbles:true}));
    }
    $('modalSave').click();
    if (error) {
      assert.equal($('modalEdit').hidden,false);
      assert.match($('modalEditBody').textContent,error);
      $('modalCancel').click();
    } else assert.equal($('modalEdit').hidden,true,$('modalEditBody').textContent+' '+ui.status().text);
  }
  async function exported() {
    const file=ui.generate(); assert.ok(file,ui.status().text+' '+ui.diagnostics());
    assert.match(file.name,/\.ubi$/);
    return Buffer.from(await ui.readBytes(file));
  }
  const symbol = (result,item) => [...reverse.originalNames(result,result.blocks[0].key,false,false,true)].find(([,key])=>key===item.key)[0];
  const find = (result,role,id) => result.blocks[0][role].find(item=>item.sixxId===id);
  try {
    await open(bytes,'ECOINS-7-blocks-test.ubl','15.03.');
    const controllerBefore=graph(await save());
    const blanks=controllerBefore.blocks[0].parameters.find(parameter=>parameter.name==='Кол-во пустых строк перед выводом');
    assert.ok(blanks); assert.equal(blanks.dataType.type,'ByteDataType class');
    assert.equal(blanks.form.defaultValue,'2');
    const sharedDefault=controllerBefore.graph.nodes[blanks.form.key].children.map(key=>controllerBefore.graph.nodes[key])
      .find(node=>node.name==='defaultValue');
    const sharedReferences=controllerBefore.graph.nodes.filter(node=>node.target===sharedDefault.key);
    assert.ok(sharedReferences.length>0,'Fixture must contain a shared default');
    const choiceIds=sharedReferences.map(node=>controllerBefore.graph.nodes[node.parent].id);
    const conditionFolders=result=>result.blocks[0].conditions.map(condition=>[
      condition.sixxId,condition.folders.map(key=>result.graph.nodes[key].id)
    ]);
    function verifyControllerGraph(result) {
      const shared=result.graph.nodes.find(node=>node.id===sharedDefault.id);
      assert.ok(shared); assert.equal(shared.type,sharedDefault.type); assert.equal(shared.text,sharedDefault.text);
      for (const choiceId of choiceIds) {
        const choice=result.graph.nodes.find(node=>node.id===choiceId);
        assert.ok(choice);
        const value=choice.children.map(key=>result.graph.nodes[key]).find(node=>node.name==='value');
        assert.equal(result.graph.nodes[value.target??value.key].id,sharedDefault.id);
      }
      assert.deepEqual(plain(conditionFolders(result)),plain(conditionFolders(controllerBefore)));
    }
    edit(symbol(controllerBefore,blanks),{editRole:'input'});
    let controller=graph(await save());
    let converted=find(controller,'inputs',blanks.sixxId);
    assert.equal(converted.logicalId.value,blanks.logicalId.value);
    assert.equal(converted.dataType.type,blanks.dataType.type);
    verifyControllerGraph(controller);
    const controllerInput=await exported();
    await open(controllerInput,'ControllerInput.ubi','15.03.');
    controller=graph(await save()); converted=find(controller,'inputs',blanks.sixxId);
    verifyControllerGraph(controller);
    edit(symbol(controller,converted),{editRole:'parameter',editDefault:'2'});
    controller=graph(await save());
    const restored=find(controller,'parameters',blanks.sixxId);
    assert.equal(restored.logicalId.value,blanks.logicalId.value);
    assert.equal(restored.form.defaultValue,'2');
    verifyControllerGraph(controller);
    const controllerParameter=await exported();
    await open(controllerParameter,'ControllerParameter.ubi','15.03.');
    controller=graph(await save());
    assert.equal(find(controller,'parameters',blanks.sixxId).form.defaultValue,'2');
    verifyControllerGraph(controller);
    console.log('PASS controller shared default role roundtrip, SIXX/UUID, UBI reopen');

    await open(bytes,'ECOINS-7-blocks-test.ubl','10.10.03.');
    let before=graph(await save()), item=before.blocks[0].inputs[0], id=item.sixxId, uuid=item.logicalId.value;
    edit(symbol(before,item),{editRole:'parameter',editDefault:'4'});
    let changed=graph(await save()); item=find(changed,'parameters',id);
    assert.equal(item.logicalId.value,uuid); assert.equal(item.defaultValue,'4');
    edit(symbol(changed,item),{editDefault:'5'});
    changed=graph(await save()); item=find(changed,'parameters',id); assert.equal(item.defaultValue,'5');
    edit(symbol(changed,item),{editRole:'input'});
    changed=graph(await save()); assert.equal(find(changed,'inputs',id).logicalId.value,uuid);
    assert.equal(changed.blocks[0].code.loop.text,before.blocks[0].code.loop.text);
    item=find(changed,'inputs',id);
    edit(symbol(changed,item),{editAlias:'pinNew',editNativeType:'int',editNativeDescription:'Вход'});
    changed=graph(await save()); item=find(changed,'inputs',id);
    assert.equal(item.name,'pinNew'); assert.equal(item.dataType.type,'IntegerDataType');
    assert.equal(item.adapter.comment.text,'Вход'); assert.match(changed.blocks[0].code.loop.text,/vPin=pinNew/);
    const basic=await exported(); assert.equal(reader.parse(basic).format,'legacy');
    await open(basic,'Basic.ubi','10.10.03.');
    assert.equal(reader.parse(basic).blocks[0].inputs[0].logicalId.value,uuid);
    console.log('PASS Basic role roundtrip, default, SIXX/UUID, UBI reopen');

    await open(bytes,'ECOINS-7-blocks-test.ubl','15.04.');
    before=graph(await save()); item=before.blocks[0].inputs[0]; id=item.sixxId; uuid=item.logicalId.value;
    const count=before.blocks[0].parameters.find(parameter=>parameter.name==='Количество переменных');
    edit(symbol(before,count),{editRole:'input'},/условии генерации/);
    assert.deepEqual(Buffer.from(graph(await save()).source.bytes),Buffer.from(before.source.bytes));
    edit(symbol(before,count),{editDefault:'5'});
    changed=graph(await save()); assert.equal(find(changed,'parameters',count.sixxId).form.choices.find(choice=>choice.isDefault).value,'5');
    item=find(changed,'inputs',id);
    edit(symbol(changed,item),{editRole:'parameter',editDefault:'2'});
    changed=graph(await save()); item=find(changed,'parameters',id); assert.equal(item.logicalId.value,uuid);
    assert.equal(item.form.defaultValue,'2');
    edit(symbol(changed,item),{editDefault:'3',editNativeDescription:'Описание',editNativeType:'int'});
    changed=graph(await save()); item=find(changed,'parameters',id);
    assert.equal(item.form.defaultValue,'3'); assert.equal(item.description.text,'Описание');
    assert.equal(item.dataType.type,'IntegerDataType class');
    edit(symbol(changed,item),{editRole:'input'});
    changed=graph(await save()); item=find(changed,'inputs',id); assert.equal(item.logicalId.value,uuid);
    edit(symbol(changed,item),{editAlias:'Updated',editNativeName:'UpdatedInput'});
    changed=graph(await save()); assert.equal(find(changed,'inputs',id).label,'Updated');
    assert.equal(find(changed,'inputs',id).name,'UpdatedInput');
    assert.equal(changed.blocks[0].conditions.length,before.blocks[0].conditions.length);
    const professional=await exported(); assert.equal(reader.parse(professional).format,'professional');
    await open(professional,'Professional.ubi','15.04.');
    assert.equal(find(reader.parse(professional),'inputs',id).logicalId.value,uuid);
    console.log('PASS Professional role roundtrip, condition protection, defaults, description, alias, SIXX/UUID and reopen');

    await open(bytes,'ECOINS-7-blocks-test.ubl','Начало · Группа «15.КОНСОЛЬ');
    const group=await save(); assert.equal(win.ino2ubiNativePackage.independentInterface(group.reverseImport),false);
    const plotter=[...$('packageTree').querySelectorAll('button')].find(button=>button.getAttribute('aria-label')?.includes('Открыть блок 15.04.'));
    assert.ok(plotter); plotter.click();
    const groupSelected=await save();
    const key=Object.keys(groupSelected.blocks.flatMap(node=>node.blocks || [node]).find(node=>node.workspace?.name.startsWith('15.04.')).workspace.state.variables)[0];
    edit(key,{editAlias:'Forbidden'},/только для чтения/);
    assert.deepEqual(plain((await save()).blocks),plain(groupSelected.blocks));
    const file=ui.generate(); assert.ok(file); assert.match(file.name,/\.ubl$/);
    assert.deepEqual(Buffer.from(await ui.readBytes(file)),Buffer.from(graph(group).source.bytes));
    console.log('PASS protected multi-block UBL');
    const mqtt = reader.parse(fs.readFileSync(path.join(root,'examples/stage18.8/Stage188_MQTT.ubl')));
    for (const choice of reverse.choices(mqtt).filter(option=>option.individual)) {
      const selected=reverse.select(mqtt,choice);
      const project=reverse.project(selected.result,selected.option,{filename:'MQTT.ubl',core:'3.1.2'}).package;
      assert.equal(project.reverseImport.linkedScope,true);
      assert.equal(win.ino2ubiNativePackage.independentInterface(project.reverseImport),false);
    }
    console.log('PASS dependency protection including a single selected provider of other blocks');
    assert.deepEqual(fs.readFileSync(archivePath),originalArchive);
    assert.deepEqual(readUbl(),bytes);
    assert.equal(parsed.blocks.length,7);
    console.log('PASS original ZIP and UBL unchanged');
  } finally { ui.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
