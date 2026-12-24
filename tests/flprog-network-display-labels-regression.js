'use strict';
// Run against an unpacked, unmodified Блоки_FLProg.zip directory:
// node tests/flprog-network-display-labels-regression.js <directory>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, exportBlock } = require('./lib/load');
const { openApp } = require('./lib/ui');
const directory = process.argv[2];
assert.ok(directory, 'Specify the directory containing the original FLProg samples.');
function findFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const filename = path.join(dir, entry.name);
    return entry.isDirectory() ? findFiles(filename) : (/\.ubi$/i.test(entry.name) ? [filename] : []);
  });
}
const files = findFiles(directory).sort();
assert.equal(files.length, 19, 'Expected all 19 original standalone UBI files.');
const win = loadProduction();
let blanks = 0, contacts = 0, params = 0;
let selected;
try {
  for (const filename of files) {
    const bytes = fs.readFileSync(filename);
    const result = win.ino2ubiReverseParser.parse(bytes);
    assert.equal(result.blocks.length, 1, filename);
    const block = result.blocks[0];
    const choice = win.ino2ubiReverseProject.choices(result)[0];
    assert.ok(choice, filename);
    const project = win.ino2ubiReverseProject.project(result, choice, {filename:path.basename(filename),core:'2.0.17'});
    const workspace = project.workspace || project.package.blocks[0].workspace;
    const parsed = win.parseArduinoCode(workspace.source);
    for (const [role, items] of [['input',block.inputs],['output',block.outputs]]) {
      for (const contact of items) {
        const expected = contact.label ?? contact.name;
        assert.ok(workspace.state.variables[contact.name], filename + ':' + contact.name);
        const before = workspace.state.variables[contact.name];
        const after = parsed.variables[contact.name];
        assert.ok(after, filename + ':' + contact.name);
        assert.equal(before.alias, expected, filename + ':' + contact.name);
        assert.equal(after.alias, expected, filename + ':' + contact.name);
        assert.equal(after.role, role);
        assert.equal(after.type, before.type);
        contacts++;
        if (expected === '') blanks++;
      }
    }
    for (const [key, before] of Object.entries(workspace.state.variables)) {
      if (before.role !== 'parameter') continue;
      const after = parsed.variables[key];
      assert.ok(after, filename + ':' + key);
      for (const field of ['alias','role','type','default']) assert.equal(after[field], before[field], filename + ':' + key + ':' + field);
      params++;
    }
    if (path.basename(filename) === 'FLProg_NTP_LocalTime_Professional.ubi') selected = {filename, bytes, workspace};
    console.log('PASS', path.basename(filename));
  }
  assert.equal(blanks, 56, 'Original explicitly empty Professional labels');
  assert.equal(contacts, 178);
  assert.equal(params, 1);
  // A focused parser/generator unit probe, not another imported block fixture.
  // Bare role markers and existing ASCII aliases keep their established meaning.
  const sketch = 'bool Signal; // in:\nint Result; // out:\nint Named; // in: InputValue\nbool Bare; // in\nint Limit = 2; // par: Порог\nvoid setup() {}\nvoid loop() { Result = Signal ? Named + Limit : 0; }';
  const parsed = win.parseArduinoCode(sketch);
  assert.equal(parsed.variables.Signal.alias, '');
  assert.equal(parsed.variables.Result.alias, '');
  assert.equal(parsed.variables.Named.alias, 'InputValue');
  assert.equal(parsed.variables.Bare.alias, 'Bare');
  assert.equal(parsed.variables.Limit.alias, 'Порог');
  assert.equal(win.parseArduinoCode('bool inGo; // in: Разрешение работы\nvoid setup() {}\nvoid loop() {}').variables.inGo.alias, 'inGo');
  const exported = exportBlock(win, sketch, {core:'2.0.17', allowMultiple:false});
  assert.equal(exported.errors.length, 0, JSON.stringify(exported.errors));
  const generated = win.ino2ubiReverseParser.parse(win.ino2ubiProfessional.utf16le(exported.xml)).blocks[0];
  assert.equal(generated.inputs.find(p => p.name === 'Signal').label, '');
  assert.equal(generated.outputs.find(p => p.name === 'Result').label, '');
  assert.equal(generated.inputs.find(p => p.name === 'Named').label, 'InputValue');
  assert.equal(generated.inputs.find(p => p.name === 'Bare').label, 'Bare');
  console.log(`PASS ${files.length} original UBI: ${contacts} contacts, ${blanks} empty labels, ${params} parameters; generated label probe`);
} finally { win.close(); }
(async () => {
  assert.ok(selected);
  const ui = await openApp();
  try {
    const input = ui.$('fileUbi');
    Object.defineProperty(input,'files',{value:[{name:path.basename(selected.filename),arrayBuffer:async()=>Uint8Array.from(selected.bytes).buffer}],configurable:true});
    input.dispatchEvent(new ui.win.Event('change'));
    for(let i=0;i<200 && ui.status().text.includes('Чтение UBI/UBL');i++) await new Promise(r=>setTimeout(r,10));
    if(!ui.$('ubiPicker').hidden) ui.$('btnImportUbi').click();
    assert.equal(ui.status().error,false,ui.status().text);
    function verifyRows(){
      for(const [key, info] of Object.entries(selected.workspace.state.variables)){
        if(!['input','output'].includes(info.role)) continue;
        const row=[...ui.$('varBody').rows].find(r=>r.dataset.key===key);
        assert.ok(row,key);
        assert.equal(row.cells[0].textContent,key);
        assert.equal(row.cells[3].textContent,info.alias,key);
      }
    }
    verifyRows();
    let copied;
    Object.defineProperty(ui.win.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}},configurable:true});
    ui.$('btnCopyReconstructedCode').click();
    for(let i=0;i<100 && copied===undefined;i++) await new Promise(r=>setTimeout(r,10));
    assert.equal(copied,selected.workspace.source);
    const saved=ui.saveProject(); assert.ok(saved,ui.status().text);
    const json=await ui.readText(saved);
    ui.$('btnClear').click();ui.$('status').textContent='';
    await ui.openProjectFile('original-ntp.i2u.json',json);
    verifyRows();
    const native=ui.generate(); assert.ok(native,ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(native)),selected.bytes);
    ui.$('btnClear').click(); ui.code=copied;ui.parse();
    verifyRows();
    console.log('PASS UI: original NTP Professional, copy INO, JSON reopen, byte-identical native export, fresh INO reparse');
  } finally { ui.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
