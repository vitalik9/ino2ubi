'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { loadProduction, exportBlock } = require('./lib/load');
const win = loadProduction(), reverse = win.ino2ubiReverseProject;
const parse = bytes => win.ino2ubiReverseParser.parse(bytes);
const project = model => reverse.project(model, reverse.choices(model)[0], {filename:'SplitBody.ubi',core:'2.0.17'});
const workspace = result => result.workspace || result.package.blocks[0].workspace;
const source = [
  'int channels = 2; // par: channels',
  'bool first; // in: first | visible: channels >= 1',
  'bool second; // in: second | visible: channels >= 2',
  'bool out1; // out: out1 | visible: channels >= 1',
  'bool out2; // out: out2 | visible: channels >= 2',
  'int total = 0;',
  'void setup() { if (channels >= 1) { out1 = false; } if (channels >= 2) { out2 = false; } }',
  'void loop() { bool value = false; if (channels >= 1) { value = first; }',
  'total++; if (channels >= 2) { value = value || second; }',
  'if (channels >= 1) { out1 = value; } if (channels >= 2) { out2 = value; } }'
].join('\n');
function build(code, multiple = false) {
  const result=exportBlock(win,code,{state:win.parseArduinoCode(code),core:'2.0.17',allowMultiple:multiple});
  assert.deepEqual(result.errors,[],result.errors.join('\n'));
  return win.ino2ubiProfessional.utf16le(result.xml);
}
function preview(model, ws, values) {
  const base = reverse.generationPreview(model, model.blocks[0].key, ws, {}, 'ESP32',true,true,true,true,true,true);
  const config = Object.fromEntries(base.parameters.map((param,index)=>[param.key,values[index]]));
  return reverse.generationPreview(model,model.blocks[0].key,ws,config,'ESP32',true,true,true,true,true,true);
}
function check(original, configs, conditions, guards) {
  const model=parse(original), archived=project(model), ws=workspace(archived);
  assert.equal(model.diagnostics.length,0);
  assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)),[]);
  const parsed=win.parseArduinoCode(ws.source);
  assert.equal(parsed.conditions.length,conditions);
  assert.equal(parsed.codeParts.length,0);
  assert.equal((ws.source.match(/if\s*\(\s*(?:channels|ubi_parameter_\d+)\s*>=/g)||[]).length,guards);
  assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(archived.package).bytes),Buffer.from(original));
  const next=parse(build(ws.source,ws.multiple)), after=workspace(project(next));
  assert.equal(next.diagnostics.length,0);
  assert.equal(next.blocks[0].conditions.length,conditions);
  assert.equal(next.blocks[0].code.fragments.length,model.blocks[0].code.fragments.length);
  assert.deepEqual(Array.from(reverse.reconstructionIssues(after.source)),[]);
  for (const values of configs) {
    const a=preview(model,ws,values),b=preview(next,after,values);
    for (const view of [a,b]) assert.equal(view.diagnostics.length,0,view.diagnostics.join('\n'));
    for (const name of ['setup','loop']) {
      const tokens=view=>Array.from(win.cppTokens(win.extractFunctionBody(view.source,name)),token=>token.text);
      assert.deepEqual(tokens(a),tokens(b),name+' '+values);
    }
    assert.deepEqual(Array.from(a.visibility,v=>[v.name,v.active]),Array.from(b.visibility,v=>[v.name,v.active]));
  }
  return model;
}
try {
  const model=check(build(source),[[0],[1],[2]],2,6);
  // Do not infer a generator layout from arbitrary names or placements.
  const conditional=model.blocks[0].code.fragments.find(f=>f.hostSection==='loop'&&f.conditionType==='true');
  conditional.codeName='External conditional fragment';
  const unsafe=workspace(project(model));
  assert.ok(reverse.reconstructionIssues(unsafe.source).length);
  assert.ok(unsafe.state.codeParts.some(part=>part.name==='External conditional fragment'));
  console.log('PASS linked setup/loop, crossing local scope, all configurations, native bytes and unknown layout fallback');
  if (process.argv[2]) {
    check(fs.readFileSync(process.argv[2]),[[0,0],[1,1],[0,10],[10,0],[3,5],[6,3],[10,10]],20,60);
    console.log('PASS original Telegram_20_Channels: 60 guards, 20 conditions, 67 fragments, 7 configurations');
  }
} finally { win.close(); }
