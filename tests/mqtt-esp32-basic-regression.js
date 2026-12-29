'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui');

const filename = 'MQTT_ESP32_Main_v.7.0.2_(Code_-_Basic).ubi';
const original = fs.readFileSync(path.join(__dirname, '..', 'examples', filename));

async function main() {
  const ui = await openApp();
  const { $, win } = ui;
  try {
    const parsed = win.ino2ubiReverseParser.parse(original);
    assert.equal(parsed.diagnostics.length, 0);
    const input = $('fileUbi');
    Object.defineProperty(input, 'files', {
      value: [{ name: filename, arrayBuffer: async () => Uint8Array.from(original).buffer }]
    });
    input.dispatchEvent(new win.Event('change'));
    for (let i = 0; i < 500 && ui.status().text === 'Чтение UBI/UBL…'; i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    if (!$('ubiPicker').hidden) {
      $('ubiChoice').selectedIndex = 0;
      $('btnImportUbi').click();
    }
    const source = $('codeInput').value;
    assert.match(source, /AsyncMqttClient/);
    assert.equal(ui.status().error, false);
    assert.equal($('coreVersion').value, '2.0.17');
    assert.equal($('btnAdaptCode').hidden, true);

    const files = $('ubiAttachment');
    assert.equal($('ubiAttachments').hidden, false);
    assert.equal($('ubiAttachments').open, false);
    assert.ok(files.size > 1);
    const fileCount = 168;
    assert.equal(files.options.length, fileCount);
    assert.match($('ubiAttachmentSummary').textContent, new RegExp(`\\(${fileCount}\\)`));
    assert.ok([...files.options].every(option => option.textContent.trim() &&
      parsed.graph.nodes[option.value]?.type === 'ByteArray'));
    $('ubiAttachmentSummary').click();
    assert.equal($('ubiAttachments').open, true);
    const header = [...files.options].find(option => /\/AsyncMqttClient\.h$/.test(option.textContent));
    assert.ok(header);
    files.value = header.value;
    $('btnDownloadUbiAttachment').click();
    const download = ui.downloads.at(-1);
    assert.equal(download.name, 'AsyncMqttClient.h');
    assert.deepEqual(Buffer.from(await ui.readBytes(download)), Buffer.from(parsed.graph.nodes[header.value].text, 'hex'));

    $('btnCheckEsp32').click();
    const diagnostics = $('esp32Diagnostics');
    const rows = [...diagnostics.querySelectorAll('.diagnostic-item')];
    assert.equal(rows.filter(row => row.matches('.diagnostic-warning, .diagnostic-error')).length, 0, ui.diagnostics());
    const callbacks = rows.filter(row => row.textContent.includes('[CPP-UNUSED-PARAMETER]'));
    assert.equal(callbacks.length, 5, ui.diagnostics());
    for (const row of callbacks) {
      assert.ok(row.matches('.diagnostic-info'));
      assert.match(row.textContent, /обязательную сигнатуру/);
      assert.equal(row.querySelector('.diagnostic-fix'), null);
    }
    for (const name of ['AsyncTCP', 'async-mqtt-client']) {
      assert.ok(rows.some(row => row.textContent.includes('[CPP-LIBRARY-SOURCE]') && row.textContent.includes(name)));
    }
    assert.equal(diagnostics.querySelector('[data-library-replacements]'), null);
    const request = diagnostics.querySelector('[data-library-replacement-request]');
    assert.ok(request, ui.diagnostics());
    request.click();
    assert.equal(diagnostics.querySelector('[data-library-replacements]').open, true);
    assert.ok(diagnostics.querySelector('[data-replacement-header="AsyncMqttClient.h"]'));
    assert.doesNotMatch(ui.diagnostics(), /input(?:Topic|Message)\.begin/);
    assert.equal(diagnostics.querySelector('[data-replacement-action="apply"]').disabled, true);
    assert.equal($('codeInput').value, source);
    const exported = ui.generate();
    assert.ok(exported, ui.status().text);
    assert.deepEqual(Buffer.from(await ui.readBytes(exported)), original);

    const analyze = win.ino2ubiPlatformCompatibility.analyze;
    const profile = win.ino2ubiCompat.profileForCore('2.0.17');
    const settings = { embeddedLibraries: parsed.blocks[0].libraries };
    const independent = source.replace('mqttClient.onConnect(onMqttConnect);', '') + '\nvoid helper(int spare) {}\n';
    const warnings = analyze(independent, null, profile, settings).issues
      .filter(issue => issue.code === 'CPP-UNUSED-PARAMETER' && issue.severity === 'warning');
    assert.ok(warnings.some(issue => issue.message.includes('«spare»')));
    assert.ok(warnings.some(issue => issue.message.includes('«sessionPresent»')));
    console.log(`PASS ESP32 Basic MQTT: ${fileCount} attachments, five callback notices, optional preview, unchanged export`);
  } finally {
    ui.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
