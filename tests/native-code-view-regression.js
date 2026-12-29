'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');

function fixture(win, editable = false) {
  const source = fs.readFileSync(path.join(root, 'examples/stage11/stage11_package.ubi'));
  const xml = win.ino2ubiReverseParser.parse(source).source.xml;
  const doc = new win.DOMParser().parseFromString(xml, 'application/xml');
  if (editable) for (const element of doc.getElementsByTagName('sixx.object')) {
    if (element.getAttribute('sixx.name') === 'isReadOnly') element.setAttribute('sixx.type', 'False');
  }
  const assembly = doc.documentElement;
  function node(type, name, value) {
    const element = doc.createElement('sixx.object');
    element.setAttribute('sixx.type', type);
    if (name) element.setAttribute('sixx.name', name);
    if (value !== undefined) element.textContent = value;
    return element;
  }
  const named = (element, name) => Array.from(element.children).find(child => child.getAttribute('sixx.name') === name);
  const main = named(assembly, 'mainBlock');
  const instances = named(named(main, 'blockInstancesLibrary'), 'items');
  const [counter, lamp] = instances.children;
  for (const name of ['Outer', 'Inner']) {
    const folder = node('UserCodeMultiBlockLibraryesBlockInstancesFolder');
    folder.append(node('String', 'name', name), node('OrderedCollection', 'items'));
    lamp.parentElement.insertBefore(folder, lamp);
    named(folder, 'items').append(lamp);
  }
  const data = named(counter, 'codeData');
  const functionItems = named(named(named(data, 'functionSection'), 'codePart'), 'items');
  const originalText = '\t// const in a comment · кириллица <>&\r\nint nativeFunction() { return 23; }  \n';
  const fragment = node('UserCodeMultiBlockCodePartsInstance');
  const code = node('OrderedCollection', 'codeText');
  const text = node('UserCodeMultiBlockEditorCodeObject');
  text.append(node('String', 'value', originalText), node('Symbol', 'type', 'plainText'));
  code.append(text);
  fragment.append(code, node('Symbol', 'conditionType', 'none'), node('String', 'codeName', 'Native function'),
    node('Symbol', 'section', 'function'), node('Symbol', 'position', 'start'));
  functionItems.append(fragment);
  const loop = named(data, 'loopSection');
  const insert = named(named(loop, 'inseptPart'), 'items');
  const array = node('UserCodeMultiBlockArrayParametr');
  array.setAttribute('sixx.id', 'copy-array');
  array.append(node('String', 'name', 'Данные & размер'), node('Symbol', 'conditionType', 'none'),
    node('OrderedCollection', 'usedFilters'));
  named(named(counter, 'instanceParametrsLibrary'), 'items').append(array);
  for (const selector of ['name', 'size', 'type']) {
    const tag = node('UserCodeMultiBlockUseInCodeArrayParametrTag', 'value');
    const target = doc.createElement('sixx.object');
    target.setAttribute('sixx.name', 'object');
    target.setAttribute('sixx.idref', 'copy-array');
    tag.append(target, node('Symbol', 'type', selector));
    const token = node('UserCodeMultiBlockEditorCodeObject');
    token.append(tag, node('Symbol', 'type', 'codeTag'));
    named(insert.firstElementChild, 'codeText').append(token);
  }
  const repeat = doc.createElement('sixx.object');
  repeat.setAttribute('sixx.idref', insert.firstElementChild.getAttribute('sixx.id'));
  // Repeating within the same native list tests order without changing positional metadata.
  insert.append(repeat);
  const group = node('BlocksLibraryGroup');
  const descriptor = node('UserBlockFolderDescriptor', 'typeClass');
  descriptor.append(node('String', 'name', 'Native view'));
  const elements = node('OrderedCollection', 'elements');
  doc.replaceChild(group, assembly);
  elements.append(assembly);
  group.append(descriptor, elements);
  return { originalText, bytes: win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(doc).replace(/\r/g, '&#13;')) };
}

(async () => {
  const ui = await openApp();
  try {
    const { win, $ } = ui;
    const pane = $('nativeCodeView');
    const source = $('codeInput');
    const switcher = $('importCodeView');
    const copyIno = $('btnCopyReconstructedCode');
    const copyNative = $('btnCopyNativeCode');
    let copied;
    const clipboard = value => Object.defineProperty(win.navigator, 'clipboard', { value, configurable:true });
    const mockClipboard = { writeText:async text=>{ copied=text; } };
    const change = mode => {
      switcher.value = mode;
      switcher.dispatchEvent(new win.Event('change', { bubbles:true }));
    };
    const save = async () => JSON.parse(await ui.readText(ui.saveProject()));
    const output = async () => {
      const download = ui.generate();
      assert.ok(download, ui.status().text);
      return Buffer.from(await ui.readBytes(download));
    };
    const paneGroup = (scope, section) => pane.querySelector(`[data-scope="${scope}"][data-section="${section}"]`);

    ui.code = 'void setup() {}\nvoid loop() {}';
    ui.parse();
    assert.equal($('importCodeViewTools').hidden, true);
    assert.equal($('editorFrame').hidden, false);
    assert.equal(pane.hidden, true);

    const { bytes, originalText } = fixture(win);
    const result = win.ino2ubiReverseParser.parse(bytes);
    assert.equal(result.blocks.length, 2);
    assert.ok(result.diagnostics.length > 0 &&
      result.diagnostics.every(issue=>win.ino2ubiNativePackage.nativeWarning(result, issue)));
    async function importFile(name, data) {
      const input = $('fileUbi');
      Object.defineProperty(input, 'files', { value:[{name,arrayBuffer:async()=>Uint8Array.from(data).buffer}], configurable:true });
      input.dispatchEvent(new win.Event('change'));
      for (let i=0; i<200 && $('ubiPicker').hidden && ui.status().text.startsWith('Чтение UBI'); i++)
        await new Promise(resolve=>setTimeout(resolve,10));
      if (!$('ubiPicker').hidden) $('btnImportUbi').click();
      assert.equal(ui.status().error,false,ui.status().text);
    }
    await importFile('native-view.ubl',bytes);
    assert.equal($('importCodeViewTools').hidden,false);
    assert.equal(switcher.value,'generation');
    assert.equal($('generationCodeView').hidden,false);
    change('reconstruction');
    assert.equal(source.hidden,false);
    const originalWorkspace = source.value;
    assert.doesNotMatch(originalWorkspace,/const int packageBias/);
    const before = await save();
    const beforeExport = await output();
    assert.deepEqual(beforeExport,Buffer.from(bytes));
    clipboard(mockClipboard);
    assert.equal(copyIno.hidden,false);
    assert.equal(copyNative.hidden,true);
    copyIno.click();
    assert.equal(copied,originalWorkspace);
    await new Promise(setImmediate);
    assert.match(originalWorkspace, /INO2UBI_RECONSTRUCTION_INCOMPLETE/);
    assert.match($('codeCopyStatus').textContent, /Скопирован неполный INO/);
    change('native');
    assert.equal(copyIno.hidden,true);
    assert.equal(copyNative.hidden,false);
    assert.equal($('editorFrame').hidden,true);
    assert.equal(pane.hidden,false);
    assert.equal(pane.hasAttribute('contenteditable'),false);
    assert.equal(pane.querySelector('[contenteditable],textarea,input'),null);
    assert.equal(source.value,originalWorkspace);
    assert.ok(paneGroup('package','declare').textContent.includes('packageBias'));
    assert.ok(paneGroup('common','declare').textContent.includes('#include'));
    assert.ok(paneGroup('instance','setup').textContent.includes('probeCounter'));
    const functions = paneGroup('instance','function');
    assert.equal(functions.querySelector('code').textContent,originalText);
    assert.match(functions.textContent,/Позиция в параметрах: Начало/);
    assert.equal(functions.querySelector('.native-code-comment').textContent,'// const in a comment · кириллица <>&');
    assert.equal(functions.querySelector('.native-code-keyword').textContent,'int');
    const loop = paneGroup('instance','loop');
    assert.equal(loop.querySelectorAll('pre').length,3);
    assert.match(loop.textContent,/Bias step.*Вставка.*Если истинно.*Extra pulse.*Bias step.*Вставка.*Конец/s);
    assert.ok(loop.querySelector('.native-code-tag'));
    const expectedNative = Array.from(pane.querySelectorAll('pre code'), code=>code.textContent).filter(Boolean)
      .reduce((text, fragment)=>text + (text && !/[\r\n]$/.test(text) && !/^[\r\n]/.test(fragment) ? '\n' : '') + fragment, '');
    copyNative.click();
    assert.equal(copied,expectedNative);
    assert.ok(copied.includes(originalText));
    assert.doesNotMatch(copied,/Копировать|Индивидуальная область блока|Bias step/);
    for (const selector of ['name','size','type']) {
      const tag = '⟦Данные & размер · ' + selector + '⟧';
      assert.equal(copied.split(tag).length - 1,2);
    }
    await new Promise(setImmediate);
    assert.equal($('codeCopyStatus').textContent,'Нативный код скопирован.');
    loop.querySelector('button').click();
    assert.equal(copied,loop.querySelector('code').textContent);
    assert.match(copied,/⟦Данные & размер · size⟧/);
    functions.querySelector('button').click();
    assert.equal(copied,originalText);
    clipboard(undefined);
    functions.querySelector('button').click();
    assert.equal(win.getSelection().toString(),originalText);
    copyNative.click();
    assert.equal($('codeCopyFallback').hidden,false);
    assert.equal(win.getSelection().toString(),expectedNative);
    assert.match($('codeCopyStatus').textContent,/Текст выделен/);
    assert.deepEqual(await save(),before);
    assert.deepEqual(await output(),beforeExport);
    $('editPackageGeneration').click();
    assert.ok(paneGroup('common','declare').textContent.includes('packageBias'));
    assert.equal(paneGroup('instance','loop'),null);
    assert.equal($('codeCopyFallback').hidden,true);
    clipboard(mockClipboard);
    copyNative.click();
    assert.match(copied,/packageBias⟦UUID пакета⟧/);
    assert.doesNotMatch(copied,/probeCounter/);
    $('packageGenerationContext').querySelector('button').click();
    assert.ok(paneGroup('instance','loop'));

    const lampName = result.blocks[1].name;
    const lamp = Array.from($('packageTree').querySelectorAll('ul ul button'))
      .find(button => button.getAttribute('aria-label') === 'Открыть блок ' + lampName);
    assert.ok(lamp, $('packageTree').textContent);
    lamp.click();
    assert.equal(switcher.value,'native');
    assert.equal(paneGroup('instance','function'),null);
    assert.ok(pane.textContent.includes('packageBias'));
    assert.notEqual(source.value,originalWorkspace);
    change('reconstruction');
    assert.equal($('editorFrame').hidden,false);
    assert.equal(pane.hidden,true);
    const onLamp = await save();
    change('native');
    const saved = await save();
    assert.deepEqual(saved,onLamp);
    $('btnClear').click();
    assert.equal($('importCodeViewTools').hidden,true);
    $('status').textContent = '';
    await ui.openProjectFile('native-view.i2u.json',JSON.stringify(saved));
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal(switcher.value,'generation');
    assert.equal($('generationCodeView').hidden,false);
    change('native');
    assert.equal(paneGroup('instance','function'),null);
    assert.deepEqual(await output(),beforeExport);

    const basic = Buffer.from('<sixx.object sixx.type="BlocksLibraryElement"><sixx.object sixx.type="CodeUserBlock" sixx.name="typeClass">' +
      '<sixx.object sixx.type="String" sixx.name="name">Basic</sixx.object>' +
      '<sixx.object sixx.type="String" sixx.name="label">Basic</sixx.object>' +
      '<sixx.object sixx.type="CodeUserBlockDeclareCodePart" sixx.name="declareCodePart"><sixx.object sixx.type="OrderedCollection" sixx.name="code"/></sixx.object>' +
      '<sixx.object sixx.type="CodeUserBlockSetupCodePart" sixx.name="setupCodePart"><sixx.object sixx.type="String" sixx.name="code">  delay(4);</sixx.object></sixx.object>' +
      '<sixx.object sixx.type="CodeUserBlockLoopCodePart" sixx.name="loopCodePart"><sixx.object sixx.type="String" sixx.name="code">delay(6);</sixx.object></sixx.object>' +
      '<sixx.object sixx.type="CodeUserBlockFunctuinCodePart" sixx.name="functionCodePart"><sixx.object sixx.type="OrderedCollection" sixx.name="code"/></sixx.object>' +
      '</sixx.object></sixx.object>');
    await importFile('basic.ubi',basic);
    assert.equal(switcher.value,'reconstruction');
    copyIno.click();
    const reconstructed = copied;
    assert.equal(reconstructed,source.value);
    clipboard(undefined);
    copyIno.click();
    assert.equal(source.selectionStart,0);
    assert.equal(source.selectionEnd,reconstructed.length);
    clipboard(mockClipboard);
    change('native');
    assert.equal(paneGroup('instance','setup').querySelector('code').textContent,'  delay(4);');
    assert.equal(paneGroup('instance','loop').querySelector('code').textContent,'delay(6);');
    copyNative.click();
    assert.equal(copied,'  delay(4);\ndelay(6);');
    $('btnDownloadUbiSource').click();
    assert.deepEqual(Buffer.from(await ui.readBytes(ui.downloads.at(-1))),basic);
    $('btnClear').click();
    ui.code = reconstructed;
    source.dispatchEvent(new win.Event('input', { bubbles:true }));
    ui.parse();
    assert.equal(ui.status().error,false,ui.status().text);
    const reexport = win.ino2ubiReverseParser.parse(await output());
    assert.equal(reexport.diagnostics.length,0);
    const code = reexport.blocks[0].code.fragments.map(fragment=>fragment.text).join('\n');
    assert.match(code,/delay\(4\);/);
    assert.match(code,/delay\(6\);/);
    console.log('PASS exact INO copy and reconversion, full and fragment native copy with SIXX tags, clipboard fallback, nested blocks, JSON and byte-identical UBL');

    const editable = fixture(win, true).bytes;
    await importFile('editable.ubl', editable);
    const savedNative = await save();
    const writer = win.ino2ubiNativePackage;
    const reader = win.ino2ubiReverseParser;
    const originalNative = reader.parse(editable);
    const [counter, other] = originalNative.blocks;
    const setup = counter.code.fragments.find(fragment => fragment.hostSection === 'setup');
    assert.ok(setup.tokens.some(token => token.tag?.kind === 'instance-uuid'));
    const target = { blockId: counter.sixxId, fragmentId: setup.sixxId, tokenIndex: 0 };
    const text = setup.tokens[0].text + '\t// Нативная правка\r\n';
    const edited = writer.editNativeFragment(savedNative.package, target, text);
    assert.equal(edited.reverseImport.original,savedNative.package.reverseImport.original);
    assert.equal(savedNative.package.reverseImport.nativeFragmentEdits,undefined);
    assert.deepEqual(JSON.parse(JSON.stringify(edited.blocks)),savedNative.package.blocks);
    assert.deepEqual(Buffer.from(writer.build(savedNative.package).bytes),Buffer.from(editable));
    const newNative = reader.parse(writer.build(edited).bytes);
    const oldNodes = originalNative.graph.nodes;
    const changed = Array.from(newNative.graph.nodes).filter((node,index) =>
      JSON.stringify(node) !== JSON.stringify(oldNodes[index]));
    assert.equal(newNative.graph.nodes.length,oldNodes.length);
    assert.equal(changed.length,1);
    assert.equal(changed[0].parent,setup.tokens[0].key);
    assert.equal(changed[0].name,'value');
    assert.equal(changed[0].text,text);
    assert.equal(JSON.stringify(newNative.blocks[1]),JSON.stringify(other));
    assert.throws(()=>writer.editNativeFragment(savedNative.package,{...target,blockId:other.sixxId},text),/неоднозначно/);
    assert.throws(()=>writer.editNativeFragment(savedNative.package,{...target,
      tokenIndex:setup.tokens.findIndex(token=>token.kind==='tag')},text),/текстовый элемент/);
    assert.throws(()=>writer.editNativeFragment(savedNative.package,target,'/*'),/контекст нативного тега/);
    const repeated = counter.code.fragments.find(fragment => fragment.additionalPlacements?.length);
    assert.throws(()=>writer.editNativeFragment(savedNative.package,{...target,fragmentId:repeated.sixxId},text),/неоднозначно/);
    const tampered = JSON.parse(JSON.stringify(edited));
    tampered.reverseImport.nativeFragmentEdits[0].before = 'other text';
    assert.throws(()=>writer.build(tampered),/Исходный текст/);
    const duplicate = JSON.parse(JSON.stringify(edited));
    duplicate.reverseImport.nativeFragmentEdits.push(duplicate.reverseImport.nativeFragmentEdits[0]);
    assert.throws(()=>writer.build(duplicate),/несколько раз/);
    const invalidXml = JSON.parse(JSON.stringify(edited));
    invalidXml.reverseImport.nativeFragmentEdits[0].text = '\u0000';
    assert.throws(()=>writer.build(invalidXml),/недопустимый в XML/);
    const corrupted = new win.DOMParser().parseFromString(originalNative.source.xml,'application/xml');
    const link = Array.from(corrupted.getElementsByTagName('sixx.object')).find(node => node.hasAttribute('sixx.idref'));
    link.setAttribute('sixx.idref','missing-on-purpose');
    const broken = JSON.parse(JSON.stringify(edited));
    broken.reverseImport.original = Buffer.from(win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(corrupted))).toString('base64');
    assert.throws(()=>writer.build(broken),/проверенный исходный каталог/);

    $('status').textContent='';
    await ui.openProjectFile('edited-native.i2u.json',JSON.stringify({...savedNative,package:edited}));
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal(source.readOnly,true);
    change('native');
    assert.match(paneGroup('instance','setup').textContent,/Нативная правка/);
    const reopened = await save();
    assert.deepEqual(reopened.package.reverseImport.nativeFragmentEdits,JSON.parse(JSON.stringify(edited.reverseImport.nativeFragmentEdits)));
    const publication=writer.independentExport(writer.build(edited),reopened.package.exportIdentity,true).output.bytes;
    assert.deepEqual(await output(),Buffer.from(publication));
    assert.deepEqual(await output(),Buffer.from(publication));
    $('status').textContent='';
    await ui.openProjectFile('tampered-native.i2u.json',JSON.stringify({...savedNative,package:tampered}));
    assert.equal(ui.status().error,true);
    assert.match(ui.status().text,/Исходный текст/);
    assert.match(paneGroup('instance','setup').textContent,/Нативная правка/);
    const restored = writer.restoreNativeFragment(reopened.package,target);
    assert.equal(restored.reverseImport.nativeFragmentEdits,undefined);
    assert.deepEqual(Buffer.from(writer.build(restored).bytes),Buffer.from(editable));
    console.log('PASS targeted native save, UUID and SIXX references, JSON, original restoration, UBL isolation and rejection of unsafe edits');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
