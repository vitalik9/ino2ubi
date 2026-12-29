'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction } = require('./lib/load');
const { openApp } = require('./lib/ui');

const filename = 'MQTT_ESP_Main_v6.82.2_(Code_-_Professional).ubi';
const original = fs.readFileSync(path.join(root, 'examples', filename));
const fixtures = process.argv.includes('--fixtures');
const output = path.join(root, 'examples', 'stage33.2.5');
const plain = value => JSON.parse(JSON.stringify(value));
const flatten = items => items.flatMap(item => item.kind === 'folder' ? flatten(item.items) : [item]);
const wanted = ['lib', 'const', 'const1', 'broker', 'all', 'all1', 'a1', 'a11', 'a2', 'a21'];
const escaped = 'broker/"quote"/\\path\n\u043d\u043e\u0432\u044b\u0439\r\t';

function artifact(name, data) {
  if (fixtures) fs.writeFileSync(path.join(output, name), data);
}

function argumentsFor(win, source) {
  return { name: 'MQTT ESP Main v6.82.2', template: win.ino2ubiProfessionalTemplate,
    state: win.parseArduinoCode(source), source, allowMultipleInstances: false };
}

function inspect(win, bytes, name = filename) {
  const reverse = win.ino2ubiReverseProject;
  const model = win.ino2ubiReverseParser.parse(bytes);
  assert.equal(model.diagnostics.length, 0, JSON.stringify(model.diagnostics));
  const project = reverse.project(model, reverse.choices(model)[0], { filename: name, core: '2.0.17' });
  return { model, block: model.blocks[0], project, workspace: project.workspace || project.package.blocks[0].workspace };
}

function nativeLayout({ model, block }) {
  const shared = model.tree.shared;
  const parameters = flatten([...shared.parameters, ...block.parameters]);
  const keys = new Map(parameters.map(item => [item.key, item.name]));
  const scopes = [shared, block];
  const conditions = new Map(scopes.flatMap(context => context.conditions).map(condition => [condition.key, condition]));
  function expression(condition) {
    function parts(items) {
      return items.flatMap(item => {
        if (item.kind === 'link') return item.operator ? [item.operator.type] : [];
        if (item.kind === 'group') return [[item.isNot, parts(item.parts)]];
        return [[keys.get(item.operand?.target?.key), item.comparison, item.value, item.valueType?.type, item.isNot]];
      });
    }
    return condition && [condition.scope, parts(condition.parts)];
  }
  return plain({
    fragments: scopes.map(context => context.code.fragments.map(part => [part.codeName, part.scope, part.section,
      part.hostSection, part.position, part.hostPosition, part.conditionType, expression(conditions.get(part.condition?.key)),
      part.tokens.map(token => [token.kind, token.text, token.tag?.kind, token.tag?.targetName,
        token.tag?.kind === 'instance-uuid' ? token.tag.target?.key === block.key : null,
        token.isTextConstant, token.isComment])])),
    expressions: [...conditions.values()].map(condition => [condition.name, expression(condition)]),
    parameters: parameters.map(item => [item.name, item.scope, item.dataType?.type, item.form?.kind,
      item.form?.defaultValue, item.form?.choices?.map(choice => [choice.value, choice.text, choice.isDefault]),
      item.form?.checkboxEnabled, item.isInsertWithoutBrackets, item.conditionType, expression(conditions.get(item.condition?.key))]),
    outputs: block.outputs.map(item => [item.name, item.label, item.hasVariable, item.code?.map(token => token.text)]),
    multiple: block.settings.allowMultipleInstances
  });
}

function preview(win, entry, board, custom, replacement) {
  const { block, model, workspace } = entry;
  const parts = new Map(block.code.fragments.map(fragment => [fragment.codeName, fragment]));
  const control = part => block.conditions.find(condition => condition.key === part.condition.key)
    .parts.find(item => item.kind === 'comparison').operand.target.key;
  const server = flatten(block.parameters).find(parameter => parameter.name === 'mqttServer');
  const options = { [control(parts.get('const'))]: board === 'ESP8266', [control(parts.get('a1'))]: !custom };
  if (replacement !== undefined) options[server.key] = replacement;
  const result = win.ino2ubiReverseProject.generationPreview(model, block.key, workspace, options, board,
    true, true, true, true, true, true);
  assert.equal(result.diagnostics.length, 0, JSON.stringify(result.diagnostics));
  assert.equal(result.unresolved.length, 0);
  const active = board === 'ESP8266' ? ['const', 'all', 'a2', 'setup'] : ['const1', 'all1', 'a21', 'setup1'];
  for (const name of [...active, ...(custom ? ['a1', 'set1'] : ['a11', 'set2'])]) assert.ok(result.active.includes(parts.get(name).key), name);
  for (const name of custom ? ['a11', 'set2'] : ['a1', 'set1']) assert.ok(result.inactive.includes(parts.get(name).key), name);
  return result.source;
}

function verifyModel() {
  const win = loadProduction();
  const reverse = win.ino2ubiReverseProject, builder = win.ino2ubiProfessional;
  const exportModel = source => Buffer.from(builder.utf16le(builder.build(argumentsFor(win, source)).xml));
  try {
    const input = inspect(win, original);
    const { workspace, block } = input;
    const base = workspace.source;
    assert.deepEqual(Array.from(reverse.reconstructionIssues(base)), []);
    const parsed = win.parseArduinoCode(base);
    assert.equal(parsed.nativeContainerPlan.complete, true);
    assert.deepEqual(Array.from(parsed.codeParts, part => part.name), Array.from(block.code.fragments, part => part.codeName));
    assert.equal(parsed.codeParts.length, 14);
    assert.ok(wanted.every(name => parsed.codeParts.some(part => part.name === name)));
    const archive = workspace.reverseImport || input.project.package.reverseImport;
    if (input.project.package) assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(plain(input.project.package)).bytes), original);
    else assert.equal(win.ino2ubiNativePackage.unchangedStandalone(archive, workspace), true);
    assert.equal(archive.files.length, 0);
    assert.equal(block.libraries?.length || 0, 0);

    const independent = exportModel(base);
    assert.notDeepEqual(independent, original);
    const rebuilt = inspect(win, independent);
    assert.deepEqual(nativeLayout(rebuilt), nativeLayout(input));
    const symbol = Object.keys(parsed.variables).find(key => parsed.variables[key].role==='parameter' && parsed.variables[key].alias==='mqttServer');
    const changed = reverse.editPortableStringDefault(base, symbol, JSON.stringify(escaped));
    const edited = inspect(win, exportModel(changed));
    const renamed = flatten(edited.block.parameters).find(item => item.name === 'mqttServer');
    assert.equal(renamed.form.defaultValue, escaped);
    assert.equal(renamed.isInsertWithoutBrackets, true);
    const withOverride = preview(win, input, 'ESP32', true, escaped);
    const withNewDefault = preview(win, edited, 'ESP32', true);
    assert.equal(withOverride, withNewDefault);
    assert.match(withNewDefault, /mqttServer = \(String \("broker\/\\"quote\\"\/\\\\path\\012/);
    assert.throws(() => win.parseArduinoCode(base.replace('void setup() {', 'void setup() {\nint unexpected=0;')), /метаданные/i);

    const draft = plain(win.parseArduinoCode(changed));
    const broker = draft.codeParts.find(part => part.name === 'broker');
    broker.source = broker.source.replace('mqttServer =', 'mqttServer /* edited */ =');
    const code = reverse.editPortableContainer(changed, draft);
    const afterCode = inspect(win, exportModel(code));
    assert.match(preview(win, afterCode, 'ESP32', true), /mqttServer \/\* edited \*\/ =/);
    broker.source = broker.source.replace(/__I2U_TAG_\w+/, 'gone');
    assert.throws(() => reverse.editPortableContainer(changed, draft), /теги|контекст/);

    for (const board of ['ESP32', 'ESP8266']) {
      for (const custom of [false, true]) {
        const old = preview(win, input, board, custom), current = preview(win, rebuilt, board, custom);
        assert.equal(old, current, `${board} custom=${custom}`);
        artifact(`${board}-${custom ? 'custom' : 'default'}-original.cpp`, old);
        artifact(`${board}-${custom ? 'custom' : 'default'}-reconstructed.cpp`, current);
      }
    }
    artifact('MQTT-Professional.ino', base);
    artifact('MQTT-Professional-independent.ubi', independent);
    console.log('PASS 14 native fragments, conditions, flags, byte-exact native export, standalone export, edited values and C++');
    return changed;
  } finally { win.close(); }
}

function synthetic() {
  const win=loadProduction();
  try {
    const builder=win.ino2ubiProfessional, reverse=win.ino2ubiReverseProject;
    const plainText=text=>({text,isTextConstant:true});
    const parameter=(name,isComment=false)=>({kind:'parameter',name,isTextConstant:true,isComment});
    const uuid={kind:'instance-uuid'};
    function input(invalid) {
      const tokens=[{text:'const char* value_'},uuid,{text:' = '},plainText('"prefix/'),parameter('Left',invalid),
        plainText('/\\"/'),parameter('Right'),plainText('/suffix"'),{text:';\n'},{text:'// retained\n',isComment:true}];
      const fragment=(name,section,position,nativeTokens)=>({name,nativeName:name,scope:'instance',section,position,
        nativePosition:position,conditionType:'none',source:'',nativeTokens});
      const variables=Object.fromEntries(['Left','Right'].map(name=>[name,{role:'parameter',alias:name,type:'String',
        default:JSON.stringify(name.toLowerCase()),isInsertWithoutBrackets:true,species:'input'}]));
      variables.Bare={role:'parameter',alias:'Bare',type:'String',default:'"bare"',isInsertWithoutBrackets:false,species:'input'};
      const result=builder.build({template:win.ino2ubiProfessionalTemplate,name:'Split literal',nativeContainerLayout:true,
        allowMultipleInstances:true,state:{variables},codeParts:[fragment('Declaration','declare','stop',tokens),
          fragment('Use','loop','insert',[{text:'(void)value_'},uuid,{text:'; Serial.print('},{kind:'parameter',name:'Bare'},{text:');'}])]});
      return inspect(win,Buffer.from(builder.utf16le(result.xml)),'split.ubi');
    }
    const original=input(false);
    const {model,block,workspace}=original;
    assert.equal(reverse.reconstructionIssues(workspace.source).length,0);
    const preview=reverse.generationPreview(model,block.key,workspace,{},'ESP32',true,true,true,true,true,true);
    assert.equal(preview.diagnostics.length,0,JSON.stringify(preview.diagnostics));
    assert.match(preview.source,/const char\* (value\w*) = "prefix\/left\/\\"\/right\/suffix";[\s\S]*\(void\)\1;/);
    assert.match(preview.source,/Serial\.print\("bare"\)/);
    assert.doesNotMatch(preview.source,/String Bare/);
    const options={...argumentsFor(win,workspace.source),allowMultipleInstances:true};
    const round=inspect(win,builder.utf16le(builder.build(options).xml),'split.ubi');
    assert.deepEqual(nativeLayout(round),nativeLayout(original));
    const bad=input(true);
    assert.ok(reverse.reconstructionIssues(bad.workspace.source).some(reason=>reason.includes('Declaration')));
    assert.throws(()=>builder.build(argumentsFor(win,bad.workspace.source)),/неполн/i);
    console.log('PASS split literals with two tags, escaping, flagged comment, UUID owner and unsafe flags rejected');
  } finally { win.close(); }
}

async function editor(source) {
  const ui = await openApp();
  try {
    const { $, win } = ui;
    Object.defineProperty($('fileUbi'), 'files', {
      value: [{ name: filename, arrayBuffer: async () => Uint8Array.from(original).buffer }]
    });
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for (let i=0;i<500 && $('ubiPicker').hidden && !$('codeInput').value && !ui.status().error;i++)
      await new Promise(resolve=>setTimeout(resolve,10));
    if (!$('ubiPicker').hidden) {
      $('ubiChoice').selectedIndex=0;
      $('btnImportUbi').click();
    }
    const native = ui.generate();
    assert.ok(native, ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(native)), original);

    $('btnClear').click();
    ui.code = source;
    ui.setBlockName('MQTT ESP Main v6.82.2');
    ui.setMultiple(false);
    ui.parse();
    assert.equal(ui.status().error, false, ui.status().text);
    const key=Object.entries(win.parseArduinoCode(source).variables).find(([,info])=>info.role==='parameter' && info.alias==='mqttServer')[0];
    const row=[...$('varBody').rows].find(item=>item.dataset.key===key);
    assert.ok(row);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true}));
    const value = escaped + '/ui';
    $('editDefault').value=JSON.stringify(value);
    $('modalSave').click();
    assert.equal($('modalEdit').hidden,true,ui.status().text);
    assert.equal(win.parseArduinoCode($('codeInput').value).variables[key].default.includes('/ui'),true);

    win.document.querySelector('[data-tab="generation"]').click();
    const part=[...$('generationFragments').querySelectorAll('li')].find(item=>item.textContent.includes('broker'));
    assert.ok(part,$('generationFragments').textContent);
    part.querySelector('button').click();
    const field=$('generationEditor').querySelector('textarea');
    assert.ok(field);
    field.value=field.value.replace('mqttServer =','mqttServer /* editor */ =');
    [...$('generationEditor').querySelectorAll('button')].find(button=>button.textContent==='Сохранить').click();
    assert.equal($('generationStatus').classList.contains('error'),false,$('generationStatus').textContent);
    const editedSource = $('codeInput').value;
    assert.match(win.parseArduinoCode(editedSource).codeParts.find(item=>item.name==='broker').source,/\/\* editor \*\//);

    const saved = await ui.readText(ui.saveProject());
    ui.$('btnClear').click();
    ui.$('status').textContent = '';
    await ui.openProjectFile('MQTT-Professional.i2u.json', saved);
    assert.equal(ui.status().error, false, ui.status().text);
    assert.equal(ui.$('codeInput').value, editedSource);
    const file = ui.generate();
    assert.ok(file, ui.status().text + ' ' + ui.diagnostics());
    const result = inspect(ui.win, Buffer.from(await ui.readBytes(file)));
    assert.equal(flatten(result.block.parameters).find(item => item.name === 'mqttServer').form.defaultValue, value);
    assert.match(preview(win,result,'ESP32',true),/mqttServer \/\* editor \*\/ =/);
    console.log('PASS editor native export, independent parameter and fragment edits, JSON reopen and Professional export');
  } finally { ui.close(); }
}

if (fixtures) fs.mkdirSync(output, { recursive: true });
Promise.resolve().then(synthetic).then(verifyModel).then(editor).catch(error => { console.error(error); process.exitCode = 1; });
