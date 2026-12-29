'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.dirname(__dirname);
const workspace = path.dirname(root);
const tools = path.join(__dirname, 'tools');
const isFile = file => file && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
const isDir = dir => dir && fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory();
const absolute = file => path.resolve(file);
const candidate = (override, defaults, exists) => override ? absolute(override) : defaults.find(exists);
const probe = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 15000 });
const pythonArgs = ['-I', '-B', '-X', 'utf8'];
const statuses = ['PASS', 'FAIL', 'LEGACY-FAIL', 'SKIP'];
const stage31Files = ['BLE_Presence.ino', 'BLE_Presence.ubi'];

function options(argv) {
  const selected = new Set();
  let list = false, report;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--list') list = true;
    else if (arg === '--report' && argv[i + 1] && !argv[i + 1].startsWith('--')) report = absolute(argv[++i]);
    else if (arg.startsWith('-')) throw new Error('Unknown option: ' + arg);
    else selected.add(arg);
  }
  return { selected, list, report };
}

function samplePaths() {
  const network = candidate(process.env.INO2UBI_FLPROG_SAMPLES, [
    path.join(__dirname, 'user-samples', 'flprog-network'),
    path.join(workspace, 'tests', 'fixtures', 'flprog-network')
  ], isDir);
  const stage31Dirs = [path.join(root, 'examples', 'stage31.3'), path.join(workspace, 'ino2ubi-stage31.3-final')];
  const stage31 = candidate(process.env.INO2UBI_STAGE31_FIXTURES, stage31Dirs,
    dir => stage31Files.every(file => isFile(path.join(dir, file)))) || stage31Dirs.find(isDir);
  return {
    network,
    names: isDir(network) ? fs.readdirSync(network, { recursive: true }).filter(file => isFile(path.join(network, file))).map(file => path.basename(file)) : [],
    coins: candidate(process.env.INO2UBI_ECOINS_ZIP, [
      path.join(__dirname, 'user-samples', 'ECOINS-7-blocks-test.zip'),
      path.join(workspace, 'ECOINS-7-blocks-test.zip')
    ], isFile),
    gyver: candidate(process.env.INO2UBI_GYVER_UBI, [
      path.join(__dirname, 'user-samples', 'GyverNTC_(Code_-_Basic).ubi'),
      network && path.join(network, 'GyverNTC_(Code_-_Basic).ubi')
    ], isFile),
    stage31
  };
}

const mqttCore = 'FLProg_Network_MQTT_Core_Professional.ubi';
const mqttBasic = 'FLProg_Network_MQTT_Core.ubi';
const mqttSub = 'FLProg_Network_MQTT_Subscribe_Professional.ubi';
const mqttPub = 'FLProg_Network_MQTT_Publish_Professional.ubi';
const ntp = 'FLProg_NTP_LocalTime_Professional.ubi';
const webUiStart = 'FLProg_WebUI_Start.ubi';
const networkCases = {
  'flprog-network-display-labels-regression.js': [ntp, webUiStart],
  'flprog-network-native-variable-roles-regression.js': [mqttBasic, mqttCore, ntp],
  'flprog-network-professional-reconstruction-regression.js': [
    mqttCore, mqttPub, mqttSub, ntp, webUiStart, 'FLProg_WebUI_Universal_Blocks.ubl'
  ],
  'flprog-network-variable-roles-regression.js': [ntp, mqttSub],
  'flprog-network-professional-description-browser.py': [mqttCore, mqttPub, mqttSub, ntp, mqttBasic],
  'flprog-network-professional-modal-defaults-browser.py': [mqttCore, ntp, mqttBasic],
  'flprog-network-professional-parameter-description-browser.py': [mqttCore, ntp, mqttBasic],
  'flprog-network-professional-ui-browser.py': [mqttCore, mqttPub, mqttSub, ntp, mqttBasic]
};
const coinCases = new Set([
  'ubl-full-edit-practice-regression.js', 'ubl-full-edit-regression.js', 'ubl-independent-interface-regression.js'
]);

function planSuite(file, samples, artifactDir) {
  const args = [], missing = [];
  if (Object.hasOwn(networkCases, file)) {
    if (!isDir(samples.network)) missing.push('Original FLProg sample directory (INO2UBI_FLPROG_SAMPLES)');
    else {
      args.push(samples.network);
      const absent = networkCases[file].filter(name => !samples.names.includes(name));
      if (absent.length) missing.push('Missing original FLProg samples: ' + absent.join(', '));
      const originals = samples.names.filter(name => /\.ubi$/i.test(name) && name !== 'GyverNTC_(Code_-_Basic).ubi');
      if (file === 'flprog-network-display-labels-regression.js' && originals.length < 19)
        missing.push('Full FLProg archive required: found ' + originals.length + ' of 19 standalone UBI (INO2UBI_FLPROG_SAMPLES)');
    }
    if (file.endsWith('.py') && process.env.INO2UBI_MQTT_CORE_UBI &&
        /(?:modal-defaults|parameter-description)-browser\.py$/.test(file)) {
      const optional = absolute(process.env.INO2UBI_MQTT_CORE_UBI);
      if (isFile(optional)) args.push(optional);
      else missing.push('Missing configured original: ' + optional);
    }
  }
  if (coinCases.has(file)) {
    if (!isFile(samples.coins)) missing.push('Original ECOINS-7-blocks-test.zip (INO2UBI_ECOINS_ZIP)');
    else args.push(samples.coins);
    if (samples.tar) missing.push(samples.tar);
  }
  if (file === 'embedded-library-transfer-regression.js') {
    if (!isFile(samples.gyver)) missing.push('Original GyverNTC_(Code_-_Basic).ubi (INO2UBI_GYVER_UBI)');
    else args.push(samples.gyver);
  }
  if (file === 'professional-reconstruction-browser.py') {
    const absent = stage31Files.filter(file => !samples.stage31 || !isFile(path.join(samples.stage31, file)));
    if (absent.length)
      missing.push('Missing original stage 31.3 samples: ' + absent.join(', ') +
        (samples.stage31 ? ' in ' + samples.stage31 : '') + ' (INO2UBI_STAGE31_FIXTURES)');
    else args.push(samples.stage31, artifactDir);
  }
  return { args, missing };
}

function pythonDependency() {
  const command = process.env.INO2UBI_PYTHON || 'python';
  const version = probe(command, ['--version']);
  if (version.status !== 0) return { command, reason: 'Python unavailable: ' + (version.error?.message || version.stderr.trim()) };
  const browser = probe(command, [...pythonArgs, '-c', [
    'import os, shutil',
    'from pathlib import Path',
    'from playwright.sync_api import sync_playwright',
    'with sync_playwright() as p:',
    '    configured = os.environ.get("INO2UBI_BROWSER")',
    '    chrome = Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe"',
    '    explicit = configured or shutil.which("chromium") or (str(chrome) if chrome.is_file() else "")',
    '    executable = explicit or p.chromium.executable_path',
    '    assert Path(executable).is_file(), f"Chromium executable is unavailable: {executable}"',
    '    print(explicit)'
  ].join('\n')]);
  return browser.status === 0 ? { command, executable: browser.stdout.trim() } :
    { command, reason: 'Playwright/Chromium unavailable: ' + (browser.error?.message || browser.stderr.trim() || browser.stdout.trim()) };
}

function jsDependency() {
  const unavailable = [];
  for (const name of ['jsdom', 'web-tree-sitter', 'tree-sitter-wasms']) {
    const dir = path.join(tools, 'node_modules', name);
    if (!isFile(path.join(dir, 'package.json'))) unavailable.push(name);
  }
  return unavailable;
}

function needsJsTools(file, unavailable) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  // lib/ui and lib/load depend on jsdom. lib/ubi and these UI helpers can check C++ syntax.
  const missing = unavailable.filter(name => name === 'jsdom' ? /\.\/lib\/(ui|load|ubi)\b/.test(source) :
    /\.\/lib\/(ui|load|ubi)\b|web-tree-sitter|tree-sitter-wasms/.test(source));
  return missing.length ? 'Missing JS dependencies: ' + missing.join(', ') + ' (tests/tools)' : '';
}

function runSuite(command, args, env, logPath) {
  const fd = fs.openSync(logPath, 'wx');
  try {
    return spawnSync(command, args, { cwd: root, env, stdio: ['ignore', fd, fd], timeout: 600000, windowsHide: true });
  } finally { fs.closeSync(fd); }
}

// Match both the failing assertion and its test location. Unrelated errors stay FAIL.
const legacy = {};

function classify(file, result, output) {
  if (result.error || result.signal || result.status === null) return 'FAIL';
  if (result.status === 0) {
    const lines = output.split(/\r?\n/);
    return lines.some(line => /^SKIP(?:\s|:)/.test(line)) && !lines.some(line => /^PASS(?:\s|:)/.test(line)) ? 'SKIP' : 'PASS';
  }
  const known = Object.hasOwn(legacy, file) && legacy[file];
  return result.status === 1 && known && known.matches.every(pattern => pattern.test(output)) ? 'LEGACY-FAIL' : 'FAIL';
}

function main() {
  const { selected, list, report: requestedReport } = options(process.argv.slice(2));
  const discovered = fs.readdirSync(__dirname).filter(file => /\.(js|py)$/.test(file) && file !== 'run-all.js');
  for (const file of selected) if (!discovered.includes(file)) throw new Error('Unknown suite: ' + file);
  const files = discovered.filter(file => !selected.size || selected.has(file))
    .sort((a,b) => Number(a.endsWith('.py')) - Number(b.endsWith('.py')) || a.localeCompare(b, 'en'));
  const samples = samplePaths();
  if (files.some(file => coinCases.has(file))) {
    const tar = probe('tar', ['--version']);
    if (tar.status !== 0) samples.tar = 'tar unavailable: ' + (tar.error?.message || tar.stderr.trim());
    else if (isFile(samples.coins)) {
      const archive = probe('tar', ['-tf', samples.coins]);
      if (archive.status !== 0) samples.invalidArchive = 'Cannot read ECOINS archive: ' + samples.coins + '\n' +
        (archive.error?.message || archive.stderr.trim());
      else if (!archive.stdout.split(/\r?\n/).includes('ECOINS-7-blocks-test.ubl'))
        samples.tar = 'Missing ECOINS-7-blocks-test.ubl in ' + samples.coins;
    }
  }
  const python = files.some(file => file.endsWith('.py')) ? pythonDependency() : {};
  const unavailable = files.some(file => file.endsWith('.js')) ? jsDependency() : [];
  const compilerCases = new Set(['stage30-1-1-cascade-regression.js','stage30-1-visibility-regression.js',
    'hardening-browser.py','local-uuid-browser.py']);
  let compilers, compilerError;
  if (files.some(file => compilerCases.has(file))) {
    try { compilers = require('./lib/compilers').discover(); }
    catch (error) { compilerError = error.message; }
  }
  const plan = files.map(file => {
    const isPython = file.endsWith('.py');
    const suite = planSuite(file, samples, '<report artifacts>');
    const dependency = isPython ? python.reason : needsJsTools(file, unavailable);
    const invalid = (compilerCases.has(file) && compilerError) || (coinCases.has(file) && samples.invalidArchive);
    if (dependency) suite.missing.push(dependency);
    if (compilers && compilerCases.has(file)) {
      if (file === 'stage30-1-1-cascade-regression.js') {
        for (const [board, version] of [['esp32','2.0.17'],['esp8266','3.1.2']]) {
          if (!compilers[board] || !compilers.roots.some(dir=>isFile(path.join(dir, board, 'hardware', board, version, 'platform.txt'))))
            suite.missing.push('Missing compiler or Arduino Core: ' + board + ' ' + version + ' (INO2UBI_FLPROG or INO2UBI_PACKAGES)');
        }
      } else if (!compilers.host && !compilers.esp32 && !compilers.esp8266) suite.missing.push('No C++ compiler (INO2UBI_HOST_CXX or INO2UBI_FLPROG)');
    }
    return { file, isPython, ...suite, invalid };
  });
  if (list) {
    for (const suite of plan) console.log((suite.invalid ? 'FAIL ' : suite.missing.length ? 'SKIP ' : 'READY ') +
      suite.file + ' ' + JSON.stringify(suite.args) + (suite.invalid ? ' — ' + suite.invalid :
        suite.missing.length ? ' — ' + suite.missing.join('; ') : ''));
    console.log('Suites: ' + files.length);
    return;
  }
  const report = requestedReport || path.join(workspace, 'regression-' + new Date().toISOString().replace(/[:.]/g, '-') + '.txt');
  const reportFd = fs.openSync(report, 'wx');
  const scratch = fs.mkdtempSync(path.join(path.dirname(report), '.ino2ubi-regression-'));
  const artifactDir = path.join(scratch, 'artifacts');
  const rows = [];
  const write = value => fs.writeSync(reportFd, value + '\n');
  try {
    write('ino2ubi regression | ' + new Date().toISOString());
    write('Working directory: ' + root);
    write('Suite selection: ' + (selected.size ? [...selected].join(', ') : 'all'));
    console.log('Report: ' + report + '\n');
    for (const { file, isPython, args, missing, invalid } of plan) {
      const cmd = isPython ? python.command : process.execPath;
      const argv = [...(isPython ? pythonArgs : []), path.join('tests', file),
        ...args.map(arg => arg === '<report artifacts>' ? artifactDir : arg)];
      write('\n===== ' + file + ' =====');
      write(JSON.stringify([cmd, ...argv]));
      let status, reason;
      if (invalid) {
        status = 'FAIL';
        reason = invalid;
      } else if (missing.length) {
        status = 'SKIP';
        reason = missing.join('\n');
      } else {
        const log = path.join(scratch, file + '.log');
        const env = python.executable && isPython ? { ...process.env, INO2UBI_BROWSER: python.executable } : process.env;
        const began = Date.now();
        const result = runSuite(cmd, argv, env, log);
        const output = fs.readFileSync(log, 'utf8');
        if (output) write(output);
        write('Exit: ' + result.status + ' | Signal: ' + (result.signal || '-') + ' | ' + (Date.now() - began) + ' ms');
        if (result.error) write(result.error.stack || String(result.error));
        status = classify(file, result, output);
        const lines = output.trim().split(/\r?\n/);
        reason = result.error?.message || (status === 'LEGACY-FAIL' ? legacy[file].reason :
          status === 'FAIL' ? lines.findLast(line => /(?:AssertionError|Error:|Exception:)/.test(line)) || lines.find(Boolean) || 'No test output' :
          lines.filter(line => line.startsWith(status)).at(-1)?.slice(status.length).trim() || lines.at(-1));
        fs.unlinkSync(log);
      }
      rows.push({ file, status });
      write(status + (reason ? ' ' + reason : ''));
      console.log(status.padEnd(12) + file + (reason ? ' — ' + reason : ''));
    }
    const totals = statuses.map(status => status + ' ' + rows.filter(row => row.status === status).length).join('  ');
    const summary = totals + '  (suites: ' + rows.length + ')';
    write('\n' + summary);
    console.log('\n' + summary);
    if (isDir(artifactDir)) {
      write('Browser artifacts: ' + artifactDir);
      console.log('Browser artifacts: ' + artifactDir);
    }
    process.exitCode = rows.some(row => row.status === 'FAIL') ? 1 : 0;
  } finally {
    fs.closeSync(reportFd);
    if (!fs.readdirSync(scratch).length) fs.rmdirSync(scratch);
  }
}

if (require.main === module) {
  try { main(); }
  catch (error) { console.error(error.stack || error); process.exitCode = 2; }
}

module.exports = { classify };
