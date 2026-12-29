'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');
const { normalizeIndependentIds } = require('./lib/native-graph');

const fixture = process.env.INO2UBI_FIX_RECONNECT_UBI || fs.readdirSync(path.dirname(root))
  .filter(name => name.startsWith('(v.1.3)_Fix_Client_Reconnect_ESP32-8266_') && name.endsWith('.ubi'))
  .map(name => path.join(path.dirname(root), name))[0];
const ids = ['108', '165', '182', '200', '310', '536'];
const plain = value => JSON.parse(JSON.stringify(value));
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);

async function run() {
  if (!fixture) {
    console.log('SKIP Fix Client Reconnect UBI: set INO2UBI_FIX_RECONNECT_UBI');
    return;
  }
  const original = fs.readFileSync(fixture);
  const ui = await openApp();
  try {
    const { $, win } = ui;
    const { ino2ubiReverseParser: reader, ino2ubiReverseProject: reverse, ino2ubiNativePackage: writer } = win;
    const result = reader.parse(original);
    const [block] = result.blocks;
    assert.deepEqual(plain(result.diagnostics), []);
    assert.equal(result.shared.code.fragments.length, 0);
    assert.equal(block.instanceFolders.length, 1);
    assert.deepEqual(plain(block.code.fragments.map(fragment => fragment.sixxId)), ids);
    const choice = reverse.choices(result)[0];
    const options = { filename: path.basename(fixture), core: '2.0.17' };
    const project = reverse.project(result, choice, options).package;
    const [entry] = leaves(project.blocks);
    const { source, state } = entry.workspace;
    const mainIds = state.nativeMainFragments.map(key => result.graph.nodes[key].id);
    assert.deepEqual(plain(mainIds), ids.slice(0, 3));
    assert.match(source, /unsigned long timers002 = millis\(\);/);
    assert.match(source, /void setup\(\)\s*\{\s*WiFi\.persistent\(false\);\s*WiFi\.setAutoReconnect\(false\);/);
    assert.doesNotMatch(source, /WiFi\.reconnect\(/);
    assert.match(source, /фрагменты.*«Код и условия»/);
    const parts = state.codeParts;
    assert.deepEqual(plain(parts.map(part => result.graph.nodes[part.nativeKey].id)), ids.slice(3));
    assert.deepEqual(plain(parts.map(part => [part.section, part.position, part.conditionType, part.nativeReadOnly])),
      [['loop', 'start', 'true', false], ['loop', 'start', 'true', true], ['loop', 'start', 'true', true]]);
    assert.match(parts[1].source, /WiFi/);
    assert.match(parts[2].source, /WiFi\.reconnect\(\)/);
    assert.doesNotMatch(parts.map(part => part.source).join('\n'), /тег UBI сохранён/);
    const controllerTypes = block.conditions.filter(condition => ['523', '754'].includes(condition.sixxId))
      .map(condition => condition.parts.find(part => part.kind === 'comparison').operand.descriptor.type);
    assert.deepEqual(plain(controllerTypes), ['ESP32ControllerDescriptorCPU class', 'ESP8266ControllerDescriptorCPU class']);
    const variable = alias => Object.keys(state.variables).find(name => state.variables[name].alias.includes(alias));
    const frequency = variable('Частота поиска');
    const apDelay = variable('Задержка отключения');
    const apCount = variable('Отображать Выход');
    assert.ok(frequency && apDelay && apCount);
    assert.ok(parts[2].source.includes(frequency));
    assert.ok(parts[1].source.includes(apDelay) && parts[2].source.includes(apDelay));
    assert.equal(state.conditions.find(item => item.name === parts[0].condition).parts[0].parameter, apCount);
    assert.deepEqual(plain(project.reverseImport.blockers), []);
    assert.deepEqual(plain(reader.parse(writer.build(plain(project)).bytes).graph.nodes), plain(result.graph.nodes));
    const old = reverse.project(result, { ...choice, nestedProjection: false }, options).package;
    assert.equal(leaves(old.blocks)[0].workspace.state.nativeMainFragments, undefined);
    assert.deepEqual(plain(reader.parse(writer.build(plain(old)).bytes).graph.nodes), plain(result.graph.nodes));

    const input = $('fileUbi');
    Object.defineProperty(input, 'files', { value: [{ name: options.filename,
      arrayBuffer: async () => Uint8Array.from(original).buffer }] });
    input.dispatchEvent(new win.Event('change'));
    for (let i = 0; i < 100 && $('ubiPicker').hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal($('ubiPicker').hidden, false, ui.status().text);
    $('btnImportUbi').click();
    assert.equal($('codeInput').value, source);
    win.document.querySelector('[data-tab="generation"]').click();
    $('toggleCodeLayout').click();
    const preview = $('codeLayout');
    assert.ok(!preview.querySelector('.error'), preview.textContent);
    assert.equal(preview.querySelectorAll('[data-scope="instance"] details').length, 6);
    const loop = preview.querySelector('[data-scope="instance"][data-section="loop"]');
    assert.match(loop.textContent, /если esp32/);
    assert.match(loop.textContent, /если esp8266/);
    assert.match(loop.textContent, /WiFi\.reconnect\(\)/);
    assert.ok(loop.textContent.includes(frequency));
    $('generationFragments').querySelector('button[aria-label^="Просмотреть"][aria-label*="ESP8266"]').click();
    assert.equal($('generationEditor').querySelector('textarea').readOnly, true);
    assert.match($('generationEditor').querySelector('textarea').value, /WiFi\.reconnect\(\)/);
    assert.equal($('generationEditor').querySelector('[type="submit"]'), null);
    const downloaded = ui.generate();
    assert.ok(downloaded, ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(downloaded)), Buffer.from(result.source.bytes));
    const saved = await ui.readText(ui.saveProject());
    await ui.openProjectFile('nested-professional.i2u.json', saved);
    for (let i = 0; i < 100 && !ui.status().text.includes('Открыт пакет'); i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    assert.match(ui.status().text, /Открыт пакет/);
    assert.equal($('codeInput').value, source);
    assert.ok(ui.generate(), ui.status().text);

    // A formatting-only edit is written to the original slot of the start fragment.
    ui.code = source.replace('WiFi.persistent(false);', 'WiFi.persistent( false );');
    ui.parse();
    assert.equal(ui.status().error, false, ui.diagnostics() || ui.status().text);
    const edited = ui.generate();
    assert.ok(edited, ui.status().text);
    const updated = reader.parse(await ui.readBytes(edited));
    const graph = normalizeIndependentIds(result, updated);
    const changes = graph.filter((node, index) => node.text !== result.graph.nodes[index].text);
    assert.deepEqual(plain(changes.map(node => node.text)), ['WiFi.persistent( false );']);
    graph[changes[0].key].text = result.graph.nodes[changes[0].key].text;
    assert.deepEqual(graph, plain(result.graph.nodes));

    // A second placement is visible once in the reconstruction and retained in the native graph.
    const doc = new win.DOMParser().parseFromString(result.source.xml, 'application/xml');
    const byId = id => Array.from(doc.getElementsByTagName('sixx.object')).find(node => node.getAttribute('sixx.id') === id);
    const fragment = byId('165');
    const ref = doc.createElement('sixx.object');
    ref.setAttribute('sixx.idref', '165');
    fragment.parentElement.appendChild(ref);
    const branch = byId('60');
    const folder = branch.parentElement.parentElement;
    const inner = folder.cloneNode(false);
    inner.removeAttribute('sixx.id');
    const name = doc.createElement('sixx.object');
    name.setAttribute('sixx.name', 'name');
    name.setAttribute('sixx.type', 'String');
    name.textContent = 'Вложенная папка';
    const collection = doc.createElement('sixx.object');
    collection.setAttribute('sixx.name', 'items');
    collection.setAttribute('sixx.type', 'OrderedCollection');
    branch.parentElement.appendChild(inner);
    inner.append(name, collection);
    collection.appendChild(branch);
    const repeated = reader.parse(Buffer.from(new win.XMLSerializer().serializeToString(doc)));
    assert.deepEqual(plain(repeated.diagnostics), []);
    assert.equal(repeated.blocks[0].instanceFolders.length, 2);
    assert.equal(repeated.blocks[0].code.fragments.find(item => item.sixxId === '165').additionalPlacements.length, 1);
    const duplicate = reverse.project(repeated, reverse.choices(repeated)[0], options).package;
    const repeatedSetup = leaves(duplicate.blocks)[0].workspace.state.codeParts.filter(part =>
      repeated.graph.nodes[part.nativeKey].id === '165');
    assert.equal(repeatedSetup.length, 1);
    assert.equal(repeatedSetup[0].nativeReadOnly, true);
    assert.deepEqual(plain(reader.parse(writer.build(plain(duplicate)).bytes).graph.nodes), plain(repeated.graph.nodes));
    repeatedSetup[0].source += '\n// unsafe change';
    assert.throws(() => writer.build(plain(duplicate)), /только для чтения/);

    // Keep a valid SIXX target that has no corresponding editable parameter.
    const object = (type, name) => {
      const slot = doc.createElement('sixx.object');
      slot.setAttribute('sixx.type', type);
      if (name) slot.setAttribute('sixx.name', name);
      return slot;
    };
    const undeclared = object('UserCodeMultiBlockStandartParametr', 'vendorParameter');
    undeclared.setAttribute('sixx.id', '12345678');
    const undeclaredName = object('String', 'name');
    undeclaredName.textContent = 'Native parameter outside editor';
    undeclared.appendChild(undeclaredName);
    doc.documentElement.appendChild(undeclared);
    const chunk = object('UserCodeMultiBlockEditorCodeObject');
    const kind = object('Symbol', 'type');
    kind.textContent = 'codeTag';
    const tag = object('UserCodeMultiBlockUseInCodeStandartParametrTag', 'value');
    const target = doc.createElement('sixx.object');
    target.setAttribute('sixx.name', 'object');
    target.setAttribute('sixx.idref', '12345678');
    tag.appendChild(target);
    chunk.append(kind, tag);
    Array.from(byId('108').children).find(slot => slot.getAttribute('sixx.name') === 'codeText').appendChild(chunk);
    const partial = reader.parse(Buffer.from(new win.XMLSerializer().serializeToString(doc)));
    assert.deepEqual(plain(partial.diagnostics), []);
    const partialProject = reverse.project(partial, reverse.choices(partial)[0], options).package;
    const partialWorkspace = leaves(partialProject.blocks)[0].workspace;
    const partialDeclare = partialWorkspace.state.codeParts.find(part => part.section === 'declare');
    assert.equal(partialDeclare.nativeReadOnly, true);
    assert.match(partialDeclare.source, /тег UBI сохранён/);
    assert.match(partialWorkspace.source, /Реконструкция неполная/);
    assert.match(partialProject.reverseImport.notices.join('\n'), /восстановлен не полностью/);
    assert.deepEqual(plain(reader.parse(writer.build(plain(partialProject)).bytes).graph.nodes), plain(partial.graph.nodes));
    assert.deepEqual(fs.readFileSync(fixture), original);
    console.log('PASS original Fix Client Reconnect: six fragments, conditions, tags, nested links, preview and native export');
  } finally { ui.close(); }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
