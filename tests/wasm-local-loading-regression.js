'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ctx = vm.createContext({ console, WebAssembly, atob, TextDecoder, TextEncoder, setTimeout, clearTimeout, performance });
ctx.window = ctx;
ctx.document = {currentScript: {src: 'file:///test/vendor/tree-sitter/tree-sitter.js'}};
for (const file of ['constants.js', 'parser.js', 'vendor/tree-sitter/tree-sitter.js', 'vendor/tree-sitter/wasm-data.js', 'cpp-syntax.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), ctx, {filename: file});
}
(async () => {
  assert.equal(ctx.DecompressionStream, undefined);
  assert.equal(ctx.Response, undefined);
  await ctx.ino2ubiSyntax.initialize();
  assert.equal(ctx.ino2ubiSyntax.check('void setup() {}\nvoid loop() {}'), null);
  assert.equal(ctx.ino2ubiSyntax.check('void setup() {}\nvoid loop() { int x = 1\n}').code, 'CPP-MISSING-SEMICOLON');
  console.log('Local WASM loading without DecompressionStream, Response or network: passed');
})().catch(error => {console.error(error); process.exitCode = 1;});
