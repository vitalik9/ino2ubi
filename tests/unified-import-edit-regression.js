'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

(async () => {
  const ui = await openApp(), {win,$} = ui;
  const reader = win.ino2ubiReverseParser;
  const logicalIds = bytes => new Set(reader.parse(bytes).graph.nodes.filter(node=>
    ['id','oldId','nodeId'].includes(node.name) && ['SmallInteger','String'].includes(node.type)).map(node=>node.text));
  function assertIndependent(original,copy) {
    const prior = logicalIds(original), next = logicalIds(copy);
    assert.ok(next.size);
    assert.deepEqual([...next].filter(id=>prior.has(id)),[],'original and edited logical identities must be disjoint');
  }
  async function open(bytes, name, prefix) {
    $('btnClear').click(); $('status').textContent = '';
    Object.defineProperty($('fileUbi'),'files',{configurable:true,
      value:[{name,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}]});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<300 && $('ubiPicker').hidden && !$('codeInput').value && !ui.status().error;i++)
      await new Promise(resolve=>setTimeout(resolve,10));
    if (!$('ubiPicker').hidden) {
      const choice=[...$('ubiChoice').options].find(option=>!option.disabled &&
        (!prefix || option.textContent.trim().startsWith(prefix)));
      assert.ok(choice,prefix);
      $('ubiChoice').value=choice.value;
      $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    }
    assert.equal(ui.status().error,false,ui.status().text);
  }
  async function generate() {
    const output=ui.generate();
    assert.ok(output,ui.status().text);
    return Buffer.from(await ui.readBytes(output));
  }
  function edit(name) {
    const row=[...$('varBody').rows].find(item=>item.dataset.key===name);
    assert.ok(row,name);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    assert.equal($('modalEdit').hidden,false);
  }
  try {
    for(const id of ['btnFullEditCopy','btnReturnNative','fullEditModeLabel']) assert.equal($(id),null);
    const ubl=fs.readFileSync(path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl'));
    const model=reader.parse(ubl), reverse=win.ino2ubiReverseProject;
    const choice=reverse.choices(model).find(option=>option.title.startsWith('15.03.'));
    const original=Buffer.from(reverse.select(model,choice).result.source.bytes);
    await open(original,'unified.ubi');
    assert.ok((await generate()).equals(original),'native baseline');
    const source=$('codeInput').value;
    const saved=await ui.readText(ui.saveProject());
    assert.equal($('btnFullAddVariable').hidden,false);
    $('btnFullAddVariable').click();
    assert.ok($('editNativeType'));
    $('modalCancel').click();
    assert.equal($('codeInput').value,source);
    assert.ok((await generate()).equals(original),'unchanged native bytes');
    const firstParameter=[...$('varBody').rows].find(row=>row.cells[2].textContent==='parameter');
    edit(firstParameter.dataset.key); $('modalCancel').click();
    assert.ok((await generate()).equals(original),'unchanged native bytes');
    const originalModel=reader.parse(original);
    const title=originalModel.blocks[0].parameters.find(parameter=>parameter.name==='Название проекта');
    const symbol=[...reverse.originalNames(originalModel,originalModel.blocks[0].key,false,false,true)].find(([,key])=>key===title.key)[0];
    edit(symbol); $('editDefault').value='Stage 33.2.2'; $('modalSave').click();
    assert.equal($('modalEdit').hidden,true,$('modalEditBody').textContent+' '+ui.status().text);
    const nativeEdited=await generate(), nativeEditedModel=reader.parse(nativeEdited);
    assertIndependent(original,nativeEdited);
    assert.equal(nativeEditedModel.blocks[0].parameters.find(parameter=>parameter.name===title.name).form.defaultValue,'Stage 33.2.2');
    $('btnFullAddVariable').click();
    const portableSource=$('codeInput').value;
    const originalPlan=win.parseArduinoCode(portableSource).nativeContainerPlan;
    assert.ok(originalPlan?.complete);
    assert.throws(()=>win.parseArduinoCode(portableSource.replace('void setup()', 'bool extra; // out\nvoid setup()')),
      /Метаданные нативного контейнера изменены/);
    $('editNativeName').value='extra';
    $('editAlias').value='extra';
    $('editRole').value='output';
    $('modalSave').click();
    assert.equal($('modalEdit').hidden,true,$('modalEditBody').textContent+' '+ui.status().text);
    assert.match($('codeInput').value,/INO2UBI_FULL_COPY/);
    const editedPlan=win.parseArduinoCode($('codeInput').value).nativeContainerPlan;
    assert.equal(editedPlan.block.variables.extra.role,'output');
    assert.notEqual(editedPlan.sourceHash,originalPlan.sourceHash);
    const withoutContact=JSON.parse(JSON.stringify(editedPlan));
    delete withoutContact.block.variables.extra;
    withoutContact.sourceHash=originalPlan.sourceHash;
    assert.deepEqual(withoutContact,JSON.parse(JSON.stringify(originalPlan)));
    const modified=await ui.readText(ui.saveProject());
    const independent=await generate();
    assertIndependent(original,independent);
    const independentModel=reader.parse(independent);
    assert.ok(independentModel.blocks[0].outputs.some(item=>item.name==='extra'));
    assert.equal(independentModel.blocks[0].logicalId.value,nativeEditedModel.blocks[0].logicalId.value);
    assert.equal(independentModel.tree.shared.logicalId.value,nativeEditedModel.tree.shared.logicalId.value);
    assert.ok((await generate()).equals(independent),'repeat independent export');
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('unified.i2u.json',modified);
    assert.equal(ui.status().error,false,ui.status().text);
    assert.ok((await generate()).equals(independent),'identity after JSON saved before first export');
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('old.i2u.json',saved);
    assert.equal(ui.status().error,false,ui.status().text);
    assert.ok((await generate()).equals(original),'unchanged native bytes');
    console.log('PASS Professional direct edit, cancel, independent export and both JSON forms');
    await open(ubl,'ECOINS-7-blocks-test.ubl','10.10.03.');
    const basic=await generate();
    assert.equal(reader.parse(basic).format,'legacy');
    edit('pin');
    $('editRole').value='parameter'; $('editDefault').value='4'; $('modalSave').click();
    assert.equal($('modalEdit').hidden,true,ui.status().text);
    const basicEdited=await generate();
    assert.equal(reader.parse(basicEdited).format,'legacy');
    assertIndependent(ubl,basicEdited);
    assert.ok((await generate()).equals(basicEdited),'repeat Basic export');
    const basicSaved=await ui.readText(ui.saveProject());
    $('btnReopenUbl').click();
    const selected=[...$('ubiChoice').options].find(option=>!option.disabled&&option.textContent.trim().startsWith('15.03.'));
    assert.ok(selected);
    $('ubiChoice').value=selected.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    assert.equal(reader.parse(await generate()).format,'professional');
    assert.deepEqual(fs.readFileSync(path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl')),ubl);
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('basic-edited.i2u.json',basicSaved);
    assert.ok((await generate()).equals(basicEdited),'Basic identity after JSON');
    console.log('PASS Basic native role edit, UBL selection and immutable source');

    $('btnClear').click();
    ui.code='int value=1; // in: value\nint result=0; // out: result\nbool mode=true; // par: mode\nint limit=10; // par: limit | visible: mode == true\nvoid setup(){}\nvoid loop(){result=value+1;}';
    ui.setMultiple(false); ui.parse();
    const simple=await generate();
    await open(simple,'simple.ubi');
    assert.ok((await generate()).equals(simple),'unmodified standalone Professional byte export');
    const before=$('codeInput').value;
    const changed=before.replace(/\+\s*1\b/,'+2');
    assert.notEqual(changed,before);
    $('codeInput').value=changed; ui.parse();
    assert.equal(ui.status().error,false,ui.status().text);
    const editedBytes=await generate(), edited=reader.parse(editedBytes);
    assertIndependent(simple,editedBytes);
    const stableBlockId=edited.blocks[0].logicalId.value;
    assert.ok(edited.blocks[0].code.fragments.some(fragment=>fragment.tokens.some(token=>token.text?.includes('+2'))));
    assert.equal($('btnFullAddVariable').hidden,false);
    $('btnFullAddVariable').click();
    assert.ok($('editNativeType'),ui.status().text);
    $('modalCancel').click();
    assert.equal($('codeInput').value,changed);
    const visibility=[...$('generationVisibility').querySelectorAll('button')].find(button=>button.getAttribute('aria-label').includes('limit'));
    assert.ok(visibility,$('generationVisibility').textContent);
    visibility.click();
    const mode=[...$('generationEditor').querySelectorAll('label')].find(label=>label.textContent.includes('Режим условия')).querySelector('select');
    mode.value='none'; mode.dispatchEvent(new win.Event('change'));
    const save=[...$('generationEditor').querySelectorAll('button')].find(button=>button.textContent==='Сохранить');
    save.click();
    assert.ok(!$('generationStatus').classList.contains('error'),$('generationStatus').textContent);
    const changedVisibility=reader.parse(await generate());
    assert.equal(changedVisibility.blocks[0].parameters.find(item=>item.name==='limit').conditionType,'none');
    assert.equal(changedVisibility.blocks[0].logicalId.value,stableBlockId);
    const field=label=>[...$('generationEditor').querySelectorAll('label')].find(item=>item.textContent.startsWith(label))?.querySelector('input,select,textarea');
    const saveCondition=()=>{
      [...$('generationEditor').querySelectorAll('button')].find(button=>button.textContent==='Сохранить').click();
      assert.ok(!$('generationStatus').classList.contains('error'),$('generationStatus').textContent);
    };
    $('generationConditions').querySelector('button').click();
    field('Имя условия').value='EditedCondition'; saveCondition();
    $('addGenerationFragment').click();
    field('Имя фрагмента').value='ConditionalEdit';
    field('Код C++').value='result += 3;';
    field('Режим условия').value='true'; field('Режим условия').dispatchEvent(new win.Event('change'));
    field('Условие').value='EditedCondition'; saveCondition();
    const conditional=reader.parse(await generate()).blocks[0];
    assert.equal(conditional.logicalId.value,stableBlockId);
    assert.ok(conditional.conditions.some(condition=>condition.name==='EditedCondition'));
    assert.ok(conditional.code.fragments.some(fragment=>fragment.codeName==='ConditionalEdit'&&fragment.conditionType==='true'));
    const reparsed=win.parseArduinoCode($('codeInput').value);
    assert.ok(reparsed.conditions.some(condition=>condition.name==='EditedCondition'));
    assert.ok(reparsed.codeParts.some(fragment=>fragment.name==='ConditionalEdit'&&fragment.condition==='EditedCondition'));
    assert.ok(!reparsed.variables.limit.condition);
    ui.setMultiple(true);
    assert.equal(reader.parse(await generate()).blocks[0].settings.allowMultipleInstances,true);
    ui.setMultiple(false);
    const conditionalBytes=await generate();
    assert.equal(reader.parse(conditionalBytes).blocks[0].settings.allowMultipleInstances,false);
    const conditionalSaved=await ui.readText(ui.saveProject());
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('conditions-edited.i2u.json',conditionalSaved);
    assert.equal(ui.status().error,false,ui.status().text);
    assert.ok((await generate()).equals(conditionalBytes),'generation edit identity and metadata after JSON');
    console.log('PASS simple Professional: immediate source edit, add/cancel, visibility and instance settings');
  } finally {ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
