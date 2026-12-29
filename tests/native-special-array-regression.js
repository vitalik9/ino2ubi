'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');

const reference = process.argv[2] && fs.readFileSync(process.argv[2]);
const prefix = 'UserCodeMultiBlock';
const arrayType = prefix + 'ArrayParametr';
const tagType = prefix + 'UseInCodeArrayParametrTag';
const all = doc => Array.from(doc.getElementsByTagName('sixx.object'));
const attr = (node, name) => node.getAttribute('sixx.' + name);
const leaves = list => list.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);

function fixture(win) {
  const reader = win.ino2ubiReverseParser;
  const base = reader.parse(fs.readFileSync(path.join(root, 'examples/stage17/MatrixIsolation.ubi')));
  const doc = new win.DOMParser().parseFromString(base.source.xml, 'application/xml');
  function object(type, fields = {}, text) {
    const el = doc.createElement('sixx.object');
    for (const [key, val] of Object.entries(type ? { type, ...fields } : fields)) el.setAttribute('sixx.' + key, val);
    if (text !== undefined) el.textContent = text;
    return el;
  }
  const named = (type, name, text) => object(type, {name}, text);
  const library = all(doc).find(el => attr(el, 'name') === 'instanceParametrsLibrary');
  const list = Array.from(library.children).find(el => attr(el, 'name') === 'items');
  const array = object(arrayType, {id:'test-array'});
  const filter = object('IntegerDataType class', {env:'Arduino',id:'integer-filter'});
  const usedFilters = named('OrderedCollection', 'usedFilters');
  usedFilters.append(filter);
  const condition = object(prefix + 'Condition', {id:'sample-condition'});
  condition.append(named('String', 'name', 'Display enabled'), named('OrderedCollection', 'conditionParts'));
  const conditions = all(doc).find(el => attr(el, 'name') === 'instanceConditionsLibrary');
  Array.from(conditions.children).find(el => attr(el, 'name') === 'items').append(condition);
  const property = named('SmallInteger', 'vendorField', '42');
  const extension = doc.createElement('vendor-extension');
  extension.textContent = 'native contents';
  array.append(named('SmallInteger', 'id', '101010101'), named('String', 'name', 'Массив теста'),
    named('String', 'description', 'Выбранный массив'), named('Symbol', 'conditionType', 'true'),
    object(null, {name:'condition',idref:'sample-condition'}), usedFilters, property, extension);
  list.append(array);
  const code = all(doc).find(el => attr(el, 'name') === 'codeText' && attr(el, 'type') === 'OrderedCollection');
  const selector = object('Symbol', {name:'type',id:'size-selector'}, 'size');
  for (const selectorSlot of [selector, object(null,{name:'type',idref:'size-selector'}), named('Symbol','type','name')]) {
    const token = object(prefix + 'EditorCodeObject');
    const tag = named(tagType, 'value');
    tag.append(object(null,{name:'object',idref:'test-array'}), selectorSlot);
    token.append(named('Symbol','type','codeTag'), tag);
    code.append(token);
  }
  return doc;
}

function verify(win, bytes, filename, expectedIds, selectors = ['name','size']) {
  const {ino2ubiReverseParser: reader, ino2ubiReverseProject: reverse, ino2ubiNativePackage: writer} = win;
  const result = reader.parse(bytes);
  assert.ok(result.diagnostics.every(issue => writer.nativeWarning(result, issue)), JSON.stringify(result.diagnostics));
  const arrays = new Map(result.blocks.flatMap(block => Array.from(reverse.specialArrays(result,block.key)))
    .map(array => [array.sixxId,array]));
  assert.deepEqual([...arrays.keys()], expectedIds);
  assert.ok([...arrays.values()].every(array => array.readOnly && array.name && array.elementTypes.length));
  const tags = result.blocks.flatMap(block => Array.from(block.code.fragments))
    .flatMap(fragment => Array.from(fragment.tokens, token => token.tag)).filter(tag => tag?.kind === 'special-array');
  assert.deepEqual([...new Set(tags.map(tag => tag.selector))].sort(), selectors);
  assert.ok(tags.every(tag => arrays.get(tag.target.sixxId)?.name === tag.targetName && tag.selectorNode));
  const choice = reverse.choices(result).find(option => option.keys.length === result.blocks.length);
  const project = reverse.project(result, choice, { filename, core:'2.0.17' }).package;
  assert.equal(project.reverseImport.specialArrayProjection,true);
  assert.equal(project.reverseImport.blockers.length,0);
  const projected = leaves(project.blocks).map(block => block.workspace);
  assert.ok(projected.every(workspace => !Object.keys(workspace.state.variables).some(key => key.startsWith('ubi_special_array_'))));
  const code = projected.flatMap(ws => [ws.source, ...ws.state.codeParts.map(part => part.source)]).join('\n');
  assert.match(code,/ubi_special_array_\d+_name/);
  assert.match(code,/ubi_special_array_\d+_size/);
  if (selectors.includes('type')) assert.match(code,/ubi_special_array_\d+_type/);
  assert.deepEqual(Buffer.from(writer.build(project).bytes), Buffer.from(bytes));
  const first = leaves(project.blocks)[0];
  const edit = nodes => nodes.map(node => node.blocks ? { ...node, blocks: edit(node.blocks) } : node === first ?
    { ...node, workspace: { ...node.workspace, source: node.workspace.source + '\n// edited' } } : node);
  const changed = { ...project, blocks: edit(project.blocks) };
  assert.throws(() => writer.build(changed), /специальными массивами.*только для чтения/);
  return { result, arrays, project, tags };
}

const win = loadProduction();
let synthetic, editable, catalogue;
try {
  const doc = fixture(win), reader = win.ino2ubiReverseParser;
  const serialize = xml => win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(xml));
  synthetic = Buffer.from(serialize(doc));
  const { arrays, tags, result } = verify(win, synthetic, 'array.ubi', ['test-array']);
  const array = arrays.get('test-array');
  assert.equal(array.conditionName,'Display enabled');
  assert.equal(array.conditionType,'true');
  assert.equal(array.condition.sixxId,'sample-condition');
  assert.equal(array.filters[0].sixxId,'integer-filter');
  assert.equal(array.nativeProperties.find(property => property.name === 'vendorField').value,'42');
  assert.equal(tags[0].selectorNode.key,tags[1].selectorNode.key);
  assert.match(result.source.xml,/<vendor-extension>native contents<\/vendor-extension>/);
  const blockXml = new win.XMLSerializer().serializeToString(doc.documentElement);
  catalogue = Buffer.from('<sixx.object sixx.type="BlocksLibraryGroup" sixx.id="folder">' +
    '<sixx.object sixx.name="typeClass" sixx.type="UserBlockFolderDescriptor"><sixx.object sixx.name="name" sixx.type="String">Arrays</sixx.object></sixx.object>' +
    '<sixx.object sixx.name="elements" sixx.type="OrderedCollection">' + blockXml + '</sixx.object></sixx.object>');
  verify(win, catalogue, 'arrays.ubl', ['test-array']);
  const unlocked = doc.cloneNode(true);
  for (const slot of all(unlocked).filter(el => attr(el,'name') === 'isReadOnly')) slot.setAttribute('sixx.type','False');
  editable = Buffer.from(serialize(unlocked));
  const broken = doc.cloneNode(true);
  all(broken).find(el => attr(el,'idref') === 'test-array').setAttribute('sixx.idref','missing-array');
  assert.ok(reader.parse(serialize(broken)).diagnostics.some(issue => issue.code === 'MISSING_REFERENCE'));
  const wrong = doc.cloneNode(true);
  all(wrong).find(el => attr(el,'id') === 'size-selector').setAttribute('sixx.type','String');
  assert.ok(reader.parse(serialize(wrong)).diagnostics.some(issue => issue.code === 'UNEXPECTED_TYPE'));
  assert.ok(!reader.parse(fs.readFileSync(path.join(root,'examples/stage17/MatrixIsolation.ubi')))
    .blocks.some(block => block.parameters.some(parameter => parameter.kind === 'special-array')));
  console.log('PASS typed tags and shared selector, conditions, filters, unknown properties, strict graph, exact UBI/UBL');
  if (reference) {
    const original = verify(win, reference, 'JeeUI2.ubi', ['200','16145','17061','17971','24015'], ['name','size','type']);
    assert.equal(original.result.blocks.length,21);
    assert.equal(original.project.reverseImport.files.length,12);
    assert.equal(original.tags.length,20);
    assert.deepEqual(Array.from(original.arrays.get('16145').elementTypes),['IntegerDataType']);
    assert.deepEqual(Array.from(original.arrays.get('17971').elementTypes),['UnsignedLongDataType']);
    assert.ok([...original.arrays.values()].every(parameter => !parameter.nativeProperties.length));
    const originalBlock = original.result.blocks.find(block => block.parameters.some(p => p.sixxId === '200'));
    const { project } = original;
    const writer = win.ino2ubiNativePackage;
    const editedProject = { ...project, reverseImport: { ...project.reverseImport,
      specialArrayEdits:[{blockId:originalBlock.sixxId,arrayId:'200',name:'Меню сайта'}] } };
    const exported = reader.parse(writer.build(editedProject).bytes);
    const renamed = exported.blocks.flatMap(b=>b.parameters).find(p=>p.sixxId==='200');
    assert.equal(renamed.name,'Меню сайта');
    assert.equal(renamed.filters[0].sixxId,original.arrays.get('200').filters[0].sixxId);
    assert.equal(renamed.logicalId.value,original.arrays.get('200').logicalId.value);
    assert.equal(exported.blocks.length,21);
    for (const {key} of project.reverseImport.files) {
      // Renaming adds no objects. Verify every original byte array by its same graph slot.
      assert.equal(exported.graph.nodes[key].text,original.result.graph.nodes[key].text);
    }
    console.log('PASS JeeUI2 v4.09: 5 arrays, 20 tag occurrences, 21 variants, 12 attachments, exact UBI');
  }
} finally { win.close(); }

(async () => {
  const ui = await openApp();
  try {
    async function open(bytes) {
      const input = ui.$('fileUbi');
      Object.defineProperty(input, 'files', {value:[{name:'array.ubi',arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
      input.dispatchEvent(new ui.win.Event('change'));
      for (let i = 0; i < 200 && ui.status().text.includes('Чтение UBI/UBL'); i++) await new Promise(resolve=>setTimeout(resolve,10));
      if (!ui.$('ubiPicker').hidden) ui.$('btnImportUbi').click();
      assert.equal(ui.status().error,false,ui.status().text);
    }
    function saveArray(name,filter,binding) {
      ui.$('specialArrayName').value=name;
      if (filter) ui.$('specialArrayFilter').value=filter;
      if (binding) ui.$('specialArrayBinding').value=binding;
      ui.$('specialArrayForm').dispatchEvent(new ui.win.Event('submit',{cancelable:true}));
      assert.equal(ui.status().error,false,ui.status().text);
    }
    await open(synthetic);
    assert.equal(ui.status().error,false,ui.status().text);
    const row = () => ui.$('varBody').querySelector('[data-type="special-array"]');
    assert.equal(row().cells[0].textContent,'Массив теста');
    assert.match(row().textContent,/Integer.*Только чтение/);
    assert.match(row().textContent,/Display enabled/);
    assert.equal(row().querySelector('button'),null);
    assert.equal(ui.$('codeInput').readOnly,true);
    const projectJson = await ui.readText(ui.saveProject());
    assert.equal(JSON.parse(projectJson).package.reverseImport.specialArrayProjection,true);
    ui.$('btnClear').click();
    ui.$('status').textContent='';
    await ui.openProjectFile('array.i2u.json',projectJson);
    assert.equal(row().cells[0].textContent,'Массив теста');
    assert.equal(ui.$('codeInput').readOnly,true);
    const download = ui.generate();
    assert.ok(download,ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(download)),synthetic);
    console.log('PASS read-only UI and JSON roundtrip');
    await open(editable);
    row().querySelector('button').click();
    saveArray('Новое имя');
    ui.$('btnAddSpecialArray').click();
    saveArray('Добавленный массив','String');
    ui.$('btnAddPhysicalPin').click();
    ui.$('physicalPinName').value='Нативный пин';
    ui.$('physicalPinForm').dispatchEvent(new ui.win.Event('submit',{cancelable:true}));
    assert.equal(ui.status().error,false,ui.status().text);
    const json=await ui.readText(ui.saveProject());
    const staged=JSON.parse(json).package;
    const edits=staged.reverseImport.specialArrayEdits;
    assert.equal(edits.length,2);
    assert.equal(edits[0].arrayId,'test-array');
    const writer=ui.win.ino2ubiNativePackage;
    const withEdits = newEdits => ({...staged, reverseImport:{...staged.reverseImport,specialArrayEdits:newEdits}});
    assert.throws(()=>writer.build(withEdits([{...edits[0],filter:'int'}])),/повреждены/i);
    assert.throws(()=>writer.build(withEdits([{...edits[0],arrayId:'missing-array'}])),/неоднозначно/);
    assert.throws(()=>writer.build(withEdits([{...edits[1],filter:'unsupported'}])),/повреждены/i);
    ui.$('btnClear').click();
    ui.$('status').textContent='';
    await ui.openProjectFile('edited-array.i2u.json',json);
    assert.deepEqual(Array.from(ui.$('varBody').querySelectorAll('[data-type="special-array"]'), r=>r.cells[0].textContent),
      ['Новое имя','Добавленный массив']);
    const reader=ui.win.ino2ubiReverseParser;
    const edited=ui.generate(); assert.ok(edited,ui.status().text);
    const reopened=reader.parse(await ui.readBytes(edited));
    const [renamed,added]=reopened.blocks[0].parameters.filter(p=>p.kind==='special-array');
    assert.equal(renamed.sixxId,'test-array'); assert.equal(renamed.condition.sixxId,'sample-condition');
    assert.equal(renamed.filters[0].sixxId,'integer-filter'); assert.match(reopened.source.xml,/vendor-extension/);
    assert.equal(renamed.nativeProperties[0].value,'42'); assert.equal(added.elementTypes[0],'StringDataType');
    assert.ok(reopened.blocks[0].code.fragments.some(f=>f.tokens.some(t=>t.tag?.targetName==='Новое имя')));
    assert.ok(reopened.blocks[0].parameters.some(p=>p.kind==='physical-pin' && p.name==='Нативный пин'));
    console.log('PASS imported array rename and creation, references and JSON roundtrip');

    ui.$('btnClear').click();
    ui.code='int ordinary[2] = {1,2};\nvoid setup(){}\nvoid loop(){use(ino2ubi_array_values_name,ino2ubi_array_values_size,ino2ubi_array_values_type); digitalRead(ino2ubi_pin_input);}';
    ui.parse();
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal(row(),null);
    ui.$('btnAddSpecialArray').click();
    saveArray('Внешние значения','int','ino2ubi_array_values');
    ui.$('btnAddPhysicalPin').click();
    ui.$('physicalPinName').value='Пин';
    ui.$('physicalPinBinding').value='ino2ubi_pin_input';
    ui.$('physicalPinForm').dispatchEvent(new ui.win.Event('submit',{cancelable:true}));
    assert.equal(ui.status().error,false,ui.status().text);
    const freshJson=await ui.readText(ui.saveProject());
    ui.$('btnClear').click();
    ui.$('status').textContent='';
    await ui.openProjectFile('new-array.i2u.json',freshJson);
    const generated=ui.generate(); assert.ok(generated,ui.status().text);
    const output=reader.parse(await ui.readBytes(generated));
    assert.ok(output.diagnostics.every(issue=>ui.win.ino2ubiNativePackage.nativeWarning(output,issue)));
    const resources=output.blocks[0].parameters;
    assert.deepEqual(Array.from(resources,p=>p.kind),['physical-pin','special-array']);
    const tokens=output.blocks[0].code.fragments.flatMap(f=>f.tokens);
    assert.ok(tokens.some(t=>t.text?.includes('ordinary_')));
    assert.deepEqual(Array.from(tokens.filter(t=>t.tag?.kind==='special-array'),t=>t.tag.selector),['name','size','type']);
    assert.ok(tokens.filter(t=>t.tag?.kind==='special-array').every(t=>t.tag.target.key===resources[1].key));
    assert.ok(tokens.some(t=>t.tag?.kind==='physical-pin' && t.tag.target.key===resources[0].key));
    console.log('PASS explicit creation and all three tags, physical pin, ordinary C++ array and JSON');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
