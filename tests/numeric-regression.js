/* Regression tests for C++ numeric parameter literals. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const dir = path.resolve(__dirname, '..');
const ctx = {window:{}, crypto:require('crypto').webcrypto, console};
ctx.window.window = ctx.window;
vm.createContext(ctx);
for (const f of ['constants.js','parser.js','string-params.js','number-literals.js','ble-support.js','generator.js','conversion-safety.js','compat.js','diagnostics.js']) {
  vm.runInContext(fs.readFileSync(path.join(dir,f),'utf8'),ctx,{filename:f});
}
const api=ctx.window, n=api.ino2ubiNumberLiterals;
const valid=[
  ['60000UL','unsigned long','60000'],
  ['123U','unsigned long','123'],['123uL','unsigned long','123'],
  ['42L','long','42'],['42lU','unsigned long','42'],
  ['42ULL','unsigned long','42'],['42llu','unsigned long','42'],
  ['0xFFu','byte','255'],['0b1010U','int','10'],['077UL','int','63'],
  ["60'000UL",'unsigned long','60000'],['4294967295UL','unsigned long','4294967295'],
  ['-32768','int16_t','-32768'],['65535U','uint16_t','65535'],
  ['-1L','long','-1'],['0','uint8_t','0']
];
for (const [literal,type,value] of valid) {
  assert.strictEqual(n.normalizeInteger(literal,type,'esp32','test'),value,`${literal} -> ${value}`);
}
const invalid=[
  ['4294967296UL','unsigned long'],['-1','unsigned long'],
  ['256U','uint8_t'],['65536U','uint16_t'],['32768','int16_t'],
  ['2147483648','long'],['-2147483649','long'],
  ['60000FL','unsigned long'],['60000ULUL','unsigned long'],
  ['5000lL','unsigned long'],['5000uLl','unsigned long'],
  ['12.5F','int'],['1 + 2','int'],['0xGGU','int'],['089','int'],
  ["60''000UL",'unsigned long']
];
for(const [literal,type] of invalid) {
  assert.throws(()=>n.normalizeInteger(literal,type,'esp32','test'), /Некорректное целочисленное значение параметра test/,literal);
}
assert.strictEqual(n.normalizeInteger('32767','int','nano','I'),'32767');
assert.throws(()=>n.normalizeInteger('32768','int','nano','I'), /диапазон int/);
assert.strictEqual(n.normalizeInteger('32768','int','esp32','I'),'32768');
// Integer parameter defaults through the PRODUCTION pipeline (Code Professional, jsdom). The BLE sketch that
// used to carry HoldTimeMs is covered by the legacy BLE suite; the numeric behaviour is checked on a plain sketch.
const L=require('./lib/load.js'), UBI=require('./lib/ubi.js');
const { openApp } = require('./lib/ui');

async function numericMacros() {
  const ui = await openApp();
  const { $, win } = ui;
  const literals = ['5000', '5000L', '5000UL', '5000u', '5000lU', '5000ll', '5000LL', '5000uLL', '5000llu'];
  const declarations = literals.map((value, i) => '#define PERIOD_' + i + ' ' + value).concat([
    '#define MIN_HYSTERESIS 0.2f', '#define HIGH_HYSTERESIS 0.2F',
    '#define WRAP_MASK 0xFFFFFFFFUL', '#define WIDE_MASK 18446744073709551615ULL',
    "#define CAPACITY 0b1'00uL", 'static int samples[CAPACITY] = {1, 2};',
    'unsigned long lastMs = 0;', 'unsigned long lastUs = 0;'
  ]).join('\n');
  const source = declarations + '\nvoid setup() {}\nvoid loop() {\n' +
    '#if CAPACITY == 4UL\n' +
    'if (millis() - lastMs >= PERIOD_1 && micros() - lastUs >= PERIOD_2) {\n' +
    '  samples[0] = int(MIN_HYSTERESIS + HIGH_HYSTERESIS + PERIOD_0);\n' +
    '  (void)(WRAP_MASK & WIDE_MASK);\n' +
    '}\n#else\nsamples[1] = 11;\n#endif\n}';
  const reverse = win.ino2ubiReverseProject;
  const parse = bytes => win.ino2ubiReverseParser.parse(bytes);
  const fixes = () => $('esp32Diagnostics').querySelectorAll('.diagnostic-fix');
  const setCore = core => {
    $('coreVersion').value = core;
    $('coreVersion').dispatchEvent(new win.Event('change'));
  };
  function assertMacros(code, suffix) {
    assert.deepEqual(Array.from(code.matchAll(/^#define PERIOD_\d+\S*\s+(\S+)$/gm), m => m[1]), literals);
    assert.match(code, new RegExp('#define MIN_HYSTERESIS' + suffix + ' 0\\.2f'));
    assert.match(code, new RegExp('#define HIGH_HYSTERESIS' + suffix + ' 0\\.2F'));
    assert.match(code, /#define CAPACITY\S* 0b1'00uL/);
    assert.match(code, /#define WRAP_MASK\S* 0xFFFFFFFFUL/);
    assert.match(code, /#define WIDE_MASK\S* 18446744073709551615ULL/);
  }
  try {
    const edited = win.parseArduinoCode(source);
    const capacity = edited.defines.find(define => define.name === 'CAPACITY');
    capacity.value = '1UL';
    assert.deepEqual(Array.from(win.ino2ubiCompat.checkArrayAndDefineSafety(source, edited).errors), []);
    delete capacity.raw;
    assert.match(win.ino2ubiCompat.checkArrayAndDefineSafety(source, edited).errors.join('\n'),
      /слишком много элементов инициализации \(2\)/);
    for (const core of ['2.0.17', '3.1.2']) {
      setCore(core);
      ui.setMultiple(true);
      ui.code = source;
      ui.parse();
      assert.equal($('coreVersion').value, core);
      assert.equal(ui.diagnostics(), '');
      const profile = win.ino2ubiCompat.profileForCore(core);
      const checked = win.ino2ubiPlatformCompatibility.inspect(source, profile);
      assert.doesNotMatch(checked.definite, /samples\[1\]/);
      const file = ui.generate();
      assert.ok(file, ui.status().text);
      const xml = await ui.readUbi(file);
      const cpp = UBI.translationUnit(UBI.parseUbi(win, xml), '_Selected');
      assertMacros(cpp, '__Selected');
      assert.match(cpp, /static int samples__Selected\[CAPACITY__Selected\]/);
      assert.match(cpp, /#if CAPACITY__Selected == 4UL/);
      assert.match(cpp, /millis\(\).*PERIOD_1__Selected.*micros\(\).*PERIOD_2__Selected/);
      assert.deepEqual((await UBI.cppSyntax(cpp)).problems, []);
      const bytes = await ui.readBytes(file);
      const imported = parse(bytes);
      assert.equal(imported.diagnostics.length, 0);
      const workspace = reverse.project(imported, reverse.choices(imported)[0], { filename: file.name, core }).workspace;
      assert.ok(workspace, 'single UBI reconstruction');
      assert.equal(workspace.reverseImport.blockers.length, 0);
      assertMacros(workspace.source, '');
      const input = $('fileUbi');
      Object.defineProperty(input, 'files', { configurable: true, value: [{ name: file.name,
        arrayBuffer: async () => Uint8Array.from(bytes).buffer }] });
      input.dispatchEvent(new win.Event('change'));
      for (let i = 0; i < 100 && ui.status().text === 'Чтение UBI/UBL…'; i++)
        await new Promise(resolve => setTimeout(resolve, 10));
      assert.match(ui.status().text, /Открыта реконструкция/);
      assert.equal($('coreVersion').value, core);
      const roundtrip = ui.generate();
      assert.ok(roundtrip, ui.status().text);
      assertMacros(UBI.translationUnit(UBI.parseUbi(win, await ui.readUbi(roundtrip)), '_Selected'), '__Selected');
      $('btnClear').click();

      ui.code = source.replace('{1, 2}', '{1, 2, 3, 4, 5}');
      ui.parse();
      assert.match(ui.diagnostics(), /слишком много элементов инициализации \(5\)/);
      assert.equal(ui.generate(), null);

      ui.code = source.replace('#if CAPACITY == 4UL', '#if (MIN_HYSTERESIS > 0)');
      ui.parse();
      assert.match(ui.diagnostics(), /CPP-NUMERIC-CONDITION.*MIN_HYSTERESIS/s);
      assert.equal(fixes().length, 0);
      ui.code = source.replace('#if CAPACITY == 4UL', '#if defined(MIN_HYSTERESIS)');
      ui.parse();
      assert.ok(ui.generate(), ui.status().text);

      const split = '#define MIN_PRD 50' + '\\\n' + '00UL\nvoid setup() {}\nvoid loop() { (void)MIN_PRD; }';
      ui.code = split;
      ui.parse();
      assert.match(ui.diagnostics(), /CPP-MULTILINE/);
      assert.equal(fixes().length, 1);
      fixes()[0].click();
      assert.equal($('quickFixPreview').hidden, false);
      assert.match($('quickFixChanges').textContent, /#define MIN_PRD 5000UL/);
      assert.equal($('codeInput').value, split);
      $('applyQuickFix').click();
      assert.equal($('codeInput').value, split.replace('50\\\n00UL', '5000UL\n'));
      assert.ok(ui.generate(), ui.status().text);
      $('undoQuickFix').click();
      assert.equal($('codeInput').value, split);
      assert.match(ui.diagnostics(), /CPP-MULTILINE/);
      ui.code = split.replace('00UL', '00UL + 1');
      ui.parse();
      assert.equal(fixes().length, 0);
    }
    console.log('PASS numeric macros on ESP32 Core 2.0.17 and ESP8266 Core 3.1.2, C++, reverse import and local Quick Fix');
  } finally { ui.close(); }
}
(async()=>{
  const win=L.loadProduction();
  const source='/* Hold */\nunsigned long HoldTimeMs = 60000UL; // par\nbool outOn = false; // out\nvoid setup() {}\nvoid loop() { outOn = HoldTimeMs > 100; }';
  const exported=L.exportBlock(win,source);
  assert.deepStrictEqual(exported.errors,[],exported.errors.join('; '));
  assert(win.ino2ubiCompat.inspectGeneratedXml(exported.xml).valid,'XML references valid');
  assert(/sixx\.name="defaultValue" sixx\.type="SmallInteger" sixx\.env="Core"\s*>60000<\/sixx\.object>/.test(exported.xml),'Professional XML stores 60000');
  assert(!/>60000UL</.test(exported.xml),'suffix must be stripped');
  assert.strictEqual(UBI.parseUbi(win,exported.xml).params.find(x=>x.name==='HoldTimeMs').type,'UnsignedLongDataType');
  // A parameter that exceeds the target range is rejected with the source line and blocks the export.
  const overflow=source.replace('60000UL','4294967296UL');
  const parsedOverflow=win.parseArduinoCode(overflow);
  const errors=L.runChecks(win,overflow,parsedOverflow,false,true).errors;
  assert(errors.some(e=>e.includes('HoldTimeMs')&&e.includes('4294967296UL')),errors.join('; '));
  const issues=win.ino2ubiDiagnostics.enrich(overflow,{errors});
  const expectedLine=overflow.slice(0,overflow.indexOf('unsigned long HoldTimeMs =')).split('\n').length;
  assert(issues.some(i=>i.message.includes('HoldTimeMs')&&i.line===expectedLine),'report source line');
  assert(L.exportBlock(win,overflow).errors.length>0,'export must be blocked');
  console.log(`PASS numeric regression: ${valid.length} valid, ${invalid.length} invalid, AVR/ESP32 bounds, Professional XML and diagnostic source line`);
  win.close();
  await numericMacros();
})().catch(e=>{console.error(e);process.exit(1);});
