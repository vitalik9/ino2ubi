'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {root,loadWindow,indexScripts}=require('./lib/load');
(async()=>{
  const win=loadWindow([...indexScripts(),'basic-instance.js','generator.js']);
  try {
    await win.ino2ubiSyntax.initialize();
    const analyze=(source,options)=>win.ino2ubiVariableRoles.analyze(source,options);
    const find=(result,name,scope='global')=>result.variables.find(v=>v.name===name&&v.scope===scope);
    const allowed=(v,role,value=true)=>assert.equal(v.categories[role].allowed,value,`${v.name}/${role}: ${v.categories[role].reasons.join('; ')}`);
    const source=`int inputValue=4; int written=0; int both=0; int state=0;
const int fixed=3; int setupValue=2; int shadow=1; int refValue=0; int pointerValue=0;
int values[3]; struct Record { int field; }; Record record;
class Counter { public: void tick() {} }; Counter counter;
void mutate(int &value) { ++value; } int take(int shadow) { return shadow; }
void setup(){ state=setupValue; }
void loop(){ written=inputValue+fixed+shadow; both+=2; ++both; both--; state=state+1;
  { int shadow=9; ++shadow; } mutate(refValue); int *ptr=&pointerValue; *ptr=1;
  values[1]=state; record.field=state; counter.tick(); take(shadow);
}`;
    for (const mode of ['basic','professional']) {
      const parsed=win.parseArduinoCode(source), snapshot=JSON.stringify(parsed);
      const result=analyze(source,{state:parsed,mode});
      assert.equal(JSON.stringify(parsed),snapshot);
      const v=n=>find(result,n);
      assert.equal(v('inputValue').reads,1); assert.equal(v('inputValue').writes,0);
      allowed(v('inputValue'),'input'); allowed(v('inputValue'),'parameter');
      allowed(v('written'),'output'); assert.equal(v('written').reads,0); assert.equal(v('written').writes,1);
      assert.equal(v('both').reads,3); assert.equal(v('both').writes,3); allowed(v('both'),'input',false); allowed(v('both'),'output',false); allowed(v('both'),'variable');
      assert.equal(v('state').stateful,true); assert.ok(v('state').uses.some(u=>u.section==='setup')); allowed(v('state'),'parameter',false);
      allowed(v('fixed'),'input',false); allowed(v('fixed'),'parameter');
      allowed(v('setupValue'),'input',false); assert.equal(v('setupValue').uses[0].section,'setup');
      const local=find(result,'shadow','local'); assert.equal(local.writes,1); allowed(local,'input',false); assert.equal(v('shadow').writes,0);
      assert.equal(find(result,'shadow','parameter').reads,1);
      assert.equal(v('refValue').writes,1); allowed(v('refValue'),'input',false); assert.ok(v('refValue').uses.some(u=>u.alias));
      assert.ok(v('pointerValue').uses.some(u=>u.alias)); allowed(v('pointerValue'),'parameter',false);
      for (const name of ['values','record','counter']) { assert.ok(v(name),name); allowed(v(name),'input',false); allowed(v(name),'variable'); }
      assert.equal(v('values').writes,1); assert.equal(v('record').writes,1); assert.equal(find(result,'field','member').writes,1);
      console.log(`PASS ${mode}: read/write, compound/update, storage, scopes, references, arrays, objects, immutable state`);
    }
    const visible=`long count=2; // par: count\nint port=0; // out: port | visible: count >= 2\nvoid setup(){}\nvoid loop(){ if(count>=2) port=1; }`;
    const pro=analyze(visible), basic=analyze(visible,{mode:'basic'});
    assert.equal(find(pro,'count').controlsGeneration,true); allowed(find(pro,'count'),'parameter'); allowed(find(pro,'count'),'input',false); allowed(find(pro,'count'),'variable',false); allowed(find(basic,'count'),'parameter',false);
    assert.equal(find(pro,'port').conditional,true); allowed(find(pro,'port'),'variable',false);
    const macroVisible='#define COUNT 2 // par: Count\nint port=0; // out: port | visible: COUNT >= 2\nvoid setup(){}\nvoid loop(){if(COUNT>=2) port=1;}';
    const macro=analyze(macroVisible).definitions.find(d=>d.name==='COUNT');
    assert.equal(macro.controlsGeneration,true); allowed(macro,'parameter'); allowed(macro,'variable',false);
    allowed(analyze(macroVisible,{mode:'basic'}).definitions.find(d=>d.name==='COUNT'),'parameter',false);
    console.log('PASS visible: controller and conditional target, Basic restriction');
    const cascade=fs.readFileSync(path.join(root,'examples','CascadeLine10_v15.ino'),'utf8');
    const cascadeState=win.parseArduinoCode(cascade), snapshot=JSON.stringify(cascadeState);
    const result=analyze(cascade,{state:cascadeState});
    assert.equal(JSON.stringify(cascadeState),snapshot); assert.equal(find(result,'activeCount').controlsGeneration,true); allowed(find(result,'activeCount'),'input',false); allowed(find(result,'activeCount'),'parameter'); assert.ok(find(result,'outInternal1').writes>0); assert.ok(find(result,'fb2').conditional);
    console.log(`PASS CascadeLine10: ${result.variables.length} declarations`);
    const arduino=analyze('#include <Arduino.h>\nunsigned long waitMs=2;\nvoid setup(){}\nvoid loop(){delay(waitMs);}');
    allowed(find(arduino,'waitMs'),'input'); allowed(find(arduino,'waitMs'),'parameter');
    const extra=`int candidate=1; int other=2; int uncertain=3; int initial=4; int result=9;
int ref=0; int braceRef=0; int copy=0; double wide=1.0; const char ascii=0; int zero; static const int limit=5;
int &alias(){return ref;} void setup(){}
void loop(){ static int saved=0; ++saved; int &braced{braceRef}; ++braced; copy=candidate+other+wide+ascii; copy=zero+limit; unknown(uncertain); result=1;
#if FEATURE
 copy=initial;
#endif
}`;
    const edge=analyze(extra);
    allowed(find(edge,'candidate'),'input'); allowed(find(edge,'initial'),'input',false);
    allowed(find(edge,'uncertain'),'input',false); allowed(find(edge,'result'),'output',false);
    allowed(find(edge,'wide'),'input',false); allowed(find(edge,'zero'),'parameter'); allowed(find(edge,'limit'),'parameter'); allowed(find(edge,'ascii'),'parameter',false);
    allowed(find(edge,'ref'),'input',false); assert.ok(find(edge,'ref').uncertainties.some(r=>r.includes('ссылки')));
    assert.equal(find(edge,'saved','local').persistent,true);
    const groupState=win.parseArduinoCode(simpleGroupSource());
    function simpleGroupSource(){return 'int input=1; // in\nint out=0; // out\nlong count=1; // par\nvoid setup(){}\nvoid loop(){out=input;}';}
    groupState.visibilityGroups=[{kind:'count',name:'Group',selector:'count',inputs:['input'],outputs:['out'],parameters:[]}];
    const group=analyze(simpleGroupSource(),{state:groupState});
    allowed(find(group,'count'),'variable',false); assert.equal(find(group,'input').conditional,true);
    groupState.codeParts=[{name:'Write',source:'input++;'}];
    const modified=analyze(simpleGroupSource(),{state:groupState});
    allowed(find(modified,'input'),'input',false); assert.equal(modified.complete,false);
    allowed(find(edge,'braceRef'),'input',false); assert.equal(find(edge,'braceRef').possibleIndirectWrite,true);
    const invalid=analyze('int a; void setup(){} void loop(){a = ;}');
    assert.equal(invalid.complete,false); allowed(find(invalid,'a'),'input',false);
    console.log('PASS conservative cases: conditional compilation, unknown calls, reference return, type/default, static storage, group/edited fragments, invalid C++');
    const simple='int i=1; // in\nint o=0; // out\nint gain=2; // par\nvoid setup(){}\nvoid loop(){o=i*gain;}';
    const state=win.parseArduinoCode(simple), before=JSON.stringify(state);
    for (const mode of ['basic','professional']) {
      const analysis=analyze(simple,{state,mode});
      allowed(find(analysis,'i'),'input'); allowed(find(analysis,'o'),'output'); allowed(find(analysis,'gain'),'parameter');
    }
    const setup=win.extractFunctionBody(simple,'setup'),loop=win.extractFunctionBody(simple,'loop');
    const xml=win.createUbiXmlSixx('Roles','',state.variables,state.functions,state.global_includes,state.defines,state.extra_declarations,state.static_declarations,setup,loop,false,{singleInstance:true});
    const professional=win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,name:'Roles',state,source:simple,setupCode:setup,loopCode:loop,allowMultipleInstances:true});
    for (const value of [xml,professional.xml]) assert.equal(win.ino2ubiCompat.inspectGeneratedXml(value).valid,true);
    assert.equal(JSON.stringify(state),before);
    console.log('PASS existing Basic and Professional XML exports');
  } finally { win.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
