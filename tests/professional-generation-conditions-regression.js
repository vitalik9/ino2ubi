'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const sample = path.join(root, 'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes = fs.readFileSync(sample);

function checkNative(win, result, project) {
  assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(plain(project)).bytes), Buffer.from(result.source.bytes));
}

function testEvaluator(reverse) {
  const compare = (key, value, comparison = '==', isNot = false, type = 'IntegerDataType') => ({
    kind:'comparison', operand:{kind:'parameter',target:{key}}, valueType:{type}, value, comparison, isNot
  });
  const link = operator => ({kind:'link',operator});
  const values = new Map([[1,{type:'ByteDataType',value:'2'}],[2,{type:'CharDataType',value:'B'}]]);
  const evaluate = parts => reverse.evaluateGeneration(parts, key => values.get(key), 'ESP32');
  assert.equal(evaluate([compare(1,'2')]),true);
  assert.equal(evaluate([compare(1,'3')]),false);
  assert.equal(evaluate([compare(1,'3','!=')]),true);
  assert.equal(evaluate([compare(1,'2','>=')]),true);
  assert.equal(evaluate([compare(1,'1','<=')]),false);
  assert.equal(evaluate([compare(1,'1','>')]),true);
  assert.equal(evaluate([compare(2,'B','==',true,'CharDataType')]),false);
  assert.equal(evaluate([link(),{kind:'group',isNot:true,parts:[link(),compare(1,'2'),link('or'),compare(1,'3'),link()]},link()]),false);
  assert.equal(evaluate([compare(1,'3'),link('and'),compare(99,'1')]),false);
  assert.equal(evaluate([compare(1,'2'),link('or'),compare(99,'1')]),true);
  assert.equal(evaluate([compare(99,'1')]),undefined);
  assert.equal(evaluate([{...compare(1,'2'),tagIsAvalible:false}]),undefined);
  assert.equal(evaluate([{...compare(1,'2'),operand:{kind:'contact',target:{key:1}}}]),undefined);
  assert.equal(evaluate([compare(1,'2'),link('and'),compare(1,'2'),link('or'),compare(1,'2')]),undefined);
  assert.equal(evaluate([compare(1,'2'),compare(1,'2')]),undefined);
  const controller = {kind:'comparison',operand:{kind:'controller',descriptor:{type:'ESP32ControllerDescriptorCPU class'}},comparison:'=='};
  assert.equal(evaluate([controller]),true);
  assert.equal(evaluate([{...controller,operand:{kind:'controller',descriptor:{type:'UnknownControllerDescriptorCPU class'}}}]),undefined);
  assert.equal(reverse.evaluateGeneration([controller],()=>undefined,'ESP8266'),false);
  assert.equal(reverse.evaluateGeneration([controller],()=>undefined,undefined),undefined);
}

function testBlocks(win) {
  const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
  testEvaluator(reverse);
  const catalogue = reader.parse(bytes);
  const expected = [[6,3],[5,52],[3,5]];
  let conditional = 0;
  for (const block of catalogue.blocks) {
    const selected = reverse.select(catalogue,reverse.choices(catalogue).find(choice=>choice.individual && choice.activeId===block.key));
    const {result,option} = selected;
    const project = reverse.project(result,option,{filename:sample,core:'2.0.17'}).package;
    const node = leaves(project.blocks)[0], before = plain(project);
    const preview = reverse.generationPreview(result,node.id,node.workspace,{},'ESP32');
    if (preview) {
      assert.deepEqual([preview.active.length,preview.inactive.length],expected[conditional++],block.name);
      assert.equal(preview.unresolved.length,0,block.name);
      assert.equal(new Set([...preview.active,...preview.inactive]).size,preview.active.length+preview.inactive.length);
      assert.ok(!preview.source.includes('Условия генерации не вычислены'));
      if (block.name.startsWith('15.04.')) {
        const mode = preview.parameters.find(p=>p.choices.some(c=>c.value==='W'));
        assert.match(preview.source,/uint8_t arr\[/);
        assert.doesNotMatch(preview.source,/int16_t arr\[/);
        assert.match(preview.source,new RegExp(`char ${mode.symbol} = 'B'`));
        const changed = reverse.generationPreview(result,node.id,node.workspace,{[mode.key]:'W'},'ESP32');
        assert.match(changed.source,/int16_t arr\[/);
        assert.doesNotMatch(changed.source,/uint8_t arr\[/);
        assert.match(changed.source,new RegExp(`char ${mode.symbol} = 'W'`));
        assert.equal(changed.unresolved.length,0);
        assert.notDeepEqual(plain(changed.active),plain(preview.active));
        assert.ok(changed.visibility.some(item=>preview.visibility.find(old=>old.key===item.key)?.active!==item.active));
        const bad = reverse.generationPreview(result,node.id,node.workspace,{[mode.key]:'invalid'},'ESP32');
        assert.ok(bad.unresolved.length > 0);
        assert.doesNotMatch(bad.source,/(?:uint8_t|int16_t|int32_t|float) arr\[/);
        const marker = node.workspace.source.split('\n').find(line=>line.startsWith('// FLProg ') && line.includes('Defined for mode=B'));
        assert.ok(marker);
        const ambiguous = {...node.workspace,source:node.workspace.source.replace(marker,marker+'\n'+marker)};
        const deferred = reverse.generationPreview(result,node.id,ambiguous,{},'ESP32');
        assert.ok(deferred.unresolved.length > 0);
        assert.doesNotMatch(deferred.source,/uint8_t arr\[/);
      }
      if (block.name.startsWith('1.9.')) {
        const filterKey = result.blocks[0].conditions.find(c=>c.name==='if: filter ON').parts.find(p=>p.kind==='comparison').operand.target.key;
        const filter = preview.parameters.find(p=>p.key===filterKey);
        assert.ok(filter);
        const changed = reverse.generationPreview(result,node.id,node.workspace,{[filter.key]:'0'},'ESP32');
        assert.notDeepEqual(plain(changed.active),plain(preview.active));
        assert.doesNotMatch(changed.source,/filterSpeed\.filtered/);
      }
    } else assert.equal(reverse.generationPreviewAvailable(result,node.id),false);
    assert.deepEqual(plain(project),before);
    checkNative(win,result,project);
    console.log('PASS ECOINS',block.format,block.name,preview ? [preview.active.length,preview.inactive.length] : 'unchanged');
  }
  assert.equal(conditional,3);
  const mqtt = reader.parse(fs.readFileSync(path.join(root,'examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubl')));
  const project = reverse.project(mqtt,reverse.choices(mqtt)[0],{filename:'MQTT.ubl',core:'2.0.17'}).package;
  for (const node of leaves(project.blocks)) {
    const a = reverse.generationPreview(mqtt,node.id,node.workspace,{},'ESP32');
    const b = reverse.generationPreview(mqtt,node.id,node.workspace,{},'ESP8266');
    assert.equal(a.active.length+a.inactive.length+a.unresolved.length,
      mqtt.blocks.find(block=>block.key===node.id).code.fragments.filter(fragment=>fragment.conditionType!=='none').length);
    if (node.name.includes('6.82.22')) {
      assert.notDeepEqual(plain(a.active),plain(b.active));
      assert.equal(a.unresolved.length,0);
      assert.equal(b.unresolved.length,0);
    } else if (/Pub|Sub/.test(node.name)) {
      assert.equal(a.unresolved.length,1);
      assert.ok(a.diagnostics[0].includes('SIXX'));
      const parameter = a.parameters.find(item=>item.type==='BooleanDataType');
      const changed = reverse.generationPreview(mqtt,node.id,node.workspace,{[parameter.key]:'true'},'ESP32');
      assert.notDeepEqual(plain(a.inactive),plain(changed.inactive));
    }
    console.log('PASS MQTT Professional',node.name);
  }
  checkNative(win,mqtt,project);
  const mqtt8266 = reader.parse(fs.readFileSync(path.join(root,'examples/stage18.8/Stage188_MQTT.ubl')));
  const original = reverse.project(mqtt8266,reverse.choices(mqtt8266)[0],{filename:'MQTT ESP8266.ubl',core:'3.1.2'}).package;
  assert.equal(original.reverseImport.files.length,78);
  checkNative(win,mqtt8266,original);
  console.log('PASS MQTT ESP8266, all 78 attachments and original bytes');
  const library = path.join(root,'../FLProg_reference/9.9.0/libraries/FLProg_Network/user_blocks');
  for (const file of ['MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Core_Professional.ubi',
    'MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Publish_Professional.ubi',
    'MQTT_User_Blocks_v0_3/Professional/FLProg_Network_MQTT_Subscribe_Professional.ubi',
    'NTP_TimeZones_v0_1/Professional/FLProg_NTP_LocalTime_Professional.ubi']) {
    const result = reader.parse(fs.readFileSync(path.join(library,file)));
    const project = reverse.project(result,reverse.choices(result)[0],{filename:file,core:'2.0.17'}).package;
    const node = leaves(project.blocks)[0];
    assert.equal(reverse.generationPreview(result,node.id,node.workspace,{},'ESP32'),null);
    checkNative(win,result,project);
    console.log('PASS unconditional',path.basename(file));
  }
  assert.deepEqual(fs.readFileSync(sample),bytes);
}

async function testUI() {
  const ui = await openApp();
  try {
    const {win,$} = ui;
    Object.defineProperty($('fileUbi'),'files',{value:[{name:path.basename(sample),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    const choice = Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith('15.04.'));
    assert.ok(choice);
    $('ubiChoice').value = choice.value;
    $('ubiChoice').dispatchEvent(new win.Event('change'));
    $('btnImportUbi').click();
    assert.equal($('importCodeView').value,'generation',ui.status().text);
    const source = $('codeInput').value;
    const view = () => $('generationPreviewCode').querySelector('code').textContent;
    assert.match(view(),/uint8_t arr\[/);
    const select = Array.from($('generationPreviewParameters').querySelectorAll('select')).find(el=>Array.from(el.options).some(option=>option.value==='W'));
    assert.ok(select);
    select.value = 'W'; select.dispatchEvent(new win.Event('change'));
    assert.match(view(),/int16_t arr\[/);
    assert.doesNotMatch(view(),/uint8_t arr\[/);
    assert.equal($('codeInput').value,source);
    let copied;
    Object.defineProperty(win.navigator,'clipboard',{value:{writeText:async text=>{ copied=text; }},configurable:true});
    $('btnCopyReconstructedCode').click();
    assert.equal(copied,view());
    const saved = JSON.parse(await ui.readText(ui.saveProject()));
    const original = Buffer.from(win.ino2ubiReverseProject.decode(saved.package.reverseImport.original));
    assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),original);
    $('btnCodeReconstruction').click();
    assert.equal($('editorFrame').hidden,false);
    assert.equal($('codeInput').value,source);
    $('btnCodeGeneration').click();
    assert.match(view(),/int16_t arr\[/);
    $('btnClear').click(); $('status').textContent='';
    await ui.openProjectFile('condition-preview.i2u.json',JSON.stringify(saved));
    assert.equal(ui.status().error,false,ui.status().text);
    assert.equal($('importCodeView').value,'generation');
    assert.match(view(),/int16_t arr\[/);
    assert.deepEqual(Buffer.from(await ui.readBytes(ui.generate())),original);
    console.log('PASS UI parameter change, copy, canonical editor, JSON and identical native export');

    $('btnClear').click();
    const mqtt = fs.readFileSync(path.join(root,'examples/stage18.8.3.2/Stage18832_MQTT_ESP32.ubl'));
    Object.defineProperty($('fileUbi'),'files',{value:[{name:'MQTT.ubl',arrayBuffer:async()=>Uint8Array.from(mqtt).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
    if (!$('ubiPicker').hidden) $('btnImportUbi').click();
    const main = Array.from($('packageTree').querySelectorAll('button')).find(button=>button.getAttribute('aria-label')?.includes('6.82.22'));
    assert.ok(main,ui.status().text);
    main.click(); $('btnCodeGeneration').click();
    $('coreVersion').value='2.0.17'; $('coreVersion').dispatchEvent(new win.Event('change'));
    const esp32 = view();
    $('coreVersion').value='3.1.2'; $('coreVersion').dispatchEvent(new win.Event('change'));
    assert.notEqual(view(),esp32);
    assert.match($('generationPreviewStatus').textContent,/Активные: 10/);
    console.log('PASS UI ESP32/ESP8266 condition refresh');
  } finally { ui.close(); }
}

(async()=>{
  const win = loadProduction();
  try { testBlocks(win); } finally { win.close(); }
  await testUI();
})().catch(error=>{console.error(error);process.exitCode=1;});
