'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { root, loadProduction } = require('./lib/load');

const win = loadProduction(), reader = win.ino2ubiReverseParser;
const reverse = win.ino2ubiReverseProject, writer = win.ino2ubiNativePackage;
const plain = value => JSON.parse(JSON.stringify(value));
const logicalIds = model => new Set(model.graph.nodes.filter(node=>['id','oldId','nodeId'].includes(node.name) &&
  ['SmallInteger','String'].includes(node.type)).map(node=>node.text));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const leaves = nodes => nodes.flatMap(node=>node.blocks ? leaves(node.blocks) : [node]);
function manifest(model) {
  const files=[];
  function visit(item,prefix) {
    const name=prefix+item.name+(item.extension || '');
    if (item.bytes) files.push([name,hash(item.bytes)]);
    for (const child of item.entries || []) visit(child,name+'/');
  }
  for (const block of model.blocks) for (const lib of block.libraries || []) visit(lib.directory,'');
  return files.sort();
}
function checkCopy(original, output) {
  const model=reader.parse(output.bytes), prior=logicalIds(original);
  assert.deepEqual([...logicalIds(model)].filter(id=>prior.has(id)),[]);
  assert.deepEqual(plain(model.dependencies),plain(original.dependencies));
  assert.deepEqual(manifest(model),manifest(original));
  assert.equal(model.blocks.length,original.blocks.length);
  for (const node of model.graph.nodes) {
    const parent=model.graph.nodes[node.parent];
    if (['expandElements','extLibsIDs'].includes(parent?.name) || node.name==='selectedIdString')
      assert.ok(!prior.has(node.text),'old logical reference '+node.text);
  }
  return model;
}

try {
  const filename=path.join(root,'examples/stage18.8/Stage188_MQTT.ubl');
  const bytes=fs.readFileSync(filename), model=reader.parse(bytes);
  const project=reverse.project(model,reverse.choices(model)[0],{filename:'MQTT.ubl',core:'3.1.2'}).package;
  assert.equal(project.reverseImport.files.length,78);
  assert.ok(project.reverseImport.links.length);
  assert.deepEqual(Buffer.from(writer.build(project).bytes),bytes);
  const leaf=leaves(project.blocks)[0];
  leaf.workspace.description+='\nEdited library test';
  const native=writer.build(project);
  assert.equal(native.nativeModified,true);
  const changed=reader.parse(native.bytes);
  const copy=writer.independentExport(native,writer.newExportIdentity(model),true);
  checkCopy(changed,copy.output);
  assert.deepEqual(Buffer.from(writer.independentExport(native,plain(copy.identity),true).output.bytes),Buffer.from(copy.output.bytes));
  assert.throws(()=>writer.build(project,writer.inspect(project.reverseImport),leaf.id),/пакета|связан/i);
  assert.deepEqual(fs.readFileSync(filename),bytes);
  console.log('PASS linked MQTT UBL: 3 blocks, 2 dependencies, 78 embedded files, stable separate identities and partial export protection');

  for (const file of ['LCD_Custom_Char_InToJon_v1.2.ubi','ESP-NOW_v1.3_(Code_-_Professional).ubi',
    'FastPinMode_8266_v2.1_(Code_-_Professional).ubi','NTC_intojon_(Code_-_Professional).ubi','FLProgHA_V2.0b (Code - Professional).ubi']) {
    const original=fs.readFileSync(path.join(root,'examples',file)), parsed=reader.parse(original);
    // Exercise the logical-ID transformation in memory only. Native edit
    // authorization remains in the writer and is not bypassed in the UI.
    const output={xml:parsed.source.xml,bytes:original};
    const independent=writer.independentExport(output,writer.newExportIdentity(parsed),true);
    checkCopy(parsed,independent.output);
    assert.deepEqual(Buffer.from(writer.independentExport(output,plain(independent.identity),true).output.bytes),Buffer.from(independent.output.bytes));
    assert.deepEqual(fs.readFileSync(path.join(root,'examples',file)),original);
    console.log('PASS Professional logical references and unchanged native code graph:',file);
  }
  const invalid={version:1,single:true,reserved:['123'],entries:[['slot','123']]};
  assert.throws(()=>writer.restoreExportIdentity(invalid),/идентификатор/);
  console.log('PASS corrupted identity data rejected');
} finally {win.close();}
