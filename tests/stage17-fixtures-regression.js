'use strict';
// Production index.html + app.js in jsdom. Rebuild the manual FLProg probes
// only when --write-fixtures is explicitly requested.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openApp } = require('./lib/ui.js');
const { parseUbi, cppSyntax, stableXmlHash, assertHistoricalFixture } = require('./lib/ubi.js');
const { root } = require('./lib/load.js');
const dir = path.join(root,'examples','stage17');
const write = process.argv.includes('--write-fixtures');
async function run() {
  for (const name of ['MatrixIsolation','RemoteXYNoParameters']) {
    const remote = name.startsWith('RemoteXY');
    const source = fs.readFileSync(path.join(dir,name+'.ino'),'utf8').replace(/\r\n?/g,'\n');
    const ui = await openApp();
    try {
      assert.equal(ui.win.location.protocol,'file:');
      ui.code = source;
      if (remote) { ui.setBlockName(name); ui.$('btnParseRemoteXY').click(); }
      else { ui.setMultiple(true); ui.parse(); }
      assert.ok(!ui.status().error,ui.status().text);
      ui.$('btnCheckEsp32').click();
      assert.ok(!ui.status().error,ui.status().text);
      const download = ui.generate();
      assert.ok(download,ui.status().text);
      const xml = await ui.readUbi(download);
      const ubi = parseUbi(ui.win,xml);
      assert.ok(ui.win.ino2ubiCompat.inspectGeneratedXml(xml).valid);
      assert.equal(ubi.isUseItOnce,remote);
      const loop = ubi.section('loop','display'), declare = ubi.section('declare','display');
      if (remote) {
        assert.match(loop,/rxyField_value_01\s*=\s*remoteXYBridgeData\.rxyField_edit_03;/);
        assert.doesNotMatch(loop+declare,/\bthreshold\b/);
        assert.equal((loop.match(/RemoteXYEngine\.handler\(/g)||[]).length,1);
        assert.match(loop,/remoteXYBridgePrefs\.putBytes/);
        assert.ok(!ubi.params.some(p=>/threshold|Порог/.test(p.name)));
      } else {
        assert.match(declare,/Matrix_<UID>\[2\]\[3\]/);
        assert.match(loop,/Matrix_<UID>\[1\]\[2\]/);
        const ids=['_A','_B'];
        const section=part=>[ubi.section(part,'syntax','common'),...ids.map(id=>ubi.section(part,'syntax','instance',id))].join('\n');
        const model=[section('declare'),'bool io_Write_A=false,io_Write_B=false; int io_InputValue_A=0,io_InputValue_B=0,io_Result_A=0,io_Result_B=0;',section('function'),'void setup(){',section('setup'),'}','void loop(){',section('loop'),'}'].join('\n');
        assert.deepEqual((await cppSyntax(model)).problems,[]);
        if (process.env.INO2UBI_MATRIX_MODEL) fs.writeFileSync(process.env.INO2UBI_MATRIX_MODEL,model);
      }
      const saved = await ui.readText(ui.saveProject());
      if (write) {
        fs.writeFileSync(path.join(dir,name+'.ubi'),await ui.readBytes(download));
        fs.writeFileSync(path.join(dir,name+'.i2u.json'),saved);
      } else {
        assertHistoricalFixture(ui.win,fs.readFileSync(path.join(dir,name+'.ubi'),'utf16le').replace(/^\ufeff/,''),xml,name);
      }
      const reopened=await openApp();
      try {
        await reopened.openProjectFile(name+'.i2u.json',write?saved:fs.readFileSync(path.join(dir,name+'.i2u.json'),'utf8'));
        assert.ok(!reopened.status().error,reopened.status().text);
        assert.equal(reopened.$('codeInput').value,source);
        const again=reopened.generate();assert.ok(again,reopened.status().text);
        assert.equal(stableXmlHash(reopened.win,await reopened.readUbi(again)),stableXmlHash(ui.win,xml));
      } finally { reopened.close(); }
      console.log('PASS stage17 fixture: '+name+' — export, SIXX, generated code, project reopen');
    } finally {ui.close();}
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
