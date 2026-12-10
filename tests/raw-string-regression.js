'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui');
const { exportBlock, runChecks } = require('./lib/load');
const { parseUbi } = require('./lib/ubi');

const raw = (delimiter, content, prefix = '') => prefix + 'R"' + delimiter + '(' + content + ')' + delimiter + '"';
const html = raw('rawliteral', [
  '<!doctype html><meta charset="utf-8">',
  '<style>body[data-mode="on"] { color: red; } /* theme */</style>',
  '<script>',
  'const url = "https://example.test/a?b=1&c=2";',
  'const icon = ICONS[e];',
  'En[bad]; index_html[bad]; config_json[bad]; incoming; outgoing; limit;',
  'int phantom = 1; // in: Ghost',
  '#include <ESP8266WiFi.h>',
  '#include <Network.h>',
  '#define FAKE(a) { a; }',
  '#if UNKNOWN',
  'void loop() { return; }',
  'FlprogHardwarePwmPin pwm(1, 2); pwm.setDuty(15);',
  'ModbusRTU modbus; modbus.setBaudRate(9600); flprog::specialPoll();',
  'WiFi.begin(); ledcAttach(); initFlprogSystemTimer(fake); delay(500); for(;;) {}',
  'RemoteXY_CONF_PROGMEM; PROGMEM; __ino2ubi_numeric_limit; }})wrong"',
  'const unicode = "Ё😀"; // trailing whitespace  ',
  '</script>'
].join('\n'));
const json = raw('0123456789abcdef', '\n{"title":"config_json", "icon":"ICONS[e];",\n "escaped":"a\\\\b\\\"c", "items":[1,2], "text":"<>&"}\n', 'u8');
const helper = raw('x"/*+?.', '){ mismatch )" /* return; missing [ */\nvalue; ([], }  \n');
const setup = raw('', 'WiFi.begin();\nWiFi.begin(); { while (true) ; }', 'L');
const loop = raw('z_9!%[]', '#if WHAT\nbreak; continue; return; incoming; limit; __ino2ubi_numeric_limit;\n', 'u');
const utf32 = raw('_', 'config_json; @value@', 'U');
const macro = raw('M', '"; index_html; ## __COUNTER__');
const source = [
  '#include <Arduino.h>',
  '#define PAYLOAD ' + macro,
  'bool incoming = false; // in',
  'bool outgoing = false; // out',
  'int limit = 1; // par',
  'const char index_html[] PROGMEM = ' + html + ';',
  'const char config_json[] PROGMEM = "" ' + json + ';',
  'int values[2] = {1, 2};',
  'const char* label(const char* value = ' + helper + ') { return value; }',
  'void setup() { (void)' + setup + '; }',
  'void loop() { (void)' + loop + '; (void)' + utf32 + '; (void)PAYLOAD; outgoing = incoming &&',
  '  (index_html[0] != config_json[0] || values[0] > limit || label()[0] == 0); }'
].join('\n');

(async () => {
  const ui = await openApp();
  const {win} = ui;
  try {
    const parsed = win.parseArduinoCode(source);
    assert.deepEqual(Object.keys(parsed.variables), ['incoming','outgoing','limit']);
    assert.deepEqual(Object.keys(parsed.functions), ['label']);
    assert.deepEqual([...parsed.global_includes], ['#include <Arduino.h>']);
    assert.deepEqual([...parsed.defines].map(d=>d.name), ['PAYLOAD']);
    assert.deepEqual([...parsed.static_declarations], [
      'const char index_html[] PROGMEM = ' + html + ';',
      'const char config_json[] PROGMEM = "" ' + json + ';',
      'int values[2] = {1, 2};'
    ]);
    assert.equal(win.ino2ubiSyntax.check(source, {flow:true}), null);
    const check = runChecks(win,source,parsed,true,true);
    assert.deepEqual(check.errors, []);
    assert(check.warnings.every(w=>/по умолчанию/.test(w)), check.warnings.join('\n'));
    const masked = win.maskNonCode(source);
    assert.equal(masked.length, source.length);
    assert.equal(masked.indexOf('void setup'),source.indexOf('void setup'));
    assert.equal(masked.split('\n').length,source.split('\n').length);
    assert.equal(win.cppTokens(source).find(t=>t.pos === source.indexOf(html)).text, html);
    assert.equal(win.ino2ubiCompat.replaceCodeIdentifiers(html+' incoming', {incoming:'alias'}), html+' alias');

    for (const multiple of [false,true]) for (const enable of [false,true]) {
      ui.code = source;
      ui.setEn(enable);
      ui.setMultiple(multiple);
      ui.parse();
      assert.equal(ui.status().error, false, ui.diagnostics());
      const file = ui.generate();
      assert(file, ui.diagnostics());
      const ubi = parseUbi(win, await ui.readUbi(file));
      assert.equal(ubi.isUseItOnce, !multiple);
      const parts = ubi.sections('display');
      assert(parts.declare.includes('index_html_<UID>[] PROGMEM = '+html+';'));
      assert(parts.declare.includes('config_json_<UID>[] PROGMEM = "" '+json+';'));
      assert(parts.declare.includes(macro) && parts.declare.includes(helper));
      assert(parts.setup.includes(setup));
      assert(parts.loop.includes(loop) && parts.loop.includes(utf32));
      assert(parts.loop.includes('index_html_<UID>[0] != config_json_<UID>[0]'));
      assert(!parts.loop.includes('__ino2ubi_numeric_limit_2'));
      if (enable) assert(parts.loop.includes('if (<IO:En>)'));
      for (const suffix of ['ONE','TWO']) {
        const decl = ubi.section('declare','syntax','instance',suffix);
        const body = ubi.section('loop','syntax','instance',suffix);
        assert(decl.includes('index_html_'+suffix+'[] PROGMEM = '+html));
        assert(body.includes('index_html_'+suffix+'[0] != config_json_'+suffix+'[0]'));
      }
    }

    const crlf = source.replace(/\n/g,'\r\n');
    const exported = exportBlock(win, crlf);
    assert.deepEqual(exported.errors, []);
    assert(parseUbi(win, exported.xml).sections('display').declare.includes(html.replace(/\n/g,'\r\n')));
    const staticExport = exportBlock(win,source.replace('const char index_html[]','static const char index_html[]'));
    assert.deepEqual(staticExport.errors, []);
    assert(parseUbi(win, staticExport.xml).sections('display').declare.includes('static const char index_html_<UID>[] PROGMEM'));
    const pack = win.ino2ubiProfessional.build({
      template:win.ino2ubiProfessionalTemplate, name:'Pack',
      blocks:[{name:'Raw assets', source, allowMultipleInstances:true}]
    });
    assert(parseUbi(win, pack.xml).sections('display').declare.includes(json));

    const realApi = source.replace('outgoing = incoming &&','flprog::specialPoll(); outgoing = incoming &&');
    const issues = win.ino2ubiDiagnostics.enrich(realApi,win.ino2ubiFlprogApiAudit.analyze(realApi));
    const apiWarning = issues.find(issue=>issue.message.startsWith('flprog::specialPoll()'));
    assert(apiWarning);
    assert.equal(apiWarning.offset,realApi.lastIndexOf('flprog::specialPoll()'));

    for (const [declaration, message] of [
      ['int ICONS[e];', /Массив ICONS\[e\]/],
      ['int bad[] = {1, 2};', /Массив bad\[\]/],
      ['const char bad[] PROGMEM = {1, 2};', /Массив bad\[\]/],
      ['const char bad[N] PROGMEM = '+html+';', /Массив bad\[N\]/],
      ['int overflow[1] = {1, 2};', /слишком много элементов/],
      ['int index_html[2];', /Конфликт имени массива index_html/]
    ]) {
      const sketch = source + '\n' + declaration;
      const result = exportBlock(win,sketch);
      assert(result.errors.some(e=>message.test(e)), result.errors.join('\n'));
      if (declaration === 'int ICONS[e];') {
        const diagnostic = win.ino2ubiDiagnostics.enrich(sketch,{errors:result.errors})[0];
        assert(diagnostic.offset >= source.length, 'the diagnostic must locate actual C++');
      }
    }
    for (const [broken, message] of [
      ['R"bad(unclosed text','Не закрыт сырой строковый литерал'],
      ['R"too long(x)too long"','Недопустимый разделитель'],
      ['R"0123456789abcdefg(x)0123456789abcdefg"','Недопустимый разделитель']
    ]) {
      const sketch = 'void setup() {}\nvoid loop() { (void)' + broken + '; }';
      const issue = win.ino2ubiSyntax.check(sketch);
      assert(issue.message.includes(message), issue.message);
      assert.equal(issue.offset, sketch.indexOf(broken));
    }
    const noSemicolon = source.replace(json+';',json);
    const issue = win.ino2ubiSyntax.check(noSemicolon);
    assert.equal(issue.code,'CPP-MISSING-SEMICOLON');
    assert.equal(issue.offset, noSemicolon.indexOf(json)+json.length);
    console.log('PASS raw strings: lexical offsets, diagnostics, PROGMEM, four UBI modes and exact payloads');
  } finally {
    ui.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
