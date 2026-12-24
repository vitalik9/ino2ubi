'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadProduction,exportBlock}=require('./lib/load');
const plain=value=>JSON.parse(JSON.stringify(value));
const leaves=nodes=>nodes.flatMap(node=>node.blocks?leaves(node.blocks):[node]);
const sample=path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
const win=loadProduction();

try {
  const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject, writer=win.ino2ubiNativePackage;
  const catalogue=reader.parse(fs.readFileSync(sample));
  const target=catalogue.blocks.find(block=>block.name.startsWith('1.9.'));
  const {result,option}=reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===target.key));
  const pkg=reverse.project(result,option,{filename:'CORE.ubl',core:'2.0.17'}).package;
  const node=leaves(pkg.blocks)[0], block=result.blocks[0];
  const original=plain(pkg);
  const preview=config=>reverse.generationPreview(result,node.id,node.workspace,config,'ESP32',true,true,true,true,true,true);
  const initial=preview({});
  const filter=initial.parameters.find(entry=>entry.name==='Фильтр бегущего среднего');
  assert.ok(filter);
  const condition=fragment=>block.conditions.find(item=>item.key===fragment.condition?.key);
  const fragments=block.code.fragments;
  const declaration=fragments.find(fragment=>fragment.sixxId==='30731');
  const scheduler=fragments.find(fragment=>fragment.sixxId==='30818');
  const filterCall=fragments.find(fragment=>fragment.sixxId==='31007');
  assert.ok(declaration && scheduler && filterCall);
  const raw=fragment=>fragment.tokens.map(token=>token.text??`<${token.tag.kind}:${token.tag.target?.key}>`).join('');
  assert.match(raw(declaration),/RT_HW_STRUCT_SHED\s+shed_/);
  assert.match(raw(declaration),/RT_HW_FILTER_RING_AVERAGE<uint32_t,<parameter:\d+>> filterSpeed_/);
  assert.equal(declaration.conditionType,'true');
  assert.equal(condition(declaration).name,'if: filter ON');
  const comparison=condition(declaration).parts.find(part=>part.kind==='comparison');
  assert.equal(comparison.operand.target.key,filter.key);
  assert.equal(comparison.comparison,'>');
  assert.equal(comparison.value,'0');
  assert.equal(scheduler.conditionType,'none');
  assert.match(raw(scheduler),/RT_HW_Base\.sheduler\(shed_/);
  assert.match(raw(filterCall),/filterSpeed_.*\.filtered\(shed_/);
  assert.equal(filterCall.condition.key,declaration.condition.key);
  const performance=fragments.filter(fragment=>['31095','31166','31237','31285'].includes(fragment.sixxId));
  assert.equal(performance.length,4);
  for (const fragment of performance) {
    const compare=condition(fragment).parts.find(part=>part.operand?.target?.key===filter.key);
    assert.equal(compare.value,'0');
    assert.equal(compare.comparison,fragment.sixxId==='31095'||fragment.sixxId==='31166'?'==':'>');
  }
  console.log('PASS original declarations, unconditional scheduler and filtered/unfiltered native conditions');

  const five=preview({[filter.key]:'5'}), zero=preview({[filter.key]:'0'});
  assert.deepEqual(plain(five.diagnostics),[]);
  assert.deepEqual(plain(five.unresolved),[]);
  assert.match(five.source,/RT_HW_STRUCT_SHED\s+shed;/);
  assert.match(five.source,/RT_HW_FILTER_RING_AVERAGE<uint32_t,ubi_parameter_43> filterSpeed;/);
  assert.match(five.source,/RT_HW_Base\.sheduler\(shed\)/);
  assert.match(five.source,/filterSpeed\.filtered\(shed\.cycle\)/);
  assert.ok(zero.inactive.includes(declaration.key) && zero.inactive.includes(filterCall.key));
  assert.ok(zero.unresolved.includes(scheduler.key));
  const missing=zero.references.filter(entry=>entry.fragmentKey===scheduler.key && entry.identifier==='shed' && entry.reason);
  assert.ok(missing.length>1);
  assert.ok(missing.every(entry=>entry.reason.includes('30731') && entry.reason.includes('if: filter ON')));
  assert.equal(zero.diagnostics.filter(message=>message.startsWith('SIXX 30818,')).length,1);
  assert.ok(zero.diagnostics.some(message=>message.includes('SIXX 31166,') && message.includes('shed') && message.includes('30731')));
  assert.ok(!zero.diagnostics.some(message=>message.includes('нет подтверждённого объявления UUID «filterSpeed»')));
  assert.ok(exportBlock(win,zero.source,{core:'2.0.17',allowMultiple:false}).errors.length);
  console.log('PASS filter 0/5, explicit inactive declaration diagnostic, incomplete INO blocked');

  const outputs=block.outputs.filter(port=>port.hasVariable===false);
  assert.equal(outputs.length,14);
  const all=Object.fromEntries(outputs.map(port=>{
    const visibility=block.conditions.find(item=>item.key===port.condition.key);
    return [visibility.parts.find(part=>part.kind==='comparison').operand.target.key,'1'];
  }));
  assert.equal(five.outputBindings.filter(item=>item.status==='active').length,6);
  assert.equal(five.outputBindings.filter(item=>item.status==='inactive').length,8);
  assert.equal(zero.outputBindings.filter(item=>item.status==='unresolved').length,6);
  assert.equal(zero.outputBindings.filter(item=>item.status==='inactive').length,8);
  const allFive=preview({...all,[filter.key]:'5'}), allZero=preview({...all,[filter.key]:'0'});
  assert.equal(allFive.outputBindings.filter(item=>item.status==='active').length,14);
  assert.equal(allZero.outputBindings.filter(item=>item.status==='unresolved').length,14);
  assert.ok(allZero.outputBindings.every(item=>item.reason.includes('shed') && item.reason.includes('30731')));
  for (const binding of allFive.outputBindings) {
    const native=outputs.find(port=>port.key===binding.key);
    assert.equal(binding.sixxId,native.sixxId);
    assert.ok(binding.expression.startsWith('shed.'));
    assert.equal(allZero.outputBindings.find(item=>item.key===binding.key).nativeExpression,binding.nativeExpression);
  }
  console.log('PASS all 14 native expression outputs, inactive outputs and all-visible configuration');

  assert.deepEqual(plain(pkg),original);
  const exported=writer.build(plain(pkg));
  assert.deepEqual(Buffer.from(exported.bytes),Buffer.from(result.source.bytes));
  const checked=reader.parse(exported.bytes);
  assert.deepEqual(plain(checked.diagnostics),[]);
  assert.deepEqual(plain(checked.graph.nodes),plain(result.graph.nodes));
  assert.equal(checked.blocks[0].outputs.filter(port=>port.hasVariable===false).length,14);
  console.log('PASS original native export byte identity, complete SIXX graph and links');
} finally {win.close();}
