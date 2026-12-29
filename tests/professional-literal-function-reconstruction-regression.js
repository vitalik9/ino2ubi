'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction, exportBlock } = require('./lib/load');

const cases = [
  ['LCD', 'LCD_Custom_Char_InToJon_v1.2.ubi'],
  ['ESP-NOW', 'ESP-NOW_v1.3_(Code_-_Professional).ubi'],
  ['FastPinMode', 'FastPinMode_8266_v2.1_(Code_-_Professional).ubi'],
  ['NTC', 'NTC_intojon_(Code_-_Professional).ubi'],
  ['FLProgHA', 'FLProgHA_V2.0b (Code - Professional).ubi']
];
const leaves = nodes => nodes.flatMap(node => node.blocks ? leaves(node.blocks) : [node]);
const workspace = result => result.workspace || leaves(result.package.blocks)[0].workspace;
const win = loadProduction();
const reader = win.ino2ubiReverseParser, reverse = win.ino2ubiReverseProject;
const write = process.argv.includes('--fixtures');
const destination = path.join(root, 'examples/stage33.1.1');
const report = [];

function project(model, filename) {
  return reverse.project(model, reverse.choices(model)[0], { filename, core: filename.startsWith('FastPinMode') ? '3.1.2' : '2.0.17' });
}

function ordinaryFunction(workspace, name) {
  assert.ok(workspace.state.functions[name], name);
  assert.ok(win.parseArduinoCode(workspace.source).functions[name], name + ' reparse');
  assert.equal(Object.values(workspace.state.functions).filter(fn => fn.name === name).length, 1);
  assert.ok(!workspace.state.codeParts.some(part => win.parseFunctions(part.source)[name]), name + ' duplicated in codeParts');
  assert.ok(!Object.entries(workspace.state.commonCode).some(([key, text]) =>
    key !== 'symbols' && typeof text === 'string' && win.parseFunctions(text)[name]), name + ' duplicated in commonCode');
}

function remainingStage(message) {
  if (/макрос|привязк[аи]|контакт(а|ов|ы).*не.*(разреш|подтвержд)/i.test(message)) return '33.1.4';
  if (/общ(ий|его|ая|ей) контейн|общ(ий|его|ая|ей) код|размещен|нативные ссылки|нативные теги|восстановлен не полностью|порядок выполнения|неподдерживаемая конструкция/i.test(message)) return '33.1.3';
  if (/услови[еяй]|видимост/i.test(message)) return '33.1.2';
  return '33.1.3';
}

try {
  if (write) fs.mkdirSync(destination, { recursive: true });
  for (const [label, filename] of cases) {
    const file = path.join(root, 'examples', filename);
    const original = fs.readFileSync(file);
    const model = reader.parse(original);
    const choice = reverse.choices(model)[0];
    const imported = project(model, filename);
    const pkg = imported.package;
    const nodes = pkg ? leaves(pkg.blocks) : [{ id: model.blocks[0].key, name: imported.workspace.name, workspace: imported.workspace }];
    const results = { sample: filename, parserDiagnostics: Array.from(model.diagnostics, item => ({...item, stage: remainingStage(item.message)})), blocks: [] };
    if (label === 'ESP-NOW') {
      assert.equal(win.ino2ubiNativePackage.recognize(model, choice.keys, choice.scopedBasic, choice.scopedProfessional), 'professional');
      assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(pkg).bytes), original);
      results.nativeExport = 'byte-identical';
      const shared = pkg.shared.codeParts.map(part => part.source).join('\n');
      for (const name of ['espnow_msg_t', 'espnow_onRecv', 'espnow_onSent'])
        assert.ok(shared.includes(name), name);
      const send = nodes.find(node => node.name === 'SendNOW').workspace;
      ordinaryFunction(send, 'espnow_ensurePeer');
      assert.match(send.source, /espnow_msg_t txMsg;/);
      assert.match(send.source, /espnow_msg_t prevMsg;/);
    } else {
      assert.deepEqual(Buffer.from(win.ino2ubiNativePackage.build(pkg).bytes), original, filename);
      results.nativeExport = 'byte-identical';
    }
    for (const node of nodes) {
      const ws = node.workspace;
      const issues = Array.from(reverse.reconstructionIssues(ws.source));
      const reconstructed = [ws.source,...ws.state.codeParts.map(part=>part.source)].join('\n');
      const preview = reverse.generationPreview(model, node.id, ws, {}, label === 'FastPinMode' ? 'ESP8266' : 'ESP32', true, true, true, true);
      if (label === 'LCD') {
        ordinaryFunction(ws, 'ITJ_parseChar');
        for (const literal of ["'0'", "'1'", "','", "'\\0'", "' '", "'I'", "'i'", "'D'"]) assert.ok(reconstructed.includes(literal), literal);
        assert.match(reconstructed, /out_char = ' ';/);
        assert.doesNotMatch(ws.source, /INO2UBI_RECONSTRUCTION_INCOMPLETE:.*(?:ITJ_parseChar|CharLoop)/);
        assert.equal(ws.state.codeParts.find(part=>part.name==='CharReload').conditionType,'true');
      } else if (label === 'NTC') {
        ordinaryFunction(ws, 'temp_compute');
        assert.match(ws.source, /float T = \(1\.0 \/ \(\(ln \/ float\(B\)\) \+ 0\.003354016434\)\) - 273\.15;/);
        assert.match(reconstructed, /out_T = temp_compute\(ana_in\)/);
        assert.equal(ws.state.codeParts.find(part=>part.name==='DiagnosticsCode').conditionType,'true');
      } else if (node.name === 'SwitchHA') {
        ordinaryFunction(ws, 'onSwitchCommand');
      } else if (node.name === 'ButtonHA') {
        ordinaryFunction(ws, 'onButtonCommand');
      }
      assert.equal(issues.length,0,node.name);
      const tagged = list => list.map(message => ({ stage: remainingStage(message), message }));
      results.blocks.push({ name: node.name, reconstruction: tagged(issues), generationPreview: tagged(Array.from(preview.diagnostics)),
        unresolved: preview.unresolved.length, functions: Object.keys(ws.state.functions), separateCode: ws.state.codeParts });
      if (write) {
        const name = label + (nodes.length > 1 ? '-' + node.name.replace(/[^\w.-]+/g, '_') : '');
        fs.writeFileSync(path.join(destination, name + '.ino'), ws.source);
      }
      console.log('PASS ' + label + '/' + node.name + ': reconstruction ' + issues.length + ', preview ' + preview.diagnostics.length);
    }
    if (pkg?.shared) results.shared = { codeParts: pkg.shared.codeParts, commonCode: pkg.shared.commonCode };
    assert.deepEqual(fs.readFileSync(file), original, filename);
    report.push(results);
  }

  // Native flags describe C++ lexical tokens, not a request to add quotes or
  // comment delimiters. Exercise literal/comment tokens absent from the samples.
  const generated = exportBlock(win, 'int Out; // out\nint helper(){return 1;}\nvoid setup(){}\nvoid loop(){Out=helper();}', {
    name: 'Literal flags', core: '2.0.17'
  });
  assert.deepEqual(Array.from(generated.errors), []);
  const model = reader.parse(win.ino2ubiProfessional.utf16le(generated.xml));
  const fragment = model.blocks[0].code.fragments.find(part => part.tokens.some(token => token.text?.includes('return 1;')));
  const index = fragment.tokens.findIndex(token => token.text?.includes('return 1;'));
  const [before, after] = fragment.tokens[index].text.split('return 1;');
  const text = value => ({ kind: 'text', text: value });
  const literal = value => ({ ...text(value), isTextConstant: true });
  const comment = value => ({ ...text(value), isComment: true });
  const escaped = "'\\\\'", string = '"a\\\\b\\"c\\n"', raw = 'R"tag(a\\b "quoted")tag"';
  const flagged = literal(escaped);
  fragment.tokens.splice(index, 1,
    text(before + 'char c = '), flagged, text(';\nconst char* s = '), literal(string),
    text(';\nconst char* raw = '), literal(raw), text(';\n'),
    comment('// comment with "quotes" and \\ slash'), text('\n'), comment('/* block comment */'),
    text('\nreturn c;' + after));
  let ws = workspace(project(model, 'flags.ubi'));
  assert.deepEqual(Array.from(reverse.reconstructionIssues(ws.source)), []);
  ordinaryFunction(ws, 'helper');
  for (const value of [escaped, string, raw, '// comment with "quotes" and \\ slash', '/* block comment */']) assert.ok(ws.source.includes(value), value);

  // A flag attached to ordinary code, or an incomplete comment, is ambiguous.
  flagged.text = "'x' + 1";
  ws = workspace(project(model, 'flags.ubi'));
  assert.ok(reverse.reconstructionIssues(ws.source).some(issue => issue.includes('неподтверждённые нативные свойства')));
  assert.ok(!ws.state.functions.helper);
  assert.ok(ws.state.codeParts.some(part => part.source.includes("'x' + 1")));
  flagged.text = escaped;
  fragment.tokens.find(token => token.isComment && token.text.startsWith('/*')).text = '/* unterminated';
  ws = workspace(project(model, 'flags.ubi'));
  assert.ok(reverse.reconstructionIssues(ws.source).some(issue => issue.includes('неподтверждённые нативные свойства')));
  console.log('PASS complete literal/comment projection, escaped and raw literals, reparse and ambiguous flag rejection');

  if (write) fs.writeFileSync(path.join(destination, 'reconstruction-details.json'), JSON.stringify(report, null, 2) + '\n');
  console.log('PASS all five original samples; five unchanged native exports');
} finally {
  win.close();
}
