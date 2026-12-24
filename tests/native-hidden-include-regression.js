'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, root } = require('./lib/load');
const win = loadProduction();
const { ino2ubiReverseParser: reader, ino2ubiReverseProject: reverse, ino2ubiNativePackage: writer } = win;
const plain = value => JSON.parse(JSON.stringify(value));
const parse = bytes => reader.parse(bytes);
const project = (r, choice = reverse.choices(r)[0]) => reverse.project(r, choice, { filename: 'hidden.ubi', core: '2.0.17' }).package;
const doc = r => new win.DOMParser().parseFromString(r.source.xml, 'application/xml');
const encode = d => win.ino2ubiProfessional.utf16le(new win.XMLSerializer().serializeToString(d));
const find = (node, name) => [...node.children].find(e => e.getAttribute('sixx.name') === name);
const check = (r) => {
  assert.equal(r.diagnostics.length, 0);
  assert.equal(writer.protectedProfessional(r), true);
  const p = project(r);
  assert.equal(p.reverseImport.blockers.length, 0);
  const output = writer.build(plain(p));
  assert.equal(output.extension, 'ubi');
  const back = parse(output.bytes);
  assert.equal(back.diagnostics.length, 0);
  assert.deepEqual(plain(back.graph.nodes), plain(r.graph.nodes));
  assert.deepEqual(plain(back.tree), plain(r.tree));
  const bad = plain(p);
  bad.name += '_changed';
  assert.throws(() => writer.build(bad), /только для чтения/);
};
try {
  const baseline = parse(fs.readFileSync(path.join(root, 'examples/stage17/MatrixIsolation.ubi')));
  assert.equal(writer.protectedProfessional(baseline), false);
  const d = doc(baseline);
  const parts = [...d.getElementsByTagName('sixx.object')].filter(e => e.getAttribute('sixx.type') === 'UserCodeMultiBlockCodePartsInstance');
  const target = parts.find(e => find(e, 'codeName')?.textContent === 'Библиотеки') || parts[0];
  const flag = find(target, 'isNotViewInclude');
  assert.ok(flag);
  // A pooled False reference must not be mutated globally. Replace only this slot.
  const hidden = d.createElement('sixx.object');
  hidden.setAttribute('sixx.name', 'isNotViewInclude');
  hidden.setAttribute('sixx.type', 'True');
  // Retain an existing ID if the field is an owned object, but leave shared
  // scalar pools alone by requiring this fixture to use a reference or no ID.
  if (flag.hasAttribute('sixx.id')) {
    const id = flag.getAttribute('sixx.id');
    assert.ok(![...d.getElementsByTagName('sixx.object')].some(e => e.getAttribute('sixx.idref') === id));
    hidden.setAttribute('sixx.id', id);
  }
  hidden.textContent = 'true';
  flag.replaceWith(hidden);
  const synthetic = parse(encode(d));
  assert.ok(synthetic.blocks.some(b => b.code.fragments.some(f => f.isNotViewInclude)));
  check(synthetic);
  const broken = doc(synthetic);
  const reference = [...broken.getElementsByTagName('sixx.object')].find(e => e.hasAttribute('sixx.idref'));
  reference.setAttribute('sixx.idref', 'missing_hidden_include_test');
  const invalid = parse(encode(broken));
  assert.ok(invalid.diagnostics.some(e => e.severity === 'error'));
  assert.equal(writer.recognize(invalid, invalid.blocks.map(b => b.key)), false);
  if (process.argv[2]) {
    const actual = parse(fs.readFileSync(process.argv[2]));
    check(actual);
    assert.equal(actual.blocks.length, 9);
    assert.ok(reverse.choices(actual).every(c => c.keys.length === 9));
    const selected = project(actual, reverse.choices(actual)[1]);
    assert.equal(selected.reverseImport.blocks.length, 9);
    assert.equal(writer.build(plain(selected)).extension, 'ubi');
    console.log('PASS Fast Bot: nine blocks, identical SIXX graph and tree, complete selection');
  }
  console.log('PASS hidden include: ordinary generation unchanged, protected native export, broken references rejected');
} finally { win.close(); }
