'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load.js');
const { openApp } = require('./lib/ui.js');
const { normalizeIndependentIds } = require('./lib/native-graph');

const fixture = name => fs.readFileSync(path.join(root, 'examples', name));

async function waitFor(check, description) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail(description);
}

async function openBlock(ui, name, bytes, choose) {
  const input = ui.$('fileUbi');
  const file = { name, arrayBuffer: async () => Uint8Array.from(bytes).buffer };
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new ui.win.Event('change'));
  await waitFor(() => ui.status().text !== 'Чтение UBI/UBL…', ui.status().text);
  if (choose !== undefined) {
    assert.equal(ui.$('ubiPicker').hidden, false, ui.status().text);
    const options = [...ui.$('ubiChoice').options];
    const selected = options.find(option => option.textContent.includes(choose));
    assert.ok(selected, options.map(option => option.textContent).join('\n'));
    ui.$('ubiChoice').value = selected.value;
    ui.$('btnImportUbi').click();
    assert.equal(ui.$('ubiPicker').hidden, true, ui.status().text);
  }
}

async function save(ui) {
  const download = ui.saveProject();
  assert.ok(download);
  const text = await ui.readText(download);
  return { text, project: JSON.parse(text) };
}

async function reopen(ui, text) {
  ui.$('status').textContent = '';
  await ui.openProjectFile('reconstructed.i2u.json', text);
  assert.equal(ui.status().error, false, ui.status().text);
  assert.match(ui.status().text, /Открыт (?:проект|пакет)/);
  assert.equal(ui.$('ubiImportInfo').hidden, false);
}

async function professional(ui) {
  const matrix = fixture('stage17/MatrixIsolation.ubi');
  let offered = false;
  ui.$('fileUbi').click = () => { offered = true; };
  ui.$('btnOpenUbi').click();
  assert.equal(offered, true);
  await openBlock(ui, 'MatrixIsolation.ubi', matrix);
  assert.match(ui.status().text, /Открыта реконструкция/);
  assert.equal(ui.$('blockName').value, 'MatrixIsolation');
  assert.match(ui.$('blockDesc').value, /двухмерного массива/);
  assert.equal(ui.$('allowMultipleInstances').checked, true);
  assert.equal(ui.$('enableInput').checked, false);
  assert.match(ui.$('codeInput').value, /^\/\/ Реконструкция из UBI\/UBL/);
  assert.match(ui.$('codeInput').value, /bool Write; \/\/ in/);
  assert.match(ui.$('codeInput').value, /int Result; \/\/ out/);
  assert.match(ui.$('codeInput').value, /Matrix\[1\]\[2\]/);
  assert.match(ui.$('varBody').textContent, /InputValue/);
  const original = await save(ui);
  assert.equal(original.project.parsed.variables.Write.role, 'input');
  assert.equal(original.project.parsed.variables.Result.role, 'output');
  assert.deepEqual(Buffer.from(original.project.reverseImport.original, 'base64'), matrix);
  assert.deepEqual(original.project.reverseImport.blockers, []);
  ui.$('btnClear').click();
  assert.equal(ui.$('ubiImportInfo').hidden, true);
  await reopen(ui, original.text);
  assert.equal(ui.$('codeInput').value, original.project.code);
  assert.ok(ui.generate(), ui.status().text);
  ui.$('btnDownloadUbiSource').click();
  assert.equal(ui.downloads.at(-1).name, 'MatrixIsolation.ubi');
  assert.deepEqual(Buffer.from(await ui.readBytes(ui.downloads.at(-1))), matrix);

  ui.$('btnClear').click();
  ui.setBlockName('CurrentExport');
  ui.code = ['bool Pin = false; // in', 'int Result = 0; // out', 'int Limit = 2; // par',
    'void setup() {}', 'void loop() { if (Pin) Result = Limit; }'].join('\n');
  ui.setEn(true);
  ui.parse();
  const current = ui.generate();
  assert.ok(current, ui.status().text);
  await openBlock(ui, 'CurrentExport.ubi', await ui.readBytes(current));
  assert.equal(ui.$('blockName').value, 'CurrentExport');
  assert.equal(ui.$('enableInput').checked, true);
  const fresh = await save(ui);
  assert.equal(fresh.project.parsed.variables.En.role, 'input');
  assert.equal(fresh.project.parsed.variables.Limit.default, '2');
  await reopen(ui, fresh.text);
  assert.ok(ui.generate(), ui.status().text);

  await openBlock(ui, 'stage14_final_visibility.ubi', fixture('stage14_final_visibility.ubi'));
  assert.match(ui.$('codeInput').value, /\/\/ par: Порог/);
  const visibility = await save(ui);
  const vars = Object.values(visibility.project.parsed.variables);
  const threshold = vars.find(item => item.alias === 'Порог');
  assert.equal(threshold.description, 'Верхняя граница срабатывания');
  assert.equal(threshold.type, 'int');
  assert.equal(threshold.default, '9');
  assert.equal(vars.find(item => item.alias === 'ProbeOut').conditionType, 'false');
  assert.equal(visibility.project.parsed.conditions.length, 1);
  await reopen(ui, visibility.text);
  assert.ok(ui.generate(), ui.status().text);

  await openBlock(ui, 'stage11_package.ubi', fixture('stage11/stage11_package.ubi'), 'Пакет');
  assert.equal(ui.$('blockName').value, 'Counter');
  // The old block has an explicit En contact and an existing guard in its native Loop.
  assert.equal(ui.$('enableInput').checked, false);
  assert.match(ui.$('codeInput').value, /bool En; \/\/ in/);
  assert.equal((ui.win.maskComments(ui.$('codeInput').value).match(/if\s*\(En\)/g) || []).length, 1);
  const pkg = await save(ui);
  assert.equal(pkg.project.package.layout, 'tree');
  assert.ok(pkg.project.package.shared.variables.rootLimit);
  assert.deepEqual(pkg.project.package.reverseImport.blockers, []);
  await reopen(ui, pkg.text);
  assert.equal(ui.$('enableInput').checked, false);
  const rebuilt = ui.generate();
  assert.ok(rebuilt, ui.status().text);
  const parsed = ui.win.ino2ubiReverseParser.parse(await ui.readBytes(rebuilt));
  assert.equal(parsed.blocks[0].inputs.filter(item => item.name === 'En').length, 1);
  assert.ok(parsed.blocks[0].code.fragments.some(fragment => fragment.tokens.some(token => token.tag?.targetName === 'En')));

  await openBlock(ui, 'RemoteXYNoParameters.ubi', fixture('stage17/RemoteXYNoParameters.ubi'));
  const remote = await save(ui);
  assert.ok(remote.project.reverseImport.blockers.some(message => message.includes('#pragma')));
  await reopen(ui, remote.text);
  assert.equal(ui.$('codeInput').value, remote.project.code);
  assert.equal(ui.generate(), null);
  assert.match(ui.status().text, /Экспорт реконструкции недоступен/);
}

async function mqtt(ui) {
  const filename = process.env.INO2UBI_MQTT_UBL || path.join(root, '..', 'FLProg_reference', 'Reverse', 'MQTT.ubl');
  if (!process.env.INO2UBI_MQTT_UBL && !fs.existsSync(filename)) {
    console.log('SKIP MQTT.ubl: set INO2UBI_MQTT_UBL to the native reference file');
    return;
  }
  const bytes = fs.readFileSync(filename);
  const previous = ui.$('codeInput').value;
  await openBlock(ui, 'MQTT.ubl', bytes);
  assert.equal(ui.$('ubiPicker').hidden, false);
  assert.equal(ui.$('codeInput').value, previous);
  ui.$('btnCancelUbi').click();
  assert.equal(ui.$('ubiPicker').hidden, true);
  assert.equal(ui.$('codeInput').value, previous);

  await openBlock(ui, 'MQTT.ubl', bytes, 'Пакет');
  assert.equal(ui.$('blockName').value, 'MQTT_ESP_Pub_6_8');
  assert.match(ui.$('codeInput').value, /pub\(Send, Topic, Message, QoS/);
  assert.equal(ui.$('allowMultipleInstances').checked, true);
  assert.equal(ui.$('enableInput').checked, false);
  assert.match(ui.$('ubiTechnicalMessages').textContent, /Pub v6\.8 → MQTT ESP Main v6\.8/);
  assert.match(ui.$('ubiTechnicalMessages').textContent, /Sub v6\.8 → MQTT ESP Main v6\.8/);
  const original = await save(ui);
  const pkg = original.project.package;
  assert.equal(pkg.name, 'MQTT');
  assert.equal(pkg.blocks.length, 3);
  const [pub, sub, main] = pkg.blocks;
  assert.deepEqual(pkg.reverseImport.links, [
    { from: pub.id, symbol: 'pub', targets: [main.id] },
    { from: sub.id, symbol: 'sub', targets: [main.id] }
  ]);
  assert.equal(main.workspace.multiple, false);
  assert.match(main.workspace.source, /void pub\(/);
  assert.match(main.workspace.source, /void sub\(/);
  assert.match(main.workspace.source, /\/\/ par: reconnectTime/);
  assert.equal(main.workspace.state.variables.reconnectTime.minimumValue, '2');
  assert.equal(main.workspace.state.variables.reconnectTime.type, 'byte');
  assert.equal(main.workspace.state.variables.cleanSession.default, false);
  assert.equal(pkg.reverseImport.files.length, 78);
  assert.deepEqual(Buffer.from(pkg.reverseImport.original, 'base64'), bytes);
  const downloaded = pkg.reverseImport.files.find(file => file.path === 'ESPAsyncTCP/library.properties');
  assert.ok(downloaded);
  ui.$('ubiAttachment').value = String(downloaded.key);
  ui.$('btnDownloadUbiAttachment').click();
  assert.equal(ui.downloads.at(-1).name, 'library.properties');
  const native = ui.win.ino2ubiReverseParser.parse(bytes);
  assert.deepEqual(Buffer.from(await ui.readBytes(ui.downloads.at(-1))), Buffer.from(native.graph.nodes[downloaded.key].text, 'hex'));
  async function exportMqtt(modified = false) {
    const download = ui.generate();
    assert.equal(download?.name, 'MQTT.ubl', ui.status().text);
    const exported = await ui.readBytes(download);
    const parsed = ui.win.ino2ubiReverseParser.parse(exported);
    assert.deepEqual(Array.from(parsed.diagnostics), []);
    const signature = (value, graph = value.graph.nodes) => JSON.stringify({
      blocks: value.blocks.map(block => [block.sixxId, block.logicalId, block.settings,
        ...[block.inputs, block.outputs, block.parameters].map(items => items.map(item =>
          [item.sixxId, item.logicalId, item.name, item.dataType, item.owner]))]),
      definitions: value.relatedDefinitions,
      ids: [...value.graph.byId],
      references: value.graph.nodes.filter(node => node.ref).map(node => [node.key, node.ref, node.target]),
      links: value.dependencies.map(link => [link.from, link.symbol, link.target])
    }, (key, item)=>item && typeof item==='object' && Object.hasOwn(item,'value') &&
      ['id','oldId','nodeId'].includes(graph[item.key]?.name) ? {...item,value:graph[item.key].text} : item);
    const graph=modified ? normalizeIndependentIds(native,parsed) : parsed.graph.nodes;
    assert.equal(signature(parsed,graph), signature(native));
    for (const file of pkg.reverseImport.files) {
      assert.equal(parsed.graph.nodes[file.key].text, native.graph.nodes[file.key].text, file.path);
    }
    return { exported, parsed };
  }
  const untouched = await exportMqtt();
  assert.equal(JSON.stringify(untouched.parsed.graph.nodes), JSON.stringify(native.graph.nodes));
  await openBlock(ui, 'MQTT.ubl', untouched.exported, 'Пакет');
  assert.match(ui.$('codeInput').value, /pub\(Send/);
  await reopen(ui, original.text);

  ui.code = ui.$('codeInput').value.replace('pub(Send,', '// правка\npub(Send,');
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input'));
  ui.parse();
  const edited = await save(ui);
  assert.equal(edited.project.package.blocks[0].workspace.source, edited.project.package.blocks[0].workspace.parsedSource);
  assert.match(edited.project.package.blocks[0].workspace.source, /\/\/ правка/);
  const patched = await exportMqtt(true);
  assert.match(patched.parsed.blocks[0].code.loop.text, /\/\/ правка/);
  await openBlock(ui, 'MQTT.ubl', patched.exported, 'Пакет');
  assert.match(ui.$('codeInput').value, /\/\/ правка/);
  await reopen(ui, edited.text);
  assert.match(ui.$('codeInput').value, /\/\/ правка/);
  assert.deepEqual((await save(ui)).project.package.reverseImport, pkg.reverseImport);
  assert.deepEqual((await exportMqtt(true)).exported, patched.exported);
  const invalid = structuredClone(edited.project);
  invalid.package.blocks.pop();
  ui.$('status').textContent = '';
  await ui.openProjectFile('missing-main.i2u.json', JSON.stringify(invalid));
  assert.match(ui.status().text, /должны остаться связанные блоки/);
  assert.match(ui.$('codeInput').value, /\/\/ правка/);
  const brokenLinks = ui.win.ino2ubiProfessional.utf16le(native.source.xml.replace(/sixx\.idref="\d+"/, 'sixx.idref="999999"'));
  const corrupted = structuredClone(edited.project);
  corrupted.package.reverseImport.original = Buffer.from(brokenLinks).toString('base64');
  ui.$('status').textContent = '';
  await ui.openProjectFile('broken-archive.i2u.json', JSON.stringify(corrupted));
  assert.match(ui.status().text, /Повреждён исходный UBI\/UBL.*999999/);
  assert.match(ui.$('codeInput').value, /\/\/ правка/);
  await openBlock(ui, 'broken-links.ubl', brokenLinks);
  assert.match(ui.status().text, /Ошибка импорта UBI\/UBL/);
  assert.doesNotMatch(ui.status().text, /999999/);
  assert.match(ui.$('ubiPickerMessages').textContent, /999999/);
  assert.match(ui.$('codeInput').value, /\/\/ правка/);

  ui.win.document.querySelector('[aria-label="Открыть блок MQTT_ESP_Main_6_8"]').click();
  const row = [...ui.$('funcBody').rows].find(row => row.textContent.includes('onWifiConnect'));
  row.dispatchEvent(new ui.win.MouseEvent('dblclick'));
  ui.$('editFuncBody').value += '\n// сохранено из редактора функций';
  ui.$('modalSave').click();
  assert.equal(ui.$('modalEdit').hidden, true, ui.status().text);
  ui.code = ui.$('codeInput').value.replace('byte reconnectTime = 5;', 'byte reconnectTime = 7;');
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input'));
  ui.parse();
  const mainEdited = await save(ui);
  await reopen(ui, mainEdited.text);
  const mainDownload = ui.generate();
  assert.equal(mainDownload?.name, 'MQTT.ubl', ui.status().text);
  const mainNative = ui.win.ino2ubiReverseParser.parse(await ui.readBytes(mainDownload)).blocks[2];
  assert.match(mainNative.code.functions.find(fn => fn.name === 'onWifiConnect').body.text, /сохранено из редактора функций/);
  assert.equal(mainNative.parameters.find(item => item.name === 'reconnectTime').defaultValue, '7');

  await openBlock(ui, 'MQTT.ubl', bytes, 'MQTT_ESP_Sub_6_8 (со связанными блоками)');
  const selected = (await save(ui)).project.package;
  assert.deepEqual(selected.blocks.map(block => block.name), ['MQTT_ESP_Sub_6_8', 'MQTT_ESP_Main_6_8']);
  assert.equal(selected.reverseImport.links[0].symbol, 'sub');
  assert.equal(ui.$('btnFullAddVariable').disabled, true);
  assert.match(ui.$('btnFullAddVariable').title, /связан с другими блоками/);
  const linked = ui.generate();
  assert.ok(linked?.name.endsWith('.ubl'), ui.status().text);
  const linkedBytes = Buffer.from(await ui.readBytes(linked));
  assert.deepEqual(linkedBytes, Buffer.from(selected.reverseImport.original, 'base64'));
  const scoped = ui.win.ino2ubiReverseParser.parse(linkedBytes);
  assert.deepEqual(Array.from(scoped.blocks, block=>block.name), selected.blocks.map(block=>block.name));
  assert.equal(scoped.dependencies.length, 1);
  await openBlock(ui, 'MQTT.ubl', bytes, 'MQTT_ESP_Main_6_8');
  const individual = (await save(ui)).project.package;
  assert.deepEqual(individual.blocks.map(block=>block.name), ['MQTT_ESP_Main_6_8']);
  assert.equal(individual.blocks[0].workspace.multiple, false);
  assert.equal(individual.reverseImport.links.length, 0);
  assert.equal(individual.reverseImport.files.length, 78);
  const standalone = ui.generate();
  assert.ok(standalone?.name.endsWith('.ubi'),ui.status().text);
  assert.deepEqual(Buffer.from(await ui.readBytes(standalone)),Buffer.from(individual.reverseImport.original,'base64'));
  assert.match(ui.$('codeInput').value, /#include <AsyncMqttClient\.h>/);
  const code = ui.$('codeInput').value;
  await openBlock(ui, 'broken.ubl', Buffer.from('<sixx.object>'));
  assert.match(ui.status().text, /Ошибка импорта UBI\/UBL/);
  assert.equal(ui.$('codeInput').value, code);
  console.log('PASS MQTT UBL import, native export/reimport, edited package, attachments, partial guard and project reopen');
}

(async () => {
  const ui = await openApp();
  try {
    await professional(ui);
    await mqtt(ui);
    console.log('PASS UBI reconstruction in the production editor and .i2u.json round trips');
  } finally { ui.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
