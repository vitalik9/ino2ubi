'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

const sample = path.join(root, 'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes = fs.readFileSync(sample);
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);

(async () => {
  const ui = await openApp();
  try {
    const { win, $ } = ui;
    const reader = win.ino2ubiReverseParser;
    const library = reader.parse(bytes);
    assert.equal(library.format, 'mixed');
    assert.equal(library.diagnostics.length, 0);
    assert.equal(library.blocks.filter(block => block.format === 'professional').length, 5);
    assert.equal(library.blocks.filter(block => block.format === 'legacy').length, 2);
    let reads = 0;
    Object.defineProperty($('fileUbi'), 'files', {value:[{name:path.basename(sample),
      arrayBuffer:async()=>{ reads++; return Uint8Array.from(bytes).buffer; }}], configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0; i<200 && $('ubiPicker').hidden && !ui.status().error; i++) await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal($('ubiPicker').hidden,false,ui.status().text);
    const search = text => {
      $('ubiSearch').value = text;
      $('ubiSearch').dispatchEvent(new win.Event('input', {bubbles:true}));
    };
    const choose = name => {
      const selected = Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim() === name);
      assert.ok(selected,name);
      $('ubiChoice').value = selected.value;
      $('ubiChoice').dispatchEvent(new win.Event('change'));
      $('btnImportUbi').click();
      assert.equal($('ubiPicker').hidden,true,ui.status().text);
      assert.equal(win.document.querySelector('.tab.active').dataset.tab,'variables');
      assert.equal($('blockName').value,name);
    };
    const save = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const first = library.blocks.find(block=>block.format==='legacy');
    const second = library.blocks.find(block=>block.format==='professional');
    const order = [first,second,...library.blocks.filter(block=>block!==first && block!==second)];
    const records = new Map();
    search('несуществующий блок');
    assert.equal($('btnImportUbi').disabled,true);
    search('');
    assert.ok(Array.from($('ubiChoice').options).some(option=>option.textContent.trim().startsWith('Начало · Папка')));
    $('btnExportFullUbl').click();
    assert.deepEqual(Buffer.from(await ui.readBytes(ui.downloads.at(-1))),bytes);
    for (const block of order) {
      if ($('ubiPicker').hidden) $('btnReopenUbl').click();
      search(block.name.toLocaleUpperCase());
      const options = Array.from($('ubiChoice').options);
      assert.ok(options.some(option=>option.textContent.trim().startsWith('Начало ·')));
      assert.ok(options.some(option=>option.textContent.trim().startsWith('Конец ·')));
      choose(block.name);
      assert.match($('ubiChoiceFormat').textContent,block.format==='legacy'? /Basic/:/Professional/);
      const project = await save();
      const archive = project.package.reverseImport;
      const scoped = reader.parse(win.ino2ubiReverseProject.decode(archive.original));
      assert.equal(scoped.format,block.format);
      assert.ok(scoped.blocks.some(item=>item.sixxId===block.sixxId));
      const active = leaves(project.package.blocks).find(node=>node.name===block.name);
      assert.ok(active);
      const variables = active.workspace.state.variables;
      assert.deepEqual(Array.from($('varBody').querySelectorAll('[data-type="variable"]'),row=>row.dataset.key).sort(),
        Object.keys(variables).sort());
      const output = ui.generate();
      assert.ok(output,ui.status().text);
      assert.match(output.name,/\.ubi$/);
      const exported = reader.parse(await ui.readBytes(output));
      assert.equal(exported.diagnostics.filter(issue=>issue.severity==='error').length,0);
      assert.deepEqual(Array.from(exported.blocks,item=>item.sixxId),Array.from(scoped.blocks,item=>item.sixxId));
      const attachments = graph => Array.from(graph.nodes.filter(node=>node.type==='ByteArray'),node=>[node.id,node.text]);
      assert.deepEqual(attachments(exported.graph),attachments(scoped.graph));
      assert.equal(exported.dependencies.length,scoped.dependencies.length);
      records.set(block.name,{source:active.workspace.source, variables});
      if (block === first) {
        const draft = active.workspace.source + '\n// navigation draft';
        ui.code = draft;
        $('codeInput').dispatchEvent(new win.Event('input',{bubbles:true}));
        records.get(block.name).source = draft;
      }
      console.log('PASS',block.format,block.name,Object.keys(variables).length,'variables',archive.files.length,'attachments');
    }
    $('btnReopenUbl').click();
    search(first.name);
    choose(first.name);
    const reopened = await save();
    const workspace = leaves(reopened.package.blocks).find(node=>node.name===first.name).workspace;
    assert.equal(workspace.source,records.get(first.name).source);
    assert.deepEqual(workspace.state.variables,records.get(first.name).variables);
    assert.equal(reads,1);
    assert.deepEqual(fs.readFileSync(sample),bytes);
    const mqttPath = path.join(root, 'examples/stage18.8/Stage188_MQTT.ubl');
    const mqtt = reader.parse(fs.readFileSync(mqttPath));
    const reverse = win.ino2ubiReverseProject;
    const writer = win.ino2ubiNativePackage;
    const linked = reverse.choices(mqtt).find(choice=>choice.individual && choice.keys.length>1);
    assert.ok(linked);
    const scoped = reverse.select(mqtt,linked);
    const dependent = reverse.project(scoped.result,scoped.option,{filename:'MQTT.ubl',core:'3.1.2'}).package;
    assert.ok(dependent.reverseImport.links.length);
    assert.equal(writer.build(dependent).extension,'ubl');
    assert.throws(()=>writer.build(dependent,undefined,scoped.option.activeId),/Связанные блоки/);
    console.log('PASS linked Basic selection retains dependencies and blocks unsafe single UBI export');
    console.log('PASS search, nested tree, all seven blocks, reopening from retained catalogue without loading again');
  } finally { ui.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
