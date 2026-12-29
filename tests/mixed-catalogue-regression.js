'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');
const { normalizeIndependentIds } = require('./lib/native-graph');

const plain = value => JSON.parse(JSON.stringify(value));
const types = node => node.getAttribute('sixx.type');
const field = (node, name) => Array.from(node.children).find(child => child.getAttribute('sixx.name') === name);
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const body = (reader, bytes) => Array.from(reader.parse(bytes).graph.nodes.filter(node => node.type === 'ByteArray'),
  node => [node.id, node.text]);

function synthetic(win, withBasicIdentity = true) {
  const reader = win.ino2ubiReverseParser;
  const fixture = reader.parse(fs.readFileSync(path.join(root, 'examples', 'stage14_final_visibility.ubi')));
  const doc = new win.DOMParser().parseFromString(fixture.source.xml, 'application/xml');
  const professional = doc.documentElement;
  function obj(type, name, content, id) {
    const item = doc.createElement('sixx.object');
    item.setAttribute('sixx.type', type);
    if (name) item.setAttribute('sixx.name', name);
    if (id) item.setAttribute('sixx.id', id);
    if (typeof content === 'string') item.textContent = content;
    else if (content) item.append(...content);
    return item;
  }
  function basic(name, broken = false) {
    const suffix = broken ? 'bad' : 'basic';
    return obj('BlocksLibraryElement', null, [obj('CodeUserBlock', 'typeClass', [
      obj('String', 'name', name), obj('String', 'label', name),
      ...(!broken && withBasicIdentity ? [obj('String', 'id', '54877079-7b29-4d3b-a22e-137229acd801')] : []),
      obj('False', 'hasEnableInput'), obj('False', 'notCanManyUse'),
      obj('CodeUserBlockDeclareCodePart', 'declareCodePart', [broken ? obj('Text', 'code') : obj('OrderedCollection', 'code', [
        obj('CodeUserBlockDeclareSingleLineCommentBlock', null, [obj('String', 'text', ' original note')])
      ])]),
      obj('CodeUserBlockSetupCodePart', 'setupCodePart', [obj('String', 'code', '')]),
      obj('CodeUserBlockLoopCodePart', 'loopCodePart', [obj('String', 'code', 'delay(1);')]),
      obj('CodeUserBlockFunctuinCodePart', 'functionCodePart', [obj('OrderedCollection', 'code')])
    ], suffix + '-block')], suffix + '-wrapper');
  }
  const main = field(professional, 'mainBlock');
  const library = field(main, 'blockInstancesLibrary');
  const instances = field(library, 'items');
  const folder = (name, contents) => obj('UserCodeMultiBlockLibraryesBlockInstancesFolder', null, [
    obj('String', 'name', name), obj('OrderedCollection', 'items', contents)
  ]);
  const block = Array.from(instances.children).find(child => types(child) === 'UserCodeMultiBlockBlockInstance');
  instances.append(folder('Outer', [folder('Inner', Array.from(instances.children))]));
  const entries = field(field(main, 'commonExtLibsLibrary'), 'items');
  entries.append(obj('UserCodeMultiBlockExtLib', null, [
    obj('SmallInteger', 'id', '12345'),
    obj('CodeUserBlockLibrary', 'content', [obj('VirtualDirectory', 'directory', [
      obj('String', 'name', 'Demo'),
      obj('OrderedCollection', 'contents', [obj('VirtualFile', null, [
        obj('String', 'name', 'Demo.h'), obj('ByteArray', 'contents', '0011A5FF', 'attachment')
      ])])
    ])])
  ]));
  field(block, 'extLibsIDs').append(obj('SmallInteger', null, '12345'));
  const folderRoot = obj('BlocksLibraryGroup', null, [
    obj('UserBlockFolderDescriptor', 'typeClass', [obj('String', 'name', 'Mixed sample')]),
    obj('OrderedCollection', 'elements', [basic('Broken', true), professional, basic('Basic sample')])
  ], 'folder-root');
  doc.append(folderRoot);
  return Buffer.from(new win.XMLSerializer().serializeToString(doc));
}

async function uiTest() {
  const ui = await openApp();
  try {
    const raw = synthetic(ui.win);
    const reader = ui.win.ino2ubiReverseParser;
    const reverse = ui.win.ino2ubiReverseProject;
    const parsed = reader.parse(raw);
    assert.equal(parsed.format, 'mixed');
    assert.equal(parsed.diagnostics.filter(issue => issue.severity === 'error').length, 1);
    const input = ui.$('fileUbi');
    Object.defineProperty(input, 'files', { value: [{ name: 'mixed.ubl',
      arrayBuffer: async () => Uint8Array.from(raw).buffer }] });
    input.dispatchEvent(new ui.win.Event('change'));
    for (let i = 0; i < 100 && ui.$('ubiPicker').hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(ui.$('ubiPicker').hidden, false, ui.status().text);
    const picker = ui.$('ubiChoice');
    const titles = Array.from(picker.options, option => option.textContent.trim());
    assert.match(titles[0], /^Начало · Папка .*блоков:/);
    assert.match(titles.at(-1), /^Конец · Папка/);
    assert.ok(titles.findIndex(title => title.includes('Outer')) < titles.findIndex(title => title.includes('Inner')));
    assert.ok(titles.findIndex(title => title === 'Broken') < titles.findIndex(title => title === 'Basic sample'));
    function choose(name) {
      picker.value = Array.from(picker.options).find(option => !option.disabled && option.textContent.includes(name)).value;
      ui.$('btnImportUbi').click();
    }
    choose('Broken');
    assert.equal(ui.$('ubiPicker').hidden, false);
    assert.equal(ui.$('ubiPickerDetails').open, false);
    assert.match(ui.$('ubiPickerMessages').textContent, /OrderedCollection/);
    assert.doesNotMatch(ui.status().text, /OrderedCollection|typeClass/);
    choose('Basic sample');
    assert.equal(ui.$('ubiPicker').hidden, true, ui.status().text);
    assert.equal(ui.$('ubiImportInfo').open, false);
    const code = ui.$('codeInput').value;
    assert.match(code, /\/\/ original note/);
    ui.code = code.replace('original note', 'edited note').replace('delay(1);', 'delay(2);');
    ui.parse();
    const output = ui.generate();
    assert.ok(output, ui.status().text);
    assert.match(output.name, /\.ubi$/);
    const basic = reader.parse(await ui.readBytes(output));
    assert.equal(basic.blocks[0].sixxId, 'basic-block');
    const originalBasic = reverse.select(parsed, reverse.choices(parsed).find(choice => choice.title === 'Basic sample')).result;
    const expected = plain(originalBasic.graph.nodes);
    const comment = expected.find(node => node.name === 'text' && node.text === ' original note');
    const loop = expected.find(node => node.name === 'code' && node.text === 'delay(1);');
    assert.ok(comment && loop);
    comment.text = ' edited note';
    loop.text = 'delay(2);';
    assert.deepEqual(normalizeIndependentIds(originalBasic, basic), expected);
    assert.equal(basic.blocks[0].code.declarations[0].text, '// edited note');
    assert.match(basic.blocks[0].code.loop.text, /delay\(2\)/);
    assert.equal(ui.$('ubiImportInfo').open, false);
    const saved = await ui.readBytes(ui.saveProject());
    const projectInput = ui.$('fileIno');
    Object.defineProperty(projectInput, 'files', { value: [{ name: 'mixed-basic.i2u.json',
      arrayBuffer: async () => Uint8Array.from(saved).buffer }] });
    projectInput.dispatchEvent(new ui.win.Event('change'));
    for (let i = 0; i < 100 && !ui.status().text.includes('Открыт пакет'); i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    assert.match(ui.status().text, /Открыт пакет/);
    assert.equal(ui.$('ubiImportInfo').open, false);
    assert.match(ui.$('codeInput').value, /edited note/);
    assert.equal(reader.parse(await ui.readBytes(ui.generate())).blocks[0].sixxId, 'basic-block');

    const scoped = reverse.choices(parsed).find(choice => choice.scopeRoot.shared);
    assert.ok(scoped);
    const draft = reverse.project(parsed, scoped, { filename: 'mixed.ubl', core: '2.0.17' }).package;
    assert.equal(draft.blocks[0].name, 'Outer');
    assert.equal(draft.blocks[0].blocks[0].name, 'Inner');
    assert.equal(draft.reverseImport.files.length, 1);
    const writer = ui.win.ino2ubiNativePackage;
    const written = writer.build(plain(draft));
    assert.equal(written.extension, 'ubi');
    assert.deepEqual(body(reader, written.bytes), [['attachment', '0011A5FF']]);
    const incomplete = reader.parse(synthetic(ui.win, false));
    const selected = reverse.select(incomplete, reverse.choices(incomplete).find(choice => choice.title === 'Basic sample'));
    const unidentified = reverse.project(selected.result, selected.option, { filename: 'unidentified.ubl', core: '2.0.17' }).package;
    assert.deepEqual(Buffer.from(writer.build(plain(unidentified)).bytes), Buffer.from(selected.result.source.bytes));
    assert.throws(() => writer.independentExport(writer.build(plain(unidentified)),
      writer.newExportIdentity(selected.result), true), /Логический идентификатор одного из блоков не подтверждён/);
    console.log('PASS mixed catalogue UI, isolated Basic edit, nested Professional folders and external attachment');
  } finally { ui.close(); }
}

function reference(filename) {
  const win = loadProduction();
  try {
    win.TextDecoder = TextDecoder;
    const { ino2ubiReverseParser: reader, ino2ubiReverseProject: reverse, ino2ubiNativePackage: writer,
      ino2ubiPlatformDetection: platform } = win;
    const original = fs.readFileSync(filename);
    const source = reader.parse(original);
    assert.deepEqual(plain(source.diagnostics), []);
    const options = reverse.choices(source);
    const names = path.basename(filename);
    const targets = names === '9,7,1.ubl' ? [
      options.find(choice => /^01\.RTC/.test(choice.title)),
      options.find(choice => choice.title.startsWith('Группа «MQTT»')),
      options.find(choice => source.blocks.find(block => block.key === choice.activeId)?.code.declarations
        ?.some(part => part.type === 'CodeUserBlockDeclareSingleLineCommentBlock'))
    ] : source.format === 'mixed' ? [
      options.find(choice => choice.scopeRoot?.shared?.externalLibraries.length),
      options.find(choice => choice.title.startsWith('Группа «MQTT»'))
    ] : [options[0]];
    for (const choice of targets) {
      assert.ok(choice);
      const selected = reverse.select(source, choice);
      const profile = platform.fromUbi(selected.result, selected.option).profile;
      const workspace = reverse.project(selected.result, selected.option, { filename: names, core: profile?.core || '2.0.17' }).package;
      assert.ok(workspace);
      const exportFile = writer.build(plain(workspace));
      const checked = reader.parse(exportFile.bytes);
      assert.deepEqual(plain(checked.diagnostics), []);
      assert.deepEqual(plain(checked.blocks.map(block => block.sixxId)), plain(selected.result.blocks.map(block => block.sixxId)));
      assert.deepEqual(body(reader, exportFile.bytes), body(reader, selected.result.source.bytes));
      assert.equal(checked.relatedDefinitions.length, selected.result.relatedDefinitions.length);
      assert.equal(checked.dependencies.length, selected.result.dependencies.length);
      assert.equal(checked.blocks.length, leaves(workspace.blocks).length);
      if (choice.scopeRoot?.shared?.externalLibraries.length) assert.equal(workspace.reverseImport.files.length, 30);
      if (source.format === 'mixed' && workspace.reverseImport.files.length === 78) assert.equal(exportFile.extension, 'ubl');
      console.log('PASS', names, exportFile.extension, checked.blocks.length, 'blocks,', workspace.reverseImport.files.length, 'attachments');
    }
    assert.deepEqual(fs.readFileSync(filename), original);
  } finally { win.close(); }
}

Promise.resolve().then(() => process.argv[2] ? reference(process.argv[2]) : uiTest())
  .catch(error => { console.error(error); process.exitCode = 1; });
