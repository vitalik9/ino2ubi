'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction, loadWindow } = require('./lib/load.js');
const { parse } = require('../reverse-parser.js');

const win = loadProduction();
const parseBytes = bytes => parse(bytes, { DOMParser: win.DOMParser });
const parseXml = xml => parseBytes(Buffer.from(xml, 'utf8'));
const fixture = name => parseBytes(fs.readFileSync(path.join(root, 'examples', name)));
const tags = fragments => fragments.flatMap(fragment => fragment.tokens.filter(token => token.kind === 'tag').map(token => token.tag));

function clean(result) {
  assert.equal(result.diagnostics.length, 0, JSON.stringify(result.diagnostics));
  return result;
}

function diagnostic(result, code, severity = 'error') {
  const found = result.diagnostics.find(item => item.code === code && item.severity === severity);
  assert.ok(found, JSON.stringify(result.diagnostics));
  return found;
}

function object(type, name, content = '', id) {
  return '<sixx.object sixx.type="' + type + '"' + (name ? ' sixx.name="' + name + '"' : '') +
    (id ? ' sixx.id="' + id + '"' : '') + '>' + content + '</sixx.object>';
}
const str = (name, content) => object('String', name, content);
const list = (name, content) => object('OrderedCollection', name, content);
const ref = (name, id) => '<sixx.object' + (name ? ' sixx.name="' + name + '"' : '') + ' sixx.idref="' + id + '"/>';
const legacyFolder = (contents, extra = '') => object('BlocksLibraryGroup', null,
  object('UserBlockFolderDescriptor', 'typeClass', str('name', 'Données')) + list('elements', contents) + extra);

function legacyLeaf(name, loop, functions = '') {
  return object('BlocksLibraryElement', null, object('CodeUserBlock', 'typeClass',
    str('name', name) +
    object('CodeUserBlockDeclareCodePart', 'declareCodePart', list('code', '')) +
    object('CodeUserBlockSetupCodePart', 'setupCodePart', str('code', '')) +
    object('CodeUserBlockLoopCodePart', 'loopCodePart', str('code', loop)) +
    object('CodeUserBlockFunctuinCodePart', 'functionCodePart', list('code', functions))));
}

function encodingAndDamage() {
  const xml = legacyFolder('');
  const le = Buffer.from(xml, 'utf16le'), be = Buffer.from(le).swap16();
  for (const [bom, content, encoding] of [
    [[], Buffer.from(xml), 'utf-8'], [[0xef, 0xbb, 0xbf], Buffer.from(xml), 'utf-8'],
    [[], le, 'utf-16le'], [[0xff, 0xfe], le, 'utf-16le'],
    [[], be, 'utf-16be'], [[0xfe, 0xff], be, 'utf-16be']
  ]) {
    const original = Buffer.concat([Buffer.from(bom), content]);
    const buffer = Buffer.concat([Buffer.alloc(4, 7), original, Buffer.alloc(4, 7)]);
    const view = new DataView(buffer.buffer, buffer.byteOffset + 4, original.length);
    const result = clean(parseBytes(view));
    assert.equal(result.source.encoding, encoding);
    assert.equal(result.source.bom, bom.length);
    assert.equal(result.source.xml, xml);
    assert.deepEqual(Buffer.from(result.source.bytes), original);
    buffer.fill(0);
    assert.deepEqual(Buffer.from(result.source.bytes), original);
  }
  const declared = '<?xml version="1.0" encoding="windows-1251"?>';
  const cp1251 = Buffer.from((declared + xml).replace('Données', '\xcc\xee\xf1\xea\xe2\xe0'), 'latin1');
  assert.equal(clean(parseBytes(cp1251)).tree.name, 'Москва');
  const unmarked = cp1251.subarray(Buffer.byteLength(declared));
  const legacy = clean(parseBytes(unmarked));
  assert.equal(legacy.tree.name, 'Москва');
  assert.equal(legacy.source.encoding, 'windows-1251');
  assert.equal(legacy.source.bom, 0);
  assert.deepEqual(Buffer.from(legacy.source.bytes), unmarked);
  assert.deepEqual(legacy.graph.nodes, clean(parseXml(xml.replace('Données', 'Москва'))).graph.nodes);
  diagnostic(parseBytes(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), unmarked])), 'XML_ENCODING');
  diagnostic(parseBytes(Buffer.concat([Buffer.from('<?xml version="1.0" encoding="UTF-8"?>'), unmarked])), 'XML_ENCODING');
  diagnostic(parseBytes(Buffer.from([0xff, 0xfe, 0x3c])), 'XML_ENCODING');
  diagnostic(parseBytes(Buffer.from([0x61, 0xff])), 'XML_ENCODING');
  const realFile = process.env.INO2UBI_CP1251_UBI;
  if (realFile) {
    const original = fs.readFileSync(realFile);
    const actual = clean(parseBytes(original));
    assert.equal(actual.source.encoding, 'windows-1251');
    assert.ok(actual.blocks.length);
    assert.deepEqual(actual.graph.nodes, clean(parseXml(actual.source.xml)).graph.nodes);
    assert.deepEqual(fs.readFileSync(realFile), original);
    console.log('PASS original unmarked Windows-1251 UBI');
  }

  assert.equal(clean(parseXml('<!-- <!DOCTYPE ignored> -->' + xml)).tree.name, 'Données');
  const withCdata = legacyFolder('', '<sixx.object sixx.type="String"><![CDATA[<!DOCTYPE literal>]]></sixx.object>');
  assert.equal(clean(parseXml(withCdata)).graph.nodes.at(-1).text, '<!DOCTYPE literal>');
  diagnostic(parse('text'), 'INVALID_INPUT');
  diagnostic(parse(Buffer.from(xml)), 'XML_PARSER_UNAVAILABLE');
  diagnostic(parseBytes(Buffer.from([0xff, 0xfe, 0x3c])), 'XML_ENCODING');
  diagnostic(parseBytes(Buffer.from([0x3c, 0, 0, 0, 1, 0, 0, 0])), 'XML_ENCODING');
  diagnostic(parseXml('<?xml version="1.0" encoding="utf-16"?>' + xml), 'XML_ENCODING');
  diagnostic(parseXml('<?xml version="1.0" encoding="unknown"?>' + xml), 'XML_ENCODING');
  diagnostic(parseXml('<sixx.object>'), 'INVALID_XML');
  diagnostic(parseXml('<sixx.object>&unknown;</sixx.object>'), 'INVALID_XML');
  diagnostic(parseXml('<!DOCTYPE sixx.object SYSTEM "https://example.invalid/dtd">' + xml), 'XML_DTD');
  diagnostic(parseXml(object('OtherRoot')), 'UNSUPPORTED_ROOT');

  const forward = object('BlocksLibraryGroup', null,
    ref('typeClass', 'folder') + list('elements', '') +
    object('UserBlockFolderDescriptor', 'data', str('name', 'Forward'), 'folder'));
  const indexed = clean(parseXml(forward));
  const reference = indexed.graph.nodes.find(node => node.ref === 'folder');
  assert.equal(reference.name, 'typeClass');
  assert.equal(reference.target, indexed.graph.byId.get('folder'));
  assert.equal(indexed.graph.nodes[reference.target].name, 'data');
  assert.equal(indexed.tree.name, 'Forward');
  const missing = diagnostic(parseXml(forward.replace('id="folder"', 'id="other"')), 'MISSING_REFERENCE');
  assert.equal(missing.reference, 'folder');
  assert.match(missing.path, /typeClass$/);
  const duplicate = parseXml(forward.replace('</sixx.object></sixx.object>',
    '</sixx.object>' + object('String', 'duplicate', '', 'folder') + '</sixx.object>'));
  diagnostic(duplicate, 'DUPLICATE_ID');
  diagnostic(duplicate, 'AMBIGUOUS_REFERENCE');
  assert.equal(duplicate.graph.byId.has('folder'), false);
  diagnostic(parseXml(forward.replace('<sixx.object sixx.name="typeClass" sixx.idref="folder"/>',
    '<sixx.object sixx.name="typeClass" sixx.idref="folder">bad</sixx.object>')), 'INVALID_REFERENCE');
  diagnostic(parseXml(forward.replace('UserBlockFolderDescriptor', 'String')), 'UNEXPECTED_TYPE');
  diagnostic(parseXml(forward.replace('sixx.type="BlocksLibraryGroup"', 'sixx.id="root" sixx.type="BlocksLibraryGroup"')
    .replace(list('elements', ''), list('elements', ref(null, 'root')))), 'COMPOSITION_CYCLE');
  const unknown = parseXml(legacyFolder(object('UnknownObject', null, str('detail', 'payload'))));
  diagnostic(unknown, 'UNSUPPORTED_CONSTRUCT', 'warning');
  assert.ok(unknown.graph.nodes.some(node => node.name === 'detail' && node.text === 'payload'));
}

function latestProfessional() {
  const src = [
    '#include <Arduino.h>',
    '#include "external.hpp"',
    'int Count = 0;',
    'bool Start = false; // in',
    'int Result = 0; // out',
    'int limit = 2; // par',
    'void setup() { Count = limit; }',
    'void loop() { if (Start) Result = ++Count; }'
  ].join('\n');
  const state = win.parseArduinoCode(src);
  Object.assign(state.variables.limit, { alias: 'Предел', folder: ['Уровни'], minimumValue: 0, maximumValue: 5,
    description: 'Граница & предел', descriptionFormat: 'text' });
  const { xml } = win.ino2ubiProfessional.build({ template: win.ino2ubiProfessionalTemplate,
    name: 'Чтение', description: 'Описание <блока>', source: src, state, enableInput: true,
    allowMultipleInstances: true, setupCode: win.extractFunctionBody(src, 'setup'), loopCode: win.extractFunctionBody(src, 'loop'),
    codeParts: [{ name: 'Extra', section: 'loop', position: 'insert', source: 'Count += limit;' }] });
  const result = clean(parseBytes(win.ino2ubiProfessional.utf16le(xml)));
  assert.equal(result.format, 'professional');
  const [block] = result.blocks;
  assert.equal(block.description.text, 'Описание <блока>');
  assert.equal(block.description.type, 'Text');
  assert.equal(block.settings.allowMultipleInstances, true);
  assert.equal(block.settings.hasEnableInput, undefined);
  assert.deepEqual(block.inputs.map(pin => pin.name), ['Start', 'En']);
  assert.deepEqual(block.outputs.map(pin => pin.name), ['Result']);
  assert.deepEqual(block.includes.map(include => include.header), ['Arduino.h', 'external.hpp']);
  assert.deepEqual(block.externalLibraryIds, []);
  const folder = block.parameters[0], parameter = folder.items[0];
  assert.equal(folder.name, 'Уровни');
  assert.equal(parameter.name, 'Предел');
  assert.equal(parameter.description.text, 'Граница & предел');
  assert.equal(parameter.form.defaultValue, '2');
  assert.equal(parameter.form.minimumValue, '0');
  assert.equal(parameter.form.maximumValue, '5');
  const fragments = block.code.fragments;
  const loop = fragments.find(part => part.section === 'loop' && part.hostPosition === 'stop');
  assert.equal(loop.scope, 'instance');
  assert.ok(loop.tokens.some(token => token.text?.includes('if (')));
  assert.equal(tags([loop]).find(tag => tag.targetName === 'En').target.key, block.inputs[1].key);
  assert.ok(tags(fragments).some(tag => tag.kind === 'instance-uuid' && tag.target.key === block.key));
  assert.ok(tags(fragments).some(tag => tag.kind === 'parameter' && tag.target.key === parameter.key));
  assert.ok(fragments.some(part => part.hostPosition === 'insert' && part.position === 'insert' && part.codeName === 'Extra'));
  assert.ok(result.graph.nodes.some(node => node.ref === parameter.sixxId && node.target === parameter.key));
  const mixed = clean(parseXml(legacyFolder(legacyLeaf('Basic', '') + xml)));
  assert.equal(mixed.format, 'mixed');
  assert.deepEqual(mixed.blocks.map(item => item.name), ['Basic', block.name]);
  assert.equal(mixed.tree.items[1].shared.folderName, block.name);
  assert.equal(mixed.tree.items[1].items[0].block, mixed.blocks[1].key);
  const malformed = parseXml(xml.replace('UserCodeMultiBlockUseInCodeUUIDTag', 'UnknownUuidTag'));
  diagnostic(malformed, 'UNSUPPORTED_CONSTRUCT', 'warning');
  assert.ok(tags(malformed.blocks[0].code.fragments).some(tag => tag.kind === 'unknown'));
  assert.match(malformed.source.xml, /UnknownUuidTag/);
  const plainToken = fragments.find(part => part.scope === 'block-common' && part.text).tokens[0];
  const id = result.graph.nodes[plainToken.key].id;
  const element = new win.DOMParser().parseFromString(xml, 'application/xml');
  const node = Array.from(element.getElementsByTagName('sixx.object')).find(item => item.getAttribute('sixx.id') === id);
  const brokenRef = element.createElement('sixx.object');
  brokenRef.setAttribute('sixx.idref', 'missing-token');
  node.replaceWith(brokenRef);
  const broken = parseXml(new win.XMLSerializer().serializeToString(element));
  diagnostic(broken, 'MISSING_REFERENCE');
  const partial = broken.blocks[0].code.fragments.find(part => part.tokens.some(token => token.kind === 'unresolved'));
  assert.equal(partial.text, undefined);
  assert.equal(partial.tokens[0].reference, 'missing-token');
  const literal = parseXml(xml.replace('#include &lt;Arduino.h&gt;', '#include &lt;Arduino.h&gt;&#13;'));
  assert.ok(literal.blocks[0].code.fragments.some(part => part.text?.includes('<Arduino.h>\r')));

  const browser = loadWindow(['reverse-parser.js']);
  try {
    browser.TextDecoder = TextDecoder;
    assert.equal(clean(browser.ino2ubiReverseParser.parse(Buffer.from(xml))).blocks[0].name, block.name);
  } finally { browser.close(); }
}

function professionalFixtures() {
  const matrix = clean(fixture('stage17/MatrixIsolation.ubi'));
  assert.equal(matrix.blocks[0].name, 'MatrixIsolation');
  assert.ok(tags(matrix.blocks[0].code.fragments).some(tag => tag.kind === 'instance-uuid'));
  const remoteXY = clean(fixture('stage17/RemoteXYNoParameters.ubi'));
  assert.ok(remoteXY.blocks[0].includes.some(include => include.header === 'RemoteXY.h'));
  const pkg = clean(fixture('stage14_final_package.ubi'));
  assert.deepEqual(pkg.blocks.map(block => block.name), ['PackageWriter', 'PackageReader']);
  assert.ok(tags(pkg.shared.code.fragments).some(tag => tag.kind === 'multiblock-uuid' && tag.target === undefined));
  const [parameter] = pkg.shared.parameters;
  assert.equal(parameter.scope, 'package');
  assert.equal(parameter.form.maximumValue, '1000');
  assert.ok(tags(pkg.shared.code.fragments).some(tag => tag.kind === 'parameter' && tag.target.key === parameter.key));
  const visibility = clean(fixture('stage14_final_visibility.ubi')).blocks[0];
  assert.equal(visibility.parameters[0].form.kind, 'radio');
  assert.equal(visibility.parameters[0].form.choices.find(choice => choice.isDefault).value, true);
  assert.equal(visibility.parameters[1].description.text, 'Верхняя граница срабатывания');
  const condition = visibility.conditions[0];
  assert.equal(visibility.outputs[0].conditionType, 'false');
  assert.equal(visibility.outputs[0].condition.key, condition.key);
  const comparison = condition.parts.find(part => part.kind === 'comparison');
  assert.equal(comparison.comparison, '==');
  assert.equal(comparison.value, true);
  assert.equal(comparison.operand.target.key, visibility.parameters[0].key);
  const nested = clean(fixture('stage11/stage11_package.ubi'));
  assert.equal(nested.tree.items[1].items[0].name, 'Indicators');
  assert.equal(nested.tree.items[1].items[0].items[0].block, nested.blocks[1].key);
}

function legacyGenerator() {
  const basic = loadWindow(['constants.js', 'parser.js', 'string-params.js', 'basic-instance.js', 'generator.js']);
  try {
    const src = [
      '#include <Arduino.h>',
      '#define LED 13',
      'int Value = 0; // in',
      'int Out = 0; // out',
      'int Level = 3; // par',
      'int twice(int n) { return n * 2; }',
      'void setup() { pinMode(LED, OUTPUT); }',
      'void loop() { Out = twice(Value) + Level; }'
    ].join('\n');
    const state = basic.parseArduinoCode(src);
    const xml = basic.createUbiXmlSixx('Старый', 'Описание', state.variables, state.functions, state.global_includes,
      state.defines, state.extra_declarations, state.static_declarations, basic.extractFunctionBody(src, 'setup'),
      basic.extractFunctionBody(src, 'loop'), true, { singleInstance: true });
    const [block] = clean(parseXml(xml)).blocks;
    assert.equal(block.name, 'Старый');
    assert.match(block.logicalId.value, /^[a-f0-9-]{36}$/i);
    assert.equal(block.settings.allowMultipleInstances, false);
    assert.equal(block.settings.hasEnableInput, undefined);
    assert.deepEqual(block.inputs.map(pin => pin.name), ['En', 'Value']);
    assert.deepEqual(block.outputs.map(pin => pin.name), ['Out']);
    assert.equal(block.parameters[0].defaultValue, '3');
    assert.equal(block.includes[0].header, 'Arduino.h');
    assert.ok(block.code.declarations.some(part => part.text === '#define LED 13'));
    assert.match(block.code.loop.text, /if\(En\)/);
    assert.match(block.code.setup.text, /pinMode/);
    assert.equal(block.code.functions[0].prototype, 'int twice(int n)');
    assert.match(block.code.functions[0].text, /return n \* 2;/);
  } finally { basic.close(); }
}

function dependencyEvidence() {
  const functionXml = object('CodeUserBlockFunction', null, str('functionBody', 'return;') +
    object('CodeUserBlockFunctionName', 'parsesFunctionName', str('name', 'helper') + str('declare', 'void') + list('parametrs', '')));
  const call = legacyLeaf('Caller', [
    '// helper(1);', 'auto x = "helper(2)";', 'auto s = R"raw(helper(3))raw";',
    'obj.helper(4);', 'obj-&gt;helper(5);', 'Space::helper(6);', 'helper();'
  ].join('\n'));
  const main = legacyLeaf('Provider', '', functionXml);
  const result = clean(parseXml(legacyFolder(call + main)));
  assert.equal(result.dependencies.length, 1);
  assert.equal(result.dependencies[0].target, result.blocks[1].key);
  const ambiguous = parseXml(legacyFolder(call + main + legacyLeaf('Second', '', functionXml)));
  diagnostic(ambiguous, 'AMBIGUOUS_DEPENDENCY', 'warning');
  assert.equal(ambiguous.dependencies[0].target, undefined);
  assert.equal(ambiguous.dependencies[0].candidates.length, 2);
  const shadowed = clean(parseXml(legacyFolder(legacyLeaf('Shadowed', 'auto helper = []{}; helper();') + main)));
  assert.deepEqual(shadowed.dependencies, []);
  const isolated = clean(parseXml(legacyFolder(legacyFolder(call) + legacyFolder(main))));
  assert.deepEqual(isolated.dependencies, []);
  const includes = clean(parseXml(legacyLeaf('Includes', [
    'auto raw = R"delim(', '#include &lt;fake.h&gt;', ')delim";',
    '/* #include &lt;also-fake.h&gt; */', '#include &lt;real.h&gt; // keep this'
  ].join('\n')))).blocks[0].includes;
  assert.deepEqual(includes.map(entry => entry.header), ['real.h']);
  const directory = object('VirtualDirectory', 'directory',
    str('name', 'Library') + list('contents', object('VirtualFile', null,
      str('name', 'blob') + str('extension', '.bin') + object('ByteArray', 'contents', 'a0??'))));
  const damagedLibrary = legacyLeaf('Broken', '').replace(str('name', 'Broken'),
    str('name', 'Broken') + list('userLibraries', object('CodeUserBlockLibrary', null, directory)));
  const broken = parseXml(damagedLibrary);
  diagnostic(broken, 'INVALID_BYTE_ARRAY');
  assert.ok(broken.graph.nodes.some(node => node.type === 'ByteArray' && node.text === 'a0??'));
  assert.equal(broken.blocks[0].libraries[0].directory.entries[0].bytes, undefined);
}

function mqttReference() {
  const filename = process.env.INO2UBI_MQTT_UBL || path.join(root, '..', 'FLProg_reference', 'Reverse', 'MQTT.ubl');
  if (!process.env.INO2UBI_MQTT_UBL && !fs.existsSync(filename)) {
    console.log('SKIP MQTT.ubl: set INO2UBI_MQTT_UBL to the native reference file');
    return;
  }
  const bytes = fs.readFileSync(filename);
  const result = clean(parseBytes(bytes));
  assert.equal(result.source.encoding, 'utf-16le');
  assert.deepEqual(Buffer.from(result.source.bytes), bytes);
  assert.equal(result.tree.name, 'MQTT');
  const [pub, sub, main] = result.blocks;
  assert.deepEqual(result.blocks.map(block => block.sixxId), ['3', '238', '440']);
  assert.equal(result.relatedDefinitions.length, 10);
  assert.equal(result.graph.nodes.length, 2072);
  assert.equal(result.graph.byId.size, 1453);
  assert.equal(result.graph.nodes.filter(node => node.target !== undefined).length, 391);
  const byId = id => result.relatedDefinitions.find(block => block.sixxId === id);
  assert.equal(sub.name, byId('244').name);
  assert.notEqual(sub.logicalId.value, byId('244').logicalId.value);
  assert.equal(pub.inputs[0].owner.key, byId('9').key);
  assert.equal(pub.inputs[0].logicalId.key, byId('9').inputs[0].logicalId.key);
  assert.equal(byId('9').settings.hasEnableInput, undefined);
  assert.equal(byId('73').settings.hasEnableInput, false);
  assert.ok(byId('73').inputs.some(pin => pin.name === 'En'));
  assert.deepEqual(result.blocks.map(block => block.settings.allowMultipleInstances), [true, true, false]);
  assert.equal(pub.code.loop.text, 'pub(Send, Topic, Message, QoS, Retain, qosDelivered, packetId, rTrig);');
  assert.ok(sub.code.loop.text.startsWith('sub('));
  assert.deepEqual(result.dependencies.map(dep => [dep.from, dep.symbol, dep.target]),
    [[pub.key, 'pub', main.key], [sub.key, 'sub', main.key]]);
  for (const dep of result.dependencies) {
    assert.ok(dep.candidates[0].functions.includes(main.code.functions.find(fn => fn.name === dep.symbol).key));
  }
  assert.deepEqual(main.includes.map(include => include.header), ['Ticker.h', 'AsyncMqttClient.h']);
  assert.equal(main.parameters.length, 8);
  const reconnect = main.parameters.find(item => item.name === 'reconnectTime');
  // The external native reference uses 7; the archived Stage188 sample uses 5.
  assert.equal(reconnect.defaultValue, path.basename(filename) === 'MQTT.ubl' ? '7' : '5');
  assert.equal(reconnect.bounds.lower, '2');
  assert.match(reconnect.comment.text, /\p{Script=Cyrillic}/u);
  const retain = main.parameters.find(item => item.name === 'willRetain');
  assert.equal(retain.defaultValue, false);
  assert.equal(retain.defaults.numberDefaultValue, '1');
  assert.equal(main.libraries[0].directory, byId('483').libraries[0].directory);
  const files = entry => entry.entries ? entry.entries.flatMap(files) : [entry];
  const embedded = main.libraries.flatMap(lib => files(lib.directory));
  assert.equal(embedded.length, 78);
  for (const file of embedded) {
    assert.equal(Buffer.from(file.bytes).toString('hex').toUpperCase(), result.graph.nodes[file.contents.key].text);
  }
  const sample = embedded.find(file => file.name === 'FullyFeatured-ESP8266' && file.extension === '.ino');
  assert.match(Buffer.from(sample.bytes).toString(), /#include <ESP8266WiFi\.h>/);
  assert.match(main.code.setup.text, /WiFi\.onStationModeGotIP/);
  console.log('PASS native MQTT.ubl (3 exported blocks, 10 related definitions, 78 byte-exact files, 2 dependencies)');
}

try {
  encodingAndDamage();
  latestProfessional();
  professionalFixtures();
  legacyGenerator();
  dependencyEvidence();
  mqttReference();
  console.log('PASS reverse parser (encodings, XML/SIXX diagnostics, legacy and Professional exports, dependency evidence)');
} finally {
  win.close();
}
