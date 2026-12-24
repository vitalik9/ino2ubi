'use strict';
// Test-only discovery. No recursive drive scans, installations or PATH changes.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const specs = {
  esp32: {env:'INO2UBI_ESP32_CXX', name:'xtensa-esp32-elf-g++', tool:'xtensa-esp32-elf-gcc', version:'esp-2021r2-patch5-8.4.0', machine:'xtensa-esp32-elf'},
  esp8266: {env:'INO2UBI_ESP8266_CXX', name:'xtensa-lx106-elf-g++', tool:'xtensa-lx106-elf-gcc', version:'3.1.0-gcc10.3-e5f9fec', machine:'xtensa-lx106-elf'}
};
const unique = a => [...new Set(a.filter(Boolean))];
function file(p) { try { return fs.statSync(p).isFile(); } catch { return false; } }
function directory(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function executable(p) {
  if (!file(p)) return false;
  try { fs.accessSync(p, fs.constants.X_OK); return true; } catch { return false; }
}
function command(name) {
  if (!name) return null;
  if (path.isAbsolute(name) || /[\\/]/.test(name)) return executable(name) ? path.resolve(name) : null;
  for (const d of (process.env.PATH || '').split(path.delimiter).filter(Boolean)) {
    for (const n of unique([name, process.platform==='win32' && !/\.exe$/i.test(name) ? name+'.exe' : null])) {
      const p = path.resolve(d.replace(/^"|"$/g,''),n);
      if (executable(p)) return p;
    }
  }
  return null;
}
function packageRoots() {
  const home = require('node:os').homedir();
  const roots = [process.env.INO2UBI_PACKAGES];
  const flprog = [process.env.INO2UBI_FLPROG, process.env.INO2UBI_FLPROG_987];
  const parents = [home, path.dirname(process.cwd())];
  if (process.platform==='win32') {
    for (let c=67;c<=90;c++) { const drive=String.fromCharCode(c)+':\\'; if(directory(drive)) parents.push(drive); }
    parents.push(process.env.ProgramFiles,process.env['ProgramFiles(x86)']);
  } else parents.push('/opt');
  for (const parent of unique(parents)) {
    try { for (const e of fs.readdirSync(parent,{withFileTypes:true})) if (e.isDirectory() && /^flprog(?:$|[ _.-]|\d)/i.test(e.name)) flprog.push(path.join(parent,e.name)); } catch {}
  }
  for (const p of unique(flprog)) roots.push(path.join(p,'ideV8','portable','packages'),path.join(p,'portable','packages'));
  if(process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA,'Arduino15','packages'));
  roots.push(path.join(home,'.arduino15','packages'),path.join(home,'Library','Arduino15','packages'));
  return unique(roots.map(p=>p && path.resolve(p))).filter(directory);
}
function override(key) {
  const v=process.env[key]; if (!v) return null;
  const p=command(v); if (!p) throw new Error(key+' points to a missing or non-executable compiler: '+v);
  return p;
}
function machine(p) {
  const r=spawnSync(p,['-dumpmachine'],{encoding:'utf8',timeout:10000,windowsHide:true});
  if(r.error || r.status!==0) throw new Error('Cannot identify compiler '+p+': '+(r.error?.message || r.stderr));
  return r.stdout.trim();
}
function target(kind, roots=packageRoots()) {
  const s=specs[kind]; if (!s) throw new Error('Unknown target: '+kind);
  let p=override(s.env);
  if(!p) {
    for(const r of roots) {
      const bin=path.join(r,kind,'tools',s.tool,s.version,'bin');
      p=command(path.join(bin,s.name+(process.platform==='win32'?'.exe':''))) || command(path.join(bin,s.name));
      if(p) break;
    }
  }
  if(!p) p=command(s.name);
  if(p && machine(p)!==s.machine) throw new Error('Wrong target compiler for '+kind+': '+p);
  return p;
}
let cached;
function discover() {
  if(cached) return cached;
  const roots=packageRoots();
  const host=override('INO2UBI_HOST_CXX') || command('g++');
  return cached={host,esp32:target('esp32',roots),esp8266:target('esp8266',roots),roots};
}
function syntheticCompilers() { const c=discover(); return unique([c.host,c.esp32,c.esp8266]); }
function esp8266Core() {
  const c=discover();
  const packageDir=c.roots.map(r=>path.join(r,'esp8266')).find(p=>directory(path.join(p,'hardware','esp8266','3.1.2')));
  return packageDir && c.esp8266 ? {packageDir,compiler:c.esp8266} : null;
}
module.exports={discover,syntheticCompilers,esp8266Core,command,packageRoots,target};
if(require.main===module) {
  try {
    const c=discover();
    if(process.argv[2]==='syntax') {
      const p=c.esp32 || c.host || c.esp8266;
      if(!p) throw new Error('No C++ compiler found. Set INO2UBI_ESP32_CXX or INO2UBI_HOST_CXX (or INO2UBI_FLPROG).');
      console.log(p);
    } else console.log(JSON.stringify(c,null,2));
  } catch(e) { console.error(e.message); process.exitCode=1; }
}
