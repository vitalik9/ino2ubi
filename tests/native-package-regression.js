'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, root } = require('./lib/load');

const fixture = process.env.INO2UBI_MQTT_UBL || path.join(root, '..', 'FLProg_reference', 'Reverse', 'MQTT.ubl');
const win = loadProduction();
try {
  const { ino2ubiReverseParser: reader, ino2ubiReverseProject: projection, ino2ubiNativePackage: writer } = win;
  const original = reader.parse(fs.readFileSync(fixture));
  const xml = original.source.xml.replace(/<\/sixx\.object>\s*$/,
    '<!-- legacy meta --><extension preserve="true">text &amp; attributes&#13;continued</extension></sixx.object>');
  const source = reader.parse(win.ino2ubiProfessional.utf16le(xml));
  const fromNative = parsed => projection.project(parsed, projection.choices(parsed)[0], { filename: 'MQTT.ubl', core: '3.1.2' }).package;
  const project = fromNative(source);
  assert.deepEqual(Array.from(project.reverseImport.blockers), []);
  const main = project.blocks[2];
  project.name = 'EditedMQTT';
  main.name = main.workspace.name = 'MQTT_Main_Edited';
  main.workspace.description = 'MQTT <edited> & test';
  main.workspace.state.variables.reconnectTime.default = '8';
  main.workspace.state.variables.reconnectTime.minimumValue = '3';
  main.workspace.state.variables.cleanSession.default = true;
  main.workspace.state.variables.willTopic.default = '"edited/topic"';
  // Function editor modifications are stored separately from the sketch field.
  main.workspace.state.functions.onWifiConnect.body += '\n// local function edit';
  const loop = main.workspace.source.replace('void loop() {\n\n}', 'void loop() {\n// empty-loop edit\n}');
  main.workspace.parsedSource = main.workspace.source = loop.replace('uint16_t pubPacketId;', 'uint16_t pubPacketId = 3;');
  const result = writer.build(project);
  assert.equal(result.filename + '.' + result.extension, 'EditedMQTT.ubl');
  const reimport = reader.parse(result.bytes);
  assert.deepEqual(Array.from(reimport.diagnostics, issue => issue.code), ['UNSUPPORTED_XML_ELEMENT']);
  assert.match(reimport.source.xml, /<!-- legacy meta --><extension preserve="true">text &amp; attributes&#13;continued<\/extension>/);
  assert.equal(reimport.blocks[2].description.text, 'MQTT <edited> & test');
  assert.match(reimport.blocks[2].code.loop.text, /empty-loop edit/);
  assert.match(reimport.blocks[2].code.declarations.at(-1).text, /pubPacketId = 3/);
  assert.match(reimport.blocks[2].code.functions.find(fn => fn.name === 'onWifiConnect').body.text, /local function edit/);
  const historical = source.blocks[2].code.functions.find(fn => fn.name === 'onWifiConnect').body;
  const originalString = source.graph.nodes[source.graph.nodes[historical.key].children[0]];
  assert.equal(reimport.graph.nodes[reimport.graph.byId.get(originalString.id)].text, originalString.text);
  assert.ok([...source.graph.byId.keys()].every(id => reimport.graph.byId.has(id)));
  const restored = fromNative(reimport);
  assert.equal(restored.blocks[2].name, 'MQTT_Main_Edited');
  assert.equal(restored.blocks[2].workspace.state.variables.reconnectTime.default, '8');
  assert.equal(restored.blocks[2].workspace.state.variables.reconnectTime.minimumValue, '3');
  assert.equal(restored.blocks[2].workspace.state.variables.cleanSession.default, true);
  assert.equal(restored.blocks[2].workspace.state.variables.willTopic.default, '"edited/topic"');
  assert.equal(restored.reverseImport.files.length, 78);
  assert.equal(restored.reverseImport.links.length, 2);
  assert.doesNotThrow(() => writer.build(restored));

  const missingCall = fromNative(original);
  const pub = missingCall.blocks[0].workspace;
  pub.source = pub.parsedSource = pub.source.replace(/^pub\(.+\);$/m, '/* removed call */');
  assert.throws(() => writer.build(missingCall), /не сохранились зависимости/);
  const tampered = JSON.parse(JSON.stringify(project));
  tampered.reverseImport.links.pop();
  assert.throws(() => writer.build(tampered), /Нужен полный/);
  const removedBlock = JSON.parse(JSON.stringify(project));
  removedBlock.blocks.pop();
  assert.throws(() => writer.build(removedBlock), /Должны остаться все три/);
  const unsupported = fromNative(original);
  unsupported.blocks[0].workspace.state.variables.Send.alias = 'New label';
  assert.throws(() => writer.build(unsupported), /контакта или параметра «Send»/);
  const oldProject = fromNative(original);
  oldProject.reverseImport.blockers = Array.from(projection.legacyExportLimits);
  assert.doesNotThrow(() => writer.build(oldProject));
  console.log('PASS native MQTT metadata, shared reference isolation, editable defaults, source changes and safe export guards');
} finally {
  win.close();
}
