'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');
const sample = path.join(root, 'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes = fs.readFileSync(sample);
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const flatten = items => items.flatMap(item => item.kind === 'folder' ? flatten(item.items) : [item]);
const examples = [
  ['15.03.', 'Название проекта', 'Проект'],
  ['15.04.', 'Текст заголовка', 'var']
];

function assertStoredString(workspace, item, value) {
  const code = `F(${JSON.stringify(value)})`;
  const plan = workspace.state.nativeContainerPlan;
  if (!plan?.complete || !plan.editableQuotedStrings) {
    assert.ok(workspace.state.codeParts.some(part => part.source.includes(code)));
    return;
  }
  const [symbol, info] = Object.entries(plan.block.variables).find(([, entry]) => entry.alias === item.name);
  assert.equal(info.nativeQuotedString, true);
  const part = plan.block.codeParts.find(fragment => fragment.nativeTokens.some(token => token.name === symbol && token.isTextConstant));
  assert.ok(part?.source.includes(code));
  const index = part.nativeTokens.findIndex(token => token.kind === 'parameter' && token.name === symbol && token.isTextConstant);
  assert.equal(part.nativeTokens[index - 1].text, '"');
  assert.equal(part.nativeTokens[index + 1].text, '"');
  assert.ok(workspace.state.codeParts.find(entry => entry.nativeKey === part.nativeKey)?.source.includes(`__I2U_TAG_${index}_${symbol}__`));
}

function check(win) {
  const reverse = win.ino2ubiReverseProject, reader = win.ino2ubiReverseParser, writer = win.ino2ubiNativePackage;
  const catalogue = reader.parse(bytes);
  for (const [prefix, name, initial] of examples) {
    const block = catalogue.blocks.find(item => item.name.startsWith(prefix));
    const {result, option} = reverse.select(catalogue, reverse.choices(catalogue).find(choice => choice.individual && choice.activeId === block.key));
    const pkg = reverse.project(result, option, {filename:'test.ubl', core:'2.0.17'}).package;
    const node = leaves(pkg.blocks)[0];
    const item = flatten(result.blocks[0].parameters).find(item => item.name === name);
    const code = value => `F(${value})`;
    assertStoredString(node.workspace, item, initial);
    const preview = (config, complete = true) => reverse.generationPreview(result,node.id,node.workspace,config,'ESP32',true,complete,true,true,true);
    assert.ok(preview({}).source.includes(code(JSON.stringify(initial))));
    assert.equal(preview({}).parameters.find(entry => entry.key === item.key).value, initial);
    const changed = 'Новое "имя" \\ test';
    const configuration = {[item.key]:changed};
    assert.ok(preview(configuration).source.includes(code(JSON.stringify(changed))));
    const partial = preview(configuration, false);
    assert.ok(partial.source.includes(code(JSON.stringify(changed))), partial.diagnostics.join('\n'));
    assert.doesNotMatch(win.maskComments(partial.source), /F\("__I2U_TAG_/);
    assert.deepEqual(Buffer.from(writer.build(plain(pkg)).bytes), Buffer.from(result.source.bytes));
    const old = reverse.project(result,{...option,nativeStringProjection:false},{filename:'test.ubl',core:'2.0.17'}).package;
    assert.deepEqual(Buffer.from(writer.build(plain(old)).bytes),Buffer.from(result.source.bytes));
    const before = JSON.stringify(pkg);
    const next = writer.editStringDefault(pkg,node.id,item.key,changed);
    assert.equal(JSON.stringify(pkg),before);
    const exported = writer.build(plain(next));
    const checked = reader.parse(exported.bytes);
    const expected = plain(result.graph.nodes);
    const slot = expected[item.form.key].children.find(key => expected[key].name === 'defaultValue');
    expected[slot].text = changed;
    assert.deepEqual(plain(checked.graph.nodes),expected);
    assert.equal(flatten(checked.blocks[0].parameters).find(entry=>entry.sixxId===item.sixxId).form.defaultValue,changed);
    const reopened = writer.inspect(plain(next.reverseImport));
    assert.ok(reopened.baseline);
    assertStoredString(leaves(reopened.baseline.blocks)[0].workspace, item, changed);
    assert.deepEqual(Buffer.from(writer.build(plain(next)).bytes),Buffer.from(exported.bytes));
    assert.throws(()=>writer.editStringDefault(pkg,node.id,-1,changed));
    console.log('PASS native string projection, preview, default edit, graph and JSON:', name);
  }
}

async function checkUI() {
  const ui = await openApp();
  try {
    const {win,$} = ui;
    for (const [prefix, name, initial] of examples) {
      Object.defineProperty($('fileUbi'),'files',{value:[{name:path.basename(sample),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
      const choice=Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith(prefix));
      assert.ok(choice);
      $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
      const label=()=>Array.from($('generationPreviewParameters').querySelectorAll('label')).find(label=>label.textContent.startsWith(name));
      const view=()=>$('generationPreviewCode').querySelector('code').textContent;
      assert.equal(label().querySelector('input').value,initial);
      const changed='Changed title';
      label().querySelector('input').value=changed;
      label().querySelector('input').dispatchEvent(new win.Event('change'));
      assert.ok(view().includes(`F("${changed}")`));
      const saved=JSON.parse(await ui.readText(ui.saveProject()));
      const original=Buffer.from(win.ino2ubiReverseProject.decode(saved.package.reverseImport.original));
      assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),original);
      const errors=[]; win.alert=message=>errors.push(message);
      label().querySelector('button').click();
      assert.deepEqual(errors,[]);
      assert.ok(view().includes(`F("${changed}")`));
      const edited=JSON.parse(await ui.readText(ui.saveProject()));
      const exported=Buffer.from(await ui.readBytes(ui.generate()));
      assert.notDeepEqual(exported,original);
      $('btnClear').click(); $('status').textContent='';
      await ui.openProjectFile('string-default.i2u.json',JSON.stringify(edited));
      assert.equal(ui.status().error,false,ui.status().text);
      assert.equal(label().querySelector('input').value,changed);
      assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),exported);
      $('btnClear').click(); $('status').textContent='';
      console.log('PASS UI preview, explicit save, JSON and native export:',name);
    }
  } finally {ui.close();}
}

(async()=>{
  const win=loadProduction();
  try {check(win);} finally {win.close();}
  await checkUI();
})().catch(error=>{console.error(error);process.exitCode=1;});
