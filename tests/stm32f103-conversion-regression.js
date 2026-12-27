'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { root } = require('./lib/load');
const { openApp } = require('./lib/ui');
const { parseUbi } = require('./lib/ubi');

(async () => {
  const ui = await openApp(), { win, $ } = ui;
  const fixtureFlag = process.argv.includes('--fixtures');
  const fixtureDir = path.join(root, 'examples/stage32.5');
  const projectionFlag = process.argv.indexOf('--syntax-dir');
  const syntaxDir = projectionFlag < 0 ? null : process.argv[projectionFlag+1];
  if(fixtureFlag)fs.mkdirSync(fixtureDir,{recursive:true});
  if(syntaxDir)fs.mkdirSync(syntaxDir,{recursive:true});
  const writeFixture=(name,data)=>{if(fixtureFlag)fs.writeFileSync(path.join(fixtureDir,name),data);};
  const writeSyntax=(name,data)=>{if(syntaxDir)fs.writeFileSync(path.join(syntaxDir,name),'#include <Arduino.h>\n'+data);};
  try {
    const reader=win.ino2ubiReverseParser,reverse=win.ino2ubiReverseProject;
    const original=fs.readFileSync(path.join(root,'examples/PWM_STM32.ubl'));
    const catalogue=reader.parse(original);
    const select=(core,group='STM32F103xB')=>{
      $('coreVersion').value=core; $('coreVersion').dispatchEvent(new win.Event('change'));
      if(core==='3.0.0'){$('stm32Group').value=group;$('stm32Group').dispatchEvent(new win.Event('change'));}
    };
    const format=mode=>{$('exportMode').value=mode;$('exportMode').dispatchEvent(new win.Event('change'));};
    const start=(name,source,group='STM32F103xB')=>{
      $('btnClear').click(); ui.code=source; select('3.0.0',group);
      ui.setBlockName(name); $('blockDesc').value='STM32F103 '+name; ui.parse();
      assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
    };
    const save=async()=>JSON.parse(await ui.readText(ui.saveProject()));
    const load=async data=>{
      $('btnClear').click(); $('status').textContent='';
      await ui.openProjectFile('stage325.i2u.json',JSON.stringify(data));
      assert.equal(ui.status().error,false,ui.status().text);
    };
    const generated=async(name,mode,source,group='STM32F103xB',keep=true)=>{
      format(mode); $('btnCheckEsp32').click();
      assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
      const download=ui.generate();
      assert.ok(download,ui.status().text+' '+ui.diagnostics());
      const bytes=Buffer.from(await ui.readBytes(download)),model=reader.parse(bytes);
      assert.equal(model.format,mode==='basic'?'legacy':'professional');
      assert.equal(model.diagnostics.length,0,JSON.stringify(model.diagnostics));
      assert.equal(model.blocks.length,1);
      const block=model.blocks[0], choice=reverse.choices(model)[0];
      const detected=win.ino2ubiPlatformDetection.fromUbi(model,choice);
      assert.equal(detected.profile?.id,'stm32f103-arduino-3.0.0',JSON.stringify(detected));
      assert.equal(detected.controllerGroup,group);
      assert.match(block.description.text,/INO2UBI target: STM32F103 Core 3\.0\.0/);
      assert.equal(block.settings.allowMultipleInstances,false);
      const result=reverse.project(model,choice,{filename:name+'.ubi',core:'3.0.0'});
      const ws=result.workspace||result.package.blocks[0].workspace;
      assert.match(ws.source,/void setup\s*\(/);
      assert.match(ws.source,/void loop\s*\(/);
      assert.equal($('codeInput').value,source);
      if(keep)writeFixture(name+'.'+mode+'.ubi',bytes);
      if(mode==='basic')writeSyntax(name+'.'+mode+'.cpp',ws.source);
      else {
        // Render the actual forward-generated native tags, using the existing
        // SIXX test renderer. The reverse INO projection is a separate stage.
        const native=parseUbi(win,bytes.subarray(2).toString('utf16le'));
        const types={BooleanDataType:'bool',IntegerDataType:'int',LongDataType:'long',UnsignedLongDataType:'unsigned long',
          ByteDataType:'uint8_t',FloatDataType:'float',DoubleDataType:'double'};
        const defaults=new Map(block.parameters.map(param=>[param.name,param.form.defaultValue??
          param.form.choices.find(choice=>choice.isDefault)?.value]));
        const render=section=>native.section(section,'display')
          .replace(/<MULTIBLOCK_UID>/g,'PACKAGE325').replace(/<UID>/g,'INSTANCE325')
          .replace(/<IO:([^>]+)>/g,(_,name)=>'io_'+name)
          .replace(/<PAR:([^>]+)>/g,(_,name)=>{assert.ok(defaults.has(name),name);return String(defaults.get(name));});
        const contacts=[...native.inputs,...native.outputs].map(contact=>{
          assert.ok(types[contact.type],contact.type);return types[contact.type]+' io_'+contact.name+' = 0;';
        });
        writeSyntax(name+'.'+mode+'.cpp',[...contacts,render('declare'),render('function'),
          'void setup(){',render('setup'),'}','void loop(){',render('loop'),'}'].join('\n'));
      }
      return {block,ws,model,choice};
    };
    const samples=[
      ['DigitalAnalog',[
        '#include <Arduino.h>','bool Demand; // in','bool Level; // out','int Analog; // out',
        'void setup(){pinMode(PA0,INPUT); pinMode(PB0,OUTPUT);}',
        'void loop(){Level=digitalRead(PA0); Analog=analogRead(PA1); digitalWrite(PB0,Demand);}'
      ].join('\n')],
      ['HardwareTimer',[
        '#include <Arduino.h>','#include <HardwareTimer.h>','HardwareTimer pwm(TIM2);',
        "unsigned long FREQ=1'000UL; // par",'unsigned long Duty; // in',
        'void setup(){pwm.setMode(1,TIMER_OUTPUT_COMPARE_PWM1,PA0); pwm.setOverflow(FREQ,HERTZ_FORMAT); pwm.resume();}',
        'void loop(){pwm.setCaptureCompare(1,Duty,PERCENT_COMPARE_FORMAT);}'
      ].join('\n')],
      ['PeripheralTypes',[
        '#include <Arduino.h>','#include <stm32f1xx_hal.h>','#include <stm32f1xx.h>','#define MASK 0b0001U',
        'struct Data { int v; };','Data data;','class Counter { public: int value=0; void tick(){value++;} };','Counter counter;',
        'TIM_TypeDef *timer=TIM2;','GPIO_TypeDef *port=GPIOA;','uint16_t vals[2]={0x10U,0b11U};','int Out; // out',
        'void update(){ counter.tick(); data.v+=counter.value; timer->CCR1=vals[0]; port->ODR^=MASK; }',
        'void setup(){RCC->APB2ENR|=RCC_APB2ENR_IOPAEN; RCC->APB1ENR|=RCC_APB1ENR_TIM2EN;}',
        'void loop(){update();\n#if defined(STM32F103xB)\nOut=data.v;\n#else\nOut=0;\n#endif\n}'
      ].join('\n')]
    ];
    for(const [name,source] of samples){
      start(name,source);
      writeFixture(name+'.ino',source+'\n');writeSyntax(name+'.ino.cpp',source);
      for(const mode of ['basic','professional']){
        const {block,ws,model}=await generated(name,mode,source);
        if(name==='DigitalAnalog'){
          assert.equal(block.inputs.length,1);assert.equal(block.outputs.length,2);
          assert.match(ws.source,/digitalRead\(PA0\)/);assert.match(ws.source,/analogRead\(PA1\)/);
          const data=await save();assert.equal(data.settings.exportMode,mode);
          writeFixture(name+'.'+mode+'.i2u.json',JSON.stringify(data,null,2));
          await load(data);assert.equal($('exportMode').value,mode);assert.equal($('codeInput').value,source);
          assert.ok(ui.generate(),ui.status().text);
        }else if(name==='HardwareTimer'){
          assert.match(ws.source,/HardwareTimer\s+pwm\s*\(TIM2\)/);
          assert.match(ws.source,/setOverflow\((?:FREQ|__ino2ubi_numeric_FREQ|ubi_local_\d+_\d+),HERTZ_FORMAT\)/);
          assert.equal(block.parameters.length,1);
        }else{
          assert.match(ws.source,/TIM_TypeDef\s*\*\s*timer\s*=\s*TIM2/);
          assert.match(ws.source,/GPIO_TypeDef\s*\*\s*port\s*=\s*GPIOA/);
          assert.match(ws.source,/class Counter/);assert.match(ws.source,/struct Data/);
          assert.match(ws.source,/uint16_t vals\[2\]/);
          assert.match(ws.source,/port->ODR\^=MASK/);
          if(mode==='professional'){ const native=parseUbi(win,Buffer.from(model.source.bytes).subarray(2).toString('utf16le')); assert.match(native.section('declare','display'),/#define MASK_<UID>/); assert.match(native.section('declare','display'),/ODR\^=MASK_<UID>/); }
          assert.match(ws.source,/#if defined\(STM32F103xB\)/);
        }
      }
    }
    console.log('PASS digital/analog, HardwareTimer, HAL/CMSIS peripheral pointers, classes, arrays, macros, compound writes and branches in both formats');

    const names=['PWM_PA8_PA9_PA10','PWM_PA0_PA1_PA2_PA3','PWM_PA6_PA7_PB1_PB0','PWM_PB6_PB7_PB8_PB9'];
    for(const name of names){
      const block=catalogue.blocks.find(b=>b.name===name);
      const choice=reverse.choices(catalogue).find(c=>c.individual&&c.activeId===block.key);
      const imported=reverse.project(catalogue,choice,{filename:'PWM_STM32.ubl',core:'3.0.0'});
      const native=imported.workspace||imported.package.blocks[0].workspace;
      const source='#include <Arduino.h>\n'+native.source.trim()+'\n';
      start(name,source);
      const data=await save();
      data.parsed.variables.FREQ.minimumValue=native.state.variables.FREQ.minimumValue;
      data.parsed.variables.FREQ.maximumValue=native.state.variables.FREQ.maximumValue;
      await load(data);
      writeFixture(name+'.ino',source);writeSyntax(name+'.ino.cpp',source);
      for(const mode of ['basic','professional']){
        const {block:emitted,ws}=await generated(name,mode,source);
        assert.equal(emitted.inputs.length,block.inputs.length);
        assert.equal(emitted.parameters.length,1);
        assert.equal(ws.state.variables.FREQ.minimumValue,'1');
        assert.equal(ws.state.variables.FREQ.maximumValue,'200000');
        const normalize=text=>{
          let normalized=win.maskNonCode(text).trim();
          const alias=/unsigned long (__ino2ubi_numeric_FREQ|ubi_local_\d+_\d+)\s*=\s*FREQ\s*;/.exec(normalized);
          if(alias)normalized=normalized.replace(alias[0],'').replace(new RegExp('\\b'+alias[1]+'\\b','g'),'FREQ');
          if(normalized.startsWith('{')&&normalized.endsWith('}'))normalized=normalized.slice(1,-1);
          return normalized.replace(/\s+/g,'');
        };
        for(const entry of ['setup','loop'])assert.equal(normalize(win.extractFunctionBody(ws.source,entry)),normalize(win.extractFunctionBody(source,entry)),name+' '+mode+' '+entry);
        if(name==='PWM_PA0_PA1_PA2_PA3')writeFixture(name+'.'+mode+'.i2u.json',JSON.stringify(await save(),null,2));
      }
      ui.setMultiple(true);$('btnCheckEsp32').click();assert.equal(ui.status().error,true);assert.match(ui.diagnostics(),/PLATFORM-STM32-MULTI-RESOURCE/);
      assert.equal(ui.generate(),null);
      ui.setMultiple(false);
      if(name===names.at(-1)){select('3.0.0','STM32F103x6');$('btnCheckEsp32').click();assert.equal(ui.status().error,true);assert.match(ui.diagnostics(),/TIM4/);}
    }
    console.log('PASS original PWM TIM1–TIM4, unchanged Setup/Loop, ranges, single-instance and x6 TIM4 rejection');

    const visible=[
      'bool mode=false; // par','int limit=10; // par: limit | visible: mode == true','int Out; // out',
      'void setup(){}','void loop(){Out=0; if(mode == true){Out=limit;}}'
    ].join('\n');
    start('Visible',visible);
    writeFixture('Visible.ino',visible+'\n');writeSyntax('Visible.ino.cpp',visible);
    const {block}=await generated('Visible','professional',visible);
    assert.ok(block.conditions.length);assert.ok(block.parameters.some(p=>p.conditionType==='true'));
    writeFixture('Visible.professional.i2u.json',JSON.stringify(await save(),null,2));
    format('basic');assert.equal(ui.generate(),null);assert.match(ui.status().text,/Code Basic.*Professional/);
    console.log('PASS Professional visible condition preservation and explicit Basic format restriction');

    const groupCode='#include <Arduino.h>\nvoid setup(){\n#if defined(STM32F103xB)\nTIM4->PSC=1;\n#else\nTIM2->PSC=1;\n#endif\n}\nvoid loop(){}';
    start('GroupConditional',groupCode,'STM32F103x6');
    writeSyntax('GroupConditional.ino.cpp',groupCode);
    for(const mode of ['basic','professional']){
      const {ws}=await generated('GroupConditional',mode,groupCode,'STM32F103x6',false);
      assert.match(ws.source,/#if defined\(STM32F103xB\)[\s\S]*TIM4->PSC=1;[\s\S]*#else[\s\S]*TIM2->PSC=1;/);
    }
    const dynamic='int pin=1; // par\nvoid setup(){pinMode(pin,OUTPUT);} void loop(){digitalWrite(pin,1);}';
    start('DynamicPin',dynamic);ui.setMultiple(true);$('btnCheckEsp32').click();
    assert.equal(ui.status().error,false,ui.status().text);assert.match(ui.diagnostics(),/PLATFORM-STM32-MULTI-RESOURCE/);
    console.log('PASS x6 conditional export with inactive TIM4 and warning for unresolved resource sharing');

    const generic='int input; // in\nint output; // out\nint state=0;\nvoid setup(){}\nvoid loop(){state+=input;output=state;}';
    start('Reusable',generic);
    ui.setMultiple(true);
    for(const mode of ['basic','professional']){
      format(mode);$('btnCheckEsp32').click();assert.equal(ui.status().error,false,ui.status().text);
      const d=ui.generate();assert.ok(d,ui.status().text);
      const model=reader.parse(await ui.readBytes(d));assert.equal(model.blocks[0].settings.allowMultipleInstances,true);
    }
    select('2.0.17');assert.equal($('stm32ExportFormat').hidden,true);
    select('3.1.2');assert.equal($('stm32ExportFormat').hidden,true);
    assert.deepEqual(fs.readFileSync(path.join(root,'examples/PWM_STM32.ubl')),original);
    console.log('PASS safe reusable computation, existing ESP profiles and byte-identical original UBL');
  } finally { ui.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
