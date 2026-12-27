'use strict';
/* The original BLE_Presence fixture, tested through the shipped Professional pipeline. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const {loadProduction,exportBlock}=require('./lib/load');
const {openApp}=require('./lib/ui');
const {parseUbi,cppSyntax}=require('./lib/ubi');
const {packageRoots,target}=require('./lib/compilers');
const referencePath=path.join(__dirname,'ble_presence_reference.ino');
const reference=fs.readFileSync(referencePath,'utf8');
const artifactDirectory=process.argv[2];
if(artifactDirectory) fs.mkdirSync(artifactDirectory,{recursive:true});
const artifact=(name,value)=>{if(artifactDirectory) fs.writeFileSync(path.join(artifactDirectory,name),value,{flag:'wx'});};

function compileConfig() {
  const roots=packageRoots();
  const cwd=roots.map(root=>path.join(root,'esp32/hardware/esp32/2.0.17')).find(dir=>fs.existsSync(path.join(dir,'platform.txt')));
  const compiler=target('esp32',roots);
  if(!cwd||!compiler) return null;
  const flags=fs.readFileSync(path.join(cwd,'platform.txt'),'utf8').match(/^compiler\.cpreprocessor\.flags\.esp32=(.*)$/m)[1];
  const sdkFlags=Array.from(flags.matchAll(/"(-I[^"\r\n]+)"|(\S+)/g),match=>(match[1]||match[2]).replace('{compiler.sdk.path}','tools/sdk/esp32'));
  return {cwd,compiler,args:['-std=gnu++11','-mlongcalls','-fexceptions','-fno-rtti',
    '-DESP32','-DARDUINO_ARCH_ESP32','-DARDUINO_ESP32_DEV','-DARDUINO=10819','-DCORE_DEBUG_LEVEL=0','-DF_CPU=240000000L',
    ...sdkFlags,'-Itools/sdk/esp32/dio_qspi/include','-Icores/esp32','-Ivariants/esp32','-Ilibraries/BLE/src']};
}
function compile(config,source,label,expectedError) {
  if(!config) return;
  const result=spawnSync(config.compiler,[...config.args,'-fsyntax-only','-fdiagnostics-color=never','-x','c++','-'],
    {cwd:config.cwd,input:source,encoding:'utf8',timeout:60000,windowsHide:true});
  assert.ifError(result.error);
  if(expectedError){assert.notEqual(result.status,0,label);assert.match(result.stderr,expectedError,label);}
  else assert.equal(result.status,0,label+'\n'+result.stderr);
}

function compileObject(config,source,label) {
  if(!config) return;
  const temporary=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'ino2ubi-ble-'));
  const object=path.join(temporary,'sketch.o');
  try {
    const result=spawnSync(config.compiler,[...config.args,'-fdiagnostics-color=never','-x','c++','-c','-o',object,'-'],
      {cwd:config.cwd,input:source,encoding:'utf8',timeout:90000,windowsHide:true});
    assert.ifError(result.error);
    assert.equal(result.status,0,label+'\n'+result.stderr);
    assert.deepEqual(fs.readFileSync(object).subarray(0,4),Buffer.from([0x7f,0x45,0x4c,0x46]));
  } finally {
    if(fs.existsSync(object)) fs.unlinkSync(object);
    fs.rmdirSync(temporary);
  }
}

// Render the actual emitted SIXX tags with stored default values and one UUID.
// This checks the class in file scope as FLProg emits it, including literal parameters.
function materialize(win,xml) {
  const model=parseUbi(win,xml), nodes=Array.from(model.doc.getElementsByTagName('sixx.object'));
  const attr=(node,key)=>node?.getAttribute('sixx.'+key);
  const ids=new Map(nodes.filter(n=>attr(n,'id')).map(n=>[attr(n,'id'),n]));
  const resolve=node=>ids.get(attr(node,'idref'))||node;
  const field=(node,name)=>resolve(Array.from(node?.children||[]).find(n=>attr(n,'name')===name));
  const defaults=new Map();
  for(const node of nodes.filter(n=>attr(n,'type')==='UserCodeMultiBlockStandartParametr')) {
    const name=field(node,'name').textContent, type=attr(field(node,'type'),'type');
    const value=field(field(node,'parametrSpecies'),'defaultValue');
    assert.ok(value,'Expected a default for '+name);
    defaults.set(name,type==='StringDataType class'?JSON.stringify(value.textContent):value.textContent);
  }
  const render=(section,scope)=>model.section(section,'display',scope)
    .replace(/<MULTIBLOCK_UID>/g,'PACKAGE').replace(/<UID>/g,'BLE_TEST')
    .replace(/<IO:([^>]+)>/g,(_,name)=>name+'_FLProg')
    .replace(/<PAR:([^>]+)>/g,(_,name)=>{assert.ok(defaults.has(name),name);return defaults.get(name);});
  const contacts=[...model.inputs,...model.outputs].map(contact=>{
    assert.equal(contact.type,'BooleanDataType');return 'bool '+contact.name+'_FLProg = false;';
  });
  const source=[render('declare','common'),...contacts,render('declare','instance'),render('function','common'),render('function','instance'),
    'void setup(){',render('setup','common'),render('setup','instance'),'}',
    'void loop(){',render('loop','common'),render('loop','instance'),'}'].join('\n');
  return {model,source,defaults};
}
const server=`#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
volatile bool connected = false; // variable
volatile bool received = false; // variable
int override = 0; // variable
bool outConnected = false; // out
bool outReceived = false; // out
class ServerEvents : public BLEServerCallbacks {
public:
  void onConnect(BLEServer* server) override { connected = true; ++override; }
  virtual void onDisconnect(BLEServer* server) override { connected = false; }
};
class WriteEvents : public BLECharacteristicCallbacks {
public:
  void onWrite(BLECharacteristic* characteristic) override { received = true; }
};
ServerEvents serverEvents;
WriteEvents writeEvents;
void setup() {
  BLEDevice::init("INO2UBI BLE test");
  BLEServer *server = BLEDevice::createServer();
  server->setCallbacks(&serverEvents);
  BLEService *service = server->createService("12345678-1234-1234-1234-123456789abc");
  BLECharacteristic *characteristic = service->createCharacteristic("12345678-1234-1234-1234-123456789abd", BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_NOTIFY);
  characteristic->setCallbacks(&writeEvents);
  characteristic->addDescriptor(new BLE2902());
  service->start();
  BLEDevice::getAdvertising()->start();
}
void loop() { outConnected = connected; outReceived = received; }
`;
(async()=>{
  const win=loadProduction(), config=compileConfig();
  try {
    await win.ino2ubiSyntax.initialize();
    const build=source=>{
      const result=exportBlock(win,source,{name:'BLE_Test',allowMultiple:false,core:'2.0.17'});
      assert.deepEqual(result.errors,[],result.errors.join('\n'));
      assert.ok(win.ino2ubiCompat.inspectGeneratedXml(result.xml).valid);
      return materialize(win,result.xml);
    };
    const reject=(source,reason)=>{
      const parsed=win.parseArduinoCode(source);
      const result=exportBlock(win,source,{allowMultiple:false,core:'2.0.17'});
      assert.ok(result.errors.some(error=>reason.test(error)),result.errors.join('\n'));
      assert.equal(result.xml,undefined);
      return parsed;
    };
    const parsed=win.parseArduinoCode(reference);
    assert.equal(parsed.extra_declarations.filter(x=>x.includes('class BLEPresenceAdvertisedCallbacks')).length,1);
    const original=build(reference), decl=original.model.section('declare','display','instance');
    assert.equal(original.model.isUseItOnce,true);assert.equal(original.model.inputs.length,1);assert.equal(original.model.outputs.length,3);
    assert.equal((decl.match(/class BLEPresenceAdvertisedCallbacks/g)||[]).length,1);
    assert.ok(decl.indexOf('bool blePresenceScanAllowed_')<decl.indexOf('class BLEPresenceAdvertisedCallbacks'));
    assert.match(decl,/BLEPresenceAdvertisedCallbacks_<UID> blePresenceCallbacks_<UID>;/);
    assert.match(decl,/void onResult\(BLEAdvertisedDevice device\)/);
    assert.match(original.model.section('declare','display','common'),/#include <BLEDevice.h>/);
    assert.doesNotMatch(original.model.section('declare','display','common'),/class BLEPresenceAdvertisedCallbacks|blePresenceScanAllowed/);
    assert.match(decl,/String __ino2ubi_string_MacDevice1 = <PAR:/);
    assert.match(decl,/int __ino2ubi_numeric_MinRSSI = <PAR:/);
    assert.match(original.source,/setAdvertisedDeviceCallbacks\(&blePresenceCallbacks_BLE_TEST, true\)/);
    assert.match(original.source,/blePresenceScanComplete_BLE_TEST, false/);
    assert.equal(original.defaults.get('MAC первого устройства'),'"02:00:00:00:00:01"');
    assert.equal(original.defaults.get('Минимальный RSSI, dBm'),'-100');
    assert.deepEqual((await cppSyntax(original.source)).problems,[]);
    compile(config,reference,'original BLE INO');compile(config,original.source,'generated BLE_Presence');
    console.log('PASS original BLE_Presence: preserved class, object, state, tags, defaults, SIXX, C++');
    // BLEAddress::toString in Core 2.0.17 returns std::string. Both this
    // valid form and the original Arduino String form must remain intact.
    const std=reference.replace('String address = device.getAddress().toString().c_str();','std::string address = device.getAddress().toString();')
      .replaceAll(/address\.equalsIgnoreCase\((MacDevice[12])\)/g,'strcasecmp(address.c_str(), $1.c_str()) == 0');
    const stdOutput=build(std);assert.match(stdOutput.source,/std::string address = device\.getAddress\(\)\.toString\(\);/);
    compile(config,std,'valid std::string INO');compile(config,stdOutput.source,'generated std::string');
    const legacyInvalid=reference.replace('String address = device.getAddress().toString().c_str();','std::string address = device.getAddress().toString();');
    const invalidOutput=build(legacyInvalid);assert.match(invalidOutput.source,/std::string address/);assert.match(invalidOutput.source,/address.equalsIgnoreCase/);
    compile(config,legacyInvalid,'invalid legacy String API',/equalsIgnoreCase/);compile(config,invalidOutput.source,'invalid source preserved',/equalsIgnoreCase/);
    const badLiteral=reference.replace('address.equalsIgnoreCase(MacDevice1)','strcasecmp(address.c_str(), "02:00:00:00:00:01".c_str()) == 0');
    reject(badLiteral,/BLE-STRING-LITERAL/);
    reject(reference.replace('void loop() {','void loop() {\n  auto x = "02:00:00:00:00:01".c_str();'),/BLE-STRING-LITERAL/);
    reject(reference.replace('void setup() {','const char* x = MacDevice1.c_str();\nvoid setup() {'),/BLE-STRING-SCOPE/);
    const loopString=reference.replace('void loop() {','void loop() {\n  const char* x = MacDevice1.c_str();');
    const loopOutput=build(loopString);assert.match(loopOutput.source,/__ino2ubi_string_MacDevice1.c_str/);compile(config,loopOutput.source,'loop string snapshot');
    const badScanner=reference.replace('BLEScan *scanner = BLEDevice::getScan();','blePresenceScanner = BLEDevice::getScan();');
    const badScannerOutput=build(badScanner);assert.match(badScannerOutput.source,/blePresenceScanner = BLEDevice::getScan/);
    compile(config,badScannerOutput.source,'undeclared scanner',/blePresenceScanner.*not declared/);
    reject(reference.replace('public BLEAdvertisedDeviceCallbacks','public SomethingElse'),/CPP-TYPE-SCOPE/);
    reject('void setup() {}\nclass Late : public BLEAdvertisedDeviceCallbacks {};\nLate a;\nvoid loop() {}',/CPP-TYPE-SCOPE/);
    reject(reference.replace('blePresenceScanAllowed &&','inEnable &&'),/BLE-CALLBACK-CONTACT/);
    reject(reference.replace('blePresenceSeen1 = true;','outDevice1 = true;'),/BLE-CALLBACK-CONTACT/);
    reject(reference.replace('blePresenceSeen1 = true;','MinRSSI++;'),/BLE-CALLBACK-PARAMETER/);
    reject(reference.replace('blePresenceSeen1 = true;','MacDevice1 = address;'),/BLE-CALLBACK-PARAMETER/);
    reject(reference.replace('blePresenceSeen1 = true;','int &alias = MinRSSI; ++alias;'),/BLE-CALLBACK-PARAMETER/);
    reject(reference.replace('onResult(BLEAdvertisedDevice device)','onResult(BLEAdvertisedDevice* device)'),/CPP-TYPE-SCOPE/);
    reject(reference.replace('void setup() {','BLEScan *globalScanner = nullptr;\nvoid setup() {'),/Глобальный указатель/);
    const multi=exportBlock(win,reference,{allowMultiple:true,core:'2.0.17'});assert.ok(multi.errors.some(e=>e.includes('BLE-SINGLE-INSTANCE')));
    assert.throws(()=>win.ino2ubiProfessional.build({template:win.ino2ubiProfessionalTemplate,source:reference,state:parsed,allowMultipleInstances:true}),/BLE-SINGLE-INSTANCE/);
    const esp8266=win.ino2ubiEsp8266.check(reference,parsed);assert.ok(esp8266.errors.some(e=>e.includes('BLEDevice.h')));
    assert.ok(esp8266.errors.some(e=>e.includes('BLEScan.h')));
    console.log('PASS callback scope, invalid source retained/rejected, single instance and ESP8266 diagnostics');
    const serverOutput=build(server);
    assert.match(serverOutput.source,/class ServerEvents_BLE_TEST : public BLEServerCallbacks/);
    assert.match(serverOutput.source,/void onConnect\(BLEServer\* server\) override/);
    assert.match(serverOutput.source,/\+\+override_BLE_TEST/);
    assert.match(serverOutput.source,/class WriteEvents_BLE_TEST : public BLECharacteristicCallbacks/);
    assert.match(serverOutput.source,/setCallbacks\(&serverEvents_BLE_TEST\)/);
    assert.match(serverOutput.source,/new BLE2902\(\)/);
    compile(config,server,'server original');compile(config,serverOutput.source,'server generated');
    assert.ok(win.ino2ubiEsp8266.check(server,win.parseArduinoCode(server)).errors.some(e=>e.includes('BLE2902.h')));
    const normal=build('bool inEnable=false; // in\nbool outFlag=false; // out\nvoid setup() {}\nvoid loop() { outFlag=inEnable; }');
    assert.equal(normal.model.inputs.length,1);
    console.log('PASS BLEServer, BLEUtils, BLE2902, override, independent callback objects and ordinary sketch');
  } finally {win.close();}
  const ui=await openApp();
  try {
    ui.code=reference;ui.setBlockName('BLE_Presence');ui.setMultiple(false);ui.parse();
    assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());
    assert.equal(ui.$('coreVersion').value,'2.0.17');
    const project=ui.saveProject();assert.ok(project);
    const json=await ui.readText(project);assert.equal(JSON.parse(json).code.replace(/\r\n/g,'\n'),reference.replace(/\r\n/g,'\n'));
    const download=ui.generate();assert.ok(download,ui.status().text+' '+ui.diagnostics());
    const bytes=Buffer.from(await ui.readBytes(download));
    const actual=materialize(ui.win,await ui.readUbi(download));
    compile(config,actual.source,'UI generated UBI');
    compileObject(config,reference,'original BLE object');
    compileObject(config,actual.source,'generated BLE object');
    artifact('BLE_Presence.ino',fs.readFileSync(referencePath));artifact('BLE_Presence.ubi',bytes);artifact('BLE_Presence.i2u.json',json);artifact('BLE_Presence_generated.cpp',actual.source);
    ui.$('btnClear').click();ui.$('status').textContent='';await ui.openProjectFile('BLE_Presence.i2u.json',json);
    assert.equal(ui.status().error,false,ui.status().text+' '+ui.diagnostics());assert.ok(ui.generate(),ui.status().text);
    ui.$('coreVersion').value='3.1.2';ui.$('coreVersion').dispatchEvent(new ui.win.Event('change',{bubbles:true}));
    assert.equal(ui.generate(),null);assert.match(ui.diagnostics(),/ESP8266.*BLEDevice\.h/);
    console.log('PASS UI, unchanged INO, UBI, JSON reopen and export');
  } finally {ui.close();}
  console.log(config?'PASS ESP32 Core 2.0.17 compiler -fsyntax-only and ELF object compilation':'SKIP ESP32 Core 2.0.17 compiler unavailable');
})().catch(error=>{console.error(error);process.exitCode=1;});
