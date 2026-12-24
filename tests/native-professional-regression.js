'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, root } = require('./lib/load');

const win = loadProduction();
const { ino2ubiReverseParser: reader, ino2ubiReverseProject: reconstruction, ino2ubiNativePackage: writer,
  ino2ubiProfessional: professional } = win;
const documentOf = xml => new win.DOMParser().parseFromString(xml, 'application/xml');
const encode = document => professional.utf16le(new win.XMLSerializer().serializeToString(document));
const type = node => node.getAttribute('sixx.type');
const find = (node, name) => Array.from(node.children).find(entry => entry.getAttribute('sixx.name') === name);
const byType = (document, name) => [...document.getElementsByTagName('sixx.object')].find(node => type(node) === name);
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = blocks => blocks.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);

function project(result, filename) {
  const choice = reconstruction.choices(result)[0];
  return reconstruction.project(result, choice, { filename, core: '2.0.17' }).package;
}

function object(document, className, name) {
  const node = document.createElement('sixx.object');
  node.setAttribute('sixx.type', className);
  if (name) node.setAttribute('sixx.name', name);
  return node;
}

function synthetic() {
  const prefix = 'UserCodeMultiBlock';
  const fixture = reader.parse(fs.readFileSync(path.join(root, 'examples', 'stage14_final_visibility.ubi')));
  const document = documentOf(fixture.source.xml);
  const comparison = byType(document, prefix + 'SubCondition');
  const oldOperand = find(comparison, 'operand');
  const operand = object(document, prefix + 'CPUParametr class', 'operand');
  if (oldOperand.hasAttribute('sixx.id')) operand.setAttribute('sixx.id', oldOperand.getAttribute('sixx.id'));
  oldOperand.replaceWith(operand);
  const value = find(comparison, 'value');
  const descriptor = object(document, 'ESP32ControllerDescriptorCPU class', 'value');
  if (value.hasAttribute('sixx.id')) descriptor.setAttribute('sixx.id', value.getAttribute('sixx.id'));
  value.replaceWith(descriptor);
  const library = [...document.getElementsByTagName('sixx.object')].find(node =>
    node.getAttribute('sixx.name') === 'instanceConditionsLibrary');
  const items = find(library, 'items');
  const existing = Array.from(items.children);
  let current = items;
  for (const title of ['Outer', 'Inner']) {
    const folder = object(document, prefix + 'LibraryesFolder');
    const name = object(document, 'String', 'name');
    name.textContent = title;
    const children = object(document, 'OrderedCollection', 'items');
    folder.append(name, children);
    current.append(folder);
    current = children;
  }
  current.append(...existing);
  const metadata = document.createElement('future-meta');
  metadata.setAttribute('preserve', '42');
  document.documentElement.append(metadata);
  const native = reader.parse(encode(document));
  assert.deepEqual(plain(native.diagnostics.map(issue => issue.code)), ['UNSUPPORTED_XML_ELEMENT']);
  assert.deepEqual(plain(native.conditionFolders.map(folder => [folder.name, folder.folders.length])), [['Outer', 0], ['Inner', 1]]);
  const condition = native.blocks.flatMap(block => block.conditions).find(entry =>
    entry.parts.some(part => part.operand?.kind === 'controller'));
  const cpu = condition.parts.find(part => part.operand?.kind === 'controller').operand;
  assert.equal(cpu.descriptor.type, 'ESP32ControllerDescriptorCPU class');
  assert.match(cpu.path, /operand$/);
  const workspace = project(native, 'synthetic.ubi');
  assert.equal(workspace.reverseImport.blockers.length, 0);
  assert.ok(workspace.reverseImport.notices.some(message => message.includes(cpu.path)));
  const output = writer.build(plain(workspace));
  assert.equal(output.extension, 'ubi');
  assert.match(output.xml, /<future-meta preserve="42"/);
  assert.deepEqual(plain(reader.parse(output.bytes).graph.nodes), plain(native.graph.nodes));
  const corrupted = documentOf(native.source.xml);
  const reference = [...corrupted.getElementsByTagName('sixx.object')].find(el => el.hasAttribute('sixx.idref'));
  reference.setAttribute('sixx.idref', 'missing');
  assert.ok(reader.parse(encode(corrupted)).diagnostics.some(item => item.code === 'MISSING_REFERENCE'));
  const unknown = documentOf(native.source.xml);
  byType(unknown, prefix + 'CPUParametr class').setAttribute('sixx.type', 'UnverifiedOperand');
  const unsupported = reader.parse(encode(unknown));
  assert.ok(unsupported.diagnostics.some(issue => issue.code === 'UNSUPPORTED_CONSTRUCT'));
  assert.equal(writer.recognize(unsupported, unsupported.blocks.map(block => block.key)), false);
  const ordinary = documentOf(fixture.source.xml);
  const extra = object(ordinary, 'VendorObject', 'vendorSettings');
  extra.setAttribute('sixx.id', '910000');
  extra.textContent = 'preserve';
  ordinary.documentElement.append(extra);
  const extended = reader.parse(encode(ordinary));
  assert.equal(extended.diagnostics.length, 0);
  const exported = reader.parse(writer.build(project(extended, 'extended.ubi')).bytes);
  assert.equal(exported.graph.nodes[exported.graph.byId.get('910000')].text, 'preserve');
  console.log('PASS independent nested conditions, CPU operand, unknown metadata and damaged references');
}

function reference(filename) {
  const source = reader.parse(fs.readFileSync(path.join(root, '..', 'FLProg_reference', 'Reverse', filename)));
  const mqtt = filename === 'MQTT_ESP32.ubl';
  assert.equal(source.diagnostics.length, 0);
  assert.equal(source.blocks.length, mqtt ? 4 : 11);
  assert.equal(source.conditionFolders.length, mqtt ? 0 : 57);
  const workspace = project(source, filename);
  const output = writer.build(workspace);
  assert.equal(output.extension, 'ubl');
  const restored = reader.parse(output.bytes);
  assert.equal(JSON.stringify(restored.graph.nodes), JSON.stringify(source.graph.nodes));
  assert.equal(JSON.stringify(restored.tree), JSON.stringify(source.tree));
  const entries = leaves(workspace.blocks);
  if (mqtt) {
    assert.equal(workspace.reverseImport.links.length, 2);
    assert.ok(workspace.reverseImport.links.every(link => link.targets.length === 2));
    assert.throws(() => writer.build(workspace, undefined, entries[0].id), /полный каталог/);
    const block = entries[2];
    const original = block.workspace.source;
    assert.match(original,/mqttPort = \(/);
    block.workspace.source = block.workspace.parsedSource = original.replace('mqttPort = (', 'mqttPort = 1 * (');
    const updated = reader.parse(writer.build(plain(workspace)).bytes);
    const changed = updated.graph.nodes.filter((item, index) => item.text !== source.graph.nodes[index].text);
    assert.equal(changed.length, 1);
    assert.match(changed[0].text, /mqttPort = 1 \* \(/);
    const bad = plain(workspace);
    const invalid = leaves(bad.blocks)[2].workspace;
    invalid.source = invalid.parsedSource = invalid.source.replace('mqttPort = 1 * (', 'unsupported();\nmqttPort = 1 * (')
      .replace('mqttServer = (', 'unsupported();\nmqttServer = (');
    assert.throws(() => writer.build(bad), /неоднозначный участок|не воспроизводит/);
    const one = writer.build(workspace, undefined, block.id);
    assert.equal(one.extension, 'ubi');
    const standalone = reader.parse(one.bytes);
    assert.equal(standalone.diagnostics.length, 0);
    assert.equal(standalone.tree.type, 'UserCodeMultiBlockBlockLibraryElement');
    assert.equal(standalone.blocks[0].logicalId.value, source.blocks[2].logicalId.value);
    assert.ok(standalone.graph.nodes.some(node => node.type === 'UserCodeMultiBlockCPUParametr class'));
  }
  assert.equal(fs.readFileSync(path.join(root, 'index.html'), 'utf8').match(/id="fileUbi" accept="([^"]+)"/)[1], '.ubi,.ubl');
  console.log('PASS graph and native export', filename);
}

try {
  if (process.argv[2]) reference(process.argv[2]);
  else synthetic();
} finally {
  win.close();
}
