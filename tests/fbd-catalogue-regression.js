'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, root } = require('./lib/load');
const { openApp } = require('./lib/ui');
const plain = x => JSON.parse(JSON.stringify(x));
const obj = (type, name, text = '', id) => '<sixx.object sixx.type="' + type + '"' +
  (name ? ' sixx.name="' + name + '"' : '') + (id ? ' sixx.id="' + id + '"' : '') + '>' + text + '</sixx.object>';
const str = (name, value) => obj('String', name, value);
const list = (name, content = '') => obj('OrderedCollection', name, content);
const ref = (name, id) => '<sixx.object' + (name ? ' sixx.name="' + name + '"' : '') + ' sixx.idref="' + id + '"/>';
const fbd = (extra = '') => obj('BlocksLibraryElement', null, obj('FBDUserBlock', 'typeClass',
  str('name', 'FBD probe') + str('label', 'FBD probe') + extra, 'fbd'), 'fbd-wrapper');
const code = (name, extra = '') => obj('BlocksLibraryElement', null, obj('CodeUserBlock', 'typeClass',
  str('name', name) + str('label', name) + obj('False', 'hasEnableInput') + obj('False', 'notCanManyUse') +
  obj('CodeUserBlockDeclareCodePart', 'declareCodePart', list('code', '')) +
  obj('CodeUserBlockSetupCodePart', 'setupCodePart', str('code', '')) +
  obj('CodeUserBlockLoopCodePart', 'loopCodePart', str('code', 'delay(1);')) +
  obj('CodeUserBlockFunctuinCodePart', 'functionCodePart', list('code')) + extra, name + '-block'), name + '-wrapper');
const catalogue = entries => obj('BlocksLibraryGroup', null,
  obj('UserBlockFolderDescriptor', 'typeClass', str('name', 'FBD sample')) + list('elements', entries), 'catalogue');
const fixture = Buffer.from(catalogue(code('Alpha') + fbd() + code('Beta')));
const optionsFor = (w, bytes) => {
  const r = w.ino2ubiReverseParser.parse(bytes);
  assert.deepEqual(plain(r.diagnostics), []);
  return [r, w.ino2ubiReverseProject.choices(r)];
};
function apiTests() {
  const w = loadProduction();
  w.TextDecoder = TextDecoder;
  try {
    const reader = w.ino2ubiReverseParser, reverse = w.ino2ubiReverseProject, native = w.ino2ubiNativePackage;
    const [r, options] = optionsFor(w, fixture);
    assert.equal(r.format, 'legacy');
    assert.deepEqual(plain(r.blocks.map(b => b.name)), ['Alpha', 'Beta']);
    assert.equal(r.opaqueBlocks.length, 1);
    assert.equal(r.tree.items[1].kind, 'opaque');
    assert.equal(options.length, 3);
    const make = (source, choice) => reverse.project(source, choice, {filename:'sample.ubl', core:'2.0.17'}).package;
    const full = make(r, options[0]);
    assert.equal(full.blocks.length, 2);
    assert.equal(native.inspect(full.reverseImport).mode, 'opaque');
    assert.deepEqual(plain(full.reverseImport.blockers), []);
    assert.ok(full.reverseImport.notices.some(n => n.includes('FBD пропущены')));
    const output = native.build(plain(full));
    assert.equal(output.extension, 'ubl');
    assert.deepEqual(Buffer.from(output.bytes), fixture);
    assert.deepEqual(plain(reader.parse(output.bytes).graph.nodes), plain(r.graph.nodes));
    const edited = plain(full);
    edited.blocks[0].workspace.source += '\n// edited';
    assert.throws(() => native.build(edited), /только без правок/);
    const deleted = plain(full); deleted.blocks.pop();
    assert.throws(() => native.build(deleted), /только для чтения/);
    for (const c of options.slice(1)) {
      const scoped = reverse.select(r, c);
      assert.equal(scoped.result.opaqueBlocks.length, 0);
      assert.equal(scoped.result.blocks.length, 1);
      const p = make(r, c);
      assert.equal(native.build(plain(p)).extension, 'ubi');
    }
    const only = reader.parse(Buffer.from(catalogue(fbd())));
    assert.equal(only.blocks.length, 0);
    assert.equal(reverse.choices(only).length, 0);
    assert.deepEqual(plain(only.diagnostics), []);
    // Ignored FBD internals do not cause false reconstruction failures.
    const ignored = reader.parse(Buffer.from(catalogue(code('Alpha') + fbd(obj('CodeUserBlock', 'history', '', 'history')))));
    assert.equal(ignored.diagnostics.length, 0);
    assert.equal(ignored.relatedDefinitions.length, 0);
    // SIXX validation applies to the original graph, including ignored FBD.
    for (const [extra, expected] of [[ref('broken', 'missing'), 'MISSING_REFERENCE'],
      [obj('String', 'duplicate', 'x', 'Alpha-block'), 'DUPLICATE_ID']]) {
      const bad = reader.parse(Buffer.from(catalogue(code('Alpha') + fbd(extra))));
      assert.ok(bad.diagnostics.some(d => d.code === expected && d.severity === 'error'));
      assert.equal(reverse.choices(bad).length, 0);
      assert.equal(native.recognize(bad, bad.blocks.map(b => b.key)), false);
    }
    const unknown = reader.parse(Buffer.from(catalogue(code('Alpha') + fbd().replace('FBDUserBlock','UnknownUserBlock'))));
    assert.ok(unknown.diagnostics.some(d => d.code === 'UNEXPECTED_TYPE' && d.severity === 'error'));
    const [linked, linkedOptions] = optionsFor(w, Buffer.from(catalogue(code('Alpha', ref('dependency','fbd')) + fbd())));
    assert.throws(() => reverse.select(linked, linkedOptions[1]), /за пределы контейнера|целостность/);
    // Preserve a Professional + FBD catalogue, and the existing mixed Code path.
    const pro = reader.parse(fs.readFileSync(path.join(root, 'examples/stage17/MatrixIsolation.ubi')));
    const proXml = pro.source.xml.replace(/^<\?xml[^?]*\?>\s*/, '');
    for (const entries of [proXml + fbd(), code('Alpha') + proXml + fbd()]) {
      const [mixed, choices] = optionsFor(w, Buffer.from(catalogue(entries)));
      const p = make(mixed, choices[0]);
      assert.equal(native.inspect(p.reverseImport).mode, 'opaque');
      assert.deepEqual(Buffer.from(native.build(plain(p)).bytes), Buffer.from(catalogue(entries)));
      assert.ok(choices.slice(1).some(c => reverse.select(mixed, c).result.format === 'professional'));
    }
    console.log('PASS FBD catalogue: full exact export, Code-only choices, independent native extraction, Professional and mixed, no FBD projection, damage and cross-FBD links rejected');
    if (process.argv[2]) {
      const bytes = fs.readFileSync(process.argv[2]);
      const [actual, choices] = optionsFor(w, bytes);
      assert.equal(actual.blocks.length, 4);
      assert.equal(actual.opaqueBlocks.length, 1);
      assert.equal(choices.length, 5);
      assert.deepEqual(Buffer.from(native.build(plain(make(actual, choices[0]))).bytes), bytes);
      for (const c of choices.slice(1)) {
        const scoped = reverse.select(actual,c);
        assert.equal(scoped.result.blocks.length, 1);
        assert.equal(scoped.result.opaqueBlocks.length, 0);
        const p = make(actual,c);
        if (!p.reverseImport.blockers.length) assert.equal(native.build(plain(p)).extension,'ubi');
        else console.log('Existing standalone reconstruction restriction:', p.reverseImport.blockers.join('; '));
      }
      assert.deepEqual(fs.readFileSync(process.argv[2]), bytes);
      console.log('PASS real Погода.ubl: four Code choices, one ignored FBD, byte-identical full export, four independent verified source containers');
    }
  } finally { w.close(); }
}
async function uiTest(bytes, filename, expected) {
  const ui = await openApp();
  try {
    const input = ui.$('fileUbi');
    Object.defineProperty(input,'files',{value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    input.dispatchEvent(new ui.win.Event('change'));
    for(let i=0;i<100&&ui.$('ubiPicker').hidden;i++) await new Promise(r=>setTimeout(r,10));
    assert.equal(ui.status().error,false,ui.status().text);
    assert.match(ui.status().text,/FBD пропущено: 1/);
    assert.equal([...ui.$('ubiChoice').options].filter(o=>o.textContent.includes('FBD пропущен')&&o.disabled).length,1);
    assert.equal([...ui.$('ubiChoice').options].filter(o=>!o.disabled).length,expected);
    ui.$('ubiChoice').value='0'; ui.$('btnImportUbi').click();
    assert.equal(ui.$('ubiPicker').hidden,true,ui.status().text);
    assert.equal(ui.$('codeInput').readOnly,true);
    const output=ui.generate(); assert.ok(output,ui.status().text);
    assert.match(output.name,/\.ubl$/);
    assert.deepEqual(Buffer.from(await ui.readBytes(output)),bytes);
    const save=ui.saveProject(); assert.ok(save,ui.status().text);
    const saved=await ui.readText(save);
    await ui.openProjectFile('fbd.i2u.json',saved);
    assert.equal(ui.status().error,false,ui.status().text);
    const restored=ui.generate(); assert.ok(restored,ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(restored)),bytes);
    console.log('PASS UI import, export, project reload:',filename);
  } finally {ui.close();}
}
(async()=>{apiTests();await uiTest(fixture,'fbd.ubl',3);if(process.argv[2]) await uiTest(fs.readFileSync(process.argv[2]),path.basename(process.argv[2]),5);})().catch(e=>{console.error(e);process.exitCode=1;});
