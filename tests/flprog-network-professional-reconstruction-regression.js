'use strict';
// Only the original UBI/UBL supplied in Блоки_FLProg.zip are used.
// node tests/flprog-network-professional-reconstruction-regression.js <unpacked directory>
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadProduction, exportBlock } = require('./lib/load');
const directory = process.argv[2];
assert.ok(directory, 'Specify the directory containing the original FLProg samples.');
const files = new Map(fs.readdirSync(directory, {recursive:true}).filter(f => /\.(ubi|ubl)$/i.test(f))
  .map(f => [path.basename(f), path.join(directory, f)]));
const names = ['FLProg_Network_MQTT_Core_Professional.ubi','FLProg_Network_MQTT_Publish_Professional.ubi',
  'FLProg_Network_MQTT_Subscribe_Professional.ubi','FLProg_NTP_LocalTime_Professional.ubi'];
const win = loadProduction();
const {ino2ubiReverseParser:reader,ino2ubiReverseProject:reverse,ino2ubiNativePackage:native}=win;
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const normalize = text => text.replace(/\r\n?/g,'\n');
const original = name => {
  assert.ok(files.has(name),name);
  const bytes = fs.readFileSync(files.get(name));
  const result = reader.parse(bytes);
  assert.equal(result.diagnostics.length,0,name);
  const choice = reverse.choices(result)[0];
  assert.ok(choice,name);
  return {bytes,result,choice,settings:{filename:name,core:'2.0.17'}};
};
const compareContacts = (a,b) => {
  for (const field of ['inputs','outputs']) {
    const get = items => plain(items.map(item=>[item.name,item.label,item.dataType?.type])).sort((x,y)=>x[0].localeCompare(y[0]));
    assert.deepEqual(get(a[field]),get(b[field]),field);
  }
};
try {
  for (const name of names) {
    const {bytes,result,choice,settings}=original(name);
    assert.equal(result.format,'professional'); assert.equal(result.blocks.length,1);
    const block=result.blocks[0];
    const project=reverse.project(result,choice,settings).package;
    const ws=leaves(project.blocks)[0].workspace;
    assert.equal(project.reverseImport.standaloneCodeProjection,true,name);
    assert.deepEqual(plain(ws.state.nativeMainFragments).sort((a,b)=>a-b),plain(block.code.fragments.map(f=>f.key)).sort((a,b)=>a-b));
    assert.equal(ws.state.codeParts.length,0,'No duplicate projected fragments');
    const symbols = new Map([...block.inputs,...block.outputs].map(c=>[c.key,c.name]));
    const fragmentText = f => normalize(f.tokens.map(t=>{
      if(t.kind==='text') return t.text;
      assert.equal(t.tag.kind,'contact'); assert.ok(symbols.has(t.tag.target.key));
      return symbols.get(t.tag.target.key);
    }).join(''));
    const order=['start','insert','stop','neitral'];
    const section = s => block.code.fragments.filter(f=>f.hostSection===s).sort((a,b)=>order.indexOf(a.hostPosition)-order.indexOf(b.hostPosition)).map(fragmentText).join('\n');
    const expectedLoop=section('loop').trim();
    assert.ok(expectedLoop.length>0);
    assert.equal(win.extractFunctionBody(ws.source,'loop').trim(),expectedLoop,name+': complete native Loop with contact references');
    assert.equal(win.extractFunctionBody(ws.source,'setup').trim(),section('setup').trim(),name+': Setup');
    const header=section('declare').trim();
    assert.ok(ws.source.includes(header),name+': native Declare');
    assert.equal(ws.source.indexOf(header),ws.source.lastIndexOf(header),name+': duplicated Declare');
    const parsed=win.parseArduinoCode(ws.source);
    assert.equal(Object.keys(parsed.variables).length,block.inputs.length+block.outputs.length+block.parameters.length);
    for (const [role,contacts] of [['input',block.inputs],['output',block.outputs]]) {
      for (const contact of contacts) {
        const actual=parsed.variables[contact.name], before=ws.state.variables[contact.name];
        assert.ok(actual,name+': '+contact.name);
        assert.equal(actual.role,role);assert.equal(actual.alias,contact.label??contact.name);assert.equal(actual.type,before.type);
      }
    }
    // A fresh ordinary INO import; never pass the saved native state to the generator.
    const exported=exportBlock(win,ws.source,{name:ws.name,allowMultiple:ws.multiple,core:settings.core});
    assert.deepEqual(plain(exported.errors),[],name);
    const reimported=reader.parse(win.ino2ubiProfessional.utf16le(exported.xml));
    assert.equal(reimported.diagnostics.length,0,name);
    compareContacts(block,reimported.blocks[0]);
    assert.ok(reimported.blocks[0].code.fragments.some(f=>f.hostSection==='loop'&&f.tokens.length>0));
    // Native export of both the new projection and a JSON using the old projection.
    const old=reverse.project(result,{...choice,standaloneCodeProjection:false},settings).package;
    assert.equal(old.reverseImport.standaloneCodeProjection,undefined);
    assert.ok(leaves(old.blocks)[0].workspace.state.codeParts.length>0);
    for (const variant of [project,old]) {
      const restored=plain(variant);
      assert.ok(native.inspect(restored.reverseImport).baseline,name+': archived baseline');
      assert.deepEqual(Buffer.from(native.build(restored).bytes),bytes,name+': unchanged native archive');
    }
    console.log('PASS',name,expectedLoop.length,'Loop chars; native and newly generated UBI; legacy projection JSON');
  }
  // Dynamic #include constructed by a native parameter is not a literal header.
  // Keep the original fragments available and announce the incomplete INO.
  {
    const {bytes,result,choice,settings}=original('FLProg_WebUI_Start.ubi');
    const project=reverse.project(result,choice,settings).package;
    assert.equal(project.reverseImport.standaloneCodeProjection,undefined);
    assert.ok(project.reverseImport.notices.some(n=>n.includes('Полная реконструкция INO недоступна')));
    assert.equal(leaves(project.blocks)[0].workspace.state.codeParts.length,2);
    assert.deepEqual(Buffer.from(native.build(plain(project)).bytes),bytes);
    console.log('PASS WebUI Start: dynamic native include is not flattened; original UBI preserved');
  }
  // The supplied multi-block UBL stays outside the standalone projection.
  {
    const {result,choice,settings}=original('FLProg_WebUI_Universal_Blocks.ubl');
    const project=reverse.project(result,choice,settings).package;
    const old=reverse.project(result,{...choice,standaloneCodeProjection:false},settings).package;
    assert.equal(project.reverseImport.standaloneCodeProjection,undefined);
    assert.deepEqual(plain(project),plain(old));
    console.log('PASS WebUI UBL: existing multi-block reconstruction unchanged');
  }
} finally { win.close(); }
