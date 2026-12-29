'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root, loadProduction } = require('./lib/load');

const file = path.join(root, 'examples/ESP-NOW_v1.3_(Code_-_Professional).ubi');
const original = fs.readFileSync(file);
const win = loadProduction();
const reader = win.ino2ubiReverseParser;
const reverse = win.ino2ubiReverseProject;
const project = model => reverse.project(model, reverse.choices(model)[0], {
  filename: path.basename(file), core: '2.0.17'
});

try {
  const model = reader.parse(original);
  const { package: pkg } = project(model);
  assert.deepEqual(Array.from(pkg.blocks, block => block.name), ['SendNOW', 'RecNOW']);
  const common = pkg.shared.codeParts.map(part => part.source).join('\n');
  assert.match(common, /\}\s+espnow_msg_t;/);
  assert.match(common, /\}\s+espnow_rxSlot_t;/);
  assert.match(common, /\}\s+espnow_txSlot_t;/);
  assert.match(common, /sizeof\(espnow_msg_t\)/);
  assert.doesNotMatch(common, /espnow_(?:msg|rxSlot|txSlot)_t_t\b/);
  const expected = [
    [/espnow_msg_t txMsg;/, /espnow_msg_t prevMsg;/],
    [/espnow_msg_t rxCopy;/, /sizeof\(espnow_msg_t\)/]
  ];
  for (const [index, block] of pkg.blocks.entries()) {
    const restored = [block.workspace.source, ...block.workspace.state.codeParts.map(part => part.source)].join('\n');
    for (const pattern of expected[index]) assert.match(restored, pattern);
    assert.doesNotMatch(restored, /espnow_msg_t_t\b/);
    const issues = reverse.reconstructionIssues(block.workspace.source);
    assert.deepEqual(Array.from(issues),[],issues.join('\n'));
    const preview = reverse.generationPreview(model, block.id, block.workspace, {}, 'ESP32', true, true, true, true);
    const references = preview.references.filter(ref => ref.tagId === '129' && ref.identifier === 'espnow_msg_t');
    assert.equal(references.length, 7);
    assert.ok(references.every(ref => !ref.reason || ref.reason.startsWith('нет подтверждённого объявления UUID')));
    assert.ok(!preview.diagnostics.some(issue => issue.includes('UUID не завершает')));
    console.log(block.name + ': remaining reconstruction warnings (' + issues.length + ')');
    for (const issue of issues) console.log('  ' + issue);
    console.log(block.name + ': remaining generation preview warnings (' + preview.diagnostics.length + ')');
    for (const issue of preview.diagnostics) console.log('  ' + issue);
  }

  // Exercise collision, macro and ambiguity handling in the same resolver without
  // modifying the original UBI. A suffix identity must not take an old UUID name.
  const block = model.blocks[0];
  const fragment = block.code.fragments.find(item => item.sixxId === '3599');
  const uuid = fragment.tokens.find(token => token.tag?.kind === 'instance-uuid');
  const text = value => ({ kind: 'text', text: value });
  const fallback = 'ubi_uuid_' + block.key + '_probe';
  fragment.tokens.push(
    text('\nint ' + fallback + '_val;\nint probe_'), uuid, text('_val=1;\nint probe_val_'),
    uuid, text('=2;\nint use=probe_'), uuid, text('_val;\n#define FLAG_'), uuid,
    text('_A 1\n#define FLAG_'), uuid, text('_B 2\n#if defined(FLAG_'), uuid,
    text('_A)\n#endif\n#if defined(FLAG_'), uuid, text('_C)\n#endif\n#define PASTE(x) FLAG_'),
    uuid, text('_A ## x\nobj.member_'), uuid, text('_t;\nint double_'), uuid,
    text('_'), uuid, text('_t;\n')
  );
  const altered = project(model).package.blocks[0].workspace;
  const code = altered.state.codeParts.find(part => part.source.includes(fallback)).source;
  assert.ok(code.includes('int ' + fallback + '__val=1;'));
  assert.ok(code.includes('int probe_val=2;'));
  assert.ok(code.includes('int use=' + fallback + '__val;'));
  assert.doesNotMatch(code, /_val_val\b/);
  assert.match(code, /#define FLAG_A 1\n#define FLAG_B 2\n#if defined\(FLAG_A\)/);
  assert.doesNotMatch(code, /#if defined\(FLAG_C\)/);
  assert.doesNotMatch(code, /#define PASTE\(x\) FLAG_A ## x/);
  assert.doesNotMatch(code, /obj\.member_t\b|int double__t\b/);
  const unsafe = reverse.reconstructionIssues(altered.source);
  assert.ok(unsafe.some(issue => issue.includes('UUID: неподтверждённое имя макроса в директиве #if')));
  assert.ok(unsafe.some(issue => issue.includes('UUID: неподтверждённое имя макроса в директиве #define')));
  assert.ok(unsafe.some(issue => issue.includes('UUID не завершает подтверждённое имя')));
  assert.deepEqual(fs.readFileSync(file), original);
  console.log('PASS ESP-NOW UUID suffixes, unchanged original, collisions, macros and ambiguous tags');
} finally {
  win.close();
}
