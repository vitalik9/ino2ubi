'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root}=require('./lib/load');
const {openApp}=require('./lib/ui');
const sample=path.join(root,'tests/user-samples/ECOINS-7-blocks-test.ubl');
const bytes=fs.readFileSync(sample);
const plain=value=>JSON.parse(JSON.stringify(value));
const filter='Фильтр бегущего среднего';
const count='Количество переменных';
const mode='Тип переменных';
const en='Разрешение входа EN';

(async()=>{
  const ui=await openApp();
  try {
    const {win,$}=ui;
    const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject;
    const view=()=>$('generationPreviewCode').querySelector('code').textContent.split('\n// INO2UBI_NATIVE_OUTPUTS_V1 ')[0];
    const label=name=>Array.from($('generationPreviewParameters').querySelectorAll('label')).find(element=>element.textContent.startsWith(name));
    const input=name=>label(name)?.querySelector('input,select');
    const change=(name,value)=>{
      const field=input(name); assert.ok(field && !field.disabled,name);
      field.value=String(value); field.dispatchEvent(new win.Event('change'));
    };
    const save=async()=>JSON.parse(await ui.readText(ui.saveProject()));
    const nativeBytes=project=>Buffer.from(reverse.decode(project.package.reverseImport.original));
    const assertPreview=()=>{
      assert.equal($('btnCodeGeneration').hidden,false);
      assert.equal($('generationCodeView').hidden,false);
      assert.equal($('generationPreviewSettings').hidden,false);
      assert.equal($('generationPreviewSettings').open,true);
    };
    const exportNative=async()=>{
      const download=ui.generate(); assert.ok(download,ui.status().text);
      return Buffer.from(await ui.readBytes(download));
    };
    async function openFile(data,filename,selection) {
      Object.defineProperty($('fileUbi'),'files',{value:[{name:filename,arrayBuffer:async()=>Uint8Array.from(data).buffer}],configurable:true});
      $('fileUbi').dispatchEvent(new win.Event('change'));
      for (let i=0;i<200 && $('ubiPicker').hidden && !ui.status().error;i++) await new Promise(resolve=>setTimeout(resolve,10));
      if (!$('ubiPicker').hidden) {
        const choice=Array.from($('ubiChoice').options).find(option=>!option.disabled && option.textContent.trim().startsWith(selection));
        assert.ok(choice,selection);
        $('ubiChoice').value=choice.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
      }
      assert.equal(ui.status().error,false,ui.status().text);
    }
    const clear=()=>{$('btnClear').click(); $('status').textContent='';};

    await openFile(bytes,path.basename(sample),'1.9.');
    assertPreview();
    const coreOriginal=await save(), coreBytes=nativeBytes(coreOriginal);
    assert.equal(input(filter).value,'5');
    assert.match(label(filter).textContent,/от 0 до 255/);
    assert.match(view(),/RT_HW_STRUCT_SHED\s+shed;/);
    change(filter,'256');
    assert.match($('generationPreviewInputStatus').textContent,/недопустимое значение/);
    assert.match(view(),/RT_HW_STRUCT_SHED\s+shed;/);
    change(filter,'0');
    assert.match($('generationPreviewIssues').textContent,/shed/);
    assert.match($('generationPreviewIssues').textContent,/30731/);
    assert.equal($('generationPreviewIssues').open,true);
    assert.match($('generationPreviewStatus').textContent,/6 неразрешённых/);
    const zero=await save();
    assert.deepEqual(nativeBytes(zero),coreBytes);
    assert.deepEqual(Buffer.from(await exportNative()),coreBytes);
    clear(); await ui.openProjectFile('CORE-preview.i2u.json',JSON.stringify(zero));
    assert.equal(input(filter).value,'0'); assert.match($('generationPreviewIssues').textContent,/shed/);
    $('btnResetGenerationPreview').click();
    assert.equal(input(filter).value,'5'); assert.equal($('generationPreviewIssues').hidden,true);
    assert.match(view(),/const byte ubi_parameter_43 = 5/);
    assert.equal((await save()).package.reverseImport.generationPreviewConfig.length,0);
    assert.deepEqual(await exportNative(),coreBytes);
    console.log('PASS CORE in UBL: accessible controls, bounds, 0/5, diagnostics, reset, JSON, native export');

    clear(); await openFile(coreBytes,'CORE.ubi','Task[Core]');
    assertPreview(); change(filter,'0'); assert.match($('generationPreviewIssues').textContent,/shed/);
    $('btnCodeNative').click(); $('btnCodeGeneration').click(); assertPreview();
    $('btnResetGenerationPreview').click(); assert.equal(input(filter).value,'5');
    assert.deepEqual(await exportNative(),coreBytes);
    console.log('PASS standalone CORE UBI: native/read-only view and preview settings');

    clear(); await openFile(bytes,path.basename(sample),'15.04.');
    assertPreview(); const plotterOriginal=await save(), plotterBytes=nativeBytes(plotterOriginal);
    assert.equal(input(count).options.length,10);
    assert.equal(input(mode).options.length,4);
    assert.match(input(mode).options[0].textContent,/\(B\)/);
    change(count,'5');
    for (const [value,type] of Object.entries({B:'uint8_t',W:'int16_t',L:'int32_t',F:'float'})) {
      change(mode,value); assert.match(view(),new RegExp(`${type} arr\\[ubi_parameter_44\\]`));
      assert.equal([...view().matchAll(/^\s*buf\[\d+\]\s*=\s*ubi_input_\d+;/gm)].length,5);
    }
    change('Ограничение сверху [F]','1.5'); assert.match(view(),/float ubi_parameter_57 = 1\.5;/);
    change(en,'1'); assert.match(view(),/#define ubi_read_run\(\) \(extEN\)/);
    assert.match($('generationPreviewVisibility').textContent,/EN — видим/);
    change(en,'0'); assert.doesNotMatch(view(),/#define ubi_read_run\(\)/);
    $('btnResetGenerationPreview').click();
    assert.equal(input(count).value,'1'); assert.equal(input(mode).value,'B'); assert.equal(input(en).value,'0');
    assert.deepEqual(await exportNative(),plotterBytes);
    console.log('PASS individual Plotter in UBL: modes, count, conditional EN, limits and reset');

    clear(); await openFile(bytes,path.basename(sample),'Начало · Группа «15.КОНСОЛЬ');
    const plotter=Array.from($('packageTree').querySelectorAll('button')).find(button=>button.getAttribute('aria-label')?.includes('Открыть блок 15.04.'));
    assert.ok(plotter,$('packageTree').textContent); plotter.click(); assertPreview();
    const groupBefore=await save(), groupBytes=nativeBytes(groupBefore);
    assert.equal(reader.parse(groupBytes).blocks.length,2);
    change(mode,'W'); change(count,'10'); change(en,'1');
    assert.match(view(),/int16_t arr\[ubi_parameter_44\]/);
    assert.equal([...view().matchAll(/^\s*buf\[\d+\]\s*=\s*ubi_input_\d+;/gm)].length,10);
    assert.match(view(),/#define ubi_read_run\(\) \(extEN\)/);
    assert.ok(!Array.from($('generationPreviewParameters').querySelectorAll('button')).some(button=>button.textContent.includes('по умолчанию')));
    const groupAfter=await save(); assert.deepEqual(nativeBytes(groupAfter),groupBytes);
    assert.deepEqual(plain(groupAfter.package.blocks),plain(groupBefore.package.blocks));
    assert.deepEqual(await exportNative(),groupBytes);
    assert.equal($('btnExportUbiSelection').hidden,false);
    $('btnExportUbiSelection').click();
    const selected=reader.parse(await ui.readBytes(ui.downloads.at(-1)));
    assert.deepEqual(plain(selected.diagnostics),[]);
    assert.equal(selected.blocks.length,1);
    assert.match(selected.blocks[0].name,/15\.04\./);
    assert.equal(selected.blocks[0].parameters.find(item=>item.name===count).form.choices.find(choice=>choice.isDefault).value,'1');
    console.log('PASS Plotter within protected two-block UBL: preview-only edits, UBL and selected UBI export');

    clear(); await openFile(bytes,path.basename(sample),'12.04.');
    assert.equal($('btnCodeGeneration').hidden,true);
    assert.equal($('generationPreviewSettings').hidden,true);
    assert.equal($('generationPreviewParameters').children.length,0);
    const uartBytes=nativeBytes(await save()); assert.deepEqual(await exportNative(),uartBytes);
    clear(); await openFile(uartBytes,'UART.ubi','numUART');
    assert.equal($('btnCodeGeneration').hidden,true);
    assert.equal($('generationPreviewSettings').hidden,true);
    assert.deepEqual(await exportNative(),uartBytes);
    console.log('PASS UART UBL and UBI: no unused preview settings or native changes');
  } finally {ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
