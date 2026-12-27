'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { openApp } = require('./lib/ui');

(async () => {
  const ui = await openApp(), { win, $ } = ui;
  try {
    const compat = win.ino2ubiCompat, platform = win.ino2ubiPlatformCompatibility;
    const profile = group => compat.profileForCore('3.0.0', 'STM32F103'+group);
    const sketch = (body, declarations='') => declarations+'\nvoid setup(){'+body+'}\nvoid loop(){}';
    const issues = result => Array.from(result.issues).filter(i=>i.code.startsWith('PLATFORM-STM32-'));
    const check = (body, group='xB', settings={}, declarations='') => {
      const source=sketch(body,declarations);
      return issues(platform.analyze(source,win.parseArduinoCode(source),profile(group),settings));
    };
    const errors = items => items.filter(i=>i.severity==='error');
    const has = (items, code, match, severity) => assert.ok(items.some(i=>i.code==='PLATFORM-STM32-'+code && match.test(i.message) && (!severity||i.severity===severity)),JSON.stringify(items));
    const original = fs.readFileSync('examples/PWM_STM32.ubl');
    const reader=win.ino2ubiReverseParser, reverse=win.ino2ubiReverseProject, model=reader.parse(original);
    assert.equal(model.blocks.length,15);
    let expected=0;
    for(const block of model.blocks){
      const choice=reverse.choices(model).find(c=>c.individual&&c.activeId===block.key);
      const imported=reverse.project(model,choice,{filename:'PWM_STM32.ubl',core:'3.0.0'});
      const ws=imported.workspace||imported.package.blocks[0].workspace;
      for(const group of ['x6','xB','xE','xG']){
        const result=issues(platform.analyze(ws.source,ws.state,profile(group)));
        if(group==='x6'&&block.name.startsWith('PWM_PB6')){
          assert.equal(errors(result).length,1,block.name);
          has(result,'PERIPHERAL',/TIM4/,'error'); expected++;
        }else{
          assert.equal(errors(result).length,0,block.name+' '+group+JSON.stringify(result));
          has(result,'RANGE',/ARR.*999999.*FREQ/,'warning');
          has(result,'CLOCK',/72000000/,'info');
          assert.ok(!result.some(i=>i.code.endsWith('CONFLICT')));
        }
      }
    }
    assert.equal(expected,4);
    console.log('PASS 60 original PWM/group combinations, four expected TIM4 errors, FREQ interval and unknown clock');

    const invalid=check('GPIOF->CRL=0; TIM2->BDTR=0; TIM2->RCR=0; TIM1->CCR5=0; GPIOA->MODER=1; RCC->AHB1ENR=1; pinMode(PA16,OUTPUT); int x=GPIO_PIN_16;');
    for(const [code,name] of [['PERIPHERAL',/GPIOF/],['REGISTER',/BDTR/],['REGISTER',/RCR/],['CHANNEL',/5.*TIM1/],['REGISTER',/MODER/],['REGISTER',/AHB1ENR/],['GPIO',/PA16/],['GPIO',/GPIO_PIN_16/]])has(invalid,code,name,'error');
    assert.equal(errors(check('TIM1->BDTR=0; TIM2->CCMR1=0; TIM3->CCR4=0; TIM4->PSC=0; GPIOA->CRH=0; RCC->APB2ENR=0;')).length,0);
    assert.equal(errors(check('TIM4->PSC=0; RCC->APB1ENR|=RCC_APB1ENR_TIM4EN; __HAL_RCC_TIM4_CLK_ENABLE();','x6')).length,1);
    has(check('TIM9->CCR3=0;','xG'),'CHANNEL',/TIM9/,'error');
    has(check('TIM6->CCR1=0;','xE'),'CHANNEL',/TIM6/,'error');
    console.log('PASS peripheral, register and channel availability from CMSIS');

    const board={boardVariant:'BLUEPILL_F103C8'};
    has(check('pinMode(PE0,OUTPUT);'),'PIN-REVIEW',/PE0/,'info');
    has(check('pinMode(PE0,OUTPUT);','xB',board),'GPIO',/PE0/,'error');
    has(check('pinMode(35,OUTPUT);','xB',board),'GPIO',/35/,'error');
    assert.equal(errors(check('pinMode(PA0,OUTPUT); pinMode(PB0,OUTPUT);','xB',board)).length,0);
    assert.equal(errors(check('pinMode(PD_0,OUTPUT);','xB',board)).length,0);
    has(check('t.setMode(5,TIMER_OUTPUT_COMPARE_PWM1);','xB',{},'HardwareTimer t(TIM2);'),'CHANNEL',/5.*TIM2/,'error');
    has(check('t.setMode(2,TIMER_OUTPUT_COMPARE_PWM1,PA0);','xB',board,'HardwareTimer t(TIM2);'),'CHANNEL',/PA0.*TIM2.*CH2/,'error');
    assert.equal(errors(check('t.setMode(1,TIMER_OUTPUT_COMPARE_PWM1,PA0);','xB',board,'HardwareTimer t(TIM2);')).length,0);
    console.log('PASS group vs board GPIO, numeric pin and HardwareTimer pin/channel mapping');

    const range=check('TIM2->PSC=65535; TIM2->ARR=65536; TIM2->CCR1=-1; TIM3->PSC=(1UL<<16); TIM4->PSC=over;', 'xB',{},'const unsigned long over=70000;');
    assert.equal(errors(range).length,4,JSON.stringify(range));
    for(const name of [/ARR/,/CCR1/,/TIM3->PSC/,/TIM4->PSC/])has(range,'RANGE',name,'error');
    assert.equal(errors(check('TIM2->PSC=unknown;')).length,0);
    assert.equal(errors(check('mutate(value); TIM2->PSC=value;','xB',{},'void mutate(int &value){value=1;} int value=70000;')).length,0);
    has(check('t.setMode(ch,TIMER_OUTPUT_COMPARE_PWM1);','xB',{},'HardwareTimer t(TIM2); const int ch=5;'),'CHANNEL',/5.*TIM2/,'error');
    const pwm='TIM2->CR1=0; TIM2->PSC=71; TIM2->ARR=19999; TIM2->CCR1=100;';
    has(check(pwm,'xB',board),'FREQUENCY',/50 Гц/,'info');
    assert.ok(!check(pwm).some(i=>i.code.endsWith('FREQUENCY')));
    assert.ok(!check(pwm+' TIM2->ARR=unknown;','xB',board).some(i=>i.code.endsWith('FREQUENCY')));
    has(check('TIM2->CR1=0; TIM2->PSC=(TIMER_CLK/1000000)-1; TIM2->ARR=19999; TIM2->CCR1=100;','x6',{boardVariant:'GENERIC_F103R6TX',usb:'none'},'#define TIMER_CLK 72000000UL'),'CLOCK',/64000000/,'warning');
    console.log('PASS integer ranges, exact clock/PWM and unknown or conflicting configuration');

    const shared=check('TIM2->PSC=71; TIM3->ARR=100; initFlprogSystemTimer(); initFlprogHardwarePwmTimer(); analogWrite(PA0,120); servo.attach(PA1); tone(PA7,1000);','xB',board,'HardwareTimer t(TIM2); Servo servo;');
    for(const name of [/HardwareTimer/,/системный таймер FLProg/,/HardwarePWM FLProg/,/analogWrite/,/Servo/,/Tone/])has(shared,'CONFLICT',name,'warning');
    assert.ok(!check('TIM1->PSC=0; TIM1->ARR=100; tone(PA7,1000);','xB',board).some(i=>i.code.endsWith('CONFLICT')));
    console.log('PASS shared timer resources, distinct owners and independent timers');

    const guarded=sketch('\n#if defined(STM32F103xB)\nTIM4->PSC=70000;\n#elif 0\nTIM5->ARR=99999;\n#endif\n');
    assert.equal(errors(issues(platform.analyze(guarded,win.parseArduinoCode(guarded),profile('x6')))).length,0);
    has(issues(platform.analyze(guarded,win.parseArduinoCode(guarded),profile('xB'))),'RANGE',/PSC/,'error');
    const unknown=check('\n#if UNKNOWN_FEATURE\nTIM4->PSC=1;\n#endif\n','x6');
    has(unknown,'PERIPHERAL',/TIM4/,'warning');
    for(const core of ['2.0.17','3.3.11','3.1.2']){
      const target=compat.profileForCore(core);
      for(const [body,decl,expected] of [
        ['TIM2->PSC=0;','',true],
        ['\n#if defined(ARDUINO_ARCH_STM32)\nTIM2->PSC=0;\n#endif\n','',false],
        ['TIM2->PSC=0;','struct Fake {int PSC;}; Fake* TIM2;',false],
        ['digitalWrite(2,1);','',false]]){
        const source=sketch(body,decl);
        assert.equal(issues(platform.analyze(source,win.parseArduinoCode(source),target)).some(i=>i.severity==='error'),expected,core+source);
      }
    }
    console.log('PASS active and uncertain branches, ESP32/ESP8266 native recognition and scoped names');

    // Exercise the real Professional serializer and the selected native generation projection.
    const source='int mode=0; // par\nvoid setup(){}\nvoid loop(){}';
    const parsed=win.parseArduinoCode(source);
    const generated=win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,
      name:'Conditional timer',description:'',state:parsed,source,enableInput:false,allowMultipleInstances:true,
      setupCode:'',loopCode:'',additionalHeader:'',additionalHeaderFilename:'',
      conditions:[{name:'Enable',parts:[{parameter:'mode',operator:'==',value:1}]}],
      codeParts:[{name:'Timer4',section:'loop',scope:'instance',position:'insert',source:'TIM4->PSC=1;',
        conditionType:'true',condition:'Enable'}]});
    const native=reader.parse(win.ino2ubiProfessional.utf16le(generated.xml));
    const imported=reverse.project(native,reverse.choices(native)[0],{filename:'conditional.ubi',core:'3.0.0'});
    const ws=imported.workspace||imported.package.blocks[0].workspace;
    const projection=configuration=>reverse.generationPreview(native,native.blocks[0].key,ws,configuration,'STM32F103',true,true,true,true);
    const disabled=projection({});
    const enabled=projection({[disabled.parameters[0].key]:'1'});
    assert.equal(disabled.unresolved.length+disabled.diagnostics.length+enabled.unresolved.length+enabled.diagnostics.length,0);
    assert.doesNotMatch(disabled.source,/TIM4->PSC/);
    assert.match(enabled.source,/TIM4->PSC/);
    assert.equal(errors(issues(platform.analyze(disabled.source,win.parseArduinoCode(disabled.source),profile('x6')))).length,0);
    has(issues(platform.analyze(enabled.source,win.parseArduinoCode(enabled.source),profile('x6'))),'PERIPHERAL',/TIM4/,'error');
    console.log('PASS actual Professional UBI serialization and inactive/active native projection');

    ui.code=sketch('TIM4->PSC=0;'); ui.parse(); $('coreVersion').value='3.0.0'; $('coreVersion').dispatchEvent(new win.Event('change'));
    assert.equal(ui.status().error,false,ui.status().text);
    $('stm32Group').value='STM32F103x6'; $('stm32Group').dispatchEvent(new win.Event('change'));
    $('btnCheckEsp32').click();
    assert.equal(ui.status().error,true,ui.status().text);
    assert.match(ui.diagnostics(),/TIM4/);
    $('btnClear').click(); $('status').textContent='';
    Object.defineProperty($('fileUbi'),'files',{value:[{name:'PWM_STM32.ubl',arrayBuffer:async()=>Uint8Array.from(original).buffer}],configurable:true});
    $('fileUbi').dispatchEvent(new win.Event('change'));
    for(let i=0;i<300&&$('ubiPicker').hidden&&!$('codeInput').value.includes('void loop')&&!ui.status().error;i++)
      await new Promise(resolve=>setTimeout(resolve,10));
    const item=[...$('ubiChoice').options].find(option=>!option.disabled&&option.textContent.trim()==='PWM_PB6');
    assert.ok(item);
    $('ubiChoice').value=item.value; $('ubiChoice').dispatchEvent(new win.Event('change')); $('btnImportUbi').click();
    $('stm32Group').value='STM32F103x6'; $('stm32Group').dispatchEvent(new win.Event('change'));
    $('btnCheckEsp32').click();
    assert.equal(ui.status().error,true,ui.status().text);
    assert.match(ui.diagnostics(),/TIM4/);
    $('stm32Group').value='STM32F103xB'; $('stm32Group').dispatchEvent(new win.Event('change'));
    $('btnCheckEsp32').click();
    assert.equal(ui.status().error,false,ui.status().text);
    assert.deepEqual(fs.readFileSync('examples/PWM_STM32.ubl'),original);
    console.log('PASS editor path and original archive integrity');
  } finally { ui.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
