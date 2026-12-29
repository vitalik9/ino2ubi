'use strict';

const assert = require('node:assert/strict');

const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const freshUuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const canonicalId = value => value.includes('-') ? value.toLowerCase() : value.replace(/^0+(?=\d)/, '');
const definition = node => ['id', 'oldId', 'nodeId'].includes(node.name) &&
  ['SmallInteger', 'String'].includes(node.type) && (/^\d+$/.test(node.text) || uuid.test(node.text));

// Undo only verified publication ID changes so the caller can compare every
// remaining graph field to the expected native edit.
function normalizeIndependentIds(original, exported) {
  const before = original.graph.nodes;
  const after = JSON.parse(JSON.stringify(exported.graph.nodes));
  assert.equal(after.length, before.length);
  const originals = before.filter(definition);
  assert.ok(originals.length);
  const reserved = new Set(originals.map(node => canonicalId(node.text)));
  const map = new Map();
  const used = new Set();
  const definitions = new Set();
  for (const node of originals) {
    const next = after[node.key];
    assert.equal(next.name, node.name);
    assert.equal(next.type, node.type);
    assert.ok(uuid.test(node.text) ? freshUuid.test(next.text) : /^[12]\d{8}$/.test(next.text) && Number(next.text) < 250000000,
      `Invalid replacement logical ID for SIXX ${node.id}`);
    const value = canonicalId(next.text);
    assert.ok(!reserved.has(value), `Original logical ID reused for SIXX ${node.id}`);
    if (map.has(node.text)) assert.equal(next.text, map.get(node.text));
    else {
      assert.ok(!used.has(value), `Duplicate replacement logical ID for SIXX ${node.id}`);
      used.add(value);
      map.set(node.text, next.text);
    }
    definitions.add(node.key);
    next.text = node.text;
  }
  for (const node of before) {
    if (definitions.has(node.key) || !map.has(node.text)) continue;
    const parent = before[node.parent];
    if (!['expandElements', 'extLibsIDs'].includes(parent?.name) &&
        !(node.name === 'selectedIdString' && parent?.type === 'UserCodeMiltiBlockEditorPositiomStore')) continue;
    assert.equal(after[node.key].text, map.get(node.text), `Stale logical reference at SIXX ${node.id}`);
    after[node.key].text = node.text;
  }
  return after;
}

module.exports = { normalizeIndependentIds };
