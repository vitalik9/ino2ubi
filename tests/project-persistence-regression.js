'use strict';

const assert = require('node:assert/strict');
const { openApp } = require('./lib/ui.js');
const { stableXmlHash } = require('./lib/ubi.js');

const source = `bool Gate = true; // par
int Limit = 4; // par
bool Reset = false; // in
int Out = 0; // out
int counter = 0;
int getStep() { return 1; }
void setup() { counter = 0; }
void loop() { if (Reset) counter = 0; Out = counter; }
`;

const remote = `#define REMOTEXY_MODE__WIFI
#define REMOTEXY_SERVER_PORT 6377
#include <RemoteXY.h>
uint8_t const PROGMEM RemoteXY_CONF_PROGMEM[] = {254,1,0,1,0,0,0,1,0,0,1,0,1,0,42};
struct {
// input variables
uint8_t switch_01;
// output variables
uint8_t led_01;
// other variable
uint8_t connect_flag;
} RemoteXY;
`;

const editSource = (ui, text) => {
  ui.code = text;
  ui.$('codeInput').dispatchEvent(new ui.win.Event('input', { bubbles: true }));
};
const save = async ui => JSON.parse(await ui.readText(ui.saveProject()));
async function hashUbi(ui) {
  const download = ui.generate();
  assert.ok(download, ui.status().text);
  return stableXmlHash(ui.win, await ui.readUbi(download));
}

async function run() {
  const ui = await openApp();
  const { $, win } = ui;
  try {
    const parsed = win.parseArduinoCode(source);
    Object.assign(parsed.variables.Gate, { scope: 'common', species: 'checkbox', checkboxText: 'Показывать предел' });
    Object.assign(parsed.variables.Limit, { alias: 'Предел', species: 'input', minimumValue: '1', maximumValue: '9',
      description: 'Настройка экземпляра', conditionType: 'true', condition: 'Show limit' });
    parsed.variables.Reset.alias = 'ResetSwitch';
    parsed.variables.Out.alias = 'CountOut';
    parsed.functions.getStep.body = 'return 2;';
    parsed.conditions = [{ name: 'Show limit', scope: 'common', parts: [{ parameter: 'Gate', operator: '==', value: true }] }];
    parsed.commonCode = { declare: 'const int sharedBias = 1;', symbols: ['sharedBias'] };
    parsed.codeParts = [{ name: 'Step', scope: 'instance', section: 'loop', position: 'insert',
      source: 'counter += getStep() + sharedBias;', conditionType: 'false', condition: 'Show limit' }];
    parsed.autoCommonCode = false;
    const original = win.ino2ubiCompat.makeProject(source, parsed, { blockName: 'SavedBlock', blockDescription: 'Sample',
      enableInput: true, allowMultipleInstances: true, targetProfile: 'esp32-arduino-3.3.11' });
    await ui.openProjectFile('old.i2u.json', JSON.stringify(original));
    assert.ok(!ui.status().error, ui.status().text);
    const baselineHash = await hashUbi(ui);
    const baseline = await save(ui);
    assert.deepEqual(baseline.parsed, JSON.parse(JSON.stringify(parsed)));
    assert.equal(baseline.settings.targetProfile, 'esp32-arduino-3.3.11');
    assert.equal(baseline.settings.enableInput, true);
    assert.equal(baseline.settings.allowMultipleInstances, true);
    assert.ok(!Object.hasOwn(baseline, 'parsedSource'), 'clean project remains backward compatible');

    for (const corrupt of [
      doc => { doc.parsed.variables.Out = null; },
      doc => { doc.parsed.codeParts[0].condition = 'Missing condition'; },
      doc => { doc.parsedSource = {}; }
    ]) {
      const faulty = JSON.parse(JSON.stringify(baseline));
      faulty.settings.blockName = 'ShouldNotReplace';
      corrupt(faulty);
      await ui.openProjectFile('broken.i2u.json', JSON.stringify(faulty));
      assert.match(ui.status().text, /Ошибка открытия/);
      assert.deepEqual(await save(ui), baseline);
    }

    const draftSource = source + '\n// незавершённая правка\n';
    editSource(ui, draftSource);
    const draft = await save(ui);
    assert.equal(draft.code, draftSource);
    assert.equal(draft.parsedSource, source);
    assert.deepEqual(draft.parsed, baseline.parsed);
    const reopened = await openApp();
    try {
      await reopened.openProjectFile('draft.i2u.json', JSON.stringify(draft));
      assert.match(reopened.status().text, /Черновик/);
      assert.deepEqual(await save(reopened), draft);
      assert.equal(reopened.generate(), null);
      editSource(reopened, source);
      assert.equal(await hashUbi(reopened), baselineHash);
    } finally { reopened.close(); }

    await ui.openProjectFile('new.ino', 'void setup() {');
    const unparsed = await save(ui);
    assert.equal(unparsed.parsedSource, null);
    await ui.openProjectFile('old.i2u.json', JSON.stringify(baseline));
    assert.equal(await hashUbi(ui), baselineHash);
    await ui.openProjectFile('unparsed.i2u.json', JSON.stringify(unparsed));
    assert.equal($('codeInput').value, unparsed.code);
    assert.equal($('varBody').rows.length, 0);
    assert.equal(ui.generate(), null);

    $('coreVersion').value = '2.0.17';
    $('coreVersion').dispatchEvent(new win.Event('change'));
    await ui.openProjectFile('remotexy.ino', remote);
    assert.ok(!ui.status().error, ui.status().text);
    $('remoteXYBidirectional').click();
    assert.ok(!$('remoteXYBidirectional').checked);
    const row = $('varBody').querySelector('[data-key="switch_01"]');
    row.dispatchEvent(new win.MouseEvent('dblclick'));
    $('editAlias').value = 'SavedSwitch';
    $('modalSave').click();
    $('remoteXYEepromOffset').value = '12';
    $('blockDesc').value = 'Remote description';
    const remoteHash = await hashUbi(ui);
    const remoteProject = await save(ui);
    assert.equal(remoteProject.settings.remoteXYBidirectional, false);
    await ui.openProjectFile('remote.i2u.json', JSON.stringify(remoteProject));
    assert.equal($('remoteXYEepromOffset').value, '12');
    assert.equal($('blockDesc').value, 'Remote description');
    assert.equal($('varBody').querySelector('[data-key="switch_01"]').cells[3].textContent, 'SavedSwitch');
    assert.equal(await hashUbi(ui), remoteHash);
    delete remoteProject.settings.remoteXYBidirectional;
    await ui.openProjectFile('old-remote.i2u.json', JSON.stringify(remoteProject));
    assert.ok(!$('remoteXYBidirectional').checked);
    assert.equal(await hashUbi(ui), remoteHash);
    remoteProject.settings.targetProfile = 'esp32-arduino-3.3.11';
    await ui.openProjectFile('broken-remote.i2u.json', JSON.stringify(remoteProject));
    assert.match(ui.status().text, /Ошибка открытия.*RemoteXY/);
    assert.equal(await hashUbi(ui), remoteHash);

    const input = $('fileIno');
    let finishRead;
    const slowFile = { name: 'slow.ino', arrayBuffer: () => new Promise(resolve => { finishRead = resolve; }) };
    Object.defineProperty(input, 'files', { value: [slowFile], configurable: true });
    input.dispatchEvent(new win.Event('change'));
    await ui.openProjectFile('latest.i2u.json', JSON.stringify(baseline));
    finishRead(new TextEncoder().encode('void setup() {}').buffer);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(await save(ui), baseline);
  } finally { ui.close(); }
  console.log('PASS project round trip, drafts, legacy RemoteXY and atomic open');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
