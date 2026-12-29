'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {root,loadProduction,exportBlock} = require('./lib/load');
const {openApp} = require('./lib/ui');
const sample = path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes = fs.readFileSync(sample);
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node=>node.blocks ? leaves(node.blocks) : [node]);
const parameters = entries => entries.flatMap(entry=>entry.kind==='parameter' ? [entry] : parameters(entry.items || []));
const cases = [['15.03.',1],['15.04.',1],['1.9.',14]];
const metadata = line=>line.startsWith('// INO2UBI_NATIVE_OUTPUTS_V1 ');

function charChoices(model,parameter) {
  return Array.from(parameter.form.choices,choice=>{
    const graph=model.graph.nodes;
    const field=graph[choice.key].children.map(key=>graph[key]).find(node=>node.name==='value');
    return [graph[field.target ?? field.key].type,choice.value,choice.text,choice.isDefault];
  });
}

function testSamples(win) {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject, writer=win.ino2ubiNativePackage;
  const catalogue=reader.parse(bytes);
  let restored=0, normal=0;
  for (const [prefix,count] of cases) {
    const block=catalogue.blocks.find(item=>item.name.startsWith(prefix));
    const {result,option}=reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===block.key));
    const pkg=reverse.project(result,option,{filename:'test.ubl',core:'2.0.17'}).package;
    const node=leaves(pkg.blocks)[0], native=result.blocks[0];
    const ordinary=node.workspace.source;
    const full=(config={})=>reverse.generationPreview(result,node.id,node.workspace,config,'ESP32',true,true,true,true,true,true);
    const preview=full();
    const source=prefix==='15.03.' ? ordinary : preview.source;
    const parsed=win.parseArduinoCode(source);
    assert.equal(parsed.nativeOutputBindings.length,count);
    assert.deepEqual(plain(reverse.portableOutputErrors(parsed,parsed,source)),[]);
    assert.ok(parsed.nativeOutputBindings.every(binding=>!parsed.defines.some(item=>item.name===binding.accessor)));
    const converted=exportBlock(win,source,{name:'OutputRoundtrip',state:parsed,core:'2.0.17',allowMultiple:false});
    assert.deepEqual(plain(converted.errors),[],JSON.stringify(converted.errors));
    const checked=reader.parse(win.ino2ubiProfessional.utf16le(converted.xml));
    assert.deepEqual(plain(checked.diagnostics),[]);
    const generated=checked.blocks[0];
    if (prefix==='15.03.') {
      for (const [name,values] of [['ubi_parameter_12',['D','T','A']],['ubi_parameter_13',['H','D','A']]]) {
        const info=parsed.variables[name];
        const original=parameters(native.parameters).find(item=>item.name===info.alias);
        const emitted=parameters(generated.parameters).find(item=>item.name===info.alias);
        assert.equal(info.type,'char');
        assert.equal(info.default,"'A'");
        assert.ok(original && emitted,`Missing native parameter ${name}`);
        assert.equal(emitted.dataType.type,original.dataType.type);
        const choices=charChoices(result,original);
        assert.deepEqual(choices.map(([type,value])=>[type,value]),values.map(value=>['String',value]));
        assert.deepEqual(charChoices(checked,emitted),choices);
      }
      const saved=plain(pkg.reverseImport);
      assert.equal(saved.nativeContainerCharChoices,true);
      assert.equal(leaves(writer.inspect(saved).baseline.blocks)[0].workspace.state.variables.ubi_parameter_12.nativeCharChoices,true);
      const oldChoices=reverse.project(result,{...option,nativeContainerCharChoices:false},{filename:'old.ubl',core:'2.0.17'}).package;
      assert.equal(oldChoices.reverseImport.nativeContainerCharChoices,undefined);
      assert.deepEqual(Buffer.from(writer.build(plain(oldChoices)).bytes),Buffer.from(result.source.bytes));
    }
    const outputs=generated.outputs.filter(item=>item.hasVariable===false);
    assert.equal(outputs.length,count);
    assert.equal(generated.outputs.filter(item=>item.hasVariable===true).length,native.outputs.filter(item=>item.hasVariable===true).length);
    const reconstructed=reverse.project(checked,reverse.choices(checked)[0],{filename:'new.ubi',core:'2.0.17'});
    const after=(reconstructed.workspace || leaves(reconstructed.package.blocks)[0].workspace).state;
    for (const binding of parsed.nativeOutputBindings) {
      const nativeName=parsed.nativeContainerPlan?.block.variables[binding.name]?.nativeName ?? binding.name;
      const port=outputs.find(item=>item.name===nativeName);
      const before=parsed.variables[binding.name], roundtrip=after.nativeOutputBindings.find(item=>item.key===port?.key);
      assert.ok(port && roundtrip);
      assert.equal(port.label,before.alias);
      assert.equal(after.variables[roundtrip.name].type,before.type);
      assert.equal(roundtrip.expression,binding.expression);
      assert.equal(roundtrip.conditionType,binding.conditionType);
      assert.equal(roundtrip.condition,binding.condition);
      assert.ok(port.code.some(token=>token.tag?.kind==='contact' || token.tag?.kind==='instance-uuid'));
      if (binding.condition) {
        const condition=after.conditions.find(item=>item.name===binding.condition);
        assert.deepEqual(plain(condition),plain(parsed.conditions.find(item=>item.name===binding.condition)));
      }
    }
    assert.deepEqual(Buffer.from(writer.build(plain(pkg)).bytes),Buffer.from(result.source.bytes));
    const previous=reverse.project(result,{...option,nativeOutputRoundtrip:false},{filename:'old.ubl',core:'2.0.17'}).package;
    assert.deepEqual(Buffer.from(writer.build(plain(previous)).bytes),Buffer.from(result.source.bytes));
    const withoutMetadata=source.split('\n').filter(line=>!metadata(line)).join('\n');
    const first=parsed.nativeOutputBindings[0];
    const damaged=source.replace(first.line,first.line+' modified');
    const outputOnly=code=>code.split('\n').filter(line=>!/^\/\/ INO2UBI_CONTAINER_(?:REQUIRED$|V1 )/.test(line)).join('\n');
    if (parsed.nativeContainerPlan?.complete) {
      assert.throws(()=>win.parseArduinoCode(withoutMetadata),/Изменён интерфейс нативного контейнера/);
      assert.throws(()=>win.parseArduinoCode(damaged),/Метаданные нативного контейнера изменены/);
    }
    assert.ok(exportBlock(win,outputOnly(withoutMetadata),{core:'2.0.17'}).errors.some(error=>error.includes('метаданные')));
    assert.ok(exportBlock(win,outputOnly(damaged),{core:'2.0.17'}).errors.length);
    if (prefix==='1.9.') {
      const incomplete=win.parseArduinoCode(ordinary);
      assert.equal(reverse.portableOutputErrors(incomplete,incomplete,ordinary).filter(message=>message.includes('нет объявления shed')).length,14);
      assert.ok(exportBlock(win,ordinary,{core:'2.0.17'}).errors.length);
      const filter=preview.parameters.find(item=>item.name.includes('Фильтр бегущего среднего'));
      const missing=full({[filter.key]:'0'});
      assert.ok(exportBlock(win,missing.source,{core:'2.0.17'}).errors.length);
    } else if (prefix==='15.04.') {
      assert.equal(parsed.nativeOutputBindings[0].expression,'extEN');
      assert.ok(parsed.nativeArrayPlan);
      assert.ok(exportBlock(win,ordinary,{core:'2.0.17'}).errors.some(error=>error.includes('INO-RECONSTRUCTION-INCOMPLETE')));
    } else {
      const used=source.replace('void setup() {','void setup() {\n  (void)'+first.accessor+'();');
      if (parsed.nativeContainerPlan?.complete)
        assert.throws(()=>win.parseArduinoCode(used),/Метаданные нативного контейнера изменены/);
      assert.ok(exportBlock(win,outputOnly(used),{core:'2.0.17'}).errors.some(error=>error.includes('вне определения')));
      const complete=exportBlock(win,preview.source,{core:'2.0.17',allowMultiple:false});
      assert.deepEqual(plain(complete.errors),[]);
    }
    restored+=outputs.length;
    normal+=generated.outputs.filter(item=>item.hasVariable).length;
    console.log(`PASS ${prefix} ${outputs.length} expression outputs; original graph preserved`);
  }
  assert.equal(restored,16);
  assert.equal(normal,6);
  const ordinary='#define ubi_read_value() (1)\nint result; // out: result\nvoid setup() {}\nvoid loop() { result = ubi_read_value(); }';
  const plainState=win.parseArduinoCode(ordinary);
  assert.equal(plainState.nativeOutputBindings,undefined);
  assert.ok(plainState.defines.some(item=>item.name==='ubi_read_value'));
  const converted=exportBlock(win,ordinary,{core:'2.0.17'});
  assert.deepEqual(plain(converted.errors),[]);
  assert.equal(reader.parse(win.ino2ubiProfessional.utf16le(converted.xml)).blocks[0].outputs[0].hasVariable,true);
  const duplicates='int first; // out: same\nint second; // out: same\nvoid setup() {}\nvoid loop() {}';
  assert.ok(exportBlock(win,duplicates,{core:'2.0.17'}).errors.some(error=>error.includes('Повторяются названия')));
  console.log('PASS ordinary user macro and ordinary output');
}

async function testUI() {
  const ui=await openApp();
  try {
    const {win,$}=ui;
    for (const [prefix,count] of cases) {
      Object.defineProperty($('fileUbi'),'files',{value:[{name:path.basename(sample),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
      const choice=Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith(prefix));
      assert.ok(choice);
      $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
      $(prefix==='15.03.' ? 'btnCodeReconstruction' : 'btnCodeGeneration').click();
      let copied;
      Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}},configurable:true});
      $('btnCopyReconstructedCode').click();
      assert.ok(copied?.includes('INO2UBI_NATIVE_OUTPUTS_V1'));
      $('btnClear').click(); $('status').textContent='';
      ui.code=copied; ui.setEn(false); ui.setMultiple(false); ui.parse();
      assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
      const saved=await ui.readText(ui.saveProject());
      $('btnClear').click(); $('status').textContent='';
      await ui.openProjectFile('outputs.i2u.json',saved);
      assert.equal(ui.status().error,false,ui.status().text);
      const download=ui.generate();
      assert.ok(download,ui.status().text+' '+ui.diagnostics());
      const result=win.ino2ubiReverseParser.parse(await ui.readBytes(download));
      assert.deepEqual(plain(result.diagnostics),[]);
      assert.equal(result.blocks[0].outputs.filter(item=>!item.hasVariable).length,count);
      $('btnClear').click(); $('status').textContent='';
      console.log(`PASS UI copy, parse, JSON and new UBI ${prefix}`);
    }
  } finally {ui.close();}
}

(async()=>{
  const win=loadProduction();
  try {testSamples(win);} finally {win.close();}
  await testUI();
})().catch(error=>{console.error(error);process.exitCode=1;});
