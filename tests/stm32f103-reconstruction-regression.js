'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const { root }=require('./lib/load');
const { openApp }=require('./lib/ui');

(async()=>{
  const ui=await openApp(),{win,$}=ui,reader=win.ino2ubiReverseParser,reverse=win.ino2ubiReverseProject,native=win.ino2ubiNativePackage;
  const original=fs.readFileSync(path.join(root,'examples/PWM_STM32.ubl'));
  const stage=path.join(root,'examples/stage32.5');
  const fixtures=process.argv.includes('--fixtures');
  const syntaxIndex=process.argv.indexOf('--syntax-dir');
  const syntaxDir=syntaxIndex===-1?null:process.argv[syntaxIndex+1];
  const destination=path.join(root,'examples/stage32.6');
  if(fixtures)fs.mkdirSync(destination,{recursive:true});
  if(syntaxDir)fs.mkdirSync(syntaxDir,{recursive:true});
  const write=(name,contents)=>{if(fixtures)fs.writeFileSync(path.join(destination,name),contents);};
  const syntax=(name,source)=>{if(syntaxDir)fs.writeFileSync(path.join(syntaxDir,name+'.cpp'),'#include <Arduino.h>\n'+source);};
  const workspace=project=>project.workspace||project.package.blocks[0].workspace;
  const project=(model,choice,name)=>reverse.project(model,choice,{filename:name,core:'3.0.0'});
  const selectGroup=group=>{$('stm32Group').value=group;$('stm32Group').dispatchEvent(new win.Event('change'));};
  const open=async(bytes,name,title)=>{
    $('btnClear').click();$('status').textContent='';
    Object.defineProperty($('fileUbi'),'files',{value:[{name,arrayBuffer:async()=>Uint8Array.from(bytes).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<300&&$('ubiPicker').hidden&&!$('codeInput').value.includes('void loop')&&!ui.status().error;i++)await new Promise(r=>setTimeout(r,10));
    if(!$('ubiPicker').hidden)choose(title);
    assert.equal(ui.status().error,false,ui.status().text);
    assert.match($('codeInput').value,/void loop/);
  };
  function choose(title){
    if(title){const option=[...$('ubiChoice').options].find(o=>!o.disabled&&o.textContent.trim().startsWith(title));assert.ok(option,title);$('ubiChoice').value=option.value;$('ubiChoice').dispatchEvent(new win.Event('change'));}
    $('btnImportUbi').click();
  }
  const exportBytes=async()=>{const d=ui.generate();assert.ok(d,ui.status().text+' '+ui.diagnostics());return Buffer.from(await ui.readBytes(d));};
  const save=async()=>JSON.parse(await ui.readText(ui.saveProject()));
  const reopen=async data=>{$('btnClear').click();$('status').textContent='';await ui.openProjectFile('stage326.i2u.json',JSON.stringify(data));assert.equal(ui.status().error,false,ui.status().text);};
  function editIndependent() {
    assert.equal($('btnFullAddVariable').hidden,false);
    $('btnFullAddVariable').click();
    $('editNativeName').value='temporaryEdit'; $('editAlias').value='temporaryEdit'; $('modalSave').click();
    const row=[...$('varBody').rows].find(item=>item.dataset.key==='temporaryEdit');
    assert.ok(row,ui.status().text);
    row.dispatchEvent(new win.MouseEvent('dblclick',{bubbles:true})); $('editFullDelete').click();
    ui.setMultiple(false);
  }
  const copy=async(name,mode,keep=false)=>{
    editIndependent();
    assert.equal(ui.status().error,false,ui.status().text);
    const source=$('codeInput').value;
    assert.doesNotMatch(source,/INO2UBI_REVIEW:|INO2UBI_RECONSTRUCTION_INCOMPLETE/);
    assert.equal($('exportMode').value,mode);
    ui.parse();assert.equal(ui.status().error,false,name+': '+ui.status().text+' '+ui.diagnostics());
    const bytes=await exportBytes(),model=reader.parse(bytes);
    assert.equal(model.format,mode==='basic'?'legacy':'professional');
    assert.equal(model.diagnostics.length,0,JSON.stringify(model.diagnostics));
    assert.equal(model.blocks[0].settings.allowMultipleInstances,false);
    syntax(name,source);
    if(keep){write(name+'.ino',source);write(name+'.ubi',bytes);}
    return {source,bytes,model};
  };
  try{
    const catalogue=reader.parse(original),choices=reverse.choices(catalogue);
    assert.equal(catalogue.blocks.length,15);
    for(const block of catalogue.blocks){
      const choice=choices.find(c=>c.individual&&c.activeId===block.key),selected=reverse.select(catalogue,choice);
      const x=project(catalogue,choice,'PWM_STM32.ubl'),ws=workspace(x);
      assert.equal(reverse.reconstructionIssues(ws.source).length,0,block.name);
      assert.match(ws.source,/RCC->APB[12]ENR/);assert.match(ws.source,/TIM[1-4]->PSC/);
      assert.equal(ws.state.variables.FREQ.minimumValue,'1');assert.equal(ws.state.variables.FREQ.maximumValue,'200000');
      assert.equal(ws.multiple,false);
      assert.equal(win.ino2ubiPlatformDetection.fromUbi(catalogue,choice).profile,undefined);
      assert.equal(win.ino2ubiPlatformDetection.fromUbi(catalogue,choice).controllerGroup,undefined);
      const actual=native.build(x.package,native.inspect(x.package.reverseImport));
      assert.deepEqual(Buffer.from(actual.bytes),Buffer.from(selected.result.source.bytes),block.name);
      syntax('original-'+block.name,ws.source);
    }
    const full=project(catalogue,choices[0],'PWM_STM32.ubl');
    assert.deepEqual(Buffer.from(native.build(full.package).bytes),original);
    console.log('PASS all 15 original Basic projections and unchanged native isolated/full catalogue exports');

    await open(original,'PWM_STM32.ubl','PWM_PA0_PA1_PA2_PA3');
    assert.match($('codeInput').value,/TIM2->PSC/);
    assert.equal($('btnReopenUbl').hidden,false);
    $('btnReopenUbl').click();choose('PWM_PB6_PB7_PB8_PB9');
    assert.match($('codeInput').value,/TIM4->PSC/);
    selectGroup('STM32F103x6');$('btnCheckEsp32').click();
    assert.equal(ui.status().error,true);assert.match(ui.diagnostics(),/TIM4/);
    selectGroup('STM32F103xB');$('btnCheckEsp32').click();assert.equal(ui.status().error,false,ui.status().text);
    const saved=await save();assert.equal(saved.settings.sourceProfile,undefined);assert.equal(saved.settings.sourceControllerGroup,undefined);
    await reopen(saved);assert.equal($('stm32Group').value,'STM32F103xB');assert.match($('codeInput').value,/TIM4/);
    const originalCopy=await copy('original-PWM_PB6_PB7_PB8_PB9','basic',true);
    assert.match(originalCopy.source,/1'000'000UL/);
    ui.setMultiple(true);$('btnCheckEsp32').click();assert.equal(ui.status().error,true);assert.match(ui.diagnostics(),/PLATFORM-STM32-MULTI-RESOURCE/);
    assert.equal(ui.generate(),null);
    console.log('PASS retained UBL selection without reload, x6 diagnostic, JSON and independent Basic copy');

    // Actual forward-generated UUID macro, including its declaration and use.
    const peripheral=fs.readFileSync(path.join(stage,'PeripheralTypes.professional.ubi')),pm=reader.parse(peripheral);
    const px=project(pm,reverse.choices(pm)[0],'PeripheralTypes.professional.ubi'),pw=workspace(px);
    assert.match(pw.source,/#define MASK 0b0001U/);assert.match(pw.source,/port->ODR\^=MASK;/);
    assert.doesNotMatch(pw.source,/MASK_\/\*|INO2UBI_RECONSTRUCTION_INCOMPLETE/);
    const preview=reverse.generationPreview(pm,pm.blocks[0].key,pw,{},'STM32F103',true,true,true,true,true,true);
    assert.equal(preview.diagnostics.length+preview.unresolved.length,0,JSON.stringify(preview.diagnostics));
    for(const token of ['#define MASK','struct Data','class Counter','TIM_TypeDef *timer','GPIO_TypeDef *port','vals[2]','port->ODR^=MASK','STM32F103xB'])
      assert.ok(preview.source.includes(token),token);
    console.log('PASS UUID macro declaration/reference, classes/structures, pointer and conditional generation preview');

    for(const file of fs.readdirSync(stage).filter(name=>name.endsWith('.ubi'))){
      const bytes=fs.readFileSync(path.join(stage,file)),model=reader.parse(bytes),mode=model.format==='legacy'?'basic':'professional';
      const name=file.replace(/\.ubi$/,'');
      await open(bytes,file);
      const saved=await save();assert.equal(saved.settings.sourceProfile,'stm32f103-arduino-3.0.0');assert.equal(saved.settings.sourceControllerGroup,'STM32F103xB');
      assert.deepEqual(await exportBytes(),bytes,file+' native bytes');
      if(file.startsWith('PeripheralTypes')||file.startsWith('Visible')){
        await reopen(saved);assert.deepEqual(await exportBytes(),bytes,file+' JSON native bytes');
      }
      if(file==='Visible.professional.ubi'){
        const projected=project(model,reverse.choices(model)[0],file);
        const preview=reverse.generationPreview(model,model.blocks[0].key,workspace(projected),{},'STM32F103',
          projected.package.reverseImport.physicalPinProjection===true,true,true,true,true,true,true);
        if(reverse.reconstructionIssues(preview.source).length){
          assert.match(preview.source,/INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Основной цикл · 2»/);
          const unchanged=$('codeInput').value;
          $('btnFullAddVariable').click();
          assert.equal(ui.status().error,true);
          assert.match(ui.status().text,/условие генерации/);
          assert.equal($('codeInput').value,unchanged);
          assert.deepEqual(await exportBytes(),bytes);
          console.log('LEGACY-FAIL Visible: incomplete independent projection; edit refused, native bytes preserved');
          continue;
        }
      }
      const result=await copy(name,mode,/^(PeripheralTypes|HardwareTimer|Visible)/.test(file));
      const block=result.model.blocks[0];
      if(file.startsWith('Visible')){
        assert.match(result.source,/visible: mode == true/);
        assert.ok(block.conditions.length&&block.parameters.some(p=>p.conditionType==='true'));
      }
      if(file.startsWith('PeripheralTypes')){
        assert.match(result.source,/#define MASK 0b0001U/);
        assert.match(result.source,/GPIO_TypeDef\s*\*\s*port\s*=\s*GPIOA/);
        assert.match(result.source,/port->ODR\^=MASK/);
      }
      if(file.startsWith('HardwareTimer'))assert.doesNotMatch(result.source,/\b__ino2ubi_numeric_/);
      assert.equal(block.inputs.length,model.blocks[0].inputs.length,file);
      assert.equal(block.outputs.length,model.blocks[0].outputs.length,file);
      assert.equal(block.parameters.length,model.blocks[0].parameters.length,file);
      if(file.startsWith('PWM_')){
        const next=project(result.model,reverse.choices(result.model)[0],name+'.ubi'),ws=workspace(next);
        assert.equal(ws.state.variables.FREQ.minimumValue,'1');assert.equal(ws.state.variables.FREQ.maximumValue,'200000');
      }
    }
    console.log('PASS stage-32.5 Basic/Professional native export, JSON and supported independent edits');
    assert.deepEqual(fs.readFileSync(path.join(root,'examples/PWM_STM32.ubl')),original);
  }finally{ui.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
