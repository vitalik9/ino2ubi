'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {root} = require('./lib/load');
const {openApp} = require('./lib/ui');
(async () => {
  const ui = await openApp();
  try {
    async function open(filename) {
      const bytes = fs.readFileSync(filename), input = ui.$('fileUbi');
      Object.defineProperty(input, 'files', {value:[{name:path.basename(filename),arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
      input.dispatchEvent(new ui.win.Event('change'));
      for(let i=0;i<200 && ui.status().text.includes('Чтение UBI/UBL');i++) await new Promise(r=>setTimeout(r,10));
      if(!ui.$('ubiPicker').hidden) ui.$('btnImportUbi').click();
      assert.equal(ui.status().error,false,ui.status().text);
      return bytes;
    }
    function row(key) {const r=[...ui.$('varBody').rows].find(r=>r.dataset.key===key);assert.ok(r,key);return r;}
    await open(path.join(root,'examples/stage17/MatrixIsolation.ubi'));
    const matrixRow=row('Write');assert.equal(matrixRow.cells[0].textContent,'Write');
    for(const r of ui.$('varBody').rows) if(r.dataset.type==='variable' && r.cells[2].textContent==='parameter') assert.equal(r.cells[0].textContent,r.dataset.key);
    ui.$('btnClear').click();
    if(process.argv[2]) {
      const bytes=await open(process.argv[2]);
      const expected={'ubi_input_1':'En','ubi_input_2':'NumGroup','ubi_input_3':'VP','ubi_input_4':'VP1','ubi_input_5':'VP2','ubi_input_6':'VP3'};
      function verify(){
        const pins=[...ui.$('varBody').rows].filter(r=>r.dataset.type==='physical-pin');
        assert.deepEqual(pins.map(r=>r.cells[0].textContent),['Pin1','Pin2']);
        const param=row('ubi_parameter_30');
        assert.equal(param.cells[0].textContent,'ubi_parameter_30');
        assert.equal(param.cells[3].textContent,'Тип использования');
        for(const [key,label] of Object.entries(expected)) {
          assert.equal(row(key).cells[0].textContent,label,key);
          assert.equal(row(key).cells[3].textContent,label,key);
        }
        for(const r of ui.$('varBody').rows) {
          if(r.dataset.type==='variable' && ['input','output'].includes(r.cells[2].textContent))
            assert.equal(r.cells[0].textContent,r.cells[3].textContent,r.dataset.key);
          if(r.dataset.type==='variable' && r.cells[2].textContent==='parameter')
            assert.equal(r.cells[0].textContent,r.dataset.key,r.dataset.key);
        }
      }
      verify();
      const saved=ui.saveProject();assert.ok(saved);const text=await ui.readText(saved);
      ui.$('btnClear').click();ui.$('status').textContent='';await ui.openProjectFile('encoder.i2u.json',text);verify();
      const download=ui.generate();assert.ok(download,ui.status().text);assert.deepEqual(Buffer.from(await ui.readBytes(download)),bytes);
    }
    if(process.argv[3]) {
      ui.$('btnClear').click();await open(process.argv[3]);
      const contacts=[...ui.$('varBody').rows].filter(r=>r.dataset.type==='variable' && ['input','output'].includes(r.cells[2].textContent));
      assert.ok(contacts.length>0);for(const r of contacts) assert.equal(r.cells[0].textContent,r.cells[3].textContent);
      assert.ok(ui.generate(),ui.status().text);
    }
    ui.$('btnClear').click();ui.code='bool inGo=false; // in: Разрешение работы\nvoid setup() {}\nvoid loop() {}';ui.parse();assert.equal(row('inGo').cells[0].textContent,'inGo');
    console.log('PASS imported FLProg labels, stable C++ keys, ordinary INO names' + (process.argv[2]?', encoder JSON and exact native export':''));
  } finally {ui.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
