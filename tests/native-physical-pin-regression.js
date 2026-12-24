'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, root } = require('./lib/load');
const { openApp } = require('./lib/ui');
const plain = value => JSON.parse(JSON.stringify(value));
const pin = 'UserCodeMultiBlockPhysicalPinParametr';
const tag = 'UserCodeMultiBlockUseInCodePhysicalPinParametrTag';
function verify(win, bytes, filename) {
  const {ino2ubiReverseParser: reader, ino2ubiReverseProject: reverse, ino2ubiNativePackage: writer} = win;
  const result = reader.parse(bytes);
  assert.ok(result.diagnostics.length);
  assert.ok(result.diagnostics.every(issue => writer.nativeWarning(result, issue)));
  const keys = Array.from(result.blocks, block => block.key);
  assert.equal(writer.recognize(result, keys), 'professional');
  const pins = result.blocks.flatMap(b => reverse.physicalPins(result, b.key));
  assert.ok(pins.length && pins.every(p => p.readOnly && p.name && Array.isArray(p.filters)));
  const tags = result.blocks.flatMap(b => b.code.fragments.flatMap(f => f.tokens.map(t => t.tag))).filter(t => t?.kind === 'physical-pin');
  assert.ok(tags.length);
  for (const t of tags) assert.equal(t.targetName, pins.find(p => p.key === t.target.key)?.name);
  if (pins.some(p => p.name === 'Pin1') && pins.some(p => p.name === 'Pin2')) {
    assert.equal(pins.find(p => p.name === 'Pin1').filters[0].key, pins.find(p => p.name === 'Pin2').filters[0].key);
  }
  for (const choice of reverse.choices(result)) {
    const project = reverse.project(result, choice, {filename, core:'2.0.17'}).package;
    assert.equal(project.reverseImport.blockers.length, 0);
    assert.deepEqual(Buffer.from(writer.build(plain(project)).bytes), Buffer.from(bytes));
    const changed = plain(project);
    const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
    assert.equal(project.reverseImport.physicalPinProjection, true);
    const projection = leaves(project.blocks).flatMap(b => [b.workspace.source, ...b.workspace.state.codeParts.map(p => p.source)]).join('\n');
    assert.match(projection, /ubi_physical_pin_\d+/);
    assert.ok(leaves(project.blocks).every(b => Object.keys(b.workspace.state.variables).every(n => !n.startsWith('ubi_physical_pin_'))));
    const previous = reverse.project(result, choice, {filename, core:'2.0.17', physicalPinProjection:false}).package;
    assert.equal(previous.reverseImport.physicalPinProjection, undefined);
    assert.deepEqual(Buffer.from(writer.build(plain(previous)).bytes), Buffer.from(bytes));
    const ws = leaves(changed.blocks)[0].workspace;
    ws.source += '\n// changed'; ws.parsedSource = ws.source;
    assert.throws(() => writer.build(changed), /только для чтения/);
    const first = pins[0], block = result.blocks.find(b => reverse.physicalPins(result, b.key).some(p => p.key === first.key));
    const edits = [{ blockId: block.sixxId, pinId: first.sixxId, name: 'Edited pin' },
      { blockId: block.sixxId, name: 'Explicit new input' }];
    const staged = plain(project);
    staged.reverseImport.physicalPinEdits = edits;
    const patched = reader.parse(writer.build(staged).bytes);
    assert.equal(patched.diagnostics.filter(issue => issue.severity === 'error').length, 0);
    const getPins = source => source.blocks.flatMap(b => reverse.physicalPins(source, b.key));
    const changedPin = getPins(patched).find(p => p.sixxId === first.sixxId);
    assert.equal(changedPin.name, 'Edited pin');
    assert.deepEqual(plain(changedPin.description?.text ?? null), first.description?.text ?? null);
    assert.deepEqual(Array.from(changedPin.filters, f => f.sixxId), Array.from(first.filters, f => f.sixxId));
    const added = getPins(patched).find(p => p.name === 'Explicit new input');
    assert.equal(added.filters[0].type, win.ino2ubiProfessional.digitalInputCharacteristic);
    assert.equal(added.conditionType, 'none');
    const originalId = first.logicalId.value;
    assert.equal(changedPin.logicalId.value, originalId);
    if (filename === 'physical-pin.ubi') {
      const editedXml = new win.DOMParser().parseFromString(patched.source.xml,'application/xml');
      assert.equal(editedXml.getElementsByTagName('native-extra')[0].getAttribute('key'),'original');
      assert.equal(editedXml.getElementsByTagName('native-extra')[0].textContent,'Opaque data');
    }
    assert.ok(patched.blocks.some(b => b.code.fragments.some(f => f.tokens.some(t =>
      t.tag?.kind === 'physical-pin' && t.tag.targetName === 'Edited pin' &&
      patched.graph.nodes[t.tag.target.key].id === first.sixxId))));
    assert.deepEqual(Buffer.from(writer.build(plain(project)).bytes), Buffer.from(bytes));
    const invalid = plain(staged);
    invalid.reverseImport.physicalPinEdits[0].pinId = 'nonexistent';
    assert.throws(() => writer.build(invalid), /неоднозначно/);
    const duplicateName = plain(staged);
    duplicateName.reverseImport.physicalPinEdits[1].name = 'Edited pin';
    assert.throws(() => writer.build(duplicateName), /уже используется/);
    const changedPart = plain(project);
    const state = leaves(changedPart.blocks)[0].workspace.state;
    if (state.codeParts.length) {
      state.codeParts[0].source += '\n// changed';
      assert.throws(() => writer.build(changedPart), /только для чтения/);
    }
  }
  const doc = () => new win.DOMParser().parseFromString(result.source.xml, 'application/xml');
  const encode = d => win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(d));
  const all = d => [...d.getElementsByTagName('sixx.object')];
  const type = e => e.getAttribute('sixx.type');
  const reject = d => {const r=reader.parse(encode(d));assert.equal(writer.recognize(r,Array.from(r.blocks,b=>b.key)),false);};
  const broken=doc(); all(broken).find(e=>e.hasAttribute('sixx.idref')).setAttribute('sixx.idref','missing_physical_pin_test'); reject(broken);
  const unknown=doc(); all(unknown).find(e=>type(e)===tag).setAttribute('sixx.type','UnknownPhysicalPinTag'); reject(unknown);
  const badTarget=doc(); all(badTarget).find(e=>type(e)===pin).setAttribute('sixx.type','UnknownPhysicalPinParametr'); reject(badTarget);
  const duplicate=doc(); const pinNode=all(duplicate).find(e=>type(e)===pin); pinNode.parentElement.append(pinNode.cloneNode(true)); reject(duplicate);
  if (filename === 'physical-pin.ubi') {
    const sharedName = doc(), nodes = all(sharedName);
    const nameSlot = [...nodes.find(e=>type(e)===pin).children].find(e=>e.getAttribute('sixx.name')==='name');
    const otherName = nodes.find(e=>e!==nameSlot && type(e)==='String' && e.hasAttribute('sixx.id') && e.textContent.trim());
    nameSlot.removeAttribute('sixx.type');
    nameSlot.removeAttribute('sixx.id');
    nameSlot.textContent='';
    nameSlot.setAttribute('sixx.idref',otherName.getAttribute('sixx.id'));
    const original = encode(sharedName), parsed = reader.parse(original);
    const project = plain(reverse.project(parsed, reverse.choices(parsed)[0], {filename,core:'2.0.17'}).package);
    assert.deepEqual(Buffer.from(writer.build(project).bytes),Buffer.from(original));
    project.reverseImport.physicalPinEdits=[{blockId:parsed.blocks[0].sixxId,pinId:pins[0].sixxId,name:'Ignored edit'}];
    assert.throws(()=>writer.build(project),/общее или неизвестное представление/);
  }
  console.log('PASS exact native export, targeted pin create/rename and graph protection:',filename);
}
const win=loadProduction();
let synthetic;
try {
  const base=win.ino2ubiReverseParser.parse(fs.readFileSync(path.join(root,'examples/stage17/MatrixIsolation.ubi')));
  assert.equal(win.ino2ubiNativePackage.physicalPinArchive(base),false);
  const d=new win.DOMParser().parseFromString(base.source.xml,'application/xml');
  const all=[...d.getElementsByTagName('sixx.object')];
  for (const node of all.filter(e=>e.getAttribute('sixx.name')==='isReadOnly'))
    node.setAttribute('sixx.type','False');
  const field=(e,name)=>[...e.children].find(x=>x.getAttribute('sixx.name')===name);
  function obj(type,name,text,id){const n=d.createElement('sixx.object');n.setAttribute('sixx.type',type);if(name)n.setAttribute('sixx.name',name);if(text!==undefined)n.textContent=text;if(id)n.setAttribute('sixx.id',id);return n;}
  const library=all.find(e=>e.getAttribute('sixx.name')==='instanceParametrsLibrary');
  const p=obj(pin,null,undefined,'999001');p.append(obj('SmallInteger','id','999002'),obj('String','name','Physical pin'),obj('Symbol','conditionType','none'),obj('OrderedCollection','usedFilters'));
  const extra=d.createElement('native-extra');extra.setAttribute('key','original');extra.textContent='Opaque data';p.append(extra);
  field(library,'items').append(p);
  const code=all.find(e=>e.getAttribute('sixx.name')==='codeText'&&e.getAttribute('sixx.type')==='OrderedCollection');
  const item=obj('UserCodeMultiBlockEditorCodeObject',null);item.append(obj('Symbol','type','codeTag'));
  const value=obj(tag,'value',undefined,'999003');const ref=d.createElement('sixx.object');ref.setAttribute('sixx.name','object');ref.setAttribute('sixx.idref','999001');value.append(ref);item.append(value);code.append(item);
  synthetic=Buffer.from(win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(d)));
  verify(win,synthetic,'physical-pin.ubi');
  const xml = new win.XMLSerializer().serializeToString(d.documentElement);
  const second = xml.replace(/sixx\.(id|idref)="([^"]+)"/g, (_, attr, id) => 'sixx.'+attr+'="other-'+id+'"');
  const catalogue = Buffer.from('<sixx.object sixx.type="BlocksLibraryGroup" sixx.id="catalogue">'+
    '<sixx.object sixx.name="typeClass" sixx.type="UserBlockFolderDescriptor"><sixx.object sixx.name="name" sixx.type="String">Pins</sixx.object></sixx.object>'+
    '<sixx.object sixx.name="elements" sixx.type="OrderedCollection">'+xml+second+'</sixx.object></sixx.object>');
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject, writer=win.ino2ubiNativePackage;
  const libraryResult=reader.parse(catalogue);
  const choice=reverse.choices(libraryResult).find(option=>option.keys.length===2);
  assert.ok(choice,JSON.stringify(libraryResult.diagnostics));
  const libraryProject=plain(reverse.project(libraryResult,choice,{filename:'pins.ubl',core:'2.0.17'}).package);
  assert.deepEqual(Buffer.from(writer.build(libraryProject).bytes),catalogue);
  const [firstBlock, secondBlock] = libraryResult.blocks;
  const firstPin = reverse.physicalPins(libraryResult,firstBlock.key)[0];
  libraryProject.reverseImport.physicalPinEdits = [{blockId:firstBlock.sixxId,pinId:firstPin.sixxId,name:'Catalogue edit'},
    {blockId:firstBlock.sixxId,name:'Catalogue addition'}];
  const full=writer.build(libraryProject); assert.equal(full.extension,'ubl');
  const fullResult=reader.parse(full.bytes);
  assert.equal(fullResult.blocks[1].sixxId,secondBlock.sixxId);
  assert.deepEqual(Array.from(reverse.physicalPins(fullResult,fullResult.blocks[1].key),p=>p.name),['Physical pin']);
  const standalone=writer.build(libraryProject,undefined,firstBlock.key); assert.equal(standalone.extension,'ubi');
  const extracted=reader.parse(standalone.bytes);
  assert.deepEqual(Array.from(reverse.physicalPins(extracted,extracted.blocks[0].key),p=>p.name),['Catalogue edit','Catalogue addition']);
  console.log('PASS exact UBL and edit across catalogue plus safe UBI selection');
  if(process.argv[2])verify(win,fs.readFileSync(process.argv[2]),path.basename(process.argv[2]));
} finally {win.close();}
(async()=>{
  const ui=await openApp();
  try{
    const cases=[['physical-pin.ubi',synthetic]];
    if(process.argv[2]) cases.push([path.basename(process.argv[2]),fs.readFileSync(process.argv[2])]);
    for(const [name,bytes] of cases){
      const input=ui.$('fileUbi');
      Object.defineProperty(input,'files',{value:[{name,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
      input.dispatchEvent(new ui.win.Event('change'));
      for(let i=0;i<200&&ui.status().text.includes('Чтение UBI/UBL');i++)await new Promise(r=>setTimeout(r,10));
      assert.equal(ui.status().error,false,ui.status().text);
      if(!ui.$('ubiPicker').hidden)ui.$('btnImportUbi').click();
      assert.equal(ui.$('ubiExportRestriction').hidden,true,ui.$('ubiExportRestriction').textContent);
      assert.equal(ui.$('codeInput').readOnly,true);
      const rows = [...ui.$('varBody').querySelectorAll('[data-type="physical-pin"]')];
      assert.ok(rows.length);
      assert.ok(rows.every(r => r.textContent.includes('Выбирается во FLProg') && r.querySelector('button')));
      const saved=ui.saveProject();assert.ok(saved,ui.status().text);
      const text=await ui.readText(saved);
      ui.$('btnClear').click();ui.$('status').textContent='';
      await ui.openProjectFile('physical-pin.i2u.json',text);
      assert.equal(ui.status().error,false,ui.status().text);
      assert.equal(ui.$('varBody').querySelectorAll('[data-type="physical-pin"]').length,rows.length);
      const download=ui.generate();assert.ok(download,ui.status().text);assert.match(download.name,/\.ubi$/);
      assert.deepEqual(Buffer.from(await ui.readBytes(download)),bytes);
      const edit = ui.$('varBody').querySelector('[data-type="physical-pin"] button');
      edit.click();
      ui.$('physicalPinName').value = 'Edited in UI';
      ui.$('physicalPinForm').dispatchEvent(new ui.win.Event('submit', { cancelable: true }));
      assert.equal(ui.status().error,false,ui.status().text);
      assert.ok([...ui.$('varBody').rows].some(row=>row.cells[0].textContent === 'Edited in UI'));
      const editedJson=await ui.readText(ui.saveProject());
      ui.$('btnClear').click(); ui.$('status').textContent='';
      await ui.openProjectFile('edited-pin.i2u.json',editedJson);
      const editedDownload=ui.generate(); assert.ok(editedDownload,ui.status().text);
      const reimport = ui.win.ino2ubiReverseParser.parse(await ui.readBytes(editedDownload));
      assert.ok(reimport.blocks.some(b=>b.parameters.some(p=>p.name === 'Edited in UI')));
      console.log('PASS UI native physical-pin export:',name);
      ui.$('btnClear').click();
    }
    ui.code = 'int gpio = 7; // par: GPIO\nvoid setup(){pinMode(ino2ubi_pin_input, INPUT);}\nvoid loop(){digitalRead(ino2ubi_pin_input);}';
    ui.parse();
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal(ui.$('varBody').querySelectorAll('[data-type="physical-pin"]').length,0);
    const ordinary = ui.generate(); assert.ok(ordinary,ui.status().text);
    const parse = async file => ui.win.ino2ubiReverseParser.parse(await ui.readBytes(file));
    let generated=await parse(ordinary);
    assert.equal(generated.blocks[0].parameters.some(p=>p.kind==='physical-pin'),false);
    const ordinaryGpio=generated.blocks[0].parameters.find(p=>p.name==='GPIO').sixxId;
    ui.$('btnAddPhysicalPin').click();
    ui.$('physicalPinName').value='Explicit input';
    ui.$('physicalPinBinding').value='ino2ubi_pin_input';
    ui.$('physicalPinForm').dispatchEvent(new ui.win.Event('submit', { cancelable:true }));
    assert.equal(ui.status().error,false,ui.status().text);
    const freshJson=await ui.readText(ui.saveProject());
    ui.$('btnClear').click(); ui.$('status').textContent='';
    await ui.openProjectFile('new-pin.i2u.json',freshJson);
    const fresh=ui.generate(); assert.ok(fresh,ui.status().text);
    generated=await parse(fresh);
    const [gpio,physical]=generated.blocks[0].parameters;
    assert.equal(gpio.name,'GPIO'); assert.equal(gpio.form.defaultValue,'7');
    assert.equal(physical.kind,'physical-pin'); assert.equal(physical.name,'Explicit input');
    assert.equal(generated.diagnostics.filter(issue=>issue.severity==='error').length,0);
    const tags=generated.blocks[0].code.fragments.flatMap(f=>f.tokens).filter(t=>t.tag?.kind==='physical-pin');
    assert.equal(tags.length,2);
    assert.ok(tags.every(t=>t.tag.target.key===physical.key));
    console.log('PASS explicit new digital input with tags, unchanged numeric GPIO and JSON roundtrip');
    ui.$('btnClear').click();
    const editable=new ui.win.DOMParser().parseFromString(await ui.readUbi(ordinary),'application/xml');
    for (const node of editable.getElementsByTagName('sixx.object')) if (node.getAttribute('sixx.name')==='isReadOnly')
      node.setAttribute('sixx.type','False');
    const plainUbi=ui.win.ino2ubiProfessional.utf16le(new ui.win.XMLSerializer().serializeToString(editable));
    const input=ui.$('fileUbi');
    Object.defineProperty(input,'files',{value:[{name:'without-pin.ubi',arrayBuffer:async()=>plainUbi.buffer}],configurable:true});
    input.dispatchEvent(new ui.win.Event('change'));
    for(let i=0;i<200&&ui.status().text.includes('Чтение UBI/UBL');i++) await new Promise(r=>setTimeout(r,10));
    if(!ui.$('ubiPicker').hidden)ui.$('btnImportUbi').click();
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal(ui.$('btnAddPhysicalPin').disabled,false);
    ui.$('btnAddPhysicalPin').click();
    ui.$('physicalPinName').value='New native pin';
    ui.$('physicalPinForm').dispatchEvent(new ui.win.Event('submit', {cancelable:true}));
    assert.equal(ui.status().error,false,ui.status().text);
    const nativeExport=ui.generate(); assert.ok(nativeExport,ui.status().text);
    const nativePins=(await parse(nativeExport)).blocks[0].parameters;
    assert.equal(nativePins.find(p=>p.name==='GPIO').sixxId,ordinaryGpio);
    assert.equal(nativePins.find(p=>p.name==='New native pin').kind,'physical-pin');
    console.log('PASS native creation in imported UBI previously without a physical pin');
  }finally{ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
