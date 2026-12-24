'use strict';
const assert=require('node:assert/strict');
const cp=require('node:child_process');
const L=require('./lib/load.js');
const U=require('./lib/ubi.js');
const w=L.loadProduction();
const compilers=require('./lib/compilers').syntheticCompilers();
function generate(src,multi=true) {
  const r=L.exportBlock(w,src,{allowMultiple:multi,core:'2.0.17'});
  assert.deepEqual(r.errors,[],r.errors.join('\n'));
  return U.parseUbi(w,r.xml);
}
function compile(ubi,other=ubi) {
  const a=U.translationUnit(ubi,'_A'), b=U.translationUnit(other,'_B');
  for(const cxx of compilers) {const r=cp.spawnSync(cxx,['-std=c++11','-x','c++','-fsyntax-only','-'],{input:'#include <stdint.h>\n'+a+'\n'+b,encoding:'utf8'}); assert.equal(r.status,0,r.error?.message||r.stderr+'\n'+a+'\n'+b);}
  return a;
}
const source=`enum Mode { OFF=0, ON=1, AGAIN=ON };
using Alias=Mode;
Mode mode=OFF;
void setup() { mode=::ON; }
void loop() { Alias a=Alias::ON; switch(mode){case OFF: mode=a; break; default: mode=Mode::AGAIN;} }`;
for(const multi of [true,false]) {
  const a=compile(generate(source,multi));
  assert.match(a,/enum Mode__A \{ OFF__A=0, ON__A=1, AGAIN__A=ON__A \}/);
  assert.match(a,/Alias__A::ON__A/);
  assert.match(a,/case OFF__A:/);
}
const scoped=`enum class Mode : uint8_t { OFF=0, ON=1 }; Mode mode=Mode::OFF;
int ON=0; void setup(){} void loop(){mode=Mode::ON; ON++;}`;
const a=compile(generate(scoped),generate(source));
assert.match(a,/Mode__A::ON;/); assert.match(a,/ON__A\+\+/);
for(const prefix of ['typedef struct { int x=1; } Settings;','typedef struct Settings { int x=1; } Settings;','struct Settings { int x=1; };']) {
  const src=prefix+'\nSettings s; using Config=Settings; typedef Config Other; void setup(){} void loop(){Other c=s; s.x=c.x;}';
  const a=compile(generate(src)); assert.match(a,/Settings__A/); assert.match(a,/Other__A/);
}
compile(generate('typedef unsigned long Timestamp; using Time=Timestamp; Time t=0; void setup(){} void loop(){Time local=t; t=local+1;}'));
for(const src of ['enum State { A=1<<2,B };','enum State { A,B }; int A=1;','enum class Mode { A }; void f(int Mode){}','typedef int Count; void f(int Count){}','typedef int A,B;','typedef struct X { int x; } Y;','struct Point {int x;}; using Alias=Point; const Alias p={};','struct Point {int x;}; using Alias=Point; Alias p[];']) {
  assert.throws(()=>generate(src+'\nvoid setup(){} void loop(){}'),/./,src);
}
console.log('PASS enum/alias: named scoped/unscoped enums, qualification, aliases, simple typedef records, collision guards and two-instance C++11' + (compilers.length ? ' compilers: '+compilers.join(', ') : ' SKIP C++11: no compiler found'));
