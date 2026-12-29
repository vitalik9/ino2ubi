'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { openApp } = require('./lib/ui');

const filename = process.argv[2] || process.env.INO2UBI_GYVER_UBI;
if (!filename) throw new Error('Укажите путь к оригинальному GyverNTC_(Code_-_Basic).ubi.');
const original = fs.readFileSync(filename);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function openBlock(ui, bytes, name = 'GyverNTC.ubi') {
  const input = ui.$('fileUbi');
  Object.defineProperty(input, 'files', { value: [{ name, arrayBuffer: async () => Uint8Array.from(bytes).buffer }], configurable: true });
  input.dispatchEvent(new ui.win.Event('change'));
  for (let i = 0; i < 200; i++) {
    if (ui.status().text !== 'Чтение UBI/UBL…') break;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  if (!ui.$('ubiPicker').hidden) {
    const options = [...ui.$('ubiChoice').options];
    const selected = options.find(option => option.textContent.includes('Пакет')) || options[0];
    assert.ok(selected);
    ui.$('ubiChoice').value = selected.value;
    ui.$('btnImportUbi').click();
  }
  assert.match(ui.status().text, /Открыта реконструкция/, ui.status().text);
}
async function save(ui) {
  const download = ui.saveProject();
  assert.ok(download, ui.status().text);
  return JSON.parse(await ui.readText(download));
}
function manifest(block) {
  const entries = [];
  function visit(entry, parent) {
    const path = parent + entry.name + (entry.extension ?? '');
    entries.push([entry.type, path, entry.bytes ? hash(entry.bytes) : null]);
    for (const child of entry.entries || []) visit(child, path + '/');
  }
  for (const library of block.libraries) visit(library.directory, '');
  return JSON.stringify(entries);
}

(async () => {
  const ui = await openApp();
  try {
    const w = ui.win, parser = w.ino2ubiReverseParser, reverse = w.ino2ubiReverseProject, pro = w.ino2ubiProfessional;
    const parsed = parser.parse(original);
    assert.equal(parsed.diagnostics.length, 0);
    assert.equal(parsed.blocks.length, 1);
    assert.equal(parsed.blocks[0].libraries.length, 1);
    const expected = manifest(parsed.blocks[0]);
    const libraryMessage = reverse.legacyExportLimits[1];
    await openBlock(ui, original);
    const raw = await save(ui);
    assert.equal(raw.reverseImport.files.length, 7);
    const source = ui.$('codeInput').value;
    assert.ok(source.indexOf('#include <GyverNTC.h>') >= 0);
    assert.ok(source.indexOf('#include <GyverNTC.h>') < source.indexOf('float Temp;'));
    const checks = require('./lib/load').runChecks(w, source, w.parseArduinoCode(source), false, false);
    assert.equal(checks.errors.some(error => error.includes('CPP-INCLUDE-ORDER')), false, JSON.stringify(checks.errors));
    assert.equal(raw.reverseImport.blockers.includes(libraryMessage), false);
    assert.deepEqual(raw.reverseImport.blockers, []);
    assert.equal(reverse.archiveLibraries(raw.reverseImport).length, 1);
    assert.deepEqual(Buffer.from(raw.reverseImport.original, 'base64'), original);
    assert.match(source, /GyverNTC therm\(\s*ubi_parameter_2\s*,\s*ubi_parameter_3\s*,\s*ubi_parameter_4\s*,\s*ubi_parameter_5\s*,\s*ubi_parameter_6\s*\)/);
    assert.match(source, /\/\/GyverNTC therm\( Аналоговый вход/);
    const saved = raw;
    assert.equal(ui.$('ubiExportRestriction').hidden, true);
    const unchanged = ui.generate();
    assert.ok(unchanged,ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(unchanged)),original);
    assert.equal(ui.$('btnFullAddVariable').disabled,true);
    assert.match(ui.$('btnFullAddVariable').title,/встроенных библиотек/);
    function editCode() {
      const before=ui.$('codeInput').value;
      ui.code=before.replace('Temp = therm.getTempAverage();','Temp = therm.getTempAverage() + 1.0;');
      assert.notEqual(ui.$('codeInput').value,before);
      ui.parse(); assert.equal(ui.status().error,false,ui.status().text);
    }
    async function exportAndCheck() {
      const download = ui.generate();
      assert.ok(download, ui.status().text + '\n' + ui.diagnostics());
      const bytes = await ui.readBytes(download);
      const result = parser.parse(bytes);
      assert.equal(result.format, 'professional');
      assert.equal(result.diagnostics.length, 0, JSON.stringify(result.diagnostics));
      assert.equal(result.blocks.length, 1);
      assert.equal(result.tree.shared.externalLibraries.length, 1);
      assert.equal(result.blocks[0].externalLibraryIds[0].value, result.tree.shared.externalLibraries[0].logicalId.value);
      assert.equal(manifest(result.blocks[0]), expected);
      assert.equal(result.blocks[0].outputs.length, 1);
      assert.equal(result.blocks[0].parameters.length, 5);
      assert.deepEqual(Array.from(result.blocks[0].parameters, p => p.name), Array.from(parsed.blocks[0].parameters, p => p.name));
      return bytes;
    }
    editCode();
    const exported = await exportAndCheck();
    assert.deepEqual(Buffer.from(await exportAndCheck()),Buffer.from(exported));
    const editedSaved=await save(ui);
    ui.$('btnClear').click();
    await ui.openProjectFile('GyverNTC_edited.i2u.json',JSON.stringify(editedSaved));
    assert.equal(ui.status().error,false,ui.status().text);
    assert.deepEqual(Buffer.from(await exportAndCheck()),Buffer.from(exported));

    // An older JSON containing the historical library-only blocker can be
    // opened without re-import; the archived source remains authoritative.
    saved.reverseImport.blockers.push(libraryMessage);
    ui.$('btnClear').click();
    await ui.openProjectFile('GyverNTC_old.i2u.json', JSON.stringify(saved));
    assert.equal(ui.status().error, false, ui.status().text);
    const reopened = await save(ui);
    assert.equal(reopened.reverseImport.blockers.includes(libraryMessage), false);
    assert.equal(reopened.reverseImport.original, saved.reverseImport.original);
    const oldUnchanged=ui.generate();
    assert.ok(oldUnchanged,ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(oldUnchanged)),original);

    const corruptIndex = JSON.parse(JSON.stringify(reopened.reverseImport));
    corruptIndex.files.pop();
    assert.throws(() => reverse.archiveLibraries(corruptIndex), /Не удалось однозначно/);
    const corruptSelection = JSON.parse(JSON.stringify(reopened.reverseImport));
    corruptSelection.blocks[0].key = 999999;
    corruptSelection.files = [];
    assert.throws(() => reverse.archiveLibraries(corruptSelection), /не соответствуют/);
    const blocked = reverse.restoreStandaloneLibraryArchive({ ...corruptIndex, blockers: [libraryMessage] });
    assert.ok(blocked.blockers.includes(libraryMessage));

    // Re-opening the generated Professional with a bundled library must
    // follow the existing native preservation path, not rebuild the package.
    await openBlock(ui, exported, 'GyverNTC_Professional.ubi');
    const preserved = ui.generate();
    assert.ok(preserved, ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(preserved)), Buffer.from(exported));
    assert.deepEqual(fs.readFileSync(filename), original);

    // Ordinary new INO still exports without creating spurious libraries.
    ui.$('btnClear').click();
    ui.code = 'int Result; // out\nvoid setup() {}\nvoid loop() { Result = 42; }';
    ui.parse();
    const simple = ui.generate();
    assert.ok(simple, ui.status().text);
    const normal = parser.parse(await ui.readBytes(simple));
    assert.equal(normal.diagnostics.length, 0);
    assert.equal(normal.tree.shared.externalLibraries.length, 0);
    assert.equal(normal.blocks[0].externalLibraryIds.length, 0);
    if (process.env.INO2UBI_LIBRARY_TEST_OUTPUT) fs.writeFileSync(process.env.INO2UBI_LIBRARY_TEST_OUTPUT, exported);
    console.log('PASS embedded library transfer: original 7 files, unchanged Basic bytes, edited Professional export, stable identity, JSON reopening, invalid index rejection, native Professional re-export, ordinary INO');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
