'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { openApp } = require('./lib/ui.js');
const { parseUbi, stableXmlHash, cppSyntax, translationUnit } = require('./lib/ubi.js');

const fixture = `#define REMOTEXY_MODE__WIFI_CLOUD
#define REMOTEXY_CLOUD_SERVER "cloud.remotexy.com"
#define REMOTEXY_CLOUD_PORT 6376
#define REMOTEXY_CLOUD_TOKEN "fixture-token"
#include <WiFi.h>
#include <EEPROM.h>
#include <RemoteXY.h>
#pragma pack(push, 1)
uint8_t const PROGMEM RemoteXY_CONF_PROGMEM[] = {254,1,0,1,0,0,0,1,0,0,1,0,1,0,42};
struct {
  // input variables
  uint8_t switch_01;
  // output variables
  uint8_t led_01;
  // other variable
  uint8_t connect_flag;
} RemoteXY;
#pragma pack(pop)
void setup() { RemoteXY_Init(); EEPROM.begin(RemoteXYEngine.getEepromSize()); }
void loop() { RemoteXYEngine.handler(); }
`;

async function exportUbi(ui) {
  const result = ui.generate();
  assert.ok(result, ui.status().text);
  const xml = await ui.readUbi(result);
  assert.ok(ui.win.ino2ubiCompat.inspectGeneratedXml(xml).valid);
  return { xml, ubi: parseUbi(ui.win, xml) };
}

async function run() {
  const [sketchPath, referencePath] = process.argv.slice(2);
  const source = sketchPath ? fs.readFileSync(sketchPath, 'utf8').replace(/\r\n?/g, '\n') : fixture;
  const input = sketchPath ? 'edit_03' : 'switch_01';
  const output = sketchPath ? 'value_01' : 'led_01';
  const ui = await openApp();
  const { $, win } = ui;
  const button = label => win.document.querySelector(`button[aria-label="${label}"]`);
  const change = (id, value) => { $(id).value = value; $(id).dispatchEvent(new win.Event('change', { bubbles: true })); };
  try {
    ui.setBlockName('RemoteXY');
    ui.code = source;
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    $('btnSuggestParameters').click();
    assert.match($('parameterCandidatesStatus').textContent, /кандидаты не найдены/);
    const baseline = (await exportUbi(ui)).ubi;
    if (referencePath) {
      const ref = parseUbi(win, fs.readFileSync(referencePath).toString('utf16le').replace(/^\ufeff/, ''));
      const legacy = parseUbi(win, win.buildRemoteXYUbi(source, 'RemoteXY', { bidirectional: false }).xml);
      assert.deepEqual(legacy.inputs, ref.inputs);
      assert.deepEqual(legacy.outputs, ref.outputs);
      assert.deepEqual(legacy.params, ref.params);
    }

    const assignment = `RemoteXY.${output} = RemoteXY.${input};`;
    const withoutParameters = source.replace(/\bvoid\s+setup\s*\(/,
      'int userTicks = 0;\nvoid advanceUserTicks() { ++userTicks; }\nvoid setup(')
      .replace(/\bEEPROM\.begin\(RemoteXYEngine\.getEepromSize\(\)\)\s*;/, '$&\nuserTicks = 2;')
      .replace(/\bRemoteXYEngine\.handler\s*\(\s*\)\s*;/, `$&\nadvanceUserTicks();\n${assignment}`);
    ui.code = withoutParameters;
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    const noParameters = await exportUbi(ui);
    assert.deepEqual(noParameters.ubi.params, baseline.params);
    assert.deepEqual(noParameters.ubi.inputs, baseline.inputs);
    assert.deepEqual(noParameters.ubi.outputs, baseline.outputs);
    assert.match(noParameters.ubi.section('declare', 'display'), /void advanceUserTicks_<UID>\(\)\s*\{\s*\+\+userTicks_<UID>/);
    assert.match(noParameters.ubi.section('setup', 'display'), /userTicks_<UID> = 2;/);
    const noParameterLoop = noParameters.ubi.section('loop', 'display');
    assert.match(noParameterLoop, /advanceUserTicks_<UID>\(\);/);
    assert.match(noParameterLoop, new RegExp(`rxyField_${output} = remoteXYBridgeData\\.rxyField_${input};`));
    assert.match(noParameterLoop, /remoteXYBridgePrefs\.putBytes/);

    const savedWithoutParameters = await ui.readText(ui.saveProject());
    const legacyWithoutParameters = JSON.parse(savedWithoutParameters);
    delete legacyWithoutParameters.parsed.remoteXYUser;
    await ui.openProjectFile('old-remote.i2u.json', JSON.stringify(legacyWithoutParameters));
    assert.ok(!ui.status().error, ui.status().text);
    assert.equal(stableXmlHash(win, (await exportUbi(ui)).xml), stableXmlHash(win, noParameters.xml));

    const direct = withoutParameters.replace(/^#define REMOTEXY_MODE__[^\n]+\n/m, '')
      .replace(/\bRemoteXY_Init\s*\(\s*\)\s*;/,
        'CRemoteXYGui *gui = RemoteXYEngine.addGui(RemoteXY_CONF_PROGMEM, &RemoteXY);\n' +
        'CRemoteXYNet *net = new CRemoteXYNet_WiFi("fixture-ssid", "fixture-password");\n' +
        'gui->addConnectionCloud(net, REMOTEXY_CLOUD_SERVER, REMOTEXY_CLOUD_PORT, REMOTEXY_CLOUD_TOKEN);');
    ui.code = direct;
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    assert.equal(stableXmlHash(win, (await exportUbi(ui)).xml), stableXmlHash(win, noParameters.xml));

    const rejected = withoutParameters.replace(assignment, assignment.replace(input, 'missingField'));
    ui.code = rejected;
    const expectedLine = rejected.split('\n').findIndex(line => line.includes('missingField')) + 1;
    for (const action of [() => ui.parse(), () => $('btnCheckEsp32').click(), () => assert.equal(ui.generate(), null)]) {
      action();
      assert.match(ui.status().text, /поле «missingField» отсутствует/);
      const jump = $('esp32Diagnostics').querySelector('.diagnostic-line');
      assert.match(jump.textContent, new RegExp(`Строка ${expectedLine},`));
      jump.click();
      assert.equal($('codeInput').selectionStart, rejected.indexOf('missingField'));
    }
    ui.code = withoutParameters.replace(assignment, 'if (true) { RemoteXYEngine.handler(); }');
    ui.parse();
    assert.match(ui.status().text, /служебная операция или имя «RemoteXYEngine»/);
    assert.equal(ui.generate(), null);

    ui.code = withoutParameters.replace('int userTicks = 0;', 'extern "C" { void userHook(); }\nint userTicks = 0;');
    ui.parse();
    assert.match(ui.status().text, /\[CPP-TYPE-SCOPE\].*глобальная конструкция «extern»/);
    assert.ok($('esp32Diagnostics').querySelector('.diagnostic-line'));
    assert.equal(ui.generate(), null);

    ui.code = withoutParameters.replace('int userTicks = 0;', 'static_assert(true, "user check");\nint userTicks = 0;');
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    assert.match((await exportUbi(ui)).ubi.section('declare', 'display'), /static_assert\(true, "user check"\);/);

    const control = `if (threshold > 0) { RemoteXY.${output} = RemoteXY.${input}; }`;
    const edited = source.replace(/\bvoid\s+setup\s*\(/, 'static const int threshold = 9;\nvoid setup(')
      .replace(/\bRemoteXYEngine\.handler\s*\(\s*\)\s*;/, '$&\n' + control);
    ui.code = edited;
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    $('btnSuggestParameters').click();
    const offered = Array.from($('parameterCandidatesBody').querySelectorAll('input'));
    assert.deepEqual(offered.map(item => item.getAttribute('aria-label')), ['Выбрать threshold']);
    offered[0].click();
    $('btnApplyParameterCandidates').click();
    assert.match($('parameterCandidatesStatus').textContent, /Применено параметров: 1/);
    button('Свойства параметра threshold').click();
    change('parameterName', 'Порог RemoteXY');
    change('parameterDefault', '7');
    change('parameterMinimum', '0');
    change('parameterMaximum', '12');
    change('parameterDescription', 'Порог пользовательского кода');
    $('modalSave').click();
    assert.ok($('modalEdit').hidden, $('modalEditBody').textContent);

    ui.code = edited.replace(control, control + '\n  (void)millis();');
    ui.parse();
    assert.ok(!ui.status().error, ui.status().text);
    const saved = await ui.readText(ui.saveProject());
    const parameter = JSON.parse(saved).parsed.variables.threshold;
    assert.deepEqual([parameter.alias, parameter.default, parameter.minimumValue, parameter.maximumValue, parameter.description],
      ['Порог RemoteXY', '7', '0', '12', 'Порог пользовательского кода']);
    const {xml, ubi} = await exportUbi(ui);
    assert.deepEqual(ubi.inputs, baseline.inputs);
    assert.deepEqual(ubi.outputs, baseline.outputs);
    assert.deepEqual(ubi.params.slice(0, -1), baseline.params);
    assert.deepEqual(ubi.params.at(-1), { name: 'Порог RemoteXY', type: 'IntegerDataType' });
    const loop = ubi.section('loop', 'display');
    const apply = loop.indexOf(`<IO:${input}_apply>`);
    const user = loop.indexOf(`remoteXYBridgeData.rxyField_${output} = remoteXYBridgeData.rxyField_${input};`);
    const nvs = loop.indexOf('remoteXYBridgePrefs.putBytes(');
    assert.ok(apply >= 0 && user > apply && nvs > user);
    assert.match(loop, /<PAR:Порог RemoteXY>/);
    assert.match(loop, /\(void\)millis\(\)/);
    assert.equal((loop.match(/RemoteXYEngine\.handler\(/g) || []).length, 1);
    assert.doesNotMatch(ubi.section('setup', 'display'), /RemoteXY_Init|EEPROM\.begin/);
    assert.match(ubi.section('setup', 'display'), /addConnectionCloud/);
    assert.doesNotMatch(ubi.section('declare', 'display'), /\bthreshold\s*=/);
    const cpp = ubi.params.reduce((code, info, index) =>
      code.replaceAll('par_' + info.name, 'param_' + index), translationUnit(ubi));
    assert.deepEqual((await cppSyntax(cpp)).problems, []);

    const reopened = await openApp();
    try {
      await reopened.openProjectFile('remote.i2u.json', saved);
      assert.ok(!reopened.status().error, reopened.status().text);
      const same = JSON.parse(await reopened.readText(reopened.saveProject()));
      assert.deepEqual(same.parsed.variables.threshold, parameter);
      const reopenedXml = (await exportUbi(reopened)).xml;
      assert.equal(stableXmlHash(reopened.win, reopenedXml), stableXmlHash(win, xml));

      reopened.code = withoutParameters;
      reopened.parse();
      assert.match(reopened.status().text, /«threshold».*удалено/);
      const withoutThreshold = (await exportUbi(reopened)).ubi;
      assert.deepEqual(withoutThreshold.params, baseline.params);
      assert.match(withoutThreshold.section('loop', 'display'), /advanceUserTicks_<UID>\(\);/);
    } finally { reopened.close(); }
  } finally { ui.close(); }
  console.log('PASS RemoteXY user code with and without parameters, precise refusal, legacy reopen and bridge behavior');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
